// F9-TICKET-RETOUR-1202 (décision 28 de Simon, 2026-12-02) : geste « retour », ticket F9 de demande de retour du colis à Futurlog, puis T180 ; alerte « Colis
// revenu : remboursement à décider » quand le relevé des retours voit le colis revenu (215 ou 300). Vrai module d'écriture (creerEcriture), vrais dépôts (depotReel,
// depotGestesReel, depotLogistiqueReel) sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) ; Gmail, Futurlog et Shopify sont des doublures qui
// notent chaque appel (aucun appel réel). Prouve : relecture avant l'appel (suivi, commande, retours annoncés), réservation du ticket avant l'appel, UN appel,
// T180 seulement après le ticket créé, issue ambiguë jamais rejouée, jamais deux tickets F9 pour une commande, aucune requête dehors en configuration de
// production, une seule alerte par retour (même entre deux versions du routeur et deux relevés concurrents), aucun remboursement préparé.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({ resolve: (specifier, context, next) => specifier === 'server-only' ? { url: 'data:text/javascript,export {}', shortCircuit: true } : next(specifier, context) });
process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir, hacherDemandeur } = await import('../store/db.ts');
const { decoderFil } = await import('../connectors/gmail.ts');
const { ErreurFuturlog } = await import('../connectors/futurlog.ts');
const { creerEcriture, decisionException, depotReel, depotGestesReel, ecritureReelle } = await import('./actions.ts');
const { creerGeste, confirmerGeste } = await import('../store/gestes.ts');
const { exceptionColisRevenu } = await import('./retours-stocks.ts');
const { retoursStocksDuPassage } = await import('./passage.ts');
const { router } = await import('../core/route.ts');
const { construireEntree } = await import('../scripts/valider-flux.ts');
const { readFileSync } = await import('node:fs');

// Entrée réelle du scénario r242 (annulation d'une commande en route : T180), chemin des fixtures -> entrée typée, comme core/route-modeles-manquants.test.ts.
function entreeR242(): any {
  const R = new URL('../fixtures/routage/', import.meta.url);
  const s = (JSON.parse(readFileSync(new URL('scenarios.json', R), 'utf8')) as { id: string }[]).find((x) => x.id === 'r242')!;
  const a = (JSON.parse(readFileSync(new URL('classifications.json', R), 'utf8')) as { id: string; A: any; B: any }[]).find((x) => x.id === 'r242')!;
  const vers = (x: any) => ({ intention: x.intention, sousType: x.sous_type, numero: x.numero, langue: x.langue, mixed: x.mixed, precisionRequise: x.precision_requise,
    instructionDetectee: x.instruction_detectee, signaux: x.signaux, articlesCites: x.articles_cites, passages: x.passages, raisonSociale: x.raison_sociale ?? null });
  return construireEntree(s as never, vers(a.A) as never, vers(a.B) as never);
}

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const FIL = 'f0000000000000c1';
const HORLOGE = new Date('2026-11-19T13:00:00Z'); // jeudi 14 h, heure de Paris : dans la fenêtre d'envoi
const MYRIAM = 'myriam@exemple.test';
const TEXTE = 'Bonjour, merci d\'annuler ma commande #15432, je n\'en ai plus besoin. Camille';
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const msgClient = (id: string, quand: string, texte: string) => ({
  id, labelIds: ['INBOX'], internalDate: String(Date.parse(quand)),
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: `Cliente <${CLIENTE}>` }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Commande 15432' }, { name: 'Message-ID', value: `<${id}@exemple.test>` }], body: { data: b64(texte) } },
});
const OUVERT = { geste_retour: 'confirme', envoi_manuel_actif: 'oui' };
const EN_ROUTE = { etats: [40, 40], colise: true, colis: [{ numeroSuivi: 'X1', url: null, dateExpedition: '2026-11-18', transporteur: 'CHR_STD' }] };
const retourFuturlog = (commande: string, codeEtat: number, annonce = '2026-11-25T09:00:00Z') => ({
  commande, etat: `état ${codeEtat}`, codeEtat, annonceLe: new Date(annonce), revenuLe: codeEtat >= 215 ? new Date('2026-11-28T09:00:00Z') : null,
  transporteur: 'X', numeroSuivi: null, lignes: [],
});

describe('geste retour : ticket F9 puis T180, alerte du colis revenu (F9-TICKET-RETOUR-1202) sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: ReturnType<typeof ouvrir>;
  let H: string;
  let appels: string[];
  let fil: any;
  let commande: any;
  let suivi: any;
  let passageId: number;
  let dossierId: number;
  let decisionId: number;
  let messages: { message: string; destinataire: string }[];
  let demandesTicket: any[];
  let ticketIssue: (d: any) => Promise<any>;
  let vuAvantAppel: unknown;

  before(async () => { base = ouvrir(URL_BASE!); H = hacherDemandeur(CLIENTE)!; });
  after(async () => { await base?.fermer(); });

  beforeEach(async () => {
    await base.sql`truncate gestes, tickets, envois, etapes_conversation, conversations, intentions_action, decisions, dossiers_fils, dossiers, fils, passages, parametres, retours_futurlog restart identity cascade`;
    appels = [];
    messages = [];
    demandesTicket = [];
    vuAvantAppel = null;
    fil = decoderFil({ id: FIL, historyId: '1', messages: [msgClient('m1', '2026-11-19T08:00:00Z', TEXTE)] });
    commande = { id: 'gid://shopify/Order/1', numero: '#15432', annulee: false, financier: 'PAID', expedition: 'FULFILLED', sourceIdentifier: null, totalPaye: '30.00', dejaRembourse: '0.00', devise: 'EUR', client: null, adresse: null, modesLivraison: [], attributs: [], retours: [], lignes: [] };
    suivi = EN_ROUTE;
    ticketIssue = async () => ({ ticket: 'TK-901', logId: 77 });
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'envoi') returning id`;
    passageId = p!.id as number;
    await base.sql`insert into fils (id, etat, dernier_message) values (${FIL}, 'AUTO', 'm1')`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le) values (${H}, '#15432', 'AUTO', now()) returning id`;
    dossierId = d!.id as number;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${dossierId}, ${FIL})`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, code_message, actions, motif, regle, urgente, numero_retenu, dossier_id, demandeur_hache, decide_le)
      values (${passageId}, ${FIL}, 'm1', 'v', 'modele_brow_x', 'exception', 'T180', '[]'::jsonb, 'annulation_trop_tard_retour', '§3.1 trop tard, T180', false, '#15432', ${dossierId}, ${H}, now()) returning id`;
    decisionId = x!.id as number;
  });

  const reglages = async (r: Record<string, string>) => {
    for (const [cle, valeur] of Object.entries(r)) await base.sql`insert into parametres (cle, valeur) values (${cle}, ${valeur}) on conflict (cle) do update set valeur = excluded.valeur`;
  };
  async function fiche(): Promise<number> {
    const c = await creerGeste(base.db, { dossierId, decisionId, filId: FIL, messageGmail: 'm1', commande: '#15432', type: 'retour', voie: 'ticket_f9', position: 'confirme' });
    assert.equal((await confirmerGeste(base.db, c.id, MYRIAM, HORLOGE)).ok, true);
    return c.id;
  }
  function ecriture(mode: 'ombre' | 'brouillon' | 'envoi' = 'envoi') {
    return creerEcriture({
      depot: depotReel(base.db, passageId, 'v'), boite: BOITE, plafond: 60, passageMode: mode, journal: () => {},
      gestes: {
        depot: depotGestesReel(base.db, passageId, 'v'), passageId,
        outils: {
          async commande() { appels.push('commande'); return commande; },
          async montants() { appels.push('montants'); return null as any; },
          async resultatAnnulation() { appels.push('resultatAnnulation'); return null as any; },
          async remboursementRelu() { appels.push('remboursementRelu'); return null as any; },
          async annuler() { appels.push('annuler'); throw new Error('annuler non attendu'); },
          async rembourser() { appels.push('rembourser'); throw new Error('rembourser non attendu'); },
          async chercherRenvoi() { appels.push('chercherRenvoi'); return null; },
          async creerRenvoi() { appels.push('creerRenvoi'); throw new Error('creerRenvoi non attendu'); },
          async variantes() { appels.push('variantes'); return []; },
          async creerBrouillon() { appels.push('creerBrouillon'); throw new Error('creerBrouillon non attendu'); },
          async poserTva() { appels.push('poserTva'); throw new Error('poserTva non attendu'); },
        },
      },
      outils: {
        async lireFil() { appels.push('fil'); return fil; },
        async envoyer(q: any) {
          appels.push('envoyer');
          messages.push({ message: q.corps ?? q.texte ?? JSON.stringify(q), destinataire: q.destinataire });
          return { id: `env${messages.length}`, threadId: FIL };
        },
        async commandeShopify() { appels.push('commandeShopify'); return { prenom: 'Camille', creeeLe: null, annulee: false, remboursement: false, retourExistant: false, articleRembourse: false, statutExpedition: 'FULFILLED' } as any; },
        async suivi() { appels.push('suivi'); return suivi; },
        async creerTicket(d: any) {
          appels.push('ticket');
          demandesTicket.push(d);
          vuAvantAppel = (await base.sql`select code_action, statut from tickets order by id`).map((r) => `${r.code_action}:${r.statut}`);
          return ticketIssue(d);
        },
        horloge: () => HORLOGE,
        async attendre() {},
      },
    });
  }
  const gesteR = async (id: number) => {
    const g = (await base.sql`select etat, etape, detail from gestes where id = ${id}`)[0]!;
    return `${g.etat}:${g.etape ?? '-'}:${g.detail ?? '-'}`;
  };
  const tickets = async () => (await base.sql`select code_action, statut, ticket_futurlog, commande from tickets order by id`).map((t) => `${t.code_action}:${t.statut}:${t.ticket_futurlog ?? '-'}:${t.commande}`);
  const lignesEnvois = async () => (await base.sql`select code_message, statut from envois order by id`).map((r) => `${r.code_message}:${r.statut}`);
  const exceptions = async () => (await base.sql`select motif from decisions where route = 'exception' and message_gmail like 'geste:%' order by id`).map((r) => r.motif as string);
  const nbTickets = () => appels.filter((a) => a === 'ticket').length;

  it('nominal : fil, suivi, commande et retours relus, ticket F9 réservé avant l\'appel, UN appel (n° seul), puis T180 ; second passage : rien', async () => {
    await reglages(OUVERT);
    const id = await fiche();
    await ecriture().traiterGestes();
    assert.deepEqual(appels.slice(0, 4), ['fil', 'suivi', 'commande', 'ticket'], 'relecture puis un seul appel');
    assert.deepEqual(vuAvantAppel, ['F9:prevu'], 'ticket réservé avant l\'appel');
    assert.equal(demandesTicket.length, 1);
    assert.equal(demandesTicket[0].commande, '#15432');
    assert.match(demandesTicket[0].message, /15432/);
    assert.doesNotMatch(JSON.stringify(demandesTicket[0]), /Camille|cliente@exemple|@/, 'aucune donnée de la cliente dans le ticket');
    assert.equal(await gesteR(id), 'fait:-:-');
    assert.deepEqual(await tickets(), ['F9:cree:TK-901:#15432']);
    assert.deepEqual(await lignesEnvois(), ['T180:envoye'], 'T180 part après le ticket créé');
    assert.match(messages[0]!.message, /demandé son retour/);
    assert.equal(messages[0]!.destinataire, CLIENTE);
    assert.deepEqual(appels.filter((a) => ['annuler', 'rembourser', 'montants'].includes(a)), [], 'aucun remboursement ni annulation');
    appels = [];
    await ecriture().traiterGestes();
    assert.equal(nbTickets(), 0, 'jamais un second ticket');
    assert.deepEqual(await lignesEnvois(), ['T180:envoye']);
  });

  it('préparation par le vrai chemin (apresDecision sur la sortie T180 de r242) : fiche retour/ticket_f9 « à confirmer », une seule ; ombre, coupée, rejeu : aucune', async () => {
    const entree = entreeR242();
    const sortie = router(entree);
    assert.equal(sortie.codeMessage, 'T180');
    const ctx = { passageId, mode: 'envoi', filId: FIL, messageGmail: 'm1', decisionId, rejeu: false, demandeurHache: H, entree, sortie, commande: null, expeditions: [],
      intentions: { A: 'annulation', B: 'annulation' } } as any;
    const reelles = async () => (await base.sql`select type, voie, etat, etape, commande from gestes where not simule order by id`).map((g) => `${g.type}:${g.voie}:${g.etat}:${g.etape}:${g.commande}`);
    await ecriture('envoi').apresDecision(ctx);
    assert.deepEqual(await reelles(), [], 'configuration de production (mode_cron absent : ombre) : aucune fiche réelle');
    await reglages({ mode_cron: 'envoi', geste_retour: 'coupe' });
    await ecriture('envoi').apresDecision(ctx);
    assert.deepEqual(await reelles(), [], 'coupée : rien');
    await reglages({ geste_retour: 'confirme' });
    await ecriture('envoi').apresDecision({ ...ctx, rejeu: true });
    assert.deepEqual(await reelles(), [], 'rejeu : rien');
    await ecriture('envoi').apresDecision(ctx);
    await ecriture('envoi').apresDecision(ctx);
    assert.deepEqual(await reelles(), ['retour:ticket_f9:a_confirmer:ticket_f9:#20142'], 'une fiche, en attente du clic');
    assert.equal(nbTickets(), 0, 'préparer n\'appelle jamais Futurlog');
  });

  it('décision du routeur avec prénom (prenom_present, cas réel de T180) : T180 part quand même, salutation de repli, jamais un prénom sans son empreinte', async () => {
    await reglages(OUVERT);
    await base.sql`update decisions set prenom_present = true where id = ${decisionId}`;
    const id = await fiche();
    await ecriture().traiterGestes();
    assert.equal(await gesteR(id), 'fait:-:-');
    assert.deepEqual(await lignesEnvois(), ['T180:envoye']);
    assert.match(messages[0]!.message, /^Bonjour,/);
    assert.doesNotMatch(messages[0]!.message, /Camille/);
  });

  it('retour déjà annoncé chez Futurlog : aucun ticket, fiche close (retour_deja_annonce), l\'équipe prévenue, aucune T180', async () => {
    await reglages(OUVERT);
    await base.sql`insert into retours_futurlog (commande, annonce_le, etat_code, lignes, premiere_vue, vu_le) values ('#15432', '2026-11-18T09:00:00Z', 200, '[]'::jsonb, now(), now())`;
    const id = await fiche();
    await ecriture().traiterGestes();
    assert.equal(nbTickets(), 0);
    assert.equal(await gesteR(id), 'sans_objet:-:retour_deja_annonce');
    assert.deepEqual(await exceptions(), ['geste_retour_deja_annonce']);
    assert.deepEqual(await tickets(), []);
    assert.deepEqual(await lignesEnvois(), []);
  });

  it('jamais deux tickets F9 pour une commande : une ligne F9 existe déjà, aucun appel, fiche close (ticket_deja_ligne)', async () => {
    await reglages(OUVERT);
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, ticket_futurlog) values (${passageId}, ${decisionId}, '#15432', 'F9', 'cree', 'TK-ANCIEN')`;
    const id = await fiche();
    await ecriture().traiterGestes();
    assert.equal(nbTickets(), 0);
    assert.equal(await gesteR(id), 'sans_objet:-:ticket_deja_ligne');
    assert.deepEqual(await tickets(), ['F9:cree:TK-ANCIEN:#15432']);
    assert.deepEqual(await lignesEnvois(), []);
  });

  it('issue ambiguë : fiche et ticket « ambigu », exception urgente, aucune T180 ; jamais rejouée au passage suivant', async () => {
    await reglages(OUVERT);
    ticketIssue = async () => { throw new Error('coupure réseau après envoi'); };
    const id = await fiche();
    await ecriture().traiterGestes();
    assert.equal(nbTickets(), 1);
    assert.equal((await gesteR(id)).split(':')[0], 'ambigu');
    assert.deepEqual((await tickets()).map((t) => t.split(':').slice(0, 2).join(':')), ['F9:ambigu']);
    assert.deepEqual(await exceptions(), ['geste_ticket_ambigu']);
    assert.deepEqual((await base.sql`select urgente from decisions where message_gmail like 'geste:%'`).map((r) => r.urgente), [true]);
    assert.deepEqual(await lignesEnvois(), []);
    ticketIssue = async () => ({ ticket: 'TK-2', logId: null });
    await ecriture().traiterGestes();
    assert.equal(nbTickets(), 1, 'jamais rejouée');
  });

  it('refus sûr de Futurlog : échec nommé (ticket_f9_refuse), aucune T180', async () => {
    await reglages(OUVERT);
    ticketIssue = async () => { throw new ErreurFuturlog(400, 'refus', 'E_REFUS', 12); };
    const id = await fiche();
    await ecriture().traiterGestes();
    assert.equal(await gesteR(id), 'echec:-:ticket_f9_refuse');
    assert.deepEqual(await lignesEnvois(), []);
  });

  it('colis livré depuis (90) ou commande remboursée : aucun ticket, fiche close ; position coupée : aucune lecture', async () => {
    await reglages(OUVERT);
    suivi = { etats: [90, 90], colise: true, colis: [] };
    const a = await fiche();
    await ecriture().traiterGestes();
    assert.equal(nbTickets(), 0);
    assert.equal(await gesteR(a), 'sans_objet:-:etat_change');
    await base.sql`delete from gestes`;
    suivi = EN_ROUTE;
    commande = { ...commande, dejaRembourse: '30.00' };
    const b = await fiche();
    await ecriture().traiterGestes();
    assert.equal(nbTickets(), 0);
    assert.equal(await gesteR(b), 'sans_objet:-:deja_fait');
    await base.sql`delete from gestes`;
    await reglages({ geste_retour: 'coupe' });
    appels = [];
    const c = await creerGeste(base.db, { dossierId, decisionId, filId: FIL, messageGmail: 'm1', commande: '#15432', type: 'retour', voie: 'ticket_f9', position: 'confirme' });
    await base.sql`update gestes set etat = 'confirme', confirme_par = ${MYRIAM}, confirme_le = now() where id = ${c.id}`;
    await ecriture().traiterGestes();
    assert.deepEqual(appels, [], 'coupé : ni lecture ni appel');
  });

  // P1 étendu au ticket F9 : configuration de production (aucune clé de réglage : « à confirmer » par défaut, envoi depuis l'application absent), vrai branchement
  // (ecritureReelle) avec un fetch global qui note chaque requête ; fiche « retour » cliquée par une personne. Seuls les échanges de jeton sont permis.
  it('P1 : configuration de production, vrai branchement : décision T180 puis demande de retour cliquée, aucune requête hors jetons, aucune fiche neuve, aucun ticket ni envoi, dans tout mode', async () => {
    const id = await fiche();
    assert.equal((await base.sql`select count(*)::int as n from parametres`)[0]!.n, 0);
    const photo = async () => JSON.stringify(await base.sql`select (select json_agg(t order by id) from gestes t) g, (select count(*) from intentions_action) i, (select count(*) from envois) e, (select count(*) from tickets) t`);
    const avant = await photo();
    const requetes: string[] = [];
    const origine = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url);
      requetes.push(`${init?.method ?? 'GET'} ${u}`);
      if (/oauth2\.googleapis\.com\/token/.test(u)) return new Response(JSON.stringify({ access_token: 'jeton-gmail-fictif', expires_in: 3600 }), { status: 200, headers: { 'content-type': 'application/json' } });
      if (/\/admin\/oauth\/access_token/.test(u)) return new Response(JSON.stringify({ access_token: 'jeton-shopify-fictif', expires_in: 86399 }), { status: 200, headers: { 'content-type': 'application/json' } });
      return new Response('{}', { status: 503 });
    }) as typeof fetch;
    try {
      const acces = {
        boite: BOITE, refreshToken: 'r-fictif', clientId: 'c-fictif', clientSecret: 's-fictif',
        futurlog: { baseUrl: 'https://futurlog.invalid', merchantCode: 'M', login: 'l', apiKey: 'k' },
        shopify: { handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-10' },
      };
      for (const manuel of [null, 'non']) {
        if (manuel !== null) await reglages({ envoi_manuel_actif: manuel });
        for (const mode of ['ombre', 'brouillon', 'envoi'] as const) {
          const e = await ecritureReelle(base.db, acces as any, mode, { passageId, versionRouteur: 'v' });
          const entree = entreeR242();
          await e.apresDecision({ passageId, mode, filId: FIL, messageGmail: 'm1', decisionId, rejeu: false, demandeurHache: H, entree, sortie: router(entree), commande: null, expeditions: [],
            intentions: { A: 'annulation', B: 'annulation' } } as any);
          await e.traiterGestes();
        }
      }
    } finally {
      globalThis.fetch = origine;
    }
    assert.deepEqual(requetes.filter((r) => !/oauth2\.googleapis\.com\/token|\/admin\/oauth\/access_token/.test(r)), [], 'aucune requête hors jetons');
    assert.equal(await photo(), avant, 'aucune ligne neuve ni changée (gestes, intentions, envois, tickets)');
    assert.equal(await gesteR(id), 'confirme:ticket_f9:-');
  });

  // Alerte : le relevé des retours du passage (jobs/passage.ts retoursStocksDuPassage, branchement de main, dépôt réel) prévient l'équipe une fois par retour revenu
  // d'un dossier T180 ou F9.
  const releve = (retours: any[], version = 'v') =>
    retoursStocksDuPassage(base.db, { rejeu: null, fil: null, campagne: null }, { lireRetours: async () => retours, lireStocks: async () => [] }, new Date(), { id: passageId, versionRouteur: version });
  const alertes = async () => (await base.sql`select message_gmail, motif, urgente, fil_id, route from decisions where motif = 'colis_revenu_remboursement' order by id`)
    .map((r) => `${r.message_gmail}|${r.motif}|${r.urgente}|${r.fil_id}|${r.route}`);

  it('alerte : annoncé (200) rien ; revenu (215) une alerte urgente sur le fil du dossier T180 ; remis en stock (300) puis autre version : toujours une', async () => {
    assert.equal((await releve([retourFuturlog('#15432', 200)])).colis_revenus_signales, undefined);
    assert.deepEqual(await alertes(), []);
    const c = await releve([retourFuturlog('#15432', 215), retourFuturlog('#15999', 300)]);
    assert.equal(c.colis_revenus_signales, 1, 'la commande sans T180 ni F9 n\'est pas signalée');
    assert.deepEqual(await alertes(), [`geste:retour:#15432:2026-11-25T09:00:00.000Z|colis_revenu_remboursement|true|${FIL}|exception`]);
    await releve([retourFuturlog('#15432', 300)]);
    await releve([retourFuturlog('#15432', 300)], 'v2');
    assert.equal((await alertes()).length, 1, 'une seule alerte par retour, même sous une autre version');
    assert.equal((await base.sql`select count(*)::int n from retours_futurlog where commande = '#15432' and signale_le is not null`)[0]!.n, 1);
    assert.deepEqual((await base.sql`select count(*)::int n from fiches_remboursement`)[0]!.n, 0, 'aucun remboursement préparé');
    assert.deepEqual((await base.sql`select dossier_id from decisions where motif = 'colis_revenu_remboursement'`).map((r) => r.dossier_id), [dossierId], 'rattachée au dossier du fil');
  });

  it('alerte : ticket F9 créé sans décision T180 (fil du ticket) ; un autre retour de la même commande : sa propre alerte', async () => {
    await base.sql`update decisions set code_message = null, motif = 'autre' where id = ${decisionId}`;
    await releve([retourFuturlog('#15432', 300)]);
    assert.deepEqual(await alertes(), []);
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut) values (${passageId}, ${decisionId}, '#15432', 'F9', 'cree')`;
    await releve([retourFuturlog('#15432', 300)]);
    assert.equal((await alertes()).length, 1);
    await releve([retourFuturlog('#15432', 215, '2026-11-27T09:00:00Z')]);
    assert.equal((await alertes()).length, 2, 'un second retour (autre annonce) est un autre colis');
  });

  it('alerte : relevé concurrent qui a déjà signalé ce retour sans avoir validé (verrou tenu) : le second relit `signale_le` et n\'écrit rien', async () => {
    await base.sql`insert into retours_futurlog (commande, annonce_le, etat_code, lignes, premiere_vue, vu_le) values ('#15432', '2026-11-25T09:00:00Z', 300, '[]'::jsonb, now(), now())`;
    const autre = ouvrir(URL_BASE!);
    const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));
    try {
      const { signalerColisRevenus } = await import('../store/logistique.ts');
      // Le premier relevé (autre connexion) a posé `signale_le` dans sa transaction, pas encore validée : le second lit encore « non signalé ».
      const premier = autre.sql.begin(async (tx) => {
        await tx`update retours_futurlog set signale_le = now() where commande = '#15432'`;
        await attendre(600);
      });
      await attendre(150);
      const n = await signalerColisRevenus(base.db, (c) => decisionException(exceptionColisRevenu(c), passageId, 'v2'), new Date());
      await premier;
      assert.equal(n, 0, 'le second relevé attend le verrou, relit `signale_le` posé et n\'écrit aucune alerte');
    } finally {
      await autre.fermer();
    }
    assert.deepEqual(await alertes(), []);
  });
});

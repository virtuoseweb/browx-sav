// Exécuteur des gestes de H12 b (lot D, conception `h12/ecritures.md` §8) sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) :
// vrai module d'écriture (creerEcriture), vrais dépôts (depotReel, depotGestesReel) ; seuls Gmail, Futurlog et Shopify sont des doublures qui
// notent chaque appel (aucun appel réel). Prouve : un geste n'est jamais exécuté deux fois (issue inconnue, processus coupé, second passage) ; la
// relecture des faits précède l'appel ; porte de réponse fermée, interrupteur d'arrêt, position coupée, configuration de production, passage d'ombre
// en position automatique et fiche simulée : aucun appel ; l'adresse ne vit qu'en mémoire ; une réponse de geste annulée l'est toujours avec exception.
// T58 : son envoi sous la porte du geste n'est prouvé que sur un décor où un colis porte déjà un code transporteur connu (état 30) ; au constat
// nominal (état 1, aucun colis), elle n'est jamais rendue (exception, aucun e-mail), et le constat « Futurlog a fait le changement » qui la ferait
// partir est fermé par le magasin et l'écran (core/gestes.ts constatFerme, suite H12-T58-TRANSPORTEUR) : ici il est posé en SQL pour éprouver
// l'exécuteur seul. Données synthétiques (adresse fictive, aucune donnée de cliente).
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

// Vérification de H13 : la fiche lit qui rembourse par le vrai chargeur de la page (application/lib/gestes-page.ts modesDesFiches) ; `server-only`
// n'a de sens que sous Next.
registerHooks({ resolve: (specifier, context, next) => specifier === 'server-only' ? { url: 'data:text/javascript,export {}', shortCircuit: true } : next(specifier, context) });

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir, hacherDemandeur } = await import('../store/db.ts');
const { decoderFil, decoderMessage } = await import('../connectors/gmail.ts');
const { ErreurFuturlog } = await import('../connectors/futurlog.ts');
const { ErreurAuthShopify } = await import('../connectors/shopify.ts');
const { annulationSansClicReelle, creerEcriture, depotReel, depotGestesReel, depotManuelReel, ecritureReelle, empreinteAdresse } = await import('./actions.ts');
const { LIGNE_MANUEL, empreinteTexte } = await import('../connectors/gmail-brouillons.ts');
const { requeteLierBrouillonManuel, requeteLierFiche, requeteReserverEnvoiManuel } = await import('../store/envois-manuels.ts');
const { creerGeste, confirmerGeste, noterRenvoiMain, preparerRenvoiReel } = await import('../store/gestes.ts');
const { demanderBrouillon } = await import('../store/brouillons-renvoi.ts');
const { annulerValidation, validerFiche, lireFiche, creerFicheEquipe, marquerFaite } = await import('../store/remboursements.ts');
const { reglerReclamation } = await import('../store/suivi-reclamation.ts');
const { modesDesFiches } = await import('../application/lib/gestes-page.ts');
const { entreeReprise } = await import('../core/banc-reprise.ts');
const { router } = await import('../core/route.ts');

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const FIL = 'f0000000000000a1';
const FIL2 = 'f0000000000000b2'; // second fil de la même cliente (revue de H13, fin : plafond par cliente, n° de renvoi déjà porté)
const HORLOGE = new Date('2026-11-19T13:00:00Z'); // jeudi 14 h, heure de Paris : dans la fenêtre d'envoi
const MYRIAM = 'myriam@exemple.test';
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const msgClient = (id: string, quand: string, texte: string) => ({
  id, labelIds: ['INBOX'], internalDate: String(Date.parse(quand)),
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: `Cliente <${CLIENTE}>` }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Commande 15432' }, { name: 'Message-ID', value: `<${id}@exemple.test>` }], body: { data: b64(texte) } },
});
// Adresse fictive : celle gardée à la préparation (empreinte seule en base), puis celle relue (changée par la cliente dans Shopify).
const ANCIENNE = { address1: '1 rue Imaginaire', address2: null, city: 'Villefictive', company: null, countryCode: 'FR', firstName: 'Zoé', lastName: 'Exemple', phone: null, provinceCode: null, zip: '99001' };
const NOUVELLE = { ...ANCIENNE, address1: '7 avenue Inventée', city: 'Bourgfictif', zip: '99002' };

describe('branchement réel des gestes (source)', () => {
  it('ecritureReelle (par ecritureSurConnecteurs) ne pose jamais de preuves (H13 : réglages relus par depotGestesReel.reglages, jamais une option du branchement)', () => {
    const source = readFileSync(new URL('./actions.ts', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const reelle = /export async function ecritureSurConnecteurs\([\s\S]*?\n}\n/.exec(source)?.[0] ?? '';
    assert.match(/export async function ecritureReelle\([\s\S]*?\n}\n/.exec(source)?.[0] ?? '', /ecritureSurConnecteurs\(db, await connecteursReels\(a\)/);
    assert.match(reelle, /gestes: \{\s*depot: depotGestesReel\(/);
    assert.doesNotMatch(reelle, /preuves/);
  });
});

describe('exécuteur des gestes de H12 b (lot D) sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: ReturnType<typeof ouvrir>;
  let H: string;
  let appels: string[];
  let fil: any;
  let suivi: any;
  let commande: any;
  let ticket: (d: any) => Promise<{ ticket: string; logId: number | null }>;
  let passageId: number;
  let dossierId: number;
  let decisionId: number;
  let messages: { message: string; destinataire: string; repondA?: string }[];
  // H13, lot X : doublures des lectures et écritures Shopify neuves (aucun appel réel).
  let montants: any;
  let job: any;
  let relu: () => any;
  let annuler: (a: any) => Promise<any>;
  let remboursement: (d: any) => Promise<any>;
  let demandes: any[];
  // H13, fin : doublures de la recherche du renvoi et d'orderCreate (aucun appel réel) ; suivis par n° de commande (origine et renvoi).
  let renvoiTrouve: () => string | null;
  let plafondEnvois = 60;
  let creer: (d: any) => Promise<any>;
  let renvoisNotes: null | (() => Promise<string[]>) = null;
  let demandesRenvoi: any[];
  let variantesRelues: () => any[]; // RENVOI-ARTICLES-1228 : articles hors de la commande, brouillon Shopify (aucun appel réel)
  let brouillonShopify: (d: any) => Promise<any>;
  let demandesBrouillon: any[];
  let demandesTva: any[]; // FACTURE-1201 : orderUpdate du vat_number (n° fictif seulement)
  let tvaIssue: (d: any) => Promise<any>;
  let commandes: Record<string, any>;
  let suivis: Record<string, any>;
  let fil2: any;
  let brouillons: Record<string, any>; // REMBOURSER-ET-PREVENIR-1225 : réponses de l'équipe préparées au clic

  before(async () => {
    base = ouvrir(URL_BASE!);
    H = hacherDemandeur(CLIENTE)!;
  });
  after(async () => { await base?.fermer(); });

  beforeEach(async () => {
    await base.sql`truncate gestes, tickets, envois, etapes_conversation, conversations, intentions_action, decisions, dossiers_fils, dossiers, fils, passages, parametres restart identity cascade`;
    appels = [];
    messages = [];
    fil = decoderFil({ id: FIL, historyId: '1', messages: [msgClient('m1', '2026-11-19T08:00:00Z', 'Bonjour, je me suis trompée d\'adresse pour la commande #15432.')] });
    suivi = { etats: [1], colise: false, colis: [] };
    commande = { id: 'gid://shopify/Order/1', numero: '#15432', annulee: false, financier: 'PAID', expedition: 'UNFULFILLED', sourceIdentifier: null, totalPaye: '30.00', dejaRembourse: '0.00', devise: 'EUR', client: null, adresse: NOUVELLE, modesLivraison: [], attributs: [], retours: [], lignes: [] };
    ticket = async () => ({ ticket: 'TK-1', logId: 11 });
    montants = null;
    job = null;
    relu = () => null;
    annuler = async () => { throw new Error('annuler non attendu'); };
    remboursement = async () => { throw new Error('rembourser non attendu'); };
    demandes = [];
    renvoiTrouve = () => null;
    plafondEnvois = 60;
    creer = async () => { throw new Error('creerRenvoi non attendu'); };
    demandesRenvoi = [];
    variantesRelues = () => [];
    brouillonShopify = async () => { throw new Error('creerBrouillon non attendu'); };
    demandesBrouillon = [];
    demandesTva = [];
    tvaIssue = async () => { throw new Error('poserTva non attendu'); };
    commandes = {};
    suivis = {};
    brouillons = {};
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'ombre') returning id`;
    passageId = p!.id as number;
    await base.sql`insert into fils (id, etat, dernier_message) values (${FIL}, 'AUTO', 'm1')`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le) values (${H}, '#15432', 'AUTO', now()) returning id`;
    dossierId = d!.id as number;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${dossierId}, ${FIL})`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le)
      values (${passageId}, ${FIL}, 'm1', 'v', 'exception', 'exception', '[]'::jsonb, 'intention_adresse_sans_flux', '§3.1', false, ${dossierId}, ${H}, now()) returning id`;
    decisionId = x!.id as number;
  });

  // Commande relue dans Shopify avant l'envoi de T13 (V5-T13-TROP-TARD) ; absente par défaut, comme avant.
  let commandeRelue: { prenom: string | null; creeeLe: string | null; annulee: boolean; remboursement: boolean; retourExistant: boolean; articleRembourse: boolean; statutExpedition: string } | null = null;
  const reglages = async (r: Record<string, string>) => {
    for (const [cle, valeur] of Object.entries(r)) await base.sql`insert into parametres (cle, valeur) values (${cle}, ${valeur}) on conflict (cle) do update set valeur = excluded.valeur`;
  };
  async function fiche(o: { position?: 'confirme' | 'ombre'; confirmer?: boolean; empreinte?: typeof ANCIENNE } = {}): Promise<number> {
    const c = await creerGeste(base.db, {
      dossierId, decisionId, filId: FIL, messageGmail: 'm1', commande: '#15432', type: 'adresse', voie: 'ticket_f7', position: o.position ?? 'confirme',
      empreinteAdresse: empreinteAdresse(o.empreinte ?? ANCIENNE), paysGarde: 'FR',
    });
    if (o.confirmer !== false && (o.position ?? 'confirme') === 'confirme') assert.equal((await confirmerGeste(base.db, c.id, MYRIAM, HORLOGE)).ok, true);
    return c.id;
  }
  const SANS_OBSTACLE = { permise: async (_d: any): Promise<any> => 'permise', obstacle: async (_d: any): Promise<any> => null };
  let sansClic: { permise(d: any): Promise<any>; obstacle(d: any): Promise<any> } | undefined = SANS_OBSTACLE; // ANNULATION-AUTO-1228
  let redactionTest: any;
  // Fin de passage par défaut (`apresDecisions`), comme jobs/passage.ts après les décisions ; le début d'un passage se teste à part.
  function ecriture(mode: 'ombre' | 'brouillon' | 'envoi' = 'ombre', db: any = base.db) {
    const e = creerEcriture({
      ...(sansClic === undefined ? {} : { annulationSansClic: sansClic }), ...(redactionTest === undefined ? {} : { redaction: redactionTest }),
      depot: depotReel(db, passageId, 'v'), boite: BOITE, plafond: plafondEnvois, passageMode: mode, journal: () => {},
      manuel: { depot: depotManuelReel(db, passageId, 'v'), outils: { async lireBrouillon(id: string) { return brouillons[id] ?? null; }, async supprimerBrouillon() { return 'supprime' as const; } } },
      gestes: {
        depot: depotGestesReel(db, passageId, 'v'), passageId,
        outils: {
          async commande(n: string) { appels.push('commande'); return n in commandes ? commandes[n] : commande; },
          async montants() { appels.push('montants'); return montants; },
          async resultatAnnulation(r: string) { appels.push(`job:${r}`); return job; },
          async remboursementRelu() { appels.push('relu'); return relu(); },
          async annuler(a: any) { appels.push('annuler'); return annuler(a); },
          async rembourser(d: any) { appels.push('rembourser'); demandes.push(d); return remboursement(d); },
          async chercherRenvoi() { appels.push('chercherRenvoi'); return renvoiTrouve(); },
          ...(renvoisNotes === null ? {} : { async renvoisNotes() { return renvoisNotes!(); } }),
          async creerRenvoi(d: any) { appels.push('creerRenvoi'); demandesRenvoi.push(d); return creer(d); },
          async variantes(ids: readonly number[]) { appels.push(`variantes:${ids.join(',')}`); return variantesRelues(); },
          async creerBrouillon(d: any) { appels.push('creerBrouillon'); demandesBrouillon.push(d); return brouillonShopify(d); },
          async poserTva(d: any) { appels.push('poserTva'); demandesTva.push(d); return tvaIssue(d); },
        },
      },
      outils: {
        async lireFil(id: string) { appels.push('fil'); return id === FIL2 ? fil2 : fil; },
        async envoyer(q: any) {
          appels.push('envoyer');
          messages.push({ message: q.corps ?? q.texte ?? JSON.stringify(q), destinataire: q.destinataire, repondA: q.messageIdClient });
          return { id: `env${messages.length}`, threadId: FIL };
        },
        async commandeShopify() { appels.push('commandeShopify'); return commandeRelue; },
        async suivi(n: string) { appels.push('suivi'); return n in suivis ? suivis[n] : suivi; },
        async creerTicket(d: any) {
          appels.push('ticket');
          return ticket(d);
        },
        horloge: () => HORLOGE,
        async attendre() {},
      },
    });
    return { ...e, traiterGestes: (p: { apresDecisions?: boolean } = { apresDecisions: true }) => e.traiterGestes(p) };
  }
  const geste = async (id: number) => (await base.sql`select etat, etape, ticket_id, confirme_par, detail, constat from gestes where id = ${id}`)[0]!;
  const tickets = async () => (await base.sql`select id, code_action, statut, ticket_futurlog from tickets order by id`).map((t) => `${t.code_action}:${t.statut}:${t.ticket_futurlog ?? '-'}`);
  const exceptions = async () => (await base.sql`select message_gmail, motif from decisions where route = 'exception' and message_gmail ~ '^(geste|ticket):' order by id`).map((r) => `${r.message_gmail}=${r.motif}`);
  const exceptionsEnvoi = async () => (await base.sql`select motif from decisions where route = 'exception' and message_gmail like 'envoi:%' order by id`).map((r) => r.motif as string);
  const lignesEnvois = async () => (await base.sql`select code_message, statut, transporteur from envois order by id`).map((r) => `${r.code_message}:${r.statut}:${r.transporteur ?? '-'}`);

  it('nominal : faits relus (fil, suivi, commande) AVANT l\'appel, ticket réservé avant l\'appel, UN ticket F7 ; second passage : aucun appel', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    let vuAvantAppel: unknown = null;
    let corps = '';
    ticket = async (d) => {
      corps = d.message;
      vuAvantAppel = { tickets: await tickets(), ticketDuGeste: (await geste(id)).ticket_id };
      return { ticket: 'TK-1', logId: 11 };
    };
    const e = ecriture();
    await e.traiterGestes();
    assert.deepEqual(appels, ['fil', 'suivi', 'commande', 'ticket'], 'relecture complète, puis un seul appel');
    assert.deepEqual(vuAvantAppel, { tickets: ['F7:prevu:-'], ticketDuGeste: 1 }, 'intention écrite (ticket prevu, n° sur le geste) avant l\'appel');
    assert.match(corps, /7 avenue Inventée/, 'la nouvelle adresse part dans le ticket');
    const g = await geste(id);
    assert.deepEqual([g.etat, g.etape, g.ticket_id], ['attente_futurlog', 'attente_constat_f7', 1]);
    assert.deepEqual(await tickets(), ['F7:cree:TK-1']);
    assert.deepEqual(await lignesEnvois(), [], 'aucune réponse avant le constat de Futurlog');
    assert.equal(e.comptes.geste_ticket_F7_cree, 1);
    // Même écriture rappelée (second appel du passage), puis un passage neuf avec réconciliation : rien n'est rejoué.
    await e.traiterGestes();
    const e2 = ecriture();
    await e2.reconcilier();
    await e2.traiterGestes();
    assert.deepEqual(appels, ['fil', 'suivi', 'commande', 'ticket']);
    // L'adresse ne vit qu'en mémoire : aucune ligne d'aucune table ne la porte.
    const dump = JSON.stringify(await base.sql`select (select json_agg(t) from gestes t) g, (select json_agg(t) from tickets t) t, (select json_agg(t) from decisions t) d,
      (select json_agg(t) from envois t) e, (select json_agg(t) from etapes_conversation t) c, (select json_agg(t) from intentions_action t) i, (select json_agg(t) from parametres t) p`);
    for (const morceau of ['Inventée', 'Bourgfictif', '99002', 'Imaginaire', 'Villefictive', '99001', 'Exemple']) assert.ok(!dump.includes(morceau), morceau);
  });

  it('issue inconnue (erreur réseau pendant l\'appel) : geste et ticket `ambigu`, exception urgente, JAMAIS rejoué', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    ticket = async () => { throw new Error('socket hang up'); };
    await ecriture().traiterGestes();
    assert.deepEqual(appels, ['fil', 'suivi', 'commande', 'ticket']);
    const g = await geste(id);
    assert.equal(g.etat, 'ambigu');
    assert.deepEqual(await tickets(), ['F7:ambigu:-']);
    assert.deepEqual(await exceptions(), [`geste:${id}:ticket_ambigu=geste_ticket_ambigu`]);
    ticket = async () => ({ ticket: 'TK-2', logId: 12 });
    const e2 = ecriture();
    await e2.reconcilier();
    await e2.traiterGestes();
    await e2.traiterGestes();
    assert.equal(appels.filter((a) => a === 'ticket').length, 1, 'un seul appel en tout');
  });

  it('refus sûr de Futurlog : ticket `echec`, geste en échec, exception non urgente ; aucun second essai', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    ticket = async () => { throw new ErreurFuturlog(400, 'refus', 'E_REFUS', null); };
    await ecriture().traiterGestes();
    await ecriture().traiterGestes();
    assert.equal(appels.filter((a) => a === 'ticket').length, 1);
    assert.deepEqual(await tickets(), ['F7:echec:-']);
    assert.notEqual((await geste(id)).etat, 'confirme');
  });

  it('processus coupé après la réservation (ticket `prevu`, appel peut-être parti) : repris `ambigu` par sa ligne, jamais un second appel', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    const r = await depotGestesReel(base.db, passageId, 'v').reserverTicket({ id, etape: 'ticket_f7', filId: FIL }, { decisionId, commande: '#15432', codeAction: 'F7', modeleEmpreinte: 'x' });
    assert.equal(r, 1);
    // Sans réconciliation (ligne encore `prevu`) : la reprise du geste lit la ligne et tranche `ambigu`.
    const e = ecriture();
    await e.traiterGestes();
    assert.deepEqual(appels, [], 'aucune relecture ni appel : la ligne tranche');
    assert.equal((await geste(id)).etat, 'ambigu');
    assert.deepEqual(await exceptions(), [`geste:${id}:ticket_ambigu=geste_ticket_ambigu`]);
  });

  it('processus coupé, passage suivant avec réconciliation : ticket `prevu` rendu `ambigu` d\'abord, puis le geste ; aucun appel', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    await depotGestesReel(base.db, passageId, 'v').reserverTicket({ id, etape: 'ticket_f7', filId: FIL }, { decisionId, commande: '#15432', codeAction: 'F7', modeleEmpreinte: 'x' });
    const e = ecriture();
    await e.reconcilier();
    await e.traiterGestes();
    assert.deepEqual(appels, []);
    assert.deepEqual(await tickets(), ['F7:ambigu:-']);
    assert.equal((await geste(id)).etat, 'ambigu');
  });

  it('ticket de geste `cree` : jamais pris pour un ticket F1 à F3 sans e-mail (aucune exception « e-mail à faire »)', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    await fiche();
    await ecriture().traiterGestes();
    const [p] = await base.sql`insert into passages (statut, mode) values ('en_cours', 'ombre') returning id`;
    const e = creerEcriture({
      depot: depotReel(base.db, p!.id as number, 'v'), boite: BOITE, plafond: 60, passageMode: 'ombre', journal: () => {},
      outils: { async lireFil() { return fil; }, async envoyer() { throw new Error('non'); }, async commandeShopify() { return null; }, async suivi() { return suivi; }, async creerTicket() { throw new Error('non'); }, horloge: () => HORLOGE, async attendre() {} },
    });
    await e.reconcilier();
    assert.deepEqual(await exceptions(), []);
    assert.equal(e.comptes.ticket_cree_sans_email, undefined);
  });

  it('porte de réponse fermée (envoi depuis l\'application coupé) : AUCUN geste, aucune lecture, la fiche attend', async () => {
    await reglages({ geste_adresse: 'confirme' });
    const id = await fiche();
    const e = ecriture();
    await e.traiterGestes();
    assert.deepEqual(appels, []);
    assert.equal((await geste(id)).etat, 'confirme');
    assert.deepEqual(await tickets(), []);
    assert.equal(e.comptes.geste_porte_envoi_manuel_coupe, 1);
  });

  it('interrupteur d\'arrêt : aucun geste, la fiche confirmée attend telle quelle', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui', interrupteur_arret: 'oui' });
    const id = await fiche();
    const e = ecriture();
    await e.traiterGestes();
    assert.deepEqual(appels, []);
    const g = await geste(id);
    assert.deepEqual([g.etat, g.confirme_par], ['confirme', MYRIAM]);
    assert.equal(e.comptes.geste_arret, 1);
  });

  it('position repassée à « Coupé » : fiche confirmée non commencée revenue à confirmer ; commencée (ticket réservé), elle reste et rien n\'est appelé', async () => {
    await reglages({ geste_adresse: 'coupe', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    const e = ecriture();
    await e.traiterGestes();
    assert.deepEqual(appels, []);
    const g = await geste(id);
    assert.deepEqual([g.etat, g.confirme_par], ['a_confirmer', null]);
    assert.equal(e.comptes.geste_rendu_a_confirmer, 1);
    // Commencée : reconfirmée, ticket réservé (intention écrite), puis coupée.
    assert.equal((await confirmerGeste(base.db, id, MYRIAM, HORLOGE)).ok, true);
    await depotGestesReel(base.db, passageId, 'v').reserverTicket({ id, etape: 'ticket_f7', filId: FIL }, { decisionId, commande: '#15432', codeAction: 'F7', modeleEmpreinte: 'x' });
    const e2 = ecriture();
    await e2.traiterGestes();
    assert.deepEqual(appels, []);
    assert.deepEqual([(await geste(id)).etat], ['confirme'], 'jamais défait à moitié');
    assert.equal(e2.comptes.geste_position_coupee, 1);
  });

  it('configuration de production (aucun réglage de geste, envoi coupé) : aucune lecture, aucun appel, aucune ligne', async () => {
    const id = await fiche();
    await ecriture('ombre').traiterGestes();
    await ecriture('envoi').traiterGestes();
    assert.deepEqual(appels, []);
    assert.deepEqual(await tickets(), []);
    assert.deepEqual(await lignesEnvois(), []);
    assert.equal((await geste(id)).etat, 'a_confirmer', 'absente = coupée');
  });

  it('H13, configuration de production supposée (aucun réglage posé : défauts, envois coupés, planifié en ombre) : annulation cliquée, aucun appel ni ticket, dans tout mode', async () => {
    const annulation = await creerGeste(base.db, {
      dossierId, decisionId, filId: FIL, messageGmail: 'm1', commande: '#15432', type: 'annulation', voie: 'ticket_f6', position: 'confirme',
    });
    assert.equal((await confirmerGeste(base.db, annulation.id, MYRIAM, HORLOGE)).ok, true, 'annulation : défaut « à confirmer », le clic est écrit');
    assert.equal((await base.sql`select count(*)::int as n from parametres`)[0]!.n, 0);
    for (const mode of ['ombre', 'brouillon', 'envoi'] as const) await ecriture(mode).traiterGestes();
    assert.deepEqual(appels, []);
    assert.deepEqual(await tickets(), []);
    assert.deepEqual([(await geste(annulation.id)).etat, (await geste(annulation.id)).etape], ['confirme', 'ticket_f6']);
  });

  it('H13 : fiche cliquée par une personne en position automatique : jugée « à confirmer » (envoi depuis l’application ouvert suffit), demande F7 faite', async () => {
    await reglages({ geste_adresse: 'auto', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    await ecriture('ombre').traiterGestes();
    assert.ok((await tickets()).some((t) => t.startsWith('F7:')), 'ticket F7 écrit');
    assert.notEqual((await geste(id)).ticket_id, null);
  });

  it('H13 : position automatique sans clic, tout ouvert : sans plafond du jour, aucun appel ; plafond posé (lot X) : seul un passage en envoi agit', async () => {
    await reglages({ geste_adresse: 'auto', envoi_manuel_actif: 'oui', envoi_actif: 'oui' });
    const id = await fiche({ confirmer: false });
    await base.sql`update gestes set position = 'auto', etat = 'confirme' where id = ${id}`; // préparée en automatique : confirmée sans personne
    for (const mode of ['ombre', 'brouillon', 'envoi'] as const) await ecriture(mode).traiterGestes();
    assert.deepEqual(appels, []);
    await reglages({ gestes_max_par_jour: '5' });
    for (const mode of ['ombre', 'brouillon'] as const) await ecriture(mode).traiterGestes();
    assert.deepEqual(appels, [], 'passage d\'ombre ou de brouillon (dont « manuels ») : jamais l\'automatique');
    assert.equal((await geste(id)).etat, 'confirme');
    await ecriture('envoi').traiterGestes();
    assert.deepEqual(appels, ['fil', 'suivi', 'commande', 'ticket']);
    assert.deepEqual(await tickets(), ['F7:cree:TK-1']);
  });

  it('revue H13 : adresse en automatique sans clic : la nouvelle adresse pas encore saisie dans Shopify, la fiche attend (jamais close) ; saisie : F7 part seule', async () => {
    await reglages({ geste_adresse: 'auto', envoi_manuel_actif: 'oui', envoi_actif: 'oui', gestes_max_par_jour: '5' });
    const id = await fiche({ confirmer: false });
    await base.sql`update gestes set position = 'auto', etat = 'confirme' where id = ${id}`;
    commande = { ...commande, adresse: ANCIENNE };
    for (let i = 0; i < 2; i++) {
      const e = ecriture('envoi');
      await e.traiterGestes();
      assert.equal(e.comptes.geste_attente_saisie_adresse, 1);
    }
    assert.equal(await gesteA(id), 'confirme:ticket_f7', 'attend, jamais close « adresse inchangée »');
    assert.equal((await geste(id)).detail, 'saisie_adresse_attendue', 'le marqueur est écrit sur la fiche (Journal du jour)');
    assert.deepEqual(await tickets(), []);
    // Lot V5 : une seule exception « adresse à saisir » (marqueur `saisie_adresse_attendue`), au premier passage ; le second n'en ajoute pas.
    assert.deepEqual(await exceptions(), ['geste:1:saisie_adresse_attendue=geste_saisie_adresse_attendue'], 'une exception, malgré deux passages');
    commande = { ...commande, adresse: NOUVELLE };
    await ecriture('envoi').traiterGestes();
    assert.deepEqual(await tickets(), ['F7:cree:TK-1']);
    assert.equal((await geste(id)).detail, null, 'adresse saisie : le marqueur tombe (le Journal ne la compte plus « à saisir »)');
    // Cliquée par une personne (« c'est saisi ») et pourtant inchangée : close comme avant, exception.
    await base.sql`truncate gestes, tickets, envois, intentions_action restart identity cascade`;
    await reglages({ geste_adresse: 'confirme' });
    const id2 = await fiche();
    commande = { ...commande, adresse: ANCIENNE };
    await ecriture('ombre').traiterGestes();
    assert.equal((await geste(id2)).etat, 'sans_objet');
  });

  it('fiche simulée (passage d\'ombre, position `ombre`) : jamais sélectionnée, jamais un appel, même tout ouvert', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui', envoi_actif: 'oui' });
    const id = await fiche({ position: 'ombre' });
    await assert.rejects(base.sql`update gestes set etat = 'confirme', confirme_par = ${MYRIAM}, confirme_le = now() where id = ${id}`, /gestes_simule/, 'une fiche simulée n\'est jamais confirmable');
    assert.deepEqual((await confirmerGeste(base.db, id, MYRIAM, HORLOGE)).ok, false);
    await ecriture('envoi').traiterGestes();
    assert.deepEqual(appels, []);
    assert.deepEqual(await tickets(), []);
  });

  it('faits changés à la relecture : nouveau message de la cliente, état Futurlog, adresse inchangée, pays changé ; clos sans appel, exception', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    const cas: [string, () => void, string, typeof ANCIENNE?][] = [
      ['nouveau_message', () => { fil = decoderFil({ id: FIL, historyId: '2', messages: [msgClient('m1', '2026-11-19T08:00:00Z', 'Adresse.'), msgClient('m2', '2026-11-19T09:00:00Z', 'Finalement non.')] }); }, 'nouveau_message'],
      // COLISE-1216 : 25 et 30 sans colis restent permis ; colisée (35 relu 30 avec colis), trop tard.
      ['etat_change', () => { suivi = { etats: [30, 30], colise: true, colis: [{ numeroSuivi: 'X1', url: null, dateExpedition: null }] }; }, 'etat_change'],
      ['adresse_inchangee', () => {}, 'adresse_inchangee', NOUVELLE],
      ['pays_change', () => { commande = { ...commande, adresse: { ...NOUVELLE, countryCode: 'BE' } }; }, 'pays_change'],
      // Revue du lot D, S6 : remboursée, montant remboursé illisible, retour ouvert entre le clic et le passage.
      ['remboursee', () => { commande = { ...commande, dejaRembourse: '30.00' }; }, 'deja_fait'],
      ['rembourse_illisible', () => { commande = { ...commande, dejaRembourse: null }; }, 'deja_fait'],
      ['retour_ouvert', () => { commande = { ...commande, retours: ['OPEN'] }; }, 'deja_fait'],
    ];
    for (const [nom, poser, motif, empreinte] of cas) {
      await base.sql`truncate gestes, tickets restart identity cascade`;
      await base.sql`delete from decisions where route = 'exception' and message_gmail like 'geste:%'`;
      fil = decoderFil({ id: FIL, historyId: '1', messages: [msgClient('m1', '2026-11-19T08:00:00Z', 'Adresse.')] });
      suivi = { etats: [1], colise: false, colis: [] };
      commande = { ...commande, adresse: NOUVELLE, dejaRembourse: '0.00', retours: [] };
      poser();
      const id = await fiche(empreinte === undefined ? {} : { empreinte });
      appels = [];
      await ecriture().traiterGestes();
      assert.ok(!appels.includes('ticket'), nom);
      const g = await geste(id);
      assert.deepEqual([g.etat, g.detail], ['sans_objet', motif], nom);
      assert.deepEqual(await exceptions(), [`geste:${id}:${motif}=geste_${motif}`], nom);
      assert.deepEqual(await tickets(), [], nom);
    }
  });

  it('constat « Futurlog l\'a fait » : geste fait, T58 planifiée avec le transporteur relu, hors de dus(), envoyée par traiterGestes sous la porte du geste', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    await ecriture().traiterGestes();
    await base.sql`update gestes set constat = 'futurlog_fait', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
    suivi = { etats: [30], colise: true, colis: [{ numeroSuivi: 'X1', url: null, dateExpedition: null, transporteur: 'CPR_72A' }] };
    // Envoi depuis l'application coupé entre-temps : le constat s'écrit (rien dehors), la réponse attend sous sa porte.
    await reglages({ envoi_manuel_actif: 'non' });
    appels = [];
    const e = ecriture('envoi');
    await e.traiterGestes();
    assert.deepEqual(appels, ['suivi', 'fil'], 'constat : transporteur relu ; réponse : fil relu, porte fermée, rien envoyé');
    const g = await geste(id);
    assert.deepEqual([g.etat, g.etape], ['fait', null]);
    assert.deepEqual(await lignesEnvois(), ['T58:planifie:CPR_72A']);
    assert.equal(e.comptes.reponse_geste_porte_envoi_manuel_coupe, 1);
    const dus = await depotReel(base.db, passageId, 'v').dus(HORLOGE);
    assert.deepEqual(dus.map((l) => l.codeMessage), [], 'executerDus ne voit jamais la réponse d\'un geste');
    await e.executerDus();
    assert.deepEqual(await lignesEnvois(), ['T58:planifie:CPR_72A']);
    // D10 : un e-mail précédent du dossier, parti sur le même message, annonçait la suite (rôle attente de Futurlog) : la réponse prend le sujet de
    // son événement, sinon elle serait refusée `sujet_pris`.
    await base.sql`insert into etapes_conversation (dossier_id, evenement, source, etape_avant, etape_apres, code_modele, issue, version_moteur, sujet)
      values (${dossierId}, 'message:m1.0', 'moteur', 'initiale', 'initiale', 'T54', 'envoye', 'v', 'message:m1')`;
    // Porte rouverte : la réponse part, une fois, à la cliente.
    await reglages({ envoi_manuel_actif: 'oui' });
    appels = [];
    const e2 = ecriture('ombre');
    await e2.traiterGestes();
    await e2.traiterGestes();
    assert.deepEqual(messages.map((m) => m.destinataire), [CLIENTE]);
    assert.match(messages[0]!.message, /récupéré par Colis Privé\./, 'code transporteur traduit par la table fixe');
    assert.doesNotMatch(messages[0]!.message, /CPR_72A/, 'jamais le code brut à la cliente');
    assert.deepEqual(await lignesEnvois(), ['T58:envoye:CPR_72A']);
    assert.deepEqual((await base.sql`select code_modele, sujet from etapes_conversation where code_modele = 'T58'`).map((r) => `${r.code_modele}:${r.sujet}`), [`T58:modification_confirmee:${id}`]);
  });

  // V5-F7-NON-LEVE (décision par délégation, docs/decisions-delegation.md) : le ticket F7 se lève comme le F6, dans la transaction de l'issue du geste d'adresse.
  const ticketsAvecDetail = async () => (await base.sql`select code_action, statut, detail from tickets order by id`).map((t) => `${t.code_action}:${t.statut}:${t.detail}`);
  it('F7 : geste d\'adresse fait (T58 planifiée) : le ticket F7 est levé (adresse_faite), jamais avant', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    await ecriture().traiterGestes();
    assert.deepEqual(await ticketsAvecDetail(), ['F7:cree:null'], 'F7 ouvert tant que Futurlog n\'a pas répondu');
    await base.sql`update gestes set constat = 'futurlog_fait', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
    suivi = { etats: [1], colise: false, colis: [] };
    await ecriture('envoi').traiterGestes();
    assert.deepEqual([(await geste(id)).etat, (await geste(id)).etape], ['confirme', 'attente_transporteur']);
    assert.deepEqual(await ticketsAvecDetail(), ['F7:cree:null'], 'en attente du transporteur : pas encore fait, F7 ouvert');
    suivi = { etats: [30], colise: true, colis: [{ numeroSuivi: 'X1', url: null, dateExpedition: null, transporteur: 'CPR_72A' }] };
    await ecriture('envoi').traiterGestes();
    assert.equal((await geste(id)).etat, 'fait');
    assert.deepEqual(await ticketsAvecDetail(), ['F7:leve:adresse_faite']);
  });
  it('F7 : geste d\'adresse « trop tard » (constat de Futurlog) : le ticket F7 est levé (adresse_trop_tard), l\'exception du geste reste à traiter', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    await ecriture().traiterGestes();
    await base.sql`update gestes set constat = 'futurlog_trop_tard', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
    await ecriture('envoi').traiterGestes();
    assert.equal((await geste(id)).etat, 'trop_tard');
    assert.deepEqual(await ticketsAvecDetail(), ['F7:leve:adresse_trop_tard']);
    assert.deepEqual((await exceptions()).map((x) => x.split('=')[1]), ['geste_trop_tard']);
  });
  it('F7 : seul le F7 de la commande du geste est levé, celui d\'une autre commande du même dossier reste ouvert', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    await ecriture().traiterGestes();
    const [autre] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, dossier_id, statut) values (${passageId}, ${decisionId}, '#99999', 'F7', ${dossierId}, 'cree') returning id`;
    await base.sql`update gestes set constat = 'futurlog_trop_tard', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
    await ecriture('envoi').traiterGestes();
    assert.deepEqual((await base.sql`select commande, statut, detail from tickets order by id`).map((t) => `${t.commande}:${t.statut}:${t.detail}`), ['#15432:leve:adresse_trop_tard', '#99999:cree:null']);
    assert.ok(autre);
  });

  // F7-SANS-OBJET-NON-LEVE (lot L1, décision par délégation) : un geste d'adresse conclu `sans_objet` lève le F7 `cree` de sa commande (`adresse_sans_objet`), sans e-mail ;
  // l'exception du geste reste à traiter. Écart relu (colis remis) et « Je reprends la main » lu au passage.
  it('F7 : geste d\'adresse sans objet par écart relu (colis remis, 40) : seul le F7 de la commande du geste est levé (adresse_sans_objet), exception gardée, aucun e-mail', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    suivi = { etats: [1], colise: false, colis: [] };
    const id = await fiche();
    await ecriture().traiterGestes();
    await base.sql`update gestes set constat = 'futurlog_fait', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
    await ecriture().traiterGestes();
    assert.equal(await gesteA(id), 'confirme:attente_transporteur');
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, dossier_id, statut) values (${passageId}, ${decisionId}, '#99999', 'F7', ${dossierId}, 'cree'), (${passageId}, ${decisionId}, '#15432', 'F6', ${dossierId}, 'cree')`;
    assert.deepEqual(await ticketsAvecDetail(), ['F7:cree:null', 'F7:cree:null', 'F6:cree:null']);
    suivi = { etats: [40], colise: true, colis: [{ numeroSuivi: 'X1', url: null, dateExpedition: null, transporteur: 'CPR_72A' }] };
    await ecriture('envoi').traiterGestes();
    assert.equal((await geste(id)).etat, 'sans_objet');
    assert.deepEqual(await ticketsAvecDetail(), ['F7:leve:adresse_sans_objet', 'F7:cree:null', 'F6:cree:null'], 'F7 de la commande levé ; autre commande et autre code intacts');
    assert.deepEqual((await exceptions()).map((x) => x.split('=')[1]), ['geste_colis_parti']);
    assert.deepEqual(await lignesEnvois(), [], 'aucun e-mail');
  });
  // Corrections de la vague 6 (décision par délégation, à vérifier par Simon) : « Je reprends la main » pendant que la demande attend Futurlog (attente_constat_f7) ne
  // lève PAS le F7 : Futurlog a reçu la demande et n'a pas répondu ; le ticket reste ouvert, la demande ne se clôt pas à J+31, et le clic « Réclamation réglée »,
  // refusé tant que le geste attend, est permis une fois le geste conclu.
  it('F7 : « Je reprends la main » lu au passage (demande à Futurlog en attente) : geste sans objet `repris`, F7 laissé `cree`, réglable ensuite par le clic', async () => {
    await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
    const id = await fiche();
    await ecriture().traiterGestes();
    assert.deepEqual(await ticketsAvecDetail(), ['F7:cree:null']);
    const [t] = await base.sql`select id from tickets`;
    assert.equal(await reglerReclamation(base.db, { auteur: MYRIAM, dossierId, ticketId: t!.id as number, verifie: true }), 'geste_en_cours', 'geste en attente de Futurlog : clic refusé');
    await base.sql`update gestes set constat = 'repris', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
    await ecriture('envoi').traiterGestes();
    assert.deepEqual([(await geste(id)).etat, (await geste(id)).detail], ['sans_objet', 'repris']);
    assert.deepEqual(await ticketsAvecDetail(), ['F7:cree:null'], 'Futurlog n\'a pas répondu : aucune levée');
    assert.equal(await reglerReclamation(base.db, { auteur: MYRIAM, dossierId, ticketId: t!.id as number, verifie: true }), 'leve');
    assert.deepEqual(await ticketsAvecDetail(), ['F7:leve:constat_equipe']);
  });

  it('vague 6 : « Je reprends la main » sur une annulation en attente de Futurlog : F6 et F7 de la commande laissés `cree` ; le F6 se règle ensuite par le clic', async () => {
    await reglages(OUVERT_CONFIRME);
    decorH13();
    const id = await annulation();
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteA(id), 'attente_futurlog:attente_constat_f6');
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, dossier_id, statut) values (${passageId}, ${decisionId}, '#15432', 'F7', ${dossierId}, 'cree')`;
    assert.deepEqual(await ticketsAvecDetail(), ['F6:cree:null', 'F7:cree:null']);
    const [f6] = await base.sql`select id from tickets where code_action = 'F6'`;
    assert.equal(await reglerReclamation(base.db, { auteur: MYRIAM, dossierId, ticketId: f6!.id as number, verifie: true }), 'geste_en_cours', 'annulation en attente : clic refusé');
    await base.sql`update gestes set constat = 'repris', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
    await ecriture('ombre').traiterGestes();
    assert.equal((await geste(id)).etat, 'sans_objet');
    assert.deepEqual(await ticketsAvecDetail(), ['F6:cree:null', 'F7:cree:null'], 'Futurlog n\'a pas répondu ; un geste d\'annulation ne lève jamais un F7');
    assert.equal(await reglerReclamation(base.db, { auteur: MYRIAM, dossierId, ticketId: f6!.id as number, verifie: true }), 'leve', 'geste conclu : le clic lève le F6');
    assert.deepEqual(await ticketsAvecDetail(), ['F6:leve:constat_equipe', 'F7:cree:null']);
  });

  it('vague 6 : annulation conclue sans objet après la réponse « fait » de Futurlog (écart relu à orderCancel) : F6 levé (annulation_sans_objet), F7 de la commande intact', async () => {
    await reglages(OUVERT_CONFIRME);
    decorH13();
    const id = await annulation();
    await jusquAAnnulation(id, 'ombre');
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, dossier_id, statut) values (${passageId}, ${decisionId}, '#15432', 'F7', ${dossierId}, 'cree')`;
    const envoisAvant = await lignesEnvois();
    commande = null;
    await ecriture('ombre').traiterGestes();
    assert.deepEqual([(await geste(id)).etat, (await geste(id)).detail], ['sans_objet', 'commande_introuvable']);
    assert.deepEqual(await ticketsAvecDetail(), ['F6:leve:annulation_sans_objet', 'F7:cree:null']);
    assert.equal(appels.filter((a) => a === 'annuler').length, 0, 'aucun orderCancel');
    assert.deepEqual(await lignesEnvois(), envoisAvant, 'aucun e-mail de plus');
  });

  // Revue du lot D, S1 ; H13 : constat au cas nominal (état 1, aucun colis) ou code transporteur inconnu : aucune T58 planifiée, la fiche attend le
  // transporteur (attente_transporteur), aucun e-mail. La garde à l'envoi (rendu:transporteur_inconnu) reste en place pour une ligne déjà écrite.
  for (const [nom, colis] of [
    ['état 1, aucun colis (S1)', []],
    ['code transporteur inconnu', [{ numeroSuivi: 'X1', url: null, dateExpedition: null, transporteur: 'COLISPRIVE' }]],
  ] as const) {
    it(`T58, ${nom} : jamais planifiée, attente du transporteur, aucun e-mail`, async () => {
      await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
      const id = await fiche();
      await ecriture().traiterGestes();
      await base.sql`update gestes set constat = 'futurlog_fait', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
      suivi = { etats: colis.length === 0 ? [1] : [30], colise: colis.length > 0, colis };
      await ecriture().traiterGestes();
      assert.deepEqual(await lignesEnvois(), []);
      assert.deepEqual(await exceptionsEnvoi(), []);
      assert.deepEqual(messages, []);
      const g = await geste(id);
      assert.deepEqual([g.etat, g.etape], ['confirme', 'attente_transporteur']);
    });
  }

  // Revue du lot D, S2 et S3 : la réponse d'un geste fait n'est reprise par aucune nouvelle décision du fil ; un message arrivé après (de la cliente ou de
  // l'équipe) l'annule AVEC une exception relue en base, jamais en silence (sinon personne ne sait que Futurlog a changé l'adresse sans que la cliente le sache).
  for (const [nom, suivant] of [
    ['message de la cliente (S2)', () => msgClient('m2', '2026-11-19T10:00:00Z', 'Finalement, gardez l\'ancienne adresse.')],
    ['réponse de l\'équipe dans Gmail, label SENT (S3)', () => ({ ...msgClient('m2', '2026-11-19T10:00:00Z', 'C\'est noté.'), labelIds: ['SENT'], payload: { ...msgClient('m2', '2026-11-19T10:00:00Z', 'C\'est noté.').payload, headers: [{ name: 'From', value: `SAV <${BOITE}>` }, { name: 'To', value: CLIENTE }, { name: 'Subject', value: 'Re: Commande 15432' }, { name: 'Message-ID', value: '<m2@exemple.test>' }] } })],
  ] as const) {
    it(`réponse T58 d'un geste fait, ${nom} arrivé après : annulée AVEC exception envoi_annule_nouveau_message, aucun e-mail`, async () => {
      await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
      const id = await fiche();
      await ecriture().traiterGestes();
      fil = decoderFil({ id: FIL, historyId: '2', messages: [msgClient('m1', '2026-11-19T08:00:00Z', 'Bonjour, je me suis trompée d\'adresse pour la commande #15432.'), suivant()] });
      await base.sql`update gestes set constat = 'futurlog_fait', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
      suivi = { etats: [30], colise: true, colis: [{ numeroSuivi: 'X1', url: null, dateExpedition: null, transporteur: 'CPR_72A' }] };
      await ecriture().traiterGestes();
      assert.deepEqual([(await geste(id)).etat], ['fait']);
      assert.deepEqual(await lignesEnvois(), ['T58:annule:CPR_72A']);
      assert.deepEqual(await exceptionsEnvoi(), ['envoi_annule_nouveau_message'], 'exception relue en base');
      assert.deepEqual(messages, []);
    });
  }
  // Lot V5 (D-V5, décision 13) : la réponse d'un geste fait (T58) suit le dernier message de la cliente quand chacun de ses messages postérieurs, citation
  // retirée, est un remerciement seul (même prédicat que le routeur : core/route.ts remerciementSeul, images en ligne comprises) ; sinon l'annulation
  // `nouveau_message` avec exception, comme avant.
  const CITATION_T54 = '\n\nLe 19 novembre 2026 à 08:30, Brow.X Professionnel a écrit :\n> Nous avons demandé la modification de l\'adresse à Futurlog.';
  const imageEnLigne = (id: string, quand: string, texte: string, ko: number) => {
    const m = msgClient(id, quand, texte);
    return { ...m, payload: { mimeType: 'multipart/related', headers: m.payload.headers, body: {}, parts: [
      { mimeType: 'text/plain', headers: [], body: m.payload.body },
      { mimeType: 'image/png', filename: 'signature.png', headers: [{ name: 'Content-Disposition', value: 'inline; filename="signature.png"' }], body: { attachmentId: `att-${id}`, size: ko * 1024 } },
    ] } };
  };
  for (const [nom, suivants, issue] of [
    ['« Merci beaucoup »', () => [msgClient('m2', '2026-11-19T10:00:00Z', 'Merci beaucoup')], 'envoye'],
    ['« Merci » sous la citation de notre message', () => [msgClient('m2', '2026-11-19T10:00:00Z', `Merci${CITATION_T54}`)], 'envoye'],
    // Revue de la vague 3 : une demande écrite SOUS la citation (stripQuoted ne la rend pas) n'est pas un remerciement seul : annulée avec exception, comme le routeur.
    ['« Merci » puis la citation, puis « Et ma commande 15401 ? » dessous', () => [msgClient('m2', '2026-11-19T10:00:00Z', `Merci${CITATION_T54}\n\nEt ma commande 15401 ?`)], 'annule'],
    ['« Merci » puis la citation, puis une demande sans « ? » dessous', () => [msgClient('m2', '2026-11-19T10:00:00Z', `Merci${CITATION_T54}\n\nAnnulez aussi ma commande 15401 svp`)], 'annule'],
    ['deux remerciements de suite (cible : le dernier)', () => [msgClient('m2', '2026-11-19T10:00:00Z', 'Merci'), msgClient('m3', '2026-11-19T11:00:00Z', 'Merci beaucoup !')], 'envoye'],
    ['« Merci, et l\'adresse ? » (une demande)', () => [msgClient('m2', '2026-11-19T10:00:00Z', 'Merci, et l\'adresse ?')], 'annule'],
    ['un remerciement puis une demande', () => [msgClient('m2', '2026-11-19T10:00:00Z', 'Merci'), msgClient('m3', '2026-11-19T11:00:00Z', 'Et mon colis arrive quand ?')], 'annule'],
    ['une demande puis un remerciement', () => [msgClient('m2', '2026-11-19T10:00:00Z', 'Et mon colis arrive quand ?'), msgClient('m3', '2026-11-19T11:00:00Z', 'Merci')], 'annule'],
    ['« Merci » avec une image en ligne de 49 Ko (pièce possible)', () => [imageEnLigne('m2', '2026-11-19T10:00:00Z', 'Merci', 49)], 'annule'],
    ['« Merci » avec une image en ligne de 3 Ko (signature)', () => [imageEnLigne('m2', '2026-11-19T10:00:00Z', 'Merci', 3)], 'envoye'],
  ] as const) {
    it(`lot V5 : réponse T58 d'un geste fait, après ${nom} de la cliente : ${issue === 'envoye' ? 'part une fois, en réponse au dernier message' : 'annulée AVEC exception envoi_annule_nouveau_message'}`, async () => {
      await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
      const id = await fiche();
      await ecriture().traiterGestes();
      const apres = suivants();
      fil = decoderFil({ id: FIL, historyId: '2', messages: [msgClient('m1', '2026-11-19T08:00:00Z', 'Bonjour, je me suis trompée d\'adresse pour la commande #15432.'), ...apres] });
      await base.sql`update gestes set constat = 'futurlog_fait', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
      suivi = { etats: [30], colise: true, colis: [{ numeroSuivi: 'X1', url: null, dateExpedition: null, transporteur: 'CPR_72A' }] };
      const e = ecriture();
      await e.traiterGestes();
      await e.traiterGestes();
      assert.deepEqual([(await geste(id)).etat], ['fait']);
      if (issue === 'envoye') {
        assert.deepEqual(await lignesEnvois(), ['T58:envoye:CPR_72A']);
        assert.deepEqual(await exceptionsEnvoi(), []);
        assert.deepEqual(messages.map((m) => [m.destinataire, m.repondA]), [[CLIENTE, `<${apres.at(-1)!.id}@exemple.test>`]], 'une seule réponse, au dernier message');
      } else {
        assert.deepEqual(await lignesEnvois(), ['T58:annule:CPR_72A']);
        assert.deepEqual(await exceptionsEnvoi(), ['envoi_annule_nouveau_message']);
        assert.deepEqual(messages, []);
      }
    });
  }
  // ---------- H13, lot X : annulation et remboursement par le service, préparation réelle ----------
  // Doublures : commande relue (cancelledAt posé par le faux orderCancel), résultat du job, relecture avant refundCreate (totalRefundedSet monté par le
  // faux refundCreate). Aucun appel réel ; preuves posées seulement dans cette base jetable.
  const JOB = 'gid://shopify/OrderCancelJobResult/7';
  const TRANSACTION = 'gid://shopify/OrderTransaction/9001';
  const MONTANTS = { devise: 'EUR', devisePaiement: 'EUR', devisesLues: ['EUR'], taxesIncluses: true, statutFinancier: 'PAID', totalPaye: 3000, sousTotal: 2500, remises: 0, taxes: 0, dejaRembourse: 0, port: 500, remboursements: [], lignes: [{ total: 2500 }] };
  const OUVERT_CONFIRME = { geste_annulation: 'confirme', geste_remboursement: 'confirme', envoi_manuel_actif: 'oui', preuve_ordercancel_sans_remboursement: 'oui', preuve_refundcreate: 'oui' };
  const OUVERT_AUTO = {
    ...OUVERT_CONFIRME, geste_annulation: 'auto', geste_remboursement: 'auto', envoi_actif: 'oui', gestes_max_par_jour: '5',
    remboursement_auto_max_centimes: '5000', remboursement_auto_max_jour_centimes: '10000',
  };
  let rembourse: number;
  function decorH13(o: { effetDeBord?: number; financier?: string } = {}) {
    rembourse = 0;
    montants = MONTANTS;
    job = { fini: true, statut: 'SUCCEEDED', codeErreur: null, annulee: true, rembourse: null };
    annuler = async () => {
      commande = { ...commande, annulee: true, financier: o.financier ?? 'PAID', dejaRembourse: ((o.effetDeBord ?? 0) / 100).toFixed(2) };
      rembourse = o.effetDeBord ?? 0;
      return { issue: 'ok', valeur: { job: 'gid://shopify/Job/1', resultat: JOB, fini: false, statut: 'STARTED' } };
    };
    relu = () => ({ id: commande.id, numero: '#15432', annulee: commande.annulee, statutFinancier: 'PAID', remboursable: true, devisePaiement: 'EUR',
      dejaRembourseCentimes: rembourse, suggereCentimes: 3000 - rembourse, transactions: [{ gateway: 'shopify_payments', parentId: TRANSACTION, maxCentimes: 3000 - rembourse }] });
    remboursement = async (d) => {
      rembourse += Math.round(Number(d.montant) * 100);
      return { issue: 'ok', valeur: { refundId: 'gid://shopify/Refund/77' } };
    };
  }
  async function annulation(auto = false): Promise<number> {
    await base.sql`update passages set version_api_shopify = '2026-10' where id = ${passageId}`;
    await base.sql`update decisions set motif = 'intention_annulation_sans_flux' where id = ${decisionId}`;
    const c = await creerGeste(base.db, { dossierId, decisionId, filId: FIL, messageGmail: 'm1', commande: '#15432', type: 'annulation', voie: 'ticket_f6', position: auto ? 'auto' : 'confirme' });
    if (!auto) assert.equal((await confirmerGeste(base.db, c.id, MYRIAM, HORLOGE)).ok, true);
    return c.id;
  }
  const gesteA = async (id: number) => { const g = await geste(id); return `${g.etat}:${g.etape ?? '-'}`; };
  // Premier clic vaut preuve : preuves posées (parametres) et lignes du journal écrites par le premier clic (auteur, clé).
  const preuvesPosees = async () => (await base.sql`select cle, valeur from parametres where cle like 'preuve_%' order by cle`).map((p) => `${p.cle}=${p.valeur}`);
  const journalPreuves = async () => (await base.sql`select auteur, cle, avant, apres from journal_reglages where motif = 'premier_clic' order by id`).map((j) => `${j.auteur}:${j.cle}:${j.avant ?? '-'}>${j.apres}`);
  const fichesR = async () => (await base.sql`select etat, regle, geste_id, montant_propose_centimes, difference_relue_centimes, faite_par_service, refund_id from fiches_remboursement where not simulee order by id`)
    .map((f) => `${f.etat}:${f.regle}:${f.geste_id ?? '-'}:${f.montant_propose_centimes ?? '-'}:${f.difference_relue_centimes ?? '-'}:${f.faite_par_service}:${f.refund_id ?? '-'}`);
  const exceptionsH13 = async () => (await base.sql`select motif from decisions where route = 'exception' and message_gmail ~ '^(geste|remboursement):' order by id`).map((r) => r.motif as string);
  // Trois passages jusqu'à l'annulation : ticket F6 (état 1), état 6 relu, orderCancel puis job relu et fiche rattachée.
  async function jusquAAnnulation(id: number, mode: 'ombre' | 'envoi') {
    await ecriture(mode).traiterGestes();
    assert.equal(await gesteA(id), 'attente_futurlog:attente_constat_f6', JSON.stringify([await geste(id), appels, await exceptionsH13()]));
    await ecriture(mode).traiterGestes();
    assert.equal(await gesteA(id), 'attente_futurlog:attente_constat_f6', 'état 1 encore : on attend Futurlog');
    suivi = { etats: [6], colise: false, colis: [] };
    await ecriture(mode).traiterGestes();
    assert.equal(await gesteA(id), 'confirme:ordercancel_apres_f6', 'état 6 relu : « Futurlog a annulé », sans personne');
    return ecriture(mode);
  }

  it('H13, annulation en position confirmée de bout en bout : F6, T54, état 6 lu, orderCancel une fois, fiche rattachée, refundCreate après « Je valide », T53 ; rien rejoué', async () => {
    await reglages(OUVERT_CONFIRME);
    decorH13();
    const id = await annulation();
    const e = await jusquAAnnulation(id, 'ombre');
    await e.traiterGestes();
    assert.equal(await gesteA(id), 'fait:-');
    assert.deepEqual((await base.sql`select type, resultat from intentions_action`).map((r) => `${r.type}=${r.resultat}`), [`geste:${id}:ordercancel=${JOB}`], 'intention écrite, résultat du job gardé');
    assert.deepEqual(await fichesR(), [`a_valider:annulation_avant_expedition:${id}:3000:-:false:-`], 'fiche réelle rattachée, rien remboursé sans clic');
    assert.equal(appels.filter((a) => a === 'annuler').length, 1);
    assert.equal(appels.filter((a) => a === 'rembourser').length, 0, 'position confirmée : aucun remboursement sans « Je valide »');
    const [f] = await base.sql`select id from fiches_remboursement`;
    assert.equal((await validerFiche(base.db, { id: f!.id, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
    await ecriture('ombre').traiterGestes();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1);
    assert.deepEqual(demandes.map((d) => [d.montant, d.gateway, d.parentId, d.fiche]), [['30.00', 'shopify_payments', TRANSACTION, f!.id]]);
    assert.match(demandes[0]!.cle, /^[0-9a-f-]{36}$/);
    assert.deepEqual(await fichesR(), [`faite:annulation_avant_expedition:${id}:3000:3000:true:gid://shopify/Refund/77`]);
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T53:envoye:-'], 'T54 après F6, T53 après le remboursement relu');
    assert.ok(messages.some((m) => /30,00/.test(m.message) && /annulée et remboursée/.test(m.message)), 'T53 porte la hausse relue');
    for (let i = 0; i < 2; i++) await ecriture('ombre').traiterGestes();
    assert.equal(appels.filter((a) => a === 'annuler').length, 1, 'jamais un second orderCancel');
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1, 'jamais deux remboursements');
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T53:envoye:-']);
    assert.deepEqual(await exceptionsH13(), []);
  });

  it('H13, position automatique, plafonds posés, passage planifié en envoi : la même chaîne sans aucun clic ; en ombre, rien', async () => {
    await reglages(OUVERT_AUTO);
    decorH13();
    const id = await annulation(true);
    for (const mode of ['ombre', 'brouillon'] as const) await ecriture(mode).traiterGestes();
    assert.deepEqual(appels, [], 'automatique : jamais dans un passage d\'ombre ou de brouillon (dont « manuels »)');
    const e = await jusquAAnnulation(id, 'envoi');
    await e.traiterGestes();
    assert.equal(await gesteA(id), 'fait:-');
    assert.deepEqual(await fichesR(), [`faite:annulation_avant_expedition:${id}:3000:3000:true:gid://shopify/Refund/77`]);
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T53:envoye:-']);
    assert.deepEqual([appels.filter((a) => a === 'annuler').length, appels.filter((a) => a === 'rembourser').length], [1, 1]);
    await ecriture('envoi').traiterGestes();
    assert.deepEqual([appels.filter((a) => a === 'annuler').length, appels.filter((a) => a === 'rembourser').length], [1, 1]);
  });

  it('H13, remboursement automatique borné : au-delà du plafond par remboursement ou du jour, ou plafond vide : aucun appel, la fiche attend une personne', async () => {
    for (const [nom, plafonds] of [['par remboursement', { remboursement_auto_max_centimes: '2999' }], ['du jour', { remboursement_auto_max_jour_centimes: '2999' }],
      ['vide', { remboursement_auto_max_centimes: 'aucun' }]] as const) {
      await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action, parametres restart identity cascade`;
      commande = { ...commande, annulee: false, financier: 'PAID', dejaRembourse: '0.00' };
      suivi = { etats: [1], colise: false, colis: [] };
      appels = [];
      await reglages({ ...OUVERT_AUTO, ...plafonds });
      decorH13();
      const id = await annulation(true);
      await (await jusquAAnnulation(id, 'envoi')).traiterGestes();
      await ecriture('envoi').traiterGestes();
      assert.equal(appels.filter((a) => a === 'rembourser').length, 0, nom);
      assert.deepEqual(await fichesR(), [`a_valider:annulation_avant_expedition:${id}:3000:-:false:-`], nom);
    }
  });

  // REMBOURSEMENT-EQUIPE-1219 : fiche née du bouton « Rembourser » d'une personne (règle `demande_equipe`, montant saisi 12,50 € sur 30,00 €). Le
  // service la rembourse au clic seulement, en position « à confirmer » : un seul refundCreate, le montant saisi exact sur la transaction relue, aucune
  // confirmation à la cliente ; jamais en automatique ; au-delà de ce qui reste, plusieurs paiements, déjà remboursé depuis : rendue, aucun appel ;
  // issue inconnue jamais rejouée.
  async function decorEquipe(o: { reglages?: Record<string, string>; valider?: boolean; centimes?: number } = {}): Promise<number> {
    await base.sql`update passages set version_api_shopify = '2026-10' where id = ${passageId}`;
    await reglages(o.reglages ?? { geste_remboursement: 'confirme', envoi_manuel_actif: 'oui' });
    rembourse = 0;
    relu = () => ({ id: commande.id, numero: '#15432', annulee: false, statutFinancier: rembourse > 0 ? 'PARTIALLY_REFUNDED' : 'PAID', remboursable: true, devisePaiement: 'EUR',
      dejaRembourseCentimes: rembourse, suggereCentimes: 3000 - rembourse, transactions: [{ gateway: 'shopify_payments', parentId: TRANSACTION, maxCentimes: 3000 - rembourse }] });
    remboursement = async (d) => {
      rembourse += Math.round(Number(d.montant) * 100);
      return { issue: 'ok', valeur: { refundId: 'gid://shopify/Refund/78' } };
    };
    const c = await creerFicheEquipe(base.db, { dossierId, commande: '#15432', centimes: o.centimes ?? 1250, dejaRembourseCentimes: 0, totalPayeCentimes: 3000, auteur: MYRIAM, motif: 'Geste commercial décidé' });
    assert.equal(c.issue, 'creee');
    if (o.valider !== false) assert.equal((await validerFiche(base.db, { id: c.id, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
    return c.id;
  }
  const ficheEquipe = async (id: number) => {
    const [f] = await base.sql`select etat, montant_propose_centimes, difference_relue_centimes, faite_par_service, refund_id, detail from fiches_remboursement where id = ${id}`;
    return `${f!.etat}:${f!.montant_propose_centimes}:${f!.difference_relue_centimes ?? '-'}:${f!.faite_par_service}:${f!.refund_id ?? '-'}:${f!.detail ?? '-'}`;
  };
  const nbRembourser = () => appels.filter((a) => a === 'rembourser').length;

  it('demande de l\'équipe, « Je valide » en position à confirmer : UN refundCreate du montant saisi exact (12.50) sur la transaction relue, rien à la cliente ; jamais rejoué', async () => {
    const id = await decorEquipe();
    await ecriture('ombre').traiterGestes();
    assert.equal(nbRembourser(), 1);
    assert.deepEqual(demandes.map((d) => [d.montant, d.gateway, d.parentId, d.fiche, d.orderId]), [['12.50', 'shopify_payments', TRANSACTION, id, 'gid://shopify/Order/1']]);
    assert.ok(!appels.includes('montants'), 'aucun recalcul de règle : le montant est celui de la personne');
    assert.equal(await ficheEquipe(id), 'faite:1250:1250:true:gid://shopify/Refund/78:-');
    assert.deepEqual(await lignesEnvois(), [], 'aucune confirmation à la cliente');
    assert.deepEqual(await preuvesPosees(), [], 'jamais la preuve du premier appel posée par une demande de l\'équipe');
    for (let i = 0; i < 2; i++) await ecriture('ombre').traiterGestes();
    assert.equal(nbRembourser(), 1, 'jamais deux remboursements');
    assert.deepEqual(await exceptionsH13(), []);
  });

  // REMBOURSER-ET-PREVENIR-1225 : la réponse vue au clic « Je valide » attend le remboursement, puis part seule, une fois.
  const TEXTE = 'Bonjour,\n\nNous avons effectué votre remboursement de 12,50 €.\n\nL’équipe';
  async function reponseLiee(ficheId: number): Promise<number> {
    const [m] = await requeteReserverEnvoiManuel(base.db, { filId: FIL, dossierId, auteur: MYRIAM, messageGmail: 'm1', demandeurHache: H, empreinte: empreinteTexte(TEXTE), messageId: `<rep-${ficheId}@boite.test>`, creeLe: HORLOGE });
    await requeteLierFiche(base.db, m!.id, ficheId);
    await requeteLierBrouillonManuel(base.db, m!.id, `b${ficheId}`);
    brouillons[`b${ficheId}`] = { ...decoderMessage({ id: `b${ficheId}`, labelIds: ['DRAFT'], internalDate: String(HORLOGE.getTime()),
      payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: BOITE }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Re: Commande 15432' }], body: { data: b64(`${LIGNE_MANUEL}\n${TEXTE}`) } } } as any), threadId: FIL };
    return m!.id;
  }
  const manuel = async (id: number) => { const [l] = await base.sql`select statut, detail from envois_manuels where id = ${id}`; return `${l!.statut}:${l!.detail ?? '-'}`; };
  const exceptionsManuel = async () => (await base.sql`select motif from decisions where message_gmail like 'manuel:%' order by id`).map((x) => x.motif as string);

  it('REMBOURSER-ET-PREVENIR-1225 : le service rembourse, relit, PUIS envoie la réponse vue au clic, dans le même passage ; une seule fois', async () => {
    const id = await decorEquipe();
    const m = await reponseLiee(id);
    await ecriture('ombre').traiterManuels();
    assert.equal(await manuel(m), 'planifie:-', 'avant le remboursement, elle attend');
    assert.equal(messages.length, 0);
    await ecriture('ombre').traiterGestes();
    assert.equal(await ficheEquipe(id), 'faite:1250:1250:true:gid://shopify/Refund/78:-');
    assert.equal(await manuel(m), 'envoye:-');
    assert.equal(messages.length, 1);
    assert.equal(messages[0]!.destinataire, CLIENTE);
    assert.ok(appels.indexOf('rembourser') < appels.indexOf('envoyer'), 'jamais l\'e-mail avant l\'argent');
    for (let i = 0; i < 2; i++) { await ecriture('ombre').traiterManuels(); await ecriture('ombre').traiterGestes(); }
    assert.equal(messages.length, 1);
    assert.equal(nbRembourser(), 1);
  });

  it('REMBOURSER-ET-PREVENIR-1225 : remboursé à la main, relu au même montant : elle part ; somme différente, non relue ou validation annulée : elle ne part pas, l\'équipe relit', async () => {
    const main = { geste_remboursement: 'coupe', envoi_manuel_actif: 'oui' };
    for (const [nom, faire, attendu, exception] of [
      ['même montant', (id: number) => marquerFaite(base.db, { id, auteur: MYRIAM, le: HORLOGE, relu: 1250 }), 'envoye:-', null],
      ['montant différent', (id: number) => marquerFaite(base.db, { id, auteur: MYRIAM, le: HORLOGE, relu: 900 }), 'annule:remboursement_different', 'manuel_remboursement_different'],
      ['non relu', (id: number) => marquerFaite(base.db, { id, auteur: MYRIAM, le: HORLOGE, relu: null }), 'annule:remboursement_non_relu', 'manuel_remboursement_non_relu'],
      ['validation annulée', (id: number) => annulerValidation(base.db, { id, auteur: MYRIAM, le: HORLOGE }), 'annule:remboursement_abandonne', 'manuel_remboursement_abandonne'],
    ] as const) {
      await base.sql`truncate fiches_remboursement, parametres, envois_manuels restart identity cascade`;
      await base.sql`delete from decisions where message_gmail like 'manuel:%'`;
      appels = []; messages = []; brouillons = {};
      const id = await decorEquipe({ reglages: main });
      const m = await reponseLiee(id);
      await ecriture('ombre').traiterManuels();
      await ecriture('ombre').traiterGestes();
      assert.equal(await manuel(m), 'planifie:-', `${nom} : attend`);
      assert.equal((await faire(id)).ok, true, nom);
      await ecriture('ombre').traiterManuels();
      assert.equal(await manuel(m), attendu, nom);
      assert.equal(messages.length, attendu === 'envoye:-' ? 1 : 0, nom);
      assert.deepEqual(await exceptionsManuel(), exception === null ? [] : [exception], nom);
      assert.equal(nbRembourser(), 0, nom);
    }
  });

  it('REMBOURSER-ET-PREVENIR-1225 : la cliente écrit avant le remboursement : il est fait, la réponse ne part pas (l\'équipe relit)', async () => {
    const id = await decorEquipe();
    const m = await reponseLiee(id);
    fil = decoderFil({ id: FIL, historyId: '2', messages: [msgClient('m1', '2026-11-19T08:00:00Z', 'Bonjour.'), msgClient('m2', '2026-11-19T12:30:00Z', 'Finalement, je préfère un échange.')] });
    await ecriture('ombre').traiterGestes();
    assert.match(await ficheEquipe(id), /^faite:1250:1250/);
    assert.equal(await manuel(m), 'annule:nouveau_message');
    assert.equal(messages.length, 0);
  });

  it('REMBOURSER-ET-PREVENIR-1225 : remboursement à faire par une personne, la cliente écrit pendant l\'attente : la réponse est annulée tout de suite, l\'équipe le voit', async () => {
    const id = await decorEquipe({ reglages: { geste_remboursement: 'coupe', envoi_manuel_actif: 'oui' } });
    const m = await reponseLiee(id);
    await ecriture('ombre').traiterManuels();
    assert.equal(await manuel(m), 'planifie:-', 'rien de neuf : elle attend');
    fil = decoderFil({ id: FIL, historyId: '2', messages: [msgClient('m1', '2026-11-19T08:00:00Z', 'Bonjour.'), msgClient('m2', '2026-11-19T12:30:00Z', 'Finalement, je préfère un échange.')] });
    await ecriture('ombre').traiterManuels();
    assert.equal(await manuel(m), 'annule:nouveau_message');
    assert.deepEqual([await exceptionsManuel(), messages.length, nbRembourser()], [['manuel_nouveau_message'], 0, 0]);
  });

  it('demande de l\'équipe sans clic, ou en automatique même cliquée et plafonds posés : aucun appel, la fiche attend', async () => {
    const auto = { geste_remboursement: 'auto', envoi_manuel_actif: 'oui', envoi_actif: 'oui', preuve_refundcreate: 'oui', remboursement_auto_max_centimes: 'sans_plafond', remboursement_auto_max_jour_centimes: 'sans_plafond' };
    for (const [nom, o] of [['sans clic', { valider: false }], ['automatique, non cliquée', { reglages: auto, valider: false }], ['automatique, cliquée', { reglages: auto }]] as const) {
      await base.sql`truncate fiches_remboursement, parametres restart identity cascade`;
      appels = []; demandes = [];
      const id = await decorEquipe(o);
      for (const mode of ['ombre', 'envoi'] as const) await ecriture(mode).traiterGestes();
      assert.equal(nbRembourser(), 0, nom);
      assert.match(await ficheEquipe(id), /^a_(valider|faire_shopify):1250:-:false:-:-$/, nom);
    }
  });

  it('demande de l\'équipe : au-delà de ce qui reste, plusieurs paiements, déjà remboursé depuis la fiche : rendue à une personne avec son code, aucun appel', async () => {
    const cas: [string, () => void, string][] = [
      ['depasse_le_reste', () => { const r = relu; relu = () => ({ ...r(), suggereCentimes: 1249 }); }, 'a_la_main_depasse_le_reste'],
      ['max de la transaction', () => { const r = relu; relu = () => ({ ...r(), transactions: [{ gateway: 'shopify_payments', parentId: TRANSACTION, maxCentimes: 1000 }] }); }, 'a_la_main_depasse_le_reste'],
      ['plusieurs_paiements', () => { const r = relu; relu = () => ({ ...r(), transactions: [...r().transactions, { gateway: 'manual', parentId: 'gid://shopify/OrderTransaction/9002', maxCentimes: 500 }] }); }, 'a_la_main_plusieurs_paiements'],
      ['deja_rembourse', () => { rembourse = 300; }, 'a_la_main_deja_rembourse'],
      ['devise', () => { const r = relu; relu = () => ({ ...r(), devisePaiement: 'CHF' }); }, 'a_la_main_devise'],
    ];
    for (const [nom, alterer, detail] of cas) {
      await base.sql`truncate fiches_remboursement, parametres restart identity cascade`;
      appels = []; demandes = [];
      const id = await decorEquipe();
      alterer();
      await ecriture('ombre').traiterGestes();
      assert.equal(nbRembourser(), 0, nom);
      assert.equal(await ficheEquipe(id), `a_faire_shopify:1250:-:false:-:${detail}`, nom);
      await ecriture('ombre').traiterGestes();
      assert.equal(nbRembourser(), 0, `${nom} : jamais repris`);
    }
  });

  it('demande de l\'équipe, issue inconnue de refundCreate : ambiguë, jamais rejouée ; relue au passage suivant (hausse égale au montant : faite)', async () => {
    const id = await decorEquipe();
    remboursement = async (d) => { rembourse += Math.round(Number(d.montant) * 100); return { issue: 'ambigu', code: 'delai' }; };
    await ecriture('ombre').traiterGestes();
    assert.equal(nbRembourser(), 1);
    assert.equal(await ficheEquipe(id), 'ambigu:1250:-:true:-:ambigu_delai');
    await ecriture('ombre').traiterGestes();
    assert.equal(nbRembourser(), 1, 'jamais rejouée');
    assert.equal(await ficheEquipe(id), 'faite:1250:1250:true:-:-', 'hausse relue égale au montant saisi');
  });

  it('demande de l\'équipe sur une demande à deux conversations (aucune conversation sûre) : remboursée au clic, refus sans exception de fil', async () => {
    await base.sql`insert into fils (id, etat, dernier_message) values (${FIL2}, 'AUTO', 'm9')`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${dossierId}, ${FIL2})`;
    const id = await decorEquipe();
    await ecriture('ombre').traiterGestes();
    assert.equal(nbRembourser(), 1, 'aucune conversation exigée : rien n\'est écrit à la cliente');
    assert.equal(await ficheEquipe(id), 'faite:1250:1250:true:gid://shopify/Refund/78:-');
    await base.sql`truncate fiches_remboursement restart identity cascade`;
    appels = []; demandes = [];
    const id2 = await decorEquipe({ centimes: 400 });
    const r = relu; relu = () => ({ ...r(), suggereCentimes: 100 });
    await ecriture('ombre').traiterGestes();
    assert.equal(nbRembourser(), 0);
    assert.equal(await ficheEquipe(id2), 'a_faire_shopify:400:-:false:-:a_la_main_depasse_le_reste');
  });

  // V5-T13-TROP-TARD (h12/auto-validations.md D-V5 « T13 après F6 ») : « trop tard » chez Futurlog après F6 et T54. T13 (code du routeur) est la réponse du geste
  // d'annulation, sous SA porte : planifiée seulement si la porte est ouverte à l'instant et si le suivi relu l'admet (30 colisée, 40, 55, 60).
  const COLIS_40 = [{ numeroSuivi: 'X1', url: null, dateExpedition: '2026-11-19', transporteur: 'CPR_72A' }];
  async function jusquAF6(position: 'auto' | 'confirme'): Promise<number> {
    await reglages(position === 'auto' ? OUVERT_AUTO : OUVERT_CONFIRME);
    decorH13();
    commandeRelue = { prenom: null, creeeLe: null, annulee: false, remboursement: false, retourExistant: false, articleRembourse: false, statutExpedition: 'UNFULFILLED' };
    const id = await annulation(position === 'auto');
    await ecriture('envoi').traiterGestes();
    assert.equal(await gesteA(id), 'attente_futurlog:attente_constat_f6');
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-']);
    return id;
  }
  it('T13 trop tard à 40, annulation automatique : planifiée sans exception, jamais vue de dus() (une ligne T13 du routeur, si), envoyée sous la porte du geste avec l\'événement trop_tard', async () => {
    const id = await jusquAF6('auto');
    suivi = { etats: [40, 40], colise: true, colis: COLIS_40 };
    plafondEnvois = 0; // la porte est ouverte, mais aucun envoi n'est permis ce passage : la ligne reste planifiée
    await ecriture('envoi').traiterGestes();
    assert.equal(await gesteA(id), 'trop_tard:-');
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T13:planifie:-']);
    assert.deepEqual(await exceptionsH13(), [], 'T13 planifiée : aucune exception du geste');
    const [h13] = await base.sql`select decision_id from envois where code_message = 'T13'`;
    assert.equal(h13!.decision_id, decisionId, 'la ligne porte la décision du geste, jamais une décision T13 du routeur');
    // Une ligne T13 du routeur (décision de code T13), sur un autre fil, reste vue de dus() : seule la ligne du geste en est exclue.
    const FIL3 = 'f0000000000000c3';
    await base.sql`insert into fils (id, etat, dernier_message) values (${FIL3}, 'AUTO', 'm9')`;
    const [d3] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, code_message, decide_le)
      values (${passageId}, ${FIL3}, 'm9', 'v', 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'commande_trop_avancee', '§3.1', false, ${dossierId}, ${H}, 'T13', now()) returning id`;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, au_plus_tot, dossier_id, demandeur_hache, commande)
      values (${passageId}, ${d3!.id}, ${FIL3}, 'm9', 'T13', 'client-trop-tard.fr.md', '<routeur-t13@exemple.test>', 'planifie', ${HORLOGE.toISOString()}::timestamptz, ${dossierId}, ${H}, '#15432')`;
    const dus = await depotReel(base.db, passageId, 'v').dus(new Date(HORLOGE.getTime() + 60_000));
    assert.deepEqual(dus.map((l) => [l.codeMessage, l.filId]), [['T13', FIL3]], 'executerDus ne voit que la T13 du routeur');
    const reponses = await depotGestesReel(base.db, passageId, 'v').reponsesDues(new Date(HORLOGE.getTime() + 60_000));
    assert.deepEqual(reponses.map((r) => [r.ligne.codeMessage, r.ligne.filId, r.geste?.id]), [['T13', FIL, id]], 'reponsesDues ne voit que la T13 du geste, avec son geste');
    await base.sql`delete from envois where fil_id = ${FIL3}`;
    plafondEnvois = 60;
    messages.length = 0;
    const e = ecriture('envoi');
    await e.traiterGestes();
    await e.traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T13:envoye:-']);
    assert.deepEqual(messages.map((m) => m.destinataire), [CLIENTE], 'une seule T13, à la cliente');
    assert.equal((await (await import('../store/gestes.ts')).lireGeste(base.db, id))!.reponseT13, 'envoyee', 'la fiche lit la T13 partie');
    assert.deepEqual((await base.sql`select code_modele, sujet from etapes_conversation where code_modele = 'T13'`).map((r) => `${r.code_modele}:${r.sujet}`), [`T13:trop_tard:${id}`]);
    assert.deepEqual(await exceptionsH13(), []);
  });
  it('T13 trop tard à 40, annulation à confirmer (défaut) : aucune ligne T13, l\'exception d\'aujourd\'hui, une seule fois', async () => {
    const id = await jusquAF6('confirme');
    suivi = { etats: [40, 40], colise: true, colis: COLIS_40 };
    const e = ecriture('envoi');
    await e.traiterGestes();
    await e.traiterGestes();
    assert.equal(await gesteA(id), 'trop_tard:-');
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-'], 'aucune ligne T13, pas même annulée');
    assert.deepEqual(await exceptionsH13(), ['geste_trop_tard']);
  });
  for (const [nom, etats, colise] of [['état 35', [35, 35], false], ['colis à 70', [70, 70], true], ['colis à 90', [90, 90], true]] as const) {
    it(`T13 trop tard, ${nom} relu, annulation automatique : le suivi n'admet pas T13, l'exception d'aujourd'hui, aucune ligne T13`, async () => {
      const id = await jusquAF6('auto');
      suivi = { etats: [...etats], colise, colis: COLIS_40 };
      await ecriture('envoi').traiterGestes();
      assert.equal(await gesteA(id), 'trop_tard:-');
      assert.deepEqual(await lignesEnvois(), ['T54:envoye:-']);
      assert.deepEqual(await exceptionsH13(), ['geste_trop_tard']);
    });
  }
  it('T13 trop tard cliqué par une personne (« Futurlog dit que c\'est trop tard »), annulation automatique : T13 envoyée une fois sans exception ; à confirmer : exception seule', async () => {
    for (const [position, attendu] of [['auto', ['T54:envoye:-', 'T13:envoye:-']], ['confirme', ['T54:envoye:-']]] as const) {
      await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action, etapes_conversation, parametres restart identity cascade`;
      await base.sql`delete from decisions where route = 'exception' and message_gmail ~ '^geste:'`;
      appels = [];
      messages.length = 0;
      suivi = { etats: [1], colise: false, colis: [] };
      const id = await jusquAF6(position);
      await base.sql`update gestes set constat = 'futurlog_trop_tard', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
      suivi = { etats: [40, 40], colise: true, colis: COLIS_40 };
      await ecriture('envoi').traiterGestes();
      assert.equal(await gesteA(id), 'trop_tard:-', position);
      assert.deepEqual(await lignesEnvois(), [...attendu], position);
      assert.deepEqual(await exceptionsH13(), position === 'auto' ? [] : ['geste_trop_tard'], position);
    }
  });
  // Revue de la vague 4 : la T13 d'un geste ne laisse jamais le geste sans suite visible. Porte refermée après la planification (autre motif que l'arrêt) :
  // la ligne est annulée avec l'exception du geste ; arrêt : elle attend, sans exception. T13 du routeur déjà sur le fil : conflit, l'exception du geste.
  it('T13 trop tard planifiée, puis annulation repassée à « à confirmer » : la ligne est annulée avec l\'exception geste_trop_tard, rien ne part ; arrêt : elle attend', async () => {
    const id = await jusquAF6('auto');
    suivi = { etats: [40, 40], colise: true, colis: COLIS_40 };
    plafondEnvois = 0;
    await ecriture('envoi').traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T13:planifie:-']);
    const { lireGeste } = await import('../store/gestes.ts');
    assert.equal((await lireGeste(base.db, id))!.reponseT13, 'planifiee', 'la fiche lit la T13 du geste');
    plafondEnvois = 60;
    messages.length = 0;
    await reglages({ interrupteur_arret: 'oui' });
    await ecriture('envoi').traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T13:planifie:-'], 'arrêt : la ligne attend');
    assert.deepEqual(await exceptionsH13(), [], 'arrêt : aucune exception');
    await reglages({ interrupteur_arret: 'non', geste_annulation: 'confirme' });
    const e = ecriture('envoi');
    await e.traiterGestes();
    await e.traiterGestes();
    assert.equal(await gesteA(id), 'trop_tard:-');
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T13:annule:-']);
    assert.deepEqual(await exceptionsH13(), ['geste_trop_tard'], 'une seule exception, celle du geste');
    assert.deepEqual(messages, [], 'rien ne part');
    assert.equal((await lireGeste(base.db, id))!.reponseT13, null, 'annulée : la demande revient à l\'équipe');
  });
  // Mutant relevé par la vérification de la vague 4 : `p.motif !== 'arret'` seul annulerait avec exception une T13 dont la porte est fermée parce que le passage
  // tourne hors envoi (mode_passage, ici le mode du passage donné à creerEcriture) ; elle doit attendre, sans exception, puis partir une fois au retour en envoi.
  it('T13 trop tard planifiée, puis passage hors envoi (ombre) avant l\'envoi : la ligne reste planifiée, ni exception ni annulation ; au retour en envoi, T13 part une seule fois', async () => {
    const id = await jusquAF6('auto');
    suivi = { etats: [40, 40], colise: true, colis: COLIS_40 };
    plafondEnvois = 0;
    await ecriture('envoi').traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T13:planifie:-']);
    plafondEnvois = 60;
    messages.length = 0;
    await reglages({ mode_cron: 'ombre' });
    const e = ecriture('ombre');
    await e.traiterGestes();
    await e.traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T13:planifie:-'], 'passage hors envoi : la ligne attend');
    assert.deepEqual(await exceptionsH13(), [], 'aucune exception');
    assert.deepEqual(await exceptionsEnvoi(), [], 'aucune annulation avec exception d\'envoi');
    assert.equal(messages.length, 0, 'rien ne part hors envoi');
    await reglages({ mode_cron: 'envoi' });
    const r = ecriture('envoi');
    await r.traiterGestes();
    await r.traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T13:envoye:-']);
    assert.deepEqual(messages.map((m) => m.destinataire), [CLIENTE], 'une seule T13, à la cliente');
    assert.deepEqual(await exceptionsH13(), [], 'toujours aucune exception');
    assert.equal(await gesteA(id), 'trop_tard:-');
  });
  it('T13 trop tard alors qu\'une T13 du routeur est déjà partie sur le même fil : aucune seconde réponse, l\'exception geste_trop_tard', async () => {
    const id = await jusquAF6('auto');
    const [d] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, code_message, decide_le)
      values (${passageId}, ${FIL}, 'm8', 'v', 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'commande_trop_avancee', '§3.1', false, ${dossierId}, ${H}, 'T13', now()) returning id`;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, au_plus_tot, dossier_id, demandeur_hache, commande)
      values (${passageId}, ${d!.id}, ${FIL}, 'm8', 'T13', 'client-trop-tard.fr.md', '<routeur-t13-meme-fil@exemple.test>', 'envoye', ${HORLOGE.toISOString()}::timestamptz, ${dossierId}, ${H}, '#15432')`;
    suivi = { etats: [40, 40], colise: true, colis: COLIS_40 };
    messages.length = 0;
    const e = ecriture('envoi');
    await e.traiterGestes();
    await e.traiterGestes();
    assert.equal(await gesteA(id), 'trop_tard:-');
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T13:envoye:-'], 'la ligne du routeur, inchangée');
    assert.deepEqual(await exceptionsH13(), ['geste_trop_tard']);
    assert.deepEqual(messages, [], 'jamais deux réponses');
    const { lireGeste } = await import('../store/gestes.ts');
    assert.equal((await lireGeste(base.db, id))!.reponseT13, null, 'la T13 du routeur n\'est pas celle du geste');
  });
  it('T13 trop tard : le ticket F6 de la commande est levé (annulation_trop_tard), que T13 soit planifiée ou que l\'exception soit posée', async () => {
    for (const position of ['auto', 'confirme'] as const) {
      await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action, etapes_conversation, parametres restart identity cascade`;
      await base.sql`delete from decisions where route = 'exception' and message_gmail ~ '^geste:'`;
      appels = [];
      messages.length = 0;
      suivi = { etats: [1], colise: false, colis: [] };
      await jusquAF6(position);
      assert.deepEqual((await tickets()).map((t) => t.split(':').slice(0, 2).join(':')), ['F6:cree'], position);
      suivi = { etats: [40, 40], colise: true, colis: COLIS_40 };
      await ecriture('envoi').traiterGestes();
      assert.deepEqual((await base.sql`select code_action, statut, detail from tickets order by id`).map((t) => `${t.code_action}:${t.statut}:${t.detail}`), ['F6:leve:annulation_trop_tard'], position);
    }
  });

  it('H13, positions coupées ou absentes, arrêt général : aucun orderCancel ni refundCreate', async () => {
    // Remboursement coupé (ou absent) : l'annulation conclue ne crée aucune fiche, une exception le dit.
    await reglages({ ...OUVERT_CONFIRME, geste_remboursement: 'coupe' });
    decorH13();
    const id = await annulation();
    await (await jusquAAnnulation(id, 'ombre')).traiterGestes();
    assert.deepEqual(await fichesR(), []);
    assert.deepEqual(await exceptionsH13(), ['geste_remboursement_a_faire']);
    // Fiche validée, position du remboursement à « Coupé » : rien (absente, elle vaut « confirmé » : la preuve absente arrête, test de production ci-dessous).
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, manques, geste_id, etat, validee_par, validee_le)
      values (${dossierId}, '#15432', 'annulation_avant_expedition', false, 3000, 3000, 0, '[]'::jsonb, ${id}, 'a_faire_shopify', ${MYRIAM}, now())`;
    await ecriture('ombre').traiterGestes();
    await ecriture('envoi').traiterGestes();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 0, 'position coupée');
    // Arrêt général : position ouverte, rien non plus.
    await reglages({ geste_remboursement: 'confirme', interrupteur_arret: 'oui' });
    const e = ecriture('envoi');
    await e.traiterGestes();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 0);
    assert.equal(e.comptes.remboursement_arret, 1);
    // Arrêt avant l'annulation : la fiche confirmée à l'étape orderCancel attend telle quelle.
    await base.sql`truncate gestes, fiches_remboursement, intentions_action restart identity cascade`;
    commande = { ...commande, annulee: false };
    appels = [];
    const id2 = await annulation();
    await base.sql`update gestes set etat = 'confirme', etape = 'ordercancel_apres_f6', ticket_id = null where id = ${id2}`;
    suivi = { etats: [6], colise: false, colis: [] };
    await ecriture('envoi').traiterGestes();
    assert.equal(appels.filter((a) => a === 'annuler').length, 0);
    assert.equal(await gesteA(id2), 'confirme:ordercancel_apres_f6');
  });

  it('H13, issue inconnue : orderCancel ambigu jamais rejoué (exception urgente) ; refundCreate ambigu jamais rejoué, relu au passage suivant', async () => {
    await reglages(OUVERT_CONFIRME);
    decorH13();
    const id = await annulation();
    annuler = async () => { throw new Error('socket hang up'); };
    await (await jusquAAnnulation(id, 'ombre')).traiterGestes();
    for (let i = 0; i < 2; i++) await ecriture('ombre').traiterGestes();
    assert.equal(appels.filter((a) => a === 'annuler').length, 1);
    assert.equal(await gesteA(id), 'ambigu:-');
    assert.deepEqual(await exceptionsH13(), ['geste_ordercancel_ambigu']);
    const [u] = await base.sql`select urgente from decisions where motif = 'geste_ordercancel_ambigu'`;
    assert.equal(u!.urgente, true);
    // refundCreate : chaîne refaite jusqu'à la fiche validée, appel coupé, aucune hausse relue ensuite : jamais rejoué ; hausse égale au montant : faite.
    await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action restart identity cascade`;
    commande = { ...commande, annulee: false, financier: 'PAID', dejaRembourse: '0.00' };
    suivi = { etats: [1], colise: false, colis: [] };
    decorH13();
    const id2 = await annulation();
    await (await jusquAAnnulation(id2, 'ombre')).traiterGestes();
    const [f] = await base.sql`select id from fiches_remboursement`;
    assert.equal((await validerFiche(base.db, { id: f!.id, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
    remboursement = async () => { throw new Error('ECONNRESET'); };
    for (let i = 0; i < 3; i++) await ecriture('ombre').traiterGestes();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1, 'un seul refundCreate');
    assert.deepEqual((await fichesR())[0]!.split(':').slice(0, 1), ['ambigu']);
    assert.ok((await exceptionsH13()).includes('remboursement_ambigu'));
    rembourse = 3000;
    await ecriture('ombre').traiterGestes();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1);
    assert.equal((await fichesR())[0]!.split(':')[0], 'faite', 'hausse relue égale au montant : faite, sans second appel');
  });

  it('H13, annulation qui rembourse par effet de bord, ou paiement libéré (VOIDED) : geste fait, exception, aucune fiche, aucun refundCreate, aucune T53', async () => {
    // Revue H13 (M8) : le geste « fait » porte ce qui suit (detail), y compris le remboursement coupé, pour que la fiche ne dise pas « la fiche suit ».
    for (const [nom, o, motif, coupe] of [['effet de bord', { effetDeBord: 3000 }, 'geste_rembourse_par_annulation', false], ['VOIDED', { financier: 'VOIDED' }, 'geste_paiement_libere', false],
      ['remboursement coupé', {}, 'geste_remboursement_a_faire', true]] as const) {
      await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action restart identity cascade`;
      await base.sql`delete from decisions where route = 'exception' and message_gmail ~ '^geste:'`;
      commande = { ...commande, annulee: false, financier: 'PAID', dejaRembourse: '0.00' };
      suivi = { etats: [1], colise: false, colis: [] };
      appels = [];
      await reglages(OUVERT_CONFIRME);
      decorH13(o);
      const id = await annulation();
      const e = await jusquAAnnulation(id, 'ombre');
      if (coupe) await reglages({ ...OUVERT_CONFIRME, geste_remboursement: 'coupe' });
      await e.traiterGestes();
      await ecriture('ombre').traiterGestes();
      assert.equal(await gesteA(id), 'fait:-', nom);
      const [d] = await base.sql`select detail from gestes where id = ${id}`;
      assert.equal(d!.detail, motif.slice('geste_'.length), nom);
      assert.deepEqual(await fichesR(), [], nom);
      assert.deepEqual(await exceptionsH13(), [motif], nom);
      assert.equal(appels.filter((a) => a === 'rembourser').length, 0, nom);
      assert.ok(!(await lignesEnvois()).some((l) => l.startsWith('T53')), nom);
    }
  });

  it('H13, deux passages concurrents (deux connexions) : un seul orderCancel, un seul refundCreate', async () => {
    const autre = ouvrir(URL_BASE!);
    try {
      await reglages(OUVERT_CONFIRME);
      decorH13();
      const id = await annulation();
      await jusquAAnnulation(id, 'ombre');
      // L'appel dure : le second passage lit la fiche (encore à l'étape orderCancel) et relit les faits pendant que le premier attend Shopify.
      const lent = annuler;
      annuler = async (a) => { await new Promise((r) => setTimeout(r, 300)); return lent(a); };
      await Promise.all([ecriture('ombre').traiterGestes(), ecriture('ombre', autre.db).traiterGestes()]);
      assert.equal(appels.filter((a) => a === 'annuler').length, 1);
      const [f] = await base.sql`select id from fiches_remboursement`;
      assert.equal((await validerFiche(base.db, { id: f!.id, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
      const lent2 = remboursement;
      remboursement = async (d) => { await new Promise((r) => setTimeout(r, 300)); return lent2(d); };
      await Promise.all([ecriture('ombre').traiterGestes(), ecriture('ombre', autre.db).traiterGestes()]);
      assert.equal(appels.filter((a) => a === 'rembourser').length, 1);
      assert.equal((await fichesR())[0]!.split(':')[0], 'faite');
    } finally {
      await autre.fermer();
    }
  });

  it('H13, préparation réelle depuis la décision : rien en ombre ni en position coupée ; confirmée : fiche à confirmer ; automatique : bornée par le plafond du jour', async () => {
    await base.sql`update decisions set motif = 'intention_annulation_sans_flux' where id = ${decisionId}`;
    const entree = entreeReprise('Bonjour, je souhaite annuler ma commande #15432 svp.', { intention: 'annulation', a: { numero: '15432' }, b: { numero: '15432' },
      commande: { etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED', statutFinancier: 'PAID', carrierCode: null, expedieeIlYaJours: null } as any });
    const sortie = router(entree);
    const ctx = { passageId, mode: 'envoi', filId: FIL, messageGmail: 'm1', decisionId, rejeu: false, demandeurHache: H, entree, sortie, commande: null, expeditions: [],
      intentions: { A: 'annulation', B: 'annulation' } } as any;
    const gestesReels = async () => (await base.sql`select etat, position, motif_attente, confirme_par from gestes where not simule order by id`).map((g) => `${g.etat}:${g.position}:${g.motif_attente ?? '-'}:${g.confirme_par ?? '-'}`);
    // Configuration de production : mode_cron absent (ombre), positions par défaut.
    await ecriture('envoi').apresDecision(ctx);
    await reglages({ mode_cron: 'ombre', geste_annulation: 'confirme' });
    await ecriture('envoi').apresDecision(ctx);
    assert.deepEqual(await gestesReels(), [], 'ombre : aucune fiche réelle');
    await reglages({ mode_cron: 'envoi', geste_annulation: 'coupe' });
    await ecriture('envoi').apresDecision(ctx);
    assert.deepEqual(await gestesReels(), [], 'coupée : rien');
    await reglages({ geste_annulation: 'confirme' });
    await ecriture('envoi').apresDecision({ ...ctx, rejeu: true });
    assert.deepEqual(await gestesReels(), [], 'décision d\'un rejeu : rien, même position ouverte');
    await ecriture('envoi').apresDecision(ctx);
    assert.deepEqual(await gestesReels(), ['a_confirmer:confirme:-:-'], 'à confirmer (ticket F6 en attente du clic)');
    await base.sql`truncate gestes restart identity cascade`;
    await reglages({ geste_annulation: 'auto' });
    await ecriture('envoi').apresDecision(ctx);
    assert.deepEqual(await gestesReels(), ['a_confirmer:confirme:plafond_vide:-'], 'automatique sans plafond : à confirmer');
    await base.sql`truncate gestes restart identity cascade`;
    // ANNULATION-AUTO-1228 (Simon, 2026-12-28) : la première passe par un clic ; ensuite seulement, et sans réserve, le service agit seul.
    const demandes: any[] = [];
    let avis = 'permise';
    sansClic = { ...SANS_OBSTACLE, permise: async (d) => { demandes.push(d); return avis; } };
    try {
      await reglages({ gestes_max_par_jour: '1' });
      let e = ecriture('envoi');
      await e.apresDecision(ctx);
      assert.deepEqual(await gestesReels(), ['a_confirmer:confirme:-:-'], 'aucune annulation encore réussie avec un clic : à confirmer');
      assert.equal(e.comptes.annulation_auto_attend_premier_clic, 1);
      assert.equal(demandes.length, 0, 'aucun contrôle payé pour rien');
      await reglages({ preuve_ordercancel_sans_remboursement: 'oui' });
      await base.sql`truncate gestes restart identity cascade`;
      await ecriture('envoi').apresDecision(ctx);
      assert.deepEqual(await gestesReels(), ['a_confirmer:confirme:-:-'], 'envoi réel coupé : à confirmer, jamais une fiche muette');
      assert.equal(demandes.length, 0);
      await reglages({ envoi_actif: 'oui' });
      for (avis of ['doute', 'ticket_existant', 'en_echec']) {
        await base.sql`truncate gestes restart identity cascade`;
        await ecriture('envoi').apresDecision(ctx);
        assert.deepEqual(await gestesReels(), ['a_confirmer:confirme:-:-'], avis);
      }
      avis = 'permise';
      await base.sql`truncate gestes restart identity cascade`;
      await ecriture('envoi').apresDecision(ctx);
      assert.deepEqual(await gestesReels(), ['confirme:auto:-:-'], 'sous le plafond : née confirmée, sans clic');
      assert.deepEqual([demandes.at(-1)!.commande, demandes.at(-1)!.strict], ['#15432', true]);
      // Demande que le routeur n'a pas conclue (autre langue, « par erreur ») : même chemin, relue par l'IA.
      await base.sql`truncate gestes restart identity cascade`;
      const es = { ...ctx, sortie: { ...sortie, motif: 'veto_autoErreur' } };
      await ecriture('envoi').apresDecision(es);
      assert.deepEqual(await gestesReels(), ['confirme:auto:-:-'], 'hors vocabulaire fermé, sans réserve');
      assert.equal(demandes.at(-1)!.strict, false);
      assert.equal(demandes.at(-1)!.messages.length > 0, true);
      sansClic = undefined;
      await base.sql`truncate gestes restart identity cascade`;
      await ecriture('envoi').apresDecision(es);
      assert.deepEqual(await gestesReels(), ['a_confirmer:confirme:-:-'], 'contrôle absent : un clic');
      assert.deepEqual(appels, [], 'préparation : aucune écriture dehors (annulation : aucune lecture non plus)');
    } finally {
      sansClic = SANS_OBSTACLE;
    }
  });
  it('ANNULATION-AUTO-1228 : une seule réponse : la voie C se tait quand l\'annulation part sans clic, et part quand la fiche attend un clic', async () => {
    await base.sql`update decisions set motif = 'intention_annulation_sans_flux' where id = ${decisionId}`;
    const entree = entreeReprise('Bonjour, je souhaite annuler ma commande #15432 svp.', { intention: 'annulation', a: { numero: '15432' }, b: { numero: '15432' },
      commande: { etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED', statutFinancier: 'PAID', carrierCode: null, expedieeIlYaJours: null } as any });
    const ctx = { passageId, mode: 'envoi', filId: FIL, messageGmail: 'm1', decisionId, rejeu: false, demandeurHache: H, entree, sortie: router(entree), commande: null, expeditions: [],
      intentions: { A: 'annulation', B: 'annulation' }, redaction: { id: 1 } } as any;
    let demandees = 0;
    redactionTest = { async reglages() { demandees++; return { ouvert: false }; } };
    try {
      await reglages({ mode_cron: 'envoi', envoi_actif: 'oui', geste_annulation: 'auto', gestes_max_par_jour: '5', preuve_ordercancel_sans_remboursement: 'oui' });
      const e = ecriture('envoi');
      await e.apresDecision(ctx);
      assert.equal(demandees, 0, 'aucune réponse de la voie C');
      assert.equal(e.comptes.reponse_laissee_a_l_annulation, 1);
      await base.sql`truncate gestes restart identity cascade`;
      await reglages({ geste_annulation: 'confirme' });
      await ecriture('envoi').apresDecision(ctx);
      assert.equal(demandees, 1, 'fiche à confirmer : la réponse suit son chemin');
      const [n] = await base.sql`select count(*)::int n from gestes`;
      assert.equal(n!.n, 1, 'une seule fiche');
    } finally {
      redactionTest = undefined;
    }
  });
  // Le vrai contrôle (annulationSansClicReelle), sur la base : obstacles relus, IA simulée.
  const avisIa = (fiche: Record<string, unknown> | null, vus: any[] = []) => ({ messages: { async create(q: any) {
    vus.push(q);
    if (fiche === null) throw new Error('panne');
    return { content: [{ type: 'text', text: JSON.stringify(fiche) }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } };
  } } }) as any;
  const NETTE = { demande_annulation_totale: true, condition_ou_alternative: false, veut_modifier_ou_garder: false, autre_commande: false, confiance: 'haute', consigne_detectee: false };
  const VITE = { maxAttempts: 1, sleep: async () => {} };
  it('ANNULATION-AUTO-1228, vrai contrôle : IA nette, permise ; doute, panne ou absence de client : un clic ; conversation reprise ou ticket de l\'équipe : un clic, sans appel', async () => {
    const d = { commande: '#15432', filId: FIL, messages: ['Annulez ma commande.'], strict: false };
    const juger = async (client: any) => annulationSansClicReelle(base.db, client, passageId, VITE).permise(d);
    assert.equal(await juger(avisIa(NETTE)), 'permise');
    assert.equal(await juger(avisIa({ ...NETTE, condition_ou_alternative: true })), 'doute');
    assert.equal(await juger(avisIa(null)), 'en_echec');
    assert.equal(await juger(null), 'en_echec');
    const vus: any[] = [];
    await base.sql`update fils set etat = 'HUMAIN' where id = ${FIL}`;
    assert.equal(await juger(avisIa(NETTE, vus)), 'conversation_reprise');
    await base.sql`update fils set etat = 'AUTO' where id = ${FIL}`;
    await base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, releve_le) values ('990001', 'attente_futurlog', 'open', '#15432', now(), now(), 1, now())`;
    try {
      assert.equal(await juger(avisIa(NETTE, vus)), 'ticket_existant');
    } finally {
      await base.sql`delete from tickets_portail where ticket_futurlog = '990001'`;
    }
    assert.equal(vus.length, 0, 'aucun appel payé');
  });
  it('ANNULATION-AUTO-1228 : au début d\'un passage, la demande sans clic attend les décisions ; après elles, un message plus récent ailleurs la rend à une personne, prévenue', async () => {
    await reglages(OUVERT_AUTO);
    decorH13();
    sansClic = annulationSansClicReelle(base.db, null, passageId, VITE);
    try {
      const id = await annulation(true);
      let e = ecriture('envoi');
      await e.traiterGestes({});
      assert.equal(await gesteA(id), 'confirme:ticket_f6', 'début de passage : rien, elle attend');
      assert.equal(e.comptes.geste_annulation_attend_les_decisions, 1);
      assert.deepEqual([appels, await tickets()], [[], []]);
      // « Finalement je la garde », écrit dans une autre conversation de la même cliente, sans dossier commun.
      await base.sql`update fils set dernier_message_le = now() - interval '1 hour' where id = ${FIL}`;
      await base.sql`insert into fils (id, etat, dernier_message, dernier_message_le) values (${FIL2}, 'AUTO', 'm8', now()) on conflict (id) do update set dernier_message_le = now()`;
      await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, demandeur_hache, decide_le)
        values (${passageId}, ${FIL2}, 'm8', 'v', 'exception', 'exception', '[]'::jsonb, 'mixed', '§', false, ${H}, now())`;
      e = ecriture('envoi');
      await e.traiterGestes();
      assert.equal(await gesteA(id), 'a_confirmer:ticket_f6', 'la fiche attend un clic');
      assert.equal(e.comptes.geste_annulation_ecrit_ailleurs, 1);
      assert.deepEqual(await exceptionsH13(), ['geste_annulation_a_confirmer'], 'l\'équipe est prévenue');
      assert.deepEqual(await tickets(), []);
      // Plus ancien que la demande : aucun obstacle, la demande part.
      await base.sql`truncate gestes restart identity cascade`;
      await base.sql`update fils set dernier_message_le = now() - interval '2 hours' where id = ${FIL2}`;
      const id2 = await annulation(true);
      await ecriture('envoi').traiterGestes();
      assert.equal(await gesteA(id2), 'attente_futurlog:attente_constat_f6');
      assert.deepEqual((await tickets()).map((t) => t.split(':').slice(0, 2).join(':')), ['F6:cree']);
    } finally {
      sansClic = SANS_OBSTACLE;
    }
  });
  it('ANNULATION-AUTO-1228 : Futurlog a annulé, puis la cliente écrit : Shopify n\'est pas touché, une personne prévenue ; sans nouvelle demande (rien, un merci, un message relu), le service annule', async () => {
    const avant = commande;
    for (const [cas, fil, message, motif, retenu] of [
      ['elle a écrit, le service lui a déjà répondu', FIL, 'm2', 'remboursement_demande', true],
      ['une autre conversation, message lu au passage suivant', FIL2, 'm9', 'mixed', true],
      ['un simple merci', FIL, 'm2', 'remerciement_apres_reponse', false],
      ['le message de la demande, relu', FIL, 'm1', 'remboursement_demande', false],
      ['rien', null, '', '', false],
    ] as const) {
      await base.sql`truncate gestes, tickets, intentions_action restart identity cascade`;
      await base.sql`delete from decisions where id <> ${decisionId}`;
      commande = avant; // le faux orderCancel l'annule
      await reglages(OUVERT_AUTO);
      decorH13();
      appels = [];
      const id = await annulation(true);
      await base.sql`update gestes set etape = 'ordercancel_apres_f6' where id = ${id}`;
      await base.sql`update fils set dernier_auteur = 'service', dernier_message_le = now() where id = ${FIL}`;
      if (fil !== null) {
        await base.sql`insert into fils (id, etat, dernier_message) values (${fil}, 'AUTO', ${message}) on conflict (id) do nothing`;
        const [q] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
        await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, demandeur_hache, decide_le)
          values (${q!.id as number}, ${fil}, ${message}, 'v2', 'exception', 'exception', '[]'::jsonb, ${motif}, '§', false, ${H}, now())`;
      }
      suivi = { etats: [6], colise: false, colis: [] };
      sansClic = annulationSansClicReelle(base.db, null, passageId, VITE);
      try {
        await ecriture('envoi').traiterGestes();
        assert.equal(appels.includes('annuler'), !retenu, cas);
        if (retenu) {
          assert.equal(await gesteA(id), 'confirme:annulation_shopify_main', cas);
          assert.deepEqual(await exceptionsH13(), ['geste_annulation_a_confirmer'], cas);
        }
      } finally {
        sansClic = SANS_OBSTACLE;
      }
    }
  });
  it('ANNULATION-AUTO-1228 : colis préparé entre-temps : aucun ticket d\'annulation, une personne reprend', async () => {
    await reglages(OUVERT_AUTO);
    decorH13();
    const id = await annulation(true);
    suivi = { etats: [30], colise: true, colis: [] };
    await ecriture('envoi').traiterGestes();
    assert.equal((await geste(id)).etat, 'sans_objet');
    assert.deepEqual(await tickets(), []);
    assert.equal((await exceptionsH13()).length, 1, 'l\'équipe est prévenue');
  });
  it('SUITE-GESTE-1228 : l\'IA a déjà répondu au message, une personne clique : « annulation transmise » part quand même', async () => {
    await reglages(OUVERT_CONFIRME);
    decorH13();
    commandeRelue = { prenom: null, creeeLe: null, annulee: false, remboursement: false, retourExistant: false, articleRembourse: false, statutExpedition: 'UNFULFILLED' };
    await base.sql`insert into etapes_conversation (dossier_id, evenement, source, etape_avant, etape_apres, code_modele, issue, version_moteur, sujet)
      values (${dossierId}, 'message:deja-repondu', 'moteur', 'initiale', 'initiale', 'REDACTION', 'envoye', 'v', 'message:m1')`;
    const id = await annulation(false);
    await ecriture('envoi').traiterGestes();
    assert.equal(await gesteA(id), 'attente_futurlog:attente_constat_f6');
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-']);
  });
  // Lot V5 : une préparation qui ne peut pas naître (décision sans dossier) ne reste pas un simple compteur : une exception du message, une seule.
  it('lot V5 : préparation impossible (décision sans dossier) : une exception preparation_impossible_annulation, une seule malgré deux passages, aucune fiche', async () => {
    await base.sql`update decisions set motif = 'intention_annulation_sans_flux' where id = ${decisionId}`;
    const entree = entreeReprise('Bonjour, je souhaite annuler ma commande #15432 svp.', { intention: 'annulation', a: { numero: '15432' }, b: { numero: '15432' },
      commande: { etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED', statutFinancier: 'PAID', carrierCode: null, expedieeIlYaJours: null } as any });
    const ctx = { passageId, mode: 'envoi', filId: FIL, messageGmail: 'm1', decisionId, rejeu: false, demandeurHache: H, entree, sortie: router(entree), commande: null, expeditions: [],
      intentions: { A: 'annulation', B: 'annulation' } } as any;
    await reglages({ mode_cron: 'envoi', geste_annulation: 'confirme' });
    await base.sql`update decisions set dossier_id = null where id = ${decisionId}`;
    try {
      const e = ecriture('envoi');
      await e.apresDecision(ctx);
      await ecriture('envoi').apresDecision(ctx);
      assert.equal(e.comptes.preparation_impossible_annulation_sans_dossier, 1);
    } finally {
      await base.sql`update decisions set dossier_id = ${dossierId} where id = ${decisionId}`;
    }
    assert.deepEqual((await base.sql`select count(*)::int n from gestes where not simule`).map((r) => r.n), [0]);
    assert.deepEqual((await base.sql`select message_gmail, motif from decisions where route = 'exception' and motif like 'preparation_impossible_%'`).map((r) => `${r.message_gmail}=${r.motif}`),
      ['geste:preparation:m1=preparation_impossible_annulation']);
  });
  // P1 (H13) : configuration de production, au niveau HTTP. Le vrai branchement (ecritureReelle) avec un fetch global qui note chaque requête : seuls les
  // échanges de jeton (Gmail, Shopify) sont permis ; toute autre requête (lecture, mutation, envoi, ticket) fait échouer le test. Aucune clé de
  // réglage (positions par défaut, aucune preuve, aucun plafond, mode_cron absent), envoi depuis l'application absent puis « non » ; passages d'ombre
  // (planifié en ombre, « manuels »), de brouillon et d'envoi. Décor : annulation confirmée à l'étape orderCancel, annulation automatique, fiche validée.
  it('H13, P1 : configuration de production, vrai branchement : aucune requête hors jetons, aucune écriture dehors, aucune ligne réelle neuve', async () => {
    decorH13();
    const id = await annulation();
    await base.sql`update gestes set etape = 'ordercancel_apres_f6', ticket_id = null where id = ${id}`;
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, manques, geste_id, etat, validee_par, validee_le)
      values (${dossierId}, '#15432', 'annulation_avant_expedition', false, 3000, 3000, 0, '[]'::jsonb, ${id}, 'a_faire_shopify', ${MYRIAM}, now())`;
    const photo = async () => JSON.stringify(await base.sql`select (select json_agg(t order by id) from gestes t) g, (select json_agg(t order by id) from fiches_remboursement t) f,
      (select count(*) from intentions_action) i, (select count(*) from envois) e, (select count(*) from tickets) t`);
    const avant = await photo();
    const requetes: string[] = [];
    const origine = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url);
      const corps = typeof init?.body === 'string' ? init.body : String(init?.body ?? '');
      requetes.push(`${init?.method ?? 'GET'} ${u}${/mutation/.test(corps) ? ' MUTATION' : ''}`);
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
      const entree = entreeReprise('Bonjour, je souhaite annuler ma commande #15432 svp.', { intention: 'annulation', a: { numero: '15432' }, b: { numero: '15432' },
        commande: { etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED', statutFinancier: 'PAID', carrierCode: null, expedieeIlYaJours: null } as any });
      for (const manuel of [null, 'non']) {
        if (manuel !== null) await reglages({ envoi_manuel_actif: manuel });
        for (const mode of ['ombre', 'brouillon', 'envoi'] as const) {
          const e = await ecritureReelle(base.db, acces as any, mode, { passageId, versionRouteur: 'v' });
          await e.apresDecision({ passageId, mode, filId: FIL, messageGmail: 'm1', decisionId, rejeu: false, demandeurHache: H, entree, sortie: router(entree), commande: null, expeditions: [],
            intentions: { A: 'annulation', B: 'annulation' } } as any);
          await e.traiterGestes();
        }
      }
    } finally {
      globalThis.fetch = origine;
    }
    assert.deepEqual(requetes.filter((r) => !/oauth2\.googleapis\.com\/token|\/admin\/oauth\/access_token/.test(r)), [], 'aucune requête hors jetons');
    assert.ok(requetes.length > 0, 'le vrai branchement a bien tourné (jetons échangés)');
    assert.equal(await photo(), avant, 'aucune ligne réelle neuve ni changée (gestes, fiches, intentions, envois, tickets)');
    assert.deepEqual(appels, []);
  });
  // Revue H13 (P1 sur le code neuf) : la réconciliation des actions laissées en cours (orderCancel sans issue, fiche `rembourse_en_cours`) ne fait
  // aucune requête dehors, même par le vrai branchement : elle tranche en base (ambigu, exception) et rien n'est rejoué.
  it('revue H13, P1 : configuration de production, vrai branchement : la réconciliation des actions en cours ne fait aucune écriture dehors (lectures Shopify seulement)', async () => {
    decorH13();
    const id = await annulation();
    await base.sql`update gestes set etape = 'ordercancel_apres_f6', ticket_id = null where id = ${id}`;
    await base.sql`insert into intentions_action (commande, type, passage_id) values ('#15432', ${`geste:${id}:ordercancel`}, ${passageId})`;
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, manques, geste_id, etat, validee_par, validee_le, faite_par_service, cle_idempotence, rembourse_le)
      values (${dossierId}, '#15432', 'annulation_avant_expedition', false, 3000, 3000, 0, '[]'::jsonb, ${id}, 'rembourse_en_cours', ${MYRIAM}, now(), true, '00000000-0000-4000-8000-000000000001', now())`;
    const requetes: string[] = [];
    const origine = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url);
      const corps = typeof init?.body === 'string' ? init.body : String(init?.body ?? '');
      requetes.push(`${init?.method ?? 'GET'} ${u}${/mutation/.test(corps) ? ' MUTATION' : ''}`);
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
      const e = await ecritureReelle(base.db, acces as any, 'ombre', { passageId, versionRouteur: 'v' });
      await e.reconcilierGestes!();
      await e.traiterGestes();
    } finally {
      globalThis.fetch = origine;
    }
    // Seules lectures permises : la relecture Shopify d'une fiche `ambigu` (GraphQL sans mutation) ; aucune écriture, ni Futurlog ni Gmail.
    assert.deepEqual(requetes.filter((r) => !/oauth2\.googleapis\.com\/token|\/admin\/oauth\/access_token/.test(r) && !/^POST https:\/\/boutique-fictive\.myshopify\.com\/admin\/api\/[0-9-]+\/graphql\.json$/.test(r)), [], 'aucune requête hors jetons et lectures Shopify');
    assert.ok(!requetes.some((r) => r.endsWith('MUTATION')), 'aucune mutation');
    assert.equal(await gesteA(id), 'ambigu:-');
    assert.deepEqual((await base.sql`select etat from fiches_remboursement`).map((r) => r.etat), ['ambigu']);
    assert.deepEqual(appels, []);
  });
  // ---------- H13 : périmètre réglé du remboursement par le service (`remboursement_perimetre`, core/remboursement.ts ficheDansLePerimetre) ----------
  // Décor qui ne déclenche que la garde visée : fiche réelle SANS annulation du service, annulation avant expédition, montant ferme 30,00 €, dossier
  // à un seul fil avec une décision du routeur, automatique ouvert (preuve, plafonds, envoi, passage en envoi), relecture Shopify cohérente.
  async function ficheSansGeste(): Promise<number> {
    await base.sql`update passages set version_api_shopify = '2026-10' where id = ${passageId}`;
    const [f] = await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, manques, etat)
      values (${dossierId}, '#15432', 'annulation_avant_expedition', false, 3000, 3000, 0, '[]'::jsonb, 'a_valider') returning id`;
    return f!.id as number;
  }
  it('H13, périmètre réglé (doublures) : fiche sans annulation du service ; défaut : aucune lecture ni refundCreate ; valeur large : un refundCreate puis T53 ; deux fils : rien', async () => {
    await reglages(OUVERT_AUTO);
    decorH13();
    commande = { ...commande, annulee: true };
    const id = await ficheSansGeste();
    for (let i = 0; i < 2; i++) await ecriture('envoi').traiterGestes();
    assert.deepEqual(appels, [], 'défaut (clé absente) : aucune lecture dehors, aucun appel');
    assert.deepEqual(await fichesR(), ['a_valider:annulation_avant_expedition:-:3000:-:false:-']);
    await reglages({ remboursement_perimetre: 'annulations_du_service' });
    await ecriture('envoi').traiterGestes();
    assert.deepEqual(appels, [], 'valeur étroite posée : pareil');
    await reglages({ remboursement_perimetre: 'fiches_a_montant' });
    const e = ecriture('envoi');
    await e.traiterGestes();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1, JSON.stringify([appels, e.comptes]));
    assert.deepEqual(demandes.map((d) => [d.montant, d.gateway, d.parentId, d.fiche]), [['30.00', 'shopify_payments', TRANSACTION, id]]);
    assert.deepEqual(await fichesR(), ['faite:annulation_avant_expedition:-:3000:3000:true:gid://shopify/Refund/77']);
    assert.deepEqual(await lignesEnvois(), ['T53:envoye:-'], 'T53 sur la seule conversation du dossier');
    assert.ok(messages.some((m) => /30,00/.test(m.message) && /annulée et remboursée/.test(m.message) && m.destinataire === CLIENTE), JSON.stringify(messages));
    for (let i = 0; i < 2; i++) await ecriture('envoi').traiterGestes();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1, 'jamais deux remboursements');
    assert.deepEqual(await lignesEnvois(), ['T53:envoye:-'], 'jamais deux T53');
    assert.deepEqual(await exceptionsH13(), []);
    // Écran : même règle (vrai chargeur de la page) ; la fiche faite ne dit plus rien, une fiche neuve du même décor dit « le service rembourse seul ».
    await base.sql`truncate fiches_remboursement, envois restart identity cascade`;
    const id2 = await ficheSansGeste();
    const lue = await lireFiche(base.db, id2);
    assert.equal((await modesDesFiches(base.db, [lue!])).get(id2)?.mode, 'service_au_clic', 'planifié pas en envoi : « Je valide » fait rembourser le service');
    await reglages({ mode_cron: 'envoi' });
    assert.equal((await modesDesFiches(base.db, [lue!])).get(id2)?.mode, 'service_seul');
    await reglages({ remboursement_perimetre: 'annulations_du_service' });
    assert.equal((await modesDesFiches(base.db, [lue!])).get(id2)?.mode, 'personne', 'défaut : une personne');
    // Deux fils dans le dossier : conversation ambiguë, aucune lecture ni refundCreate, même en valeur large ; l'écran dit « une personne ».
    await reglages({ remboursement_perimetre: 'fiches_a_montant' });
    await base.sql`insert into fils (id, etat, dernier_message) values (${FIL2}, 'AUTO', 'm9')`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${dossierId}, ${FIL2})`;
    appels = [];
    const e2 = ecriture('envoi');
    await e2.traiterGestes();
    assert.deepEqual(appels, [], 'deux fils : rien');
    assert.equal(e2.comptes.remboursement_sans_conversation_sure, 1);
    assert.equal((await modesDesFiches(base.db, [lue!])).get(id2)?.mode, 'personne');
    assert.deepEqual(await fichesR(), ['a_valider:annulation_avant_expedition:-:3000:-:false:-']);
  });
  it('H13, périmètre réglé : fiche sans annulation du service laissée `rembourse_en_cours` (processus coupé) : la réconciliation la rend ambiguë, la relecture conclut faite, jamais rejouée', async () => {
    await reglages({ ...OUVERT_AUTO, mode_cron: 'envoi', remboursement_perimetre: 'fiches_a_montant' });
    decorH13();
    commande = { ...commande, annulee: true };
    rembourse = 3000; // Shopify a remboursé, l'issue n'a jamais été écrite
    await base.sql`update passages set version_api_shopify = '2026-10' where id = ${passageId}`;
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, manques, etat, faite_par_service, cle_idempotence, rembourse_le)
      values (${dossierId}, '#15432', 'annulation_avant_expedition', false, 3000, 3000, 0, '[]'::jsonb, 'rembourse_en_cours', true, '00000000-0000-4000-8000-000000000002', now())`;
    const e = ecriture('envoi');
    await e.reconcilierGestes!();
    assert.deepEqual((await base.sql`select etat from fiches_remboursement`).map((r) => r.etat), ['ambigu'], 'réconciliée même sans geste lié');
    assert.deepEqual(await exceptionsH13(), ['remboursement_ambigu']);
    await ecriture('envoi').traiterGestes();
    assert.deepEqual(await fichesR(), ['faite:annulation_avant_expedition:-:3000:3000:true:-']);
    assert.equal(appels.filter((a) => a === 'rembourser').length, 0, 'jamais rejouée');
    assert.deepEqual(await lignesEnvois(), ['T53:envoye:-']);
  });
  // Revue de la page Réglages (constat « fiche réservée puis rattachée à un second fil ») : la conversation sûre est figée sur la fiche à la réservation
  // (store/remboursements.ts reserverRemboursement, migration 0056). Un second fil rattaché ensuite au dossier ne la rend plus jamais muette :
  // processus coupé ou issue ambiguë, la fiche est relue, passe `faite` et T53 part sur la conversation figée, avec un seul refundCreate.
  for (const variante of ['processus coupé', 'issue ambiguë'] as const) {
    it(`H13, périmètre réglé : fiche sans annulation du service réservée, second fil rattaché ensuite (${variante}) : relue, faite, T53 sur la conversation figée`, async () => {
      await reglages({ ...OUVERT_AUTO, mode_cron: 'envoi', remboursement_perimetre: 'fiches_a_montant' });
      decorH13();
      commande = { ...commande, annulee: true };
      await ficheSansGeste();
      remboursement = async (d) => {
        rembourse += Math.round(Number(d.montant) * 100); // Shopify a remboursé
        if (variante === 'processus coupé') throw new ErreurAuthShopify(401, 'processus coupé'); // le passage meurt : rien n'écrit l'issue
        throw new Error('socket hang up'); // issue inconnue : ambigu, jamais rejouée
      };
      if (variante === 'processus coupé') await assert.rejects(ecriture('envoi').traiterGestes());
      else await ecriture('envoi').traiterGestes();
      assert.deepEqual((await base.sql`select etat from fiches_remboursement`).map((r) => r.etat), [variante === 'processus coupé' ? 'rembourse_en_cours' : 'ambigu']);
      // Un second fil de la même cliente est rattaché au dossier après la réservation.
      fil2 = decoderFil({ id: FIL2, historyId: '1', messages: [msgClient('m9', '2026-11-19T07:30:00Z', 'Bonjour, une autre question sur ma commande.')] });
      await base.sql`insert into fils (id, etat, dernier_message) values (${FIL2}, 'AUTO', 'm9')`;
      await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${dossierId}, ${FIL2})`;
      const e = ecriture('envoi');
      await e.reconcilierGestes!();
      await e.traiterGestes();
      await ecriture('envoi').traiterGestes();
      assert.deepEqual(await fichesR(), ['faite:annulation_avant_expedition:-:3000:3000:true:-'], JSON.stringify(e.comptes));
      assert.equal(appels.filter((a) => a === 'rembourser').length, 1, 'jamais un second refundCreate');
      assert.ok((await exceptionsH13()).includes('remboursement_ambigu'), 'une personne est prévenue de l’issue inconnue');
      assert.deepEqual((await base.sql`select code_message, statut, fil_id from envois order by id`).map((r) => `${r.code_message}:${r.statut}:${r.fil_id}`), [`T53:envoye:${FIL}`],
        'T53 sur la conversation figée à la réservation, jamais sur le second fil');
    });
  }
  it('H13, périmètre réglé : refus sûr de refundCreate : la conversation figée est effacée avec la réservation ; second fil ensuite : plus rien ne part seul', async () => {
    await reglages({ ...OUVERT_AUTO, mode_cron: 'envoi', remboursement_perimetre: 'fiches_a_montant' });
    decorH13();
    commande = { ...commande, annulee: true };
    await ficheSansGeste();
    remboursement = async () => ({ issue: 'refuse', code: 'INVALID' });
    await ecriture('envoi').traiterGestes();
    assert.deepEqual((await base.sql`select etat, decision_conversation_id from fiches_remboursement`).map((r) => `${r.etat}:${r.decision_conversation_id ?? '-'}`), ['a_valider:-']);
  });
  // Vérification de la page Réglages : une seule T53 par fil. Deux fiches sans annulation du service dont les dossiers partagent le même fil : le
  // service en rembourserait deux pour un seul message, au montant de la première. Aucune des deux n'a de conversation sûre : rien ne part seul.
  it('H13, périmètre réglé : deux fiches sans annulation du service sur un même fil : aucune lecture, aucun refundCreate, aucune T53 ; l\'écran dit « une personne »', async () => {
    await reglages({ ...OUVERT_AUTO, mode_cron: 'envoi', remboursement_perimetre: 'fiches_a_montant' });
    decorH13();
    commande = { ...commande, annulee: true };
    const id = await ficheSansGeste();
    const [d2] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le) values (${H}, '#15433', 'AUTO', now()) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d2!.id}, ${FIL})`;
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, manques, etat)
      values (${d2!.id}, '#15433', 'annulation_avant_expedition', false, 2000, 2000, 0, '[]'::jsonb, 'a_valider')`;
    appels = [];
    const e = ecriture('envoi');
    for (let i = 0; i < 2; i++) await e.traiterGestes();
    assert.deepEqual(appels, [], 'deux fiches sur un fil : rien');
    assert.deepEqual(await lignesEnvois(), []);
    assert.deepEqual((await base.sql`select etat from fiches_remboursement order by id`).map((r) => r.etat), ['a_valider', 'a_valider']);
    const lue = await lireFiche(base.db, id);
    assert.equal((await modesDesFiches(base.db, [lue!])).get(id)?.mode, 'personne');
    // La seconde fiche refusée par une personne : la première retrouve sa conversation, un seul remboursement, une seule T53.
    await base.sql`update fiches_remboursement set etat = 'refusee', refusee_par = 'equipe', refusee_le = now(), motif_refus = 'autre' where commande = '#15433'`;
    await ecriture('envoi').traiterGestes();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1);
    assert.deepEqual(await lignesEnvois(), ['T53:envoye:-']);
  });
  // Même chose au niveau HTTP, par le vrai branchement (ecritureReelle, connecteurs Shopify et Gmail réels) et un fetch global bouchonné : seuls les
  // jetons, la relecture du remboursement et refundCreate répondent ; tout le reste rend 400. Défaut : aucune requête Shopify ; valeur large : UNE mutation.
  it('H13, périmètre réglé, vrai branchement et fetch bouchonné : défaut, aucune requête Shopify ni écriture ; valeur large, exactement un refundCreate', async () => {
    await reglages(OUVERT_AUTO);
    const id = await ficheSansGeste();
    let rembourseHttp = 0;
    const requetes: string[] = [];
    const origine = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url);
      const corps = typeof init?.body === 'string' ? init.body : String(init?.body ?? '');
      const j = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } });
      if (/oauth2\.googleapis\.com\/token/.test(u)) return j({ access_token: 'jeton-gmail-fictif', expires_in: 3600 });
      if (/\/admin\/oauth\/access_token/.test(u)) return j({ access_token: 'jeton-shopify-fictif', expires_in: 86399 });
      requetes.push(`${init?.method ?? 'GET'} ${u}${/mutation/.test(corps) ? ' MUTATION' : ''}`);
      if (/boutique-fictive\.myshopify\.com\/admin\/api\/[0-9-]+\/graphql\.json$/.test(u) && /refundCreate/.test(corps)) {
        rembourseHttp += 3000;
        return j({ data: { refundCreate: { refund: { id: 'gid://shopify/Refund/88', totalRefundedSet: { shopMoney: { amount: '30.00', currencyCode: 'EUR' } } }, userErrors: [] } } });
      }
      if (/boutique-fictive\.myshopify\.com\/admin\/api\/[0-9-]+\/graphql\.json$/.test(u) && /RemboursementRelu/.test(corps)) {
        const m = (c: number) => ({ shopMoney: { amount: (c / 100).toFixed(2), currencyCode: 'EUR' } });
        return j({ data: { orders: { nodes: [{
          id: 'gid://shopify/Order/1', name: '#15432', cancelledAt: '2026-11-19T10:00:00Z', displayFinancialStatus: rembourseHttp > 0 ? 'REFUNDED' : 'PAID', refundable: rembourseHttp === 0,
          presentmentCurrencyCode: 'EUR', totalRefundedSet: m(rembourseHttp),
          suggestedRefund: { amountSet: m(3000 - rembourseHttp), suggestedTransactions: rembourseHttp > 0 ? [] : [{ gateway: 'shopify_payments', kind: 'SUGGESTED_REFUND', parentTransaction: { id: TRANSACTION }, amountSet: m(3000), maximumRefundableSet: m(3000) }] },
        }] } } });
      }
      return new Response('{}', { status: 400 }); // refus net, jamais réessayé (Gmail réessaie un 5xx avec attente)
    }) as typeof fetch;
    const acces = {
      boite: BOITE, refreshToken: 'r-fictif', clientId: 'c-fictif', clientSecret: 's-fictif',
      futurlog: { baseUrl: 'https://futurlog.invalid', merchantCode: 'M', login: 'l', apiKey: 'k' },
      shopify: { handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-10' },
    };
    const mutations = () => requetes.filter((r) => r.endsWith('MUTATION'));
    try {
      for (let i = 0; i < 2; i++) await (await ecritureReelle(base.db, acces as any, 'envoi', { passageId, versionRouteur: 'v' })).traiterGestes();
      assert.deepEqual(requetes.filter((r) => /myshopify/.test(r)), [], 'défaut : aucune requête Shopify');
      assert.deepEqual(mutations(), [], 'défaut : aucune écriture dehors');
      assert.deepEqual(await fichesR(), ['a_valider:annulation_avant_expedition:-:3000:-:false:-']);
      await reglages({ remboursement_perimetre: 'fiches_a_montant' });
      for (let i = 0; i < 3; i++) await (await ecritureReelle(base.db, acces as any, 'envoi', { passageId, versionRouteur: 'v' })).traiterGestes();
    } finally {
      globalThis.fetch = origine;
    }
    assert.equal(mutations().length, 1, JSON.stringify(requetes));
    assert.match(mutations()[0]!, /^POST https:\/\/boutique-fictive\.myshopify\.com\/admin\/api\/2026-10\/graphql\.json MUTATION$/);
    assert.deepEqual(await fichesR(), ['faite:annulation_avant_expedition:-:3000:3000:true:gid://shopify/Refund/88']);
    assert.equal((await base.sql`select count(*)::int n from envois where code_message = 'T53' and fil_id = ${FIL}`)[0]!.n, 1, 'une seule T53 planifiée, sur la seule conversation');
    assert.ok(id > 0);
  });
  // PD-REMBOURSEMENT-AUTO (2026-11-23) : fiche produit_endommage (prix de la ligne, commande non annulée), par le vrai branchement et un fetch bouchonné.
  // Défaut du périmètre : aucune requête Shopify ; valeur large : montants relus juste avant, UNE mutation refundCreate au prix de la ligne (25.00), T63
  // planifiée sur la conversation, jamais T53 ; passages suivants : rien. Commande modifiée entre-temps (second article) : aucune mutation.
  it('PD-REMBOURSEMENT-AUTO, vrai branchement et fetch bouchonné : produit endommagé, un seul refundCreate au prix de la ligne, T63 ; défaut et commande modifiée : rien', async () => {
    await reglages(OUVERT_AUTO);
    await base.sql`update passages set version_api_shopify = '2026-10' where id = ${passageId}`;
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, manques, etat)
      values (${dossierId}, '#15432', 'produit_endommage', false, 2500, 3000, 0, '[]'::jsonb, 'a_valider')`;
    let rembourseHttp = 0;
    let lignes = 1;
    const requetes: string[] = [];
    const corpsMutations: string[] = [];
    const origine = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url);
      const corps = typeof init?.body === 'string' ? init.body : String(init?.body ?? '');
      const j = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } });
      if (/oauth2\.googleapis\.com\/token/.test(u)) return j({ access_token: 'jeton-gmail-fictif', expires_in: 3600 });
      if (/\/admin\/oauth\/access_token/.test(u)) return j({ access_token: 'jeton-shopify-fictif', expires_in: 86399 });
      requetes.push(`${init?.method ?? 'GET'} ${u}${/mutation/.test(corps) ? ' MUTATION' : ''}`);
      const graphql = /boutique-fictive\.myshopify\.com\/admin\/api\/[0-9-]+\/graphql\.json$/.test(u);
      const m = (c: number) => ({ shopMoney: { amount: (c / 100).toFixed(2), currencyCode: 'EUR' } });
      if (graphql && /refundCreate/.test(corps)) {
        corpsMutations.push(corps);
        rembourseHttp += 2500;
        return j({ data: { refundCreate: { refund: { id: 'gid://shopify/Refund/89', totalRefundedSet: m(2500) }, userErrors: [] } } });
      }
      if (graphql && /MontantsCommande/.test(corps)) {
        const parLigne = Math.floor(2500 / lignes);
        return j({ data: { orders: { nodes: [{
          name: '#15432', currencyCode: 'EUR', presentmentCurrencyCode: 'EUR', taxesIncluded: true, displayFinancialStatus: rembourseHttp > 0 ? 'PARTIALLY_REFUNDED' : 'PAID',
          totalPriceSet: m(3000), subtotalPriceSet: m(2500), totalDiscountsSet: m(0), totalTaxSet: m(417), totalRefundedSet: m(rembourseHttp),
          shippingLines: { nodes: [{ title: 'Livraison fictive', discountedPriceSet: m(500) }], pageInfo: { hasNextPage: false } },
          refunds: rembourseHttp > 0 ? [{ createdAt: '2026-11-19T13:00:00Z', totalRefundedSet: m(rembourseHttp) }] : [],
          lineItems: { nodes: Array.from({ length: lignes }, (_, i) => ({ title: `Produit fictif ${i}`, quantity: 1, discountedTotalSet: m(i === 0 ? 2500 - parLigne * (lignes - 1) : parLigne) })), pageInfo: { hasNextPage: false } },
        }] } } });
      }
      if (graphql && /RemboursementRelu/.test(corps)) {
        return j({ data: { orders: { nodes: [{
          id: 'gid://shopify/Order/1', name: '#15432', cancelledAt: null, displayFinancialStatus: rembourseHttp > 0 ? 'PARTIALLY_REFUNDED' : 'PAID', refundable: true,
          presentmentCurrencyCode: 'EUR', totalRefundedSet: m(rembourseHttp),
          suggestedRefund: { amountSet: m(3000 - rembourseHttp), suggestedTransactions: [{ gateway: 'shopify_payments', kind: 'SUGGESTED_REFUND', parentTransaction: { id: TRANSACTION }, amountSet: m(3000 - rembourseHttp), maximumRefundableSet: m(3000 - rembourseHttp) }] },
        }] } } });
      }
      return new Response('{}', { status: 400 });
    }) as typeof fetch;
    const acces = {
      boite: BOITE, refreshToken: 'r-fictif', clientId: 'c-fictif', clientSecret: 's-fictif',
      futurlog: { baseUrl: 'https://futurlog.invalid', merchantCode: 'M', login: 'l', apiKey: 'k' },
      shopify: { handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-10' },
    };
    const mutations = () => requetes.filter((r) => r.endsWith('MUTATION'));
    const passer = async (n: number) => { for (let i = 0; i < n; i++) await (await ecritureReelle(base.db, acces as any, 'envoi', { passageId, versionRouteur: 'v' })).traiterGestes(); };
    let modifiee: string[] = [];
    try {
      await passer(2);
      assert.deepEqual(requetes.filter((r) => /myshopify/.test(r)), [], 'périmètre par défaut : aucune requête Shopify');
      await reglages({ remboursement_perimetre: 'fiches_a_montant' });
      // L'écran, par le vrai chargeur de la page : « Sera remboursé automatiquement » ; une limite retirée : « Bloqué » (jamais seul).
      await reglages({ mode_cron: 'envoi' }); // le passage de ce test tourne en envoi ; l'écran lit le mode réglé
      const [pe] = await base.sql`select id from fiches_remboursement where regle = 'produit_endommage'`;
      const mode = async () => (await modesDesFiches(base.db, [(await lireFiche(base.db, pe!.id as number))!])).get(pe!.id as number)!;
      assert.deepEqual(await mode(), { mode: 'service_seul', detail: null, plafondNonFixe: false });
      await reglages({ remboursement_auto_max_jour_centimes: 'aucun' });
      assert.equal((await mode()).plafondNonFixe, true);
      assert.notEqual((await mode()).mode, 'service_seul');
      await reglages({ remboursement_auto_max_jour_centimes: '10000' });
      // Commande modifiée depuis la fiche (un second article) : la ligne ne se déduit plus, le montant recalculé diffère : aucune mutation, rendue.
      lignes = 2;
      await passer(1);
      modifiee = [...mutations()];
      const [rendue] = await base.sql`select etat, detail from fiches_remboursement where regle = 'produit_endommage'`;
      assert.deepEqual({ ...rendue }, { etat: 'a_valider', detail: 'a_la_main_montant_change' });
      // Une personne remet la fiche (nouvelle fiche, même commande) : le service la rembourse une fois, au prix de la ligne.
      await base.sql`update fiches_remboursement set etat = 'sans_objet', sans_objet_par = ${MYRIAM}, sans_objet_le = now() where regle = 'produit_endommage'`;
      await base.sql`delete from fiches_remboursement where regle = 'produit_endommage'`;
      await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, manques, etat)
        values (${dossierId}, '#15432', 'produit_endommage', false, 2500, 3000, 0, '[]'::jsonb, 'a_valider')`;
      lignes = 1;
      await passer(3);
    } finally {
      globalThis.fetch = origine;
    }
    assert.deepEqual(modifiee, [], 'commande modifiée : aucune mutation');
    assert.equal(mutations().length, 1, JSON.stringify(requetes));
    const v = JSON.parse(corpsMutations[0]!) as { variables: { input: { transactions: { amount: string; kind: string }[]; refundLineItems?: unknown } } };
    assert.deepEqual(v.variables.input.transactions.map((t) => [t.amount, t.kind]), [['25.00', 'REFUND']], 'prix de la ligne, jamais le total');
    assert.deepEqual(await fichesR(), ['faite:produit_endommage:-:2500:2500:true:gid://shopify/Refund/89']);
    const envois = await base.sql`select code_message from envois where fil_id = ${FIL} and code_message in ('T53', 'T63')`;
    assert.deepEqual(envois.map((e) => e.code_message), ['T63'], 'T63 planifiée une fois, jamais T53');
  });
  // Premier clic vaut preuve (Simon, 2026-11-23) : seule une annulation AUTOMATIQUE sans clic, preuve absente, passe encore à une personne.
  it('H13, preuve d\'orderCancel absente, automatique sans clic : l\'étape passe à une personne (« Annulez dans Shopify »), aucun appel ; cancelledAt relu ensuite : fait, fiche rattachée, aucune preuve posée', async () => {
    const { preuve_ordercancel_sans_remboursement: _p, preuve_refundcreate: _r, ...sansPreuve } = OUVERT_AUTO;
    await reglages(sansPreuve);
    decorH13();
    const id = await annulation(true);
    await (await jusquAAnnulation(id, 'envoi')).traiterGestes();
    assert.equal(await gesteA(id), 'confirme:annulation_shopify_main');
    await ecriture('envoi').traiterGestes();
    assert.equal(await gesteA(id), 'confirme:annulation_shopify_main', 'commande pas encore annulée dans Shopify : on attend');
    commande = { ...commande, annulee: true };
    await ecriture('envoi').traiterGestes();
    assert.equal(await gesteA(id), 'fait:-');
    assert.deepEqual(await fichesR(), [`a_valider:annulation_avant_expedition:${id}:3000:-:false:-`], 'remboursement automatique sans preuve : la fiche attend une personne');
    await ecriture('envoi').traiterGestes();
    assert.equal(appels.filter((a) => a === 'annuler').length, 0, 'aucun orderCancel sans preuve ni clic');
    assert.equal(appels.filter((a) => a === 'rembourser').length, 0, 'aucun refundCreate automatique sans preuve');
    assert.deepEqual((await base.sql`select count(*)::int n from intentions_action`)[0]!.n, 0);
    assert.deepEqual(await preuvesPosees(), [], 'une annulation faite à la main ne pose jamais la preuve');
  });

  // ---------- Premier clic vaut preuve (Simon, 2026-11-23, « c bon le test clic suffit ») ----------
  // Clic d'une personne par les vrais verbes (confirmerGeste, validerFiche), preuves absentes : le service fait le premier appel ; réussi et relu conforme, il pose
  // la preuve (parametres) avec une ligne de journal (auteur = la personne du clic). Écart : aucune preuve, rien rejoué. Automatique sans clic : refus (tests ci-dessus).
  it('premier clic : annulation cliquée sans preuve : UN orderCancel, relu annulé sans remboursement, preuve posée et journalisée ; « Je valide » sans preuve : UN refundCreate, hausse relue, preuve posée, T53 ; rien rejoué', async () => {
    await base.sql`truncate journal_reglages restart identity`;
    const { preuve_ordercancel_sans_remboursement: _p, preuve_refundcreate: _r, ...sansPreuve } = OUVERT_CONFIRME;
    await reglages(sansPreuve);
    decorH13();
    const id = await annulation();
    const e = await jusquAAnnulation(id, 'ombre');
    assert.deepEqual(await preuvesPosees(), [], 'rien avant l\'appel');
    await e.traiterGestes();
    assert.equal(await gesteA(id), 'fait:-');
    assert.equal(appels.filter((a) => a === 'annuler').length, 1, 'le clic fait l\'appel, preuve absente');
    assert.deepEqual(await preuvesPosees(), ['preuve_ordercancel_sans_remboursement=oui']);
    assert.deepEqual(await journalPreuves(), [`${MYRIAM}:preuve_ordercancel_sans_remboursement:->oui`]);
    assert.deepEqual(await fichesR(), [`a_valider:annulation_avant_expedition:${id}:3000:-:false:-`]);
    assert.equal(appels.filter((a) => a === 'rembourser').length, 0, 'aucun remboursement sans « Je valide »');
    const [f] = await base.sql`select id from fiches_remboursement`;
    assert.equal((await validerFiche(base.db, { id: f!.id, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
    await ecriture('ombre').traiterGestes();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1);
    assert.deepEqual(await fichesR(), [`faite:annulation_avant_expedition:${id}:3000:3000:true:gid://shopify/Refund/77`]);
    assert.deepEqual(await preuvesPosees(), ['preuve_ordercancel_sans_remboursement=oui', 'preuve_refundcreate=oui']);
    assert.deepEqual(await journalPreuves(), [`${MYRIAM}:preuve_ordercancel_sans_remboursement:->oui`, `${MYRIAM}:preuve_refundcreate:->oui`]);
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T53:envoye:-']);
    for (let i = 0; i < 2; i++) { const x = ecriture('ombre'); await x.reconcilier(); await x.traiterGestes(); }
    assert.deepEqual([appels.filter((a) => a === 'annuler').length, appels.filter((a) => a === 'rembourser').length], [1, 1], 'jamais rejoué');
    assert.equal((await journalPreuves()).length, 2, 'une ligne de journal par preuve, jamais deux');
    assert.deepEqual(await exceptionsH13(), []);
  });

  it('premier clic : écart relu (orderCancel qui rembourse, job en échec, refundCreate au montant différent, issue inconnue) : aucune preuve, exception, jamais rejoué', async () => {
    const { preuve_ordercancel_sans_remboursement: _p, preuve_refundcreate: _r, ...sansPreuve } = OUVERT_CONFIRME;
    for (const [nom, prep, exc] of [
      ['annulation qui rembourse', () => decorH13({ effetDeBord: 3000 }), 'geste_rembourse_par_annulation'],
      ['job en échec', () => { decorH13(); job = { fini: true, statut: 'FAILED', codeErreur: 'X', annulee: false, rembourse: null }; }, 'geste_ordercancel_echec'],
      ['orderCancel ambigu', () => { decorH13(); annuler = async () => { throw new Error('socket hang up'); }; }, 'geste_ordercancel_ambigu'],
    ] as const) {
      await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action, journal_reglages restart identity cascade`;
      await base.sql`delete from decisions where route = 'exception' and message_gmail ~ '^geste:'`;
      await base.sql`delete from parametres`;
      commande = { ...commande, annulee: false, financier: 'PAID', dejaRembourse: '0.00' };
      suivi = { etats: [1], colise: false, colis: [] };
      appels = [];
      await reglages(sansPreuve);
      prep();
      const id = await annulation();
      await (await jusquAAnnulation(id, 'ombre')).traiterGestes();
      for (let i = 0; i < 2; i++) { const x = ecriture('ombre'); await x.reconcilier(); await x.traiterGestes(); }
      assert.equal(appels.filter((a) => a === 'annuler').length, 1, `${nom} : un seul appel`);
      assert.deepEqual(await preuvesPosees(), [], `${nom} : aucune preuve`);
      assert.deepEqual(await journalPreuves(), [], nom);
      assert.ok((await exceptionsH13()).includes(exc), `${nom} : ${JSON.stringify(await exceptionsH13())}`);
    }
    // Remboursement au clic, hausse relue différente du montant : fait avec exception, aucune preuve ; jamais un second refundCreate.
    await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action, journal_reglages restart identity cascade`;
    await base.sql`delete from decisions where route = 'exception' and message_gmail ~ '^(geste|remboursement):'`;
    await base.sql`delete from parametres`;
    commande = { ...commande, annulee: false, financier: 'PAID', dejaRembourse: '0.00' };
    suivi = { etats: [1], colise: false, colis: [] };
    appels = [];
    await reglages({ ...sansPreuve, preuve_ordercancel_sans_remboursement: 'oui' });
    decorH13();
    remboursement = async () => { rembourse += 100; return { issue: 'ok', valeur: { refundId: 'gid://shopify/Refund/78' } }; };
    const id = await annulation();
    await (await jusquAAnnulation(id, 'ombre')).traiterGestes();
    const [f] = await base.sql`select id from fiches_remboursement`;
    assert.equal((await validerFiche(base.db, { id: f!.id, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
    for (let i = 0; i < 3; i++) { const x = ecriture('ombre'); await x.reconcilier(); await x.traiterGestes(); }
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1, 'un seul refundCreate');
    assert.deepEqual(await preuvesPosees(), ['preuve_ordercancel_sans_remboursement=oui'], 'hausse différente : preuve de refundCreate non posée');
    assert.deepEqual(await journalPreuves(), []);
    assert.ok((await exceptionsH13()).includes('remboursement_montant_different'));
    // Issue inconnue de refundCreate : ambiguë, aucune preuve, jamais rejouée.
    await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action restart identity cascade`;
    commande = { ...commande, annulee: false, financier: 'PAID', dejaRembourse: '0.00' };
    suivi = { etats: [1], colise: false, colis: [] };
    appels = [];
    decorH13();
    remboursement = async () => { throw new Error('socket hang up'); };
    const id2 = await annulation();
    await (await jusquAAnnulation(id2, 'ombre')).traiterGestes();
    const [f2] = await base.sql`select id from fiches_remboursement`;
    assert.equal((await validerFiche(base.db, { id: f2!.id, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
    for (let i = 0; i < 3; i++) { const x = ecriture('ombre'); await x.reconcilier(); await x.traiterGestes(); }
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1, 'issue inconnue : jamais rejouée');
    assert.deepEqual(await preuvesPosees(), ['preuve_ordercancel_sans_remboursement=oui']);
  });

  it('premier clic : annulation cliquée arrivée à « Annulez dans Shopify » (fiche d\'avant le premier clic) puis annulée à la main : fait, AUCUNE preuve posée', async () => {
    await base.sql`truncate journal_reglages restart identity`;
    const { preuve_ordercancel_sans_remboursement: _p, ...sansPreuve } = OUVERT_CONFIRME;
    await reglages(sansPreuve);
    decorH13();
    const id = await annulation();
    await base.sql`update gestes set etape = 'annulation_shopify_main', etat = 'confirme' where id = ${id}`; // état d'arrivée d'avant le premier clic
    commande = { ...commande, annulee: true };
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteA(id), 'fait:-');
    assert.equal(appels.filter((a) => a === 'annuler').length, 0);
    assert.deepEqual(await preuvesPosees(), ['preuve_refundcreate=oui'], 'l\'annulation faite par une personne ne prouve rien du service');
    assert.deepEqual(await journalPreuves(), []);
  });

  it('premier clic : paiement seulement autorisé, libéré par l\'annulation (VOIDED) : conforme (rien remboursé), preuve d\'orderCancel posée ; preuve retirée par l\'administration (`non`) : jamais écrasée', async () => {
    await base.sql`truncate journal_reglages restart identity`;
    const { preuve_ordercancel_sans_remboursement: _p, ...sansPreuve } = OUVERT_CONFIRME;
    await reglages(sansPreuve);
    decorH13({ financier: 'VOIDED' });
    const id = await annulation();
    await (await jusquAAnnulation(id, 'ombre')).traiterGestes();
    assert.deepEqual(await preuvesPosees(), ['preuve_ordercancel_sans_remboursement=oui', 'preuve_refundcreate=oui']);
    assert.deepEqual(await journalPreuves(), [`${MYRIAM}:preuve_ordercancel_sans_remboursement:->oui`]);
    // Preuve retirée (`non`) : le clic agit encore (une personne a décidé), la valeur de l'administration reste.
    await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action, journal_reglages restart identity cascade`;
    await base.sql`update parametres set valeur = 'non' where cle = 'preuve_ordercancel_sans_remboursement'`;
    commande = { ...commande, annulee: false, financier: 'PAID', dejaRembourse: '0.00' };
    suivi = { etats: [1], colise: false, colis: [] };
    appels = [];
    decorH13();
    const id2 = await annulation();
    const e = await jusquAAnnulation(id2, 'ombre');
    await e.traiterGestes();
    assert.equal(appels.filter((a) => a === 'annuler').length, 1);
    assert.equal(await gesteA(id2), 'fait:-');
    assert.deepEqual(await preuvesPosees(), ['preuve_ordercancel_sans_remboursement=non', 'preuve_refundcreate=oui']);
    assert.deepEqual(await journalPreuves(), []);
    assert.equal(e.comptes.preuve_ordercancel_retiree, 1);
  });

  it('H13, orderCancel refusé ou job en échec : geste en échec, exception, aucune fiche, jamais rejoué ; fiche tenue par une autre règle : exception, rien écrasé', async () => {
    for (const [nom, prep, etat, motif] of [
      ['refus sûr', () => { annuler = async () => ({ issue: 'refuse', code: 'INVALID' }); }, 'echec:-', 'geste_ordercancel_refuse'],
      ['job FAILED', () => { job = { fini: true, statut: 'FAILED', codeErreur: 'X', annulee: false, rembourse: null }; }, 'echec:-', 'geste_ordercancel_echec'],
      ['fiche tenue', async () => {
        await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, manques, etat)
          values (${dossierId}, '#15432', 'produit_endommage', false, 1000, 3000, 0, '[]'::jsonb, 'a_valider')`;
      }, 'fait:-', 'geste_fiche_fiche_tenue'],
    ] as const) {
      await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action restart identity cascade`;
      await base.sql`delete from decisions where route = 'exception' and message_gmail ~ '^geste:'`;
      commande = { ...commande, annulee: false, financier: 'PAID', dejaRembourse: '0.00' };
      suivi = { etats: [1], colise: false, colis: [] };
      appels = [];
      await reglages(OUVERT_CONFIRME);
      decorH13();
      await prep();
      const id = await annulation();
      await (await jusquAAnnulation(id, 'ombre')).traiterGestes();
      await ecriture('ombre').traiterGestes();
      assert.equal(await gesteA(id), etat, nom);
      assert.deepEqual(await exceptionsH13(), [motif], nom);
      assert.equal(appels.filter((a) => a === 'annuler').length, 1, nom);
      assert.ok((await fichesR()).every((f) => !f.includes('annulation_avant_expedition')), nom);
    }
  });

  it('H13, adresse : attente du transporteur relue à chaque passage ; code connu : fait et T58 planifiée ; colis remis (40) : sans objet, exception, aucune T58', async () => {
    for (const [nom, final, attendu, exc, envois] of [
      ['transporteur connu', { etats: [30], colise: true, colis: [{ numeroSuivi: 'X1', url: null, dateExpedition: null, transporteur: 'CPR_72A' }] }, 'fait', [], 1],
      ['colis remis', { etats: [40], colise: true, colis: [{ numeroSuivi: 'X1', url: null, dateExpedition: null, transporteur: 'CPR_72A' }] }, 'sans_objet', ['geste_colis_parti'], 0],
    ] as const) {
      await base.sql`truncate gestes, tickets, envois, intentions_action restart identity cascade`;
      await base.sql`delete from decisions where route = 'exception' and message_gmail ~ '^geste:'`;
      suivi = { etats: [1], colise: false, colis: [] };
      await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
      const id = await fiche();
      await ecriture().traiterGestes();
      await base.sql`update gestes set constat = 'futurlog_fait', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
      await ecriture().traiterGestes();
      assert.equal(await gesteA(id), 'confirme:attente_transporteur', nom);
      await ecriture().traiterGestes();
      assert.equal(await gesteA(id), 'confirme:attente_transporteur', `${nom} : aucun colis encore`);
      suivi = final;
      await ecriture().traiterGestes();
      assert.equal((await geste(id)).etat, attendu, nom);
      assert.deepEqual(await exceptionsH13(), exc, nom);
      assert.equal((await lignesEnvois()).filter((l) => l.startsWith('T58')).length, envois, nom);
    }
  });

  it('H13, fiche de remboursement réelle depuis la décision : rien en ombre ni position coupée ; à valider sinon ; puis requalifiée par l\'annulation du service', async () => {
    const entree = entreeReprise('Bonjour, je voudrais être remboursée de ma commande #15432, merci.', { intention: 'autre_sav', a: { numero: '15432' }, b: { numero: '15432' },
      commande: { etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED', statutFinancier: 'PAID', carrierCode: null, expedieeIlYaJours: null } as any });
    const ctx = { passageId, mode: 'envoi', filId: FIL, messageGmail: 'm1', decisionId, rejeu: false, demandeurHache: H, entree, sortie: router(entree), commande: null, expeditions: [],
      intentions: { A: 'autre_sav', B: 'autre_sav' } } as any;
    await reglages({ mode_cron: 'ombre' });
    await ecriture('envoi').apresDecision(ctx);
    await reglages({ mode_cron: 'envoi', geste_remboursement: 'coupe' });
    await ecriture('envoi').apresDecision(ctx);
    assert.deepEqual(await fichesR(), [], 'ombre ou position coupée : aucune fiche réelle');
    await reglages({ geste_remboursement: 'confirme' });
    montants = MONTANTS;
    await ecriture('envoi').apresDecision(ctx);
    assert.deepEqual(await fichesR(), ['a_valider:sans_regle:-:-:-:false:-'], 'fiche réelle à valider, sans règle (commande non annulée)');
    assert.deepEqual(appels, ['montants'], 'une lecture des montants, aucune écriture');
    // L'annulation du service conclue requalifie cette fiche (règle, montants relus, lien) au lieu d'en créer une seconde.
    await reglages(OUVERT_CONFIRME);
    decorH13();
    const id = await annulation();
    await (await jusquAAnnulation(id, 'ombre')).traiterGestes();
    assert.deepEqual(await fichesR(), [`a_valider:annulation_avant_expedition:${id}:3000:-:false:-`]);
  });

  // --- Revue de H13 : refus relus, processus coupés ---
  const detailsFiches = async () => (await base.sql`select etat, detail from fiches_remboursement where not simulee order by id`).map((f) => `${f.etat}:${f.detail ?? '-'}`);
  const exceptionsUrgentes = async () => (await base.sql`select motif, urgente from decisions where route = 'exception' and message_gmail ~ '^(geste|remboursement):' order by id`)
    .map((r) => `${r.motif}${r.urgente ? '!' : ''}`);

  it('revue H13 : refus de la relecture après « Je valide » (montant changé, plusieurs paiements, déjà remboursé) : fiche rendue à une personne, exception urgente, jamais retentée', async () => {
    for (const [code, ecart] of [
      ['montant_change', (r: any) => ({ ...r, suggereCentimes: 2500 })],
      ['plusieurs_paiements', (r: any) => ({ ...r, transactions: [...r.transactions, { gateway: 'manuel', parentId: 'gid://shopify/OrderTransaction/2', maxCentimes: 500 }] })],
      ['deja_rembourse', (r: any) => ({ ...r, dejaRembourseCentimes: 500 })],
    ] as const) {
      await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action restart identity cascade`;
      await base.sql`delete from decisions where route = 'exception' and message_gmail ~ '^(geste|ticket|envoi):'`;
      commande = { ...commande, annulee: false, financier: 'PAID', dejaRembourse: '0.00' };
      suivi = { etats: [1], colise: false, colis: [] };
      appels = [];
      await reglages(OUVERT_CONFIRME);
      decorH13();
      const id = await annulation();
      await (await jusquAAnnulation(id, 'ombre')).traiterGestes();
      const [f] = await base.sql`select id from fiches_remboursement`;
      assert.equal((await validerFiche(base.db, { id: f!.id, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
      const normal = relu;
      relu = () => ecart(normal());
      for (let i = 0; i < 3; i++) await ecriture('ombre').traiterGestes();
      assert.equal(appels.filter((a) => a === 'rembourser').length, 0, code);
      assert.deepEqual(await detailsFiches(), [`a_faire_shopify:a_la_main_${code}`], code);
      assert.deepEqual(await exceptionsUrgentes(), [`remboursement_${code}!`], `${code} : une exception, une seule`);
      // Les faits redeviennent conformes : la fiche reste à une personne (elle a peut-être déjà remboursé dans Shopify), jamais un remboursement du service.
      relu = normal;
      await ecriture('ombre').traiterGestes();
      assert.equal(appels.filter((a) => a === 'rembourser').length, 0, `${code} : rendue, jamais reprise`);
    }
  });

  // --- Vérification de H13 : plafonds et clic en automatique, exécuteur et fiche jugés par la même règle (core/remboursement.ts) ---
  const modeDe = async (id: number) => (await modesDesFiches(base.db, [(await lireFiche(base.db, id))!])).get(id)!.mode;
  async function ficheAutomatique(r: Record<string, string>): Promise<{ id: number; fiche: number }> {
    await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action, parametres restart identity cascade`;
    await base.sql`delete from decisions where route = 'exception' and message_gmail ~ '^(geste|ticket|envoi|remboursement):'`;
    commande = { ...commande, annulee: false, financier: 'PAID', dejaRembourse: '0.00' };
    suivi = { etats: [1], colise: false, colis: [] };
    appels = [];
    await reglages({ ...OUVERT_AUTO, mode_cron: 'envoi', ...r });
    decorH13();
    const id = await annulation(true);
    await jusquAAnnulation(id, 'envoi');
    const normal = relu;
    relu = () => { throw new Error('Shopify indisponible'); }; // la fiche naît à valider : relecture en échec au passage où elle est rattachée
    await ecriture('envoi').traiterGestes();
    relu = normal;
    const [f] = await base.sql`select id from fiches_remboursement where not simulee`;
    return { id, fiche: f!.id as number };
  }
  const quatrePassages = async () => { for (let i = 0; i < 4; i++) { const e = ecriture('envoi'); await e.reconcilier(); await e.traiterGestes(); } };

  it('vérification de H13 (constat 1) : montant au-dessus du plafond par remboursement ou du jour, envois depuis l’application coupés : fiche rendue à une personne, exception urgente, la fiche le dit', async () => {
    for (const [nom, plafonds, code] of [['par remboursement', { remboursement_auto_max_centimes: '2999' }, 'plafond_depasse'],
      ['du jour', { remboursement_auto_max_jour_centimes: '2999' }, 'plafond_depasse'], ['vide', { remboursement_auto_max_centimes: 'aucun' }, 'plafond_vide']] as const) {
      const { fiche } = await ficheAutomatique({ ...plafonds, envoi_manuel_actif: 'non' });
      assert.deepEqual(await detailsFiches(), ['a_valider:-'], nom);
      assert.equal(await modeDe(fiche), 'personne', `${nom} : avant le passage, la fiche ne promet pas « le service rembourse seul »`);
      await quatrePassages();
      assert.equal(appels.filter((a) => a === 'rembourser').length, 0, nom);
      assert.deepEqual(await detailsFiches(), [`a_valider:a_la_main_${code}`], nom);
      assert.deepEqual(await exceptionsUrgentes(), [`remboursement_${code}!`], `${nom} : une exception, une seule`);
      assert.equal(await modeDe(fiche), 'rendue', `${nom} : « Je l’ai fait » revient`);
    }
  });

  it('vérification de H13 (constat 1) : au-dessus du plafond, envois depuis l’application ouverts : la fiche attend « Je valide » (elle le dit), puis le service rembourse une fois', async () => {
    const { fiche } = await ficheAutomatique({ remboursement_auto_max_centimes: '2999', envoi_manuel_actif: 'oui' });
    assert.equal(await modeDe(fiche), 'service_au_clic');
    await quatrePassages();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 0);
    assert.deepEqual(await detailsFiches(), ['a_valider:-'], 'rien marqué : elle attend le clic');
    assert.deepEqual(await exceptionsUrgentes(), []);
    assert.equal((await validerFiche(base.db, { id: fiche, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
    assert.equal(await modeDe(fiche), 'service_au_clic');
    await quatrePassages();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1, 'le clic décide, sans plafond, une seule fois');
    assert.deepEqual(await detailsFiches(), ['faite:-']);
  });

  it('vérification de H13 (constat 1) : seule la somme du jour déborde : passager, la fiche attend (rien marqué) et dit que le service rembourse seul', async () => {
    const { fiche } = await ficheAutomatique({ remboursement_auto_max_jour_centimes: '5000', envoi_manuel_actif: 'non' });
    // Un remboursement du service déjà fait aujourd'hui (3000) : 3000 + 3000 > 5000.
    await base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, manques, etat,
      faite_par_service, faite_le, cle_idempotence, rembourse_le) values (${dossierId}, '#15499', 'annulation_avant_expedition', false, 3000, 3000, 0, '[]'::jsonb, 'faite', true, ${HORLOGE.toISOString()},
      gen_random_uuid(), ${HORLOGE.toISOString()})`;
    await quatrePassages();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 0);
    assert.deepEqual(await detailsFiches(), ['a_valider:-', 'faite:-'], 'passager : rien marqué');
    assert.deepEqual(await exceptionsUrgentes(), []);
    assert.equal(await modeDe(fiche), 'service_seul');
  });

  it('« sans plafond » (décision du 2026-12-01, points 15 et 23) : les deux côtés sans plafond, le service rembourse seul même sous un jour déjà chargé ; un côté vide ou chiffré refuse comme avant', async () => {
    const SANS = { remboursement_auto_max_centimes: 'sans_plafond', remboursement_auto_max_jour_centimes: 'sans_plafond', envoi_manuel_actif: 'non' };
    // Un remboursement du service déjà fait aujourd'hui, très au-dessus de tout plafond chiffré : il ne retient rien sous « sans plafond ».
    const dejaFait = async () => base.sql`insert into fiches_remboursement (dossier_id, commande, regle, simulee, montant_propose_centimes, total_paye_centimes, deja_rembourse_centimes, manques, etat,
      faite_par_service, faite_le, cle_idempotence, rembourse_le) values (${dossierId}, '#15499', 'annulation_avant_expedition', false, 99999, 99999, 0, '[]'::jsonb, 'faite', true, ${HORLOGE.toISOString()},
      gen_random_uuid(), ${HORLOGE.toISOString()})`;
    const { fiche } = await ficheAutomatique(SANS);
    await dejaFait();
    assert.equal(await modeDe(fiche), 'service_seul', 'la fiche le dit : le service rembourse seul');
    await quatrePassages();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1, 'remboursé une fois, sans plafond');
    assert.deepEqual((await detailsFiches()).sort(), ['faite:-', 'faite:-']);
    assert.deepEqual(await exceptionsUrgentes(), []);
    // Contre-épreuves, mêmes faits : « aucun » (retiré) et vide refusent encore ; un côté chiffré trop bas refuse encore.
    for (const [nom, plafonds, code] of [
      ['unité retirée, jour sans plafond', { ...SANS, remboursement_auto_max_centimes: 'aucun' }, 'plafond_vide'],
      ['jour retiré, unité sans plafond', { ...SANS, remboursement_auto_max_jour_centimes: 'aucun' }, 'plafond_vide'],
      ['unité chiffrée trop basse, jour sans plafond', { ...SANS, remboursement_auto_max_centimes: '2999' }, 'plafond_depasse'],
      ['jour chiffré trop bas, unité sans plafond', { ...SANS, remboursement_auto_max_jour_centimes: '2999' }, 'plafond_depasse'],
    ] as const) {
      await ficheAutomatique(plafonds);
      await quatrePassages();
      assert.equal(appels.filter((a) => a === 'rembourser').length, 0, nom);
      assert.deepEqual(await detailsFiches(), [`a_valider:a_la_main_${code}`], nom);
    }
  });

  it('vérification de H13 (constat 2) : automatique, envois depuis l’application coupés, « Je valide » : la porte automatique reste ouverte, le service rembourse une fois', async () => {
    const { fiche } = await ficheAutomatique({ envoi_manuel_actif: 'non' });
    assert.equal(await modeDe(fiche), 'service_seul');
    assert.equal((await validerFiche(base.db, { id: fiche, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
    assert.equal(await modeDe(fiche), 'service_seul', 'la fiche validée dit que le service rembourse');
    await quatrePassages();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1);
    assert.deepEqual(await detailsFiches(), ['faite:-']);
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T53:envoye:-'], 'T53 sous la même règle : la cliente est prévenue');
    // Même fiche validée, aucune porte ouverte (passage d'ombre) : la fiche dit « une personne » et « Je l'ai fait » revient.
    const autre = await ficheAutomatique({ envoi_manuel_actif: 'non', mode_cron: 'ombre' });
    assert.equal((await validerFiche(base.db, { id: autre.fiche, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
    assert.equal(await modeDe(autre.fiche), 'personne');
  });

  it('revue H13 : processus coupé après la réservation de refundCreate (remboursé chez Shopify, issue jamais écrite) : la réconciliation le rend ambigu, la relecture conclut faite, T53 part', async () => {
    await reglages(OUVERT_CONFIRME);
    decorH13();
    const id = await annulation();
    await (await jusquAAnnulation(id, 'ombre')).traiterGestes();
    const [f] = await base.sql`select id from fiches_remboursement`;
    assert.equal((await validerFiche(base.db, { id: f!.id, auteur: MYRIAM, le: HORLOGE, relu: 0 })).ok, true);
    remboursement = async (d) => {
      rembourse += Math.round(Number(d.montant) * 100);
      throw new ErreurAuthShopify(401, 'processus coupé'); // le passage meurt : rien n'écrit l'issue
    };
    await assert.rejects(ecriture('ombre').traiterGestes());
    assert.deepEqual(await detailsFiches(), ['rembourse_en_cours:-']);
    // Sans réconciliation, rien ne bouge jamais (c'était le défaut) ; avec elle : ambigu, exception urgente, puis relecture de la hausse.
    await ecriture('ombre').traiterGestes();
    assert.deepEqual(await detailsFiches(), ['rembourse_en_cours:-']);
    const e = ecriture('ombre');
    await e.reconcilier();
    assert.equal(e.comptes.remboursement_en_cours_sans_resultat, 1);
    assert.deepEqual(await detailsFiches(), ['ambigu:intention_sans_resultat']);
    assert.ok((await exceptionsUrgentes()).includes('remboursement_ambigu!'));
    await e.traiterGestes();
    assert.equal(appels.filter((a) => a === 'rembourser').length, 1, 'jamais un second refundCreate');
    assert.deepEqual(await fichesR(), [`faite:annulation_avant_expedition:${id}:3000:3000:true:-`]);
    assert.deepEqual(await lignesEnvois(), ['T54:envoye:-', 'T53:envoye:-'], 'T53 dite à la cliente');
  });

  it('revue H13 : processus coupé après l\'intention d\'orderCancel : la réconciliation rend l\'action ambiguë (exception urgente), jamais un second appel ; résultat noté : la suite reprend', async () => {
    await reglages(OUVERT_CONFIRME);
    decorH13();
    const id = await annulation();
    const lance = annuler;
    annuler = async (a) => { await lance(a); throw new ErreurAuthShopify(401, 'processus coupé'); };
    const e0 = await jusquAAnnulation(id, 'ombre');
    await assert.rejects(e0.traiterGestes());
    for (let i = 0; i < 2; i++) await ecriture('ombre').traiterGestes();
    assert.equal(await gesteA(id), 'confirme:ordercancel_apres_f6', 'sans réconciliation : « déjà pris » à chaque passage');
    const e = ecriture('ombre');
    await e.reconcilierGestes!();
    assert.equal(await gesteA(id), 'ambigu:-');
    assert.equal((await geste(id)).detail, 'ordercancel_apres_f6_ambigu');
    assert.deepEqual(await exceptionsUrgentes(), ['geste_ordercancel_ambigu!']);
    for (let i = 0; i < 2; i++) { await ecriture('ombre').reconcilier(); await ecriture('ombre').traiterGestes(); }
    assert.equal(appels.filter((a) => a === 'annuler').length, 1, 'jamais rejoué');
    assert.deepEqual(await exceptionsUrgentes(), ['geste_ordercancel_ambigu!']);
    // Le résultat du job a été noté, l'issue non : la réconciliation reprend par la relecture du job (aucun second appel).
    await base.sql`truncate gestes, tickets, fiches_remboursement, envois, intentions_action restart identity cascade`;
    await base.sql`delete from decisions where route = 'exception' and message_gmail ~ '^(geste|ticket|envoi):'`;
    commande = { ...commande, annulee: false, financier: 'PAID', dejaRembourse: '0.00' };
    suivi = { etats: [1], colise: false, colis: [] };
    appels = [];
    decorH13();
    const id2 = await annulation();
    await jusquAAnnulation(id2, 'ombre');
    commande = { ...commande, annulee: true };
    await base.sql`insert into intentions_action (commande, type, passage_id, resultat) values ('#15432', ${`geste:${id2}:ordercancel`}, ${passageId}, ${JOB})`;
    const e2 = ecriture('ombre');
    await e2.reconcilier();
    await e2.traiterGestes();
    assert.equal(await gesteA(id2), 'fait:-');
    assert.equal(appels.filter((a) => a === 'annuler').length, 0);
    assert.deepEqual(await fichesR(), [`a_valider:annulation_avant_expedition:${id2}:3000:-:false:-`]);
  });

  // --- H13, fin : renvoi de bout en bout (conception `h12/h13-fin.md` §2.3, preuves P4 à P7, P9) ---
  const RENVOI = '#15999';
  const LIGNE_ORIGINE = { quantite: 2, restante: 2, remboursable: 2, sku: 'BX-KIT-01', variante: 'gid://shopify/ProductVariant/31', stock: 12, prixCentimes: 2245, devise: 'EUR' };
  const OUVERT_RENVOI = { geste_renvoi: 'confirme', envoi_manuel_actif: 'oui', preuve_ordercreate_jeton: 'oui' };
  const OUVERT_RENVOI_AUTO = { ...OUVERT_RENVOI, geste_renvoi: 'auto', envoi_actif: 'oui', renvois_max_par_jour: '3', renvois_valeur_max_jour_centimes: '10000', renvois_max_par_demandeur_90_jours: '2' };
  const EXPEDIE = { etats: [40], colise: true, colis: [{ numeroSuivi: 'XR1', url: 'https://www.mondialrelay.com/suivi?n=XR1', dateExpedition: null, transporteur: 'MRE_24R' }] };
  async function renvoiPrepare(o: { cliquer?: boolean } = {}): Promise<number> {
    commande = { ...commande, client: 'gid://shopify/Customer/900', adresse: ANCIENNE, modesLivraison: [{ title: 'Point relais fictif', code: 'PR', source: 'mondial' }], attributs: [], lignes: [LIGNE_ORIGINE] };
    suivis[RENVOI] = null; // le renvoi n'est pas encore chez Futurlog
    await base.sql`update decisions set numero_retenu = '#15432', motif = 'pieces_rattachees', route = 'flux_3' where id = ${decisionId}`;
    // Vrai verbe du constat (« Futurlog reconnaît l'erreur »), comme l'action serveur de la page d'une demande.
    const r = await preparerRenvoiReel(base.db, { dossierId, auteur: MYRIAM, constat: 'futurlog_reconnait_erreur', lignes: [{ sku: 'BX-KIT-01', quantite: 1 }] }, HORLOGE);
    assert.equal(r.ok, true, JSON.stringify(r));
    const id = (r as { id: number }).id;
    if (o.cliquer !== false && (r as { position: string }).position === 'confirme') assert.equal((await confirmerGeste(base.db, id, MYRIAM, HORLOGE)).ok, true);
    return id;
  }
  const gesteR = async (id: number) => {
    const g = (await base.sql`select etat, etape, commande_renvoi, detail, motif_attente, valeur_centimes from gestes where id = ${id}`)[0]!;
    return `${g.etat}:${g.etape ?? '-'}:${g.commande_renvoi ?? '-'}:${g.detail ?? '-'}`;
  };
  // État d'arrivée d'un renvoi passé à une personne (automatique sans clic ni preuve, chemin prouvé par P7 ; ou fiche d'avant le premier clic) : décor des
  // tests qui jugent le renvoi donné à la main, pas le chemin qui y mène.
  const versLaMain = async (id: number) => { await base.sql`update gestes set etape = 'renvoi_shopify_main' where id = ${id} and etape = 'ordercreate'`; };
  const intentionsR = async () => (await base.sql`select type, resultat from intentions_action order by id`).map((r) => `${r.type}=${r.resultat ?? '-'}`);

  it('RENVOI-NOTE-0101 : en automatique, un renvoi déjà noté dans Shopify rend la fiche à une personne, qui garde la main', async () => {
    renvoisNotes = async () => ['#15440'];
    try {
      await reglages({ ...OUVERT_RENVOI_AUTO, preuve_ordercreate: 'oui' });
      const id = await renvoiPrepare();
      await ecriture('envoi').traiterGestes();
      assert.deepEqual([demandesRenvoi.length, (await gesteR(id)).split(':')[0]], [0, 'a_confirmer']);
      assert.equal((await confirmerGeste(base.db, id, MYRIAM, HORLOGE)).ok, true);
      await ecriture('envoi').traiterGestes();
      assert.equal(demandesRenvoi.length, 1, 'le clic d\'une personne qui voit la note décide');
    } finally { renvoisNotes = null; }
  });
  it('RENVOI-NOTE-0101 : note illisible : la fiche attend, rien n\'est créé', async () => {
    renvoisNotes = async () => { throw new Error('réseau'); };
    try {
      await reglages({ ...OUVERT_RENVOI_AUTO, preuve_ordercreate: 'oui' });
      const id = await renvoiPrepare();
      await ecriture('envoi').traiterGestes();
      assert.deepEqual([demandesRenvoi.length, await gesteR(id)], [0, 'confirme:ordercreate:-:-']);
    } finally { renvoisNotes = null; }
  });
  it('RENVOI-NOTE-0101 : aucune note : le renvoi automatique part comme avant', async () => {
    renvoisNotes = async () => [];
    try {
      await reglages({ ...OUVERT_RENVOI_AUTO, preuve_ordercreate: 'oui' });
      const id = await renvoiPrepare();
      await ecriture('envoi').traiterGestes();
      assert.equal(demandesRenvoi.length, 1, JSON.stringify([await gesteR(id), appels]));
    } finally { renvoisNotes = null; }
  });
  it('H13 fin, P4 : renvoi confirmé de bout en bout : constat, clic, relecture, UN orderCreate, n° gardé, T47 ; suivi à 40 : T48 ; rien rejoué', async () => {
    await reglages(OUVERT_RENVOI);
    const id = await renvoiPrepare();
    let vuAvantAppel: unknown = null;
    creer = async () => {
      vuAvantAppel = await intentionsR();
      return { issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } };
    };
    await ecriture('ombre').traiterGestes();
    assert.deepEqual(appels.slice(0, 5), ['fil', 'suivi', 'commande', 'chercherRenvoi', 'creerRenvoi'], 'relecture complète, recherche, puis un seul appel');
    assert.deepEqual(vuAvantAppel, [`geste:${id}:ordercreate=-`], 'intention écrite avant l\'appel');
    assert.deepEqual(demandesRenvoi.map((d) => [d.geste, d.origine, d.client, JSON.stringify(d.lignes), d.modesLivraison.length]),
      [[id, '#15432', 'gid://shopify/Customer/900', JSON.stringify([{ variante: 'gid://shopify/ProductVariant/31', quantite: 1 }]), 1]]);
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
    assert.deepEqual(await intentionsR(), [`geste:${id}:ordercreate=${RENVOI}`]);
    assert.equal((await base.sql`select valeur_centimes as v from gestes where id = ${id}`)[0]!.v, 2245, 'valeur relue : prix d\'origine');
    assert.deepEqual(await lignesEnvois(), ['T47:envoye:-']);
    const t47 = messages.find((m) => m.message.includes(RENVOI));
    assert.ok(t47 !== undefined && /pour votre produit\./.test(t47.message), 'T47 porte le n° du renvoi et la phrase des articles');
    // Renvoi pas encore chez Futurlog : on attend ; expédié avec un lien conforme : fait et T48.
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
    suivis[RENVOI] = EXPEDIE;
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id), `fait:-:${RENVOI}:-`);
    assert.deepEqual(await lignesEnvois(), ['T47:envoye:-', 'T48:envoye:-']);
    assert.ok(messages.some((m) => m.message.includes('https://www.mondialrelay.com/suivi?n=XR1') && m.message.includes(RENVOI)), 'T48 : lien relu du renvoi');
    for (let i = 0; i < 2; i++) { const e = ecriture('ombre'); await e.reconcilier(); await e.traiterGestes(); }
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 1, 'jamais un second orderCreate');
    assert.deepEqual(await lignesEnvois(), ['T47:envoye:-', 'T48:envoye:-']);
    assert.deepEqual(await exceptions(), []);
  });

  it('H13 fin, P4 : renvoi déjà trouvé par sa source avant l\'appel : déjà fait, aucun appel ; lignes hors commande : clos, aucun appel', async () => {
    await reglages(OUVERT_RENVOI);
    const id = await renvoiPrepare();
    renvoiTrouve = () => RENVOI;
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id), 'sans_objet:-:-:deja_fait');
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0);
    assert.deepEqual(await exceptions(), [`geste:${id}:deja_fait=geste_deja_fait`]);
    await base.sql`truncate gestes, intentions_action, envois restart identity cascade`;
    await base.sql`delete from decisions where route = 'exception'`;
    renvoiTrouve = () => null;
    const id2 = await renvoiPrepare();
    commande = { ...commande, lignes: [{ ...LIGNE_ORIGINE, restante: 0 }] };
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id2), 'sans_objet:-:-:lignes_hors_commande', 'quantité au-delà de ce qui reste dans la commande');
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0);
  });

  it('H13 fin, P5 : automatique sans clic : plafonds posés, un passage planifié en envoi : un appel ; plafond vide, valeur inconnue ou atteint : à confirmer avec le motif, aucun appel', async () => {
    creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } });
    // Tout ouvert (trois plafonds, valeur lisible) : jamais un appel hors d'un passage planifié en envoi.
    await reglages(OUVERT_RENVOI_AUTO);
    const id0 = await renvoiPrepare();
    assert.equal(await gesteR(id0), 'confirme:ordercreate:-:-', 'née confirmée sans clic');
    await ecriture('ombre').traiterGestes();
    await ecriture('brouillon').traiterGestes();
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0, 'automatique : jamais hors d\'un passage en envoi');
    assert.equal(await gesteR(id0), 'confirme:ordercreate:-:-');
    assert.deepEqual(await intentionsR(), []);
    await base.sql`truncate gestes, intentions_action, envois restart identity cascade`;
    await base.sql`delete from parametres where cle = 'renvois_valeur_max_jour_centimes'`;
    const id = await renvoiPrepare();
    await ecriture('envoi').traiterGestes();
    assert.deepEqual([(await base.sql`select etat, motif_attente from gestes where id = ${id}`)[0]!.etat, (await base.sql`select motif_attente from gestes where id = ${id}`)[0]!.motif_attente], ['a_confirmer', 'plafond_vide']);
    assert.deepEqual(await intentionsR(), [], 'aucune intention');
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0);
    // Les trois plafonds posés, valeur illisible (prix absent) : à confirmer, valeur inconnue.
    await base.sql`truncate gestes, intentions_action, envois restart identity cascade`;
    await reglages(OUVERT_RENVOI_AUTO);
    const id2 = await renvoiPrepare();
    commande = { ...commande, lignes: [{ ...LIGNE_ORIGINE, prixCentimes: null }] };
    await ecriture('envoi').traiterGestes();
    assert.equal((await base.sql`select motif_attente from gestes where id = ${id2}`)[0]!.motif_attente, 'valeur_inconnue');
    // Valeur lisible : un appel, T47 par la porte automatique.
    await base.sql`truncate gestes, intentions_action, envois restart identity cascade`;
    const id3 = await renvoiPrepare();
    await ecriture('envoi').traiterGestes();
    assert.equal(await gesteR(id3), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 1);
    assert.deepEqual(await lignesEnvois(), ['T47:envoye:-']);
  });

  it('H13 fin, P6 : orderCreate à l\'issue inconnue : `ambigu`, exception urgente, JAMAIS rejoué ; refus sûr : échec et exception', async () => {
    await reglages(OUVERT_RENVOI);
    const id = await renvoiPrepare();
    creer = async () => { throw new Error('socket hang up'); };
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id), 'ambigu:-:-:ordercreate_ambigu');
    assert.deepEqual(await intentionsR(), [`geste:${id}:ordercreate=ambigu`]);
    assert.deepEqual(await exceptions(), [`geste:${id}:ordercreate_ambigu=geste_ordercreate_ambigu`]);
    creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } });
    for (let i = 0; i < 2; i++) { const e = ecriture('ombre'); await e.reconcilier(); await e.traiterGestes(); }
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 1, 'jamais rejoué');
    assert.deepEqual(await lignesEnvois(), [], 'aucune T47 sans renvoi relu');
    await base.sql`truncate gestes, intentions_action, envois restart identity cascade`;
    await base.sql`delete from decisions where route = 'exception'`;
    const id2 = await renvoiPrepare();
    creer = async () => ({ issue: 'refuse', code: 'INVALID' });
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id2), 'echec:-:-:ordercreate_refuse');
    assert.deepEqual(await exceptions(), [`geste:${id2}:ordercreate_refuse=geste_ordercreate_refuse`]);
  });

  it('H13 fin, P6 : processus coupé après l\'intention : renvoi retrouvé : accepté avec le n° relu et T47 ; absent : ambigu et exception ; jamais un appel, garde d\'intention avant la relecture', async () => {
    await reglages(OUVERT_RENVOI);
    const id = await renvoiPrepare();
    await base.sql`insert into intentions_action (commande, type, passage_id) values ('#15432', ${`geste:${id}:ordercreate`}, ${passageId})`;
    // Sans réconciliation, un passage ne relit ni ne rappelle : le renvoi créé par le passage mort n'est jamais pris pour « déjà fait ».
    renvoiTrouve = () => RENVOI;
    await ecriture('ombre').traiterGestes();
    assert.deepEqual(appels, [], 'aucune relecture ni appel tant que l\'intention n\'est pas tranchée');
    assert.equal(await gesteR(id), 'confirme:ordercreate:-:-');
    const e = ecriture('ombre');
    await e.reconcilier();
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
    assert.deepEqual(await intentionsR(), [`geste:${id}:ordercreate=${RENVOI}`]);
    await e.traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T47:envoye:-']);
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0);
    // Absent : ambigu, exception urgente.
    await base.sql`truncate gestes, intentions_action, envois restart identity cascade`;
    const id2 = await renvoiPrepare();
    await base.sql`insert into intentions_action (commande, type, passage_id) values ('#15432', ${`geste:${id2}:ordercreate`}, ${passageId})`;
    renvoiTrouve = () => null;
    const e2 = ecriture('ombre');
    await e2.reconcilier();
    await e2.traiterGestes();
    assert.equal(await gesteR(id2), 'ambigu:-:-:ordercreate_ambigu');
    assert.ok((await exceptions()).includes(`geste:${id2}:ordercreate_ambigu=geste_ordercreate_ambigu`));
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0);
  });

  // Premier clic vaut preuve (Simon, 2026-11-23) : seul un renvoi AUTOMATIQUE sans clic, preuve absente, passe encore à une personne.
  it('H13 fin, P7 : preuve absente, automatique sans clic : l\'étape passe à une personne, aucun appel ; n° donné relu conforme : T47 ; non conforme (montant, client, articles) : exception, n° redemandé', async () => {
    const { preuve_ordercreate_jeton: _p, ...sansPreuve } = OUVERT_RENVOI_AUTO;
    await reglages(sansPreuve);
    const id = await renvoiPrepare({ cliquer: false });
    assert.equal((await base.sql`select confirme_par from gestes where id = ${id}`)[0]!.confirme_par, null, 'automatique : aucun clic');
    await ecriture('envoi').traiterGestes();
    assert.equal(await gesteR(id), 'confirme:renvoi_shopify_main:-:-');
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0, 'lectures seules (la recherche du renvoi en est une), aucun appel d\'écriture');
    const cree = { ...commande, id: 'gid://shopify/Order/5550099', numero: RENVOI, totalPaye: '0.00', lignes: [{ ...LIGNE_ORIGINE, quantite: 1, restante: 1 }] };
    for (const [ecart, faux] of [['montant', { ...cree, totalPaye: '22.45' }], ['client', { ...cree, client: 'gid://shopify/Customer/901' }], ['articles', { ...cree, lignes: [{ ...LIGNE_ORIGINE, sku: 'BX-AUTRE' }] }]] as const) {
      commandes[RENVOI] = faux;
      assert.deepEqual(await noterRenvoiMain(base.db, id, MYRIAM, RENVOI, HORLOGE), { ok: true });
      await ecriture('envoi').traiterGestes();
      assert.equal(await gesteR(id), 'confirme:renvoi_shopify_main:-:-', `${ecart} : n° effacé, redemandé`);
      assert.ok((await exceptions()).includes(`geste:${id}:renvoi_main_non_conforme_${ecart}=geste_renvoi_main_non_conforme_${ecart}`), ecart);
    }
    assert.deepEqual(await lignesEnvois(), []);
    commandes[RENVOI] = cree;
    assert.deepEqual(await noterRenvoiMain(base.db, id, MYRIAM, RENVOI, HORLOGE), { ok: true });
    await ecriture('envoi').traiterGestes();
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
    assert.deepEqual(await lignesEnvois(), ['T47:envoye:-']);
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0);
    assert.deepEqual(await preuvesPosees(), [], 'un renvoi créé à la main ne pose jamais la preuve');
  });

  it('premier clic : renvoi cliqué sans preuve : UN orderCreate, renvoi relu conforme, preuve posée et journalisée, T47 ; rien rejoué', async () => {
    await base.sql`truncate journal_reglages restart identity`;
    const { preuve_ordercreate_jeton: _p, ...sansPreuve } = OUVERT_RENVOI;
    await reglages(sansPreuve);
    const id = await renvoiPrepare();
    creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } });
    commandes[RENVOI] = { ...commande, id: 'gid://shopify/Order/5550099', numero: RENVOI, totalPaye: '0.00', lignes: [{ ...LIGNE_ORIGINE, quantite: 1, restante: 1 }] };
    await ecriture('ombre').traiterGestes();
    assert.deepEqual(appels.slice(0, 6), ['fil', 'suivi', 'commande', 'chercherRenvoi', 'creerRenvoi', 'commande'], 'relecture, un appel, puis le renvoi créé relu');
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
    assert.deepEqual(await preuvesPosees(), ['preuve_ordercreate_jeton=oui']);
    assert.deepEqual(await journalPreuves(), [`${MYRIAM}:preuve_ordercreate_jeton:->oui`]);
    assert.deepEqual(await lignesEnvois(), ['T47:envoye:-']);
    for (let i = 0; i < 2; i++) { const e = ecriture('ombre'); await e.reconcilier(); await e.traiterGestes(); }
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 1);
    assert.deepEqual(await exceptions(), []);
  });

  it('premier clic : renvoi cliqué sans preuve, renvoi créé relu NON conforme (montant, client, articles, introuvable, lecture en échec) : aucune preuve, `ambigu`, exception urgente, aucune T47, jamais rejoué', async () => {
    const { preuve_ordercreate_jeton: _p, ...sansPreuve } = OUVERT_RENVOI;
    const cree = () => ({ ...commande, id: 'gid://shopify/Order/5550099', numero: RENVOI, totalPaye: '0.00', lignes: [{ ...LIGNE_ORIGINE, quantite: 1, restante: 1 }] });
    for (const [ecart, decor] of [
      ['montant', () => { commandes[RENVOI] = { ...cree(), totalPaye: '22.45' }; }],
      ['client', () => { commandes[RENVOI] = { ...cree(), client: 'gid://shopify/Customer/901' }; }],
      ['articles', () => { commandes[RENVOI] = { ...cree(), lignes: [{ ...LIGNE_ORIGINE, sku: 'BX-AUTRE' }] }; }],
      ['introuvable', () => { commandes[RENVOI] = null; }],
      ['lecture en échec', () => { Object.defineProperty(commandes, RENVOI, { get() { throw new Error('503 lecture'); }, configurable: true }); }],
    ] as const) {
      await base.sql`truncate gestes, intentions_action, envois, journal_reglages restart identity cascade`;
      await base.sql`delete from decisions where route = 'exception' and message_gmail ~ '^geste:'`;
      await base.sql`delete from parametres`;
      appels = [];
      await reglages(sansPreuve);
      const id = await renvoiPrepare();
      creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } });
      decor();
      for (let i = 0; i < 3; i++) { const e = ecriture('ombre'); await e.reconcilier(); await e.traiterGestes(); }
      assert.equal(await gesteR(id), `ambigu:-:${RENVOI}:ordercreate_ambigu`, ecart);
      assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 1, `${ecart} : jamais rejoué`);
      assert.deepEqual(await preuvesPosees(), [], `${ecart} : aucune preuve`);
      assert.deepEqual(await lignesEnvois(), [], `${ecart} : aucune T47`);
      assert.deepEqual(await exceptions(), [`geste:${id}:renvoi_relu_non_conforme=geste_renvoi_relu_non_conforme`], ecart);
      assert.equal((await base.sql`select urgente from decisions where motif = 'geste_renvoi_relu_non_conforme'`)[0]!.urgente, true);
    }
  });

  // Lot V2 (D-V2) : renvoi préparé par le service (manque prouvé par les lignes) : sa réponse est T64, jamais T47, par tous les chemins qui planifient la réponse.
  async function renvoiService(): Promise<number> {
    commande = { ...commande, client: 'gid://shopify/Customer/900', adresse: ANCIENNE, modesLivraison: [{ title: 'Point relais fictif', code: 'PR', source: 'mondial' }], attributs: [], lignes: [LIGNE_ORIGINE] };
    suivis[RENVOI] = null;
    const c = await creerGeste(base.db, {
      dossierId, decisionId, filId: FIL, messageGmail: 'm1', commande: '#15432', type: 'renvoi', voie: 'ordercreate', position: 'confirme',
      lignes: [{ sku: 'BX-KIT-01', quantite: 1 }], prepare: { par: 'service', le: HORLOGE },
    });
    assert.equal((await confirmerGeste(base.db, c.id, MYRIAM, HORLOGE)).ok, true);
    return c.id;
  }
  it('lot V2 : renvoi préparé par le service, orderCreate accepté : T64 (phrase fixe des articles manquants, aucun n° dans le texte), jamais T47 ; T48 ensuite', async () => {
    await reglages(OUVERT_RENVOI);
    const id = await renvoiService();
    creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } });
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
    assert.deepEqual(await lignesEnvois(), ['T64:envoye:-']);
    assert.ok(messages.some((m) => /réexpédier l’article manquant/.test(m.message)), 'T64 : phrase fixe');
    suivis[RENVOI] = EXPEDIE;
    await ecriture('ombre').traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T64:envoye:-', 'T48:envoye:-']);
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 1);
  });
  it('lot V2 : processus coupé après l\'intention puis renvoi retrouvé : T64 aussi (la marque survit à `ordercreate_ambigu`) ; renvoi donné à la main : T64', async () => {
    await reglages(OUVERT_RENVOI);
    const id = await renvoiService();
    await base.sql`insert into intentions_action (commande, type, passage_id) values ('#15432', ${`geste:${id}:ordercreate`}, ${passageId})`;
    renvoiTrouve = () => RENVOI;
    const e = ecriture('ombre');
    await e.reconcilier();
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
    await e.traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T64:envoye:-']);
    // Preuve d'orderCreate absente : une personne crée le renvoi dans Shopify et donne son n° ; la réponse reste T64.
    await base.sql`truncate gestes, intentions_action, envois restart identity cascade`;
    renvoiTrouve = () => null;
    await base.sql`delete from parametres where cle = 'preuve_ordercreate_jeton'`; // preuve absente (défaut)
    const id2 = await renvoiService();
    await versLaMain(id2);
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id2), 'confirme:renvoi_shopify_main:-:-');
    commandes[RENVOI] = { ...commande, id: 'gid://shopify/Order/5550099', numero: RENVOI, totalPaye: '0.00', lignes: [{ ...LIGNE_ORIGINE, quantite: 1, restante: 1 }] };
    assert.deepEqual(await noterRenvoiMain(base.db, id2, MYRIAM, RENVOI, HORLOGE), { ok: true });
    await ecriture('ombre').traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T64:envoye:-']);
  });
  // Revue de la vague 3 (V4-T64-COUPURE-EN-ROUTE) : un renvoi automatique préparé par le service (T64) relit, avant son intention, les deux réglages du manque
  // (`manque_prouve_par_lignes`, `renvoi_sur_manque_lignes`) ; coupé depuis la préparation, la fiche revient à confirmer, aucune intention, aucun orderCreate.
  async function renvoiServiceAuto(): Promise<number> {
    commande = { ...commande, client: 'gid://shopify/Customer/900', adresse: ANCIENNE, modesLivraison: [{ title: 'Point relais fictif', code: 'PR', source: 'mondial' }], attributs: [], lignes: [LIGNE_ORIGINE] };
    suivis[RENVOI] = null;
    const c = await creerGeste(base.db, {
      dossierId, decisionId, filId: FIL, messageGmail: 'm1', commande: '#15432', type: 'renvoi', voie: 'ordercreate', position: 'auto',
      lignes: [{ sku: 'BX-KIT-01', quantite: 1 }], prepare: { par: 'service', le: HORLOGE },
    });
    return c.id;
  }
  const OUVERT_MANQUE = { ...OUVERT_RENVOI_AUTO, manque_prouve_par_lignes: 'oui', renvoi_sur_manque_lignes: 'oui' };
  for (const [cle, valeur] of [['renvoi_sur_manque_lignes', 'non'], ['manque_prouve_par_lignes', 'non']] as const) {
    it(`revue de la vague 3 : renvoi automatique du service, ${cle} coupé avant l'appel : fiche à confirmer, aucune intention, aucun orderCreate ; cliquée par une personne : un appel`, async () => {
      creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } });
      await reglages(OUVERT_MANQUE);
      const id = await renvoiServiceAuto();
      assert.equal(await gesteR(id), 'confirme:ordercreate:-:-', 'née confirmée sans clic');
      await reglages({ [cle]: valeur });
      await ecriture('envoi').traiterGestes();
      assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0, 'aucun orderCreate');
      assert.deepEqual(await intentionsR(), [], 'aucune intention');
      assert.equal(await gesteR(id), 'a_confirmer:ordercreate:-:-', 'la fiche attend un clic');
      // Une personne la confirme : sa décision prime, le renvoi part une fois.
      assert.equal((await confirmerGeste(base.db, id, MYRIAM, HORLOGE)).ok, true);
      await ecriture('envoi').traiterGestes();
      assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 1, 'confirmée par une personne : un orderCreate');
    });
  }
  it('revue de la vague 3 : renvoi automatique du service, les deux réglages du manque ouverts : un orderCreate (témoin)', async () => {
    creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } });
    await reglages(OUVERT_MANQUE);
    const id = await renvoiServiceAuto();
    await ecriture('envoi').traiterGestes();
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 1);
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
  });
  it('lot V2 : T47 planifiée pour un renvoi du service (ou T64 pour celui d\'une personne) : annulée reponse_sans_geste, rien ne part', async () => {
    await reglages(OUVERT_RENVOI);
    const id = await renvoiService();
    creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } });
    plafondEnvois = 0; // le geste passe, la réponse attend
    await ecriture('ombre').traiterGestes();
    assert.deepEqual(await lignesEnvois(), ['T64:planifie:-']);
    await base.sql`update envois set code_message = 'T47' where code_message = 'T64'`;
    plafondEnvois = 60;
    await ecriture('ombre').traiterGestes();
    assert.deepEqual((await base.sql`select code_message, statut, detail from envois`).map((r) => `${r.code_message}:${r.statut}:${r.detail}`), ['T47:annule:reponse_sans_geste']);
    assert.equal(messages.length, 0, 'aucun message');
  });

  it('H13 fin, P4 : T47 relue à l\'envoi : n° du renvoi effacé entre le plan et l\'envoi : annulée, rien ne part', async () => {
    await reglages(OUVERT_RENVOI);
    const id = await renvoiPrepare();
    creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } });
    plafondEnvois = 0; // le geste passe, la réponse attend (plafond d'envois du passage)
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
    assert.deepEqual(await lignesEnvois(), ['T47:planifie:-']);
    await base.sql`update gestes set commande_renvoi = null where id = ${id}`;
    plafondEnvois = 60;
    await ecriture('ombre').traiterGestes();
    assert.deepEqual((await base.sql`select code_message, statut, detail from envois`).map((r) => `${r.code_message}:${r.statut}:${r.detail}`), ['T47:annule:rendu:renvoi_inconnu']);
    assert.equal(messages.length, 0, 'aucun message');
  });

  it('H13 fin, P1 : configuration de production, vrai branchement : renvoi cliqué, processus coupé après l\'intention d\'orderCreate : aucune requête hors jetons et lectures Shopify, aucune mutation', async () => {
    await reglages(OUVERT_RENVOI);
    const id = await renvoiPrepare();
    await base.sql`insert into intentions_action (commande, type, passage_id) values ('#15432', ${`geste:${id}:ordercreate`}, ${passageId})`;
    await base.sql`delete from parametres`; // configuration de production : aucune clé (renvoi coupé, aucune preuve, aucun plafond, envoi absent)
    const requetes: string[] = [];
    const origine = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url);
      const corps = typeof init?.body === 'string' ? init.body : String(init?.body ?? '');
      requetes.push(`${init?.method ?? 'GET'} ${u}${/mutation/.test(corps) ? ' MUTATION' : ''}`);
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
        for (const mode of ['ombre', 'brouillon', 'envoi'] as const) await (await ecritureReelle(base.db, acces as any, mode, { passageId, versionRouteur: 'v' })).traiterGestes();
      }
      assert.deepEqual(requetes.filter((r) => !/oauth2\.googleapis\.com\/token|\/admin\/oauth\/access_token/.test(r)), [], 'porte fermée : aucune requête hors jetons');
      assert.equal(await gesteR(id), 'confirme:ordercreate:-:-', 'intention en cours : jamais rendu à confirmer');
      // La réconciliation ne fait que chercher le renvoi (lecture GraphQL), jamais un orderCreate.
      const e = await ecritureReelle(base.db, acces as any, 'ombre', { passageId, versionRouteur: 'v' });
      await e.reconcilierGestes!();
      await e.traiterGestes();
    } finally {
      globalThis.fetch = origine;
    }
    assert.deepEqual(requetes.filter((r) => !/oauth2\.googleapis\.com\/token|\/admin\/oauth\/access_token/.test(r) && !/^POST https:\/\/boutique-fictive\.myshopify\.com\/admin\/api\/[0-9-]+\/graphql\.json$/.test(r)), [], 'aucune requête hors jetons et lectures Shopify');
    assert.ok(!requetes.some((r) => r.endsWith('MUTATION')), 'aucune mutation');
    assert.ok(requetes.some((r) => /graphql\.json$/.test(r)), 'la réconciliation a bien cherché le renvoi');
    assert.deepEqual((await base.sql`select type, resultat from intentions_action`).map((r) => `${r.type}=${r.resultat ?? '-'}`), [`geste:${id}:ordercreate=-`], 'lecture en échec (503) : rien n\'est tranché à l\'aveugle');
    assert.deepEqual(await lignesEnvois(), []);
  });

  it('H13 fin, P9 : renvoi non transmis à Futurlog deux jours ouvrés après l\'intention : UNE exception, la fiche attend toujours', async () => {
    await reglages(OUVERT_RENVOI);
    const id = await renvoiPrepare();
    creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } });
    await ecriture('ombre').traiterGestes();
    await base.sql`update intentions_action set cree_le = '2026-11-18T10:00:00Z'::timestamptz`; // mercredi : un jour ouvré
    await ecriture('ombre').traiterGestes();
    assert.deepEqual(await exceptions(), []);
    await base.sql`update intentions_action set cree_le = '2026-11-16T10:00:00Z'::timestamptz`; // lundi : trois jours ouvrés
    const e = ecriture('ombre');
    await e.traiterGestes();
    assert.equal(e.comptes.geste_renvoi_non_transmis, 1);
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:renvoi_non_transmis`);
    assert.deepEqual(await exceptions(), [`geste:${id}:renvoi_non_transmis=geste_renvoi_non_transmis`]);
    const e2 = ecriture('ombre');
    await e2.traiterGestes();
    assert.equal(e2.comptes.geste_renvoi_non_transmis, undefined, 'une seule fois');
    assert.equal(e2.comptes.exception_envoi, undefined);
    suivis[RENVOI] = EXPEDIE;
    await ecriture('ombre').traiterGestes();
    assert.equal((await gesteR(id)).split(':')[0], 'fait');
  });

  // --- Revue de H13, fin : second dossier de la même cliente (même demandeur haché), autre fil et autre commande ---
  async function dossier2(numero: string): Promise<number> {
    fil2 = decoderFil({ id: FIL2, historyId: '1', messages: [msgClient('m2', '2026-11-19T08:30:00Z', 'Bonjour, il manque un produit dans ma commande.')] });
    await base.sql`insert into fils (id, etat, dernier_message) values (${FIL2}, 'AUTO', 'm2') on conflict do nothing`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le) values (${H}, ${numero}, 'AUTO', now()) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${FIL2})`;
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le, numero_retenu)
      values (${passageId}, ${FIL2}, 'm2', 'v', 'flux_3', 'flux_3', '[]'::jsonb, 'pieces_rattachees', '§3.1', false, ${d!.id}, ${H}, now(), ${numero})`;
    commandes[numero] = { ...commande, id: 'gid://shopify/Order/2', numero };
    return d!.id as number;
  }
  // Renvoi A fait à la main (preuve d'orderCreate absente) : n° donné puis relu conforme, T47 partie.
  async function renvoiFaitMain(): Promise<number> {
    const { preuve_ordercreate_jeton: _p, ...sansPreuve } = OUVERT_RENVOI;
    await reglages(sansPreuve);
    const id = await renvoiPrepare();
    await versLaMain(id);
    await ecriture('ombre').traiterGestes();
    commandes[RENVOI] = { ...commande, id: 'gid://shopify/Order/5550099', numero: RENVOI, totalPaye: '0.00', lignes: [{ ...LIGNE_ORIGINE, quantite: 1, restante: 1 }] };
    assert.deepEqual(await noterRenvoiMain(base.db, id, MYRIAM, RENVOI, HORLOGE), { ok: true });
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
    return id;
  }
  const preparerB = async (dossier: number) => preparerRenvoiReel(base.db, { dossierId: dossier, auteur: MYRIAM, constat: 'futurlog_reconnait_erreur', lignes: [{ sku: 'BX-KIT-01', quantite: 1 }] }, HORLOGE);

  it('revue H13 fin : plafond « même cliente sur 90 jours » : un renvoi fait à la main compte ; le renvoi automatique suivant de la même cliente attend un clic, aucun appel', async () => {
    await renvoiFaitMain();
    await reglages({ ...OUVERT_RENVOI_AUTO, renvois_max_par_demandeur_90_jours: '1' });
    const r = await preparerB(await dossier2('#15433'));
    assert.equal(r.ok, true, JSON.stringify(r));
    const idB = (r as { id: number }).id;
    creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550100', numero: '#16000' } });
    await ecriture('envoi').traiterGestes();
    assert.deepEqual((await base.sql`select etat, motif_attente from gestes where id = ${idB}`).map((g) => `${g.etat}:${g.motif_attente}`), ['a_confirmer:plafond_atteint']);
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0, 'aucun orderCreate au-delà du plafond de la cliente');
    assert.deepEqual(await intentionsR(), []);
    // Témoin : le renvoi fait à la main hors de la fenêtre de 90 jours ne compte plus.
    await base.sql`update gestes set constat_le = ${new Date(HORLOGE.getTime() - 91 * 86_400_000).toISOString()}::timestamptz where constat = 'renvoi_cree_main'`;
    await base.sql`update gestes set etat = 'confirme', motif_attente = null, position = 'auto' where id = ${idB}`;
    await ecriture('envoi').traiterGestes();
    assert.equal(await gesteR(idB), 'confirme:attente_expedition_renvoi:#16000:-');
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 1);
  });

  it('revue H13 fin : n° de renvoi déjà porté par une autre fiche : refusé pour une seconde commande, aucune T47 de plus', async () => {
    await renvoiFaitMain();
    const r = await preparerB(await dossier2('#15433'));
    const idB = (r as { id: number }).id;
    assert.equal((await confirmerGeste(base.db, idB, MYRIAM, HORLOGE)).ok, true);
    await versLaMain(idB);
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(idB), 'confirme:renvoi_shopify_main:-:-');
    assert.deepEqual(await noterRenvoiMain(base.db, idB, MYRIAM, RENVOI, HORLOGE), { ok: false, code: 'deja_utilise' });
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(idB), 'confirme:renvoi_shopify_main:-:-', 'n° toujours demandé');
    assert.deepEqual(await lignesEnvois(), ['T47:envoye:-']);
    assert.deepEqual(await noterRenvoiMain(base.db, idB, MYRIAM, '#16001', HORLOGE), { ok: true }, 'un autre n° reste accepté');
  });

  // --- RENVOI-ARTICLES-1228 ---
  const demanderRenvoi = async (lignes: { sku: string; quantite: number }[], constat: 'decision_equipe' | 'futurlog_reconnait_erreur' = 'decision_equipe') => {
    commande = { ...commande, client: 'gid://shopify/Customer/900', adresse: ANCIENNE, modesLivraison: [{ title: 'Point relais fictif', code: 'PR', source: 'mondial' }], attributs: [{ key: 'relais', value: 'R1' }], lignes: [{ ...LIGNE_ORIGINE, sku: 'BX KIT 01' }] };
    suivis[RENVOI] = null;
    await base.sql`truncate variantes_shopify, brouillons_renvoi restart identity`;
    await base.sql`insert into variantes_shopify (sku, variante_id, produit_id, titre_produit, statut, lu_le) values ('BX-CADEAU', 41, 7, 'Pinceau fictif', 'ACTIVE', now())`;
    // `numero_retenu` reste nul, comme dans la demande 449.
    const r = await preparerRenvoiReel(base.db, { dossierId, auteur: MYRIAM, constat, lignes, formulaire: { commande: '#15432', malgreBrouillon: false } }, HORLOGE);
    assert.equal(r.ok, true, JSON.stringify(r));
    return r as { id: number; position: string };
  };
  const CADEAU = { variante: 'gid://shopify/ProductVariant/41', sku: 'BX-CADEAU', stock: 3, prixCentimes: 500, devise: 'EUR' };

  it('RENVOI-ARTICLES-1228 : décision de l’équipe, réglage automatique : rien sans le clic ; après, référence nettoyée et article ajouté relu dans Shopify, UN orderCreate', async () => {
    await reglages(OUVERT_RENVOI_AUTO);
    variantesRelues = () => [CADEAU];
    creer = async () => ({ issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: RENVOI } });
    const { id, position } = await demanderRenvoi([{ sku: 'bx kit 01', quantite: 1 }, { sku: 'BX-CADEAU', quantite: 2 }]);
    assert.equal(position, 'confirme');
    await ecriture('envoi').traiterGestes();
    assert.deepEqual([await gesteR(id), appels.includes('creerRenvoi')], ['a_confirmer:ordercreate:-:-', false], 'jamais automatique');
    assert.equal((await confirmerGeste(base.db, id, MYRIAM, HORLOGE)).ok, true);
    await ecriture('ombre').traiterGestes();
    assert.ok(appels.includes('variantes:41'));
    assert.deepEqual(demandesRenvoi.map((d) => d.lignes), [[{ variante: 'gid://shopify/ProductVariant/31', quantite: 1 }, { variante: 'gid://shopify/ProductVariant/41', quantite: 2 }]]);
    assert.equal(await gesteR(id), `confirme:attente_expedition_renvoi:${RENVOI}:-`);
    assert.equal((await base.sql`select valeur_centimes as v from gestes where id = ${id}`)[0]!.v, 2245 + 1000);
  });

  it('RENVOI-ARTICLES-1228 : article ajouté en automatique (constat Futurlog) ou brouillon déjà demandé : la fiche revient au clic, aucun orderCreate ; stock court ou article disparu : clos', async () => {
    await reglages(OUVERT_RENVOI_AUTO);
    const { id, position } = await demanderRenvoi([{ sku: 'BX-CADEAU', quantite: 1 }], 'futurlog_reconnait_erreur');
    assert.equal(position, 'auto');
    await ecriture('envoi').traiterGestes();
    assert.equal(await gesteR(id), 'a_confirmer:ordercreate:-:-');
    assert.equal((await confirmerGeste(base.db, id, MYRIAM, HORLOGE)).ok, true);
    variantesRelues = () => [{ ...CADEAU, stock: 0 }];
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id), 'sans_objet:-:-:stock');
    await base.sql`truncate gestes, intentions_action restart identity cascade`;
    const b = await demanderRenvoi([{ sku: 'BX-KIT-01'.replaceAll('-', ''), quantite: 1 }], 'futurlog_reconnait_erreur');
    await base.sql`insert into brouillons_renvoi (dossier_id, commande, lignes, cle, demande_par) values (${dossierId}, '#15432', '[{"sku":"A","quantite":1}]'::jsonb, ${'a'.repeat(64)}, ${MYRIAM})`;
    await base.sql`update brouillons_renvoi set etat = 'cree', brouillon_shopify = '1'`;
    await ecriture('envoi').traiterGestes();
    assert.equal(await gesteR(b.id), 'a_confirmer:ordercreate:-:-', 'un brouillon existe : jamais un second colis sans une personne');
    await base.sql`truncate gestes, intentions_action restart identity cascade`;
    variantesRelues = () => [];
    const c = await demanderRenvoi([{ sku: 'BX-CADEAU', quantite: 1 }]);
    assert.equal((await confirmerGeste(base.db, c.id, MYRIAM, HORLOGE)).ok, true);
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(c.id), 'sans_objet:-:-:lignes_hors_commande');
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0);
  });

  it('RENVOI-ARTICLES-1228 : commande renvoyée depuis par Futurlog (BIS) : clos, aucun orderCreate ; fil repris par l’équipe après le clic : protection inchangée', async () => {
    await reglages(OUVERT_RENVOI);
    const { id } = await demanderRenvoi([{ sku: 'BXKIT01', quantite: 1 }]);
    assert.equal((await confirmerGeste(base.db, id, MYRIAM, HORLOGE)).ok, true);
    suivi = { ...suivi, renvoi: true };
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id), 'sans_objet:-:-:deja_renvoyee');
    await base.sql`truncate gestes, intentions_action restart identity cascade`;
    suivi = { etats: [1], colise: false, colis: [] };
    const b = await demanderRenvoi([{ sku: 'BXKIT01', quantite: 1 }]);
    assert.equal((await confirmerGeste(base.db, b.id, MYRIAM, HORLOGE)).ok, true);
    await base.sql`update fils set etat = 'HUMAIN' where id = ${FIL}`;
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(b.id), 'sans_objet:-:-:fil_humain');
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0);
  });

  it('RENVOI-ARTICLES-1228 : l’équipe a répondu à la cliente après le message (le cas probable de la demande 449) : protection gardée, fiche close, aucun orderCreate', async () => {
    await reglages(OUVERT_RENVOI);
    const { id } = await demanderRenvoi([{ sku: 'BXKIT01', quantite: 1 }]);
    assert.equal((await confirmerGeste(base.db, id, MYRIAM, HORLOGE)).ok, true);
    fil = decoderFil({ id: FIL, historyId: '2', messages: [msgClient('m1', '2026-11-19T08:00:00Z', 'Bonjour, mon colis #15432 est perdu.'), { id: 'e1', labelIds: ['SENT'], internalDate: String(Date.parse('2026-11-19T08:30:00Z')), payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: BOITE }, { name: 'To', value: CLIENTE }, { name: 'Subject', value: 'Re: Commande 15432' }, { name: 'Message-ID', value: '<e1@exemple.test>' }], body: { data: b64('Bonjour, nous vous renvoyons vos produits.') } } }] });
    await ecriture('ombre').traiterGestes();
    assert.equal(await gesteR(id), 'sans_objet:-:-:reponse_equipe');
    assert.equal(appels.filter((a) => a === 'creerRenvoi').length, 0);
  });

  const decorBrouillon = async () => {
    commande = { ...commande, client: 'gid://shopify/Customer/900', adresse: ANCIENNE, modesLivraison: [{ title: 'Point relais fictif', code: 'PR', source: 'mondial' }], attributs: [{ key: 'relais', value: 'R1' }], lignes: [{ ...LIGNE_ORIGINE, sku: 'BX KIT 01' }] };
    variantesRelues = () => [CADEAU];
    await base.sql`truncate variantes_shopify, brouillons_renvoi restart identity`;
    await base.sql`insert into variantes_shopify (sku, variante_id, produit_id, titre_produit, statut, lu_le) values ('BX-CADEAU', 41, 7, 'Pinceau fictif', 'ACTIVE', now())`;
  };
  const demandeB = async (lignes = [{ sku: 'bx kit 01', quantite: 5 }, { sku: 'BX-CADEAU', quantite: 1 }], malgre = false) => {
    const r = await demanderBrouillon(base.db, { dossierId, commande: '#15432', lignes, auteur: MYRIAM, malgre });
    assert.equal(r.ok, true, JSON.stringify(r));
    return (r as { id: number }).id;
  };
  const etatB = async () => (await base.sql`select etat, brouillon_shopify, code from brouillons_renvoi order by id`).map((b) => `${b.etat}:${b.brouillon_shopify ?? '-'}:${b.code ?? '-'}`);

  it('RENVOI-ARTICLES-1228, brouillon : réservé avant l’unique draftOrderCreate, articles, cliente et adresse d’origine ; ni geste, ni e-mail, ni rejeu ; porte fermée : il attend', async () => {
    await decorBrouillon();
    await demandeB();
    await ecriture('ombre').traiterGestes();
    assert.deepEqual([await etatB(), appels.length], [['demande:-:-'], 0], 'renvoi coupé dans Réglages : rien n’est lu ni appelé');
    await reglages(OUVERT_RENVOI);
    let vu: string[] = [];
    brouillonShopify = async () => { vu = await etatB(); return { issue: 'ok', valeur: { id: '123456' } }; };
    await ecriture('ombre').traiterGestes();
    assert.deepEqual(vu, ['en_cours:-:-'], 'réservé avant l’appel');
    assert.deepEqual(await etatB(), ['cree:123456:-']);
    assert.deepEqual(demandesBrouillon, [{
      brouillon: 1, origine: '#15432', client: 'gid://shopify/Customer/900', adresse: ANCIENNE, modeLivraison: 'Point relais fictif', attributs: [{ key: 'relais', value: 'R1' }],
      lignes: [{ variante: 'gid://shopify/ProductVariant/31', quantite: 5 }, { variante: 'gid://shopify/ProductVariant/41', quantite: 1 }],
    }]);
    await ecriture('ombre').traiterGestes();
    assert.equal(appels.filter((a) => a === 'creerBrouillon').length, 1);
    assert.deepEqual([(await base.sql`select count(*)::int as n from gestes`)[0]!.n, await lignesEnvois(), messages.length, await exceptions()], [0, [], 0, []]);
  });

  it('RENVOI-ARTICLES-1228, brouillon : droit manquant : refusé avec son code, une nouvelle demande reste possible ; issue inconnue ou passage coupé : jamais rejoué ; article introuvable : aucun appel', async () => {
    await reglages(OUVERT_RENVOI);
    await decorBrouillon();
    await demandeB();
    brouillonShopify = async () => ({ issue: 'refuse', code: 'ACCESS_DENIED' });
    await ecriture('ombre').traiterGestes();
    assert.deepEqual(await etatB(), ['refuse:-:ACCESS_DENIED']);
    await demandeB();
    brouillonShopify = async () => ({ issue: 'ambigu', code: 'HTTP_503' });
    await ecriture('ombre').traiterGestes();
    await ecriture('ombre').traiterGestes();
    assert.deepEqual([await etatB(), appels.filter((a) => a === 'creerBrouillon').length], [['refuse:-:ACCESS_DENIED', 'ambigu:-:HTTP_503'], 2]);
    await base.sql`truncate brouillons_renvoi restart identity`;
    await demandeB([{ sku: 'BX-RIEN', quantite: 1 }]);
    await ecriture('ombre').traiterGestes();
    assert.deepEqual([await etatB(), appels.filter((a) => a === 'creerBrouillon').length], [['refuse:-:article_introuvable'], 2]);
    await base.sql`truncate brouillons_renvoi restart identity`;
    await demandeB();
    await base.sql`update brouillons_renvoi set etat = 'en_cours', tente_le = now() - interval '20 minutes'`;
    await ecriture('ombre').traiterGestes();
    assert.deepEqual([await etatB(), appels.filter((a) => a === 'creerBrouillon').length], [['ambigu:-:processus_coupe'], 2]);
  });

  it('RENVOI-ARTICLES-1228 : table absente (déploiement avant migration) : les autres actions du passage continuent', async () => {
    await reglages(OUVERT_RENVOI);
    await base.sql`alter table brouillons_renvoi rename to brouillons_renvoi_cachee`;
    try {
      await ecriture('ombre').traiterGestes();
    } finally { await base.sql`alter table brouillons_renvoi_cachee rename to brouillons_renvoi`; }
  });
});

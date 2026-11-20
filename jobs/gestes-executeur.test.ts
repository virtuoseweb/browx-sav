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

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir, hacherDemandeur } = await import('../store/db.ts');
const { decoderFil } = await import('../connectors/gmail.ts');
const { ErreurFuturlog } = await import('../connectors/futurlog.ts');
const { creerEcriture, depotReel, depotGestesReel, empreinteAdresse } = await import('./actions.ts');
const { creerGeste, confirmerGeste } = await import('../store/gestes.ts');

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const FIL = 'f0000000000000a1';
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
  it('ecritureReelle ne pose jamais de preuves du lot 0 : core/gestes.ts PREUVES_ACQUISES (vide) fait foi', () => {
    const source = readFileSync(new URL('./actions.ts', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const reelle = /export async function ecritureReelle\([\s\S]*?\n}\n/.exec(source)?.[0] ?? '';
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
  let messages: { message: string; destinataire: string }[];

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
  function ecriture(mode: 'ombre' | 'brouillon' | 'envoi' = 'ombre') {
    return creerEcriture({
      depot: depotReel(base.db, passageId, 'v'), boite: BOITE, plafond: 60, passageMode: mode, journal: () => {},
      gestes: {
        depot: depotGestesReel(base.db, passageId, 'v'), passageId,
        outils: { async commande() { appels.push('commande'); return commande; } },
      },
      outils: {
        async lireFil() { appels.push('fil'); return fil; },
        async envoyer(q: any) {
          appels.push('envoyer');
          messages.push({ message: q.corps ?? q.texte ?? JSON.stringify(q), destinataire: q.destinataire });
          return { id: `env${messages.length}`, threadId: FIL };
        },
        async commandeShopify() { appels.push('commandeShopify'); return null; },
        async suivi() { appels.push('suivi'); return suivi; },
        async creerTicket(d: any) {
          appels.push('ticket');
          return ticket(d);
        },
        horloge: () => HORLOGE,
        async attendre() {},
      },
    });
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

  it('position automatique posée en base (refusée par le magasin) : passage d\'ombre, de brouillon ou d\'envoi, aucun geste (non mesuré, aucun flux)', async () => {
    await reglages({ geste_adresse: 'auto', envoi_manuel_actif: 'oui', envoi_actif: 'oui' });
    const id = await fiche();
    for (const mode of ['ombre', 'brouillon', 'envoi'] as const) await ecriture(mode).traiterGestes();
    assert.deepEqual(appels, []);
    assert.equal((await geste(id)).etat, 'confirme');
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
      ['etat_change', () => { suivi = { etats: [25], colise: false, colis: [] }; }, 'etat_change'],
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

  // Revue du lot D, S1 : constat au cas nominal (état 1, aucun colis) ou code transporteur inconnu : T58 jamais rendue, exception relue, aucun e-mail.
  for (const [nom, colis, detail] of [
    ['état 1, aucun colis (S1)', [], 'envoi_annule_rendu:transporteur_inconnu'],
    ['code transporteur inconnu', [{ numeroSuivi: 'X1', url: null, dateExpedition: null, transporteur: 'COLISPRIVE' }], 'envoi_annule_rendu:transporteur_inconnu'],
  ] as const) {
    it(`T58, ${nom} : jamais rendue, exception ${detail}, aucun e-mail`, async () => {
      await reglages({ geste_adresse: 'confirme', envoi_manuel_actif: 'oui' });
      const id = await fiche();
      await ecriture().traiterGestes();
      await base.sql`update gestes set constat = 'futurlog_fait', constat_par = ${MYRIAM}, constat_le = now() where id = ${id}`;
      suivi = { etats: colis.length === 0 ? [1] : [30], colise: colis.length > 0, colis };
      await ecriture().traiterGestes();
      assert.deepEqual((await lignesEnvois()).map((l) => l.split(':').slice(0, 2).join(':')), ['T58:annule']);
      assert.deepEqual(await exceptionsEnvoi(), [detail]);
      assert.deepEqual(messages, []);
    });
  }

  // Revue du lot D, S2 et S3 : la réponse d'un geste fait n'est reprise par aucune nouvelle décision du fil ; un message arrivé après (de la cliente ou de
  // l'équipe) l'annule AVEC une exception relue en base, jamais en silence (sinon personne ne sait que Futurlog a changé l'adresse sans que la cliente le sache).
  for (const [nom, suivant] of [
    ['message de la cliente (S2)', () => msgClient('m2', '2026-11-19T10:00:00Z', 'Merci beaucoup')],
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
});

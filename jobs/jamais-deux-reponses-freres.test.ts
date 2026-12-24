// Lot L14 : « jamais deux réponses » dans un dossier, sans blocage à tort (contre-revue de L12 : sondes S1 à S4, CR1 à CR5). Principe : la règle
// du dossier est la règle du fil appliquée à chaque fil frère, en base ET dans Gmail (store/relance-fil.ts, en tête). Les DEUX côtés : refus
// attendus (une seconde réponse évitée) et acceptations attendues (aucun blocage à tort), plus des témoins. Vrais dépôts, vraie base jetable
// (SAV_TEST_DATABASE_URL), vrai module d'écriture, vraie application ; seuls Gmail et Shopify sont simulés (aucun appel réel). Sans la variable : ignoré.
// Les API du lot sont importées dans chaque test : sur le code d'avant le lot, chaque cas rougit seul au lieu de faire échouer le chargement.
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const { ouvrir, hacherDemandeur } = await import('../store/db.ts');
const { decoderFil, decoderMessage, ErreurGmail } = await import('../connectors/gmail.ts');
const { LIGNE_MANUEL, LIGNE_TEST, empreinteTexte, sansNosBrouillons } = await import('../connectors/gmail-brouillons.ts');
const { nouveauMessageId } = await import('../connectors/gmail-adresses.ts');
const { preparerEnvoiManuel, depotEnvoiManuelReel } = await import('../application/lib/envoi-manuel.ts');
const { controlerRelance, depotRelanceReel } = await import('../application/lib/relance-fil.ts');
const { requeteReserverEnvoiManuel, requeteLierBrouillonManuel } = await import('../store/envois-manuels.ts');
const { creerEcriture, depotReel, depotManuelReel } = await import('./actions.ts');
const { rattachementDuTicket } = await import('../store/tickets-portail.ts');
const H4 = await import('./parcours/harnais.test.ts');

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const BOITE = 'sav@boite.test';
const CLIENTE = 'cliente@exemple.test';
const A = 'aaaaaaaaaaaaaaaa', B = 'bbbbbbbbbbbbbbbb', C = 'cccccccccccccccc';
const TEXTE = 'Bonjour,\nNous revenons vers vous pour votre retour.';
const HORLOGE = new Date('2026-11-12T13:00:00Z'); // jeudi 14 h, heure de Paris : dans la fenêtre d'envoi
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const msgClient = (id: string, quand: string, objet: string, texte: string) => ({
  id, labelIds: ['INBOX'], internalDate: String(Date.parse(quand)),
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: `Cliente <${CLIENTE}>` }, { name: 'To', value: BOITE }, { name: 'Subject', value: objet }, { name: 'Message-ID', value: `<${id}@exemple.test>` }], body: { data: b64(texte) } },
});

describe('lot L14 : jamais deux réponses par dossier, sans blocage à tort', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  let H: string;
  let filsGmail: Record<string, any>;
  let brouillons: Record<string, any>;
  let envois: { fil: string; destinataire: string }[];
  let journaux: string[] = [];

  before(async () => {
    base = ouvrir(URL_BASE!);
    H = hacherDemandeur(CLIENTE)!;
  });
  after(async () => {
    await base?.fermer();
  });

  beforeEach(async () => {
    filsGmail = {
      [A]: decoderFil({ id: A, historyId: '1', messages: [msgClient('a1', '2026-11-12T08:00:00Z', 'Commande 15400', 'Bonjour, je veux retourner ma commande #15400, comment faire ?')] }),
      [B]: decoderFil({ id: B, historyId: '1', messages: [msgClient('b1', '2026-11-12T08:20:00Z', 'Retour 15400', 'Je relance : comment retourner la commande #15400 ?')] }),
      [C]: decoderFil({ id: C, historyId: '1', messages: [msgClient('c1', '2026-11-12T08:30:00Z', 'Commande 15401', 'Et pour ma commande #15401, comment la retourner ?')] }),
    };
    brouillons = {};
    envois = [];
    journaux = [];
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, parametres, campagnes, campagnes_cibles, journal_reglages restart identity cascade`;
    await base.sql`insert into parametres (cle, valeur) values ('envoi_manuel_actif', 'oui'), ('envoi_actif', 'oui'), ('mode_flux_2', 'envoi')`;
  });

  // Décor de la revue : un dossier (#15400), A et B ; A porte une décision T3 et son envoi automatique (statut au choix, `planifie` par défaut).
  async function decor(o: { autoA?: 'planifie' | 'prevu' | 'ambigu' | null } = {}) {
    const sql = base.sql;
    const [p] = await sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const [d] = await sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_2', '#15400') returning id`;
    await sql`insert into fils (id, etat, dernier_message) values (${A}, 'AUTO', 'a1'), (${B}, 'NOUVEAU', 'b1')`;
    await sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${A}), (${d!.id}, ${B})`;
    const [da] = await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${A}, 'a1', 'v', 'flux_2', 'flux_2', '[]'::jsonb, 'retractation', 'x', false, 'T3', ${d!.id}, ${H}, now() - interval '1 hour') returning id`;
    await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${B}, 'b1', 'v', 'aucune_action', 'aucune_action', '[]'::jsonb, 'doublon_rattache', 'R4, R11 e (Simon, 2026-11-11)', false, ${d!.id}, ${H}, now() - interval '59 minutes')`;
    const statut = o.autoA === undefined ? 'planifie' : o.autoA;
    if (statut !== null) {
      await sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot)
        values (${p!.id}, ${da!.id}, ${d!.id}, ${A}, 'a1', 'T3', 'x', '<auto-a@boite.test>', ${statut}, ${H}, '#15400', '2026-11-12T10:00:00Z')`;
    }
    return { passageId: p!.id as number, dossierId: d!.id as number, decisionA: da!.id as number };
  }

  // S1 : A lié à un ancien dossier CLOS D1 et à son dossier courant D2 ; B, nouveau fil de la même commande, dans D2 ; l'automatique de B est
  // parti à 11 h (après a1, 8 h). Une réponse « depuis la fiche D1 » sur A ne doit pas ignorer B.
  async function decorS1() {
    const sql = base.sql;
    const [p] = await sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const [d1] = await sql`insert into dossiers (demandeur_hache, flux, commande, clos_le, maj_le, ouvert_le) values (${H}, 'flux_2', '#15400', '2026-10-01T00:00:00Z', '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z') returning id`;
    const [d2] = await sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_2', '#15400') returning id`;
    await sql`insert into fils (id, etat, dernier_message) values (${A}, 'NOUVEAU', 'a1'), (${B}, 'AUTO', 'b1')`;
    await sql`insert into dossiers_fils (dossier_id, fil_id) values (${d1!.id}, ${A}), (${d2!.id}, ${A}), (${d2!.id}, ${B})`;
    const [db2] = await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${B}, 'b1', 'v', 'flux_2', 'flux_2', '[]'::jsonb, 'retractation', 'x', false, 'T3', ${d2!.id}, ${H}, '2026-11-12T10:00:00Z') returning id`;
    await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${A}, 'a1', 'v', 'aucune_action', 'aucune_action', '[]'::jsonb, 'doublon_rattache', 'x', false, ${d2!.id}, ${H}, '2026-11-12T10:00:01Z')`;
    await sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot, envoye_le, gmail_message_id)
      values (${p!.id}, ${db2!.id}, ${d2!.id}, ${B}, 'b1', 'T3', 'x', '<auto-b@boite.test>', 'envoye', ${H}, '#15400', '2026-11-12T10:00:00Z', '2026-11-12T11:00:00Z', 'envb')`;
    sortant(B, 'envb', '2026-11-12T11:00:00Z', '<auto-b@boite.test>');
    return { passageId: p!.id as number, d1: d1!.id as number, d2: d2!.id as number };
  }

  // Un message SORTANT de l'équipe dans un fil (réponse tapée dans Gmail, ou notre envoi retrouvé par son Message-ID).
  function sortant(fil: string, id: string, quand: string, messageId: string, labels = ['SENT']) {
    const f = filsGmail[fil];
    f.messages.push({ ...f.messages[0], id, labelIds: labels, de: { nom: 'SAV', adresse: BOITE }, a: [{ nom: '', adresse: CLIENTE }], texte: 'Bonjour, voici la procédure.', entetes: { 'message-id': messageId }, date: Date.parse(quand) });
  }

  const outilsApp = (echec: Record<string, true> = {}) => ({
    boite: BOITE,
    async lireFil(id: string) { return echec[id] ? { etat: 'indisponible' as const, raison: 'erreur' as const, code: 'backendError' } : { etat: 'ok' as const, valeur: filsGmail[id] }; },
    async creerBrouillon(q: any) {
      const b = decoderMessage({ id: `d-${q.filId}`, labelIds: ['DRAFT'], internalDate: String(HORLOGE.getTime()),
        payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: BOITE }, { name: 'To', value: BOITE }, { name: 'Subject', value: 'Re: retour' }], body: { data: b64(`${LIGNE_MANUEL}\n${q.texte}`) } } });
      (b as any).threadId = q.filId;
      brouillons[`d-${q.filId}`] = b;
      filsGmail[q.filId].messages.push(b); // le brouillon marqué est dans le fil, comme dans Gmail (filtré par sansNosBrouillons)
      return { id: `d-${q.filId}`, threadId: q.filId };
    },
    async supprimerBrouillon() { return 'supprime' as const; },
  });
  const manuelApp = (dossierId: number, filId: string, outils: any = outilsApp()) =>
    preparerEnvoiManuel(depotEnvoiManuelReel(base.db), outils, { auteur: 'equipe@browx.test', dossierId, filId, texte: TEXTE, maintenant: HORLOGE });

  // Ligne manuelle `planifie` écrite directement (ligne d'avant le lot, ou deux onglets) : la dernière barrière est le passage.
  async function manuelDirect(filId: string, messageGmail: string, dossierId: number | null, messageId = nouveauMessageId(BOITE)) {
    const [r] = await requeteReserverEnvoiManuel(base.db, { filId, dossierId, auteur: 'equipe@browx.test', messageGmail, demandeurHache: H, empreinte: empreinteTexte(TEXTE), messageId, campagneId: null } as any);
    await outilsApp().creerBrouillon({ filId, texte: TEXTE });
    await requeteLierBrouillonManuel(base.db, r!.id, `d-${filId}`);
    return r!.id as number;
  }

  // Écriture réelle ; lecture de fil comme en production (sansNosBrouillons, jobs/actions.ts, ecritureReelle) ; horloge et échecs réglables.
  function ecriture(passageId: number, o: { horloge?: Date; echec?: Record<string, Error> } = {}) {
    const h = o.horloge ?? HORLOGE;
    return creerEcriture({
      depot: depotReel(base.db, passageId, 'v'), boite: BOITE, plafond: 60, passageMode: 'envoi', journal: (l: string) => journaux.push(l),
      manuel: { depot: depotManuelReel(base.db, passageId, 'v'), outils: { async lireBrouillon(id: string) { return brouillons[id] ?? null; }, async supprimerBrouillon() { return 'supprime' as const; } } },
      outils: {
        async lireFil(id: string) { if (o.echec?.[id]) throw o.echec[id]; return sansNosBrouillons(structuredClone(filsGmail[id])); },
        async envoyer(q: any) {
          envois.push({ fil: q.filId, destinataire: q.destinataire });
          sortant(q.filId, `env${envois.length}`, h.toISOString(), q.messageId);
          return { id: `env${envois.length}`, threadId: q.filId };
        },
        async commandeShopify() { return null; },
        async suivi() { return null; }, // suivi Futurlog relu à l'exécution (T10 à T12) : commande absente, toute ligne T10 à T12 serait annulée (etat_change)
        async creerTicket() { throw new Error('aucun ticket attendu'); },
        horloge: () => h,
        async attendre() {},
      },
    });
  }
  async function passage(passageId: number, o: { horloge?: Date; echec?: Record<string, Error> } = {}) {
    const e = ecriture(passageId, o);
    await e.reconcilier();
    await e.traiterManuels();
    await e.executerDus();
    return e.comptes;
  }
  const exceptions = async () => (await base.sql`select fil_id, motif from decisions where route = 'exception' order by id`).map((r) => `${r.fil_id}:${r.motif}`);
  // Décision T3 et envoi automatique `planifie` sur B (même dossier que A), pour le dernier message de B.
  async function autoSurB(passageId: number, dossierId: number) {
    const [db] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id, demandeur_hache, decide_le)
      values (${passageId}, ${B}, 'b1', 'v2', 'flux_2', 'flux_2', '[]'::jsonb, 'retractation', 'x', false, 'T3', ${dossierId}, ${H}, now()) returning id`;
    await base.sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot)
      values (${passageId}, ${db!.id}, ${dossierId}, ${B}, 'b1', 'T3', 'x', '<auto-b@boite.test>', 'planifie', ${H}, '#15400', '2026-11-12T12:00:00Z')`;
  }

  // ===================== Refus attendus =====================

  it('S1 application : réponse sur A depuis la fiche du dossier clos D1, l\'automatique de B (D2, dossier courant de A) est parti après a1 : refusée', async () => {
    const { d1, d2 } = await decorS1();
    assert.deepEqual(await manuelApp(d2, A), { issue: 'refus', code: 'reponse_deja_partie_autre_fil', detail: null }, 'témoin : depuis D2');
    assert.deepEqual(await manuelApp(d1, A), { issue: 'refus', code: 'reponse_deja_partie_autre_fil', detail: null }, 'depuis D1 : frères de D2 compris');
  });

  it('S1 passage : ligne manuelle de A rattachée au dossier clos D1 : annulée avec exception (frères du dossier courant D2 compris), rien ne part', async () => {
    const { passageId, d1 } = await decorS1();
    await manuelDirect(A, 'a1', d1);
    await ecriture(passageId).traiterManuels();
    assert.deepEqual(envois, []);
    assert.deepEqual(await exceptions(), [`${A}:manuel_reponse_deja_partie_autre_fil`]);
  });

  it('S1 relance : relancer B depuis le dossier clos D1 qui le relie à A (automatique `planifie` dans D2) : refusée ; depuis D3, permise', async () => {
    const sql = base.sql;
    const [p] = await sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const [d1] = await sql`insert into dossiers (demandeur_hache, flux, commande, clos_le, maj_le, ouvert_le) values (${H}, 'flux_2', '#15300', '2026-10-01T00:00:00Z', '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z') returning id`;
    const [d2] = await sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_2', '#15400') returning id`;
    const [d3] = await sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_2', '#15600') returning id`;
    await sql`insert into fils (id, etat, dernier_message) values (${A}, 'AUTO', 'a1'), (${B}, 'NOUVEAU', 'b1')`;
    await sql`insert into dossiers_fils (dossier_id, fil_id) values (${d1!.id}, ${A}), (${d1!.id}, ${B}), (${d2!.id}, ${A}), (${d3!.id}, ${B})`;
    const [da] = await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${A}, 'a1', 'v', 'flux_2', 'flux_2', '[]'::jsonb, 'retractation', 'x', false, 'T3', ${d2!.id}, ${H}, '2026-11-12T10:00:00Z') returning id`;
    await sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot)
      values (${p!.id}, ${da!.id}, ${d2!.id}, ${A}, 'a1', 'T3', 'x', '<auto-a@boite.test>', 'planifie', ${H}, '#15400', '2026-11-12T10:00:00Z')`;
    const lire = { boite: BOITE, lireFil: async (id: string) => ({ etat: 'ok' as const, valeur: filsGmail[id] }) };
    assert.deepEqual(await controlerRelance(depotRelanceReel(base.db), lire, { role: 'admin', confirme: true, dossierId: d1!.id, filId: B }), { ok: false, code: 'reponse_en_cours_autre_fil', detail: null });
    assert.deepEqual(await controlerRelance(depotRelanceReel(base.db), lire, { role: 'admin', confirme: true, dossierId: d3!.id, filId: B }), { ok: true });
  });

  it('S2 application : l\'équipe a répondu dans Gmail sur A (11 h, aucune trace en base), puis message manuel sur B : refusé, nommé', async () => {
    const { dossierId } = await decor({ autoA: null });
    sortant(A, 'equipeA', '2026-11-12T11:00:00Z', '<equipe-a@boite.test>');
    assert.deepEqual(await manuelApp(dossierId, B), { issue: 'refus', code: 'reponse_deja_partie_autre_fil', detail: null });
    assert.equal((await base.sql`select count(*)::int as n from envois_manuels`)[0]!.n, 0, 'aucune ligne écrite');
  });

  it('S2 témoin : réponse de l\'équipe dans Gmail sur A AVANT le message de B (8 h 10 < 8 h 20) : le message manuel sur B est accepté', async () => {
    const { dossierId } = await decor({ autoA: null });
    sortant(A, 'equipeA', '2026-11-12T08:10:00Z', '<equipe-a@boite.test>');
    assert.equal((await manuelApp(dossierId, B)).issue, 'accepte');
  });

  it('S3 passage : manuel sur B planifié (accepté), puis l\'équipe répond dans Gmail sur A : annulé avec exception avant l\'intention, rien ne part', async () => {
    const { passageId, dossierId } = await decor({ autoA: null });
    assert.equal((await manuelApp(dossierId, B)).issue, 'accepte');
    sortant(A, 'equipeA', '2026-11-12T11:00:00Z', '<equipe-a@boite.test>');
    await ecriture(passageId).traiterManuels();
    assert.deepEqual(envois, []);
    assert.deepEqual(await exceptions(), [`${B}:manuel_reponse_deja_partie_autre_fil`]);
    assert.deepEqual((await base.sql`select statut from envois_manuels`).map((r) => r.statut), ['annule']);
  });

  it('S3 lecture du frère en échec (5xx) : la ligne manuelle reste planifie, rien ne part, compte nommé', async () => {
    const { passageId, dossierId } = await decor({ autoA: null });
    assert.equal((await manuelApp(dossierId, B)).issue, 'accepte');
    const e = ecriture(passageId, { echec: { [A]: new ErreurGmail(503, 'indisponible', 'backendError') } });
    await e.traiterManuels();
    assert.deepEqual(envois, []);
    assert.equal(e.comptes.manuel_lecture_autre_fil_en_echec, 1, JSON.stringify(e.comptes));
    assert.deepEqual((await base.sql`select statut from envois_manuels`).map((r) => r.statut), ['planifie']);
  });

  it('CR2 date POSTÉRIEURE : automatique de A `ambigu`, réellement parti à 9 h (après b1, 8 h 20), réconcilié : l\'automatique de B est annulé', async () => {
    const { passageId, dossierId } = await decor({ autoA: 'ambigu' });
    sortant(A, 'enva', '2026-11-12T09:00:00Z', '<auto-a@boite.test>');
    await autoSurB(passageId, dossierId);
    await passage(passageId);
    assert.deepEqual(envois, []);
    assert.deepEqual(await exceptions(), [`${B}:envoi_annule_reponse_deja_partie_autre_fil`]);
  });

  it('CR2 manuel, date POSTÉRIEURE : message manuel de A `ambigu`, parti à 9 h, réconcilié : envoye_le = 9 h ; l\'automatique de B est annulé', async () => {
    const { passageId, dossierId } = await decor({ autoA: null });
    const id = await manuelDirect(A, 'a1', dossierId, '<manuel-a@boite.test>');
    await base.sql`update envois_manuels set statut = 'ambigu' where id = ${id}`;
    sortant(A, 'envm', '2026-11-12T09:00:00Z', '<manuel-a@boite.test>');
    await autoSurB(passageId, dossierId);
    await passage(passageId);
    assert.equal(new Date((await base.sql`select envoye_le from envois_manuels where id = ${id}`)[0]!.envoye_le).toISOString(), '2026-11-12T09:00:00.000Z');
    assert.deepEqual(envois, []);
    assert.deepEqual(await exceptions(), [`${B}:envoi_annule_reponse_deja_partie_autre_fil`]);
  });

  // ===================== Acceptations attendues =====================

  it('CR1 : automatique de A `ambigu` jamais retrouvé : la réconciliation ne le lève pas ; levée par l\'admin (vérifiée, journalisée), puis manuel sur B accepté', async () => {
    const { leverBlocageEnvoi, CLE_LEVEE_ENVOI } = await import('../store/reglages.ts');
    const { passageId, dossierId } = await decor({ autoA: 'ambigu' });
    await base.sql`update envois set cree_le = '2026-11-11T10:00:00Z', au_plus_tot = '2026-11-11T10:00:00Z' where fil_id = ${A}`;
    const e = ecriture(passageId);
    await e.reconcilier();
    assert.equal(e.comptes.envoi_ambigu_non_retrouve, 1);
    assert.equal((await manuelApp(dossierId, B)).issue, 'refus', 'avant la levée : bloqué (ce qui bloque A bloque B)');
    const [l] = await base.sql`select id from envois where fil_id = ${A}`;
    await assert.rejects(leverBlocageEnvoi(base.db, { auteur: 'equipe@browx.test', role: 'equipe', id: l!.id, dossierId, verifie: true }), /reserve_admin/);
    await assert.rejects(leverBlocageEnvoi(base.db, { auteur: 'admin@browx.test', role: 'admin', id: l!.id, dossierId, verifie: false }), /verification_requise/);
    assert.equal(await leverBlocageEnvoi(base.db, { auteur: 'admin@browx.test', role: 'admin', id: l!.id, dossierId: dossierId + 1, verifie: true }), 'plus_ambigu', 'autre dossier');
    assert.equal(await leverBlocageEnvoi(base.db, { auteur: 'admin@browx.test', role: 'admin', id: l!.id, dossierId, verifie: true }), 'leve');
    assert.deepEqual((await base.sql`select statut, detail from envois where id = ${l!.id}`).map((r) => `${r.statut}:${r.detail}`), ['annule:leve_par_equipe_non_parti']);
    assert.deepEqual((await base.sql`select auteur, cle, avant, apres, motif from journal_reglages`).map((r) => [r.auteur, r.cle, r.avant, r.apres, r.motif]),
      [['admin@browx.test', CLE_LEVEE_ENVOI, 'ambigu', 'annule', `envoi ${l!.id}`]]);
    assert.equal(await leverBlocageEnvoi(base.db, { auteur: 'admin@browx.test', role: 'admin', id: l!.id, dossierId, verifie: true }), 'plus_ambigu', 'une seule fois');
    const r = await manuelApp(dossierId, B);
    assert.equal(r.issue, 'accepte', JSON.stringify(r));
  });

  it('CR1b : ticket F1 de A `ambigu` (Futurlog ne se relit pas), la cliente écrit sur B : message manuel sur B accepté (F1 ne bloque pas un manuel sur son fil)', async () => {
    const { passageId, dossierId, decisionA } = await decor({ autoA: null });
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, cree_le) values (${passageId}, ${decisionA}, '#15400', 'F1', 'ambigu', ${dossierId}, '2026-10-23T09:00:00Z')`;
    const r = await manuelApp(dossierId, B);
    assert.equal(r.issue, 'accepte', JSON.stringify(r));
  });

  it('CR1b relance : le même ticket F1 ambigu refuse la relance de B (il refuse la relance de son propre fil)', async () => {
    const { passageId, dossierId, decisionA } = await decor({ autoA: null });
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, cree_le) values (${passageId}, ${decisionA}, '#15400', 'F1', 'ambigu', ${dossierId}, '2026-10-23T09:00:00Z')`;
    const lire = { boite: BOITE, lireFil: async (id: string) => ({ etat: 'ok' as const, valeur: filsGmail[id] }) };
    assert.deepEqual(await controlerRelance(depotRelanceReel(base.db), lire, { role: 'admin', confirme: true, dossierId, filId: A }), { ok: false, code: 'ticket_f1_en_cours', detail: null });
    assert.deepEqual(await controlerRelance(depotRelanceReel(base.db), lire, { role: 'admin', confirme: true, dossierId, filId: B }), { ok: false, code: 'reponse_en_cours_autre_fil', detail: null });
  });

  it('CR1c témoin du fil lui-même : ticket F1 de A `ambigu`, message manuel sur A accepté', async () => {
    const { passageId, dossierId, decisionA } = await decor({ autoA: null });
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, cree_le) values (${passageId}, ${decisionA}, '#15400', 'F1', 'ambigu', ${dossierId}, '2026-10-23T09:00:00Z')`;
    assert.equal((await manuelApp(dossierId, A)).issue, 'accepte');
  });

  it('CR2 date ANTÉRIEURE : automatique de A `ambigu`, réellement parti à 8 h 05 (avant b1, 8 h 20), réconcilié : envoye_le = 8 h 05, B part', async () => {
    const { passageId, dossierId } = await decor({ autoA: 'ambigu' });
    await base.sql`update envois set cree_le = '2026-11-12T08:04:00Z' where fil_id = ${A}`;
    sortant(A, 'enva', '2026-11-12T08:05:00Z', '<auto-a@boite.test>');
    await autoSurB(passageId, dossierId);
    await passage(passageId);
    assert.equal(new Date((await base.sql`select envoye_le from envois where fil_id = ${A}`)[0]!.envoye_le).toISOString(), '2026-11-12T08:05:00.000Z');
    assert.deepEqual(envois.map((e) => e.fil), [B], 'la cliente a écrit B après notre réponse sur A : B doit partir');
    assert.deepEqual(await exceptions(), []);
  });

  it('CR2 manuel, date ANTÉRIEURE : message manuel de A `ambigu`, parti à 8 h 05, réconcilié : envoye_le = 8 h 05, B part', async () => {
    const { passageId, dossierId } = await decor({ autoA: null });
    const id = await manuelDirect(A, 'a1', dossierId, '<manuel-a@boite.test>');
    await base.sql`update envois_manuels set statut = 'ambigu' where id = ${id}`;
    sortant(A, 'envm', '2026-11-12T08:05:00Z', '<manuel-a@boite.test>');
    await autoSurB(passageId, dossierId);
    await passage(passageId);
    assert.equal(new Date((await base.sql`select envoye_le from envois_manuels where id = ${id}`)[0]!.envoye_le).toISOString(), '2026-11-12T08:05:00.000Z');
    assert.deepEqual(envois.map((e) => e.fil), [B]);
  });

  it('CR2 date absente (internalDate manquant) : la réconciliation date de l\'instant (now()), jamais 1970', async () => {
    const { heureReelle } = await import('./actions.ts');
    assert.equal(heureReelle(0), undefined);
    assert.equal(heureReelle(Number.NaN), undefined);
    assert.equal(heureReelle(Date.parse('2026-11-12T08:05:00Z'))?.toISOString(), '2026-11-12T08:05:00.000Z');
    const { passageId } = await decor({ autoA: 'ambigu' });
    sortant(A, 'enva', '2026-11-12T08:05:00Z', '<auto-a@boite.test>');
    filsGmail[A].messages.at(-1).date = 0;
    await ecriture(passageId).reconcilier();
    const [r] = await base.sql`select statut, envoye_le > now() - interval '1 hour' as recent from envois where fil_id = ${A}`;
    assert.deepEqual([r!.statut, r!.recent], ['envoye', true]);
  });

  it('CR3 fil frère B supprimé dans Gmail (404) : l\'automatique de A part (B ne compte pas), compte autre_fil_introuvable, journal ; 5xx : A attend', async () => {
    const { passageId } = await decor();
    const c5 = await passage(passageId, { echec: { [B]: new ErreurGmail(503, 'indisponible', 'backendError') } });
    assert.equal(envois.length, 0, '5xx : la ligne attend');
    assert.equal(c5.envoi_lecture_autre_fil_en_echec, 1);
    const c = await passage(passageId, { echec: { [B]: new ErreurGmail(404, 'absent', 'notFound') } });
    assert.deepEqual(envois.map((e) => e.fil), [A], JSON.stringify(c));
    assert.equal(c.autre_fil_introuvable, 1);
    assert.ok(journaux.some((l) => /introuvable/.test(l)), JSON.stringify(journaux));
    assert.deepEqual(await exceptions(), []);
  });

  it('CR4a brouillon de l\'équipe (non envoyé) sur B après a1 : l\'automatique de A est annulé, motif distinct (brouillon), libellé français', async () => {
    const { libelleMotif } = await import('../application/lib/libelles.ts');
    const { passageId } = await decor();
    sortant(B, 'brouillon-equipe', '2026-11-12T09:00:00Z', '', ['DRAFT']);
    await passage(passageId);
    assert.deepEqual(envois, []);
    assert.deepEqual(await exceptions(), [`${A}:envoi_annule_brouillon_equipe_autre_fil`]);
    assert.match(libelleMotif('envoi_annule_brouillon_equipe_autre_fil') ?? '', /brouillon/i);
  });

  it('BROUILLON-PREVENIR-1222 : brouillon de l\'équipe sur A et sur B, message manuel sur B : accepté, puis envoyé par le passage ; les brouillons restent', async () => {
    const { passageId, dossierId } = await decor({ autoA: null });
    sortant(A, 'brouillon-a', '2026-11-12T09:00:00Z', '', ['DRAFT']);
    sortant(B, 'brouillon-b', '2026-11-12T09:01:00Z', '', ['DRAFT']);
    assert.equal((await manuelApp(dossierId, B)).issue, 'accepte');
    await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil), [B]);
    assert.deepEqual(await exceptions(), []);
    assert.ok(filsGmail[A].messages.some((m: any) => m.id === 'brouillon-a') && filsGmail[B].messages.some((m: any) => m.id === 'brouillon-b'));
  });

  it('BROUILLON-PREVENIR-1222 : une réponse envoyée sur A après le message de B refuse toujours, même avec un brouillon', async () => {
    const { dossierId } = await decor({ autoA: null });
    sortant(A, 'brouillon-a', '2026-11-12T09:00:00Z', '', ['DRAFT']);
    sortant(A, 'equipe-a', '2026-11-12T09:05:00Z', '<equipe-a@boite.test>');
    assert.deepEqual(await manuelApp(dossierId, B), { issue: 'refus', code: 'reponse_deja_partie_autre_fil', detail: null });
  });

  // ===================== Témoins (verts avant et après) =====================

  it('CR4b brouillon de test (LIGNE_TEST) sur B : filtré, l\'automatique de A part', async () => {
    const { passageId } = await decor();
    const f = filsGmail[B];
    f.messages.push({ ...f.messages[0], id: 'brouillon-test', labelIds: ['DRAFT'], de: { nom: 'SAV', adresse: BOITE }, texte: `${LIGNE_TEST}\nBonjour`, entetes: {}, date: Date.parse('2026-11-12T09:00:00Z') });
    await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil), [A]);
  });

  it('CR2t : envoi de A déjà `envoye`, envoye_le = 8 h 05, avant b1 : B part', async () => {
    const { passageId, dossierId, decisionA } = await decor({ autoA: null });
    await base.sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot, envoye_le, cree_le, gmail_message_id)
      values (${passageId}, ${decisionA}, ${dossierId}, ${A}, 'a1', 'T3', 'x', '<auto-a@boite.test>', 'envoye', ${H}, '#15400', '2026-11-12T08:00:00Z', '2026-11-12T08:05:00Z', '2026-11-12T08:04:00Z', 'enva')`;
    sortant(A, 'enva', '2026-11-12T08:05:00Z', '<auto-a@boite.test>');
    await autoSurB(passageId, dossierId);
    await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil), [B]);
  });

  it('CR5 : la cliente récrit sur B après notre réponse de A (la veille) : l\'automatique de B part', async () => {
    const { passageId, dossierId, decisionA } = await decor({ autoA: null });
    await base.sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot, envoye_le, gmail_message_id)
      values (${passageId}, ${decisionA}, ${dossierId}, ${A}, 'a1', 'T3', 'x', '<auto-a@boite.test>', 'envoye', ${H}, '#15400', '2026-11-11T09:00:00Z', '2026-11-11T10:00:00Z', 'enva')`;
    filsGmail[A].messages[0].date = Date.parse('2026-11-11T08:00:00Z');
    sortant(A, 'enva', '2026-11-11T10:00:00Z', '<auto-a@boite.test>');
    await autoSurB(passageId, dossierId);
    await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil), [B]);
  });

  it('P1 : l\'automatique de A est parti à 11 h, après le message de B (8 h 20) : le message manuel sur B est refusé ; la cliente récrit à 12 h : accepté', async () => {
    const { passageId, dossierId, decisionA } = await decor({ autoA: null });
    await base.sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot, envoye_le, gmail_message_id)
      values (${passageId}, ${decisionA}, ${dossierId}, ${A}, 'a1', 'T3', 'x', '<auto-a@boite.test>', 'envoye', ${H}, '#15400', '2026-11-12T10:00:00Z', '2026-11-12T11:00:00Z', 'enva')`;
    sortant(A, 'enva', '2026-11-12T11:00:00Z', '<auto-a@boite.test>');
    assert.deepEqual(await manuelApp(dossierId, B), { issue: 'refus', code: 'reponse_deja_partie_autre_fil', detail: null });
    filsGmail[B].messages.push(decoderFil({ id: B, historyId: '2', messages: [msgClient('b2', '2026-11-12T12:00:00Z', 'Re: Retour 15400', 'Toujours rien, pouvez-vous me répondre ?')] }).messages[0]);
    assert.equal((await manuelApp(dossierId, B)).issue, 'accepte');
  });

  it('deux commandes, deux dossiers, même cliente : C (autre dossier) n\'est jamais un frère ; deux réponses permises', async () => {
    const { passageId } = await decor();
    const [d2] = await base.sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_2', '#15401') returning id`;
    await base.sql`insert into fils (id, etat, dernier_message) values (${C}, 'NOUVEAU', 'c1')`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d2!.id}, ${C})`;
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le)
      values (${passageId}, ${C}, 'c1', 'v', 'aucune_action', 'aucune_action', '[]'::jsonb, 'retractation', 'x', false, ${d2!.id}, ${H}, now() - interval '50 minutes')`;
    sortant(A, 'equipeA', '2026-11-12T11:00:00Z', '<equipe-a@boite.test>'); // l'équipe a répondu sur A (autre dossier) : C n'en est pas bloqué
    assert.equal((await manuelApp(d2!.id, C)).issue, 'accepte');
  });
  // ===================== Contre-revue de L14 =====================

  // Lecture d'un fil par le VRAI `borner` de l'application (lireFilBrut l'utilise), avec l'erreur du connecteur (ErreurGmail) ou un délai.
  const outilsPannes = (pannes: Record<string, () => Promise<never>>) => {
    const o = outilsApp();
    const lire = o.lireFil;
    return { ...o, async lireFil(id: string) {
      const { borner } = await import('../application/lib/lecture-directe.ts');
      return pannes[id] ? borner(pannes[id]!, 50) : lire(id);
    } };
  };
  const p404 = () => Promise.reject(new ErreurGmail(404, 'Requested entity was not found.', 'notFound'));
  const p503 = () => Promise.reject(new ErreurGmail(503, 'Backend Error', 'backendError'));
  const pDelai = () => new Promise<never>(() => {});

  it('CR-A1 application : frère B supprimé dans Gmail (404) : le message manuel sur A est accepté ; 503, délai, ou A lui-même en 404 : gmail_indisponible', async () => {
    const { dossierId } = await decor({ autoA: null });
    assert.deepEqual(await manuelApp(dossierId, A, outilsPannes({ [B]: p503 })), { issue: 'refus', code: 'gmail_indisponible', detail: 'erreur' }, 'témoin : 5xx');
    assert.deepEqual(await manuelApp(dossierId, A, outilsPannes({ [B]: pDelai })), { issue: 'refus', code: 'gmail_indisponible', detail: 'delai' }, 'témoin : délai');
    assert.deepEqual(await manuelApp(dossierId, A, outilsPannes({ [A]: p404 })), { issue: 'refus', code: 'gmail_indisponible', detail: 'erreur' }, 'témoin : le fil visé en 404');
    assert.equal((await manuelApp(dossierId, A, outilsPannes({ [B]: p404 }))).issue, 'accepte');
  });

  it('CR-A2 campagne `message` : la 1re cible a un frère en 404, elle est traitée et la seconde aussi (aucun gel)', async () => {
    const { traiterCibleMessage, depotCibleReel } = await import('../application/lib/campagnes.ts');
    const { creerCampagneEnBase, CRITERES_VIDES } = await import('../store/campagnes.ts');
    const { passageId, dossierId } = await decor({ autoA: null });
    const [d2] = await base.sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_2', '#15401') returning id`;
    await base.sql`insert into fils (id, etat, dernier_message) values (${C}, 'NOUVEAU', 'c1')`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d2!.id}, ${C})`;
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le)
      values (${passageId}, ${C}, 'c1', 'v', 'aucune_action', 'aucune_action', '[]'::jsonb, 'retractation', 'x', false, ${d2!.id}, ${H}, now() - interval '50 minutes')`;
    const { id: cid } = await creerCampagneEnBase(base.db, { type: 'message', auteur: 'admin@browx.test', criteres: CRITERES_VIDES, empreinte: empreinteTexte(TEXTE),
      cibles: [{ dossierId, filId: A }, { dossierId: d2!.id, filId: C }] });
    const outils = outilsPannes({ [B]: p404 });
    // Boucle du navigateur (campagne-client.tsx) : s'arrête sur une interruption ; rejouée trois fois (reprises).
    for (let tour = 0; tour < 3; tour++) {
      const restantes = (await base.sql`select fil_id from campagnes_cibles where campagne_id = ${cid} and issue is null order by dossier_id, fil_id`).map((r) => r.fil_id as string);
      for (const f of restantes) {
        const r = await traiterCibleMessage(depotCibleReel(base.db), depotEnvoiManuelReel(base.db), outils, { role: 'admin', auteur: 'admin@browx.test', campagneId: cid, filId: f, texte: TEXTE, maintenant: HORLOGE });
        if (!r.ok && r.code === 'interrompue') break;
      }
    }
    assert.deepEqual((await base.sql`select fil_id, issue from campagnes_cibles where campagne_id = ${cid} order by fil_id`).map((r) => `${r.fil_id}:${r.issue}`), [`${A}:planifie`, `${C}:planifie`]);
  });

  // ASYM (contre-revue) : en octobre, la cliente écrit sur A (a0) et B (b1) ; D1 {A, B} clos le 1er novembre. Le 12, elle récrit sur A (a1) :
  // nouveau dossier D2 {A}, décision T3. B voit A (frère par D1), A ne voyait pas B : le lien doit être symétrique (lignes portées par D1).
  async function decorAsym() {
    const sql = base.sql;
    filsGmail[B].messages[0].date = Date.parse('2026-10-02T08:20:00Z');
    const [p] = await sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const [d1] = await sql`insert into dossiers (demandeur_hache, flux, commande, clos_le, maj_le, ouvert_le) values (${H}, 'flux_2', '#15400', '2026-11-01T08:20:00Z', '2026-10-02T08:20:00Z', '2026-10-01T08:00:00Z') returning id`;
    await sql`insert into fils (id, etat, dernier_message) values (${A}, 'AUTO', 'a1'), (${B}, 'NOUVEAU', 'b1')`;
    await sql`insert into dossiers_fils (dossier_id, fil_id) values (${d1!.id}, ${A}), (${d1!.id}, ${B})`;
    await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${A}, 'a0', 'v', 'aucune_action', 'aucune_action', '[]'::jsonb, 'retractation', 'x', false, ${d1!.id}, ${H}, '2026-10-01T08:05:00Z'),
             (${p!.id}, ${B}, 'b1', 'v', 'aucune_action', 'aucune_action', '[]'::jsonb, 'retractation', 'x', false, ${d1!.id}, ${H}, '2026-10-02T08:25:00Z')`;
    const [d2] = await sql`insert into dossiers (demandeur_hache, flux, commande) values (${H}, 'flux_2', '#15400') returning id`;
    await sql`insert into dossiers_fils (dossier_id, fil_id) values (${d2!.id}, ${A})`;
    const [da] = await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${A}, 'a1', 'v', 'flux_2', 'flux_2', '[]'::jsonb, 'retractation', 'x', false, 'T3', ${d2!.id}, ${H}, '2026-11-12T08:05:00Z') returning id`;
    return { passageId: p!.id as number, d1: d1!.id as number, d2: d2!.id as number, decisionA: da!.id as number };
  }
  async function autoSurA(passageId: number, dossierId: number, decisionId: number, statut = 'planifie') {
    await base.sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot)
      values (${passageId}, ${decisionId}, ${dossierId}, ${A}, 'a1', 'T3', 'x', '<auto-a@boite.test>', ${statut}, ${H}, '#15400', '2026-11-12T09:00:00Z')`;
  }

  it('CR-S1 application, deux manuels : B depuis la fiche D1 accepté, puis A depuis D2 refusé (la ligne de B, portée par D1, est vue depuis A)', async () => {
    const { d1, d2 } = await decorAsym();
    assert.equal((await manuelApp(d1, B)).issue, 'accepte');
    assert.deepEqual(await manuelApp(d2, A), { issue: 'refus', code: 'reponse_en_cours_autre_fil', detail: null });
  });

  it('CR-S2 passage (ASYM2) : manuel de B depuis D1, puis automatique de A dans D2 : une seule réponse part', async () => {
    const { passageId, d1, d2, decisionA } = await decorAsym();
    assert.equal((await manuelApp(d1, B)).issue, 'accepte');
    await autoSurA(passageId, d2, decisionA);
    await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil), [B]);
  });

  it('CR-S3 passage, deux manuels écrits directement (B depuis D1, A depuis D2) : une seule réponse part', async () => {
    const { passageId, d1, d2 } = await decorAsym();
    await manuelDirect(B, 'b1', d1);
    await manuelDirect(A, 'a1', d2);
    await passage(passageId);
    assert.equal(envois.length, 1);
  });

  it('CR-S4 aperçu de campagne : le dossier D2 (cible A) est exclu tant que le manuel de B (porté par D1) attend', async () => {
    const { lireApercu, CRITERES_VIDES } = await import('../store/campagnes.ts');
    const { exclusionDe } = await import('../application/lib/campagnes.ts');
    const { d1, d2 } = await decorAsym();
    const avant = (await lireApercu(base.db, CRITERES_VIDES, HORLOGE)).find((l) => l.dossierId === d2);
    assert.equal(avant && exclusionDe(avant), null, 'témoin : rien en cours');
    await manuelDirect(B, 'b1', d1);
    const l = (await lireApercu(base.db, CRITERES_VIDES, HORLOGE)).find((x) => x.dossierId === d2);
    assert.equal(l?.filId, A);
    assert.equal(exclusionDe(l!), 'reponse_en_cours_autre_fil');
  });

  it('CR-S5 témoins : l\'automatique de A seul (D2) part ; le manuel de A seul depuis D2 part (ses propres lignes ne sont pas des frères)', async () => {
    const { lireFaitsFreres } = await import('../store/relance-fil.ts');
    const { passageId, d2, decisionA } = await decorAsym();
    await autoSurA(passageId, d2, decisionA);
    const f = await lireFaitsFreres(base.db, A, d2, new Date('2026-11-12T08:00:00Z'));
    assert.deepEqual([f.fils, f.autos], [[], []], 'la ligne de A (portée par D2, qui contient A) n\'est pas une ligne liée de A');
    await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil), [A]);
  });

  it('CR-S7 réponse liée partie, connue de la seule base (B supprimé dans Gmail, 404) : le message sur A depuis D2 est refusé', async () => {
    const { passageId, d1, d2 } = await decorAsym();
    const id = await manuelDirect(B, 'b1', d1);
    await base.sql`update envois_manuels set statut = 'envoye', envoye_le = '2026-11-12T11:00:00Z' where id = ${id}`;
    const outils = outilsPannes({ [B]: p404 });
    assert.deepEqual(await manuelApp(d2, A, outils), { issue: 'refus', code: 'reponse_deja_partie_autre_fil', detail: null }, 'manuel de B parti');
    await base.sql`update envois_manuels set statut = 'annule', envoye_le = null where id = ${id}`;
    assert.equal((await manuelApp(d2, A, outils)).issue, 'accepte', 'témoin : rien de parti');
    await base.sql`delete from envois_manuels where fil_id = ${A}`;
    const [db] = await base.sql`select id from decisions where fil_id = ${B}`;
    await base.sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot, envoye_le, gmail_message_id)
      values (${passageId}, ${db!.id}, ${d1}, ${B}, 'b1', 'T3', 'x', '<auto-b@boite.test>', 'envoye', ${H}, '#15400', '2026-11-12T09:00:00Z', '2026-11-12T11:00:00Z', 'envb')`;
    assert.deepEqual(await manuelApp(d2, A, outils), { issue: 'refus', code: 'reponse_deja_partie_autre_fil', detail: null }, 'automatique de B parti');
  });

  it('CR-S6 témoin : le manuel de A seul, écrit depuis D1 (dossier clos qui le contient), part', async () => {
    const { passageId, d1 } = await decorAsym();
    await manuelDirect(A, 'a1', d1);
    await passage(passageId);
    assert.deepEqual(envois.map((e) => e.fil), [A]);
  });

  it('CR-D1 envoi `ambigu` porté par un autre dossier : les faits des frères nomment ce dossier (lien de levée sur la fiche)', async () => {
    const { lireFaitsFreres } = await import('../store/relance-fil.ts');
    const { d1, d2 } = await decorAsym();
    const id = await manuelDirect(B, 'b1', d1);
    await base.sql`update envois_manuels set statut = 'ambigu' where id = ${id}`;
    const f = await lireFaitsFreres(base.db, A, d2, null);
    assert.deepEqual((f as any).ambigus, [d1]);
    assert.ok(f.fils.includes(B), 'B relu dans Gmail depuis A');
    // Envoi AUTOMATIQUE ambigu de B sans dossier_id (ligne d'avant L5) : le dossier vient de sa décision (D1).
    await base.sql`update envois_manuels set statut = 'annule' where id = ${id}`;
    assert.deepEqual((await lireFaitsFreres(base.db, A, d2, null) as any).ambigus, [], 'témoin : plus rien d\'ambigu');
    const [db] = await base.sql`select id, passage_id from decisions where fil_id = ${B}`;
    await base.sql`insert into envois (passage_id, decision_id, dossier_id, fil_id, message_gmail, code_message, modele, message_id, statut, demandeur_hache, commande, au_plus_tot)
      values (${db!.passage_id}, ${db!.id}, null, ${B}, 'b1', 'T3', 'x', '<auto-b@boite.test>', 'ambigu', ${H}, '#15400', '2026-11-12T09:00:00Z')`;
    const g = await lireFaitsFreres(base.db, A, d2, null);
    assert.deepEqual([(g as any).ambigus, g.autos], [[d1], ['ambigu']]);
  });
  // S4 reprise, lecture seule (store/relance-fil.ts, filsReprisSansNumero), sur lignes écrites à la main : le fil repris est lu qu'il partage ou non le dossier de la ligne
  // (corrections de la vague 5 : une seule ancre, la fenêtre), et un fil dont la décision est plus ancienne que `depuis` ne l'est pas.
  it('S4 reprise : un fil repris du même dossier est lu (même ancre que sans dossier commun), le même fil sans dossier commun aussi, une décision plus ancienne que la fenêtre ne l\'est plus', async () => {
    const { filsReprisSansNumero } = await import('../store/relance-fil.ts');
    const { dossierId } = await decor();
    const [env] = await base.sql`select id from envois where fil_id = ${A}`;
    await base.sql`update decisions set motif = 'fil_humain' where fil_id = ${B}`;
    const depuis = new Date(Date.now() - 60 * 86_400_000);
    assert.deepEqual(await filsReprisSansNumero(base.db, env!.id, depuis), [B], 'B partage le dossier de A : lu aussi (une seule ancre)');
    await base.sql`delete from dossiers_fils where dossier_id = ${dossierId} and fil_id = ${B}`;
    assert.deepEqual(await filsReprisSansNumero(base.db, env!.id, depuis), [B], 'B sans dossier commun : lu');
    await base.sql`update decisions set motif = 'relance_dossier_suivi' where fil_id = ${B}`;
    assert.deepEqual(await filsReprisSansNumero(base.db, env!.id, depuis), [B], 'B, conversation neuve d\'une cliente déjà suivie : lue aussi');
    assert.deepEqual(await filsReprisSansNumero(base.db, env!.id, new Date()), [], 'décision de B (59 minutes) plus ancienne que la fenêtre : non lu');
    await base.sql`update decisions set numeros_extraits = array['#15400'] where fil_id = ${B}`;
    assert.deepEqual(await filsReprisSansNumero(base.db, env!.id, depuis), [], 'B cite un n° : hors de cette règle');
  });
  // Mutant du filtre `fil_humain` : une décision de la même cliente, sans n°, qui n'est PAS une reprise (autre motif) n'est le frère de personne.
  it('S4 reprise : une décision sans n° de la même cliente dont le motif n\'est pas une reprise n\'est pas lue', async () => {
    const { filsReprisSansNumero } = await import('../store/relance-fil.ts');
    await decor();
    const [env] = await base.sql`select id from envois where fil_id = ${A}`;
    const [d] = await base.sql`select motif, numeros_extraits, demandeur_hache from decisions where fil_id = ${B}`;
    assert.notEqual(d!.motif, 'fil_humain', 'témoin : la décision de B n\'est pas une reprise');
    await base.sql`update decisions set numeros_extraits = '{}' where fil_id = ${B}`;
    assert.deepEqual(await filsReprisSansNumero(base.db, env!.id, new Date(Date.now() - 60 * 86_400_000)), [], 'B sans n° mais hors reprise : non lu');
  });
});

// S4 (lot S4, ordre du passage) : un fil que l'équipe a déjà repris (HUMAIN) est décidé `fil_humain` AVANT le calcul du n° retenu (core/route.ts, étape 2) :
// sa décision n'avait aucun n° et le rattachement ouvrait un dossier à part. Sa réponse de l'équipe, partie dans Gmail, n'était donc jamais lue comme celle
// d'un fil frère, et le fil de la même commande recevait une seconde réponse. Preuve par le vrai passage (vrai main, vrai stockage, faux Gmail et faux
// Shopify du harnais, aucun appel dehors), jamais par des lignes écrites à la main. Le harnais remplace Date et fetch : ce bloc est le dernier du fichier.
describe('lot S4 : un fil repris par l\'équipe est le frère de l\'autre fil de la même commande (vrai passage)', { skip: URL_BASE === undefined || !['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname) ? 'SAV_TEST_DATABASE_URL absente ou non locale' : false }, () => {
  let h: Awaited<ReturnType<typeof H4.baseDuHarnais>>;
  let m: ReturnType<typeof H4.monde>;
  let p: ReturnType<typeof H4.phase>;
  const FIL_A = '5a4a00000000aa01', FIL_B = '5a4b00000000bb01', FIL_C = '5a4c00000000cc01', FIL_D = '5a4d00000000dd01', FIL_E = '5a4e00000000ee01', FIL_F = '5a4f00000000ff01';
  const demande = (fil: string, cliente: string, id: string, numero: string) => {
    const texte = `Bonjour, où est ma commande ${numero} ? Merci`;
    H4.poser(m, {
      fil, cliente, id, texte, sortie: H4.classement({ intention: 'suivi_colis', numero, passages: [texte] }),
      commande: H4.commande(`#${numero}`, cliente), expedition: H4.expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 6 * H4.JOUR_MS) }),
    });
  };
  // Le second fil de la cliente ne cite aucun n° ; l'équipe y répond dans Gmail une heure après (Message-ID inconnu du journal : fil repris).
  const repris = async (fil: string, cliente: string, id: string, texte = 'Je relance, je n\'ai toujours rien reçu, merci') => {
    m.ecrireMessage(fil, H4.message({ id: `${id}1`, de: cliente, date: new Date(), texte }));
    await h.horloge.avancer(3_600_000);
    m.ecrireMessage(fil, {
      ...H4.message({ id: `${id}2`, de: H4.BOITE, nom: 'SAV', date: new Date(), texte: 'Bonjour, nous regardons cela.', entetes: { 'message-id': `<equipe-${id}@exemple.test>` } }),
      labelIds: ['SENT'], a: [{ nom: '', adresse: cliente }],
    });
  };
  const dossiersDe = async (...fils: string[]) => (await h.sql`select fil_id, dossier_id from dossiers_fils where fil_id in ${h.sql(fils)} order by fil_id`).map((r) => `${r.fil_id}:${r.dossier_id}`);
  before(async () => {
    h = await H4.baseDuHarnais(URL_BASE!);
    await h.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, parametres, campagnes, campagnes_cibles, journal_reglages restart identity cascade`;
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
    assert.deepEqual((await H4.toutAutomatique(h)).manquantes, []);
    m = H4.monde(h, { permis: ['envoyer', 'creerTicket'] });
    // Cliente 1 : A cite la commande 29201, B (repris par l'équipe) ne cite rien. Cliente 2 : C cite la commande 29202 dans le même passage (un n° d'une autre
    // cliente ne rend pas celui de B ambigu). Cliente 4 : E cite 29203 et F (repris) cite la même commande.
    demande(FIL_A, 's4-un@exemple.test', 's4a1', '29201');
    await repris(FIL_B, 's4-un@exemple.test', 's4b');
    demande(FIL_C, 's4-deux@exemple.test', 's4c1', '29202');
    demande(FIL_E, 's4-quatre@exemple.test', 's4e1', '29203');
    await repris(FIL_F, 's4-quatre@exemple.test', 's4f', 'Bonjour, ma commande 29203 n\'est toujours pas arrivée');
    p = H4.phase(h, m);
    await p.passer(11);
    // Passage suivant : C a déjà son dossier ; le fil repris d'une autre cliente (D) ne cite rien et ne connaît aucun n° : un dossier à part.
    await repris(FIL_D, 's4-trois@exemple.test', 's4d');
    await p.passer(11);
  });
  after(async () => {
    await h?.fermer();
  });

  it('S4 ordre du passage : le fil repris est décidé fil_humain, rejoint le dossier du fil de la même cliente, et rien ne part sur ce dernier', async () => {
    assert.deepEqual(p.manquements, []);
    assert.deepEqual((await h.sql`select motif from decisions where fil_id = ${FIL_B} order by id`).map((r) => r.motif), ['fil_humain'], 'B : repris par l\'équipe avant la lecture du n°');
    assert.deepEqual(m.envoyes.map((e) => e.filId).filter((f) => f === FIL_A), [], 'aucune réponse sur A : l\'équipe a déjà répondu à la cliente sur B');
    assert.deepEqual((await h.sql`select code_message, statut from envois where fil_id = ${FIL_A} and statut <> 'annule'`).map((r) => `${r.code_message}:${r.statut}`), [], 'aucun envoi vivant sur A');
    const dossiers = await dossiersDe(FIL_A, FIL_B);
    assert.equal(new Set(dossiers.map((x) => x.split(':')[1])).size, 1, `un seul dossier pour les deux fils : ${dossiers.join(' ')}`);
  });

  it('S4 n° cité : le fil repris qui cite seul la commande rejoint le dossier du fil de cette commande', async () => {
    const dossiers = await dossiersDe(FIL_E, FIL_F);
    assert.equal(new Set(dossiers.map((x) => x.split(':')[1])).size, 1, `un seul dossier pour les deux fils : ${dossiers.join(' ')}`);
  });

  it('S4 témoin : le fil repris d\'une AUTRE cliente, sans aucun n° connu, n\'est le frère de personne ; la réponse sur C part (aucun blocage à tort)', async () => {
    const dossiers = await dossiersDe(FIL_C, FIL_D);
    assert.equal(new Set(dossiers.map((x) => x.split(':')[1])).size, 2, `deux dossiers : ${dossiers.join(' ')}`);
    assert.deepEqual(m.envoyes.map((e) => e.filId).filter((f) => f === FIL_C), [FIL_C], 'T2 envoyée sur C');
  });
});

// RATTACHEMENT-CONVERSATION-1223 (demande 863) : la cliente écrit sans son n° dans une conversation reprise par l'équipe ; le seul n° est écrit plus haut, par elle ou
// par l'équipe. La demande n'avait aucune commande, et le ticket Futurlog ouvert par l'équipe pour cette commande n'y était jamais rattaché (store/tickets-portail.ts).
describe('rattachement d\'une conversation reprise au seul n° écrit dans le fil (vrai passage)', { skip: URL_BASE === undefined || !['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname) ? 'SAV_TEST_DATABASE_URL absente ou non locale' : false }, () => {
  let h: Awaited<ReturnType<typeof H4.baseDuHarnais>>;
  let p: ReturnType<typeof H4.phase>;
  const PLUS_HAUT = '5a5a00000000aa01', EQUIPE = '5a5b00000000bb01', DEUX = '5a5c00000000cc01', AUTRE = '5a5d00000000dd01', POSTAL = '5a5e00000000ee01', TIERS = '5a5f00000000ff01';
  const commandeDe = async (fil: string) => (await h.sql`select ds.commande from dossiers ds join dossiers_fils df on df.dossier_id = ds.id where df.fil_id = ${fil}`).map((r) => r.commande);
  before(async () => {
    h = await H4.baseDuHarnais(URL_BASE!);
    await h.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, tickets_portail, dossiers, dossiers_fils, parametres, campagnes, campagnes_cibles, journal_reglages restart identity cascade`;
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
    assert.deepEqual((await H4.toutAutomatique(h)).manquantes, []);
    const m = H4.monde(h, { permis: [] });
    const conversation = async (fil: string, cliente: string, id: string, textes: readonly ['cliente' | 'equipe', string][]) => {
      for (const [k, [qui, texte]] of textes.entries()) {
        m.ecrireMessage(fil, qui === 'cliente' ? H4.message({ id: `${id}${k}`, de: cliente, date: new Date(), texte }) : {
          ...H4.message({ id: `${id}${k}`, de: H4.BOITE, nom: 'SAV', date: new Date(), texte, entetes: { 'message-id': `<equipe-${id}${k}@exemple.test>` } }),
          labelIds: ['SENT'], a: [{ nom: '', adresse: cliente }],
        });
        await h.horloge.avancer(600_000);
      }
    };
    for (const [numero, cliente] of [['#29401', 'rc-un@exemple.test'], ['#29402', 'rc-deux@exemple.test'], ['#29403', 'rc-trois@exemple.test'], ['#29404', 'rc-trois@exemple.test'], ['#29407', 'rc-proprietaire@exemple.test']] as const) m.commandes.set(numero, H4.commande(numero, cliente));
    const relance = 'Bonjour, avez-vous des nouvelles de mon colis ?';
    await conversation(PLUS_HAUT, 'rc-un@exemple.test', 'rca', [['cliente', 'Bonjour, ma commande 29401 est indiquée livrée, je n\'ai rien reçu'], ['equipe', 'Bonjour, nous ouvrons une réclamation.'], ['cliente', relance]]);
    await conversation(EQUIPE, 'rc-deux@exemple.test', 'rcb', [['cliente', relance], ['equipe', 'Bonjour, nous regardons votre commande n° 29402.']]);
    await conversation(DEUX, 'rc-trois@exemple.test', 'rcc', [['cliente', 'Bonjour, mes commandes 29403 et 29404 ne sont pas arrivées'], ['equipe', 'Bonjour, nous regardons.'], ['cliente', relance]]);
    await conversation(AUTRE, 'rc-quatre@exemple.test', 'rcd', [['cliente', 'Bonjour, ma commande 29405 est arrivée abîmée'], ['equipe', 'Bonjour, nous regardons.'], ['cliente', 'Et ma commande 29406, où est-elle ?']]);
    await conversation(POSTAL, 'rc-cinq@exemple.test', 'rce', [['cliente', 'Bonjour, où est mon colis ?\n\nCamille Exemple\n12 rue des Essais\n29408 Ville'], ['equipe', 'Bonjour, nous regardons.'], ['cliente', relance]]);
    await conversation(TIERS, 'transporteur@exemple.test', 'rcf', [['equipe', 'Bonjour, où en est la commande n° 29407 ?'], ['cliente', 'Bonjour, nous cherchons encore ce colis.']]);
    p = H4.phase(h, m);
    await p.passer(11);
  });
  after(async () => {
    await h?.fermer();
  });

  it('le seul n° écrit plus haut, par la cliente ou par l\'équipe, est celui de la demande ; le ticket de l\'équipe la retrouve', async () => {
    assert.deepEqual(p.manquements, []);
    assert.deepEqual(await commandeDe(PLUS_HAUT), ['#29401']);
    assert.deepEqual(await commandeDe(EQUIPE), ['#29402']);
    const [d] = await h.sql`select dossier_id from dossiers_fils where fil_id = ${PLUS_HAUT}`;
    assert.deepEqual(await rattachementDuTicket(h.db, { ticket: '990001', commande: '#29401' }, new Date()), { dossierId: d!.dossier_id, ticketId: null });
    assert.deepEqual((await h.sql`select numero_retenu from decisions where fil_id = ${PLUS_HAUT}`).map((r) => r.numero_retenu), [null], 'la décision ne retient toujours aucun n°');
  });

  it('contre-exemples : deux n° dans le fil, aucune commande devinée ; un n° dans le dernier message l\'emporte sur celui d\'avant', async () => {
    assert.deepEqual(await commandeDe(DEUX), [null]);
    assert.deepEqual(await commandeDe(AUTRE), ['#29406']);
    assert.deepEqual(await commandeDe(POSTAL), [null], 'un code postal de signature n\'est pas une commande');
    assert.deepEqual(await commandeDe(TIERS), [null], 'la commande porte l\'adresse d\'une autre personne');
  });
});

// NUMERO-ECRIT-1224 (demandes 842 et 880) : une exception ne retient pas le n° écrit par la cliente à côté d'une pièce jointe ; sa demande restait sans commande, et la
// réponse préparée lui redemandait son n°. La commande n'est rattachée que si, relue dans Shopify, elle porte l'adresse de l'expéditrice authentifiée.
describe('rattachement d\'une exception au n° écrit par la cliente (vrai passage)', { skip: URL_BASE === undefined || !['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname) ? 'SAV_TEST_DATABASE_URL absente ou non locale' : false }, () => {
  let h: Awaited<ReturnType<typeof H4.baseDuHarnais>>;
  let p: ReturnType<typeof H4.phase>;
  let m: ReturnType<typeof H4.monde>;
  const PIECE = '5a6a00000000aa01', SECOND = '5a6b00000000bb01', AUTRE = '5a6c00000000cc01', DEUX = '5a6d00000000dd01', USURPE = '5a6e00000000ee01', INCONNU = '5a6f00000000ff01';
  const commandeDe = async (fil: string) => (await h.sql`select ds.commande from dossiers ds join dossiers_fils df on df.dossier_id = ds.id where df.fil_id = ${fil}`).map((r) => r.commande);
  before(async () => {
    h = await H4.baseDuHarnais(URL_BASE!);
    await h.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, tickets_portail, dossiers, dossiers_fils, parametres, campagnes, campagnes_cibles, journal_reglages restart identity cascade`;
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
    assert.deepEqual((await H4.toutAutomatique(h)).manquantes, []);
    m = H4.monde(h, { permis: [] });
    for (const [numero, cliente] of [['#29501', 'ne-un@exemple.test'], ['#29502', 'ne-proprietaire@exemple.test'], ['#29503', 'ne-trois@exemple.test'], ['#29504', 'ne-trois@exemple.test']] as const) m.commandes.set(numero, H4.commande(numero, cliente));
    const ecrire = (fil: string, cliente: string, id: string, texte: string, entetes: Record<string, string> = {}) => {
      m.classements.push({ texte, sortie: H4.classement({ intention: 'produit_defectueux', passages: [texte] }) });
      m.ecrireMessage(fil, H4.message({ id, de: cliente, date: new Date(), texte, piecesJointes: true, entetes }));
    };
    ecrire(PIECE, 'ne-un@exemple.test', 'nea1', 'Bonjour, un produit de ma commande 29501 présente un défaut, photos jointes.');
    ecrire(AUTRE, 'ne-deux@exemple.test', 'nec1', 'Bonjour, un produit de la commande 29502 présente un défaut, photos jointes.');
    ecrire(DEUX, 'ne-trois@exemple.test', 'ned1', 'Bonjour, ma commande 29503 et ma commande 29504 présentent un défaut, photos jointes.');
    ecrire(USURPE, 'ne-un@exemple.test', 'nee1', 'Bonjour, ma commande 29501 est abîmée, photos jointes.', { 'authentication-results': 'mx.google.com; dmarc=fail header.from=exemple.test' });
    ecrire(INCONNU, 'ne-cinq@exemple.test', 'nef1', 'Bonjour, ma commande 29599 présente un défaut, photos jointes.');
    p = H4.phase(h, m);
    await p.passer(11);
    ecrire(SECOND, 'ne-un@exemple.test', 'neb1', 'Bonjour, voici d\'autres photos du défaut de ma commande 29501.');
    await p.passer(11);
  });
  after(async () => {
    await h?.fermer();
  });

  it('la demande porte la commande écrite, la décision reste une exception sans n° retenu ; une seconde conversation rejoint la même demande', async () => {
    assert.deepEqual((await h.sql`select route, motif, numero_retenu, numeros_extraits from decisions where fil_id = ${PIECE}`).map((r) => [r.route, r.motif, r.numero_retenu, r.numeros_extraits]),
      [['exception', 'piece_jointe_inattendue', null, ['#29501']]]);
    assert.deepEqual(await commandeDe(PIECE), ['#29501']);
    const dossiers = await h.sql`select distinct dossier_id from dossiers_fils where fil_id in ${h.sql([PIECE, SECOND])}`;
    assert.equal(dossiers.length, 1, 'une seule demande pour la commande');
  });

  it('contre-exemples : commande d\'une autre personne, deux n°, expéditrice non authentifiée, n° inconnu : aucune commande', async () => {
    assert.deepEqual(await commandeDe(AUTRE), [null], 'la commande porte l\'adresse d\'une autre personne');
    assert.deepEqual(await commandeDe(DEUX), [null], 'deux n° : aucun choisi');
    assert.deepEqual(await commandeDe(USURPE), [null], 'une expéditrice non authentifiée ne rejoint pas la demande de la vraie cliente');
    assert.deepEqual(await commandeDe(INCONNU), [null], 'aucune commande de ce n°');
  });
});

// S4 reprise (S4-HUMAIN-SANS-NUMERO-DECISION, décision par délégation, docs/decisions-delegation.md) : un fil repris par l'équipe qui ne cite aucun n° et que la
// cliente ne relie à aucune commande (aucune, ou plusieurs) n'est rattaché à aucun dossier (store/dossiers.ts l'interdit). Mais l'équipe a déjà répondu à cette
// cliente : toute réponse automatique à la MÊME cliente (même demandeur), sur un autre fil, est retenue et rendue à l'équipe (`envoi_annule_reponse_equipe_autre_conversation`),
// tant que la réponse de l'équipe est dans la fenêtre de 60 jours des envois récents (FENETRE_JOURS). Vrai passage, vrai module d'écriture, faux Gmail et Shopify du harnais.

describe('lot S4 reprise : un fil repris sans n° retient les réponses automatiques de la même cliente (vrai passage)', { skip: URL_BASE === undefined || !['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname) ? 'SAV_TEST_DATABASE_URL absente ou non locale' : false }, () => {
  let h: Awaited<ReturnType<typeof H4.baseDuHarnais>>;
  let m: ReturnType<typeof H4.monde>;
  let p: ReturnType<typeof H4.phase>;
  const S_B = '5b7b00000000bb07', S_A = '5b7a00000000aa07', V_B = '5b6b00000000bb06', V_A = '5b6a00000000aa06', R_B = '5b1b00000000bb01', R_A = '5b1a00000000aa01', W_B = '5b2b00000000bb02', W_A = '5b2a00000000aa02', Z_B = '5b3b00000000bb03', Y_C = '5b4c00000000cc04', D_B = '5b8b00000000bb08', D_A = '5b8a00000000aa08';
  const CLIENTE_R = 's4r-un@exemple.test', CLIENTE_W = 's4r-deux@exemple.test', CLIENTE_Z = 's4r-trois@exemple.test', CLIENTE_Y = 's4r-quatre@exemple.test', CLIENTE_V = 's4r-six@exemple.test', CLIENTE_S = 's4r-sept@exemple.test', CLIENTE_D = 's4r-huit@exemple.test';
  const demande = (fil: string, cliente: string, id: string, numero: string, jours = 6) => {
    const texte = `Bonjour, où est ma commande ${numero} ? Merci`;
    H4.poser(m, {
      fil, cliente, id, texte, sortie: H4.classement({ intention: 'suivi_colis', numero, passages: [texte] }),
      commande: H4.commande(`#${numero}`, cliente), expedition: H4.expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - jours * H4.JOUR_MS) }),
    });
  };
  // Commande connue de la boutique fictive sans message de la cliente (un fil repris qui la cite n'a pas de classement).
  const commandeSeule = (cliente: string, numero: string) => {
    m.commandes.set(`#${numero}`, H4.commande(`#${numero}`, cliente));
    m.expeditions.push(H4.expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 6 * H4.JOUR_MS) }));
  };
  const repris = async (fil: string, cliente: string, id: string, texte = 'Je relance, je n\'ai toujours rien reçu, merci') => {
    m.ecrireMessage(fil, H4.message({ id: `${id}1`, de: cliente, date: new Date(), texte }));
    await h.horloge.avancer(3_600_000);
    m.ecrireMessage(fil, {
      ...H4.message({ id: `${id}2`, de: H4.BOITE, nom: 'SAV', date: new Date(), texte: 'Bonjour, nous regardons cela.', entetes: { 'message-id': `<equipe-${id}@exemple.test>` } }),
      labelIds: ['SENT'], a: [{ nom: '', adresse: cliente }],
    });
  };
  // Fil repris par un BROUILLON seul de l'équipe (DRAFT adressé à la cliente, jamais envoyé) : le brouillon est de la boîte SAV, donc de l'équipe (jobs/entree.ts, deLEquipe).
  const brouillonSeul = async (fil: string, cliente: string, id: string) => {
    m.ecrireMessage(fil, H4.message({ id: `${id}1`, de: cliente, date: new Date(), texte: 'Je relance, je n\'ai toujours rien reçu, merci' }));
    await h.horloge.avancer(3_600_000);
    m.ecrireMessage(fil, {
      ...H4.message({ id: `${id}2`, de: H4.BOITE, nom: 'SAV', date: new Date(), texte: 'Bonjour, nous regardons cela.', entetes: { 'message-id': `<brouillon-${id}@exemple.test>` } }),
      labelIds: ['DRAFT'], a: [{ nom: '', adresse: cliente }],
    });
  };
  const envoyes = (fil: string) => m.envoyes.map((e) => e.filId).filter((f) => f === fil);
  const vivants = async (fil: string) => (await h.sql`select code_message, statut from envois where fil_id = ${fil} and statut <> 'annule'`).map((r) => `${r.code_message}:${r.statut}`);
  const exceptions = async (fil: string) => (await h.sql`select motif from decisions where fil_id = ${fil} and route = 'exception' order by id`).map((r) => r.motif);
  before(async () => {
    h = await H4.baseDuHarnais(URL_BASE!);
    await h.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, parametres, campagnes, campagnes_cibles, journal_reglages restart identity cascade`;
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
    assert.deepEqual((await H4.toutAutomatique(h)).manquantes, []);
    m = H4.monde(h, { permis: ['envoyer', 'creerTicket'] });
    p = H4.phase(h, m);
    // Passage 1 : trois fils repris sans n° (cliente R, cliente W, cliente Z) ; aucune commande connue : aucun rattachement.
    await repris(R_B, CLIENTE_R, 's4rb');
    await repris(W_B, CLIENTE_W, 's4wb');
    await repris(Z_B, CLIENTE_Z, 's4zb');
    await brouillonSeul(D_B, CLIENTE_D, 's4db');
    // Cliente V : le fil repris cite la commande 29306, son autre fil la 29307.
    commandeSeule(CLIENTE_V, '29306');
    await repris(V_B, CLIENTE_V, 's4vb', 'Bonjour, ma commande 29306 n\'est toujours pas arrivée');
    await p.passer(11);
    // Passage 2, cliente S (corrections de la vague 5) : elle écrit sans n° sur S_B, l'équipe y répond, puis dix minutes plus tard elle écrit sur S_A (commande 29308).
    // Le passage rattache S_B au dossier de S_A (seul n° connu, lot S4) ; la réponse de l'équipe précède le message de S_A : la règle du dossier ne la compte pas.
    await repris(S_B, CLIENTE_S, 's4sb');
    await h.horloge.avancer(10 * 60_000);
    demande(S_A, CLIENTE_S, 's4sa1', '29308');
    // Passage 2 : la cliente R écrit sur un autre fil (commande 29301), et une autre cliente (Y), jamais reprise, sur la commande 29304.
    demande(R_A, CLIENTE_R, 's4ra1', '29301');
    demande(Y_C, CLIENTE_Y, 's4yc1', '29304');
    demande(V_A, CLIENTE_V, 's4va1', '29307');
    demande(D_A, CLIENTE_D, 's4da1', '29309');
    await p.passer(11);
  });
  after(async () => {
    await h?.fermer();
  });

  it('S4 reprise retenue : la cliente R a été reprise sans n°, sa réponse automatique sur un autre fil est retenue, avec le motif propre', async () => {
    assert.deepEqual(p.manquements, []);
    assert.deepEqual((await h.sql`select motif from decisions where fil_id = ${R_B} and motif = 'fil_humain'`).length, 1, 'R_B repris par l\'équipe');
    assert.deepEqual(envoyes(R_A), [], 'rien ne part sur R_A : l\'équipe a déjà répondu à cette cliente');
    assert.deepEqual(await vivants(R_A), [], 'aucun envoi vivant sur R_A');
    assert.deepEqual((await h.sql`select code_message, statut, detail from envois where fil_id = ${R_A}`).map((r) => `${r.code_message}:${r.statut}:${r.detail}`), ['T2:annule:reponse_equipe_autre_conversation'], 'ligne annulée, motif propre');
    // T2 de cette route est née avec un ticket F1 (colis immobile) : l'exception rendue à l'équipe est celle des lignes à ticket (e-mail à faire, urgente).
    assert.deepEqual(await exceptions(R_A), ['ticket_ouvert_email_a_faire'], 'rendue à l\'équipe');
    assert.deepEqual((await h.sql`select count(*)::int as n from dossiers_fils where fil_id in (${R_A}, ${R_B}) group by dossier_id having count(*) > 1`).length, 0, 'aucun rattachement sur le seul demandeur');
  });

  it('S4 reprise rattachée : le fil repris sans n° rejoint le dossier de l\'autre fil de la cliente, la réponse de l\'équipe précède son message : la réponse automatique est quand même retenue', async () => {
    assert.deepEqual((await h.sql`select motif from decisions where fil_id = ${S_B} and motif = 'fil_humain'`).length, 1, 'S_B repris par l\'équipe');
    const dossiers = await h.sql`select fil_id, dossier_id from dossiers_fils where fil_id in (${S_A}, ${S_B})`;
    assert.equal(new Set(dossiers.map((r) => r.dossier_id)).size, 1, 'S_A et S_B dans le même dossier');
    assert.equal(dossiers.length, 2);
    assert.deepEqual(envoyes(S_A), [], 'rien ne part sur S_A : l\'équipe a déjà répondu à cette cliente');
    assert.deepEqual(await vivants(S_A), [], 'aucun envoi vivant sur S_A');
    assert.deepEqual((await h.sql`select code_message, statut, detail from envois where fil_id = ${S_A}`).map((r) => `${r.code_message}:${r.statut}:${r.detail}`), ['T2:annule:reponse_equipe_autre_conversation']);
  });

  // S4-REPRISE-BROUILLON-SEUL-NON-PROUVE : un fil dont l'équipe n'a laissé qu'un brouillon est bien décidé `fil_humain` sans n° (le brouillon est de la boîte SAV),
  // donc atteignable ; la réponse automatique de la même cliente sur un autre fil est retenue (motif existant du brouillon de l'équipe, comme sur un fil du dossier).
  it('S4 reprise brouillon seul : le fil au brouillon de l\'équipe est décidé fil_humain, la réponse automatique de la même cliente sur un autre fil est retenue (motif du brouillon)', async () => {
    assert.deepEqual((await h.sql`select motif from decisions where fil_id = ${D_B} and motif = 'fil_humain'`).length, 1, 'D_B repris par un brouillon seul');
    assert.deepEqual(envoyes(D_B), [], 'rien ne part sur D_B');
    assert.deepEqual(envoyes(D_A), [], 'rien ne part sur D_A : l\'équipe prépare déjà une réponse à cette cliente');
    assert.deepEqual(await vivants(D_A), []);
    assert.deepEqual((await h.sql`select code_message, statut, detail from envois where fil_id = ${D_A}`).map((r) => `${r.code_message}:${r.statut}:${r.detail}`), ['T2:annule:brouillon_equipe_autre_fil']);
    assert.deepEqual(await exceptions(D_A), ['ticket_ouvert_email_a_faire'], 'rendue à l\'équipe');
  });

  it('S4 reprise témoin : une AUTRE cliente (jamais reprise) n\'est pas retenue, bien que d\'autres fils repris existent ; la réponse part', async () => {
    assert.deepEqual(envoyes(Y_C), [Y_C], 'T2 envoyée sur Y_C');
    assert.deepEqual(await exceptions(Y_C), []);
  });

  it('S4 reprise témoin du n° cité : le fil repris cite une autre commande de la cliente : il n\'entre pas dans cette règle, la réponse sur l\'autre commande part', async () => {
    assert.deepEqual(envoyes(V_A), [V_A], 'T2 envoyée sur V_A');
    assert.deepEqual(await exceptions(V_A), []);
  });

  it('S4 reprise hors fenêtre : la reprise date de plus de 60 jours, la réponse automatique de la même cliente part', async () => {
    await h.horloge.avancer(61 * H4.JOUR_MS);
    demande(W_A, CLIENTE_W, 's4wa1', '29302');
    await p.passer(11);
    assert.deepEqual(envoyes(W_A), [W_A], 'T2 envoyée : la reprise est hors fenêtre');
    assert.deepEqual(await exceptions(W_A), []);
  });
});

// ADRESSE-BROWX-CABLAGE : un formulaire dont le Reply-To est une adresse Brow.X (la boîte ou son domaine) est le seul message qu'une adresse Brow.X puisse mettre
// dans l'unité (un e-mail libre de cette adresse est un message de l'équipe : jobs/entree.ts, deLEquipe). Il sort en exception `adresse_brow_x_reprise_humaine`
// (R11 b, étape 2 du routeur, avant le n° retenu) : comme `fil_humain`, sa décision n'a aucun n° ; le rattachement lui en donne un (MOTIFS_EQUIPE).
// Preuve par le vrai passage. Limite nommée : le Reply-To n'est lu ni par freres-gmail ni par le message SENT ; ce motif ne retient donc aucune réponse
// automatique d'un autre fil (personne n'a répondu à la cliente), il rejoint seulement le dossier.
describe('lot adressebrowx : un formulaire au Reply-To Brow.X sort en reprise humaine, sans réponse, et rejoint le dossier de sa commande (vrai passage)', { skip: URL_BASE === undefined || !['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname) ? 'SAV_TEST_DATABASE_URL absente ou non locale' : false }, () => {
  let h: Awaited<ReturnType<typeof H4.baseDuHarnais>>;
  let m: ReturnType<typeof H4.monde>;
  let p: ReturnType<typeof H4.phase>;
  const FIL_A = '5b4a00000000aa01', FIL_B = '5b4b00000000bb01', FIL_C = '5b4c00000000cc01', FIL_D = '5b4d00000000dd01';
  const EQUIPE = 'commercial@browx.example'; // une adresse du domaine de la boîte, pas la boîte : le chemin par le domaine
  const CLIENTE_A = 'adresse-un@exemple.test';
  before(async () => {
    h = await H4.baseDuHarnais(URL_BASE!);
    await h.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, dossiers, dossiers_fils, parametres, campagnes, campagnes_cibles, journal_reglages restart identity cascade`;
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
    assert.deepEqual((await H4.toutAutomatique(h)).manquantes, []);
    m = H4.monde(h, { permis: ['envoyer', 'creerTicket'] });
    const poserFil = (fil: string, cliente: string, id: string, numero: string) => {
      const texte = `Bonjour, où est ma commande ${numero} ? Merci`;
      H4.poser(m, {
        fil, cliente, id, texte, sortie: H4.classement({ intention: 'suivi_colis', numero, passages: [texte] }),
        commande: H4.commande(`#${numero}`, cliente), expedition: H4.expedition(`#${numero}`, 40, { expedieLe: new Date(Date.now() - 6 * H4.JOUR_MS) }),
      });
    };
    // A : une vraie cliente, commande 29303 (une autre que B : un n° cité par deux fils du passage est déjà un cas enregistré, R11 f, jobs/passage.ts). B : formulaire Brow.X citant la même commande. C : formulaire Brow.X sans n°. D : témoin, formulaire d'une vraie cliente.
    poserFil(FIL_A, CLIENTE_A, 'ab1', '29303');
    const texteB = 'Bonjour, où est ma commande 29301 ? Merci';
    m.classements.push({ texte: texteB, sortie: H4.classement({ intention: 'suivi_colis', numero: '29301', passages: [texteB] }) });
    m.ecrireMessage(FIL_B, H4.formulaire({ id: 'ab2', cliente: EQUIPE, date: new Date(), categorie: 'Livraison / Suivi de colis', texte: texteB, commande: '29301' }));
    const texteC = 'Test du formulaire, merci';
    m.classements.push({ texte: texteC, sortie: H4.classement({ intention: 'suivi_colis', numero: null, passages: [texteC] }) });
    m.ecrireMessage(FIL_C, H4.formulaire({ id: 'ab3', cliente: EQUIPE, date: new Date(), categorie: 'Livraison / Suivi de colis', texte: texteC }));
    const texteD = 'Bonjour, où est ma commande 29302 ? Merci';
    m.commandes.set('#29302', H4.commande('#29302', 'adresse-deux@exemple.test'));
    m.expeditions.push(H4.expedition('#29302', 40, { expedieLe: new Date(Date.now() - 6 * H4.JOUR_MS) }));
    m.classements.push({ texte: texteD, sortie: H4.classement({ intention: 'suivi_colis', numero: '29302', passages: [texteD] }) });
    m.ecrireMessage(FIL_D, H4.formulaire({ id: 'ab4', cliente: 'adresse-deux@exemple.test', date: new Date(), categorie: 'Livraison / Suivi de colis', texte: texteD, commande: '29302' }));
    p = H4.phase(h, m);
    await p.passer(11);
  });
  after(async () => {
    await h?.fermer();
  });
  const dossier = async (fil: string) => (await h.sql`select dossier_id from dossiers_fils where fil_id = ${fil}`).map((r) => String(r.dossier_id));

  it('preuve 1, motif atteint : les deux formulaires Brow.X sont décidés adresse_brow_x_reprise_humaine (exception, R11 b), le formulaire d\'une cliente ne l\'est pas', async () => {
    assert.deepEqual(p.manquements, []);
    for (const f of [FIL_B, FIL_C]) {
      assert.deepEqual((await h.sql`select route, motif, regle from decisions where fil_id = ${f} order by id`).map((r) => `${r.route}:${r.motif}:${r.regle}`), ['exception:adresse_brow_x_reprise_humaine:R11 b'], f);
    }
    assert.notEqual((await h.sql`select motif from decisions where fil_id = ${FIL_D} order by id`)[0]?.motif, 'adresse_brow_x_reprise_humaine');
  });

  it('preuve 2, rien ne part : aucun envoi sur les fils Brow.X, aucun envoi vers une adresse Brow.X ; la cliente de A et celle de D reçoivent leur réponse (aucun blocage à tort)', async () => {
    assert.deepEqual(m.envoyes.map((e) => e.filId).filter((f) => f === FIL_B || f === FIL_C), []);
    assert.equal((await h.sql`select id from envois where fil_id in ${h.sql([FIL_B, FIL_C])} and statut <> 'annule'`).length, 0);
    assert.deepEqual(m.envoyes.filter((e) => e.destinataire.endsWith('@browx.example')), []);
    assert.deepEqual(m.envoyes.map((e) => e.filId).filter((f) => f === FIL_A || f === FIL_D).sort(), [FIL_A, FIL_D]);
  });

  it('preuve 3, fil frère : le formulaire Brow.X qui cite seul la commande porte ce n° (dossier de la commande) et celui qui n\'en cite aucun le rejoint (même demandeur, seul n° connu) ; le fil de la cliente reste à part', async () => {
    assert.deepEqual((await h.sql`select d.commande from dossiers d inner join dossiers_fils f on f.dossier_id = d.id where f.fil_id = ${FIL_B}`).map((r) => r.commande), ['#29301'], 'B : n° de rattachement écrit au dossier');
    assert.deepEqual(await dossier(FIL_C), await dossier(FIL_B), 'C rejoint le dossier de B');
    assert.notDeepEqual(await dossier(FIL_A), await dossier(FIL_B), 'A : une autre cliente, un autre dossier (jamais de rattachement sur un n° seul)');
  });
});

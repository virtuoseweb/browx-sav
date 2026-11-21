// Validation humaine avant F2 ou F3 (migration 0038, store/validations.ts).
//  1. Fonctions pures (toujours jouées) : saisie de l'équipe (champs fermés, formats), pièces retenues (1 à 3, formats admis, noms générés).
//  2. Base réelle jetable (VALIDATIONS_TEST_DATABASE_URL ; ignorée sans elle) : migration 0038, réservation unique par (dossier, code), annulation,
//     reprise après annulation, refus quand un ticket existe, lecture par le fil et par le dossier, contraintes SQL (clé absente comprise).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { DOSSIER_MIGRATIONS } from './migrer.ts';
import { ficheDeDecision, nomGenere, validerPieces, validerSaisie } from './validations.ts';
import type { LigneValidation, PieceValidee } from './validations.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const MAINTENANT = new Date('2026-11-17T10:00:00Z');
const F2 = { sku: 'LL1274980', quantite: '1', produit_et_quantite_commandes: '1 × Teinte brune', produit_et_quantite_recus: '1 × Teinte blonde' };
const piece = (rang: number, p: Partial<PieceValidee> = {}): PieceValidee => ({ message: 'm1', partie: String(rang), rang, fichier: nomGenere(rang, 'jpeg'), format: 'jpeg', taille: 1000, ...p });

describe('saisie de l\'équipe : champs fermés, rien de deviné', () => {
  it('F2 : les quatre champs, espaces repliés ; SKU et quantité au format ; champ en trop, vide ou manquant refusé', () => {
    assert.deepEqual(validerSaisie('F2', { ...F2, produit_et_quantite_recus: '  1 ×  Teinte blonde ' }, MAINTENANT), { ok: true, variables: F2 });
    assert.deepEqual(validerSaisie('F2', { ...F2, sku: 'LL 12' }, MAINTENANT), { ok: false, champ: 'sku' });
    assert.deepEqual(validerSaisie('F2', { ...F2, quantite: '0' }, MAINTENANT), { ok: false, champ: 'quantite' });
    assert.deepEqual(validerSaisie('F2', { ...F2, quantite: '12345' }, MAINTENANT), { ok: false, champ: 'quantite' });
    assert.deepEqual(validerSaisie('F2', { ...F2, message_client: 'x' }, MAINTENANT), { ok: false, champ: 'message_client' });
    const { produit_et_quantite_recus: _, ...sansRecus } = F2;
    assert.deepEqual(validerSaisie('F2', sansRecus, MAINTENANT), { ok: false, champ: 'produit_et_quantite_recus' });
    assert.deepEqual(validerSaisie('F2', { ...F2, produit_et_quantite_commandes: 'x'.repeat(201) }, MAINTENANT), { ok: false, champ: 'produit_et_quantite_commandes' });
    assert.deepEqual(validerSaisie('F2', { ...F2, produit_et_quantite_commandes: 'a‮b' }, MAINTENANT), { ok: false, champ: 'produit_et_quantite_commandes' });
  });

  it('F3 : date réelle, jamais future, écrite JJ/MM/AAAA ; signature dans la liste fermée', () => {
    assert.deepEqual(validerSaisie('F3', { date_livraison: '2026-11-12', signature_livraison: 'sans signature' }, MAINTENANT),
      { ok: true, variables: { date_livraison: '12/11/2026', signature_livraison: 'sans signature' } });
    for (const date of ['2026-02-30', '2026-11-18', '12/11/2026', '2026-13-01', '']) {
      assert.deepEqual(validerSaisie('F3', { date_livraison: date, signature_livraison: 'avec signature' }, MAINTENANT), { ok: false, champ: 'date_livraison' }, date);
    }
    assert.deepEqual(validerSaisie('F3', { date_livraison: '2026-11-12', signature_livraison: 'oui' }, MAINTENANT), { ok: false, champ: 'signature_livraison' });
    assert.deepEqual(validerSaisie('F3', { date_livraison: '2026-11-12', signature_livraison: 'avec signature', sku: 'x' }, MAINTENANT), { ok: false, champ: 'sku' });
  });

  it('pièces : 1 à 3, rangs dans l\'ordre, format admis, 5 Mo au plus, nom généré, jamais deux fois la même', () => {
    assert.equal(validerPieces([piece(1), piece(2, { format: 'pdf', fichier: 'piece-2.pdf' }), piece(3, { format: 'png', fichier: 'piece-3.png' })]), null);
    assert.equal(validerPieces([]), 'aucune_piece');
    assert.equal(validerPieces([piece(1), piece(2), piece(3), piece(4)]), 'trop_de_pieces');
    assert.equal(validerPieces([piece(2)]), 'piece_invalide', 'rang hors ordre');
    assert.equal(validerPieces([piece(1, { fichier: 'IMG_0001.jpg' })]), 'piece_invalide', 'nom de la cliente');
    assert.equal(validerPieces([piece(1, { format: 'webp' as never, fichier: 'piece-1.webp' })]), 'piece_invalide', 'webp');
    assert.equal(validerPieces([piece(1, { taille: 5 * 1024 * 1024 + 1 })]), 'piece_invalide', 'trop lourde');
    assert.equal(validerPieces([piece(1, { partie: '../x' })]), 'piece_invalide');
    assert.equal(validerPieces([piece(1), piece(2, { partie: '1' })]), 'piece_en_double');
  });

  it('fiche : seulement après les pièces rattachées sur flux_3 (F2) ou flux_4 (F3), avec un n° retenu ; rien d\'autre ne l\'ouvre', () => {
    const d = { route: 'flux_3', motif: 'pieces_rattachees', actions: ['rattachement_pieces', 'fiche_validation_humaine'], messageGmail: 'm2', numeroRetenu: '#15400' };
    assert.deepEqual(ficheDeDecision(d), { code: 'F2', messageVu: 'm2', commande: '#15400' });
    assert.deepEqual(ficheDeDecision({ ...d, route: 'flux_4' }), { code: 'F3', messageVu: 'm2', commande: '#15400' });
    for (const [nom, x] of [['flux_2', { route: 'flux_2' }], ['autre motif', { motif: 'photos_produit_recues' }], ['sans l\'action', { actions: ['rattachement_pieces'] }],
      ['sans n°', { numeroRetenu: null }], ['n° mal formé', { numeroRetenu: '15400' }], ['exception', { route: 'exception' }]] as const) {
      assert.equal(ficheDeDecision({ ...d, ...x }), null, nom);
    }
    assert.equal(ficheDeDecision(null), null);
    // Après une annulation : la dernière décision est la validation elle-même, sur le même message ; la fiche se rouvre, jamais sur une autre route.
    assert.deepEqual(ficheDeDecision({ ...d, motif: 'dossier_valide_f2_t5', actions: ['F2'] }), { code: 'F2', messageVu: 'm2', commande: '#15400' });
    assert.deepEqual(ficheDeDecision({ ...d, route: 'flux_4', motif: 'dossier_valide_f3_t8', actions: ['F3'] }), { code: 'F3', messageVu: 'm2', commande: '#15400' });
    assert.equal(ficheDeDecision({ ...d, route: 'flux_4', motif: 'dossier_valide_f2_t5', actions: ['F2'] }), null);
  });

  it('0038 : une table neuve, rien d\'autre ; aucune colonne de texte de la cliente', () => {
    const sql = readFileSync(`${DOSSIER_MIGRATIONS}0038_validations_dossier.sql`, 'utf8');
    assert.doesNotMatch(sql, /\b(DROP|RENAME)\b|ALTER TABLE "(?!validations_dossier)/);
    const colonnes = [...sql.matchAll(/^\t"(\w+)" /gm)].map((m) => m[1]);
    assert.deepEqual(colonnes, ['id', 'dossier_id', 'fil_id', 'code_action', 'commande', 'auteur', 'message_vu', 'message_cite', 'variables', 'pieces', 'statut', 'annule_par', 'cree_le', 'annule_le']);
  });
});

const URL_BASE = process.env.VALIDATIONS_TEST_DATABASE_URL;
describe('validations sur Postgres réel jetable', { skip: URL_BASE === undefined ? 'VALIDATIONS_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<(typeof import('./db.ts'))['ouvrir']>;
  let store: typeof import('./validations.ts');
  let passageId = 0;
  let decisionId = 0;
  const ligne = (p: Partial<LigneValidation> = {}): LigneValidation => ({
    dossierId: 1, filId: 'f1', codeAction: 'F2', commande: '#15400', auteur: 'membre@exemple.test', messageVu: 'm2', messageCite: 'm1',
    variables: F2, pieces: [piece(1)], ...p,
  });

  before(async () => {
    const { ouvrir } = await import('./db.ts');
    const { appliquerMigrations } = await import('./migrer.ts');
    store = await import('./validations.ts');
    base = ouvrir(URL_BASE!);
    await appliquerMigrations(base.db);
    await base.sql`insert into fils (id) values ('f1'), ('f2'), ('f3')`;
    await base.sql`insert into dossiers (id) overriding system value values (1), (2), (3)`;
    passageId = (await base.sql`insert into passages (mode) values ('envoi') returning id`)[0]!.id as number;
    decisionId = (await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente)
      values (${passageId}, 'f2', 'm9', 'v', 'flux_4', 'flux_4', '["F3"]'::jsonb, 'dossier_valide_f3_t8', 'x', false) returning id`)[0]!.id as number;
  });
  after(async () => {
    await base?.fermer();
  });

  it('une validation par (dossier, code) : le second clic ne crée rien ; une autre validation du dossier est refusée', async () => {
    const a = await store.reserverValidation(base.db, ligne());
    assert.equal(a.ok, true);
    assert.deepEqual(await store.reserverValidation(base.db, ligne({ auteur: 'autre@exemple.test' })), { ok: false, code: 'deja_validee' });
    assert.deepEqual(await store.reserverValidation(base.db, ligne({ codeAction: 'F3', messageCite: null, variables: { date_livraison: '12/11/2026', signature_livraison: 'sans signature' } })),
      { ok: false, code: 'autre_validation' });
    const lue = await store.validationDuFil(base.db, 'f1');
    assert.deepEqual({ ...lue, creeLe: undefined }, { ...ligne(), id: a.ok ? a.id : -1, creeLe: undefined, dejaTicket: false });
    assert.equal((await base.sql`select count(*)::int as n from validations_dossier`)[0]!.n, 1);
  });

  it('annulation : ligne `annulee` et qui ; plus lue par le fil ; refaite ensuite sur la même ligne, remise à neuf', async () => {
    const lue = await store.validationDuFil(base.db, 'f1');
    assert.deepEqual(await store.requeteAnnulerValidation(base.db, { id: lue!.id, dossierId: 2, auteur: 'membre@exemple.test' }), [], 'un autre dossier n\'annule rien');
    assert.deepEqual(await store.requeteAnnulerValidation(base.db, { id: lue!.id, dossierId: 1, auteur: 'membre@exemple.test' }), [{ id: lue!.id }]);
    assert.equal(await store.validationDuFil(base.db, 'f1'), null);
    assert.deepEqual(await store.requeteAnnulerValidation(base.db, { id: lue!.id, dossierId: 1, auteur: 'membre@exemple.test' }), [], 'déjà annulée');
    const r = await store.reserverValidation(base.db, ligne({ auteur: 'cindy@exemple.test' }));
    assert.deepEqual(r, { ok: true, id: lue!.id });
    const [l] = await base.sql`select statut, auteur, annule_par, annule_le from validations_dossier where id = ${lue!.id}`;
    assert.deepEqual(l, { statut: 'validee', auteur: 'cindy@exemple.test', annule_par: null, annule_le: null });
  });

  it('ticket (commande, code) hors echec : validation refusée, lue « déjà ticket », annulation refusée ; un ticket en echec ne compte pas', async () => {
    const v = await store.reserverValidation(base.db, ligne({ dossierId: 2, filId: 'f2', codeAction: 'F3', commande: '#15401', messageCite: null, variables: { date_livraison: '12/11/2026', signature_livraison: 'sans signature' } }));
    assert.equal(v.ok, true);
    const [t] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut) values (${passageId}, ${decisionId}, '#15401', 'F3', 'echec') returning id`;
    assert.equal((await store.validationDuFil(base.db, 'f2'))!.dejaTicket, false, 'echec : rien de créé');
    for (const statut of ['prevu', 'cree', 'ambigu']) {
      await base.sql`update tickets set statut = ${statut} where id = ${t!.id}`;
      assert.equal((await store.validationDuFil(base.db, 'f2'))!.dejaTicket, true, statut);
      assert.deepEqual(await store.requeteAnnulerValidation(base.db, { id: v.ok ? v.id : -1, dossierId: 2, auteur: 'x@exemple.test' }), [], `annulation refusée : ${statut}`);
    }
    assert.deepEqual(await store.reserverValidation(base.db, ligne({ dossierId: 3, filId: 'f3', codeAction: 'F3', commande: '#15401', messageCite: null, variables: { date_livraison: '12/11/2026', signature_livraison: 'sans signature' } })),
      { ok: false, code: 'ticket_existant' });
    await base.sql`update tickets set statut = 'cree', ticket_futurlog = '106700' where id = ${t!.id}`;
    const fiche = await store.validationsDuDossier(base.db, 2);
    assert.deepEqual(fiche.map((x) => [x.codeAction, x.commande, x.statut, x.pieces, x.ticket]), [['F3', '#15401', 'validee', 1, { statut: 'cree', numero: '106700' }]]);
    assert.deepEqual((await store.validationsDuDossier(base.db, 1)).map((x) => x.ticket), [null], 'sans ticket : null');
  });

  it('fiche : dernière décision du routeur du fil dans le dossier, lignes de l\'exécuteur ignorées', async () => {
    const decider = async (fil: string, dossier: number, message: string, motif: string) => base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur,
      route, route_aujourdhui, actions, motif, regle, urgente, numero_retenu, dossier_id)
      values (${passageId}, ${fil}, ${message}, 'v', 'flux_3', 'flux_3', '["rattachement_pieces","fiche_validation_humaine"]'::jsonb, ${motif}, 'R2.2', false, '#15401', ${dossier})`;
    assert.equal(await store.derniereDecisionDuFil(base.db, 3, 'f3'), null);
    await decider('f3', 3, 'm5', 'pieces_rattachees');
    await decider('f3', 3, 'ticket:F2:9', 'ticket_ouvert');
    await decider('f3', 2, 'm6', 'autre');
    assert.deepEqual(store.ficheDeDecision(await store.derniereDecisionDuFil(base.db, 3, 'f3')), { code: 'F2', messageVu: 'm5', commande: '#15401' });
    await decider('f3', 3, 'm7', 'cloture_formule');
    assert.equal(store.ficheDeDecision(await store.derniereDecisionDuFil(base.db, 3, 'f3')), null);
  });

  it('contraintes : champ en trop ou manquant, valeur non textuelle, pièces 0 ou 4, F2 sans message cité, F3 avec, commande mal formée, code F1', async () => {
    const refuse = async (nom: string, p: Partial<LigneValidation>, contrainte: RegExp) => {
      await assert.rejects(store.requeteReserverValidation(base.db, ligne({ dossierId: 3, filId: 'f3', ...p })), (e: unknown) => {
        const texte = `${(e as { cause?: { constraint_name?: string } }).cause?.constraint_name ?? ''} ${(e as Error).message}`;
        return contrainte.test(texte);
      }, nom);
    };
    await refuse('champ en trop', { variables: { ...F2, message_client: 'x' } }, /validations_dossier_variables/);
    const { sku: _, ...sansSku } = F2;
    await refuse('clé absente', { variables: sansSku }, /validations_dossier_variables/);
    await refuse('valeur non textuelle', { variables: { ...F2, quantite: 1 as never } }, /validations_dossier_variables/);
    await refuse('champs de F3 pour F2', { variables: { date_livraison: '12/11/2026', signature_livraison: 'sans signature' } }, /validations_dossier_variables/);
    await refuse('aucune pièce', { pieces: [] }, /validations_dossier_pieces/);
    await refuse('quatre pièces', { pieces: [piece(1), piece(2), piece(3), piece(4)] }, /validations_dossier_pieces/);
    await refuse('F2 sans message cité', { messageCite: null }, /validations_dossier_message_cite/);
    await refuse('F3 avec message cité', { codeAction: 'F3', variables: { date_livraison: '12/11/2026', signature_livraison: 'sans signature' } }, /validations_dossier_message_cite/);
    await refuse('commande', { commande: '15400' }, /validations_dossier_commande/);
    await refuse('code F1', { codeAction: 'F1' as never, messageCite: null }, /validations_dossier_code_action/);
    assert.equal((await base.sql`select count(*)::int as n from validations_dossier where dossier_id = 3`)[0]!.n, 0);
  });
});

// Revue adverse du lot F2 et F3 (2026-11-17), sondes SUSPECT-1 et SUSPECT-2 devenues tests : l'équipe annule la validation, la refait avec d'autres
// valeurs ou prend la main PENDANT que le module d'écriture relit le fil et télécharge les pièces. Chemin réel : vrai module d'écriture
// (creerEcriture, planification), vrai dépôt (depotReel), vraies fonctions de l'application (annulerValidation, prendreLaMain), base jetable ;
// seuls Gmail et Futurlog sont des doubles (aucun réseau). Le geste de l'équipe est joué dans le faux téléchargement de la pièce : aucune
// transaction du module n'est ouverte à ce moment, l'ordre est déterministe. Attendu : exactement le résultat du témoin « geste avant le passage ».
describe('ticket F2 sous garde : validation et fil relus dans la réservation (Postgres réel jetable)', { skip: URL_BASE === undefined ? 'VALIDATIONS_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  const FIL = 'abcdef0123456789';
  const BOITE = 'sav@boite.test';
  const CLIENTE = 'cliente@exemple.test';
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
  const HORLOGE = new Date('2026-11-10T10:00:00Z'); // mardi 11 h à Paris
  let base: ReturnType<(typeof import('./db.ts'))['ouvrir']>;
  let db: typeof import('./db.ts');
  let store: typeof import('./validations.ts');
  let actions: typeof import('../jobs/actions.ts');
  let reglages: typeof import('./reglages.ts');

  before(async () => {
    db = await import('./db.ts');
    store = await import('./validations.ts');
    actions = await import('../jobs/actions.ts');
    reglages = await import('./reglages.ts');
    base = db.ouvrir(URL_BASE!);
  });
  after(async () => {
    await base?.fermer();
  });

  // Décor : dossier #15400, fil validé, décision VALIDE_HUMAIN du passage `fil` (F2 puis T5), validation de l'équipe, réglages du flux 3 ouverts.
  async function decor(code: 'F2' | 'F3' = 'F2') {
    const sql = base.sql;
    await sql`truncate passages, fils, decisions, envois, tickets, dossiers, dossiers_fils, parametres, validations_dossier, journal_reglages restart identity cascade`;
    await sql`insert into parametres (cle, valeur) values ('envoi_actif', 'oui'), ('mode_flux_3', 'envoi'), ('mode_flux_4', 'envoi')`;
    const [p] = await sql`insert into passages (mode) values ('envoi') returning id`;
    const route = code === 'F2' ? 'flux_3' : 'flux_4';
    const [d] = await sql`insert into dossiers (flux, commande) values (${route}, '#15400') returning id`;
    await sql`insert into fils (id, etat, dernier_message) values (${FIL}, 'VALIDE_HUMAIN', 'm2')`;
    await sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${FIL})`;
    const [dec] = await sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id)
      values (${p!.id}, ${FIL}, 'm2', 'v', ${route}, ${route}, ${JSON.stringify([code])}::jsonb, ${code === 'F2' ? 'dossier_valide_f2_t5' : 'dossier_valide_f3_t8'}, 'R11 c', false,
        ${code === 'F2' ? 'T5' : null}, ${d!.id}) returning id`;
    const v = await store.reserverValidation(base.db, {
      dossierId: d!.id as number, filId: FIL, codeAction: code, commande: '#15400', auteur: 'membre@exemple.test', messageVu: 'm2',
      messageCite: code === 'F2' ? 'm1' : null, variables: code === 'F2' ? F2 : { date_livraison: '05/11/2026', signature_livraison: 'sans signature' },
      pieces: [{ message: 'm2', partie: '2', rang: 1, fichier: 'piece-1.jpg', format: 'jpeg', taille: JPEG.byteLength }],
    });
    assert.equal(v.ok, true);
    return { code, passageId: p!.id as number, dossierId: d!.id as number, decisionId: dec!.id as number, validationId: v.ok ? v.id : -1 };
  }

  const fil = () => ({ id: FIL, messages: [
    { id: 'm1', labelIds: [], date: Date.parse('2026-11-09T08:00:00Z'), entetes: { 'message-id': '<m1@exemple.test>' }, de: { nom: 'Cliente', adresse: CLIENTE }, repondreA: null, a: [],
      objet: 'Erreur', texte: 'J\'ai reçu la mauvaise teinte.', piecesJointes: false },
    { id: 'm2', labelIds: [], date: Date.parse('2026-11-09T09:00:00Z'), entetes: { 'message-id': '<m2@exemple.test>' }, de: { nom: 'Cliente', adresse: CLIENTE }, repondreA: null, a: [],
      objet: 'Erreur', texte: 'Voici les photos', piecesJointes: true,
      pieces: [{ cle: '2', nom: 'IMG_0001.jpeg', type: 'image/jpeg', taille: JPEG.byteLength, attachmentId: 'a1', enLigne: false, emailJoint: false }] },
  ] });

  let ecriture: ReturnType<(typeof import('../jobs/actions.ts'))['creerEcriture']> | null = null; // le dernier module créé (exécution des envois dus)
  const etatBase = async () => ({
    tickets: (await base.sql`select code_action, statut from tickets order by id`).map((r) => `${r.code_action}:${r.statut}`),
    envois: (await base.sql`select code_message, statut from envois order by id`).map((r) => `${r.code_message}:${r.statut}`),
    exceptions: (await base.sql`select motif, urgente from decisions where route = 'exception' order by id`).map((r) => `${r.motif}${r.urgente ? ':urgente' : ''}`),
  });
  // Le module d'écriture réel sur la base ; `pendant` : geste de l'équipe joué pendant le téléchargement de la pièce ; `pendantTicket` : pendant l'appel Futurlog.
  // `shopify` : faits relus dans Shopify juste avant le ticket (revue adverse du 2026-11-17, tour 2) ; par défaut, commande saine.
  const SAINE = { prenom: null, creeeLe: null, annulee: false, remboursement: false, retourExistant: false, articleRembourse: false, statutExpedition: 'FULFILLED' };
  async function planifier(
    d: Awaited<ReturnType<typeof decor>>, pendant: () => Promise<unknown> = async () => {}, pendantTicket: () => Promise<unknown> = async () => {},
    shopify: Partial<typeof SAINE> | null = {},
  ) {
    const crees: unknown[] = [];
    const e = actions.creerEcriture({
      depot: actions.depotReel(base.db, d.passageId, 'v'), boite: BOITE, plafond: 60, passageMode: 'envoi', journal: () => {},
      outils: {
        lireFil: async () => fil() as never,
        async envoyer() { throw new Error('aucun envoi attendu'); },
        commandeShopify: async (n) => (n === '#15400' && shopify !== null ? { ...SAINE, ...shopify } : null),
        suivi: async (n) => (n === '#15400' ? { etats: [90, 90], colise: true, colis: [{ numeroSuivi: 'S1', url: null, dateExpedition: '2026-11-03' }] } : null),
        async creerTicket(q) { crees.push(q); await pendantTicket(); return { ticket: '106700', logId: null }; },
        async lirePiece() { await pendant(); return JPEG; },
        horloge: () => HORLOGE,
        async attendre() {},
      },
    });
    const f2 = d.code === 'F2';
    const sortie = {
      // F3 seul (rupture 9, D-F6) : la sortie du routeur n'a ni message ni modèle (core/route.ts).
      route: f2 ? 'flux_3' : 'flux_4', routeAujourdhui: f2 ? 'flux_3' : 'flux_4', modele: f2 ? 'x' : null, codeMessage: f2 ? 'T5' : null, actions: [d.code], urgente: false,
      motif: f2 ? 'dossier_valide_f2_t5' : 'dossier_valide_f3_t8', regle: 'R11 c', prenom: null,
      variante: null, envoiAuPlusTot: '2026-11-10T09:30:00.000Z',
      diagnostic: { etape: 'x', sansClassifieur: true, numerosStricts: [], numeroRetenu: null, numeroFaible: false, familles: [], signaux: [], identiteConfirmee: null },
    };
    const expedition = { numero: '#15400', etat: 'Livrée', codeEtat: 90, lignesCommande: null, colis: [{ transporteur: 'CPR_STD', numeroSuivi: 'S1', urlSuivi: null, dateExpedition: '2026-11-03', etat: null, codeEtat: 90, lignes: null }] };
    await e.apresDecision({
      passageId: d.passageId, mode: 'envoi', filId: FIL, messageGmail: 'm2', decisionId: d.decisionId, rejeu: false, demandeurHache: db.hacherDemandeur(CLIENTE),
      entree: { fil: { numeroDossier: '#15400' } } as never, sortie: sortie as never, commande: null, expeditions: [expedition] as never,
    });
    ecriture = e;
    const etat = async () => ({
      crees: crees.length,
      tickets: (await base.sql`select code_action, statut from tickets order by id`).map((r) => `${r.code_action}:${r.statut}`),
      envois: (await base.sql`select code_message from envois order by id`).map((r) => r.code_message as string),
      exceptions: (await base.sql`select motif from decisions where route = 'exception' order by id`).map((r) => r.motif as string),
    });
    return etat();
  }
  const annuler = (d: Awaited<ReturnType<typeof decor>>) => store.annulerValidation(base.db, { id: d.validationId, dossierId: d.dossierId, auteur: 'membre@exemple.test' });
  const prendre = (d: Awaited<ReturnType<typeof decor>>) => reglages.prendreLaMain(base.db, { auteur: 'membre@exemple.test', filId: FIL, dossierId: d.dossierId });

  it('témoin positif : sans geste de l\'équipe, un ticket F2 créé puis T5 planifié (la garde ne bloque pas le cas nominal)', async () => {
    const d = await decor();
    assert.deepEqual(await planifier(d), { crees: 1, tickets: ['F2:cree'], envois: ['T5'], exceptions: [] });
  });

  it('témoin positif F3 (message cité absent : null comparé par is not distinct from ; variables de F3) : ticket F3 créé, aucun e-mail (rupture 9)', async () => {
    const d = await decor('F3');
    assert.deepEqual(await planifier(d), { crees: 1, tickets: ['F3:cree'], envois: [], exceptions: [] });
  });

  // Rupture 9 (D-F6) : F3 ouvert au passage N sans T8 ; la réconciliation du passage N+1 (requeteTicketsCreesSansEmail, filtre « autre passage »)
  // n'attend aucun e-mail après F3, donc aucune exception ticket_ouvert_email_a_faire. Témoin : F2 sans T5 la lève, la requête court bien.
  it('F3 créé au passage N, réconciliation au passage N+1 : aucune exception ; F2 sans T5 : ticket_ouvert_email_a_faire (témoin)', async () => {
    const reconcilierAuPassageSuivant = async () => {
      const [suivant] = await base.sql`insert into passages (mode) values ('envoi') returning id`;
      const e = actions.creerEcriture({
        depot: actions.depotReel(base.db, suivant!.id as number, 'v'), boite: BOITE, plafond: 60, passageMode: 'envoi', journal: () => {},
        outils: {
          lireFil: async () => fil() as never, async envoyer() { throw new Error('aucun envoi attendu'); }, commandeShopify: async () => null, suivi: async () => null,
          async creerTicket() { throw new Error('aucun ticket attendu'); }, async lirePiece() { return JPEG; }, horloge: () => HORLOGE, async attendre() {},
        },
      });
      await e.reconcilier();
      return etatBase();
    };
    const f3 = await decor('F3');
    assert.deepEqual(await planifier(f3), { crees: 1, tickets: ['F3:cree'], envois: [], exceptions: [] });
    assert.deepEqual(await reconcilierAuPassageSuivant(), { tickets: ['F3:cree'], envois: [], exceptions: [] });
    // Témoin F2 : le ticket créé, son T5 retiré (processus coupé avant la planification) ; la réconciliation suivante lève l'exception urgente.
    const f2 = await decor('F2');
    assert.deepEqual(await planifier(f2), { crees: 1, tickets: ['F2:cree'], envois: ['T5'], exceptions: [] });
    await base.sql`delete from envois`;
    assert.deepEqual(await reconcilierAuPassageSuivant(), { tickets: ['F2:cree'], envois: [], exceptions: ['ticket_ouvert_email_a_faire:urgente'] });
  });

  it('VALIDATION-FENETRE-APPEL (limite nommée) : « Je m\'en occupe » pendant l\'appel Futurlog ; le ticket part, l\'e-mail qui suit est annulé, exception urgente', async () => {
    const d = await decor();
    let pris: string | null = null;
    assert.deepEqual(await planifier(d, async () => {}, async () => { pris = await prendre(d); }), { crees: 1, tickets: ['F2:cree'], envois: ['T5'], exceptions: [] });
    assert.equal(pris, 'pris');
    await ecriture!.executerDus(); // le faux `envoyer` lève : un envoi ferait échouer le test
    assert.deepEqual(await etatBase(), { tickets: ['F2:cree'], envois: ['T5:annule'], exceptions: ['ticket_ouvert_email_a_faire:urgente'] });
  });

  // Revue adverse du 2026-11-17, tour 2 (défaut C) : la commande relue dans Shopify juste avant le ticket ; la validation n'est pas consommée.
  it('commande remboursée, annulée, avec un retour ou absente de Shopify à l\'exécution : aucune ligne ticket, exception nommée, la validation reste entière', async () => {
    for (const [nom, faits] of [['remboursée', { remboursement: true }], ['annulée', { annulee: true }], ['retour', { retourExistant: true }], ['absente', null]] as const) {
      for (const code of ['F2', 'F3'] as const) {
        const d = await decor(code);
        assert.deepEqual(await planifier(d, undefined, undefined, faits), { crees: 0, tickets: [], envois: [], exceptions: ['ticket_commande_deja_traitee'] }, `${code} ${nom}`);
        const v = await store.validationDuFil(base.db, FIL);
        assert.deepEqual([v?.id, v?.codeAction, v?.dejaTicket], [d.validationId, code, false], `${code} ${nom} : validation non consommée`);
        const [{ n }] = await base.sql`select count(*)::int as n from validations_dossier where statut = 'validee'`;
        assert.equal(n, 1, `${code} ${nom}`);
      }
    }
    // La même validation, commande redevenue saine (relue au passage suivant) : le ticket part, preuve qu'elle n'était pas consommée.
    const d = await decor('F2');
    await planifier(d, undefined, undefined, { remboursement: true });
    const r = await planifier(d);
    assert.deepEqual([r.crees, r.tickets, r.envois], [1, ['F2:cree'], ['T5']]);
  });

  it('témoins : annulation ou prise de main AVANT le passage ; aucun ticket, exception nommée', async () => {
    const a = await decor();
    assert.equal(await annuler(a), true);
    assert.deepEqual(await planifier(a), { crees: 0, tickets: [], envois: [], exceptions: ['ticket_sans_validation'] });
    const h = await decor();
    assert.equal(await prendre(h), 'pris');
    assert.deepEqual(await planifier(h), { crees: 0, tickets: [], envois: [], exceptions: ['envoi_annule_fil_repris'] });
  });

  it('SUSPECT-1 : « Annuler la validation » pendant le téléchargement des pièces ; aucun ticket, même issue que le témoin', async () => {
    const d = await decor();
    let annulee: boolean | null = null;
    const r = await planifier(d, async () => { annulee = await annuler(d); });
    assert.equal(annulee, true, 'l\'annulation réussit : aucun ticket n\'existe encore');
    assert.deepEqual(r, { crees: 0, tickets: [], envois: [], exceptions: ['ticket_sans_validation'] });
  });

  it('validation annulée puis refaite avec d\'autres valeurs pendant le téléchargement : aucun ticket sur l\'ancienne saisie', async () => {
    const d = await decor();
    const r = await planifier(d, async () => {
      assert.equal(await annuler(d), true);
      const v = await store.reserverValidation(base.db, {
        dossierId: d.dossierId, filId: FIL, codeAction: 'F2', commande: '#15400', auteur: 'membre@exemple.test', messageVu: 'm2', messageCite: 'm1', variables: { ...F2, quantite: '2' },
        pieces: [{ message: 'm2', partie: '2', rang: 1, fichier: 'piece-1.jpg', format: 'jpeg', taille: JPEG.byteLength }],
      });
      assert.deepEqual(v, { ok: true, id: d.validationId }, 'même ligne, remise à neuf');
    });
    assert.deepEqual(r, { crees: 0, tickets: [], envois: [], exceptions: ['ticket_sans_validation'] });
  });

  it('SUSPECT-2 : « Je m\'en occupe » pendant le téléchargement des pièces, sans message dans Gmail ; aucun ticket, même issue que le témoin', async () => {
    const d = await decor();
    let pris: string | null = null;
    const r = await planifier(d, async () => { pris = await prendre(d); });
    assert.equal(pris, 'pris');
    assert.deepEqual(r, { crees: 0, tickets: [], envois: [], exceptions: ['envoi_annule_fil_repris'] });
  });

  it('annulation concurrente d\'une réservation en cours (deux connexions) : elle attend, puis voit le ticket et refuse', async () => {
    const d = await decor();
    const autre = db.ouvrir(URL_BASE!);
    try {
      let annulation: Promise<boolean> | null = null;
      await base.sql.begin(async (tx) => {
        await tx`select id from validations_dossier where id = ${d.validationId} for update`;
        await tx`insert into tickets (passage_id, decision_id, commande, code_action, statut) values (${d.passageId}, ${d.decisionId}, '#15400', 'F2', 'prevu')`;
        annulation = store.annulerValidation(autre.db, { id: d.validationId, dossierId: d.dossierId, auteur: 'membre@exemple.test' });
        // pg_locks et non pg_stat_activity : ce dernier est figé pour toute la transaction qui le lit. Sans attente constatée, le test ne prouve rien.
        let attend = false;
        for (let i = 0; i < 300 && !attend; i++) {
          const [w] = await tx`select count(*)::int as n from pg_locks where not granted`;
          attend = w!.n > 0;
          if (!attend) await new Promise((r) => setTimeout(r, 10));
        }
        assert.equal(attend, true, 'l\'annulation attend le verrou de la réservation');
      });
      assert.equal(await annulation, false, 'le ticket validé entre-temps est vu : annulation refusée');
      assert.deepEqual((await base.sql`select statut from validations_dossier`).map((r) => r.statut), ['validee']);
    } finally {
      await autre.fermer();
    }
  });
});

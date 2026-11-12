// Lot L7a : relance du flux pour un fil, envoi manuel ambigu bloquant, passages `fil` hors du suivi. Requêtes lues en SQL (hors ligne) ; puis,
// SEULEMENT si L7_TEST_DATABASE_URL pointe une base locale jetable, le chemin réel sur Postgres : vrai executerPassage (sources simulées, stockage
// réel), vrais dépôts du passage et de l'application, vraie levée journalisée. Sans cette variable, la partie base est ignorée :
// `createdb l7a_x`, puis L7_TEST_DATABASE_URL=postgres://<role>@localhost:5432/l7a_x node --test store/relance-fil.test.ts, puis `dropdb l7a_x`.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import { depotReel } from '../jobs/actions.ts';
import { depotDisjoncteurReel } from '../jobs/disjoncteur.ts';
import { executerPassage, stockageReel } from '../jobs/passage.ts';
import type { Sources } from '../jobs/passage.ts';
import { depotVeilleReel } from '../jobs/veille.ts';
import { depotEnvoiManuelReel } from '../application/lib/envoi-manuel.ts';
import { clorePassage, demarrerPassage, hacherDemandeur, ouvrir, requeteDecisionsDepuis } from './db.ts';
import { compteurs } from './canvas.ts';
import type { Db } from './db.ts';
import { DETAIL_LEVEE, requeteFilsManuelsEnAttente, requeteLeverManuelAmbigu, requeteManuelsPlanifies, requeteManuelEnAttenteDuFil, requeteReserverEnvoiManuel } from './envois-manuels.ts';
import { appliquerMigrations } from './migrer.ts';
import { CLE_LEVEE_MANUEL, leverBlocageManuel } from './reglages.ts';
import { TICKETS_F1_BLOQUANTS, lireBlocagesRelance, requeteAutosBloquantsDuFil, requeteManuelsBloquantsDuFil, requeteTicketsF1BloquantsDuFil } from './relance-fil.ts';
import { requetePassages } from './tableau.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') }); // paresseux : aucune socket sans requête
const sqlDe = (q: { toSQL(): { sql: string; params: unknown[] } }) => q.toSQL();

describe('requêtes de la relance (hors ligne)', () => {
  it('envois automatiques planifie, prevu, ambigu du fil ; lignes manuelles en attente ou ambiguës ; tickets F1 prevu ou ambigu nés d\'une décision du fil', () => {
    const a = sqlDe(requeteAutosBloquantsDuFil(db, 'f'));
    assert.match(a.sql, /where \("envois"\."fil_id" = \$1 and "envois"\."statut" in \(\$2, \$3, \$4\)\)/);
    assert.deepEqual(a.params, ['f', 'planifie', 'prevu', 'ambigu']);
    assert.deepEqual(sqlDe(requeteManuelsBloquantsDuFil(db, 'f')).params, ['f', 'brouillon_prevu', 'planifie', 'prevu', 'ambigu']);
    const t = sqlDe(requeteTicketsF1BloquantsDuFil(db, 'f'));
    assert.match(t.sql, /inner join "decisions" on "tickets"\."decision_id" = "decisions"\."id"/);
    assert.deepEqual(t.params, ['f', 'F1', 'prevu', 'ambigu']);
    assert.deepEqual([...TICKETS_F1_BLOQUANTS], ['prevu', 'ambigu']);
  });

  it('levée : seulement depuis ambigu, seulement la ligne du dossier posté ; annule, annule_par, détail nommé', () => {
    const l = sqlDe(requeteLeverManuelAmbigu(db, 4, 9, 'admin@exemple.test'));
    assert.match(l.sql, /^update "envois_manuels" set "statut" = \$1, "detail" = \$2, "annule_par" = \$3 where \("envois_manuels"\."id" = \$4 and "envois_manuels"\."dossier_id" = \$5 and "envois_manuels"\."statut" = \$6\)/);
    assert.deepEqual(l.params.slice(0, 6), ['annule', DETAIL_LEVEE, 'admin@exemple.test', 4, 9, 'ambigu']);
  });
});

const URL_BASE = process.env.L7_TEST_DATABASE_URL;
describe('lot L7a sur Postgres réel jetable', { skip: URL_BASE === undefined ? 'L7_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  let d: Db;
  const CLIENTE = 'cliente@exemple.test';
  const BOITE = 'sav@browx.example';
  const h = hacherDemandeur(CLIENTE)!;
  const ID = '18c2a3b4d5e6f708';

  before(async () => {
    base = ouvrir(URL_BASE!);
    d = base.db;
    await appliquerMigrations(d);
  });
  after(async () => {
    await base.fermer();
  });

  // Sources simulées (aucun appel réel) : un fil client, Futurlog et Shopify vides, classifieurs fixes.
  const message: MessageGmail = {
    id: 'c1', labelIds: [], date: Date.parse('2026-11-10T07:00:00Z'), entetes: { 'message-id': '<c1@client.test>' },
    de: { nom: 'Cliente Test', adresse: CLIENTE }, repondreA: null, a: [], objet: 'Ma commande',
    texte: 'Bonjour, où en est ma commande 15400 ? Je ne la vois pas arriver. Merci', piecesJointes: false,
  };
  const fil: FilGmail = { id: ID, historyId: '5', messages: [message] } as FilGmail;
  const classe: ResultatClassifieur = {
    ok: true, modele: 'faux', usage: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 },
    sortie: { intention: 'suivi_colis', sousType: null, numero: '15400', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [], passages: ['où en est ma commande 15400'], raisonSociale: null },
  };
  const listes: string[] = [];
  const sources: Sources = {
    listerFils: async (q) => (listes.push(q), [{ id: ID, historyId: null }]),
    lireFil: async () => fil,
    lireExpeditions: async () => [],
    commandeParNom: async () => null,
    commandesDuClient: async () => [],
    classifierA: async () => classe,
    classifierB: async () => classe,
  };
  const passer = async (fil: string | null) => {
    const passageId = await demarrerPassage(d, 'ombre', false, fil === null ? undefined : { fil_seulement: 1 });
    const bilan = await executerPassage(sources, stockageReel(d), {
      boite: BOITE, maintenant: new Date('2026-11-10T10:00:00Z'), curseur: null, passageId, passage: '11h', versionRouteur: 'routeur-l7a', fil, journal: () => {},
    });
    await clorePassage(d, passageId, { statut: 'reussi', comptes: bilan.comptes });
    return { passageId, bilan };
  };
  const decisions = async () => base.sql`select id, version_routeur, message_gmail, dossier_id from decisions where fil_id = ${ID} order by id`;

  it('re-décision par le vrai executerPassage et le stockage réel : même message, version +fil:<passage>, même dossier ; le passage suivant dit deja_decide', async () => {
    const p1 = await passer(null);
    assert.equal(p1.bilan.comptes.decisions, 1);
    const [premiere] = await decisions();
    assert.ok(premiere!.dossier_id !== null);
    const nbListes = listes.length;

    const p2 = await passer(ID);
    assert.equal(listes.length, nbListes, 'aucune liste de fils au passage fil');
    assert.deepEqual([p2.bilan.comptes.fil_seulement, p2.bilan.comptes.decisions], [1, 1]);
    const toutes = await decisions();
    assert.equal(toutes.length, 2);
    assert.deepEqual([toutes[1]!.version_routeur, toutes[1]!.message_gmail, toutes[1]!.dossier_id], [`routeur-l7a+fil:${p2.passageId}`, 'c1', premiere!.dossier_id]);
    assert.equal((await base.sql`select count(*)::int as n from dossiers`)[0]!.n, 1, 'aucun nouveau dossier');

    const p3 = await passer(null);
    assert.equal(p3.bilan.comptes.deja_decide, 1, 'le planifié suivant ne redécide pas');
    assert.equal((await decisions()).length, 2, 'aucune troisième décision');
  });

  it('une re-décision remplace la décision d\'origine dans les compteurs : canvas et disjoncteur comptent le message une fois, la plus récente', async () => {
    const toutes = await decisions();
    assert.equal(toutes.length, 2);
    assert.equal((await compteurs(d, null)).total, 1, 'canvas : un message, une décision comptée');
    const fenetre = await requeteDecisionsDepuis(d, new Date('2000-01-01T00:00:00Z'));
    assert.equal(fenetre.length, 1, 'disjoncteur : une ligne par message');
    // Un rejeu postérieur du même message ne masque pas la vraie décision.
    const [p] = await base.sql`select max(passage_id) as id from decisions`;
    await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente)
      values (${p!.id}, ${ID}, 'c1', 'routeur-l7a-rejeu', 'exception', 'exception', '[]'::jsonb, 'essai', 'essai', false)`;
    assert.equal((await compteurs(d, null)).total, 1, 'rejeu : ni compté ni masquant');
    assert.equal((await requeteDecisionsDepuis(d, new Date('2000-01-01T00:00:00Z'))).length, 1);
    await base.sql`delete from decisions where version_routeur = 'routeur-l7a-rejeu'`;
  });

  it('blocages réels : un envoi automatique planifié du fil refuse la relance (aucune décision) ; envoyé ou annulé ne bloque pas en base', async () => {
    const [dec] = await decisions();
    const passageId = (await base.sql`select max(id) as id from passages`)[0]!.id as number;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut)
      values (${passageId}, ${dec!.id}, ${ID}, 'c1', 'T6', 'T6', '<e1@browx.example>', 'planifie')`;
    assert.deepEqual(await lireBlocagesRelance(d, ID), { autos: ['planifie'], manuels: [], ticketsF1: [], autreFil: false });
    const avant = (await decisions()).length;
    const p = await passer(ID);
    assert.equal(p.bilan.comptes.relance_refusee_envoi_automatique_en_attente, 1);
    assert.equal((await decisions()).length, avant);
    await base.sql`update envois set statut = 'annule' where message_id = '<e1@browx.example>'`;
    assert.deepEqual((await lireBlocagesRelance(d, ID)).autos, []);
    // Ticket F1 ambigu né d'une décision du fil : bloque.
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut) values (${passageId}, ${dec!.id}, '#15400', 'F1', 'ambigu')`;
    assert.deepEqual((await lireBlocagesRelance(d, ID)).ticketsF1, ['ambigu']);
    await base.sql`update tickets set statut = 'cree' where commande = '#15400'`;
    assert.deepEqual(await lireBlocagesRelance(d, ID), { autos: [], manuels: [], ticketsF1: [], autreFil: false });
  });

  it('envoi manuel ambigu : bloque le routeur, l\'application et executerUn ; levée par l\'admin (journalisée, même transaction), puis le fil se libère', async () => {
    const [dec] = await decisions();
    const dossierId = dec!.dossier_id as number;
    const [l] = await requeteReserverEnvoiManuel(d, { filId: ID, dossierId, auteur: 'membre@exemple.test', messageGmail: 'c1', demandeurHache: h, empreinte: 'e', messageId: '<m1@browx.example>' });
    await base.sql`update envois_manuels set statut = 'ambigu' where id = ${l!.id}`;
    // Routeur : le fil est sauté (requeteFilsManuelsEnAttente rend la ligne ambiguë).
    assert.deepEqual((await requeteFilsManuelsEnAttente(d)).filter((r) => r.filId === ID), [{ filId: ID, statut: 'ambigu' }]);
    // executerUn (vrai dépôt) et application (vrai dépôt) : 'ambigu'.
    const passageId = (await base.sql`select max(id) as id from passages`)[0]!.id as number;
    assert.equal(await depotReel(d, passageId, 'routeur-l7a').manuelEnAttente!(ID), 'ambigu');
    assert.equal(await depotEnvoiManuelReel(d).enAttente(ID), 'ambigu');
    assert.deepEqual((await lireBlocagesRelance(d, ID)).manuels, ['ambigu']);
    // L'index unique ne couvre pas `ambigu` (aucune migration) : la barrière est le contrôle de l'application, testé à part.
    assert.equal((await requeteManuelEnAttenteDuFil(d, ID)).length, 1);
    // Revue L7a : une ligne planifiée à côté d'une ligne ambiguë (paire possible avant L7a) porte le drapeau filAmbigu (executerUnManuel l'annule).
    const [l2] = await requeteReserverEnvoiManuel(d, { filId: ID, dossierId, auteur: 'membre@exemple.test', messageGmail: 'c1', demandeurHache: h, empreinte: 'e2', messageId: '<m2@browx.example>' });
    await base.sql`update envois_manuels set statut = 'planifie' where id = ${l2!.id}`;
    // Une ligne planifiée d'un autre fil, sans ligne ambiguë, n'a pas le drapeau (la sous-requête compare bien le fil de la ligne).
    const AUTRE = '28c2a3b4d5e6f709';
    await base.sql`insert into fils (id) values (${AUTRE})`;
    const [l3] = await requeteReserverEnvoiManuel(d, { filId: AUTRE, dossierId, auteur: 'membre@exemple.test', messageGmail: 'x1', demandeurHache: h, empreinte: 'e3', messageId: '<m3@browx.example>' });
    await base.sql`update envois_manuels set statut = 'planifie' where id = ${l3!.id}`;
    assert.deepEqual((await requeteManuelsPlanifies(d)).filter((r) => r.filId === ID || r.filId === AUTRE).map((r) => [r.id, r.filAmbigu]), [[l2!.id, true], [l3!.id, false]]);
    await base.sql`update envois_manuels set statut = 'annule' where id in (${l2!.id}, ${l3!.id})`;

    // Levée : ligne d'un autre dossier = rien ; équipe = refus ; admin avec vérification = annule + journal, dans une transaction.
    assert.equal(await leverBlocageManuel(d, { auteur: 'admin@exemple.test', role: 'admin', id: l!.id, dossierId: dossierId + 1, verifie: true }), 'plus_ambigu');
    assert.equal((await base.sql`select statut from envois_manuels where id = ${l!.id}`)[0]!.statut, 'ambigu');
    assert.equal(await leverBlocageManuel(d, { auteur: 'Admin@Exemple.test', role: 'admin', id: l!.id, dossierId, verifie: true }), 'leve');
    const [apres] = await base.sql`select statut, detail, annule_par from envois_manuels where id = ${l!.id}`;
    assert.deepEqual([apres!.statut, apres!.detail, apres!.annule_par], ['annule', DETAIL_LEVEE, 'admin@exemple.test']);
    const journal = await base.sql`select auteur, avant, apres, motif from journal_reglages where cle = ${CLE_LEVEE_MANUEL}`;
    assert.deepEqual(journal.map((j) => [j.auteur, j.avant, j.apres, j.motif]), [['admin@exemple.test', 'ambigu', 'annule', `ligne ${l!.id}`]]);
    assert.equal(await leverBlocageManuel(d, { auteur: 'admin@exemple.test', role: 'admin', id: l!.id, dossierId, verifie: true }), 'plus_ambigu', 'deux fois : rien');
    assert.equal((await base.sql`select count(*)::int as n from journal_reglages where cle = ${CLE_LEVEE_MANUEL}`)[0]!.n, 1);
    assert.equal(await depotReel(d, passageId, 'routeur-l7a').manuelEnAttente!(ID), false);
    assert.equal(await depotEnvoiManuelReel(d).enAttente(ID), false);
    assert.deepEqual((await requeteFilsManuelsEnAttente(d)).filter((r) => r.filId === ID), []);
  });

  it('passage fil : écarté de la veille, du disjoncteur et de la carte « Dernier passage », même tué en cours de route ; gardé dans la liste', async () => {
    const depuis = new Date(Date.now() - 3_600_000);
    const pf = await demarrerPassage(d, 'ombre', false, { fil_seulement: 1 });
    assert.deepEqual((await base.sql`select comptes from passages where id = ${pf}`)[0]!.comptes, { fil_seulement: 1 }, 'marqueur écrit à l\'ouverture');
    const apres = await demarrerPassage(d, 'ombre', true); // `pf` tué : interrompu, marqueur intact
    await clorePassage(d, apres, { statut: 'reussi', comptes: {} });
    const idsDisjoncteur = (await depotDisjoncteurReel(d).passagesDepuis(depuis)).map((p) => p.id);
    const idsVeille = (await depotVeilleReel(d).passagesDepuis(depuis)).map((p) => (p as unknown as { id: number }).id);
    const filIds = (await base.sql`select id from passages where comptes->>'fil_seulement' is not null`).map((r) => r.id as number);
    assert.ok(filIds.length >= 3 && filIds.includes(pf));
    assert.deepEqual(idsDisjoncteur.filter((i) => filIds.includes(i)), []);
    assert.deepEqual(idsVeille.filter((i) => filIds.includes(i)), []);
    assert.ok(idsVeille.includes(apres));
    assert.ok((await requetePassages(d, null, 50, true)).every((p) => p.comptes?.fil_seulement === undefined));
    assert.ok((await requetePassages(d, null, 50)).some((p) => p.id === pf));
  });
});

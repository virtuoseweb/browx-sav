// Envois manuels (lot L6) : migration 0014 additive, requêtes lues en SQL, gardes de source ; puis, SEULEMENT si L6_TEST_DATABASE_URL pointe
// une base locale jetable, le chemin réel sur Postgres (migrations 0000 à 0014, index unique partiel, transactions, dépôt du passage).
// Sans cette variable, la partie base est ignorée (suite hors ligne) : `createdb l6_x`, puis
// L6_TEST_DATABASE_URL=postgres://<role>@localhost:5432/l6_x node --test store/envois-manuels.test.ts, puis `dropdb l6_x`.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { depotManuelReel } from '../jobs/actions.ts';
import { depotDisjoncteurReel, echecsConsecutifs } from '../jobs/disjoncteur.ts';
import { depotVeilleReel, verifierCreneau } from '../jobs/veille.ts';
import { requetePassages } from './tableau.ts';
import { ENVOIS_AUTO_EN_ATTENTE, clorePassage, demarrerPassage, hacherDemandeur, ouvrir, reglagesEnvoiManuel, requeteEnvoisAutoEnAttenteDuFil } from './db.ts';
import type { Db } from './db.ts';
import {
  MANUEL_ORPHELIN_MINUTES, requeteAnnulerParEquipe, requeteAnnulerParPassage, requeteEchecCreationManuel, requeteEnvoiManuel, requeteEnvoisManuelsDes,
  requeteFilsManuelsEnAttente, requeteIssueManuel, requeteLierBrouillonManuel, requeteManuelEnAttenteDuFil, requeteManuelsAReconcilier,
  requeteManuelsOrphelins, requeteManuelsPlanifies, requeteMarquerManuelPrevu, requeteRendrePlanifieManuel, requeteReserverEnvoiManuel,
} from './envois-manuels.ts';
import { appliquerMigrations } from './migrer.ts';
import { STATUTS_ENVOI_MANUEL, STATUTS_MANUEL_EN_ATTENTE } from './schema.ts';
import { dossier as vueDossier, lecteurSql } from './vue-client.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') }); // paresseux : aucune socket sans requête
const lire = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

describe('migration 0014 et requêtes (hors ligne)', () => {
  it('0014 additive : une table, deux clés étrangères, deux index simples et un index unique partiel ; aucune colonne de texte', () => {
    const sql = lire('./migrations/0014_envois_manuels.sql');
    const ordres = sql.split('--> statement-breakpoint').map((o) => o.trim().split(/\s+/).slice(0, 4).join(' '));
    assert.deepEqual(ordres, [
      'CREATE TABLE "envois_manuels" (', 'ALTER TABLE "envois_manuels" ADD', 'ALTER TABLE "envois_manuels" ADD', 'CREATE INDEX "envois_manuels_fil" ON',
      'CREATE INDEX "envois_manuels_statut" ON', 'CREATE UNIQUE INDEX "envois_manuels_une_en_attente"',
    ]);
    assert.doesNotMatch(sql, /\b(DROP|RENAME)\b|(?<!ON )\b(?:DELETE|UPDATE)\b|ALTER TABLE "(?!envois_manuels)/);
    assert.deepEqual([...sql.matchAll(/^\t"([a-z_]+)" /gm)].map((m) => m[1]), [
      'id', 'fil_id', 'dossier_id', 'auteur', 'message_gmail', 'demandeur_hache', 'brouillon_id', 'empreinte', 'message_id', 'statut', 'detail', 'annule_par', 'cree_le', 'envoye_le', 'gmail_message_id',
    ]); // jamais de colonne `texte`, `corps` ou `message` : le texte reste dans le brouillon Gmail
    assert.match(sql, /CREATE UNIQUE INDEX "envois_manuels_une_en_attente" ON "envois_manuels" USING btree \("fil_id"\) WHERE "envois_manuels"\."statut" in \('brouillon_prevu', 'planifie', 'prevu'\);/);
    for (const s of STATUTS_ENVOI_MANUEL) assert.ok(sql.includes(`'${s}'`), s);
    assert.deepEqual([...STATUTS_MANUEL_EN_ATTENTE], ['brouillon_prevu', 'planifie', 'prevu']);
    assert.match(lire('./migrations/meta/_journal.json'), /"tag": "0014_envois_manuels"/);
  });

  it('réservation : insertion en brouillon_prevu sans brouillon, conflit ignoré (la base tranche, jamais « lire puis insérer »)', () => {
    const r = requeteReserverEnvoiManuel(db, {
      filId: 'f1', dossierId: 3, auteur: 'a@exemple.test', messageGmail: 'm1', demandeurHache: 'h', empreinte: 'e', messageId: '<x@boite.test>', statut: 'planifie', brouillonId: 'b',
    }).toSQL();
    assert.match(r.sql, /^insert into "envois_manuels".* on conflict do nothing returning "id"$/);
    assert.ok(r.params.includes('brouillon_prevu') && !r.params.includes('planifie') && !r.params.includes('b'));
  });

  const sqlDe = (q: { toSQL(): { sql: string } }): string => q.toSQL().sql;
  it('chaque transition est gardée par le statut de départ (UPDATE … WHERE statut = …)', () => {
    assert.match(sqlDe(requeteLierBrouillonManuel(db, 1, 'b')), /where \("envois_manuels"\."id" = \$\d and "envois_manuels"\."statut" = \$\d\)/);
    assert.deepEqual(requeteLierBrouillonManuel(db, 1, 'b').toSQL().params.slice(-1), ['brouillon_prevu']);
    assert.deepEqual(requeteEchecCreationManuel(db, 1, 'ambigu:x').toSQL().params.slice(-1), ['brouillon_prevu']);
    assert.deepEqual(requeteAnnulerParEquipe(db, 1, 'a@exemple.test').toSQL().params.slice(-1), ['planifie']);
    assert.deepEqual(requeteMarquerManuelPrevu(db, 1).toSQL().params.slice(-1), ['planifie']);
    assert.deepEqual(requeteRendrePlanifieManuel(db, 1).toSQL().params.slice(-1), ['prevu']);
    assert.deepEqual(requeteAnnulerParPassage(db, 1, 'x').toSQL().params.slice(-1), ['planifie']);
    assert.match(sqlDe(requeteIssueManuel(db, 1, { statut: 'envoye' })), /"statut" in \(\$\d, \$\d\)/);
  });

  it('annulation par le passage et issue rendent l\'id de la ligne changée (l\'exception ne s\'écrit que si une ligne a changé)', () => {
    assert.match(sqlDe(requeteAnnulerParPassage(db, 1, 'x')), /returning "id"$/);
    assert.match(sqlDe(requeteIssueManuel(db, 1, { statut: 'envoye' })), /returning "id", "fil_id"$/); // le fil : gel de la conversation (gelerSiConversation)
  });

  it('envoi automatique en attente du fil : planifie, prevu, ambigu seulement (jamais envoye, echec ni annule)', () => {
    assert.deepEqual([...ENVOIS_AUTO_EN_ATTENTE], ['planifie', 'prevu', 'ambigu']);
    const r = requeteEnvoisAutoEnAttenteDuFil(db, 'f1').toSQL();
    assert.match(r.sql, /"fil_id" = \$1 and "envois"\."statut" in \(\$2, \$3, \$4\)/);
    assert.deepEqual(r.params, ['f1', 'planifie', 'prevu', 'ambigu']);
  });

  it('lectures : planifiés du plus ancien au plus récent ; réconciliation prevu et ambigu sur la fenêtre ; orphelines brouillon_prevu avant la limite', () => {
    assert.match(sqlDe(requeteManuelsPlanifies(db)), /where "envois_manuels"\."statut" = \$1 order by "envois_manuels"\."cree_le" asc, "envois_manuels"\."id" asc$/);
    assert.match(sqlDe(requeteManuelsPlanifies(db)), /exists \(select 1 from "envois_manuels" as "m_ambigu" where "m_ambigu"\."fil_id" = "envois_manuels"\."fil_id" and "m_ambigu"\."statut" = 'ambigu'\)/, 'revue L7a : drapeau filAmbigu');
    assert.match(sqlDe(requeteManuelsPlanifies(db)), /"cree_le", "campagne_id", "apres_message", exists/, 'lot L15 : la ligne dit si elle vient d\'une campagne (fenêtre d\'envoi gardée)');
    assert.deepEqual(requeteManuelsAReconcilier(db, new Date(0)).toSQL().params.slice(0, 2), ['prevu', 'ambigu']);
    assert.deepEqual(requeteManuelsOrphelins(db, new Date(0)).toSQL().params[0], 'brouillon_prevu');
    assert.equal(MANUEL_ORPHELIN_MINUTES, 15);
    // Lot L7a : `ambigu` bloque aussi (STATUTS_MANUEL_BLOQUANT), l'index unique reste sur les trois statuts en attente.
    assert.match(sqlDe(requeteFilsManuelsEnAttente(db)), /"statut" in \(\$1, \$2, \$3, \$4\)/);
    assert.deepEqual(requeteFilsManuelsEnAttente(db).toSQL().params, ['brouillon_prevu', 'planifie', 'prevu', 'ambigu']);
    assert.deepEqual(requeteManuelEnAttenteDuFil(db, 'f1').toSQL().params, ['f1', 'brouillon_prevu', 'planifie', 'prevu', 'ambigu']);
    assert.match(sqlDe(requeteManuelEnAttenteDuFil(db, 'f1')), /"fil_id" = \$1 and "envois_manuels"\."statut" in/);
    assert.doesNotMatch(sqlDe(requeteEnvoisManuelsDes(db, [1])), /empreinte|message_id|demandeur_hache|brouillon_id/);
    assert.match(sqlDe(requeteEnvoiManuel(db, 1)), /"dossier_id"/);
  });

  it('gardes de source : le magasin n\'importe ni connecteur ni job, aucune requête réseau, aucune mention d\'envoi', () => {
    const s = lire('./envois-manuels.ts');
    assert.doesNotMatch(s, /from '\.\.\/(?:connectors|jobs)\/|\bfetch\(|\/send|gmail-envoi|process\.env/);
    const table = lire('./schema.ts').split('envoisManuels = ')[1]!.split('\n  },')[0]!.replace(/\/\/.*$/gm, '');
    assert.match(table, /pgTable\('envois_manuels'/);
    assert.doesNotMatch(table, /\b(texte|corps|contenu)\b/i);
  });
});

const URL_BASE = process.env.L6_TEST_DATABASE_URL;
describe('envois manuels sur Postgres réel jetable', { skip: URL_BASE === undefined ? 'L6_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  let d: Db;
  const h = hacherDemandeur('cliente@exemple.test')!;
  let seq = 0;
  const ligne = (filId: string, p: Partial<Parameters<typeof requeteReserverEnvoiManuel>[1]> = {}) => ({
    filId, dossierId: null, auteur: 'membre@exemple.test', messageGmail: 'm1', demandeurHache: h, empreinte: 'e', messageId: `<sav-${++seq}@boite.test>`, ...p,
  });
  const statut = async (id: number): Promise<string> => (await requeteEnvoiManuel(d, id))[0]!.statut;
  let passageId = 0;

  before(async () => {
    base = ouvrir(URL_BASE!);
    d = base.db;
    await appliquerMigrations(d); // 0000 à 0014 sur une base neuve
    await base.sql`insert into fils (id) values ('f1'), ('f2'), ('f3'), ('f4'), ('f5'), ('f6'), ('f7'), ('f8')`;
    await base.sql`insert into dossiers (id, demandeur_hache) overriding system value values (1, ${h})`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (1, 'f1')`;
    passageId = (await base.sql`insert into passages (mode) values ('ombre') returning id`)[0]!.id as number;
  });
  after(async () => {
    await base.fermer();
  });

  it('index unique partiel : une seule ligne en attente par fil, la base tranche ; terminée ou annulée, le fil se libère', async () => {
    const [a] = await requeteReserverEnvoiManuel(d, ligne('f1', { dossierId: 1 }));
    assert.ok(a);
    assert.deepEqual(await requeteReserverEnvoiManuel(d, ligne('f1')), [], 'seconde demande sur le même fil : refusée par l\'index');
    const [autre] = await requeteReserverEnvoiManuel(d, ligne('f2'));
    assert.ok(autre, 'un autre fil n\'est pas touché');
    assert.equal((await requeteManuelEnAttenteDuFil(d, 'f1')).length, 1);
    assert.deepEqual(await requeteLierBrouillonManuel(d, a.id, 'b1'), [{ id: a.id }]);
    assert.deepEqual(await requeteReserverEnvoiManuel(d, ligne('f1')), [], 'planifie bloque encore');
    const [annule] = await requeteAnnulerParEquipe(d, a.id, 'membre@exemple.test');
    assert.deepEqual([annule!.brouillonId, annule!.empreinte], ['b1', 'e']);
    assert.deepEqual(await requeteAnnulerParEquipe(d, a.id, 'x'), [], 'deux fois : rien');
    const [b] = await requeteReserverEnvoiManuel(d, ligne('f1'));
    assert.ok(b, 'annule libère le fil');
    await requeteEchecCreationManuel(d, b.id, 'refus:403');
    assert.equal(await statut(b.id), 'echec');
    const [c] = await requeteReserverEnvoiManuel(d, ligne('f1'));
    assert.ok(c, 'echec libère le fil');
    assert.deepEqual((await requeteFilsManuelsEnAttente(d)).map((r) => r.filId).sort(), ['f1', 'f2']);
  });

  it('contraintes : statut inconnu, détail trop long et Message-ID en double refusés par la base', async () => {
    await assert.rejects(base.sql`insert into envois_manuels (fil_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, statut) values ('f3', 'a', 'm', 'h', 'e', '<z1>', 'inconnu')`, /envois_manuels_statut/);
    await assert.rejects(base.sql`insert into envois_manuels (fil_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, detail, statut) values ('f3', 'a', 'm', 'h', 'e', '<z2>', ${'x'.repeat(201)}, 'echec')`, /envois_manuels_detail_court/);
    await base.sql`insert into envois_manuels (fil_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, statut) values ('f3', 'a', 'm', 'h', 'e', '<z3>', 'echec')`;
    await assert.rejects(base.sql`insert into envois_manuels (fil_id, auteur, message_gmail, demandeur_hache, empreinte, message_id, statut) values ('f4', 'a', 'm', 'h', 'e', '<z3>', 'echec')`, /envois_manuels_message_id/);
  });

  it('dépôt du passage : intention prevu atomique, issue + exception dans UNE transaction (rollback si l\'exception ne s\'écrit pas)', async () => {
    const depot = depotManuelReel(d, passageId, 'routeur-test');
    const [r] = await requeteReserverEnvoiManuel(d, ligne('f4', { dossierId: 1 }));
    await requeteLierBrouillonManuel(d, r!.id, 'b4');
    assert.deepEqual((await depot.planifies()).map((x) => x.id).filter((i) => i === r!.id), [r!.id]);
    assert.equal(await depot.marquerPrevu(r!.id), true);
    assert.equal(await depot.marquerPrevu(r!.id), false, 'deuxième intention refusée : une seule tentative');
    // Exception impossible (passage inexistant : clé étrangère) : l'issue ne doit PAS rester écrite.
    const casse = depotManuelReel(d, 999_999, 'routeur-test');
    await assert.rejects(casse.issueEtException(r!.id, { statut: 'ambigu', detail: 'x' }, { cle: `manuel:${r!.id}`, filId: 'f4', motif: 'manuel_x', regle: '§6', urgente: true, demandeurHache: h }));
    assert.equal(await statut(r!.id), 'prevu', 'transaction annulée : le statut n\'a pas bougé');
    await depot.issueEtException(r!.id, { statut: 'ambigu', detail: 'x' }, { cle: `manuel:${r!.id}`, filId: 'f4', motif: 'manuel_x', regle: '§6', urgente: true, demandeurHache: h });
    assert.equal(await statut(r!.id), 'ambigu');
    const dec = await base.sql`select urgente from decisions where message_gmail = ${`manuel:${r!.id}`}`;
    assert.equal(dec.length, 1, 'une exception écrite avec l\'issue');
    assert.equal(dec[0]!.urgente, true);
    // Réconciliation : prevu et ambigu sur la fenêtre.
    assert.ok((await depot.aReconcilier(new Date(Date.now() - 86_400_000))).some((x) => x.id === r!.id));
    await depot.issue(r!.id, { statut: 'envoye', gmailMessageId: 'g1' }, ['ambigu']);
    const [fin] = await base.sql`select statut, envoye_le, gmail_message_id from envois_manuels where id = ${r!.id}`;
    assert.deepEqual([fin!.statut, fin!.gmail_message_id, fin!.envoye_le !== null], ['envoye', 'g1', true]);
    await depot.issue(r!.id, { statut: 'echec' }, ['prevu']);
    assert.equal(await statut(r!.id), 'envoye', 'un envoye n\'est jamais repris');
  });

  it('exception seulement si la ligne a changé : une ligne déjà annulée, réglée ou close ne laisse aucune alerte (relecture L6)', async () => {
    const depot = depotManuelReel(d, passageId, 'routeur-test');
    const exc = (id: number, filId: string) => ({ cle: `manuel:${id}`, filId, motif: 'manuel_brouillon_absent', regle: '§6', urgente: false, demandeurHache: h });
    const nb = async (id: number): Promise<number> => (await base.sql`select 1 from decisions where message_gmail = ${`manuel:${id}`}`).length;
    const detail = async (id: number): Promise<string | null> => (await base.sql`select detail from envois_manuels where id = ${id}`)[0]!.detail as string | null;
    // Annulation : l'équipe l'a annulée pendant que le passage relisait Gmail.
    const [a] = await requeteReserverEnvoiManuel(d, ligne('f5'));
    await requeteLierBrouillonManuel(d, a!.id, 'b5');
    await requeteAnnulerParEquipe(d, a!.id, 'membre@exemple.test');
    await depot.annulerEtException(a!.id, 'brouillon_absent', exc(a!.id, 'f5'));
    assert.deepEqual([await statut(a!.id), await detail(a!.id), await nb(a!.id)], ['annule', 'annule_par_equipe', 0]);
    // Témoin : la ligne encore planifie est annulée AVEC son exception, dans la même transaction.
    const [b] = await requeteReserverEnvoiManuel(d, ligne('f6'));
    await requeteLierBrouillonManuel(d, b!.id, 'b6');
    await depot.annulerEtException(b!.id, 'brouillon_absent', exc(b!.id, 'f6'));
    assert.deepEqual([await statut(b!.id), await detail(b!.id), await nb(b!.id)], ['annule', 'brouillon_absent', 1]);
    // Issue : une ligne déjà envoyée (réconciliée entre-temps) n'est pas reprise et n'écrit pas d'exception.
    const [c] = await requeteReserverEnvoiManuel(d, ligne('f7'));
    await requeteLierBrouillonManuel(d, c!.id, 'b7');
    await requeteMarquerManuelPrevu(d, c!.id);
    await depot.issue(c!.id, { statut: 'envoye', gmailMessageId: 'g7' });
    await depot.issueEtException(c!.id, { statut: 'ambigu', detail: 'intention_sans_resultat' }, exc(c!.id, 'f7'), ['prevu']);
    assert.deepEqual([await statut(c!.id), await nb(c!.id)], ['envoye', 0]);
    // Orpheline : une ligne qui n'est plus brouillon_prevu (liée entre-temps) n'est pas close et ne laisse pas d'exception.
    const [e] = await requeteReserverEnvoiManuel(d, ligne('f8'));
    await requeteLierBrouillonManuel(d, e!.id, 'b8');
    await depot.cloreOrpheline(e!.id, exc(e!.id, 'f8'));
    assert.deepEqual([await statut(e!.id), await nb(e!.id)], ['planifie', 0]);
  });

  it('orpheline : brouillon_prevu plus vieille que la limite clôturée (echec ambigu) avec son exception ; la récente reste', async () => {
    const depot = depotManuelReel(d, passageId, 'routeur-test');
    const [vieille] = await requeteReserverEnvoiManuel(d, ligne('f3', { dossierId: null }));
    assert.ok(vieille);
    await base.sql`update envois_manuels set cree_le = now() - interval '20 minutes' where id = ${vieille.id}`;
    const orphelins = await depot.orphelins(new Date(Date.now() - MANUEL_ORPHELIN_MINUTES * 60_000));
    assert.deepEqual(orphelins.map((o) => o.id), [vieille.id]);
    await depot.cloreOrpheline(vieille.id, { cle: `manuel:${vieille.id}`, filId: 'f3', motif: 'manuel_creation_sans_resultat', regle: '§6', urgente: false, demandeurHache: h });
    const [l] = await base.sql`select statut, detail from envois_manuels where id = ${vieille.id}`;
    assert.deepEqual([l!.statut, l!.detail], ['echec', 'ambigu:intention_sans_resultat']);
    const [recente] = await requeteReserverEnvoiManuel(d, ligne('f3'));
    assert.deepEqual(await depot.orphelins(new Date(Date.now() - MANUEL_ORPHELIN_MINUTES * 60_000)), [], 'la récente n\'est pas clôturée');
    assert.ok(recente);
  });

  it('réglages : envoi manuel absent = coupé, « oui » = ouvert, arrêt relu ; chronologie du dossier sans texte ni empreinte', async () => {
    assert.deepEqual(await reglagesEnvoiManuel(d), { arret: false, actif: false });
    await base.sql`insert into parametres (cle, valeur) values ('envoi_manuel_actif', 'oui'), ('interrupteur_arret', 'oui')`;
    assert.deepEqual(await reglagesEnvoiManuel(d), { arret: true, actif: true });
    const v = await vueDossier(lecteurSql(d), 1);
    const manuels = v!.chronologie.filter((e) => e.genre === 'envoi_manuel');
    assert.ok(manuels.length >= 2, 'les envois manuels du dossier apparaissent');
    assert.doesNotMatch(JSON.stringify(manuels), /empreinte|brouillon|demandeur|<sav-/);
    assert.ok(manuels.every((e) => e.genre === 'envoi_manuel' && e.auteur === 'membre@exemple.test'));
  });

  it('passage manuels : marqué à l\'ouverture, écarté de la veille, du disjoncteur et de la synthèse (même tué en cours de route)', async () => {
    const depuis = new Date(Date.now() - 3_600_000);
    const classifieurEnPanne = { echec_classifieur_A_api: 1 };
    const p1 = await demarrerPassage(d, 'ombre', true);
    await clorePassage(d, p1, { statut: 'echec', comptes: classifieurEnPanne });
    // Un passage manuels réussi se glisse entre deux échecs classifieur du service, puis un second est tué en cours de route.
    const pm = await demarrerPassage(d, 'ombre', false, { manuels_seulement: 1 });
    assert.deepEqual((await base.sql`select comptes from passages where id = ${pm}`)[0]!.comptes, { manuels_seulement: 1 }, 'marqueur écrit à l\'ouverture');
    await clorePassage(d, pm, { statut: 'reussi', comptes: { manuels_seulement: 1 } });
    const p3 = await demarrerPassage(d, 'ombre', true);
    await clorePassage(d, p3, { statut: 'echec', comptes: classifieurEnPanne });
    const tue = await demarrerPassage(d, 'ombre', false, { manuels_seulement: 1 });
    const apres = await demarrerPassage(d, 'ombre', true); // reprend : `tue` passe en échec « interrompu », comptes intacts
    assert.deepEqual((await base.sql`select statut, erreur, comptes from passages where id = ${tue}`)[0], { statut: 'echec', erreur: 'interrompu', comptes: { manuels_seulement: 1 } });
    await clorePassage(d, apres, { statut: 'echec', comptes: classifieurEnPanne });

    // Disjoncteur : [p3 en échec, manuels réussi, p1 en échec] doit encore compter deux échecs de suite (le manuels ne classe rien).
    const lus = await depotDisjoncteurReel(d).passagesDepuis(depuis);
    assert.ok(!lus.some((p) => p.id === pm || p.id === tue), 'aucun passage manuels dans la fenêtre du disjoncteur');
    assert.equal(echecsConsecutifs(lus.filter((p) => p.id === p1 || p.id === p3)), true);
    assert.equal(echecsConsecutifs(lus), true, 'les trois passages du service sont en échec, le manuels intercalé ne les sépare pas');

    // Veille : seul un passage manuels réussi dans le créneau, le passage planifié a échoué : l'alerte est levée.
    const vus = await depotVeilleReel(d).passagesDepuis(depuis);
    const idsVus = vus.map((p) => (p as unknown as { id: number }).id);
    assert.ok(!idsVus.includes(pm) && !idsVus.includes(tue) && [p1, p3, apres].every((i) => idsVus.includes(i)), `la veille ne lit que les passages du service : ${idsVus}`);
    assert.deepEqual(verifierCreneau({ nom: '11h', debut: new Date(Date.now() - 600_000) }, vus, false), { type: 'passage_manquant', flux: null, detail: 'creneau 11h en echec' });

    // Synthèse : la carte « Dernier passage » ne montre pas le manuels ; la liste, elle, le garde (avec son marqueur).
    assert.ok((await requetePassages(d, null, 10, true)).every((p) => p.comptes?.manuels_seulement === undefined));
    assert.ok((await requetePassages(d, null, 10)).some((p) => p.id === pm));
  });
});

// Lot L9 : campagnes SAV. Critères fermés et requêtes lus en SQL (hors ligne) ; puis, SEULEMENT si L9_TEST_DATABASE_URL pointe une base locale
// jetable, le chemin réel sur Postgres : migrations 0000 à 0015, sélection (aperçu en une requête, exclusions), campagne et cibles, cible `message`
// par le vrai chemin de l'envoi manuel (dépôt réel, Gmail simulé par des outils injectés), passage `campagne` (vrai executerPassage, stockage réel),
// issues écrites, marqueur écarté du suivi, chronologie. `createdb l9_x`, puis L9_TEST_DATABASE_URL=postgres://<role>@localhost:5432/l9_x
// node --test store/campagnes.test.ts, puis `dropdb l9_x`.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/postgres-js';
import { PgDialect } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { empreinteTexte } from '../connectors/gmail-brouillons.ts';
import type { ResultatClassifieur } from '../core/classifieurs.ts';
import { MOTIFS_DU_GRAPHE } from '../core/route/graphe.ts';
import { ROUTES } from '../core/route/types.ts';
import { depotDisjoncteurReel } from '../jobs/disjoncteur.ts';
import { executerPassage, planDuPassage, stockageReel } from '../jobs/passage.ts';
import type { Sources } from '../jobs/passage.ts';
import { depotVeilleReel } from '../jobs/veille.ts';
import { apercuDe, creerCampagne, depotCampagneReel, depotCibleReel, terminerCampagne, traiterCibleMessage } from '../application/lib/campagnes.ts';
import { depotEnvoiManuelReel, preparerEnvoiManuel } from '../application/lib/envoi-manuel.ts';
import type { OutilsEnvoiManuel } from '../application/lib/envoi-manuel.ts';
import {
  APERCU_MAX, CRITERES_VIDES, RefusCritere, ecrireIssuesPassage, issueSuivie, ligneApercu, lireApercu, messagesEnAttente, requeteApercu, requeteCampagnes,
  requeteCiblesARelancer, requeteCiblesDe, requeteEcrireIssue, requeteManuelsDeLaCampagne, requetePrendreCible, suiviDesMessages, validerCriteres,
} from './campagnes.ts';
import { issueCampagne, statutCampagneAffiche } from '../application/lib/libelles.ts';
import { FLUX, clorePassage, demarrerPassage, hacherDemandeur, ouvrir } from './db.ts';
import type { Db } from './db.ts';
import { appliquerMigrations } from './migrer.ts';
import { MOTIF_VERSION_REJEU, requetePassages } from './tableau.ts';
import { dossier as vueDossier, lecteurSql } from './vue-client.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const db = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') }); // paresseux : aucune socket sans requête
const rendu = (q: Parameters<PgDialect['sqlToQuery']>[0]) => new PgDialect().sqlToQuery(q);

describe('critères fermés (lot L9)', () => {
  it('vide : aucun filtre ; valeurs des listes acceptées ; dates de Paris AAAA-MM-JJ', () => {
    assert.deepEqual(validerCriteres({}), CRITERES_VIDES);
    assert.deepEqual(validerCriteres({ flux: FLUX[0], etat: 'ouvert', route: 'exception', motif: MOTIFS_DU_GRAPHE[0], exception: 'oui', du: '2026-11-01', au: '2026-11-12', commande: 'non' }), {
      flux: FLUX[0], etat: 'ouvert', route: 'exception', motif: MOTIFS_DU_GRAPHE[0], exception: 'oui', du: '2026-11-01', au: '2026-11-12', commande: 'non',
    });
    assert.deepEqual(validerCriteres({ flux: '  ', etat: '' }), CRITERES_VIDES, 'vide = absent');
  });

  it('toute valeur hors liste est refusée (jamais ignorée ni passée à la requête)', () => {
    const cas: [string, string, string][] = [
      ['flux', 'flux_99', 'flux_inconnu'], ['flux', "flux_1' or 1=1", 'flux_inconnu'], ['etat', 'tous', 'etat_inconnu'], ['route', 'envoi', 'route_inconnu'],
      ['motif', 'motif_invente', 'motif_inconnu'], ['exception', 'vrai', 'exception_inconnu'], ['commande', '1', 'commande_inconnu'],
      ['du', '2026-13-01', 'du_invalide'], ['du', '2026-02-30', 'du_invalide'], ['au', '12/11/2026', 'au_invalide'],
    ];
    for (const [k, v, code] of cas) {
      assert.throws(() => validerCriteres({ [k]: v }), (e: unknown) => e instanceof RefusCritere && e.code === code, `${k}=${v}`);
    }
    assert.throws(() => validerCriteres({ du: '2026-11-12', au: '2026-11-01' }), (e: unknown) => e instanceof RefusCritere && e.code === 'dates_inversees');
    for (const r of ROUTES) assert.equal(validerCriteres({ route: r }).route, r);
  });
});

describe('aperçu : une requête (lot L9)', () => {
  it('SQL : corrélations qualifiées en clair, valeurs en paramètres, listes « jamais deux réponses » de la relance, 101 lignes au plus', () => {
    const q = rendu(requeteApercu({ ...CRITERES_VIDES, flux: 'flux_1', route: 'exception', motif: 'm', du: '2026-11-01', au: '2026-11-02', etat: 'ouvert', commande: 'oui', exception: 'non' }, new Date('2026-11-12T10:00:00Z')));
    assert.match(q.sql, /"e"\."fil_id" = "cible"\."fil_id" and "e"\."statut" in \('planifie', 'prevu', 'ambigu'\)/);
    assert.match(q.sql, /"m"\."fil_id" = "cible"\."fil_id" and "m"\."statut" in \('brouillon_prevu', 'planifie', 'prevu', 'ambigu'\)/);
    assert.match(q.sql, /"td"\."fil_id" = "cible"\."fil_id" and "t"\."code_action" = 'F1' and "t"\."statut" in \('prevu', 'ambigu'\)/);
    assert.match(q.sql, /"x"\."dossier_id" = "d"\."id" and not "x"\."version_routeur" like \$\d+ order by "x"\."decide_le" desc, "x"\."id" desc limit 1\) as "der"/);
    assert.ok(q.params.includes(MOTIF_VERSION_REJEU), 'le motif de rejeu partagé (store/tableau.ts), en paramètre');
    assert.match(q.sql, /case when "d"\."demandeur_hache" is null then null else dense_rank\(\) over \(order by "d"\."demandeur_hache"\) end::int as "groupe_demandeur"/);
    assert.match(q.sql, /coalesce\("der"\."fil_id", \(select "df"\."fil_id" from "dossiers_fils" as "df" inner join "fils" as "f" on "f"\."id" = "df"\."fil_id"\s+where "df"\."dossier_id" = "d"\."id" order by "f"\."maj_le" desc, "f"\."id" desc limit 1\)\)/);
    assert.match(q.sql, /where "d"\."flux" = \$\d+ and \(not \("d"\."clos_le" is not null or \("d"\."maj_le" <= \$\d+::timestamptz and not \(exists \(select 1 from "conversations" "cro" where "cro"\."dossier_id" = "d"\."id" .+? "tro"\."dossier_id" = "d"\."id" .+?\)\)\)\)\) and "der"\."route" = \$\d+ and "der"\."motif" = \$\d+ and "der"\."route_aujourdhui" is distinct from 'exception' and "d"\."maj_le" >= \$\d+ and "d"\."maj_le" < \$\d+ and "d"\."commande" is not null\s+order by "d"\."maj_le" desc, "d"\."id" desc\s+limit \$\d+$/);
    // G13-LECTURES : « ouvert » suit la règle d'estClos (closEnSql), corrélée au dossier « d » : une réclamation Futurlog ouverte le garde ouvert.
    assert.ok(q.params.includes('flux_1') && q.params.includes('exception') && q.params.includes('m') && q.params.includes(APERCU_MAX + 1));
    // Jours de Paris : 1er novembre 2026 à minuit (UTC+1) et lendemain du 2.
    assert.ok(q.params.includes('2026-10-31T23:00:00.000Z') && q.params.includes('2026-11-02T23:00:00.000Z'));
    assert.doesNotMatch(q.sql, /"demandeur_hache" as|texte|adresse/, 'jamais l\'empreinte ni un texte : la présence du demandeur seulement');
    assert.match(rendu(requeteApercu(CRITERES_VIDES, new Date())).sql, /where true\s+order by/);
  });

  it('ligne lue : tableaux du pilote ou texte {a,b}, dates en chaîne ISO (sérialiseur transparent)', () => {
    const l = ligneApercu({ dossier_id: '4', avec_demandeur: true, flux: null, commande: null, maj_le: '2026-11-10 10:00:00+00', clos_le: null, fil_id: 'f', nb_fils: 2,
      route: null, motif: null, route_aujourdhui: null, autos: '{planifie}', manuels: [], tickets_f1: '{}', groupe_demandeur: '3' });
    assert.equal(l.groupeDemandeur, 3);
    assert.equal(ligneApercu({ dossier_id: 5, groupe_demandeur: null }).groupeDemandeur, null);
    assert.deepEqual([l.dossierId, l.autos, l.manuels, l.ticketsF1, l.nbFils, l.majLe.toISOString()], [4, ['planifie'], [], [], 2, '2026-11-10T10:00:00.000Z']);
  });

  it('prise d\'une cible : sans issue, ou `en_cours` depuis plus de 2 minutes ; issue écrite une fois ; cibles à relancer : type relance, sans issue', () => {
    const p = requetePrendreCible(db, 3, 'f', new Date('2026-11-12T10:00:00Z')).toSQL();
    assert.match(p.sql, /set "issue" = \$1, "maj_le" = now\(\) where \("campagnes_cibles"\."campagne_id" = \$2 and "campagnes_cibles"\."fil_id" = \$3 and \("campagnes_cibles"\."issue" is null or \("campagnes_cibles"\."issue" = \$4 and "campagnes_cibles"\."maj_le" < \$5\)\)\) returning "dossier_id", "fil_id"$/);
    assert.deepEqual(p.params, ['en_cours', 3, 'f', 'en_cours', '2026-11-12T09:58:00.000Z']);
    const e = requeteEcrireIssue(db, 3, 'f', 'Refus_Texte vide!').toSQL();
    assert.equal(e.params[0], 'refus_texte_vide_', 'issue courte et nommée, jamais un texte');
    assert.match(e.sql, /\("campagnes_cibles"\."issue" is null or "campagnes_cibles"\."issue" = \$\d\)/);
    const r = requeteCiblesARelancer(db, 9).toSQL();
    assert.match(r.sql, /where \("campagnes"\."id" = \$1 and "campagnes"\."type" = \$2 and "campagnes_cibles"\."issue" is null\)/);
    assert.deepEqual(r.params, [9, 'relance']);
    assert.match(requeteCampagnes(db, 50).toSQL().sql, /"cc"\."campagne_id" = "campagnes"\."id" group by 1/);
  });
});

const URL_BASE = process.env.L9_TEST_DATABASE_URL;
describe('lot L9 sur Postgres réel jetable', { skip: URL_BASE === undefined ? 'L9_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  let d: Db;
  const BOITE = 'sav@browx.example';
  const ADMIN = 'admin@exemple.test';
  const F = ['18c2a3b4d5e6f7a1', '18c2a3b4d5e6f7a2', '18c2a3b4d5e6f7a3']; // F[2] aura un envoi automatique planifié
  const cliente = (i: number) => `cliente${i}@exemple.test`;
  const TEXTE = 'Bonjour,\nLe transporteur annonce un retard de deux jours.';

  before(async () => {
    base = ouvrir(URL_BASE!);
    d = base.db;
    await appliquerMigrations(d);
  });
  after(async () => {
    await base.fermer();
  });

  const message = (i: number): MessageGmail => ({
    id: `c${i}`, labelIds: [], date: Date.parse('2026-11-10T07:00:00Z'), entetes: { 'message-id': `<c${i}@client.test>` },
    de: { nom: 'Cliente Test', adresse: cliente(i) }, repondreA: null, a: [], objet: 'Ma commande',
    texte: 'Bonjour, où en est ma commande 15400 ? Je ne la vois pas arriver. Merci', piecesJointes: false,
  });
  const filDe = (id: string): FilGmail => ({ id, historyId: '5', messages: [message(F.indexOf(id))] } as FilGmail);
  const classe: ResultatClassifieur = {
    ok: true, modele: 'faux', usage: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 },
    sortie: { intention: 'suivi_colis', sousType: null, numero: '15400', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [], passages: ['où en est ma commande 15400'], raisonSociale: null },
  };
  const listes: string[] = [];
  const lus: string[] = [];
  const sources: Sources = {
    listerFils: async (q) => (listes.push(q), F.map((id) => ({ id, historyId: null }))),
    lireFil: async (id) => (lus.push(id), filDe(id)),
    lireExpeditions: async () => [],
    commandeParNom: async () => null,
    commandesDuClient: async () => [],
    classifierA: async () => classe,
    classifierB: async () => classe,
  };
  const brouillons: string[] = [];
  const outils: OutilsEnvoiManuel = {
    boite: BOITE,
    lireFil: async (id) => ({ etat: 'ok', valeur: filDe(id) }),
    creerBrouillon: async (q) => (brouillons.push(q.filId), { id: `d-${q.filId}`, threadId: q.filId }),
    supprimerBrouillon: async () => 'supprime',
  };
  const dossierDe = async (fil: string) => (await base.sql`select dossier_id from dossiers_fils where fil_id = ${fil}`)[0]!.dossier_id as number;

  it('migrations 0000 à 0015 : tables et contraintes (1 à 50 cibles, empreinte selon le type, issue courte)', async () => {
    // Lot L12 : présence des migrations attendues (0000 à 0015, lues dans le journal sur disque), jamais leur nombre : tient à la prochaine migration.
    const journal = JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { tag: string; when: number }[] };
    const attendues = journal.entries.filter((e) => e.tag <= '0015_campagnes');
    assert.equal(attendues.length, 16);
    const passees = new Set((await base.sql`select created_at::text as c from drizzle.__drizzle_migrations`).map((r) => r.c as string));
    for (const e of attendues) assert.ok(passees.has(String(e.when)), `migration ${e.tag} appliquée`);
    await assert.rejects(base.sql`insert into campagnes (type, auteur, criteres, empreinte, nb_cibles) values ('message', ${ADMIN}, '{}'::jsonb, null, 1)`, /campagnes_empreinte/);
    await assert.rejects(base.sql`insert into campagnes (type, auteur, criteres, empreinte, nb_cibles) values ('relance', ${ADMIN}, '{}'::jsonb, null, 51)`, /campagnes_nb_cibles/);
    await assert.rejects(base.sql`insert into campagnes (type, auteur, criteres, empreinte, nb_cibles) values ('relance', ${ADMIN}, '{}'::jsonb, 'e', 1)`, /campagnes_empreinte/);
    await assert.rejects(base.sql`insert into campagnes (type, auteur, criteres, empreinte, nb_cibles) values ('masse', ${ADMIN}, '{}'::jsonb, null, 1)`, /campagnes_type/);
    const [col] = await base.sql`select is_nullable from information_schema.columns where table_name = 'envois_manuels' and column_name = 'campagne_id'`;
    assert.equal(col!.is_nullable, 'YES');
  });

  it('sélection : trois dossiers décidés par le vrai passage, un sans demandeur ; aperçu en une requête avec ses exclusions', async () => {
    const passageId = await demarrerPassage(d, 'ombre', false);
    const bilan = await executerPassage(sources, stockageReel(d), {
      boite: BOITE, maintenant: new Date('2026-11-10T10:00:00Z'), curseur: null, passageId, passage: '11h', versionRouteur: 'routeur-l9', journal: () => {},
    });
    await clorePassage(d, passageId, { statut: 'reussi', comptes: bilan.comptes });
    assert.equal(bilan.comptes.decisions, 3);
    // F[2] : un envoi automatique planifié (jamais deux réponses).
    const [dec] = await base.sql`select id from decisions where fil_id = ${F[2]!}`;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut)
      values (${passageId}, ${dec!.id}, ${F[2]!}, 'c2', 'T6', 'T6', '<e-l9@browx.example>', 'planifie')`;
    // Dossier sans demandeur, sur son propre fil.
    await base.sql`insert into fils (id) values ('18c2a3b4d5e6f7a9')`;
    const [sans] = await base.sql`insert into dossiers (demandeur_hache, maj_le) values (null, '2026-11-10T09:00:00Z') returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${sans!.id}, '18c2a3b4d5e6f7a9')`;

    const lignes = await lireApercu(d, CRITERES_VIDES, new Date('2026-11-12T10:00:00Z'));
    const a = apercuDe(lignes);
    const parFil = Object.fromEntries(a.lignes.map((l) => [l.filId, l.exclusion]));
    assert.deepEqual(parFil, { [F[0]!]: null, [F[1]!]: null, [F[2]!]: 'envoi_automatique_en_attente', '18c2a3b4d5e6f7a9': 'sans_demandeur' });
    assert.deepEqual(a.cibles.map((c) => c.filId).sort(), [F[0], F[1]]);
    // Critère de route : la dernière décision (ombre) ; une route absente ne rend rien.
    const routes = new Set(lignes.filter((l) => l.route !== null).map((l) => l.route));
    assert.equal(routes.size, 1);
    assert.equal((await lireApercu(d, { ...CRITERES_VIDES, route: [...routes][0] as never }, new Date('2026-11-12T10:00:00Z'))).length, 3);
    assert.equal((await lireApercu(d, { ...CRITERES_VIDES, route: ROUTES.find((r) => !routes.has(r))! }, new Date('2026-11-12T10:00:00Z'))).length, 0);
    assert.equal((await lireApercu(d, { ...CRITERES_VIDES, etat: 'clos' }, new Date('2026-11-12T10:00:00Z'))).length, 0);
    assert.equal((await lireApercu(d, { ...CRITERES_VIDES, du: '2026-11-11' }, new Date('2026-11-12T10:00:00Z'))).length, 0);
    assert.equal((await lireApercu(d, { ...CRITERES_VIDES, au: '2026-11-10' }, new Date('2026-11-12T10:00:00Z'))).length, 4);
  });

  it('création : nombre confirmé = nombre recalculé, campagne, cibles et journal dans une transaction ; texte jamais en base', async () => {
    const dep = depotCampagneReel(d);
    const q = { role: 'admin' as const, auteur: ADMIN, type: 'message', criteres: CRITERES_VIDES, confirme: true, nombre: 3, texte: TEXTE, maintenant: new Date('2026-11-12T10:00:00Z') };
    await base.sql`insert into parametres (cle, valeur) values ('envoi_manuel_actif', 'oui') on conflict (cle) do update set valeur = 'oui'`;
    assert.deepEqual(await creerCampagne(dep, q), { ok: false, code: 'selection_changee' });
    assert.deepEqual(await creerCampagne(dep, { ...q, role: 'equipe', nombre: 2 }), { ok: false, code: 'reserve_admin' });
    const r = await creerCampagne(dep, { ...q, nombre: 2 });
    assert.equal(r.ok, true);
    const id = (r as { id: number }).id;
    const [c] = await base.sql`select type, auteur, empreinte, nb_cibles, statut, criteres from campagnes where id = ${id}`;
    assert.deepEqual([c!.type, c!.auteur, c!.empreinte, c!.nb_cibles, c!.statut], ['message', ADMIN, empreinteTexte(TEXTE), 2, 'en_cours']);
    assert.doesNotMatch(JSON.stringify(await base.sql`select * from campagnes`), /retard/);
    const j = await base.sql`select auteur, avant, apres, motif from journal_reglages where cle = 'campagne'`;
    assert.deepEqual(j.map((x) => [x.auteur, x.avant, x.apres, x.motif]), [[ADMIN, 'message', `${id}:2`, 'demande']]);
    assert.deepEqual((await requeteCiblesDe(d, id)).map((x) => [x.filId, x.issue]).sort(), [[F[0], null], [F[1], null]]);
  });

  it('`message` : chaque cible par le vrai chemin de l\'envoi manuel (ligne envois_manuels avec campagne_id et la même empreinte) ; jamais deux fois', async () => {
    const [{ id }] = await base.sql`select id from campagnes where type = 'message'` as unknown as [{ id: number }];
    const cible = depotCibleReel(d);
    const manuel = depotEnvoiManuelReel(d);
    const q = { role: 'admin' as const, auteur: ADMIN, campagneId: id, filId: F[0]!, texte: TEXTE, maintenant: new Date() };
    assert.deepEqual(await traiterCibleMessage(cible, manuel, outils, { ...q, texte: `${TEXTE} !` }), { ok: false, code: 'texte_different' });
    assert.deepEqual(await traiterCibleMessage(cible, manuel, outils, q), { ok: true, issue: 'planifie' });
    const [l] = await base.sql`select campagne_id, empreinte, statut, dossier_id, auteur from envois_manuels where fil_id = ${F[0]!}`;
    assert.deepEqual([l!.campagne_id, l!.empreinte, l!.statut, l!.dossier_id, l!.auteur], [id, empreinteTexte(TEXTE), 'planifie', await dossierDe(F[0]!), ADMIN]);
    assert.deepEqual(await traiterCibleMessage(cible, manuel, outils, q), { ok: false, code: 'cible_deja_traitee' });
    assert.deepEqual(brouillons, [F[0]], 'un seul brouillon');
    // Reprise : cible restée `en_cours` (onglet fermé après le brouillon) : l'issue vient de la ligne existante, aucun second brouillon.
    await base.sql`update campagnes_cibles set issue = 'en_cours', maj_le = now() - interval '5 minutes' where campagne_id = ${id} and fil_id = ${F[0]!}`;
    assert.deepEqual(await traiterCibleMessage(cible, manuel, outils, q), { ok: true, issue: 'manuel_planifie' });
    assert.deepEqual(brouillons, [F[0]]);
    // Jamais deux réponses (même refus que L6) : un envoi automatique planifié apparaît sur F[1] après la sélection.
    const [dec] = await base.sql`select id, passage_id from decisions where fil_id = ${F[1]!}`;
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut)
      values (${dec!.passage_id}, ${dec!.id}, ${F[1]!}, 'c1', 'T6', 'T6', '<e2-l9@browx.example>', 'planifie')`;
    assert.deepEqual(await traiterCibleMessage(cible, manuel, outils, { ...q, filId: F[1]! }), { ok: true, issue: 'refus_reponse_automatique_en_attente' });
    assert.deepEqual(brouillons, [F[0]]);
    await base.sql`update envois set statut = 'annule' where message_id = '<e2-l9@browx.example>'`;
    const issues = Object.fromEntries((await requeteCiblesDe(d, id)).map((x) => [x.filId, x.issue]));
    assert.deepEqual(issues, { [F[0]!]: 'manuel_planifie', [F[1]!]: 'refus_reponse_automatique_en_attente' });
  });

  it('`relance` : passage `campagne` (vrai executerPassage, stockage réel) sur les seules cibles, issues écrites, campagne close, aucune liste', async () => {
    // F[0] a maintenant une ligne manuelle en attente : la sélection l'exclut ; seule F[1] est ciblée.
    const r = await creerCampagne(depotCampagneReel(d), { role: 'admin', auteur: ADMIN, type: 'relance', criteres: CRITERES_VIDES, confirme: true, nombre: 1, texte: null, maintenant: new Date('2026-11-12T10:00:00Z') });
    assert.equal(r.ok, true);
    const id = (r as { id: number }).id;
    const cibles = (await requeteCiblesARelancer(d, id)).map((x) => x.filId);
    assert.deepEqual(cibles, [F[1]]);
    // Jamais deux réponses AU PASSAGE, pas seulement à l'aperçu : une cible déjà bloquée (ici F[0], sa ligne manuelle en attente, ajoutée à la
    // main aux cibles) est refusée par le passage, avec une issue nommée ; aucune décision nouvelle pour F[0]. Le blocage né APRÈS la sélection,
    // posé par le verbe de L6, est prouvé plus bas.
    const [m0] = await base.sql`select dossier_id from campagnes_cibles where fil_id = ${F[0]!} limit 1`;
    await base.sql`insert into campagnes_cibles (campagne_id, dossier_id, fil_id) values (${id}, ${m0!.dossier_id as number}, ${F[0]!})`;
    const toutes = (await requeteCiblesARelancer(d, id)).map((x) => x.filId).sort();
    assert.deepEqual(toutes, [F[0], F[1]].sort());
    const decisionsF0 = (await base.sql`select count(*)::int as n from decisions where fil_id = ${F[0]!}`)[0]!.n;
    const plan = planDuPassage('campagne', 'ombre', null);
    const passageId = await demarrerPassage(d, 'ombre', false, plan.marqueur);
    const nbListes = listes.length;
    lus.length = 0;
    const bilan = await executerPassage(sources, stockageReel(d), {
      boite: BOITE, maintenant: new Date('2026-11-12T10:00:00Z'), curseur: null, passageId, passage: null, versionRouteur: 'routeur-l9', fils: toutes, journal: () => {},
    });
    assert.equal(listes.length, nbListes, 'aucune liste de fils');
    assert.deepEqual([...lus].sort(), toutes, 'les cibles seules');
    assert.equal(await ecrireIssuesPassage(d, id, bilan.issues!), 2);
    await clorePassage(d, passageId, { statut: 'reussi', comptes: bilan.comptes });
    const issues = new Map((await requeteCiblesDe(d, id)).map((x) => [x.filId, x.issue]));
    assert.match(issues.get(F[1]!)!, /^decide_/);
    assert.equal(issues.get(F[0]!), 'relance_refusee_message_manuel_en_attente');
    assert.equal((await base.sql`select count(*)::int as n from decisions where fil_id = ${F[0]!}`)[0]!.n, decisionsF0, 'aucune décision pour la cible bloquée');
    assert.equal((await base.sql`select statut from campagnes where id = ${id}`)[0]!.statut, 'terminee');
    const vers = await base.sql`select version_routeur from decisions where fil_id = ${F[1]!} order by id`;
    assert.deepEqual(vers.map((v) => v.version_routeur), ['routeur-l9', `routeur-l9+fil:${passageId}`]);
    assert.equal((await requeteCiblesARelancer(d, id)).length, 0, 'plus rien à relancer');
    // Campagne `message` : jamais lue par le passage.
    const [m] = await base.sql`select id from campagnes where type = 'message'`;
    assert.equal((await requeteCiblesARelancer(d, m!.id as number)).length, 0);
  });

  it('passage campagne : écarté de la veille, du disjoncteur et de la carte « Dernier passage », même tué en cours de route ; gardé dans la liste', async () => {
    const depuis = new Date(Date.now() - 3_600_000);
    const pc = await demarrerPassage(d, 'ombre', false, { campagne_seulement: 1 });
    const apres = await demarrerPassage(d, 'ombre', true); // `pc` tué : interrompu, marqueur intact
    await clorePassage(d, apres, { statut: 'reussi', comptes: {} });
    assert.deepEqual((await base.sql`select statut, erreur, comptes from passages where id = ${pc}`).map((p) => [p.statut, p.erreur, p.comptes]), [['echec', 'interrompu', { campagne_seulement: 1 }]]);
    const ids = (await base.sql`select id from passages where comptes->>'campagne_seulement' is not null`).map((r) => r.id as number);
    assert.ok(ids.length >= 2 && ids.includes(pc));
    assert.deepEqual((await depotDisjoncteurReel(d).passagesDepuis(depuis)).map((p) => p.id).filter((i) => ids.includes(i)), []);
    const veille = (await depotVeilleReel(d).passagesDepuis(depuis)).map((p) => (p as unknown as { id: number }).id);
    assert.deepEqual(veille.filter((i) => ids.includes(i)), []);
    assert.ok(veille.includes(apres));
    assert.ok((await requetePassages(d, null, 50, true)).every((p) => p.comptes?.campagne_seulement === undefined));
    assert.ok((await requetePassages(d, null, 50)).some((p) => p.id === pc));
  });

  it('chronologie du dossier : appartenance à chaque campagne (type, auteur, issue), jamais le texte ; liste avec issues comptées', async () => {
    const v = await vueDossier(lecteurSql(d), await dossierDe(F[1]!));
    const camps = v!.chronologie.filter((e) => e.genre === 'campagne');
    assert.deepEqual(camps.map((e) => (e.genre === 'campagne' ? [e.type, e.auteur, e.filId, e.issue?.replace(/^decide_.*/, 'decide')] : [])),
      [['message', ADMIN, F[1], 'refus_reponse_automatique_en_attente'], ['relance', ADMIN, F[1], 'decide']]);
    const liste = await requeteCampagnes(d, 10);
    assert.equal(liste.length, 2);
    // Lot L12 : l'issue d'une cible `message` est le sort de son message (sa ligne envois_manuels), jamais « planifié » pour toujours.
    assert.deepEqual(liste.find((c) => c.type === 'message')!.issues, { message_planifie: 1, refus_reponse_automatique_en_attente: 1 });
    assert.equal(hacherDemandeur(cliente(0)) !== null, true);
  });

  it('suivi d\'une campagne `message` (lot L12) : planifié, envoyé, annulé, échec, incertain lus dans envois_manuels ; « terminée » seulement sans envoi en attente', async () => {
    const [{ id }] = await base.sql`select id from campagnes where type = 'message'` as unknown as [{ id: number }];
    const [ligne] = await base.sql`select id, statut from envois_manuels where campagne_id = ${id} and fil_id = ${F[0]!}`;
    assert.equal(ligne!.statut, 'planifie');
    const lire = async () => {
      const suivi = suiviDesMessages(await requeteManuelsDeLaCampagne(d, id));
      const cibles = await requeteCiblesDe(d, id);
      const c = (await requeteCampagnes(d, 10)).find((x) => x.id === id)!;
      return { issues: cibles.map((x) => issueSuivie('message', x.issue, suivi.get(x.filId))), attente: messagesEnAttente(suivi), liste: c.enAttente, listeIssues: c.issues };
    };
    let r = await lire();
    assert.deepEqual([r.issues.sort(), r.attente, r.liste], [['message_planifie', 'refus_reponse_automatique_en_attente'], 1, 1]);
    // La campagne close (chaque cible a son issue) mais son message attend : jamais « terminée » à l'écran.
    assert.equal(statutCampagneAffiche('terminee', r.attente).libelle, 'envois en attente (1)');
    assert.equal(issueCampagne('message_planifie').libelle, 'message planifié');
    try {
      for (const [statut, libelle] of [['envoye', 'message envoyé'], ['annule', 'message annulé'], ['echec', 'message en échec'], ['ambigu', 'message d\'issue incertaine']] as const) {
        await base.sql`update envois_manuels set statut = ${statut} where id = ${ligne!.id}`;
        r = await lire();
        assert.ok(r.issues.includes(`message_${statut}`), statut);
        assert.deepEqual(r.listeIssues, { [`message_${statut}`]: 1, refus_reponse_automatique_en_attente: 1 });
        assert.equal(issueCampagne(`message_${statut}`).libelle, libelle);
        assert.deepEqual([r.attente, r.liste], [0, 0]);
        assert.equal(statutCampagneAffiche('terminee', r.attente).libelle, 'terminée');
      }
    } finally {
      await base.sql`update envois_manuels set statut = 'planifie' where id = ${ligne!.id}`; // la suite du fichier lit encore cette ligne en attente
    }
    // Une campagne `relance` garde l'issue écrite par son passage.
    assert.equal(issueSuivie('relance', 'decide_flux_1', 'envoye'), 'decide_flux_1');
  });

  it('`relance` : blocage né APRÈS la sélection, posé par le verbe de L6 (preparerEnvoiManuel) ; le passage le refuse, aucune décision', async () => {
    const now = new Date('2026-11-12T10:00:00Z');
    const a = apercuDe(await lireApercu(d, CRITERES_VIDES, now));
    assert.deepEqual(a.cibles.map((c) => c.filId), [F[1]], 'F[1] seul est libre à la sélection');
    const r = await creerCampagne(depotCampagneReel(d), { role: 'admin', auteur: ADMIN, type: 'relance', criteres: CRITERES_VIDES, confirme: true, nombre: 1, texte: null, maintenant: now });
    assert.equal(r.ok, true);
    const id = (r as { id: number }).id;
    const m = await preparerEnvoiManuel(depotEnvoiManuelReel(d), outils, { auteur: ADMIN, dossierId: await dossierDe(F[1]!), filId: F[1]!, texte: TEXTE, maintenant: new Date() });
    assert.equal(m.issue, 'accepte');
    const avant = (await base.sql`select count(*)::int as n from decisions where fil_id = ${F[1]!}`)[0]!.n;
    const passageId = await demarrerPassage(d, 'ombre', false, planDuPassage('campagne', 'ombre', null).marqueur);
    const bilan = await executerPassage(sources, stockageReel(d), {
      boite: BOITE, maintenant: now, curseur: null, passageId, passage: null, versionRouteur: 'routeur-l9', fils: [F[1]!], journal: () => {},
    });
    await ecrireIssuesPassage(d, id, bilan.issues!);
    await clorePassage(d, passageId, { statut: 'reussi', comptes: bilan.comptes });
    assert.equal((await requeteCiblesDe(d, id))[0]!.issue, 'relance_refusee_message_manuel_en_attente');
    assert.equal((await base.sql`select count(*)::int as n from decisions where fil_id = ${F[1]!}`)[0]!.n, avant);
  });

  // La cliente réécrit dans le même fil après la clôture de son dossier : un second dossier naît sur le même fil (store/dossiers.ts).
  const G0 = '18c2a3b4d5e6f7c1';
  const msgG = (id: string, iso: string): MessageGmail => ({ ...message(0), id, date: Date.parse(iso), entetes: { 'message-id': `<${id}@client.test>` }, de: { nom: 'Cliente G', adresse: 'g0@exemple.test' } });
  let messagesG = [msgG('g1', '2026-10-01T07:00:00Z')];
  const sourcesG: Sources = { ...sources, listerFils: async () => [{ id: G0, historyId: null }], lireFil: async (id) => ({ id, historyId: String(messagesG.length), messages: messagesG } as FilGmail) };
  async function passageG(iso: string): Promise<void> {
    const id = await demarrerPassage(d, 'ombre', false);
    const b = await executerPassage(sourcesG, stockageReel(d), { boite: BOITE, maintenant: new Date(iso), curseur: null, passageId: id, passage: '11h', versionRouteur: 'routeur-l9', journal: () => {} });
    await clorePassage(d, id, { statut: 'reussi', comptes: b.comptes });
  }
  let campagneG = 0;

  it('un fil dans deux dossiers (par deux vrais passages) : une seule cible, le dossier le plus récent ; l\'autre exclu `fil_deja_cible` ; création sans violation de clé', async () => {
    await passageG('2026-10-01T09:00:00Z');
    messagesG = [...messagesG, msgG('g2', '2026-11-10T07:00:00Z')];
    await passageG('2026-11-10T09:00:00Z'); // 40 jours après : au-delà de JOURS_CLOTURE_DOSSIER
    const dossiersG = (await base.sql`select df.dossier_id from dossiers_fils df where df.fil_id = ${G0} order by 1`).map((x) => x.dossier_id as number);
    assert.equal(dossiersG.length, 2);
    const now = new Date('2026-11-12T10:00:00Z');
    const a = apercuDe(await lireApercu(d, CRITERES_VIDES, now));
    assert.deepEqual(a.lignes.filter((l) => l.filId === G0).map((l) => [l.dossierId, l.exclusion]), [[dossiersG[1], null], [dossiersG[0], 'fil_deja_cible']]);
    assert.deepEqual(a.cibles, [{ dossierId: dossiersG[1], filId: G0 }]);
    const r = await creerCampagne(depotCampagneReel(d), { role: 'admin', auteur: ADMIN, type: 'message', criteres: CRITERES_VIDES, confirme: true, nombre: 1, texte: TEXTE, maintenant: now });
    assert.equal(r.ok, true);
    campagneG = (r as { id: number }).id;
  });

  it('fin d\'une campagne `message` refusée (`cibles_restantes`) tant qu\'une cible est en cours (onglet fermé en route) ; aucune cible abandonnée', async () => {
    assert.equal((await requetePrendreCible(d, campagneG, G0, new Date())).length, 1); // l'onglet prend G0 puis se ferme
    assert.deepEqual(await terminerCampagne(depotCibleReel(d), { role: 'admin', campagneId: campagneG }), { ok: false, code: 'cibles_restantes' });
    assert.equal((await base.sql`select statut from campagnes where id = ${campagneG}`)[0]!.statut, 'en_cours', 'la reprise reste offerte');
    await requeteEcrireIssue(d, campagneG, G0, 'planifie');
    assert.deepEqual(await terminerCampagne(depotCibleReel(d), { role: 'admin', campagneId: campagneG }), { ok: true, lancer: true });
    assert.deepEqual(await terminerCampagne(depotCibleReel(d), { role: 'admin', campagneId: campagneG }), { ok: true, lancer: false });
  });

  it('une cliente, deux dossiers ouverts sur deux fils : une seule cible (le plus récent), l\'autre exclu `meme_demandeur` ; jamais l\'empreinte rendue', async () => {
    const h = hacherDemandeur('h@exemple.test');
    const H = ['18c2a3b4d5e6f7d1', '18c2a3b4d5e6f7d2'];
    const ids: number[] = [];
    for (const [i, fil] of H.entries()) {
      await base.sql`insert into fils (id) values (${fil})`;
      const [x] = await base.sql`insert into dossiers (demandeur_hache, maj_le) values (${h}, ${`2026-11-11T0${8 + i}:00:00Z`}) returning id`;
      await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${x!.id}, ${fil})`;
      ids.push(x!.id as number);
    }
    const lus = await lireApercu(d, CRITERES_VIDES, new Date('2026-11-12T10:00:00Z'));
    assert.doesNotMatch(JSON.stringify(lus), new RegExp(h!), 'jamais l\'empreinte du demandeur');
    const a = apercuDe(lus);
    assert.deepEqual(a.lignes.filter((l) => H.includes(l.filId!)).map((l) => [l.filId, l.exclusion]), [[H[1], null], [H[0], 'meme_demandeur']]);
    assert.deepEqual(a.cibles.filter((c) => H.includes(c.filId)), [{ dossierId: ids[1], filId: H[1] }]);
  });
});

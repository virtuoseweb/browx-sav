// Traiter une exception, acquitter une alerte (lot L11). Deux parties :
// 1. gardes de source, sans base : « traitée » et « acquittée » sont des états de vue, jamais lus par le moteur, sauf une lecture fermante nommée ;
// 2. comportement sur une vraie base Postgres, joué seulement quand SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée
//    (node store/migrer.ts) ; sans elle, rien ne tourne (la suite racine n'a pas de base). Données synthétiques, tables vidées au début.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { and, eq } from 'drizzle-orm';
import { compteurs as compteursCanvas } from './canvas.ts';
import { lireEtatsDisjoncteur, ouvrir, requeteAlerteRecente, requeteAlertesAEnvoyer, requeteDecision, requeteDecisionsDepuis } from './db.ts';
import type { Base } from './db.ts';
import * as s from './schema.ts';
import { requeteComptesAlertes, requeteComptesExceptions, requeteExceptions } from './tableau.ts';
import { RefusTraitement, acquitterAlerte, marqueDeLaDecision, marquerTraitee, rouvrirException } from './traitement.ts';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const ETATS_DE_VUE = /exceptions_traitees|exceptionsTraitees|acquittee_le|acquitteeLe|acquittee_par|acquitteePar|marqueEnBase|exceptionNonTraitee|suiteEnBase|marquerTraitee|acquitterAlerte/;

// Fichiers du moteur et de ses lectures : tout .ts hors tests, hors schéma et hors les deux modules de la vue (tableau.ts lit, traitement.ts écrit).
const MODULES_DE_LA_VUE = new Set(['store/schema.ts', 'store/tableau.ts', 'store/traitement.ts']);
function fichiersDuMoteur(racine: string): string[] {
  const sortie: string[] = [];
  const parcourir = (dossier: string) => {
    for (const nom of readdirSync(`${racine}/${dossier}`)) {
      const chemin = `${dossier}/${nom}`;
      if (statSync(`${racine}/${chemin}`).isDirectory()) { if (nom !== 'node_modules' && nom !== 'migrations') parcourir(chemin); continue; }
      if (/\.ts$/.test(nom) && !/\.(test|spec)\.ts$/.test(nom) && !MODULES_DE_LA_VUE.has(chemin)) sortie.push(chemin);
    }
  };
  for (const d of ['jobs', 'core', 'connectors', 'store']) parcourir(d);
  return sortie;
}
// TRAITEE-PAR-L-EQUIPE-1223, seules exceptions : la reprise lit « Traité » pour NE PAS répondre à une demande que l'équipe vient de clore à la main. Le texte
// exact est exigé (un `not exists`, donc jamais une raison d'écrire) et retiré une seule fois : toute autre lecture de ces états reste refusée.
const LECTURES_FERMANTES = new Map([['store/dernier-auteur.ts',
  'sql`not exists (select 1 from "exceptions_traitees" "xt" join "decisions" "xm2" on "xm2"."id" = "xt"."decision_id" where "xm2"."fil_id" = ${fils.id} and "xt"."traitee_le" >= ${fils.dernierMessageLe})`'],
  // SUITE-PORTAIL-1223, même règle : une demande marquée « Traité » après la nouvelle de Futurlog ne reçoit pas de suite.
  ['store/redaction-envoi.ts', 'not exists (select 1 from exceptions_traitees xt join decisions d on d.id = xt.decision_id join dossiers_fils df on df.fil_id = d.fil_id where df.dossier_id = p.dossier_id and xt.traitee_le >= m.le)']]);
const sansLectureFermante = (chemin: string, texte: string): string => texte.replace(LECTURES_FERMANTES.get(chemin) ?? '', () => '');
// Fichiers du moteur qui mentionnent un état de vue ; store/ ne compte que ses modules « moteur » : la vue client, les envois manuels, etc. n'y touchent pas non plus.
export function fautifs(racine: string, lire: (chemin: string) => string = (c) => readFileSync(`${racine}/${c}`, 'utf8')): string[] {
  return fichiersDuMoteur(racine).filter((c) => ETATS_DE_VUE.test(sansLectureFermante(c, lire(c))));
}

describe('aucune fuite dans le moteur : traitée et acquittée sont des états de vue', () => {
  it('ni jobs/, ni core/, ni connectors/, ni aucun autre module de store/ ne lit ni n\'écrit ces états (le disjoncteur, la veille, la diffusion, le canvas, deja_decide, le récapitulatif et le rapport les ignorent)', () => {
    assert.deepEqual(fautifs(RACINE), []);
  });

  it('la garde voit une référence glissée dans un fichier du moteur (elle ne scanne pas à vide)', () => {
    const fichiers = fichiersDuMoteur(RACINE);
    assert.ok(fichiers.includes('jobs/disjoncteur.ts') && fichiers.includes('jobs/veille.ts') && fichiers.includes('store/canvas.ts') && fichiers.includes('jobs/recapitulatif.ts') && fichiers.includes('jobs/rapport.ts'), 'les lecteurs visés sont scannés');
    for (const c of ['jobs/disjoncteur.ts', 'jobs/actions.ts', 'store/canvas.ts', 'store/db.ts']) {
      for (const mot of ['alertes.acquitteeLe', 'exceptionsTraitees', 'acquittee_par', 'exceptions_traitees']) {
        assert.deepEqual(fautifs(RACINE, (x) => (x === c ? `// ${mot}` : '')), [c], `${c} ${mot}`);
      }
    }
  });

  it('la lecture fermante permise existe, une seule fois, et n\'en couvre aucune autre', () => {
    for (const [c, texte] of LECTURES_FERMANTES) {
      const source = readFileSync(`${RACINE}/${c}`, 'utf8');
      assert.equal(source.split(texte).length, 2, c);
      assert.deepEqual(fautifs(RACINE, (x) => (x === c ? `${source}\n// exceptions_traitees` : '')), [c]);
      assert.deepEqual(fautifs(RACINE, (x) => (x === c ? texte.replace('not exists', 'exists') : '')), [c]);
      assert.deepEqual(fautifs(RACINE, (x) => (x === 'jobs/actions.ts' ? texte : '')), ['jobs/actions.ts']);
    }
  });

  it('les modules de la vue sont bien ceux qui existent (une garde sur un nom disparu serait vide)', () => {
    for (const m of MODULES_DE_LA_VUE) assert.ok(statSync(`${RACINE}/${m}`).isFile(), m);
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T = (min: number) => new Date(Date.UTC(2026, 10, 12, 8, min, 0, 0));
const EQUIPE = 'equipe@example.test';
const AUTRE = 'autre@example.test';

describe('traiter, acquitter : sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageId = 0;
  let n = 0;
  const lire = async <T>(f: (db: Base['db']) => PromiseLike<T>): Promise<T> => f(base.db);

  // Un dossier, son fil et une décision d'exception (decide_le = T(0) sauf précision).
  async function exception(opts: { route?: string; routeAujourdhui?: string; version?: string; urgente?: boolean; dossier?: boolean; decideLe?: Date } = {}) {
    n += 1;
    const filId = `fil-${n}`;
    await base.db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
    const [d] = opts.dossier === false ? [undefined] : await base.db.insert(s.dossiers).values({ etat: 'AUTO', ouvertLe: T(0), majLe: T(0) }).returning();
    const [dec] = await base.db.insert(s.decisions).values({
      passageId, filId, messageGmail: `m-${n}`, versionRouteur: opts.version ?? 'v-test', route: (opts.route ?? 'exception') as 'exception',
      routeAujourdhui: (opts.routeAujourdhui ?? opts.route ?? 'exception') as 'exception', codeMessage: null, actions: [], motif: 'formulaire_non_conforme', regle: '§4',
      urgente: opts.urgente ?? false, dossierId: d?.id ?? null, decideLe: opts.decideLe ?? T(0),
    }).returning();
    return { id: dec!.id, filId, dossierId: d?.id ?? null };
  }
  const aTraiter = async () => (await lire((db) => requeteExceptions(db, null, null, 100, 'a_traiter'))).map((l) => l.id).sort((a, b) => a - b);
  const toutes = async () => lire((db) => requeteExceptions(db, null, null, 100, 'toutes'));
  const comptes = async () => (await lire((db) => requeteComptesExceptions(db, new Date(0))))[0]!;
  const journal = async () => lire((db) => db.select().from(s.journalReglages).orderBy(s.journalReglages.id));

  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages, parametres restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: T(0), fin: T(0), comptes: {} }).returning();
    passageId = p!.id;
  });
  after(async () => { await base?.fermer(); });

  it('migration 0016 : la table et la colonne existent, la clé étrangère pointe decisions, `decisions` est inchangée', async () => {
    const cols = await base.sql`select table_name, column_name from information_schema.columns where table_schema = 'public' and (table_name = 'exceptions_traitees' or (table_name = 'alertes' and column_name = 'acquittee_par')) order by table_name, ordinal_position`;
    assert.deepEqual(cols.map((c) => `${c.table_name}.${c.column_name}`), ['alertes.acquittee_par', 'exceptions_traitees.decision_id', 'exceptions_traitees.traitee_le', 'exceptions_traitees.traitee_par']);
    const fk = await base.sql`select confrelid::regclass::text as cible from pg_constraint where conrelid = 'exceptions_traitees'::regclass and contype = 'f'`;
    assert.deepEqual(fk.map((r) => r.cible), ['decisions']);
    const cd = await base.sql`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'decisions' and column_name ~ '^(traitee|acquittee)'`;
    assert.equal(cd.length, 0, 'aucune colonne de vue dans decisions');
  });

  it('marquer traitée : l\'exception sort de « à traiter » et du compte, reste dans « toutes » avec qui et quand ; idempotent (une ligne, un journal)', async () => {
    const a = await exception({ urgente: true });
    const b = await exception();
    assert.deepEqual(await aTraiter(), [a.id, b.id]);
    assert.deepEqual([(await comptes()).total, (await comptes()).urgentes], [2, 1]);
    assert.equal(await marquerTraitee(base.db, { auteur: ` ${EQUIPE.toUpperCase()} `, decisionId: a.id }), 'fait');
    assert.deepEqual(await aTraiter(), [b.id]);
    assert.deepEqual([(await comptes()).total, (await comptes()).urgentes], [1, 0]);
    const ligne = (await toutes()).find((l) => l.id === a.id)!;
    assert.equal(ligne.traiteePar, EQUIPE);
    assert.ok(ligne.traiteeLe instanceof Date && !Number.isNaN(ligne.traiteeLe.getTime()));
    assert.equal(ligne.reponseEnvoyee, false);
    assert.equal((await toutes()).length, 2);
    assert.equal(await marquerTraitee(base.db, { auteur: AUTRE, decisionId: a.id }), 'inchange', 'deuxième marque : rien');
    const marques = await base.sql`select traitee_par from exceptions_traitees where decision_id = ${a.id}`;
    assert.deepEqual(marques.map((m) => m.traitee_par), [EQUIPE], 'la première adresse reste, une seule ligne');
    const j = (await journal()).filter((x) => x.cle === 'exception_traitee');
    assert.deepEqual(j.map((x) => [x.auteur, x.avant, x.apres, x.motif]), [[EQUIPE, 'a_traiter', 'traitee', `decision ${a.id}`]]);
    assert.equal(await lire((db) => marqueDeLaDecision(db, a.id)).then((m) => m?.par), EQUIPE);
  });

  it('marquer deux fois en même temps : une seule ligne et un seul journal (on conflict do nothing)', async () => {
    const a = await exception();
    const avant = (await journal()).length;
    const issues = await Promise.all([marquerTraitee(base.db, { auteur: EQUIPE, decisionId: a.id }), marquerTraitee(base.db, { auteur: AUTRE, decisionId: a.id })]);
    assert.deepEqual([...issues].sort(), ['fait', 'inchange']);
    assert.equal((await journal()).length, avant + 1);
    assert.equal((await base.sql`select count(*)::int as n from exceptions_traitees where decision_id = ${a.id}`)[0]!.n, 1);
  });

  it('rouvrir : la marque disparaît, l\'exception redevient à traiter, journal avant/après ; sans marque : rien', async () => {
    const a = await exception();
    await marquerTraitee(base.db, { auteur: EQUIPE, decisionId: a.id });
    assert.equal((await aTraiter()).includes(a.id), false);
    assert.equal(await rouvrirException(base.db, { auteur: AUTRE, decisionId: a.id }), 'fait');
    assert.equal((await aTraiter()).includes(a.id), true);
    assert.equal(await rouvrirException(base.db, { auteur: AUTRE, decisionId: a.id }), 'inchange');
    const j = (await journal()).filter((x) => x.cle === 'exception_traitee' && x.motif === `decision ${a.id}`);
    assert.deepEqual(j.map((x) => [x.auteur, x.avant, x.apres]), [[EQUIPE, 'a_traiter', 'traitee'], [AUTRE, 'traitee', 'a_traiter']]);
  });

  it('une décision redécidée (decide_le renouvelé après la marque) rouvre l\'exception : la marque ne vaut que si traitee_le >= decide_le', async () => {
    const a = await exception({ decideLe: T(0) });
    await marquerTraitee(base.db, { auteur: EQUIPE, decisionId: a.id });
    assert.equal((await aTraiter()).includes(a.id), false);
    await base.db.update(s.decisions).set({ decideLe: new Date(Date.now() + 60_000) }).where(eq(s.decisions.id, a.id));
    assert.equal((await aTraiter()).includes(a.id), true, 'redécidée après la marque : à traiter de nouveau');
    assert.equal((await toutes()).find((l) => l.id === a.id)!.traiteePar, null);
    assert.equal(await lire((db) => marqueDeLaDecision(db, a.id)), null);
  });

  it('redécision par le vrai verbe requeteDecision (decide_le = now()) : la marque périmée ne bloque pas la nouvelle ; marquer de nouveau rend « fait », la ligne sort de la liste et le compte baisse', async () => {
    const a = await exception({ decideLe: T(0) });
    assert.equal(await marquerTraitee(base.db, { auteur: EQUIPE, decisionId: a.id }), 'fait');
    const [ligne] = await base.db.select().from(s.decisions).where(eq(s.decisions.id, a.id));
    const { id: _i, decideLe: _d, ...reprise } = ligne!;
    await requeteDecision(base.db, reprise, 'aucun'); // même clé (message, version) : upsert qui renouvelle decide_le
    assert.equal((await aTraiter()).includes(a.id), true, 'redécidée : à traiter de nouveau');
    const avant = (await comptes()).total;
    assert.equal(await rouvrirException(base.db, { auteur: AUTRE, decisionId: a.id }), 'inchange', 'marque périmée : rien à rouvrir, aucun faux journal');
    assert.equal(await marquerTraitee(base.db, { auteur: AUTRE, decisionId: a.id }), 'fait', 'la nouvelle marque remplace la périmée');
    assert.equal((await aTraiter()).includes(a.id), false);
    assert.equal((await comptes()).total, avant - 1);
    assert.equal((await toutes()).find((l) => l.id === a.id)!.traiteePar, AUTRE);
    assert.equal((await base.sql`select count(*)::int as n from exceptions_traitees where decision_id = ${a.id}`)[0]!.n, 1, 'toujours une seule ligne');
    assert.equal(await marquerTraitee(base.db, { auteur: EQUIPE, decisionId: a.id }), 'inchange', 'marque valable : toujours idempotent');
    const j = (await journal()).filter((x) => x.cle === 'exception_traitee' && x.motif === `decision ${a.id}`);
    assert.deepEqual(j.map((x) => [x.auteur, x.avant, x.apres]), [[EQUIPE, 'a_traiter', 'traitee'], [AUTRE, 'a_traiter', 'traitee']]);
    // Une marque valable se rouvre toujours.
    assert.equal(await rouvrirException(base.db, { auteur: AUTRE, decisionId: a.id }), 'fait');
  });

  it('refus nommés : id invalide, décision absente, décision qui n\'est pas une exception, rejeu, adresse illisible ; rien n\'est écrit', async () => {
    const ok = await exception();
    const bloquee = await exception({ route: 'flux_1_C', routeAujourdhui: 'exception' });
    const pasException = await exception({ route: 'flux_1_A2' });
    const rejeu = await exception({ version: 'v-test-rejeu' });
    const avantMarques = (await base.sql`select count(*)::int as n from exceptions_traitees`)[0]!.n;
    const avantJournal = (await journal()).length;
    const refus = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { return e instanceof RefusTraitement ? e.code : `autre:${String(e)}`; } return 'aucun refus'; };
    for (const id of [0, -1, 1.5, Number.NaN, 2_147_483_648]) assert.equal(await refus(() => marquerTraitee(base.db, { auteur: EQUIPE, decisionId: id })), 'id_invalide', String(id));
    assert.equal(await refus(() => marquerTraitee(base.db, { auteur: EQUIPE, decisionId: 999_999 })), 'pas_une_exception');
    assert.equal(await refus(() => marquerTraitee(base.db, { auteur: EQUIPE, decisionId: pasException.id })), 'pas_une_exception');
    assert.equal(await refus(() => marquerTraitee(base.db, { auteur: EQUIPE, decisionId: rejeu.id })), 'pas_une_exception');
    for (const auteur of ['', 'cliente', 'a b@x.test', `${'x'.repeat(201)}@example.test`]) assert.equal(await refus(() => marquerTraitee(base.db, { auteur, decisionId: ok.id })), 'auteur_invalide', auteur);
    assert.equal((await base.sql`select count(*)::int as n from exceptions_traitees`)[0]!.n, avantMarques);
    assert.equal((await journal()).length, avantJournal);
    // Une décision bloquée (T2 : route flux_1_C, route du jour exception) est bien une exception de la liste : elle se marque.
    assert.equal(await marquerTraitee(base.db, { auteur: EQUIPE, decisionId: bloquee.id }), 'fait');
  });

  it('le journal ne porte aucune adresse de cliente : des codes et des identifiants, l\'auteur est l\'adresse d\'équipe', async () => {
    for (const j of await journal()) {
      if (j.cle !== 'exception_traitee' && j.cle !== 'alerte_acquittee') continue;
      assert.match(j.auteur, /^[^\s@]+@example\.test$/);
      for (const v of [j.avant, j.apres, j.motif]) assert.doesNotMatch(v ?? '', /@/, `${j.cle} : ${v}`);
    }
  });

  it('acquitter une alerte : qui et quand posés par un seul UPDATE, sortie de « non acquittées » et du compte ; idempotent, la première adresse reste', async () => {
    const [a1] = await base.db.insert(s.alertes).values({ type: 'passage_manquant', flux: null, detail: 'aucun passage depuis 25 h' }).returning();
    const [a2] = await base.db.insert(s.alertes).values({ type: 'disjoncteur_ouvert', flux: 'flux_1', detail: '3 echecs sur 3 jours' }).returning();
    const avant = (await lire((db) => requeteComptesAlertes(db)))[0]!.nonAcquittees;
    assert.equal(await acquitterAlerte(base.db, { auteur: EQUIPE, alerteId: a1!.id }), 'fait');
    assert.equal((await lire((db) => requeteComptesAlertes(db)))[0]!.nonAcquittees, avant - 1);
    const [l] = await base.db.select().from(s.alertes).where(eq(s.alertes.id, a1!.id));
    assert.equal(l!.acquitteePar, EQUIPE);
    assert.ok(l!.acquitteeLe instanceof Date);
    assert.equal(await acquitterAlerte(base.db, { auteur: AUTRE, alerteId: a1!.id }), 'inchange');
    const [l2] = await base.db.select().from(s.alertes).where(eq(s.alertes.id, a1!.id));
    assert.equal(l2!.acquitteePar, EQUIPE, 'la première adresse reste');
    assert.equal(l2!.acquitteeLe!.getTime(), l!.acquitteeLe!.getTime());
    const j = (await journal()).filter((x) => x.cle === 'alerte_acquittee');
    assert.deepEqual(j.map((x) => [x.auteur, x.avant, x.apres, x.motif]), [[EQUIPE, 'non_acquittee', 'acquittee', `alerte ${a1!.id}`]]);
    const [intacte] = await base.db.select().from(s.alertes).where(eq(s.alertes.id, a2!.id));
    assert.equal(intacte!.acquitteeLe, null, 'une autre alerte reste non acquittée');
  });

  it('refus d\'acquittement : alerte inconnue, id invalide, adresse illisible ; rien n\'est écrit', async () => {
    const avantJournal = (await journal()).length;
    const refus = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { return e instanceof RefusTraitement ? e.code : `autre:${String(e)}`; } return 'aucun refus'; };
    assert.equal(await refus(() => acquitterAlerte(base.db, { auteur: EQUIPE, alerteId: 999_999 })), 'alerte_inconnue');
    for (const id of [0, -4, 2.5, 2_147_483_648]) assert.equal(await refus(() => acquitterAlerte(base.db, { auteur: EQUIPE, alerteId: id })), 'id_invalide', String(id));
    assert.equal(await refus(() => acquitterAlerte(base.db, { auteur: 'cliente', alerteId: 1 })), 'auteur_invalide');
    assert.equal((await journal()).length, avantJournal);
  });

  it('le moteur ne voit rien : marquer une exception et acquitter une alerte ne change ni les compteurs du canvas, ni le disjoncteur, ni la diffusion et la déduplication des alertes, ni les décisions', async () => {
    const e = await exception({ urgente: true });
    await base.db.insert(s.parametres).values({ cle: 'disjoncteur_flux_1', valeur: 'ouvert' });
    const [al] = await base.db.insert(s.alertes).values({ type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'moteur-intact' }).returning();
    const depuis = new Date(Date.now() - 86_400_000);
    const instantane = async () => JSON.stringify({
      canvas: await lire((db) => compteursCanvas(db, null)).then((c) => ({ total: c.total, sorties: [...c.parSortie], noeuds: [...c.parNoeud], hors: c.horsGraphe })),
      disjoncteur: await lireEtatsDisjoncteur(base.db),
      aEnvoyer: await lire((db) => requeteAlertesAEnvoyer(db, depuis)),
      recente: await lire((db) => requeteAlerteRecente(db, { type: 'disjoncteur_ouvert', flux: 'flux_1', detail: 'moteur-intact' }, depuis)),
      decisions: await lire((db) => requeteDecisionsDepuis(db, depuis)),
      decisionsBrutes: await base.db.select().from(s.decisions).where(and(eq(s.decisions.id, e.id))),
      parametres: await base.db.select().from(s.parametres),
    });
    const avant = await instantane();
    await marquerTraitee(base.db, { auteur: EQUIPE, decisionId: e.id });
    await acquitterAlerte(base.db, { auteur: EQUIPE, alerteId: al!.id });
    assert.equal(await instantane(), avant);
    assert.equal((await lireEtatsDisjoncteur(base.db)).flux_1, 'ouvert', 'acquitter une alerte de disjoncteur ne le ferme pas');
  });
});

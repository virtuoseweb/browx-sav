// Lot « Répondre » (migration 0025) : réponses enregistrées par l'équipe.
//  1. Test statique (toujours joué) : deux usages seulement. (a) MANUEL : l'application (pages et actions de l'équipe). (b) REPONSES-EXEMPLE-IA-1219 (Brow.X,
//     2026-12-19) : exemples de ton de la RÉPONSE PRÉPARÉE (relue, envoyée au clic d'une personne) par store/reponses-pretes.ts, lu par jobs/passage.ts
//     dans depotReponsesPretesReel seulement. Ni le routeur (core/), ni le moteur, la voie C, le dernier recours, un connecteur, un script, ni un job
//     d'envoi n'importent store/reponses-equipe.ts ni ne citent la table `reponses_equipe`.
//  2. Base réelle jetable (SAV_TEST_DATABASE_URL ; ignorée sans elle) : migration 0025, création, liste, renommage, suppression, contraintes.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const estTest = (f: string): boolean => /\.(test|spec)\.tsx?$/.test(f);
const CIBLE = join(RACINE, 'store/reponses-equipe.ts');
const PASSAGE = join(RACINE, 'jobs/passage.ts');
const PREPARATION = join(RACINE, 'store/reponses-pretes.ts'); // seul fichier hors application qui importe store/reponses-equipe.ts

function fichiers(dossier: string): string[] {
  const sortie: string[] = [];
  for (const nom of readdirSync(dossier)) {
    if (nom === 'node_modules' || nom === '.next' || nom.startsWith('.')) continue;
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) sortie.push(...fichiers(chemin));
    else if (/\.(ts|tsx|mjs|js)$/.test(nom)) sortie.push(chemin);
  }
  return sortie;
}

// Imports qui chargent du code à l'exécution : `import … from`, `export … from`, `import '…'`, `import('…')`. Un `import type` est effacé à l'exécution.
const SPECIFICATEUR = /(?:^|[;\n])\s*(?:import|export)\s+(?!type\s)[^'";]*?from\s+['"]([^'"]+)['"]|(?:^|[;\n])\s*import\s+['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g;
const specs = (code: string): string[] => [...code.matchAll(SPECIFICATEUR)].map((m) => (m[1] ?? m[2] ?? m[3])!);
function resoudre(depuis: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null; // paquet ou alias de l'application (l'application n'est pas une racine ici)
  const base = resolve(dirname(depuis), spec);
  return [base, `${base}.ts`, `${base}.tsx`].find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}
// Fichiers atteints depuis `racines` par des imports d'exécution ; le graphe de `arret` est atteint mais pas suivi. Rend fichier → premier fichier qui l'a importé.
function atteints(racines: string[], arret: readonly string[] = []): Map<string, string | null> {
  const vus = new Map<string, string | null>();
  const pile: [string, string | null][] = racines.map((r) => [r, null]);
  while (pile.length > 0) {
    const [f, parent] = pile.pop()!;
    if (vus.has(f)) continue;
    vus.set(f, parent);
    if (arret.includes(f)) continue;
    for (const spec of specs(readFileSync(f, 'utf8'))) {
      const cible = resoudre(f, spec);
      if (cible !== null && !vus.has(cible)) pile.push([cible, f]);
    }
  }
  return vus;
}

describe('réponses de l\'équipe : manuel et exemples de la réponse préparée seulement (test statique)', () => {
  const tout = ['application', 'core', 'store', 'jobs', 'connectors', 'eval', 'scripts'].flatMap((d) => fichiers(join(RACINE, d))).filter((f) => !estTest(f));
  const citent = (motif: RegExp): string[] => tout.filter((f) => motif.test(readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, ''))).map((f) => relative(RACINE, f)).sort();

  it('le graphe est réel : la table est déclarée, lue par le store et par l\'application', () => {
    assert.ok(tout.length > 100);
    assert.ok(citent(/reponsesEquipe|reponses_equipe/).includes('store/reponses-equipe.ts'));
  });
  it('seuls le schéma et store/reponses-equipe.ts citent la table ; l\'exemple de la réponse préparée passe par listerReponses', () => {
    assert.deepEqual(citent(/\breponsesEquipe\b|\breponses_equipe\b/), ['store/reponses-equipe.ts', 'store/schema.ts']);
  });
  it('store/reponses-equipe.ts n\'est importé que par l\'application et par store/reponses-pretes.ts (exemples de la réponse préparée), jamais par core/, jobs/, connectors/, scripts/ ni eval/', () => {
    const importeurs = tout.filter((f) => specs(readFileSync(f, 'utf8')).some((m) => resoudre(f, m) === CIBLE) || /from\s+'[^']*\/reponses-equipe\.ts'/.test(readFileSync(f, 'utf8')) && resolveImport(f) === CIBLE)
      .map((f) => relative(RACINE, f)).sort();
    assert.ok(importeurs.length >= 3, importeurs.join(' '));
    assert.ok(importeurs.includes('store/reponses-pretes.ts'), 'le chemin de la réponse préparée a disparu');
    for (const f of importeurs) assert.ok(/^application\//.test(f) || f === 'store/reponses-pretes.ts', `${f} lit les réponses de l'équipe`);
  });
  it('le routeur, le moteur, la voie C, le dernier recours et les envois automatiques n\'atteignent jamais ce module (graphe transitif depuis core/, connectors/ et jobs/, hors le seul chemin du passage)', () => {
    const racines = ['core', 'jobs', 'connectors'].flatMap((d) => fichiers(join(RACINE, d))).filter((f) => !estTest(f));
    const vus = atteints(racines, [PASSAGE]); // le passage est atteint, son graphe est jugé à part (test suivant)
    assert.ok(vus.size > racines.length, 'graphe vide');
    assert.ok(vus.has(join(RACINE, 'store/schema.ts')), 'le graphe ne suit pas les imports');
    assert.ok(vus.has(PASSAGE), 'le passage n\'est pas atteint');
    assert.ok(!vus.has(CIBLE), `atteint par ${vus.get(CIBLE)}`);
    assert.ok(!vus.has(PREPARATION), `store/reponses-pretes.ts atteint hors du passage par ${vus.get(PREPARATION)}`);
  });
  it('depuis le passage, seul store/reponses-pretes.ts importe ce module ; la fonction des exemples n\'est citée que par lui et par depotReponsesPretesReel', () => {
    const graphe = atteints([PASSAGE]);
    assert.ok(graphe.has(CIBLE), 'le passage n\'atteint plus les exemples : le lot est débranché');
    assert.equal(graphe.get(CIBLE), PREPARATION);
    assert.ok(!specs(readFileSync(PASSAGE, 'utf8')).some((m) => resoudre(PASSAGE, m) === CIBLE), 'le passage importe directement la table');
    assert.deepEqual(citent(/\breponsesEquipePourExemples\b/), ['jobs/passage.ts', 'store/reponses-pretes.ts']);
    const code = readFileSync(PASSAGE, 'utf8').replace(/^\s*\/\/.*$/gm, '');
    assert.equal((code.match(/\breponsesEquipePourExemples\b/g) ?? []).length, 2, 'import et un seul appel');
    const depot = /export function depotReponsesPretesReel[\s\S]*?\n}\n/.exec(code)?.[0] ?? '';
    assert.match(depot, /exemplesEquipe: \(\) => reponsesEquipePourExemples\(db\)/);
  });
});

describe('migration 0025 (test statique)', () => {
  const sql = readFileSync(join(RACINE, 'store/migrations/0025_reponses_equipe.sql'), 'utf8');
  it('additive : une table neuve, aucune suppression ni renommage ; la colonne du texte ne s\'appelle pas « texte » (garde de store/db.test.ts)', () => {
    assert.doesNotMatch(sql, /\b(DROP|RENAME|ALTER)\b/i);
    assert.match(sql, /^CREATE TABLE "reponses_equipe"/);
    assert.match(sql, /"contenu" text NOT NULL/);
  });
  it('journal : entrée idx 25, tag 0025_reponses_equipe (le lot parallèle prend 0024 ; l\'orchestrateur fusionne)', () => {
    const { entries } = JSON.parse(readFileSync(join(RACINE, 'store/migrations/meta/_journal.json'), 'utf8')) as { entries: { idx: number; tag: string; when: number }[] };
    const e = entries.find((x) => x.idx === 25);
    assert.equal(e?.tag, '0025_reponses_equipe');
    assert.ok(e!.when > entries.find((x) => x.idx === 23)!.when);
    // Le 0024 du lot parallèle (0024_sous_categories) porte 1794735164950 : drizzle ne joue que les migrations plus récentes que la dernière
    // jouée ; un 0025 plus ancien resterait muet sur toute base où le 0024 est déjà appliqué (table jamais créée, sans erreur).
    assert.ok(e!.when > 1794735164950, `when ${e!.when} doit dépasser celui du 0024 du lot parallèle`);
    assert.ok(e!.when < 1794800000000, 'et rester sous celui du 0026 (identité cliente)');
  });
});

// Import relatif résolu vers un fichier du dépôt : le premier import du fichier qui se termine par /reponses-equipe.ts.
function resolveImport(depuis: string): string | null {
  const m = /from\s+'([^']*\/reponses-equipe\.ts)'/.exec(readFileSync(depuis, 'utf8'));
  return m === null ? null : resolve(dirname(depuis), m[1]!);
}

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;

describe('réponses de l\'équipe sur Postgres réel jetable', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente' : false }, () => {
  let db: Awaited<ReturnType<(typeof import('./db.ts'))['ouvrir']>>['db'];
  let fermer: () => Promise<void>;
  let store: typeof import('./reponses-equipe.ts');
  before(async () => {
    const { ouvrir } = await import('./db.ts');
    store = await import('./reponses-equipe.ts');
    const o = ouvrir(URL_BASE!);
    db = o.db;
    fermer = async () => { await o.fermer(); };
  });
  after(async () => { await fermer?.(); });

  it('crée, liste (par titre), renomme et supprime ; auteur et dates gardés', async () => {
    const a = await store.creerReponse(db, { titre: '  Colis   bloqué ', texte: 'Bonjour {prenom},\n\nVotre commande {numero_commande} est suivie.', auteur: 'membre@exemple.test' });
    const b = await store.creerReponse(db, { titre: 'Accusé de réception', texte: 'Bonjour {prenom}, bien reçu.', auteur: 'autre@exemple.test' });
    assert.ok(a.ok && b.ok);
    const liste = await store.listerReponses(db);
    assert.deepEqual(liste.map((r) => r.titre), ['Accusé de réception', 'Colis bloqué']);
    assert.deepEqual([liste[1]!.creePar, liste[1]!.texte.startsWith('Bonjour {prenom}')], ['membre@exemple.test', true]);
    assert.ok(liste[1]!.creeLe instanceof Date);
    assert.deepEqual(await store.renommerReponse(db, a.id, 'Colis en retard'), { ok: true, id: a.id });
    assert.equal((await store.listerReponses(db)).find((r) => r.id === a.id)!.titre, 'Colis en retard');
    assert.deepEqual(await store.supprimerReponse(db, b.id), { ok: true, id: b.id });
    assert.deepEqual(await store.supprimerReponse(db, b.id), { ok: false, code: 'introuvable' });
    assert.deepEqual(await store.renommerReponse(db, b.id, 'x'), { ok: false, code: 'introuvable' });
    await store.supprimerReponse(db, a.id);
    assert.deepEqual(await store.listerReponses(db), []);
  });
  it('titre vide ou trop long, texte vide ou trop long : refusés avant la base ; la base refuse aussi (contraintes)', async () => {
    assert.deepEqual(await store.creerReponse(db, { titre: ' ', texte: 'a', auteur: 'm@exemple.test' }), { ok: false, code: 'titre_invalide' });
    assert.deepEqual(await store.creerReponse(db, { titre: 'x'.repeat(81), texte: 'a', auteur: 'm@exemple.test' }), { ok: false, code: 'titre_invalide' });
    assert.deepEqual(await store.creerReponse(db, { titre: 'a', texte: ' \n ', auteur: 'm@exemple.test' }), { ok: false, code: 'texte_invalide' });
    assert.deepEqual(await store.creerReponse(db, { titre: 'a', texte: 'x'.repeat(5001), auteur: 'm@exemple.test' }), { ok: false, code: 'texte_invalide' });
    const { reponsesEquipe } = await import('./schema.ts');
    await assert.rejects(db.insert(reponsesEquipe).values({ titre: '   ', texte: 'a', creePar: 'm@exemple.test' }));
    await assert.rejects(db.insert(reponsesEquipe).values({ titre: 'a', texte: '   ', creePar: 'm@exemple.test' }));
  });
});

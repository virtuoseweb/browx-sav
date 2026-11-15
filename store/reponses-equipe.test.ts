// Lot « Répondre » (migration 0025) : réponses enregistrées par l'équipe.
//  1. Test statique (toujours joué) : usage MANUEL seulement. Ni le routeur (core/), ni un job (jobs/), ni un connecteur, ni un script, ni un fichier
//     du store hors schéma et de ce module ne cite la table `reponses_equipe` ni n'importe store/reponses-equipe.ts. Seule l'application (pages et
//     actions de l'équipe) l'importe.
//  2. Base réelle jetable (SAV_TEST_DATABASE_URL ; ignorée sans elle) : migration 0025, création, liste, renommage, suppression, contraintes.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const estTest = (f: string): boolean => /\.(test|spec)\.tsx?$/.test(f);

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

describe('réponses de l\'équipe : usage manuel seulement (test statique)', () => {
  const tout = ['application', 'core', 'store', 'jobs', 'connectors', 'eval', 'scripts'].flatMap((d) => fichiers(join(RACINE, d))).filter((f) => !estTest(f));
  const citent = (motif: RegExp): string[] => tout.filter((f) => motif.test(readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, ''))).map((f) => relative(RACINE, f)).sort();

  it('le graphe est réel : la table est déclarée, lue par le store et par l\'application', () => {
    assert.ok(tout.length > 100);
    assert.ok(citent(/reponsesEquipe|reponses_equipe/).includes('store/reponses-equipe.ts'));
  });
  it('seuls le schéma, store/reponses-equipe.ts et le magasin d\'équipe citent la table', () => {
    assert.deepEqual(citent(/\breponsesEquipe\b|\breponses_equipe\b/), ['store/reponses-equipe.ts', 'store/schema.ts']);
  });
  it('store/reponses-equipe.ts n\'est importé que par l\'application (pages et actions de l\'équipe), jamais par core/, jobs/, connectors/, scripts/ ni eval/', () => {
    const importeurs = tout.filter((f) => /from\s+'[^']*\/reponses-equipe\.ts'/.test(readFileSync(f, 'utf8')) && resolveImport(f) === join(RACINE, 'store/reponses-equipe.ts'))
      .map((f) => relative(RACINE, f)).sort();
    assert.ok(importeurs.length >= 3, importeurs.join(' '));
    for (const f of importeurs) assert.match(f, /^application\//, `${f} lit les réponses de l'équipe`);
  });
  it('le routeur et les envois automatiques n\'atteignent jamais ce module (graphe transitif depuis core/ et jobs/)', () => {
    const racines = ['core', 'jobs', 'connectors'].flatMap((d) => fichiers(join(RACINE, d))).filter((f) => !estTest(f));
    const vus = new Set<string>();
    const pile = [...racines];
    while (pile.length > 0) {
      const f = pile.pop()!;
      if (vus.has(f)) continue;
      vus.add(f);
      for (const m of readFileSync(f, 'utf8').matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g)) {
        const base = resolve(dirname(f), m[1]!);
        const cible = [base, `${base}.ts`, `${base}.tsx`].find((c) => existsSync(c) && statSync(c).isFile());
        if (cible !== undefined) pile.push(cible);
      }
    }
    assert.ok(vus.size > racines.length, 'graphe vide');
    assert.ok(vus.has(join(RACINE, 'store/schema.ts')), 'le graphe ne suit pas les imports');
    assert.ok(!vus.has(join(RACINE, 'store/reponses-equipe.ts')), 'atteint par le routeur ou un job');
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

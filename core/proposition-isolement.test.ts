// Lot IA-5, test statique : la proposition en ombre n'a aucun chemin vers un affichage ni vers un envoi.
// 1. Depuis chaque fichier de l'application (hors tests) et chaque job autre que le passage (envois, actions, brouillons, campagnes…), le graphe
//    TRANSITIF des imports relatifs (et de l'alias @/ de l'application) n'atteint jamais core/proposition.ts ni store/propositions.ts, et aucun
//    fichier atteint ne cite la table `propositions` (ni l'objet drizzle, ni le nom SQL).
//    Lot « Répondre » (2026-11-15, demande de Simon : « Proposer une réponse » dans la page d'une demande) : l'application atteint le proposeur
//    par DEUX fichiers seulement, application/lib/proposer-reponse.ts (appel à la demande, au clic) et application/lib/reponses-equipe.ts (filtre de
//    mots d'une réponse type) ; le graphe s'arrête à eux. Aucun envoi n'en dépend : le texte proposé ne va que dans le champ de la page.
// 2. La seule écriture de `propositions` et de `propositions_appels` est dans store/propositions.ts ; hors tests, ce module n'est importé que
//    par jobs/passage.ts (le passage) et le script d'export (lecture seule).
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APPLICATION = join(RACINE, 'application');
const CIBLES = ['core/proposition.ts', 'store/propositions.ts'];
const estTest = (f: string): boolean => /\.(test|spec)\.tsx?$/.test(f);
// Lot « Répondre » : les seuls fichiers de l'application qui importent le proposeur (voir en tête).
const AUTORISES_APPLICATION = ['application/lib/proposer-reponse.ts', 'application/lib/reponses-equipe.ts'].map((f) => join(RACINE, f));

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

// Imports qui chargent du code à l'exécution : `import … from`, `export … from`, `import '…'`, `import('…')`. Un `import type` / `export type`
// est effacé à l'exécution (aucun chemin de code) : jobs/actions.ts et jobs/brouillons.ts ne prennent à jobs/passage.ts qu'un type.
const SPECIFICATEUR = /(?:^|[;\n])\s*(?:import|export)\s+(?!type\s)[^'";]*?from\s+['"]([^'"]+)['"]|(?:^|[;\n])\s*import\s+['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g;
const specs = (code: string): string[] => [...code.matchAll(SPECIFICATEUR)].map((m) => (m[1] ?? m[2] ?? m[3])!);
function resoudre(depuis: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('.')) base = resolve(dirname(depuis), spec);
  else if (spec.startsWith('@/') && depuis.startsWith(APPLICATION + '/')) base = join(APPLICATION, spec.slice(2));
  else return null; // paquet
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

// Graphe transitif depuis `racines` : fichier atteint → chemin d'imports qui y mène (pour un message lisible).
function atteints(racines: string[], arret: readonly string[] = []): Map<string, string[]> {
  const vus = new Map<string, string[]>();
  const pile: [string, string[]][] = racines.map((r) => [r, [relative(RACINE, r)]]);
  while (pile.length > 0) {
    const [f, chemin] = pile.pop()!;
    if (vus.has(f)) continue;
    vus.set(f, chemin);
    if (arret.includes(f)) continue; // fichier autorisé : atteint, mais son propre graphe n'est pas suivi
    for (const spec of specs(readFileSync(f, 'utf8'))) {
      const cible = resoudre(f, spec);
      if (cible !== null && !vus.has(cible)) pile.push([cible, [...chemin, relative(RACINE, cible)]]);
    }
  }
  return vus;
}

const TABLE = /\bpropositions\b(?!_appels)|\bpropositionsAppels\b|propositions_appels/;

describe('lot IA-5 : isolement de la proposition en ombre', () => {
  const racinesApplication = fichiers(APPLICATION).filter((f) => !estTest(f));
  // Route d'ombre (jobs/ombre-humain.ts) : appelle le passage en bibliothèque, en rejeu, sans `enquetes` ; exemptée par son chemin exact, compensée
  // par la garde de graphe de jobs/ombre-isolement.test.ts et la preuve à l'exécution de jobs/ombre-humain.test.ts (aucune proposition ni enquête).
  const racinesJobs = fichiers(join(RACINE, 'jobs')).filter((f) => !estTest(f) && !f.endsWith('/passage.ts') && relative(RACINE, f) !== 'jobs/ombre-humain.ts');
  const envoisStore = ['store/envois-manuels.ts', 'store/campagnes.ts', 'store/relance-fil.ts'].map((f) => join(RACINE, f));

  it('le graphe est réel : l\'application atteint bien le moteur partagé (store/enquetes.ts, core/enquete.ts) et le passage atteint le proposeur', () => {
    const app = atteints(racinesApplication);
    assert.ok(racinesApplication.length > 50 && racinesJobs.length > 5);
    assert.ok(app.has(join(RACINE, 'store/enquetes.ts')) && app.has(join(RACINE, 'core/enquete.ts')));
    const passage = atteints([join(RACINE, 'jobs/passage.ts')]);
    for (const c of CIBLES) assert.ok(passage.has(join(RACINE, c)), c);
    // Les imports de type seuls ne comptent pas, les autres oui (y compris dynamiques et multilignes).
    assert.deepEqual(specs("import type { A } from './a.ts';\nimport {\n  B,\n} from './b.ts';\nexport { C } from './c.ts';\nimport './d.ts';\nconst e = await import('./e.ts');"),
      ['./b.ts', './c.ts', './d.ts', './e.ts']);
  });

  for (const [nom, racines] of [['jobs d\'envoi et autres jobs', racinesJobs], ['store des envois', envoisStore]] as const) {
    it(`${nom} : jamais core/proposition.ts ni store/propositions.ts, et aucun fichier atteint ne lit la table propositions`, () => {
      const graphe = atteints([...racines]);
      for (const c of CIBLES) assert.ok(!graphe.has(join(RACINE, c)), `${c} atteint par ${graphe.get(join(RACINE, c))?.join(' → ')}`);
      for (const [f, chemin] of graphe) {
        if (f.endsWith('/store/schema.ts')) continue; // la déclaration de la table elle-même
        const code = readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, '');
        assert.ok(!TABLE.test(code), `${relative(RACINE, f)} cite la table (${chemin.join(' → ')})`);
      }
    });
  }

  // REPONSES-EXEMPLE-IA-1219 : les réponses enregistrées par l'équipe (store/reponses-equipe.ts) ne sont lues que par la réponse préparée (le passage, par
  // store/reponses-pretes.ts) ; aucun job d'envoi, aucun store d'envoi, aucun fichier du routeur (core/) ne les atteint (jugé aussi par store/reponses-equipe.test.ts).
  it('jobs d\'envoi, stores d\'envoi et core/ : jamais store/reponses-equipe.ts (exemples de la réponse préparée seulement)', () => {
    const cible = join(RACINE, 'store/reponses-equipe.ts');
    const coeur = fichiers(join(RACINE, 'core')).filter((f) => !estTest(f));
    for (const [nom, racines] of [['jobs d\'envoi', racinesJobs], ['store des envois', envoisStore], ['core/', coeur]] as const) {
      const graphe = atteints([...racines], [join(RACINE, 'jobs/passage.ts')]);
      assert.ok(racines.length > 2 && graphe.size >= racines.length, `${nom} : graphe vide`);
      assert.ok(!graphe.has(cible), `${nom} atteint les réponses de l'équipe par ${graphe.get(cible)?.join(' → ')}`);
    }
  });

  it('application : le proposeur n\'est atteint que par proposer-reponse.ts et reponses-equipe.ts, qui ne citent jamais la table propositions', () => {
    const graphe = atteints([...racinesApplication], AUTORISES_APPLICATION);
    // Le graphe est réel : les deux fichiers autorisés sont bien atteints par la page, et rien d'autre n'atteint les cibles.
    for (const a of AUTORISES_APPLICATION) assert.ok(graphe.has(a), `${relative(RACINE, a)} n'est pas atteint par l'application`);
    for (const c of CIBLES) assert.ok(!graphe.has(join(RACINE, c)), `${c} atteint par ${graphe.get(join(RACINE, c))?.join(' → ')}`);
    for (const [f, chemin] of graphe) {
      if (f.endsWith('/store/schema.ts')) continue;
      // Les fichiers autorisés : l'import du module de la proposition mis à part, aucune mention de la table (ni de l'objet drizzle).
      const code = readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/^import[^;]*from\s+'[^']*\/(?:store\/propositions|core\/proposition)\.ts';$/gm, '');
      assert.ok(!TABLE.test(code), `${relative(RACINE, f)} cite la table (${chemin.join(' → ')})`);
    }
  });

  it('application : seules des fonctions de lecture et de journal sont prises à store/propositions.ts', () => {
    const permis = new Set(['propositionActive', 'appelsPropositionDuJour', 'journaliserAppelManuel']);
    for (const f of AUTORISES_APPLICATION) {
      for (const m of readFileSync(f, 'utf8').matchAll(/import\s*(?!type)\{([^}]*)\}\s*from\s*'[^']*store\/propositions\.ts'/g)) {
        for (const nom of m[1]!.split(',').map((n) => n.trim()).filter((n) => n !== '')) assert.ok(permis.has(nom), `${relative(RACINE, f)} importe ${nom}`);
      }
    }
  });

  it('écriture seulement dans store/propositions.ts, importé hors tests par le passage, le script d\'export et la proposition à la demande de l\'application seulement', () => {
    const tout = ['application', 'core', 'store', 'jobs', 'connectors', 'eval', 'scripts'].flatMap((d) => fichiers(join(RACINE, d))).filter((f) => !estTest(f));
    const ecritures = tout.filter((f) => /insert\(\s*propositions(Appels)?\b|insert\s+into\s+"?propositions|update\(\s*propositions|update\s+"?propositions|delete\(\s*propositions|delete\s+from\s+"?propositions/i.test(readFileSync(f, 'utf8')));
    assert.deepEqual(ecritures.map((f) => relative(RACINE, f)), ['store/propositions.ts']);
    const importeurs = tout.filter((f) => specs(readFileSync(f, 'utf8')).some((m) => resoudre(f, m) === join(RACINE, 'store/propositions.ts')));
    assert.deepEqual(importeurs.map((f) => relative(RACINE, f)).sort(), ['application/lib/proposer-reponse.ts', 'jobs/passage.ts', 'scripts/export-propositions.ts']);
    const proposeur = tout.filter((f) => specs(readFileSync(f, 'utf8')).some((m) => resoudre(f, m) === join(RACINE, 'core/proposition.ts')));
    assert.deepEqual(proposeur.map((f) => relative(RACINE, f)).sort(),
      ['application/lib/proposer-reponse.ts', 'application/lib/reponses-equipe.ts', 'core/reponse-prete.ts', 'jobs/passage.ts', 'scripts/export-propositions.ts', 'store/propositions.ts']);
  });
});

// REPONSE-PRETE-1216 (accord de Brow.X du 2026-12-15) : la réponse préparée par le passage n'a aucun chemin vers un envoi. Le préparateur
// (core/reponse-prete.ts) et son écriture (store/reponses-pretes.ts) ne sont atteints que par le passage ; l'application lit la ligne gardée par
// store/reponses-pretes-lues.ts (sans le préparateur) et la pose dans le champ Répondre ; seul le clic Envoyer d'une personne la fait partir.
describe('réponse prête : préparée par le passage seulement, jamais envoyée sans clic', () => {
  const PREPARATEUR = ['core/reponse-prete.ts', 'store/reponses-pretes.ts'].map((f) => join(RACINE, f));
  const tout = ['application', 'core', 'store', 'jobs', 'connectors', 'eval', 'scripts'].flatMap((d) => fichiers(join(RACINE, d))).filter((f) => !estTest(f));
  it('ni l\'application ni un job autre que le passage n\'atteint le préparateur', () => {
    const racines = [...fichiers(APPLICATION), ...fichiers(join(RACINE, 'jobs')).filter((f) => !f.endsWith('/passage.ts') && relative(RACINE, f) !== 'jobs/ombre-humain.ts')].filter((f) => !estTest(f));
    const graphe = atteints(racines);
    for (const c of PREPARATEUR) assert.ok(!graphe.has(c), `${relative(RACINE, c)} atteint par ${graphe.get(c)?.join(' → ')}`);
    assert.ok(atteints([join(RACINE, 'jobs/passage.ts')]).has(PREPARATEUR[0]!));
  });
  it('écriture seulement dans store/reponses-pretes.ts ; les lectures de l\'application n\'importent pas le préparateur', () => {
    const ecritures = tout.filter((f) => /insert\(\s*reponsesPretes\b|update\(\s*reponsesPretes\b|insert\s+into\s+"?reponses_pretes|update\s+"?reponses_pretes/i.test(readFileSync(f, 'utf8')));
    assert.deepEqual(ecritures.map((f) => relative(RACINE, f)), ['store/reponses-pretes.ts']);
    const lues = atteints([join(RACINE, 'store/reponses-pretes-lues.ts')]);
    for (const c of [...PREPARATEUR, ...CIBLES.map((x) => join(RACINE, x))]) assert.ok(!lues.has(c), relative(RACINE, c));
  });
});

// Garde de l'exemple d'environnement : application/.env.example et le code disent les mêmes variables. Seul .env.example est lu (jamais .env ni .env.local).
// Sens 1 : toute variable lue directement (process.env.NOM, env.NOM ou avec crochets) dans application/ figure dans l'exemple.
// Sens 2 : toute variable de l'exemple est lue quelque part (application/ ou le code du dépôt qu'elle importe : core, store, connectors, jobs), par la même extraction
// que le sens 1 : une simple occurrence du mot (chaîne, commentaire, nom de test) ne compte pas.
// Sens 1 lit application/ ET les fichiers de core, store, connectors, jobs qu'elle importe (imports relatifs suivis depuis application/ jusqu'à la racine) ; lectures vues :
// env.NOM, env['NOM'] (process.env.NOM inclus) et les noms littéraux passés aux accesseurs valeur(env, 'NOM') / toutes(env, ['NOM', ...]).
// Limite : une variable lue par un environnement passé sous un autre nom (const e = process.env ; e.NOM), par déstructuration ({ NOM } = process.env), par clé calculée, ou
// par un tableau de noms consommé plus loin (const VARIABLES = [...] dans jobs/ non importé par application) échappe au scan : elle n'est alors pas exigée dans l'exemple
// (sens 1) ni reconnue comme lue (sens 2) ; la nommer env dans le paramètre, la passer à valeur/toutes, ou l'ajouter aux exceptions.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('../../', import.meta.url));
const IGNORES = new Set(['node_modules', '.next']);
const EST_CODE = /\.tsx?$/;
const EST_TEST = /\.(spec|test)\.tsx?$/;

// Lues par application/ ou ses imports mais fournies par la plateforme (Next.js, Vercel, GitHub Actions : GITHUB_STEP_SUMMARY, jobs/resume.ts) : rien à régler, donc rien à l'exemple.
const FOURNIES_PAR_LA_PLATEFORME = new Set(['NODE_ENV', 'VERCEL', 'GITHUB_STEP_SUMMARY']);
// Dans l'exemple, jamais écrites dans le code : Auth.js les lit lui-même dans l'environnement.
const LUES_PAR_AUTH_JS = new Set(['AUTH_SECRET', 'AUTH_GOOGLE_ID', 'AUTH_GOOGLE_SECRET', 'AUTH_TRUST_HOST']);

function fichiers(dossier: string): string[] {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    if (IGNORES.has(e.name)) return [];
    const chemin = join(dossier, e.name);
    return e.isDirectory() ? fichiers(chemin) : EST_CODE.test(e.name) && !EST_TEST.test(e.name) ? [chemin] : [];
  });
}

const sansCommentaires = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

export function lecturesDirectes(src: string): string[] {
  const code = sansCommentaires(src);
  const noms = new Set<string>();
  for (const m of code.matchAll(/\benv(?:\.([A-Z][A-Z0-9_]*)|\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\])/g)) noms.add((m[1] ?? m[2])!);
  // Accesseurs valeur(env, 'NOM') et toutes(env, ['A', 'B'] as const) : les noms littéraux en MAJUSCULES_SOULIGNÉS du second argument.
  for (const m of code.matchAll(/\b(?:valeur|toutes)\(\s*env\s*,\s*(\[[^\]]*\]|'[^']*'|"[^"]*")/g)) {
    for (const l of m[1]!.matchAll(/['"]([A-Z][A-Z0-9_]*)['"]/g)) noms.add(l[1]!);
  }
  return [...noms];
}

function importsRelatifs(src: string): string[] {
  return [...sansCommentaires(src).matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g)].map((m) => m[1]!);
}

function resoudre(depuis: string, spec: string, racine: string): string | null {
  const base = resolve(dirname(depuis), spec);
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx'), base.replace(/\.js$/, '.ts')]) {
    if (c.startsWith(racine) && !c.includes('node_modules') && EST_CODE.test(c) && existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

// Fichiers de code (hors tests) d'application/ plus tout fichier de la racine qu'ils importent, transitivement.
export function fichiersLusParApplication(racine: string): string[] {
  const vus = new Set<string>(fichiers(join(racine, 'application')));
  const pile = [...vus];
  while (pile.length > 0) {
    const f = pile.pop()!;
    for (const spec of importsRelatifs(readFileSync(f, 'utf8'))) {
      const cible = resoudre(f, spec, racine);
      if (cible !== null && !EST_TEST.test(cible) && !vus.has(cible)) { vus.add(cible); pile.push(cible); }
    }
  }
  return [...vus];
}

export function variablesManquantes(lues: Iterable<string>, cheminExemple: string): string[] {
  const exemple = nomsDeLExemple(readFileSync(cheminExemple, 'utf8'));
  return [...lues].filter((n) => !exemple.includes(n) && !FOURNIES_PAR_LA_PLATEFORME.has(n));
}

export function nomsDeLExemple(texte: string): string[] {
  return [...texte.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]!);
}

const CHEMIN_EXEMPLE = join(RACINE, 'application/.env.example');
const exemple = nomsDeLExemple(readFileSync(CHEMIN_EXEMPLE, 'utf8'));
const luesParApplication = new Set(fichiersLusParApplication(RACINE).flatMap((f) => lecturesDirectes(readFileSync(f, 'utf8'))));
const lueesDansLeDepot = new Set(
  ['application', 'core', 'store', 'connectors', 'jobs'].flatMap((d) => fichiers(join(RACINE, d))).flatMap((f) => lecturesDirectes(readFileSync(f, 'utf8'))),
);

describe('application/.env.example et le code', () => {
  it('chaque variable lue directement par l\'application figure dans l\'exemple', () => {
    assert.ok(luesParApplication.size > 0, 'aucune lecture trouvée : le scan est cassé');
    const manquantes = variablesManquantes(luesParApplication, CHEMIN_EXEMPLE);
    assert.deepEqual(manquantes, [], `lues mais absentes de .env.example : ${manquantes.join(', ')}`);
  });

  it('chaque variable de l\'exemple est lue quelque part', () => {
    assert.ok(exemple.length > 10, 'exemple illisible');
    const mortes = exemple.filter((n) => !LUES_PAR_AUTH_JS.has(n) && !lueesDansLeDepot.has(n));
    assert.deepEqual(mortes, [], `dans .env.example mais lues nulle part : ${mortes.join(', ')}`);
  });

  it('les exceptions ne cachent rien : celles d\'Auth.js figurent à l\'exemple, celles de la plateforme n\'y figurent pas', () => {
    for (const n of LUES_PAR_AUTH_JS) assert.ok(exemple.includes(n), `${n} doit figurer dans l'exemple`);
    for (const n of FOURNIES_PAR_LA_PLATEFORME) assert.ok(!exemple.includes(n), `${n} est fournie par la plateforme, pas à l'exemple`);
  });

  it('l\'extraction voit les deux écritures et ignore les commentaires', () => {
    assert.deepEqual(lecturesDirectes("const a = process.env.ALPHA; const b = process.env['BETA']; // process.env.GAMMA\n/* process.env.DELTA */"), ['ALPHA', 'BETA']);
    assert.deepEqual(nomsDeLExemple('# commentaire\nUN=\nDEUX=valeur\n# TROIS=\n'), ['UN', 'DEUX']);
  });
});

describe('sens 1 : étendue du scan et mutation de l\'exemple', () => {
  it('voit les noms passés à valeur/toutes et les lectures de core/store importés', () => {
    assert.deepEqual(lecturesDirectes("toutes(env, ['A_B', 'C_D'] as const); valeur(env, 'E_F'); valeur(e, 'G_H'); // valeur(env, 'I_J')").sort(), ['A_B', 'C_D', 'E_F']);
    for (const n of ['SAV_CLE_HACHAGE', 'SAV_MAILBOX', 'GOOGLE_CLIENT_ID', 'GOOGLE_REFRESH_TOKEN', 'SHOPIFY_CLIENT_ID', 'SHOPIFY_API_VERSION', 'VENTES_DETAIL']) {
      assert.ok(luesParApplication.has(n), `${n} devrait être vue par le scan d'application et de ses imports`);
    }
  });

  it('mutant : retirer SHOPIFY_CLIENT_ID et SAV_MAILBOX d\'une copie de l\'exemple fait échouer le sens 1', () => {
    const dossier = mkdtempSync(join(tmpdir(), 'env-exemple-'));
    try {
      const copie = join(dossier, '.env.example');
      writeFileSync(copie, readFileSync(CHEMIN_EXEMPLE, 'utf8').split('\n').filter((l) => !/^(SHOPIFY_CLIENT_ID|SAV_MAILBOX)=/.test(l)).join('\n'));
      assert.deepEqual(variablesManquantes(luesParApplication, copie).sort(), ['SAV_MAILBOX', 'SHOPIFY_CLIENT_ID']);
      assert.deepEqual(variablesManquantes(luesParApplication, CHEMIN_EXEMPLE), []);
    } finally { rmSync(dossier, { recursive: true, force: true }); }
  });
});

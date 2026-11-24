// Base de connaissance (lots K1 et K2) : isolement, par lecture des sources (sans base ni réseau). L'outil de recherche web n'est déclaré que par
// core/connaissance-recherche.ts, importé par le seul job de recherche ; ni le passage, ni l'application, ni l'empreinte du routeur ne touchent
// la recherche ou le relevé des fiches ; le workflow ne se lance qu'à la main.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fichiersDeVersion } from '../jobs/passage.ts';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (c: string): string => readFileSync(`${RACINE}/${c}`, 'utf8');
const IGNORES = new Set(['node_modules', '.next', 'coverage', '.claude', 'migrations']);
function sources(): string[] {
  const sortie: string[] = [];
  const parcourir = (dossier: string): void => {
    for (const nom of readdirSync(`${RACINE}/${dossier}`)) {
      const chemin = `${dossier}/${nom}`;
      if (statSync(`${RACINE}/${chemin}`).isDirectory()) { if (!IGNORES.has(nom)) parcourir(chemin); continue; }
      if (/\.(ts|tsx|mts|js|mjs)$/.test(nom) && !/\.(test|spec)\.(ts|tsx)$/.test(nom)) sortie.push(chemin);
    }
  };
  for (const d of ['jobs', 'core', 'connectors', 'store', 'scripts', 'eval', 'application']) parcourir(d);
  return sortie;
}
const OUTIL_WEB = /web_search_20\d{6}|web_fetch_20\d{6}/;
const IMPORT = (cible: string) => new RegExp(`(?:from|import)\\s*\\(?\\s*['"][^'"]*${cible}(?:\\.ts)?['"]`);

describe('base de connaissance : isolement', () => {
  it('l’outil de recherche web n’est déclaré que par core/connaissance-recherche.ts', () => {
    const fichiers = sources();
    assert.ok(fichiers.includes('jobs/passage.ts') && fichiers.some((f) => f.startsWith('application/')), 'scan non vide');
    assert.deepEqual(fichiers.filter((f) => OUTIL_WEB.test(lire(f))), ['core/connaissance-recherche.ts']);
  });

  it('core/connaissance-recherche.ts n’est importé que par jobs/connaissance-recherche.ts ; les jobs de la base ne sont importés par personne', () => {
    const fichiers = sources();
    assert.deepEqual(fichiers.filter((f) => IMPORT('connaissance-recherche').test(lire(f))), ['jobs/connaissance-recherche.ts']);
    assert.deepEqual(fichiers.filter((f) => IMPORT('jobs/connaissance-fiches').test(lire(f)) || IMPORT('\\.\\/connaissance-fiches').test(lire(f))), []);
    // Lot M2 : l'atelier de contenu lit au plus 5 fiches choisies (lireFichesParIds), hors du passage et de l'empreinte du routeur.
    assert.deepEqual(fichiers.filter((f) => IMPORT('shopify-fiches').test(lire(f))), ['jobs/connaissance-fiches.ts', 'application/lib/marketing-contenu.ts']);
  });

  it('ni le relevé, ni la recherche, ni leurs connecteurs n’entrent dans l’empreinte du routeur', () => {
    const version = fichiersDeVersion();
    assert.ok(version.includes('jobs/passage.ts'));
    for (const f of ['core/connaissance-recherche.ts', 'jobs/connaissance-recherche.ts', 'jobs/connaissance-fiches.ts', 'connectors/shopify-fiches.ts', 'core/connaissance-fiche.ts']) {
      assert.ok(!version.includes(f), f);
    }
  });

  // Lot K9 (H12 h) : réponses passées de l'équipe, script local seulement. Mutant M18 de la conception `h12/ingestion-h13.md`.
  it('boîte : le script n’est importé par personne, ses modules par lui seul, hors de la version du routeur et de tout workflow', () => {
    const fichiers = sources();
    assert.deepEqual(fichiers.filter((f) => IMPORT('jobs/connaissance-boite').test(lire(f)) || (f.startsWith('jobs/') && IMPORT('\\.\\/connaissance-boite').test(lire(f)))), []);
    assert.deepEqual(fichiers.filter((f) => IMPORT('core/connaissance-boite').test(lire(f))), ['jobs/connaissance-boite.ts', 'store/connaissance-boite.ts']);
    assert.deepEqual(fichiers.filter((f) => IMPORT('store/connaissance-boite').test(lire(f))), ['jobs/connaissance-boite.ts']);
    const version = fichiersDeVersion();
    for (const f of ['jobs/connaissance-boite.ts', 'core/connaissance-boite.ts', 'store/connaissance-boite.ts']) assert.ok(!version.includes(f), f);
    for (const w of readdirSync(`${RACINE}/.github/workflows`)) assert.doesNotMatch(lire(`.github/workflows/${w}`), /connaissance-boite/, w);
  });

  it('boîte : aucun client d’IA chargé par le script, de proche en proche (aucune dépense possible), aucun import dynamique', () => {
    const vus = new Set<string>();
    const paquets = new Set<string>();
    const aLire = ['jobs/connaissance-boite.ts'];
    while (aLire.length > 0) {
      const f = aLire.pop()!;
      if (vus.has(f)) continue;
      vus.add(f);
      const source = lire(f);
      const code = source.split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
      assert.doesNotMatch(code, /\bimport\s*\(/, `import dynamique : ${f}`);
      // Import avec `from` ou import nu (`import './x.ts'`) ; les imports de type seuls ne chargent rien.
      for (const m of source.matchAll(/^import\s+(?:(?!type\s)[^;'"]*?\s+from\s+)?['"]([^'"]+)['"]/gms)) {
        if (m[1]!.startsWith('.')) aLire.push(normalize(join(dirname(f), m[1]!)));
        else paquets.add(m[1]!);
      }
    }
    assert.ok(vus.has('store/connaissance.ts') && vus.has('connectors/gmail.ts'), 'parcours non vide');
    assert.deepEqual([...paquets].filter((p) => /anthropic|openai/.test(p)), []);
    assert.deepEqual([...vus].filter((f) => /classif|connaissance-recherche|connaissance-reponse|proposition|enquete|appels-ia/.test(f)), []);
  });

  it('workflow : lancement à la main seulement (aucun cron), recherche après les fiches, aucune clé Futurlog ni Gmail', () => {
    const w = lire('.github/workflows/connaissance.yml');
    const instructions = w.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    assert.match(instructions, /on:\n\s+workflow_dispatch:/);
    assert.doesNotMatch(instructions, /schedule|cron/);
    assert.ok(instructions.indexOf('jobs/connaissance-fiches.ts') < instructions.indexOf('jobs/connaissance-recherche.ts'));
    assert.doesNotMatch(instructions, /FUTURLOG|GOOGLE_|SAV_MAILBOX/);
  });
});

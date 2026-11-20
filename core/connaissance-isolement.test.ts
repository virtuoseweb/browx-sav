// Base de connaissance (lots K1 et K2) : isolement, par lecture des sources (sans base ni réseau). L'outil de recherche web n'est déclaré que par
// core/connaissance-recherche.ts, importé par le seul job de recherche ; ni le passage, ni l'application, ni l'empreinte du routeur ne touchent
// la recherche ou le relevé des fiches ; le workflow ne se lance qu'à la main.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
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
    assert.deepEqual(fichiers.filter((f) => IMPORT('shopify-fiches').test(lire(f))), ['jobs/connaissance-fiches.ts']);
  });

  it('ni le relevé, ni la recherche, ni leurs connecteurs n’entrent dans l’empreinte du routeur', () => {
    const version = fichiersDeVersion();
    assert.ok(version.includes('jobs/passage.ts'));
    for (const f of ['core/connaissance-recherche.ts', 'jobs/connaissance-recherche.ts', 'jobs/connaissance-fiches.ts', 'connectors/shopify-fiches.ts', 'core/connaissance-fiche.ts']) {
      assert.ok(!version.includes(f), f);
    }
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

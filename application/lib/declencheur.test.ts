// Garde de la suite racine (`npm test` à la racine du dépôt) : application/lib/declencheur.ts est le seul module du dépôt qui appelle l'API
// workflow_dispatch de GitHub, et il ne vise que passage.yml. Lecture des sources seulement : aucun import de Next ni de l'application.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';

const MODULE = 'application/lib/declencheur.ts';
const APPEL = /actions\/workflows|\/dispatches\b|workflow_dispatch|api\.github\.com/;

function sources(): string[] {
  const racine = new URL('../../', import.meta.url);
  const liste: string[] = [];
  // Tout dossier de premier niveau et les fichiers de la racine, sauf node_modules, .git et data : un nouveau dossier de code est scanné
  // d'office, hors sortie de build de Next (application/.next) et hors tests.
  for (const e of readdirSync(racine, { withFileTypes: true })) {
    if (!e.isDirectory()) {
      if (/\.(?:ts|tsx|mts|cts|mjs|cjs|js|jsx)$/.test(e.name) && !/\.(?:test|spec)\.[a-z]+$/.test(e.name)) liste.push(e.name);
      continue;
    }
    if (['node_modules', '.git', 'data'].includes(e.name)) continue;
    for (const n of readdirSync(new URL(`${e.name}/`, racine), { recursive: true, encoding: 'utf8' })) {
      if (/\.(?:ts|tsx|mts|cts|mjs|cjs|js|jsx)$/.test(n) && !/\.(?:test|spec)\.[a-z]+$/.test(n) && !n.includes('node_modules') && !/(?:^|\/)\.next\//.test(n)) {
        liste.push(`${e.name}/${n}`);
      }
    }
  }
  return liste;
}

describe('seul déclencheur de passage du dépôt', () => {
  it('aucun autre module n\'appelle actions/workflows ni l\'API GitHub', () => {
    const racine = new URL('../../', import.meta.url);
    const liste = sources();
    assert.ok(liste.includes(MODULE) && liste.includes('jobs/passage.ts') && liste.includes('application/app/(app)/page.tsx'), 'la garde voit le moteur et l\'application');
    assert.deepEqual(liste.filter((f) => f !== MODULE && APPEL.test(readFileSync(new URL(f, racine), 'utf8'))), []);
  });

  it('le module ne vise que passage.yml/dispatches, en POST, et n\'écrit le jeton que dans l\'en-tête Authorization', () => {
    const source = readFileSync(new URL('./declencheur.ts', import.meta.url), 'utf8');
    const urls = [...source.matchAll(/https:\/\/[^'"`\s]+/g)].map((m) => m[0]);
    assert.deepEqual(urls, ['https://api.github.com/repos/virtuoseweb/browx-sav/actions/workflows/passage.yml/dispatches']);
    assert.deepEqual([...source.matchAll(/method: '([A-Z]+)'/g)].map((m) => m[1]), ['POST']);
    assert.deepEqual([...source.matchAll(/\$\{jeton\}/g)].map((m) => source.slice(m.index! - 23, m.index)), ['Authorization: `Bearer ']);
    assert.doesNotMatch(source, /console\.|NEXT_PUBLIC_/);
  });
});

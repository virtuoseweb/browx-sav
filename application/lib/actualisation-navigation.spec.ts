// ACTUALISATION-NAVIGATION-1222 (Simon, 2026-12-22 : « pendant l'actualisation quand je vais sur une autre page du menu je suis redirigé ») :
// <meta http-equiv="refresh"> arme un minuteur sur le document, qu'une navigation interne n'annule pas ; il rechargeait l'écran d'actualisation
// quelques secondes après le départ vers une autre page. Aucune page de l'application n'en pose ; l'écran se relit par un composant client démonté au départ.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const application = new URL('../', import.meta.url);
const sources = ['app', 'components', 'lib'].flatMap((d) => readdirSync(new URL(`${d}/`, application), { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/\.(spec|test)\.tsx?$/.test(f)).map((f) => `${d}/${f}`));
const lire = (f: string): string => readFileSync(new URL(f.split('/').map(encodeURIComponent).join('/'), application), 'utf8');

describe('naviguer pendant une actualisation', () => {
  it('aucun rechargement armé sur le document (meta refresh)', () => {
    assert.ok(sources.length > 100, String(sources.length));
    assert.deepEqual(sources.filter((f) => /<meta[^>]*http-?equiv\s*=\s*\{?["']refresh/i.test(lire(f))), []);
  });

  it('l’écran d’actualisation se relit par le composant client, seulement tant que le passage court', () => {
    assert.match(lire('app/(app)/actualisation/page.tsx'), /\{!fini && <Rafraichir toutesLesMs=\{5_000\} \/>\}/);
    assert.match(lire('components/rafraichir.tsx'), /return \(\) => window\.clearInterval\(t\)/);
  });
});

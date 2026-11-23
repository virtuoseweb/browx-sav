// Interrupteurs marche/arrêt des flux (Simon, 2026-11-22), rendus par le vrai composant (components/interrupteurs-flux.tsx) : rôle switch et état coché,
// état écrit en toutes lettres, nom du flux de l'équipe, position inverse postée ; une valeur illisible n'est jamais une position supposée ; l'équipe
// ne voit pas de bouton actif pour remettre en marche. Écran de l'administration (/canvas, exigerAdmin) : vocabulaire du canvas (« Flux 1 »), comme ses onglets. Les jetons et le plancher de police : lib/cibles-tactiles.spec.ts et lib/plancher-texte.spec.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import './reglages-vue-fixture.ts';
import { libelleFlux } from './libelles.ts';
import { FLUX } from '../../core/flux.ts';
import { FLUX_REDACTION } from '../../core/redaction.ts';

const { InterrupteursFlux } = await import(new URL('../components/interrupteurs-flux.tsx', import.meta.url).href) as typeof import('../components/interrupteurs-flux.tsx');
const action = () => {};
const rendre = (marche: Record<string, 'marche' | 'arret' | null>, admin: boolean) => renderToStaticMarkup(createElement(InterrupteursFlux, { marche, admin, action }));
const carte = (html: string, flux: string): string => {
  const i = html.indexOf(`id="interrupteur-${flux}"`);
  assert.ok(i >= 0, `carte de ${flux}`);
  return html.slice(i, html.indexOf('</li>', i));
};
const decoder = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&apos;/g, '’').replace(/\s+/g, ' ');

describe('interrupteurs marche/arrêt des flux : rendu', () => {
  const tous = Object.fromEntries(FLUX.map((f) => [f, 'marche' as const]));

  it('voie C : la carte du flux suivi par la rédaction dit que l’arrêter coupe aussi la rédaction et les modèles appris, et elle seule', async () => {
    const { EFFET_EN_PLUS } = await import(new URL('../components/interrupteurs-flux.tsx', import.meta.url).href) as typeof import('../components/interrupteurs-flux.tsx');
    assert.deepEqual(Object.keys(EFFET_EN_PLUS), [FLUX_REDACTION]);
    const html = rendre(tous, false);
    assert.match(decoder(carte(html, FLUX_REDACTION)), /coupe aussi les réponses rédigées par le service en essai et retire les modèles appris/);
    assert.equal(decoder(html).split('modèles appris').length - 1, 1);
  });
  it('lot suites (Simon, 2026-11-23) : l’écran dit qu’un flux arrêté coupe aussi les messages suivants de ses conversations', () => {
    assert.match(decoder(rendre(tous, false)), /ses demandes vont à l’équipe, les messages suivants de ses conversations aussi/);
  });

  it('un interrupteur par flux : role switch, aria-checked, nom du flux, état en toutes lettres, position inverse postée', () => {
    const html = rendre({ ...tous, flux_2: 'arret' }, true);
    assert.equal(html.split('role="switch"').length - 1, FLUX.length);
    const enMarche = carte(html, 'flux_1');
    assert.match(enMarche, /role="switch" aria-checked="true"/);
    assert.match(enMarche, /name="flux" value="flux_1"/);
    assert.match(enMarche, /name="vers" value="arret"/);
    assert.match(decoder(enMarche), new RegExp(libelleFlux('flux_1')));
    assert.match(decoder(enMarche), /En marche/);
    const arrete = carte(html, 'flux_2');
    assert.match(arrete, /aria-checked="false"/);
    assert.match(arrete, /name="vers" value="marche"/);
    assert.match(decoder(arrete), /Arrêté/);
    assert.doesNotMatch(arrete, /disabled/, 'l’administration remet en marche');
    assert.match(arrete, /aria-describedby="interrupteur-etat-flux_2"/);
  });

  it('équipe : arrêter reste permis ; remettre en marche est désactivé et dit pourquoi', () => {
    const html = rendre({ ...tous, flux_2: 'arret' }, false);
    assert.doesNotMatch(carte(html, 'flux_1'), /disabled/);
    assert.match(carte(html, 'flux_2'), /disabled/);
    assert.match(decoder(carte(html, 'flux_2')), /remise en marche par l’administration/);
  });

  it('valeur illisible : écrite telle quelle, aucun geste, jamais « En marche »', () => {
    const c = carte(rendre({ ...tous, flux_3: null }, true), 'flux_3');
    assert.match(decoder(c), /Valeur illisible/);
    assert.doesNotMatch(decoder(c), /En marche|Arrêté/);
    assert.match(c, /disabled/);
  });

  it('style : cible de 44 px par le jeton, aucune police sous 12 px', () => {
    const css = readFileSync(new URL('../components/canvas.css', import.meta.url), 'utf8');
    const bloc = css.slice(css.indexOf('.interrupteur-bouton {'));
    assert.match(bloc.slice(0, bloc.indexOf('}')), /min-height: var\(--cible-tactile\)/);
    const tailles = [...css.slice(css.indexOf('/* Interrupteurs')).matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
    assert.ok(tailles.length > 0 && tailles.every((t) => t >= 12), JSON.stringify(tailles));
  });
});

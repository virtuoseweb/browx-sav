// Plancher du texte (docs/design.md, Densité : « aucun texte d'application sous 12 px » ; écart 3 de la vague 8, graphiques de Mes chiffres).
// Garde versionnée, sans navigateur ni base, en trois volets :
// 1. toute taille déclarée dans une feuille de app/ ou components/ (`font-size`, raccourci `font`) vaut 12 px au moins, écrite en px ;
//    une unité relative (rem, em, %) ou un calcul n'est pas prouvable ici et échoue ;
// 2. aucun composant .tsx ne fixe une taille hors des feuilles (attribut SVG `fontSize`, style en ligne) ;
// 3. un graphique large ne rétrécit jamais son dessin : le SVG porte sa largeur de dessin (attribut `width`, égal à la largeur du viewBox,
//    sans style en ligne, interdit par lib/graphiques/modeles.spec.ts) et la feuille la garde comme largeur propre (`width: auto`) tout en
//    l'élargissant au cadre (`min-width: 100%`) ; sous cette largeur le cadre défile. Mesuré en navigateur avant correction : `min-width: 560px`
//    réduisait un viewBox de 720 à 0,78 et les graduations de 12 px s'affichaient à 9,3 px au téléphone.
// Mutants attendus (chacun fait échouer ce fichier) : `.graph-texte-fin { font-size: 11px }` rétabli ; `font: 500 11px/16px var(--police)` ajouté ;
// `font-size: 0.6875rem` ajouté ; `.graph-svg-large { min-width: 560px }` rétabli ; attribut `width` retiré d'un composant ; `width: 100%` sur `.graph-svg-large`.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { JEU_BARRES, JEU_CHALEUR, JEU_COURBE, JEU_LIGNES } from './graphiques/jeux.ts';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const PLANCHER_PX = 12;

function fichiers(dossier: string, ext: string): string[] {
  const out: string[] = [];
  for (const nom of readdirSync(dossier)) {
    if (nom === 'node_modules' || nom.startsWith('.')) continue;
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) out.push(...fichiers(chemin, ext));
    else if (nom.endsWith(ext)) out.push(chemin);
  }
  return out;
}
const sansCommentaires = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const feuilles = ['app', 'components'].flatMap((d) => fichiers(join(RACINE, d), '.css'));
const composants = ['app', 'components'].flatMap((d) => fichiers(join(RACINE, d), '.tsx'));

/** Taille en px d'une valeur de `font-size` ou du raccourci `font` ; `inherit` seul ne déclare rien ; toute autre forme est « non prouvable ». */
export function tailleDeclaree(propriete: 'font-size' | 'font', valeur: string): number | 'herite' | 'non prouvable' {
  const v = valeur.replace(/!important/, '').trim();
  if (/^(inherit|initial|unset|revert)$/.test(v)) return 'herite';
  // Raccourci : la taille est le premier nombre à unité, suivi de l'éventuelle « /hauteur de ligne » (la graisse 500 n'a pas d'unité).
  const t = propriete === 'font-size'
    ? /^(\d*\.?\d+)([a-z%]+)$/.exec(v)
    : /(?:^|\s)(\d*\.?\d+)([a-z%]+)(?=\/|\s|$)/.exec(v);
  return t && t[2] === 'px' ? Number(t[1]) : 'non prouvable';
}

describe('plancher du texte : feuilles de style', () => {
  it('relève les feuilles de app/ et components/, dont celle des graphiques', () => {
    assert.ok(feuilles.length >= 10, `feuilles trouvées : ${feuilles.length}`);
    assert.ok(feuilles.some((f) => f.endsWith(join('components', 'graphiques', 'graphiques.css'))));
  });

  it('lit une taille comme le navigateur : px, raccourci, unités relatives refusées', () => {
    assert.equal(tailleDeclaree('font-size', '12px'), 12);
    assert.equal(tailleDeclaree('font-size', '11px'), 11);
    assert.equal(tailleDeclaree('font', '500 11px/16px var(--police)'), 11);
    assert.equal(tailleDeclaree('font', 'inherit'), 'herite');
    assert.equal(tailleDeclaree('font-size', 'inherit'), 'herite');
    assert.equal(tailleDeclaree('font-size', '0.6875rem'), 'non prouvable');
    assert.equal(tailleDeclaree('font', 'italic 0.8em var(--police)'), 'non prouvable');
  });

  it(`aucune taille déclarée sous ${PLANCHER_PX} px, ni en unité relative`, () => {
    const fautes: string[] = [];
    let lues = 0;
    for (const f of feuilles) {
      const css = sansCommentaires(readFileSync(f, 'utf8'));
      for (const m of css.matchAll(/(?:^|[;{\s])(font-size|font)\s*:\s*([^;}]+)/g)) {
        lues++;
        const t = tailleDeclaree(m[1] as 'font-size' | 'font', m[2]!);
        if (t === 'herite') continue;
        if (t === 'non prouvable' || t < PLANCHER_PX) fautes.push(`${f.slice(RACINE.length)} : ${m[1]}: ${m[2]!.trim()}`);
      }
    }
    assert.ok(lues > 50, `déclarations lues : ${lues}`);
    assert.deepEqual(fautes, []);
  });
});

describe('plancher du texte : composants', () => {
  it('aucun composant ne fixe une taille de texte hors des feuilles', () => {
    const fautes = composants.filter((f) => /\bfontSize\b|font-size|\bfont:/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(RACINE.length));
    assert.ok(composants.length >= 20, `composants trouvés : ${composants.length}`);
    assert.deepEqual(fautes, []);
  });
});

// ---- Graphiques : le dessin ne rétrécit pas sous sa largeur ------------------------------------------------------------------------------------------

registerHooks({
  load: (url, context, nextLoad) => {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
const charger = async (chemin: string, nom: string): Promise<ComponentType<never>> =>
  ((await import(new URL(`../components/graphiques/${chemin}`, import.meta.url).href)) as Record<string, ComponentType<never>>)[nom]!;
const rendre = (C: ComponentType<never>, props: object): string => renderToStaticMarkup(createElement(C, props as never));

/** Balise ouvrante du SVG principal d'une figure (classe graph-svg). */
function svgPrincipal(html: string): string {
  const balise = /<svg class="graph-svg[^"]*"[^>]*>/.exec(html)?.[0];
  assert.ok(balise, 'SVG principal absent');
  return balise;
}
const largeurViewBox = (balise: string): number => Number(/viewBox="0 0 (\d+(?:\.\d+)?) /.exec(balise)![1]);

describe('plancher du texte : graphiques à l’échelle 1 au moins', () => {
  const regles = sansCommentaires(readFileSync(join(RACINE, 'components', 'graphiques', 'graphiques.css'), 'utf8'));

  it('le texte des graphiques est déclaré à 12 px', () => {
    assert.match(regles, /\.graph-svg text\s*\{[^}]*font-size:\s*12px/);
  });

  it('un graphique large garde sa largeur de dessin et s’élargit au cadre, sans jamais rétrécir', () => {
    const regle = /\.graph-svg-large\s*\{([^}]*)\}/.exec(regles)?.[1] ?? '';
    assert.match(regle, /(^|;)\s*width:\s*auto\s*(;|$)/);
    assert.match(regle, /min-width:\s*100%/);
    assert.match(regle, /max-width:\s*none/);
  });

  const larges: [string, string, string, object][] = [
    ['barres mensuelles', 'barres-mensuelles.tsx', 'BarresMensuelles', JEU_BARRES],
    ['barres mensuelles, largeur choisie', 'barres-mensuelles.tsx', 'BarresMensuelles', { ...JEU_BARRES, largeur: 900 }],
    ['courbe', 'courbe.tsx', 'Courbe', JEU_COURBE],
    ['courbe, largeur choisie', 'courbe.tsx', 'Courbe', { ...JEU_COURBE, largeur: 880 }],
    ['barres horizontales', 'barres-horizontales.tsx', 'BarresHorizontales', JEU_LIGNES],
  ];
  for (const [nom, fichier, exporte, props] of larges) {
    it(`${nom} : le SVG porte une largeur égale à celle du viewBox`, async () => {
      const balise = svgPrincipal(rendre(await charger(fichier, exporte), props));
      assert.match(balise, /class="graph-svg graph-svg-large"/);
      const declaree = / width="(\d+(?:\.\d+)?)"/.exec(balise)?.[1];
      assert.equal(Number(declaree), largeurViewBox(balise), balise);
    });
  }

  it('carte de chaleur : dessin à sa taille propre (largeur = viewBox, sans rétrécir)', async () => {
    const balise = svgPrincipal(rendre(await charger('carte-chaleur.tsx', 'CarteChaleur'), JEU_CHALEUR));
    assert.match(balise, /class="graph-svg graph-svg-fixe"/);
    assert.equal(Number(/ width="(\d+(?:\.\d+)?)"/.exec(balise)![1]), largeurViewBox(balise));
    assert.match(regles, /\.graph-svg-fixe\s*\{[^}]*width:\s*auto;[^}]*max-width:\s*none/);
  });
});

// Champ « conversations rejouées par passage » de la page Réglages (app/(app)/reglages/champ-ombre-fils.tsx) : rendu par react-dom/server, valeur en vigueur
// (départ compris), bornes, aide, et branchement dans la seule partie administration de la page. node --test ne lit pas le JSX : crochet de chargement
// (comme lib/pieces-jointes-rendu.spec.ts).
// Mutants attendus : valeur de départ non affichée quand le réglage est absent, bornes du champ changées, champ caché ou cible d'une autre clé, aide sans
// la valeur habituelle ni le coût, champ rendu dans la vue de l'équipe : chacun fait échouer ce fichier.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { CLE_FILS_REJOUES, OMBRE_FILS_DEPART, OMBRE_FILS_MAX, OMBRE_FILS_MIN } from '../../store/ombre-fils.ts';
import type { ReglageAffiche } from '../../store/reglages.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/link' ? 'next/link.js' : specifier, context), // lib/affichage.tsx (Marqueur)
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

type Props = { r: ReglageAffiche; action: (f: FormData) => void };
const { ChampOmbreFils } = await import(new URL('../app/(app)/reglages/champ-ombre-fils.tsx', import.meta.url).href) as { ChampOmbreFils: ComponentType<Props> };
const rendre = (r: ReglageAffiche): string => renderToStaticMarkup(createElement(ChampOmbreFils, { r, action: () => {} }));
const reglage = (brute: string | null, effective: string | null): ReglageAffiche => ({ cle: CLE_FILS_REJOUES, brute, effective });

describe('champ « conversations rejouées par passage »', () => {
  it('jamais posé : la valeur de départ est la valeur en vigueur, affichée et proposée dans le champ, marquée « par défaut »', () => {
    const html = rendre(reglage(null, String(OMBRE_FILS_DEPART)));
    assert.match(html, new RegExp(`${OMBRE_FILS_DEPART} conversations \\(par défaut\\)`));
    assert.ok((/<input [^>]*type="number"[^>]*>/.exec(html)?.[0] ?? '').includes(`value="${OMBRE_FILS_DEPART}"`));
  });

  it('posé à 70 : 70 affiché et proposé, plus de « par défaut » ; une seule conversation au singulier', () => {
    const html = rendre(reglage('70', '70'));
    assert.match(html, /70 conversations</);
    assert.doesNotMatch(html, /par défaut/);
    assert.ok((/<input [^>]*type="number"[^>]*>/.exec(html)?.[0] ?? '').includes('value="70"'));
    assert.match(rendre(reglage('1', '1')), /1 conversation</);
  });

  it('formulaire : clé cachée, nombre de 1 à 100 obligatoire, case de confirmation (confirme=oui), bouton', () => {
    const html = rendre(reglage(null, '6'));
    assert.match(html, new RegExp(`<form[^>]*data-cle="${CLE_FILS_REJOUES}"`));
    assert.match(html, new RegExp(`type="hidden" name="cle" value="${CLE_FILS_REJOUES}"`));
    const nombre = /<input [^>]*type="number"[^>]*>/.exec(html)?.[0] ?? '';
    for (const a of [`min="${OMBRE_FILS_MIN}"`, `max="${OMBRE_FILS_MAX}"`, 'required', 'name="valeur"']) assert.ok(nombre.includes(a), a);
    const case_ = /<input [^>]*type="checkbox"[^>]*>/.exec(html)?.[0] ?? '';
    for (const a of ['required', 'name="confirme"', 'value="oui"']) assert.ok(case_.includes(a), a);
    assert.match(html, /<button type="submit"[^>]*>Changer le nombre<\/button>/);
  });

  it('libellé clair et aide : valeur habituelle, monter jusqu\'à 100 puis remettre, coût de deux appels d\'IA par conversation', () => {
    const html = rendre(reglage(null, '6'));
    assert.match(html, /Conversations rejouées par passage \(mesure d’ombre\)/);
    assert.match(html, new RegExp(`Valeur habituelle : ${OMBRE_FILS_DEPART}\\.`));
    assert.match(html, new RegExp(`la monter \\(jusqu&#x27;à ${OMBRE_FILS_MAX}\\) pour tout rejouer, puis la remettre à ${OMBRE_FILS_DEPART}`));
    assert.match(html, /environ 2 appels d&#x27;IA/);
  });

  it('valeur illisible en base : dite, aucune valeur supposée dans le champ', () => {
    const html = rendre(reglage('plein', null));
    assert.match(html, /illisible en base/);
    assert.doesNotMatch(/<input [^>]*type="number"[^>]*>/.exec(html)?.[0] ?? '', /value=/);
  });

  it('branchement : dans les détails techniques de l\'administration seulement, avec la Server Action changer', () => {
    const page = readFileSync(new URL('../app/(app)/reglages/page.tsx', import.meta.url), 'utf8');
    const champ = page.indexOf('<ChampOmbreFils');
    assert.ok(champ > page.indexOf('id="titre-details-techniques"'), 'après l\'en-tête des détails techniques');
    assert.ok(champ > page.indexOf("if (role !== 'admin')") , 'après le retour de la vue de l\'équipe');
    assert.equal(page.split('<ChampOmbreFils').length - 1, 1, 'un seul rendu');
    assert.match(page.slice(champ, champ + 120), /action=\{changer\}/);
    assert.match(page.slice(champ, champ + 120), new RegExp(`r\\[CLE_FILS_REJOUES\\]`));
  });
});

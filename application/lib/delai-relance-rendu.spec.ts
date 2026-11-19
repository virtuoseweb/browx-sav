// REGLAGES-DELAIS-ECRAN (lot 3) : champ « délai avant la relance de la cliente » de la page Réglages (app/(app)/reglages/champ-delai-relance.tsx), rendu
// par react-dom/server : valeur en vigueur (défaut 4 du registre marqué), bornes 1 à 30, confirmation, phrase « rien ne part », et branchement dans la
// vue de l'ÉQUIPE (réglable par toute l'équipe, H9) avec la Server Action changer. Carte d'administration de l'interrupteur des échéances.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { CLE_DELAI_RELANCE, valeurEffective } from '../../store/reglages.ts';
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
const { ChampDelaiRelance } = await import(new URL('../app/(app)/reglages/champ-delai-relance.tsx', import.meta.url).href) as { ChampDelaiRelance: ComponentType<Props> };
const rendre = (r: ReglageAffiche): string => renderToStaticMarkup(createElement(ChampDelaiRelance, { r, action: () => {} }));
const reglage = (brute: string | null, effective: string | null): ReglageAffiche => ({ cle: CLE_DELAI_RELANCE, brute, effective });
const nombre = (html: string): string => /<input [^>]*type="number"[^>]*>/.exec(html)?.[0] ?? '';

describe('champ « délai avant la relance de la cliente » (REGLAGES-DELAIS-ECRAN)', () => {
  it('jamais posé : 4 jours ouvrés, marqué « par défaut », proposé dans le champ ; posé à 1 : singulier, plus de « par défaut »', () => {
    const html = rendre(reglage(null, '4'));
    assert.match(html, /4 jours ouvrés \(par défaut\)/);
    assert.ok(nombre(html).includes('value="4"'));
    const un = rendre(reglage('1', '1'));
    assert.match(un, /1 jour ouvré</);
    assert.doesNotMatch(un, /par défaut/);
  });

  it('formulaire : clé cachée, nombre de 1 à 30 obligatoire, confirmation, bouton ; phrase « une seule fois », « rien ne part »', () => {
    const html = rendre(reglage(null, '4'));
    assert.match(html, new RegExp(`type="hidden" name="cle" value="${CLE_DELAI_RELANCE}"`));
    for (const a of ['min="1"', 'max="30"', 'required', 'name="valeur"']) assert.ok(nombre(html).includes(a), a);
    const case_ = /<input [^>]*type="checkbox"[^>]*>/.exec(html)?.[0] ?? '';
    for (const a of ['required', 'name="confirme"', 'value="oui"']) assert.ok(case_.includes(a), a);
    assert.match(html, /<button type="submit"[^>]*>Changer le délai<\/button>/);
    assert.match(html, /une seule fois/);
    assert.match(html, /rien ne part/);
  });

  it('valeur invalide en base (revue adverse du lot 3) : la vraie lecture applique le défaut, la page dit « par défaut », jamais une valeur réglée', () => {
    for (const brute of ['abc', '99', '04']) {
      const html = rendre(reglage(brute, valeurEffective(CLE_DELAI_RELANCE, brute)));
      assert.match(html, /4 jours ouvrés \(par défaut\)/, brute);
    }
  });

  it('lecture en échec (effective absente) : dit, aucune valeur supposée dans le champ', () => {
    const html = rendre(reglage('plein', null));
    assert.match(html, /illisible/);
    assert.doesNotMatch(nombre(html), /value=/);
  });

  it('branchement : dans la vue de l\'équipe (avant les détails techniques), une seule fois, avec changer ; échéances : carte d\'administration seule', () => {
    const page = readFileSync(new URL('../app/(app)/reglages/page.tsx', import.meta.url), 'utf8');
    const vue = page.indexOf('async function VueEquipe');
    const champ = page.indexOf('<ChampDelaiRelance');
    assert.ok(champ > vue && champ < page.indexOf('function MessageEquipe'), 'dans VueEquipe');
    assert.equal(page.split('<ChampDelaiRelance').length - 1, 1);
    assert.match(page.slice(champ, champ + 100), /r=\{r\[CLE_DELAI_RELANCE\]!\} action=\{changer\}/);
    const ech = page.indexOf('<Echeances ');
    assert.ok(ech > page.indexOf('id="titre-details-techniques"'), 'échéances : détails techniques');
    assert.match(page.slice(page.indexOf('function Echeances'), ech), /reserve role=\{role\}/);
  });
});

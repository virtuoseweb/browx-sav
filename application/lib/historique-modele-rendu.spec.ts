// MODELES-JOURNAL-VISIBLE (lot 3, H11) : les changements d'une réponse type vus par l'équipe (components/historique-modele-equipe.tsx), rendus par
// react-dom/server : qui et quand, version en vigueur marquée, texte d'origine en dernier, aucune adresse ni empreinte, branchement dans la page du texte.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/link' ? 'next/link.js' : specifier, context),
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

type V = { id: number; qui: string; le: Date; active: boolean };
const { HistoriqueModeleEquipe } = await import(new URL('../components/historique-modele-equipe.tsx', import.meta.url).href) as { HistoriqueModeleEquipe: ComponentType<{ versions: readonly V[]; enPlus: boolean }> };
type R = { id: number; qui: string; le: Date };
const rendre = (versions: readonly V[], enPlus = false, retours: readonly R[] = []): string => renderToStaticMarkup(createElement(HistoriqueModeleEquipe as ComponentType<{ versions: readonly V[]; enPlus: boolean; retours: readonly R[] }>, { versions, enPlus, retours }));
const actives = (html: string): string[] => [...html.matchAll(/data-version="(\w+)" data-active="oui"/g)].map((m) => m[1]!);

describe('changements d’une réponse type vus par l’équipe (MODELES-JOURNAL-VISIBLE)', () => {
  const v = [{ id: 12, qui: 'vous', le: new Date('2026-11-18T09:00:00Z'), active: true }, { id: 9, qui: 'Simon', le: new Date('2026-11-17T22:30:00Z'), active: false }];

  it('qui et quand, la plus récente d’abord, version en vigueur marquée, texte d’origine en dernier', () => {
    const html = rendre(v);
    assert.match(html, /<h2[^>]*>Les changements de ce texte<\/h2>/);
    assert.match(html, /Changé le 18 novembre 2026 par vous[^]*Changé le 17 novembre 2026 par Simon[^]*Texte d’origine de Brow\.X/);
    assert.deepEqual(actives(html), ['12']);
    assert.doesNotMatch(html, /@|empreinte|T\d+/);
  });

  it('retour au texte d’origine : l’origine est en vigueur ; jamais modifié : rien ; au-delà de la borne : dit', () => {
    assert.deepEqual(actives(rendre(v.map((x) => ({ ...x, active: false })))), ['origine']);
    assert.equal(rendre([]), '');
    assert.match(rendre(v, true), /data-versions-en-plus[^>]*>Les changements plus anciens ne sont pas affichés/);
    assert.doesNotMatch(rendre(v), /data-versions-en-plus/);
  });

  it('MODELES-JOURNAL-RETOUR-FICHIER : un retour au texte d’origine est rangé à sa date parmi les versions ; seul, il suffit à montrer la section', () => {
    const r = [{ id: 40, qui: 'Simon', le: new Date('2026-11-17T23:00:00Z') }];
    const html = rendre(v.map((x) => ({ ...x, active: false })), false, r);
    assert.match(html, /Changé le 18 novembre 2026 par vous[^]*Texte d’origine remis le 18 novembre 2026 par Simon[^]*Changé le 17 novembre 2026 par Simon[^]*Texte d’origine de Brow\.X/);
    assert.match(rendre([], false, r), /data-retour-origine[^>]*><span>Texte d’origine remis le 18 novembre 2026 par Simon/);
    const page = readFileSync(new URL('../app/(app)/modeles/[code]/page.tsx', import.meta.url), 'utf8');
    assert.match(page, /requeteRetoursAuFichier\(db, code, VERSIONS_EQUIPE\)/);
    assert.match(page, /retours=\{retours\.map\(\(x\) => \(\{ id: x\.id, qui: quiPourEquipe\(x\.auteur/);
  });

  it('branché dans la page du texte, pour l’équipe comme pour l’administration, borné à 20 et lu un de plus', () => {
    const page = readFileSync(new URL('../app/(app)/modeles/[code]/page.tsx', import.meta.url), 'utf8');
    assert.match(page, /requeteHistorique\(db, code, VERSIONS_EQUIPE \+ 1\)/);
    assert.match(page, /\{editeur && <HistoriqueModeleEquipe enPlus=\{historique\.length > VERSIONS_EQUIPE\}/);
    assert.match(page, /qui: quiPourEquipe\(v\.auteur, session\?\.user\?\.email \?\? ''\)/);
  });
});

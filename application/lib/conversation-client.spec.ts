// Texte cité dans la conversation (lot « Lecture du fil ») : la citation et l'e-mail d'origine sont du texte écrit par une cliente ou repris d'un
// e-mail : ils portent `data-texte-cliente`, sinon la porte M1 (scripts/verifier-mots-equipe.ts) les lit comme du vocabulaire de l'application et la
// route /dossiers/[id] rougit dès qu'une cliente répond à une réponse type de Brow.X (« dossier », « passage du livreur »). Rendu réel des
// composants (react-dom/server) puis lecture par la vraie porte.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { chercher, extraire } from '../../scripts/verifier-mots-equipe.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/navigation' ? 'next/navigation.js' : specifier, context),
  load: (url, context, nextLoad) => {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

const C = await import(new URL('../components/conversation-client.tsx', import.meta.url).href) as {
  CiteRepliee: ComponentType<{ texte: string; id: string; resume: string }>;
  OrigineFil: ComponentType<{ resume: string; detail: string | null; texte: string; id: string }>;
};
const REPONSE_TYPE = 'Merci\n> Votre dossier est en exception, ticket 12, passage du livreur';
const enPage = (corps: string) => `<!DOCTYPE html><html><head><title>Demandes</title></head><body><header></header><main id="contenu">${corps}</main></body></html>`;

describe('texte cité : lu par la porte M1 comme texte de cliente, pas comme vocabulaire', () => {
  it('une citation repliée n’est pas lue dans la page', () => {
    const html = renderToStaticMarkup(createElement(C.CiteRepliee, { texte: REPONSE_TYPE, id: 'c1', resume: 'Voir le message cité' }));
    assert.match(html, /data-texte-cliente/);
    assert.deepEqual(chercher(extraire(enPage(html)), 'page').trouvailles, []);
  });
  it('l’e-mail d’origine (texte et en-tête repris du message) n’est pas lu dans la page', () => {
    const html = renderToStaticMarkup(createElement(C.OrigineFil, {
      resume: 'Elle répond à cet e-mail de la boutique', detail: 'De : Service dossier', texte: REPONSE_TYPE, id: 'o1',
    }));
    assert.deepEqual(chercher(extraire(enPage(html)), 'page').trouvailles, []);
  });
});

// Rendu du bloc « Joindre » de « Répondre » (DOCUMENTS-EQUIPE-1228) : guide à part des attestations, liste de l'équipe, fichiers, et le bloc tant que le service n'est pas prêt.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { DOCUMENTS, PAGE_DOCUMENTS, REFUS_FICHIER } from './vocabulaire-factures.ts';

registerHooks({
  resolve: (specifier, context, suite) => (/commandes-facture-ia\.ts$/.test(specifier) ? { url: 'data:text/javascript,export const remplirFactureIa=async()=>{}', shortCircuit: true }
    : suite(specifier === 'next/navigation' ? 'next/navigation.js' : specifier, context)),
  load: (url, context, suite) => {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return suite(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), { fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
type Module = typeof import('../components/documents-commande.tsx');
const M = await import(new URL('../components/documents-commande.tsx', import.meta.url).href) as Module;
type Props = Parameters<Module['DocumentsCommande']>[0];
const rendre = (documentsEquipe: Props['documentsEquipe']): string =>
  renderToStaticMarkup(createElement(M.DocumentsCommande as ComponentType<Props>, { dossierId: 7, commandes: ['#15400'], tvaLue: null, documentsEquipe }));

describe('bloc « Joindre »', () => {
  it('guide PURE K et liste de l\'équipe à cocher et à voir, hors des attestations ; fichiers de l\'ordinateur', () => {
    const html = rendre([{ id: 3, titre: 'Notice du sérum', taille: 1_400_000 }]);
    const [avant, attestations] = html.split(DOCUMENTS.attestations) as [string, string];
    assert.match(avant, /name="attestations"[^>]*value="guide_pure_k"/);
    assert.match(avant, /href="\/api\/attestation\?type=guide_pure_k"/);
    assert.match(avant, /name="documents_equipe"[^>]*value="3"/);
    assert.match(avant, /Notice du sérum.*1,4\sMo/s);
    assert.match(avant, /href="\/api\/document-equipe\?id=3"/);
    assert.match(avant, /type="file" multiple=""[^>]*name="fichiers"/);
    assert.match(avant, /href="\/modeles\/documents" target="_blank"/);
    assert.doesNotMatch(attestations, /guide_pure_k|documents_equipe/);
    assert.equal(attestations.match(/name="attestations"/g)?.length, 5);
  });
  it('tant que la liste n\'est pas prête : dit simplement, aucun champ de fichier, le guide et le reste toujours là', () => {
    const html = rendre(null);
    assert.ok(html.includes(DOCUMENTS.pasPrets));
    assert.doesNotMatch(html, /type="file"/);
    assert.match(html, /value="guide_pure_k"/);
    assert.match(html, /name="doc_types"/);
  });
  it('mots de l\'équipe seulement', () => {
    const textes = (v: unknown): string[] => (typeof v === 'string' ? [v] : typeof v === 'function' ? [String(v('x', 'y'))] : Object.values(v as object).flatMap(textes));
    for (const t of textes([DOCUMENTS, PAGE_DOCUMENTS, REFUS_FICHIER])) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});

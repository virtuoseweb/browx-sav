// RATTACHEMENT-TARDIF-LECTURE (lot C, 2026-11-19) : le lien `rattache_a` lu dans les deux sens (store/dossiers.ts lireRattachements) sur une base
// Postgres jetable locale (SAV_TEST_DATABASE_URL, déjà migrée ; sans elle, ce bloc saute), et rendu en liens par components/rattachements.tsx
// (react-dom/server), branché dans la page de la demande. Jamais un numéro de demande affiché.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { lireRattachements } from '../../store/dossiers.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/link' ? 'next/link.js' : specifier, context),
  load: (url, context, nextLoad) => {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
type P = { suiteDe: number | null; reprisesDans: readonly number[] };
const { Rattachements } = await import(new URL('../components/rattachements.tsx', import.meta.url).href) as { Rattachements: ComponentType<P> };
const rendre = (p: P): string => renderToStaticMarkup(createElement(Rattachements, p));

describe('rattachement tardif : rendu en liens dans les deux sens', () => {
  it('suite d’une demande close, reprise dans une nouvelle demande, rien sans lien ; aucun numéro dans le texte', () => {
    assert.equal(rendre({ suiteDe: null, reprisesDans: [] }), '');
    const html = rendre({ suiteDe: 41, reprisesDans: [77] });
    assert.match(html, /data-suite-de="41">Elle a récrit après la clôture d’une demande précédente\. <a href="\/dossiers\/41">Voir la demande précédente<\/a>/);
    assert.match(html, /data-reprise-dans="77">[^<]*nouvelle demande\. <a href="\/dossiers\/77">Voir la nouvelle demande<\/a>/);
    assert.doesNotMatch(html.replace(/<[^>]*>/g, ''), /\d/);
  });
  it('branché dans la page de la demande, lu en base, sans casser la page en échec', () => {
    const page = readFileSync(new URL('../app/(app)/dossiers/[id]/page.tsx', import.meta.url), 'utf8');
    assert.match(page, /lireRattachements\(db, d\.id\)\.catch\(/);
    assert.match(page, /<Rattachements \{\.\.\.rattachements\} \/>/);
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
describe('rattachement tardif : lecture en base', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); await base.sql`truncate dossiers restart identity cascade`; });
  after(async () => { await base?.fermer(); });
  it('la close voit ses reprises (la plus récente d’abord), la reprise voit sa close, une autre ne voit rien', async () => {
    const [close] = await base.db.insert(s.dossiers).values({ etat: 'AUTO' }).returning();
    const [r1] = await base.db.insert(s.dossiers).values({ etat: 'AUTO', rattacheA: close!.id }).returning();
    const [r2] = await base.db.insert(s.dossiers).values({ etat: 'AUTO', rattacheA: close!.id }).returning();
    const [seule] = await base.db.insert(s.dossiers).values({ etat: 'AUTO' }).returning();
    assert.deepEqual(await lireRattachements(base.db, close!.id), { suiteDe: null, reprisesDans: [r2!.id, r1!.id] });
    assert.deepEqual(await lireRattachements(base.db, r1!.id), { suiteDe: close!.id, reprisesDans: [] });
    assert.deepEqual(await lireRattachements(base.db, seule!.id), { suiteDe: null, reprisesDans: [] });
  });
});

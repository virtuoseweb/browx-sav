// VUE-ATTENTES-CONVERSATION (lot 3) : section « Ce que le service attend » de l'onglet « En attente » (components/attentes-conversation.tsx), rendue par
// react-dom/server : comptes par attente, une ligne par demande avec lien, ancienneté, mention de prise en main, tri, lecture en échec, et branchement
// dans la page Demandes (onglet « En attente » seulement, hors vue simulée).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { DossierEnAttente } from '../../store/conversations.ts';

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

type Props = { attentes: readonly DossierEnAttente[] | null; maintenant: Date; tri: string; libelles?: ReadonlyMap<number, string> };
const mod = await import(new URL('../components/attentes-conversation.tsx', import.meta.url).href) as {
  AttentesConversation: ComponentType<Props>; trierAttentes: (l: readonly DossierEnAttente[], tri: string) => DossierEnAttente[]; anciennete: (d: Date, m: Date) => number;
};
const MAINTENANT = new Date('2026-11-19T12:00:00Z');
const jours = (n: number): Date => new Date(MAINTENANT.getTime() - n * 86_400_000);
const a = (dossierId: number, attenteDe: DossierEnAttente['attenteDe'], j: number, gelee = false): DossierEnAttente => ({ dossierId, attenteDe, depuis: jours(j), gelee, source: 'conversation' });
const rendre = (attentes: readonly DossierEnAttente[] | null, tri = 'recentes', libelles?: ReadonlyMap<number, string>): string => renderToStaticMarkup(createElement(mod.AttentesConversation, { attentes, maintenant: MAINTENANT, tri, libelles }));
const ordre = (html: string): string[] => [...html.matchAll(/data-demande="(\d+)"/g)].map((m) => m[1]!);

describe('section « Ce que le service attend » (VUE-ATTENTES-CONVERSATION)', () => {
  const l = [a(7, 'cliente', 2), a(3, 'futurlog', 90), a(9, 'equipe', 0, true), a(5, 'evenement', 31)];

  it('une ligne par attente, lien vers la demande, ancienneté et qui doit agir', () => {
    const html = rendre(l);
    assert.match(html, /<h2[^>]*>Ce que le service attend<\/h2>/);
    for (const id of [3, 5, 7, 9]) assert.match(html, new RegExp(`href="/dossiers/${id}"`));
    assert.match(html, /data-demande="3"[^]*?Réponse de Futurlog[^]*?depuis 90 jours[^]*?Futurlog/);
    assert.match(html, /data-demande="9"[^]*?Un geste de votre équipe · votre équipe s’en occupe[^]*?depuis aujourd’hui/);
    assert.match(html, /data-demande="7"[^]*?depuis 2 jours/);
    assert.match(html, /Futurlog répond toujours : ces demandes restent ici, sans relance/);
    // Vrai ou rien (ux-equipe principe 3) : aucune relance de la cliente ne part aujourd'hui, la page ne dit jamais le contraire.
    assert.match(html, /Le service ne relance pas encore les clientes : à vous de relancer une cliente sans réponse/);
    assert.doesNotMatch(html, /est relancée/);
  });

  it('chaque ligne est nommée par le sujet de la demande, jamais par son numéro (ux-equipe principe 1)', () => {
    const html = rendre(l, 'recentes', new Map([[3, 'Demande, suivi de colis'], [7, 'Demande, livré non reçu']]));
    assert.match(html, /data-demande="3"[^]*?<span class="dm-ligne-nom">Demande, suivi de colis<\/span>/);
    assert.match(html, /data-demande="5"[^]*?<span class="dm-ligne-nom">Demande<\/span>/, 'sujet inconnu ou lecture en échec : « Demande »');
    const texte = html.replace(/<[^>]*>/g, ' ');
    assert.doesNotMatch(texte, /\b(3|5|7|9)\b(?! jours?)/, 'aucun numéro de demande dans le texte rendu');
  });

  it('comptes par attente, dans l’ordre équipe, cliente, Futurlog, événement', () => {
    const html = rendre([...l, a(11, 'cliente', 1)]);
    assert.deepEqual([...html.matchAll(/data-attente-compte="(\w+)"><dt>[^<]*<\/dt><dd>(\d+)/g)].map((m) => `${m[1]}=${m[2]}`), ['equipe=1', 'cliente=2', 'futurlog=1', 'evenement=1']);
  });

  it('tri : les plus récentes d’abord par défaut (celui de la page), les plus anciennes avec le tri « attente »', () => {
    assert.deepEqual(ordre(rendre(l)), ['9', '7', '5', '3']);
    assert.deepEqual(ordre(rendre(l, 'attente')), ['3', '5', '7', '9']);
    assert.deepEqual(mod.trierAttentes([a(4, 'cliente', 3), a(2, 'equipe', 3)], 'attente').map((x) => x.dossierId), [2, 4]);
  });

  it('ancienneté en jours pleins, jamais négative', () => {
    assert.equal(mod.anciennete(jours(1.9), MAINTENANT), 1);
    assert.equal(mod.anciennete(new Date(MAINTENANT.getTime() + 3_600_000), MAINTENANT), 0);
  });

  it('rien en attente : aucune section ; lecture en échec : dite, sans liste', () => {
    assert.equal(rendre([]), '');
    const html = rendre(null);
    assert.match(html, /data-attentes-illisibles/);
    assert.doesNotMatch(html, /dm-ligne/);
  });

  it('branchée dans Demandes : onglet « En attente » seulement, lecture en échec rattrapée', () => {
    const page = readFileSync(new URL('../app/(app)/dossiers/(liste)/page.tsx', import.meta.url), 'utf8');
    assert.match(page, /vue === 'attente' \? dossiersEnAttente\(db\)\.catch\(\(\) => null\) : Promise\.resolve\(undefined\)/);
    assert.match(page, /\{vue === 'attente' && attentes !== undefined && <AttentesConversation attentes=\{attentes\} maintenant=\{maintenant\} tri=\{tri\} libelles=\{libellesAttentes\} \/>\}/);
    assert.match(page, /sujetsDesDossiers\(db, attentes\.map\(\(x\) => x\.dossierId\)\)[^]*?nomDuLien\(null, sujetAffiche\(cle\)\)/);
  });
});

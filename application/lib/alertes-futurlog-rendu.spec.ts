// Alertes de Futurlog (ALERTES-FUTURLOG-1224) par le RENDU RÉEL des deux composants (react-dom/server). Aucune base, aucun réseau. Données fictives.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { ComponentType } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { CAUSES_ERREUR } from '../../core/alertes-futurlog.ts';
import type { AlerteAffichee } from '../../core/alertes-futurlog.ts';
import type { AlertesLues } from '../../store/alertes-futurlog.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { ALERTES, CAUSES } from './vocabulaire-alertes-futurlog.ts';

registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (/^next\/[a-z-]+$/.test(specifier)) return suite(`${specifier}.js`, context);
    return suite(specifier, context);
  },
  load(url, context, suite) {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return suite(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
const c = (await import(new URL('../components/alertes-futurlog.tsx', import.meta.url).href)) as {
  ACorrigerChezFuturlog: ComponentType<{ lues: AlertesLues | null; maintenant: Date }>; AlertesDeLaDemande: ComponentType<{ alertes: readonly AlerteAffichee[] }>;
};
const texte = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const attributs = (html: string, a: string): string[] => [...html.matchAll(new RegExp(`${a}="([^"]*)"`, 'g'))].map((m) => m[1]!);
const MAINTENANT = new Date('2026-12-24T11:00:00Z');
const liste = (lues: AlertesLues | null): string => renderToStaticMarkup(createElement(c.ACorrigerChezFuturlog, { lues, maintenant: MAINTENANT }));
const bloc = (alertes: AlerteAffichee[]): string => renderToStaticMarkup(createElement(c.AlertesDeLaDemande, { alertes }));
const lues = (x: Partial<AlertesLues>): AlertesLues => ({ alertes: [], enErreur: [], erreursLuesLe: new Date('2026-12-24T10:00:00Z'), ...x });

describe('« À corriger chez Futurlog »', () => {
  it('une ligne par commande bloquée, la plus ancienne d\'abord ; rejet proche au-delà de 21 jours ; lien vers le site de Futurlog, aucun formulaire', () => {
    const html = liste(lues({ enErreur: ['#90103', '#90102', '#90104'], alertes: [
      { id: 'a', le: '2026-12-01T10:00:00.000Z', type: 'erreur', commande: '#90102', cause: 'montant_ligne' },
      { id: 'b', le: '2026-12-23T10:00:00.000Z', type: 'erreur', commande: '#90103', cause: 'adresse_incorrecte' },
      { id: 'c', le: '2026-12-22T10:00:00.000Z', type: 'erreur', commande: '#90109', cause: 'adresse_incorrecte' },
    ] }));
    assert.deepEqual(attributs(html, 'data-commande-a-corriger'), ['#90104', '#90102', '#90103'], '#90109, corrigée, n\'y est plus');
    assert.deepEqual(attributs(html, 'data-cause'), ['inconnue', 'montant_ligne', 'adresse_incorrecte']);
    assert.match(texte(html), /#90102 · Montant d’un article manquant ou incorrect · signalée le 01\/12\/2026, il y a 23 jours Rejet proche/);
    assert.match(texte(html), /#90103 · Adresse incorrecte · signalée le 23\/12\/2026, il y a 1 jour(?! Rejet)/);
    assert.equal((texte(html).match(/Rejet proche/g) ?? []).length, 1);
    assert.match(html, /href="\/commandes\/90102"/);
    assert.match(html, /href="https:\/\/extranet\.futurlog\.com"[^>]*rel="noopener noreferrer"/);
    assert.match(texte(html), /3 commandes\. Relevé 24\/12\/2026/);
    assert.doesNotMatch(html, /<form/);
    assert.deepEqual(trouverMotsInterdits(texte(html)), []);
  });
  it('rien à corriger, jamais relevé, base illisible : trois phrases distinctes', () => {
    assert.match(texte(liste(lues({}))), /Aucune commande à corriger\. Relevé 24\/12\/2026/);
    assert.doesNotMatch(liste(lues({})), /extranet/);
    const jamais = texte(liste(lues({ erreursLuesLe: null })));
    assert.match(jamais, /Pas encore relevé/);
    assert.doesNotMatch(jamais, /Aucune commande à corriger/, 'jamais « aucune » sans lecture');
    assert.match(texte(liste(null)), /n’ont pas pu être lues/);
  });
  it('chaque cause a ses mots, sans mot interdit pour l\'équipe', () => {
    for (const x of CAUSES_ERREUR) assert.deepEqual(trouverMotsInterdits(CAUSES[x]), [], x);
    for (const t of [ALERTES.titre, ALERTES.intro, ALERTES.vide, ALERTES.jamais, ALERTES.indisponible, ALERTES.ouvrir, ALERTES.rejetProche]) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});

describe('bloc de la page d\'une demande', () => {
  it('commande bloquée et problème de livraison ; rien sans alerte', () => {
    assert.equal(bloc([]), '');
    const html = bloc([
      { type: 'erreur', commande: '#90102', cause: 'adresse_incorrecte', le: '2026-12-20T10:00:00.000Z' }, { type: 'erreur', commande: '#90104', cause: null, le: null },
      { type: 'livraison', commande: '#90101', transporteur: 'DHL', le: '2026-12-22T10:00:00.000Z' },
    ]);
    assert.deepEqual(attributs(html, 'data-alerte-futurlog'), ['erreur', 'erreur', 'livraison']);
    assert.match(texte(html), /Commande bloquée chez Futurlog · #90102 Adresse incorrecte\. Signalée le 20\/12\/2026\. À corriger sur son site\./);
    assert.match(texte(html), /#90104 Cause à lire chez Futurlog\. À corriger sur son site\./);
    assert.match(texte(html), /Problème de livraison · #90101 Signalé par Futurlog le 22\/12\/2026 \(DHL\)\. Aucune livraison vue depuis\./);
    assert.deepEqual(trouverMotsInterdits(texte(html)), []);
  });
});

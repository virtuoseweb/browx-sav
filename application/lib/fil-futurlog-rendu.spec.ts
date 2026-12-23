// Message Futurlog dans la conversation (HISTORIQUE-FUTURLOG-1222), rendu par react-dom/server : qui parle, à quel ticket, en texte seul ; et la lecture
// partagée des tickets ne rejette jamais (base injoignable : la conversation de la cliente s'affiche quand même).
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
  resolve: (s, c, n) => (s === 'server-only' ? { url: 'data:text/javascript,export {}', shortCircuit: true } : n(/^next\/[a-z-]+$/.test(s) ? `${s}.js` : s, c)),
  load: (url, context, nextLoad) => {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

const charger = (chemin: string) => import(new URL(chemin, import.meta.url).href);
const { MessageFuturlog, Ticket, lireEchangesFuturlog } = await charger('../app/(app)/dossiers/[id]/echanges-futurlog.tsx') as {
  MessageFuturlog: ComponentType<Record<string, unknown>>; Ticket: ComponentType<Record<string, unknown>>; lireEchangesFuturlog: (id: number, commandes: string[]) => Promise<{ tickets: unknown; manuels: unknown[] }>;
};
const rendre = (p: Record<string, unknown>): string => renderToStaticMarkup(createElement(MessageFuturlog, {
  maintenant: new Date('2026-12-02T10:00:00Z'),
  m: { cle: 'p1', le: new Date('2026-12-01T10:00:00Z'), sens: 'futurlog', ticket: '900', commande: '#15400', sujet: null, texte: 'Enquête ouverte.', pieces: 0, statut: null, ...p },
}));

describe('MessageFuturlog', () => {
  it('Futurlog et nous se distinguent ; ticket et commande dits', () => {
    const f = rendre({});
    assert.match(f, /data-qui="futurlog"/);
    assert.match(f, /ticket n°\u00a0900 · commande #15400/);
    const n = rendre({ sens: 'aFuturlog', statut: 'planifie' });
    assert.match(n, /Brow\.X à Futurlog/);
    assert.match(n, /data-auteur="nous"/);
    assert.match(n, /part au prochain passage/);
  });
  it('texte de Futurlog jamais interprété, aucun geste dans la conversation', () => {
    const f = rendre({ texte: '<img src=x onerror=alert(1)>' });
    assert.doesNotMatch(f, /<img|<form/);
    assert.match(f, /&lt;img/);
  });
});

describe('image d\'un ticket restée en texte : dite en mots, sans lien ni appel extérieur', () => {
  const texte = 'Preuve jointe : ![](https://futurlog.zendesk.com/attachments/token/abc/?name=photo.jpg)';
  const verifier = (html: string) => {
    assert.match(html, /\[image jointe dans le ticket\]/);
    assert.doesNotMatch(html, /zendesk\.com|<img|<a[\s>]/);
  };
  it('dans la conversation', () => verifier(rendre({ texte })));
  it('dans les messages relevés du ticket, sous « Échanges avec Futurlog »', () => {
    verifier(renderToStaticMarkup(createElement(Ticket, {
      t: { ticket: '900', statut: 'attente_nous', commande: null, creeLe: new Date('2026-12-01T09:00:00Z'), majLe: new Date('2026-12-01T10:00:00Z'), releveLe: new Date('2026-12-01T11:00:00Z'), messagesChezFuturlog: 1,
        messages: [{ id: 'a', le: new Date('2026-12-01T10:00:00Z'), auteur: 'futurlog', texte, pieces: 0 }] },
      manuels: [], dossierId: 7, ouvert: false, maintenant: new Date('2026-12-02T10:00:00Z'), modeles: [], valeurs: {},
    })));
  });
});

describe('formulaire d’un ticket : réponses types', () => {
  it('celles de l’équipe en tête, lien pour les modifier à côté du choix, produits en lecture', () => {
    const m = (cle: string, titre: string) => ({ cle, titre, sujet: 'S', texte: 'T', relance: false });
    const h = renderToStaticMarkup(createElement(Ticket, {
      t: { ticket: '900', statut: 'attente_nous', commande: '#15400', creeLe: new Date('2026-12-01T09:00:00Z'), majLe: new Date('2026-12-01T10:00:00Z'), releveLe: new Date('2026-12-01T11:00:00Z'), messagesChezFuturlog: 0, messages: [] },
      manuels: [], dossierId: 7, ouvert: true, maintenant: new Date('2026-12-02T10:00:00Z'), modeles: [m('F2', 'Erreur'), m('equipe-1', 'La mienne')], valeurs: {},
      produits: { '#15400': new Promise(() => {}) },
    }));
    assert.match(h, /data-modifier-modeles-futurlog="true" href="\/modeles\/futurlog\?demande=7">Modifier ces réponses types</);
    assert.match(h, /Lecture des produits de la commande/);
  });
});

describe('lireEchangesFuturlog', () => {
  it('base non configurée ou injoignable : tickets null, aucune erreur', async () => {
    for (const k of Object.keys(process.env)) if (/DATABASE_URL/.test(k)) delete process.env[k];
    assert.deepEqual(await lireEchangesFuturlog(7, ['#15400']), { tickets: null, manuels: [] });
  });
});

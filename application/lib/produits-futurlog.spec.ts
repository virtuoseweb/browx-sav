// Produits cochés dans un message à Futurlog (demande de Brow.X, commande 18335) : liste posée sans rien taper, retouches de l'équipe gardées,
// repérage simple dans le message de la cliente, Shopify muet sans casse.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { resteACompleter } from '../../core/a-completer.ts';
import { fichierDuModele } from '../../core/modeles.ts';
import type { CodeModele } from '../../core/modeles.ts';
import {
  MODELE_PRODUIT_MANQUANT, ajusterTexte, champsInconnus, enListeDeProduits, generaliserProduits, remplirFuturlog, reperer, sujetEtTexte, valeursProduits,
} from './modeles-futurlog.ts';
import type { ProduitCommande, ValeursFuturlog } from './modeles-futurlog.ts';
import { dernierTexteCliente, lireProduitsFuturlog } from './produits-futurlog.ts';

const PRODUITS: ProduitCommande[] = [
  { titre: 'Pince à épiler Précision', variante: null, sku: 'ABC123', quantite: 2 },
  { titre: 'Cire de brow lamination', variante: null, sku: 'LL0000002', quantite: 1 },
  { titre: 'Teinture sourcils', variante: 'Brun', sku: 'T-BRUN', quantite: 1 },
  { titre: 'Teinture sourcils', variante: 'Blond', sku: null, quantite: 1 },
];
const BASE: ValeursFuturlog = { numero_commande: '#18335', numero_suivi: null, transporteur: null, numero_ticket: null };
const avec = (choix: Record<number, number>): ValeursFuturlog => ({ ...BASE, ...valeursProduits(PRODUITS, choix) });
const poser = (choix: Record<number, number>) => remplirFuturlog(MODELE_PRODUIT_MANQUANT.texte, avec(choix));

describe('liste des produits cochés', () => {
  it('le modèle « Produit manquant » : commande, SKU × quantité, problème et demande', () => {
    assert.equal(poser({ 0: 1 }),
      'Bonjour,\n\nCommande : 18335\nProduit manquant :\n- SKU ABC123 × 1\n\nMerci de vérifier la préparation et de nous confirmer l’erreur pour l’indemnisation.\n\nL’équipe Brow.X Professionnel');
    assert.deepEqual(champsInconnus(MODELE_PRODUIT_MANQUANT.texte), []);
  });
  it('0, 1 et 2 produits : bloquant sans produit ; {sku} et {quantite} seulement pour un seul', () => {
    assert.ok(resteACompleter(poser({})));
    assert.match(poser({ 0: 2, 3: 1 }), /^- SKU ABC123 × 2\n- Teinture sourcils, Blond \(sans référence\) × 1$/m);
    assert.deepEqual(valeursProduits(PRODUITS, { 1: 1 }), { produits_concernes: '- SKU LL0000002 × 1', sku: 'LL0000002', quantite: '1' });
    assert.deepEqual([valeursProduits(PRODUITS, { 0: 1, 1: 1 }).sku, valeursProduits(PRODUITS, { 0: 1, 1: 1 }).quantite], [null, null]);
  });
  it('texte retouché : la liste change, la retouche reste ; tout décocher remet « à compléter »', () => {
    const retouche = `${poser({})}\nPS : colis ouvert.`;
    const un = ajusterTexte(retouche, avec({}), avec({ 0: 1 }));
    assert.match(un, /- SKU ABC123 × 1\n/);
    assert.match(un, /PS : colis ouvert\.$/);
    const deux = ajusterTexte(un, avec({ 0: 1 }), avec({ 0: 1, 1: 1 }));
    assert.match(deux, /- SKU ABC123 × 1\n- SKU LL0000002 × 1\n/);
    const rien = ajusterTexte(deux, avec({ 0: 1, 1: 1 }), avec({}));
    assert.ok(resteACompleter(rien));
    assert.doesNotMatch(rien, /ABC123/);
    assert.equal(ajusterTexte('Texte écrit à la main.', avec({}), avec({ 0: 1 })), 'Texte écrit à la main.');
    // D'un produit à un autre après retouche : la référence suit, sans abîmer la liste.
    const libre = 'Réf {sku}\n{produits_concernes}';
    const a = `${remplirFuturlog(libre, avec({ 0: 1 }))} {note}`;
    assert.equal(ajusterTexte(a, avec({ 0: 1 }), avec({ 1: 1 })), 'Réf LL0000002\n- SKU LL0000002 × 1 {note}');
    assert.match(ajusterTexte(a, avec({ 0: 1 }), avec({ 0: 1, 1: 1 })), /^Réf \[à compléter : référence du produit\]\n- SKU ABC123 × 1\n- SKU LL0000002 × 1 \{note\}$/);
    // Une quantité déjà posée (« 1 ») n'est jamais remplacée partout dans un texte retouché.
    assert.equal(ajusterTexte('Lot 1 du 1er.', avec({ 0: 1 }), avec({ 0: 2 })), 'Lot 1 du 1er.');
  });
  it('F2 et F4 dans l’application : la ligne d’un produit devient la liste, le titre perd la référence', () => {
    for (const c of ['F2', 'F4']) {
      const r = enListeDeProduits(sujetEtTexte(readFileSync(new URL(`../../templates/${fichierDuModele(c as CodeModele)}`, import.meta.url), 'utf8'))!);
      assert.match(r.texte, /^\{produits_concernes\}$/m, c);
      assert.doesNotMatch(r.sujet, /\{sku\}/, c);
    }
  });
  it('« Garder comme réponse type » ne fige aucune référence', () => {
    assert.equal(generaliserProduits(poser({ 0: 2, 3: 1 })).split('\n')[4], '{produits_concernes}');
    assert.doesNotMatch(generaliserProduits(poser({ 0: 2, 3: 1 })), /ABC123|Blond/);
    // Un champ de saisie soumis arrive en fins de ligne Windows.
    assert.equal(generaliserProduits(poser({ 0: 2, 3: 1 }).replace(/\n/g, '\r\n')).match(/\{produits_concernes\}/g)?.length, 1);
  });
});

describe('repérage dans le message de la cliente', () => {
  it('titre ou référence nommés ; variantes départagées seulement si dites', () => {
    assert.deepEqual(reperer('Il manque la pince a epiler precision dans le colis', PRODUITS), [true, false, false, false]);
    assert.deepEqual(reperer('rien reçu de LL0000002', PRODUITS), [false, true, false, false]);
    assert.deepEqual(reperer('la teinture sourcils manque', PRODUITS), [false, false, false, false]);
    assert.deepEqual(reperer('la teinture sourcils brun manque', PRODUITS), [false, false, true, false]);
    assert.deepEqual(reperer('Où est mon colis ?', PRODUITS), [false, false, false, false]);
  });
  it('dernier message de la cliente seul, sans la commande citée ni nos messages', () => {
    const m = (texte: string, date: string, adresse = 'c@cliente.test', labelIds: string[] = []) => ({ texte, date, de: { adresse }, labelIds });
    const t = dernierTexteCliente([
      m('la cire manque', '2026-12-01'),
      m('Il manque la pince.\n\nLe 1 décembre 2026 à 09:00, Brow.X a écrit :\n> Teinture sourcils Brun', '2026-12-02'),
      m('Teinture', '2026-12-03', 'sav@example.test'), m('Teinture interne', '2026-12-05', 'autre@example.test', ['SENT']), m('brouillon', '2026-12-04', 'c@cliente.test', ['DRAFT']),
    ], 'sav@example.test');
    assert.match(t, /pince/);
    assert.doesNotMatch(t, /Teinture|brouillon|cire/);
  });
});

describe('lecture Shopify', () => {
  it('commande lue : référence, variante, quantité et repérage ; aucune donnée de la cliente ne sort', async () => {
    const env = { SHOPIFY_STORE_HANDLE: 'h', SHOPIFY_CLIENT_ID: 'lu', SHOPIFY_CLIENT_SECRET: 's', SHOPIFY_API_VERSION: '2026-10' };
    const ligne = (title: string, sku: string, quantity: number, variantTitle: string | null = null) => ({ id: sku, title, variantTitle, sku, quantity });
    const commande = { name: '#18335', createdAt: '2026-12-01T10:00:00Z', currencyCode: 'EUR', email: 'cliente@example.test', totalPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } }, lineItems: { nodes: [ligne('Pince à épiler Précision', 'ABC123', 2), ligne('Cire', 'C1', 0)], pageInfo: { hasNextPage: false } } };
    const fetch = async (url: unknown) => new Response(JSON.stringify(String(url).includes('access_token') ? { access_token: 'j', expires_in: 3600 } : { data: { orders: { nodes: [commande] } } }), { status: 200, headers: { 'content-type': 'application/json' } });
    assert.deepEqual(await lireProduitsFuturlog(env, '#18335', 'il manque la pince à épiler précision', { fetch: fetch as typeof globalThis.fetch }),
      { etat: 'ok', produits: [{ titre: 'Pince à épiler Précision', variante: null, sku: 'ABC123', quantite: 2, repere: true }] });
  });
  it('Shopify non configuré ou muet : indisponible, jamais une erreur', async () => {
    assert.deepEqual(await lireProduitsFuturlog({}, '#18335', ''), { etat: 'indisponible' });
    const env = { SHOPIFY_STORE_HANDLE: 'h', SHOPIFY_CLIENT_ID: 'muet', SHOPIFY_CLIENT_SECRET: 's', SHOPIFY_API_VERSION: '2026-10' };
    assert.deepEqual(await lireProduitsFuturlog(env, '#18335', '', { fetch: async () => { throw new Error('réseau'); } }), { etat: 'indisponible' });
  });
});

registerHooks({
  load: (url, context, nextLoad) => {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
const { CasesProduits, choixRepere } = await import(new URL('../components/produits-futurlog.tsx', import.meta.url).href) as {
  CasesProduits: ComponentType<Record<string, unknown>>; choixRepere: (p: unknown[]) => Record<number, number>;
};

describe('cases de la commande', () => {
  const produits = PRODUITS.map((p, i) => ({ ...p, repere: i === 0 }));
  const rendre = (lus: unknown, choix = {}) => renderToStaticMarkup(createElement(CasesProduits, { lus, choix, onChoix: () => {} }));
  it('nom, SKU, quantité commandée ; la ligne repérée est cochée et le dit ; aucun champ envoyé avec le formulaire', () => {
    const h = rendre({ etat: 'ok', produits }, choixRepere(produits));
    assert.match(h, /SKU ABC123 · commandé × 2/);
    assert.equal(h.match(/Repéré dans le message/g)?.length, 1);
    assert.equal(h.match(/checked=""/g)?.length, 1);
    assert.equal(h.match(/<select/g)?.length, 1);
    assert.equal(h.match(/<option/g)?.length, 2);
    assert.doesNotMatch(h, /name=/);
  });
  it('Shopify muet : la saisie à la main est proposée', () => {
    assert.match(rendre({ etat: 'indisponible' }), /à la main/);
  });
});

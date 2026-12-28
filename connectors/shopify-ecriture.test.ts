// Écritures Shopify de H12 b (connectors/shopify-ecriture.ts) : aucun appel réel, un faux fetch rend des réponses écrites à la main aux noms de champs de
// la documentation Admin GraphQL 2026-10. Variables d'argent et d'avis posées par le module, un seul POST par mutation (jamais un réessai), codes sûrs,
// importeurs gardés. Données synthétiques (adresse et noms fictifs, jamais d'une cliente).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import {
  annulerCommande, centimesDe, chercherRenvoi, creerRenvoi, decoderCommandeGeste, DOCUMENT_ANNULATION, DOCUMENT_RENVOI, documentRemboursement, ErreurArgumentEcriture,
  lireCommandeGeste, lireRemboursement, lireResultatAnnulation, OPTIONS_RENVOI, rembourser, poserTva, fusionnerAttributsTva, tvaPresente,
} from './shopify-ecriture.ts';
import type { DemandeBrouillon, DemandeRenvoi } from './shopify-ecriture.ts';
import { creerBrouillon, lireVariantesRenvoi } from './shopify-ecriture.ts';
import { reessaisShopify } from './shopify.ts';
import type { ConfigShopify } from './shopify.ts';

const JETON = 'jeton-fictif-4a5b6c';
const json = (corps: unknown, statut = 200): Response => new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });
type Appel = { url: string; query: string; variables: Record<string, unknown> };
function fauxFetch(reponses: (Response | Error)[]): { fetch: typeof fetch; appels: Appel[] } {
  const appels: Appel[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const b = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
    appels.push({ url: String(url), ...b });
    const r = reponses[Math.min(appels.length - 1, reponses.length - 1)]!;
    if (r instanceof Error) throw r;
    return r.clone();
  }) as typeof fetch;
  return { fetch: f, appels };
}
const config = (f: typeof fetch): ConfigShopify => ({ handle: 'boutique-fictive', clientId: 'client-fictif', clientSecret: 'secret-fictif', version: '2026-10', fetch: f });
beforeEach(() => { reessaisShopify.attenteBaseMs = 0; reessaisShopify.max = 2; });

const ORDER = 'gid://shopify/Order/5550001';
const RESULTAT = 'gid://shopify/OrderCancelJobResult/abc-123';
const annulationOk = json({ data: { orderCancel: { job: { id: 'gid://shopify/Job/1', done: false }, jobResult: { id: RESULTAT, done: false, status: 'STARTED' }, orderCancelUserErrors: [] } } });

describe('orderCancel : variables posées par le module, un seul POST', () => {
  it('sans refundMethod ni refund, notifyCustomer faux, restock vrai, reason CUSTOMER, note interne « SAV, geste <id> » ; résultat relu', async () => {
    const { fetch, appels } = fauxFetch([annulationOk]);
    const r = await annulerCommande(config(fetch), JETON, { orderId: ORDER, geste: 42 });
    assert.deepEqual(r, { issue: 'ok', valeur: { job: 'gid://shopify/Job/1', resultat: RESULTAT, fini: false, statut: 'STARTED' } });
    assert.equal(appels.length, 1);
    assert.equal(appels[0]!.url, 'https://boutique-fictive.myshopify.com/admin/api/2026-10/graphql.json');
    assert.deepEqual(appels[0]!.variables, { orderId: ORDER, reason: 'CUSTOMER', restock: true, notifyCustomer: false, staffNote: 'SAV, geste 42' });
    assert.doesNotMatch(appels[0]!.query, /refund/i);
    assert.match(appels[0]!.query, /^mutation AnnulerCommande\(/);
  });
  it('5xx, coupure réseau, réponse illisible, erreur GraphQL inconnue : `ambigu`, un seul appel, jamais rejoué', async () => {
    for (const reponse of [json({}, 502), new Error('ECONNRESET'), new Response('<html>', { status: 200 }), json({ errors: [{ message: 'Internal', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] })]) {
      const { fetch, appels } = fauxFetch([reponse, annulationOk]);
      const r = await annulerCommande(config(fetch), JETON, { orderId: ORDER, geste: 42 });
      assert.equal(r.issue, 'ambigu', String(reponse));
      assert.equal(appels.length, 1, 'un seul POST');
    }
  });
  it('refus sûrs : 401, 429, THROTTLED, erreur utilisateur au code de l\'énumération ; jamais le message de Shopify', async () => {
    const cas: [Response, string][] = [
      [json({}, 401), 'HTTP_401'], [json({}, 429), 'HTTP_429'],
      [json({ errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }] }), 'THROTTLED'],
      [json({ data: { orderCancel: { job: null, jobResult: null, orderCancelUserErrors: [{ code: 'INVALID', field: ['orderId'], message: 'Order already cancelled, client Jeanne' }] } } }), 'INVALID'],
      [json({ data: { orderCancel: { job: null, jobResult: null, orderCancelUserErrors: [{ code: 'pas un code !', message: 'x' }] } } }), 'erreur_utilisateur'],
    ];
    for (const [reponse, code] of cas) {
      const { fetch, appels } = fauxFetch([reponse, annulationOk]);
      assert.deepEqual(await annulerCommande(config(fetch), JETON, { orderId: ORDER, geste: 42 }), { issue: 'refuse', code }, code);
      assert.equal(appels.length, 1);
    }
  });
  it('résultat illisible (aucun jobResult relisible) : `ambigu` ; argument invalide : levé avant tout appel', async () => {
    const { fetch, appels } = fauxFetch([json({ data: { orderCancel: { job: { id: 'gid://shopify/Job/1' }, jobResult: null, orderCancelUserErrors: [] } } })]);
    assert.deepEqual(await annulerCommande(config(fetch), JETON, { orderId: ORDER, geste: 42 }), { issue: 'ambigu', code: 'resultat_illisible' });
    for (const a of [{ orderId: '#15432', geste: 42 }, { orderId: ORDER, geste: 0 }]) {
      await assert.rejects(annulerCommande(config(fetch), JETON, a), (e) => e instanceof ErreurArgumentEcriture);
    }
    assert.equal(appels.length, 1);
  });
  it('relecture du résultat par `node` : fini, statut, annulée, déjà remboursé', async () => {
    const { fetch, appels } = fauxFetch([json({ data: { node: { id: RESULTAT, done: true, status: 'SUCCEEDED', errors: [], order: { cancelledAt: '2026-11-20T10:00:00Z', totalRefundedSet: { shopMoney: { amount: '0.0', currencyCode: 'EUR' } } } } } })]);
    assert.deepEqual(await lireResultatAnnulation(config(fetch), JETON, RESULTAT), { fini: true, statut: 'SUCCEEDED', codeErreur: null, annulee: true, rembourse: '0.0' });
    assert.match(appels[0]!.query, /^query ResultatAnnulation/);
    assert.deepEqual(appels[0]!.variables, { id: RESULTAT });
  });
});

const ADRESSE = { address1: '1 rue Fictive', address2: null, city: 'Villefictive', company: null, countryCode: 'FR', firstName: 'Prénom', lastName: 'Fictif', phone: null, provinceCode: null, zip: '00000' };
const demande = (p: Partial<DemandeRenvoi> = {}): DemandeRenvoi => ({
  geste: 7, origine: '#15432', client: 'gid://shopify/Customer/900', lignes: [{ variante: 'gid://shopify/ProductVariant/31', quantite: 2 }],
  adresse: ADRESSE, modesLivraison: [{ title: 'Point relais fictif', code: 'PR', source: 'mondial' }], attributs: [{ key: 'relais', value: 'FR-000' }], ...p,
});
const renvoiOk = json({ data: { orderCreate: { order: { id: 'gid://shopify/Order/5550099', name: '#15999' }, userErrors: [] } } });

describe('orderCreate (renvoi gratuit) : options explicites, lignes et port à 0 €, aucune transaction', () => {
  it('chaque option posée explicitement ; source et étiquette du geste ; client associé ; aucune transaction ni remise', async () => {
    const { fetch, appels } = fauxFetch([renvoiOk]);
    assert.deepEqual(await creerRenvoi(config(fetch), JETON, demande()), { issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: '#15999' } });
    assert.equal(appels.length, 1);
    const v = appels[0]!.variables as { order: Record<string, unknown>; options: Record<string, unknown> };
    assert.deepEqual(v.options, { inventoryBehaviour: 'DECREMENT_OBEYING_POLICY', sendReceipt: false, sendFulfillmentReceipt: false });
    assert.deepEqual(v.options, { ...OPTIONS_RENVOI });
    const zero = { shopMoney: { amount: '0.00', currencyCode: 'EUR' } };
    // H13 fin : requiresShipping vaut false par défaut (OrderCreateLineItemInput, 2026-10) : sans lui, Futurlog ne verrait rien à expédier.
    assert.deepEqual(v.order.lineItems, [{ variantId: 'gid://shopify/ProductVariant/31', quantity: 2, priceSet: zero, requiresShipping: true }]);
    assert.deepEqual(v.order.shippingLines, [{ title: 'Point relais fictif', code: 'PR', source: 'mondial', priceSet: zero }]);
    assert.deepEqual([v.order.financialStatus, v.order.sourceIdentifier, v.order.tags, v.order.note], ['PAID', 'sav-geste-7', ['sav-renvoi', 'sav-geste-7'], 'Renvoi SAV de #15432']);
    assert.deepEqual(v.order.customer, { toAssociate: { id: 'gid://shopify/Customer/900' } });
    for (const interdit of ['transactions', 'discountCode', 'taxLines', 'fulfillment', 'fulfillmentStatus']) assert.ok(!(interdit in v.order), interdit);
    assert.match(appels[0]!.query, /^mutation CreerRenvoi\(/);
  });
  it('5xx ou coupure : `ambigu`, un seul POST ; erreur utilisateur : refus au code sûr ; commande rendue illisible : `ambigu`', async () => {
    for (const reponse of [json({}, 503), new Error('ETIMEDOUT')]) {
      const { fetch, appels } = fauxFetch([reponse, renvoiOk]);
      assert.equal((await creerRenvoi(config(fetch), JETON, demande())).issue, 'ambigu');
      assert.equal(appels.length, 1);
    }
    const refus = fauxFetch([json({ data: { orderCreate: { order: null, userErrors: [{ code: 'INVALID', field: ['order'], message: 'Variant 31 out of stock' }] } } })]);
    assert.deepEqual(await creerRenvoi(config(refus.fetch), JETON, demande()), { issue: 'refuse', code: 'INVALID' });
    const illisible = fauxFetch([json({ data: { orderCreate: { order: { id: 'x' }, userErrors: [] } } })]);
    assert.deepEqual(await creerRenvoi(config(illisible.fetch), JETON, demande()), { issue: 'ambigu', code: 'commande_illisible' });
  });
  it('arguments refusés avant tout appel : lignes vides ou trop nombreuses, variante non gid, port absent, pays absent', async () => {
    const { fetch, appels } = fauxFetch([renvoiOk]);
    for (const p of [{ lignes: [] }, { lignes: [{ variante: 'BX-KIT-01', quantite: 1 }] }, { lignes: [{ variante: 'gid://shopify/ProductVariant/31', quantite: 0 }] },
      { modesLivraison: [] }, { adresse: { ...ADRESSE, countryCode: null } }, { origine: '15432' }, { client: 'client-9' }] as Partial<DemandeRenvoi>[]) {
      await assert.rejects(creerRenvoi(config(fetch), JETON, demande(p)), (e) => e instanceof ErreurArgumentEcriture, JSON.stringify(p));
    }
    assert.equal(appels.length, 0);
  });
});

describe('lectures de geste', () => {
  const commande = (extra: Record<string, unknown> = {}) => ({
    id: ORDER, name: '#15432', cancelledAt: null, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', sourceIdentifier: null,
    totalPriceSet: { shopMoney: { amount: '44.90', currencyCode: 'EUR' } }, totalRefundedSet: { shopMoney: { amount: '0.0', currencyCode: 'EUR' } },
    customer: { id: 'gid://shopify/Customer/900' }, shippingAddress: { address1: '1 rue Fictive', city: 'Villefictive', countryCodeV2: 'FR', zip: '00000' },
    shippingLines: { nodes: [{ title: 'Colissimo fictif', code: 'COL', source: 'shopify' }], pageInfo: { hasNextPage: false } },
    customAttributes: [{ key: 'relais', value: 'FR-000' }], returns: { nodes: [] },
    lineItems: { nodes: [{ quantity: 2, currentQuantity: 2, refundableQuantity: 2, sku: 'BX-KIT-01', variant: { id: 'gid://shopify/ProductVariant/31', inventoryQuantity: 12 },
      originalUnitPriceSet: { shopMoney: { amount: '22.45', currencyCode: 'EUR' } } }], pageInfo: { hasNextPage: false } },
    ...extra,
  });
  it('commande relue : faits du geste, adresse en mémoire, lignes avec stock ; autre numéro ignoré', async () => {
    const { fetch, appels } = fauxFetch([json({ data: { orders: { nodes: [commande({ name: '#154320' }), commande()] } } })]);
    const c = (await lireCommandeGeste(config(fetch), JETON, '#15432'))!;
    assert.deepEqual([c.numero, c.annulee, c.financier, c.expedition, c.totalPaye, c.dejaRembourse, c.devise, c.client], ['#15432', false, 'PAID', 'UNFULFILLED', '44.90', '0.0', 'EUR', 'gid://shopify/Customer/900']);
    assert.equal(c.adresse!.countryCode, 'FR');
    assert.deepEqual(c.lignes, [{ quantite: 2, restante: 2, remboursable: 2, sku: 'BX-KIT-01', variante: 'gid://shopify/ProductVariant/31', stock: 12, prixCentimes: 2245, devise: 'EUR' }]);
    assert.match(appels[0]!.query, /refundableQuantity/);
    assert.match(appels[0]!.query, /originalUnitPriceSet \{ shopMoney \{ amount currencyCode \} \}/);
    const sansPrix = decoderCommandeGeste(commande({ lineItems: { nodes: [{ quantity: 1, currentQuantity: 1, sku: 'BX-KIT-01', variant: null }], pageInfo: { hasNextPage: false } } }))!;
    assert.deepEqual(sansPrix.lignes, [{ quantite: 1, restante: 1, remboursable: null, sku: 'BX-KIT-01', variante: null, stock: null, prixCentimes: null, devise: null }], 'champ absent : null, jamais 0');
    assert.deepEqual(appels[0]!.variables, { recherche: 'name:#15432' });
    assert.match(appels[0]!.query, /^query CommandeGeste/);
    assert.equal(decoderCommandeGeste(commande({ lineItems: { nodes: [], pageInfo: { hasNextPage: true } } }))!.lignes, null, 'plus de 50 lignes : non lues');
    assert.equal(decoderCommandeGeste(commande({ cancelledAt: '2026-11-20T10:00:00Z' }))!.annulee, true);
  });
  it('renvoi déjà créé : trouvé par source_identifier, puis par étiquette ; une autre source n\'est pas le renvoi', async () => {
    const parSource = fauxFetch([json({ data: { orders: { nodes: [{ name: '#15999', sourceIdentifier: 'sav-geste-7', tags: [] }] } } })]);
    assert.equal(await chercherRenvoi(config(parSource.fetch), JETON, 7), '#15999');
    assert.deepEqual(parSource.appels.map((a) => a.variables.recherche), ['source_identifier:sav-geste-7']);
    const parEtiquette = fauxFetch([json({ data: { orders: { nodes: [{ name: '#15998', sourceIdentifier: 'sav-geste-70', tags: [] }] } } }), json({ data: { orders: { nodes: [{ name: '#15999', sourceIdentifier: null, tags: ['sav-renvoi', 'sav-geste-7'] }] } } })]);
    assert.equal(await chercherRenvoi(config(parEtiquette.fetch), JETON, 7), '#15999');
    assert.deepEqual(parEtiquette.appels.map((a) => a.variables.recherche), ['source_identifier:sav-geste-7', 'tag:sav-geste-7']);
    const rien = fauxFetch([json({ data: { orders: { nodes: [] } } })]);
    assert.equal(await chercherRenvoi(config(rien.fetch), JETON, 7), null);
  });
});

// H13, lot X : refundCreate (documentation Admin GraphQL 2026-10 : RefundInput, OrderTransactionInput, Money en chaîne décimale, @idempotent).
describe('refundCreate : un seul POST, montant en chaîne, aucun avis, clé d\'idempotence', () => {
  const CLE = '3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
  const TRANSACTION = 'gid://shopify/OrderTransaction/9001';
  const demande = { orderId: ORDER, fiche: 12, cle: CLE, montant: '30.00', gateway: 'shopify_payments', parentId: TRANSACTION };
  const ok = json({ data: { refundCreate: { refund: { id: 'gid://shopify/Refund/77', totalRefundedSet: { shopMoney: { amount: '30.0', currencyCode: 'EUR' } } }, userErrors: [] } } });
  it('variables posées par le module : notify faux, note interne, une transaction REFUND au montant décimal ; directive @idempotent avec la clé', async () => {
    const { fetch, appels } = fauxFetch([ok]);
    assert.deepEqual(await rembourser(config(fetch), JETON, demande), { issue: 'ok', valeur: { refundId: 'gid://shopify/Refund/77' } });
    assert.equal(appels.length, 1);
    assert.deepEqual(appels[0]!.variables, { input: { orderId: ORDER, notify: false, note: 'SAV, fiche 12', transactions: [{ orderId: ORDER, parentId: TRANSACTION, gateway: 'shopify_payments', kind: 'REFUND', amount: '30.00' }] } });
    assert.match(appels[0]!.query, new RegExp(`refundCreate\\(input: \\$input\\) @idempotent\\(key: "${CLE}"\\)`));
    assert.doesNotMatch(appels[0]!.query, /refundLineItems|shipping/);
  });
  it('5xx ou coupure : `ambigu`, un seul POST ; erreur utilisateur : refus ; remboursement illisible : `ambigu`', async () => {
    for (const [r, issue] of [[json({}, 502), 'ambigu'], [new Error('ECONNRESET'), 'ambigu'], [json({ data: { refundCreate: { refund: null, userErrors: [{ field: ['amount'], message: 'trop, client Jeanne' }] } } }), 'refuse'],
      [json({ data: { refundCreate: { refund: null, userErrors: [] } } }), 'ambigu']] as const) {
      const { fetch, appels } = fauxFetch([r, ok]);
      const x = await rembourser(config(fetch), JETON, demande);
      assert.equal(x.issue, issue, String(r));
      assert.equal(appels.length, 1);
      if ('code' in x) assert.doesNotMatch(String(x.code), /Jeanne/);
    }
  });
  it('arguments refusés avant tout appel : montant non décimal ou nul, clé non UUID, transaction non gid, commande non gid', async () => {
    const { fetch, appels } = fauxFetch([ok]);
    for (const d of [{ montant: '30' }, { montant: '0.00' }, { montant: '30,00' }, { cle: 'cle-fixe' }, { parentId: '9001' }, { orderId: '5550001' }]) {
      await assert.rejects(rembourser(config(fetch), JETON, { ...demande, ...d }), ErreurArgumentEcriture, JSON.stringify(d));
    }
    assert.equal(appels.length, 0);
    assert.throws(() => documentRemboursement('x'), ErreurArgumentEcriture);
  });
  it('relecture avant l\'appel : annulée, payée, remboursable, devise de paiement, déjà remboursé, suggestion et transaction en centimes', async () => {
    const { fetch, appels } = fauxFetch([json({ data: { orders: { nodes: [{
      id: ORDER, name: '#15432', cancelledAt: '2026-11-19T10:00:00Z', displayFinancialStatus: 'PAID', refundable: true, presentmentCurrencyCode: 'EUR',
      totalRefundedSet: { shopMoney: { amount: '0.0', currencyCode: 'EUR' } },
      suggestedRefund: { amountSet: { shopMoney: { amount: '30.0', currencyCode: 'EUR' } }, suggestedTransactions: [
        { gateway: 'shopify_payments', kind: 'SUGGESTED_REFUND', parentTransaction: { id: TRANSACTION }, amountSet: { shopMoney: { amount: '30.0' } }, maximumRefundableSet: { shopMoney: { amount: '30.0' } } },
      ] },
    }] } } })]);
    const r = await lireRemboursement(config(fetch), JETON, '#15432');
    assert.deepEqual(r, { id: ORDER, numero: '#15432', annulee: true, statutFinancier: 'PAID', remboursable: true, devisePaiement: 'EUR', dejaRembourseCentimes: 0, suggereCentimes: 3000,
      transactions: [{ gateway: 'shopify_payments', parentId: TRANSACTION, maxCentimes: 3000 }] });
    assert.deepEqual(appels[0]!.variables, { recherche: 'name:#15432' });
    assert.deepEqual([centimesDe('12.5'), centimesDe('12.05'), centimesDe('12'), centimesDe('-1'), centimesDe(null)], [1250, 1205, 1200, null, null]);
  });
});

// FACTURE-1201 : orderUpdate du seul attribut `vat_number` ; la liste envoyée REMPLACE la liste existante (documentation OrderInput.customAttributes), donc fusion.
describe('orderUpdate : vat_number seul, attributs existants fusionnés, un seul POST', () => {
  const VALEUR = 'FR32123456789';
  const existants = [{ key: 'gift_wrap', value: 'non' }, { key: 'Ref interne', value: 'A-1' }];
  const reponse = (attrs: { key: string; value: string }[]) => json({ data: { orderUpdate: { order: { id: ORDER, customAttributes: attrs }, userErrors: [] } } });
  it('envoie id et customAttributes fusionnés, rien d\'autre (ni tags, ni note, ni adresse) ; relu conforme : ok', async () => {
    const { fetch, appels } = fauxFetch([reponse([...existants, { key: 'vat_number', value: VALEUR }])]);
    assert.deepEqual(await poserTva(config(fetch), JETON, { orderId: ORDER, attributs: existants, valeur: VALEUR }), { issue: 'ok', valeur: { pose: true } });
    assert.equal(appels.length, 1);
    assert.deepEqual(appels[0]!.variables, { input: { id: ORDER, customAttributes: [...existants, { key: 'vat_number', value: VALEUR }] } });
    assert.match(appels[0]!.query, /^mutation PoserTva\(/);
    assert.doesNotMatch(appels[0]!.query, /tags|note|address/i);
  });
  it('clé repliée : `VAT Number` existante compte comme présente (jamais de doublon) ; identique : rien à écrire ; différente : refusée', async () => {
    assert.equal(tvaPresente([{ key: ' VAT-Number ', value: 'x' }]), 'x');
    assert.throws(() => fusionnerAttributsTva([{ key: 'VAT Number', value: 'fr 32.123.456.789' }], VALEUR), (e: unknown) => e instanceof ErreurArgumentEcriture && e.code === 'tva_deja_identique');
    assert.throws(() => fusionnerAttributsTva([{ key: 'vat_number', value: 'DE123456789' }], VALEUR), (e: unknown) => e instanceof ErreurArgumentEcriture && e.code === 'tva_differente_presente');
    assert.throws(() => fusionnerAttributsTva([{ key: 'vat_number', value: '' }], VALEUR), (e: unknown) => e instanceof ErreurArgumentEcriture && e.code === 'tva_differente_presente');
    const { fetch, appels } = fauxFetch([reponse([])]);
    await assert.rejects(poserTva(config(fetch), JETON, { orderId: ORDER, attributs: [{ key: 'vat_number', value: 'DE123456789' }], valeur: VALEUR }), ErreurArgumentEcriture);
    await assert.rejects(poserTva(config(fetch), JETON, { orderId: ORDER, attributs: [], valeur: 'fr 32' }), ErreurArgumentEcriture);
    await assert.rejects(poserTva(config(fetch), JETON, { orderId: '5550001', attributs: [], valeur: VALEUR }), ErreurArgumentEcriture);
    assert.equal(appels.length, 0, 'aucun appel avant un argument refusé');
  });
  it('5xx, coupure, réponse illisible, valeur non relue : `ambigu`, un seul POST ; erreur utilisateur : refus sans message de Shopify', async () => {
    for (const [r, issue] of [[json({}, 502), 'ambigu'], [new Error('ECONNRESET'), 'ambigu'], [new Response('<html>', { status: 200 }), 'ambigu'], [reponse(existants), 'ambigu'],
      [json({ data: { orderUpdate: { order: null, userErrors: [{ field: ['input'], message: 'trop, client Jeanne' }] } } }), 'refuse'], [json({}, 401), 'refuse']] as const) {
      const { fetch, appels } = fauxFetch([r, reponse([{ key: 'vat_number', value: VALEUR }])]);
      const x = await poserTva(config(fetch), JETON, { orderId: ORDER, attributs: existants, valeur: VALEUR });
      assert.equal(x.issue, issue, String(r));
      assert.equal(appels.length, 1);
      if ('code' in x) assert.doesNotMatch(String(x.code), /Jeanne|FR32/);
    }
  });
});

// RENVOI-ARTICLES-1228 : brouillon de renvoi (draftOrderCreate) et relecture d'un article hors de la commande ; forme des réponses : documentation 2026-10.
describe('brouillon de renvoi', () => {
  const D: DemandeBrouillon = {
    brouillon: 7, origine: '#17754', client: 'gid://shopify/Customer/900', lignes: [{ variante: 'gid://shopify/ProductVariant/31', quantite: 2 }],
    adresse: { address1: '1 rue Fictive', address2: null, city: 'Lyon', company: null, countryCode: 'FR', firstName: 'Prénom', lastName: 'Fictif', phone: null, provinceCode: null, zip: '69001' },
    modeLivraison: 'Point relais fictif', attributs: [{ key: 'relais', value: 'R1' }],
  };
  const jouer = async (corps: unknown, statut = 200, d = D) => {
    const envoyes: any[] = [];
    const f = (async (_u: any, init: any) => { envoyes.push(JSON.parse(init.body)); return new Response(typeof corps === 'string' ? corps : JSON.stringify(corps), { status: statut }); }) as typeof fetch;
    const r = await creerBrouillon({ handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-10', fetch: f }, 'jeton', d);
    return { r, envoyes };
  };
  it('un seul POST : articles, remise de 100 %, port à 0, cliente et adresse d’origine, note, étiquettes ; aucune réservation, rien de visible pour la cliente', async () => {
    const { r, envoyes } = await jouer({ data: { draftOrderCreate: { draftOrder: { id: 'gid://shopify/DraftOrder/123456' }, userErrors: [] } } });
    assert.deepEqual(r, { issue: 'ok', valeur: { id: '123456' } });
    assert.equal(envoyes.length, 1);
    assert.deepEqual(envoyes[0].variables.input, {
      lineItems: [{ variantId: 'gid://shopify/ProductVariant/31', quantity: 2 }],
      appliedDiscount: { title: 'Renvoi SAV', description: 'Renvoi SAV', value: 100, valueType: 'PERCENTAGE' },
      customAttributes: [{ key: 'relais', value: 'R1' }], note: 'Renvoi SAV de #17754', tags: ['sav-renvoi', 'sav-brouillon-7'],
      acceptAutomaticDiscounts: false, useCustomerDefaultAddress: false, visibleToCustomer: false,
      shippingAddress: D.adresse, shippingLine: { title: 'Point relais fictif', priceWithCurrency: { amount: '0.00', currencyCode: 'EUR' } },
      purchasingEntity: { customerId: 'gid://shopify/Customer/900' },
    });
    assert.doesNotMatch(envoyes[0].query, /\bcode\b|message/, 'UserError n’a pas de code ; son message n’est jamais demandé');
  });
  it('droit manquant : refus sûr ; erreur de saisie : refus ; coupure ou réponse illisible : ambigu, jamais un second appel', async () => {
    const refus = await jouer({ data: { draftOrderCreate: null }, errors: [{ message: 'Access denied for draftOrderCreate field.', extensions: { code: 'ACCESS_DENIED' }, path: ['draftOrderCreate'] }] });
    assert.deepEqual(refus.r, { issue: 'refuse', code: 'ACCESS_DENIED' });
    assert.deepEqual((await jouer({ data: { draftOrderCreate: { draftOrder: null, userErrors: [{ field: ['input', 'shippingAddress'] }] } } })).r, { issue: 'refuse', code: 'erreur_utilisateur' });
    assert.deepEqual((await jouer({ data: { draftOrderCreate: { draftOrder: null, userErrors: [] } } })).r, { issue: 'ambigu', code: 'brouillon_illisible' });
    const coupe = await jouer('', 503);
    assert.deepEqual([coupe.r, coupe.envoyes.length], [{ issue: 'ambigu', code: 'HTTP_503' }, 1]);
  });
  it('argument invalide : levé avant tout appel ; sans cliente, sans adresse ni mode : champs absents', async () => {
    for (const d of [{ ...D, origine: '17754' }, { ...D, lignes: [] }, { ...D, lignes: [{ variante: 'x', quantite: 1 }] }, { ...D, client: 'x' }]) await assert.rejects(jouer({}, 200, d), ErreurArgumentEcriture);
    const { envoyes } = await jouer({ data: { draftOrderCreate: { draftOrder: { id: 'gid://shopify/DraftOrder/1' }, userErrors: [] } } }, 200, { ...D, client: null, adresse: null, modeLivraison: null });
    for (const k of ['purchasingEntity', 'shippingAddress', 'shippingLine']) assert.ok(!(k in envoyes[0].variables.input), k);
  });
  it('article hors de la commande relu par sa variante : référence, stock, prix ; variante supprimée ou sans référence : non rendue', async () => {
    const f = (async (_u: any, init: any) => {
      assert.deepEqual(JSON.parse(init.body).variables, { ids: ['gid://shopify/ProductVariant/41', 'gid://shopify/ProductVariant/42'] });
      return Response.json({ data: { nodes: [{ id: 'gid://shopify/ProductVariant/41', sku: ' BX-41 ', inventoryQuantity: 3, price: '12.50' }, null] } });
    }) as typeof fetch;
    assert.deepEqual(await lireVariantesRenvoi({ handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-10', fetch: f }, 'jeton', [41, 42]),
      [{ variante: 'gid://shopify/ProductVariant/41', sku: 'BX-41', stock: 3, prixCentimes: 1250, devise: 'EUR' }]);
  });
});

describe('isolement des écritures Shopify', () => {
  const SOURCE = readFileSync(new URL('./shopify-ecriture.ts', import.meta.url), 'utf8');
  it('cinq mutations seulement (orderCancel, orderCreate, refundCreate de H13, orderUpdate du seul vat_number, draftOrderCreate de RENVOI-ARTICLES-1228) ; jamais tagsAdd, returnCreate, ni la validation, l’envoi ou la suppression d’un brouillon ; aucun réessai importé', () => {
    const code = SOURCE.replace(/^\s*\/\/.*$/gm, '');
    assert.deepEqual([...code.matchAll(/mutation (\w+)\(/g)].map((m) => m[1]), ['AnnulerCommande', 'CreerRenvoi', 'CreerBrouillon', 'Rembourser', 'PoserTva']);
    assert.deepEqual([...code.matchAll(/^\s+((?:order|refund|draftOrder)[A-Z]\w*)\(/gm)].map((m) => m[1]), ['orderCancel', 'orderCreate', 'draftOrderCreate', 'refundCreate', 'orderUpdate']);
    assert.doesNotMatch(code, /tagsAdd|returnCreate|draftOrder(?:Complete|InvoiceSend|Update|Delete|Duplicate|BulkDelete)|reserveInventoryUntil|orderEdit|refundMethod/);
    assert.doesNotMatch(code, /import \{[^}]*\benvoyer\b/);
    assert.match(DOCUMENT_ANNULATION, /orderCancelUserErrors/);
    assert.match(DOCUMENT_RENVOI, /userErrors/);
  });
  it('aucun module n\'importe ce connecteur, sauf jobs/actions.ts (lot D, pas encore)', () => {
    const racine = new URL('../', import.meta.url);
    const sources: string[] = [];
    for (const e of readdirSync(racine, { withFileTypes: true })) {
      if (!e.isDirectory()) {
        if (/\.(?:ts|tsx|mts|cts|mjs|cjs|js|jsx)$/.test(e.name) && !/\.test\.[a-z]+$/.test(e.name)) sources.push(e.name);
        continue;
      }
      if (['node_modules', '.git', 'data', '.claude'].includes(e.name)) continue;
      for (const n of readdirSync(new URL(`${e.name}/`, racine), { recursive: true, encoding: 'utf8' })) {
        if (/\.(?:ts|tsx|mts|cts|mjs|cjs|js|jsx)$/.test(n) && !/\.test\.[a-z]+$/.test(n) && !n.includes('node_modules') && !/(?:^|\/)\.next\//.test(n)) sources.push(`${e.name}/${n}`);
      }
    }
    assert.ok(sources.includes('jobs/passage.ts') && sources.includes('application/app/(app)/page.tsx'));
    const importeurs = sources.filter((f) => f !== 'connectors/shopify-ecriture.ts' && /shopify-ecriture/.test(readFileSync(new URL(f, racine), 'utf8')));
    // FACTURE-1201 : le seul autre importeur est l'essai manuel de Simon, qui refuse sans `--accord-simon` avant tout import (scripts/essai-tva.test.ts).
    assert.deepEqual(importeurs.filter((f) => f !== 'jobs/actions.ts' && f !== 'scripts/essai-tva.ts'), []);
  });
});

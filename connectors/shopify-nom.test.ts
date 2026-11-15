// Client retrouvé par son nom (lot « identité de la cliente ») : clientParNomExact. Fetch simulé, valeurs fictives, aucun appel réel.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clientParNomExact, COMMANDES_RETROUVEES_MAX } from './shopify.ts';
import type { ConfigShopify } from './shopify.ts';

const json = (corps: unknown): Response => new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });
function fauxFetch(reponses: Response[]): { fetch: typeof fetch; corps: { query: string; variables: Record<string, unknown> }[] } {
  const corps: { query: string; variables: Record<string, unknown> }[] = [];
  const f = (async (_u: string | URL | Request, init?: RequestInit) => {
    corps.push(JSON.parse(String(init?.body)));
    return reponses[Math.min(corps.length - 1, reponses.length - 1)]!.clone();
  }) as typeof fetch;
  return { fetch: f, corps };
}
const config = (f: typeof fetch): ConfigShopify => ({ handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-07', fetch: f });
const client = (id: number, nom: string) => ({
  id: `gid://shopify/Customer/${id}`, displayName: nom, defaultEmailAddress: { emailAddress: `c${id}@example.test` }, numberOfOrders: '2', tags: [],
  createdAt: '2026-01-05T08:00:00Z', updatedAt: '2026-11-10T08:00:00Z', lastOrder: null,
});
const liste = (...clients: unknown[]) => json({ data: { customers: { nodes: clients, pageInfo: { hasNextPage: false, endCursor: null } } } });
const commande = (nom: string) => ({
  name: nom, email: 'c1@example.test', createdAt: '2026-11-02T09:15:00Z', cancelledAt: null, displayFulfillmentStatus: 'UNFULFILLED',
  totalRefundedSet: { shopMoney: { amount: '0.0' } }, customer: { firstName: 'P' }, shippingAddress: null, returns: { nodes: [] }, lineItems: { nodes: [], pageInfo: { hasNextPage: false } },
});
const fiche = (id: number, nom: string, n: number) => json({ data: { customer: { ...client(id, nom), orders: { nodes: Array.from({ length: n }, (_, i) => commande(`#${15500 - i}`)), pageInfo: { hasNextPage: false, endCursor: null } } } } });

describe('clientParNomExact : un seul client au nom exact, sinon rien', () => {
  it('nom exact (casse et accents repliés) : identifiant et au plus cinq commandes récentes ; le nom ne sert que de variable de recherche', async () => {
    const { fetch, corps } = fauxFetch([liste(client(1, 'Vanessa Giunta Meza'), client(2, 'Vanessa Giunta')), fiche(1, 'Vanessa Giunta Meza', 8)]);
    const r = await clientParNomExact(config(fetch), 'jeton', 'vanessa GIUNTA méza');
    assert.deepEqual(r, { id: '1', numeros: ['#15500', '#15499', '#15498', '#15497', '#15496'] });
    assert.equal(r!.numeros.length, COMMANDES_RETROUVEES_MAX);
    assert.equal(corps.length, 2);
    assert.ok(corps.every((c) => /^\s*query\b/.test(c.query)), 'lecture seule');
    assert.ok(!corps[0]!.query.includes('Giunta'), 'le nom n\'entre jamais dans le texte de la requête');
  });

  it('deux clients au même nom : null, aucune fiche lue ; aucun client : null ; nom d\'un seul mot ou hostile : null sans appel', async () => {
    const deux = fauxFetch([liste(client(1, 'Camille Exemple'), client(2, 'Camille  EXEMPLE'))]);
    assert.equal(await clientParNomExact(config(deux.fetch), 'j', 'Camille Exemple'), null);
    assert.equal(deux.corps.length, 1, 'rien de deviné : la fiche n\'est pas lue');
    const aucun = fauxFetch([liste(client(3, 'Autre Personne'))]);
    assert.equal(await clientParNomExact(config(aucun.fetch), 'j', 'Camille Exemple'), null);
    const sans = fauxFetch([]);
    for (const nom of ['Camille', '', '"*:() OR', 'x'.repeat(200) + ' y']) assert.equal(await clientParNomExact(config(sans.fetch), 'j', nom), null);
    assert.equal(sans.corps.length, 0);
  });

  it('plus d\'une page de résultats : un homonyme exact peut se cacher plus loin, donc null, aucune fiche lue (même si la première page porte un seul exact)', async () => {
    const pleine = json({ data: { customers: { nodes: [client(1, 'Vanessa Giunta Meza')], pageInfo: { hasNextPage: true, endCursor: 'suite' } } } });
    const { fetch, corps } = fauxFetch([pleine, fiche(1, 'Vanessa Giunta Meza', 2)]);
    assert.equal(await clientParNomExact(config(fetch), 'j', 'Vanessa Giunta Meza'), null);
    assert.equal(corps.length, 1, 'rien de deviné : la fiche n\'est pas lue');
  });
});

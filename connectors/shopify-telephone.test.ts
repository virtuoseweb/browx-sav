// Client retrouvé par son téléphone (lot « faits de la demande ») : clientParTelephone. Fetch simulé, valeurs fictives, aucun appel réel.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clientParTelephone, memeTelephone } from './shopify.ts';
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
const client = (id: number) => ({
  id: `gid://shopify/Customer/${id}`, displayName: 'Cliente Fictive', defaultEmailAddress: { emailAddress: `c${id}@example.test` }, numberOfOrders: '1', tags: [],
  createdAt: '2026-01-05T08:00:00Z', updatedAt: '2026-11-10T08:00:00Z', lastOrder: null,
});
const liste = (...clients: unknown[]) => json({ data: { customers: { nodes: clients, pageInfo: { hasNextPage: false, endCursor: null } } } });
const commande = (nom: string) => ({
  name: nom, email: 'c1@example.test', createdAt: '2026-11-02T09:15:00Z', cancelledAt: null, displayFulfillmentStatus: 'UNFULFILLED',
  totalRefundedSet: { shopMoney: { amount: '0.0' } }, customer: { firstName: 'P' }, shippingAddress: null, returns: { nodes: [] }, lineItems: { nodes: [], pageInfo: { hasNextPage: false } },
});
const fiche = (id: number, tel: string | null) => json({ data: { customer: { ...client(id), defaultPhoneNumber: tel === null ? null : { phoneNumber: tel }, orders: { nodes: [commande('#15500')], pageInfo: { hasNextPage: false, endCursor: null } } } } });

describe('clientParTelephone : un seul client, téléphone vérifié sur sa fiche', () => {
  it('un client, même numéro (indicatif d\'un côté, 0 de l\'autre) : identifiant et commandes ; lecture seule, le numéro seulement en variable', async () => {
    const { fetch, corps } = fauxFetch([liste(client(1)), fiche(1, '+33600000009')]);
    assert.deepEqual(await clientParTelephone(config(fetch), 'j', '0600000009'), { id: '1', numeros: ['#15500'] });
    assert.equal(corps[0]!.variables.recherche, 'phone:"0600000009"');
    assert.ok(corps.every((c) => /^\s*query\b/.test(c.query) && !c.query.includes('0600000009')));
  });
  it('fiche d\'un autre numéro, deux clients, page suivante, saisie qui n\'est pas un téléphone : null', async () => {
    assert.equal(await clientParTelephone(config(fauxFetch([liste(client(1)), fiche(1, '+33600000008')]).fetch), 'j', '0600000009'), null);
    assert.equal(await clientParTelephone(config(fauxFetch([liste(client(1)), fiche(1, null)]).fetch), 'j', '0600000009'), null);
    const deux = fauxFetch([liste(client(1), client(2))]);
    assert.equal(await clientParTelephone(config(deux.fetch), 'j', '0600000009'), null);
    assert.equal(deux.corps.length, 1, 'rien de deviné : aucune fiche lue');
    const suite = fauxFetch([json({ data: { customers: { nodes: [client(1)], pageInfo: { hasNextPage: true, endCursor: 'x' } } } })]);
    assert.equal(await clientParTelephone(config(suite.fetch), 'j', '0600000009'), null);
    const sans = fauxFetch([]);
    assert.equal(await clientParTelephone(config(sans.fetch), 'j', 'Cliente Fictive'), null);
    assert.equal(sans.corps.length, 0);
  });
  it('memeTelephone : 9 derniers chiffres, au moins 9 chiffres', () => {
    assert.equal(memeTelephone('+33 6 00 00 00 09', '06.00.00.00.09'), true);
    assert.equal(memeTelephone('0600000009', '0600000008'), false);
    assert.equal(memeTelephone('12345678', '12345678'), false);
    assert.equal(memeTelephone(null, '0600000009'), false);
  });
});

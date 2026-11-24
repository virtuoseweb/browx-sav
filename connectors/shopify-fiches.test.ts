// Atelier de contenu (lot M2) : fiches choisies par identifiant avec leurs champs SEO, par fetch bouchonné (aucun appel réseau). Données fictives.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FICHES_PAR_IDS_MAX, decoderFiche, lireFichesParIds } from './shopify-fiches.ts';
import type { ConfigShopify } from './shopify.ts';

const json = (corps: unknown): Response => new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });
function fauxFetch(reponse: unknown): { fetch: typeof fetch; corps: { query: string; variables: Record<string, unknown> }[] } {
  const corps: { query: string; variables: Record<string, unknown> }[] = [];
  const f = (async (_url: string | URL | Request, init?: RequestInit) => {
    corps.push(JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> });
    return json(reponse);
  }) as typeof fetch;
  return { fetch: f, corps };
}
const config = (f: typeof fetch): ConfigShopify => ({ handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-07', fetch: f });
const produit = (id: number, seo: unknown) => ({
  id: `gid://shopify/Product/${id}`, title: `Produit fictif ${id}`, handle: `produit-${id}`, productType: 'Teinture', vendor: 'Marque', tags: [], status: 'ACTIVE',
  updatedAt: '2026-11-01T00:00:00Z', onlineStoreUrl: `https://boutique.exemple.test/products/produit-${id}`, description: 'Description fictive.', seo,
  variants: { nodes: [{ title: 'Default Title', sku: null, selectedOptions: [] }], pageInfo: { hasNextPage: false } },
});

describe('lireFichesParIds (atelier de contenu)', () => {
  it('demande les nœuds par gid avec `seo`, rend titre et description SEO, ignore un nœud nul (produit inconnu), sans prix ni stock', async () => {
    const f = fauxFetch({ data: { nodes: [produit(11, { title: 'Titre SEO fictif', description: null }), null, produit(13, null)] } });
    const fiches = await lireFichesParIds(config(f.fetch), 'jeton-fictif', [11, 12, 13]);
    assert.deepEqual(f.corps[0]!.variables, { ids: ['gid://shopify/Product/11', 'gid://shopify/Product/12', 'gid://shopify/Product/13'] });
    assert.match(f.corps[0]!.query, /nodes\(ids: \$ids\)[\s\S]*seo \{ title description \}/);
    assert.doesNotMatch(f.corps[0]!.query, /price|inventory|customer/i);
    assert.deepEqual(fiches.map((x) => [x.produitId, x.seo]), [[11, { titre: 'Titre SEO fictif', description: null }], [13, { titre: null, description: null }]]);
  });
  it('aucun identifiant : aucun appel ; plus de 5 ou un identifiant non entier : refus avant tout appel', async () => {
    const f = fauxFetch({ data: { nodes: [] } });
    assert.deepEqual(await lireFichesParIds(config(f.fetch), 'j', []), []);
    await assert.rejects(lireFichesParIds(config(f.fetch), 'j', [1, 2, 3, 4, 5, 6]));
    await assert.rejects(lireFichesParIds(config(f.fetch), 'j', [1.5]));
    assert.equal(f.corps.length, 0);
    assert.equal(FICHES_PAR_IDS_MAX, 5);
  });
  it('relevé de la base de connaissance inchangé : une fiche lue sans `seo` n’a pas de champ seo (empreinte des fiches stable)', () => {
    const { seo: _seo, ...sans } = produit(21, null);
    assert.equal('seo' in decoderFiche(sans), false);
  });
});

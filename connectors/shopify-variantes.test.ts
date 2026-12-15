// Lecture des variantes Shopify (NOMS-PRODUITS-SKU-1202) par fetch bouchonné : décodage strict, pagination bornée, requête en lecture seule sans donnée de cliente.
// Aucun appel réseau. Données fictives.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ConfigShopify } from './shopify.ts';
import { PAGES_MAX_VARIANTES, VARIANTES_PAR_PAGE, decoderVariante, lireVariantes } from './shopify-variantes.ts';

const v = (n: number, o: { sku?: string | null; titre?: string; statut?: string } = {}) => ({
  id: `gid://shopify/ProductVariant/${n}`, sku: o.sku === undefined ? `SKU-${n}` : o.sku, title: o.titre ?? 'Default Title',
  product: { id: `gid://shopify/Product/${100 + n}`, title: `Produit fictif ${n}`, status: o.statut ?? 'ACTIVE' },
});
const page = (nodes: unknown[], suite: boolean, fin = 'Y3Vyc2Vm') => ({
  data: { productVariants: { nodes, pageInfo: { hasNextPage: suite, endCursor: suite ? fin : null } } },
  extensions: { cost: { requestedQueryCost: 502, actualQueryCost: 260, throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 1800, restoreRate: 100 } } },
});
function faux(pages: unknown[]): { config: ConfigShopify; corps: { query: string; variables: Record<string, unknown> }[] } {
  const corps: { query: string; variables: Record<string, unknown> }[] = [];
  const f = (async (_u: string | URL | Request, init?: RequestInit) => {
    corps.push(JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> });
    return new Response(JSON.stringify(pages[corps.length - 1] ?? pages.at(-1)), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { config: { handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-07', fetch: f }, corps };
}

describe('decoderVariante', () => {
  it('sku, titre, ids et produit ; « Default Title » devient null ; sku vide devient null', () => {
    const f = decoderVariante({ id: 'gid://shopify/ProductVariant/9', sku: 'A', title: 'Default Title', barcode: ' 3760000000001 ', price: '0.00', product: { id: 'gid://shopify/Product/8', title: 'P', status: 'ACTIVE', vendor: 'Zola', description: 'court', featuredMedia: null } });
    assert.deepEqual([f.fournisseur, f.prix, f.codeBarre, f.description, f.image], ['Zola', '0.00', '3760000000001', 5, false]);
    assert.deepEqual(decoderVariante(v(1)), { varianteId: 1, sku: 'SKU-1', titreVariante: null, produitId: 101, titreProduit: 'Produit fictif 1', statut: 'ACTIVE' });
    assert.equal(decoderVariante(v(2, { titre: '30 ml' })).titreVariante, '30 ml');
    assert.equal(decoderVariante(v(3, { sku: '  ' })).sku, null);
  });
  it('forme inattendue : la lecture échoue (id qui n\'est pas un gid, produit absent ou sans titre), jamais une variante à moitié', () => {
    const mauvais: unknown[] = [null, 'x', { ...v(1), id: '12' }, { ...v(1), id: 'gid://shopify/Product/1' }, { ...v(1), product: null }, { ...v(1), product: { id: 'gid://shopify/Product/9', title: ' ', status: 'ACTIVE' } },
      { ...v(1), product: { id: 'gid://shopify/ProductVariant/9', title: 'x', status: 'ACTIVE' } }];
    for (const m of mauvais) assert.throws(() => decoderVariante(m), (e: { code?: string }) => e.code === 'forme_inattendue');
  });
});

describe('lireVariantes', () => {
  it('suit les pages par curseur jusqu\'à la fin : complet, toutes les variantes, coût demandé de la première page', async () => {
    const f = faux([page([v(1), v(2)], true, 'AAA'), page([v(3)], false)]);
    const r = await lireVariantes(f.config, 'jeton-fictif');
    assert.deepEqual([r.complet, r.pages, r.coutDemande, r.variantes.map((x) => x.varianteId)], [true, 2, 502, [1, 2, 3]]);
    assert.deepEqual(f.corps.map((c) => c.variables), [{ apres: null }, { apres: 'AAA' }]);
  });
  it('borne de pages atteinte : incomplet (l\'appelant n\'écrit rien) ; arrêt demandé : incomplet aussi', async () => {
    const f = faux([page([v(1)], true)]);
    const r = await lireVariantes(f.config, 'j', { pagesMax: 2 });
    assert.deepEqual([r.complet, r.pages, f.corps.length], [false, 2, 2]);
    const g = faux([page([v(1)], true)]);
    assert.equal((await lireVariantes(g.config, 'j', { continuer: () => false })).complet, false);
    assert.equal(g.corps.length, 1);
    assert.equal(PAGES_MAX_VARIANTES * VARIANTES_PAR_PAGE >= 2500, true);
  });
  it('page illisible au milieu : la lecture échoue en entier ; suite annoncée sans curseur : échec', async () => {
    await assert.rejects(lireVariantes(faux([page([v(1)], true), page([{ ...v(2), id: 'x' }], false)]).config, 'j'), (e: { code?: string }) => e.code === 'forme_inattendue');
    const sansCurseur = { data: { productVariants: { nodes: [v(1)], pageInfo: { hasNextPage: true, endCursor: null } } } };
    await assert.rejects(lireVariantes(faux([sansCurseur]).config, 'j'), (e: { code?: string }) => e.code === 'forme_inattendue');
  });
  it('requête de lecture seule : un « query », le SKU et les titres, prix, code-barres et fiche du produit (2026-12-15), aucun stock ni donnée de cliente', async () => {
    const f = faux([page([v(1)], false)]);
    await lireVariantes(f.config, 'j');
    const q = f.corps[0]!.query;
    assert.match(q, /^query /);
    assert.doesNotMatch(q, /mutation|inventory|customer|email|address|order/i);
    assert.match(q, /productVariants\(first: 250, after: \$apres\)/);
    assert.match(q, /nodes \{ id sku title barcode price product \{ id title status vendor description\(truncateAt: 200\) featuredMedia \{ id \} \} \}/);
  });
});

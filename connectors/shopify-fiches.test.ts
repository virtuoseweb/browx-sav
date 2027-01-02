// Atelier de contenu (lot M2) : fiches choisies par identifiant avec leurs champs SEO, par fetch bouchonné (aucun appel réseau). Données fictives.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FICHES_PAR_IDS_MAX, decoderFiche, lireFichesParIds, lireFichesProduits, texteEnrichi } from './shopify-fiches.ts';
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
    assert.equal('utilisation' in decoderFiche(sans), false);
  });
});

describe('UTILISATION-FICHE-0102 : rubrique « Utilisation » de la page produit (demande 1001)', () => {
  const t = (value: string) => ({ type: 'text', value });
  const riche = (children: unknown[]) => ({ type: 'rich_text_field', value: JSON.stringify({ type: 'root', children }) });
  const pose = riche([
    { type: 'heading', level: 3, children: [{ ...t('Temps de pose'), bold: true }] },
    { type: 'paragraph', children: [{ ...t('Étape A'), bold: true }, t('\n\n• Pose : '), { ...t('4–5 minutes'), bold: true }] },
    { type: 'list', listType: 'unordered', children: [{ type: 'list-item', children: [t('Rincer.')] }, { type: 'list-item', children: [t('Sécher.')] }] },
  ]);
  it('texte enrichi lu en lignes, sans mise en forme ; texte simple gardé ; absent, vide ou illisible : rien', () => {
    assert.equal(texteEnrichi(pose), 'Temps de pose\nÉtape A\n• Pose : 4–5 minutes\nRincer.\nSécher.');
    assert.equal(texteEnrichi({ type: 'multi_line_text_field', value: ' Un.\r\n\r\nDeux. ' }), 'Un.\nDeux.');
    for (const v of [null, undefined, riche([]), { type: 'rich_text_field', value: '{' }, { type: 'rich_text_field', value: 'null' }]) assert.equal(texteEnrichi(v), '');
  });
  it('le relevé du catalogue demande le champ et le rend ; un champ nul ne laisse aucune trace', async () => {
    const f = fauxFetch({ data: { products: { nodes: [{ ...produit(31, null), utilisation: pose }, { ...produit(32, null), utilisation: null }], pageInfo: { hasNextPage: false, endCursor: null } } } });
    const r = await lireFichesProduits(config(f.fetch), 'j', { pagesMax: 2, continuer: () => true });
    assert.match(f.corps[0]!.query, /metafield\(namespace: "custom", key: "utilisation"\)/);
    assert.match(r.fiches[0]!.utilisation!, /4–5 minutes/);
    assert.equal('utilisation' in r.fiches[1]!, false);
  });
});

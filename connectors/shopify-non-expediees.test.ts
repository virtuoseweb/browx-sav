// Lecture des commandes payées non expédiées (COMMANDES-NON-EXPEDIEES-1219) par fetch bouchonné : requête de lecture seule filtrée côté Shopify, décodage strict,
// pagination bornée, aucune donnée de cliente demandée. Aucun appel réseau. Données fictives.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ConfigShopify } from './shopify.ts';
import { PAGES_MAX_NON_EXPEDIEES, decoderCommandeNonExpediee, lireCommandesNonExpediees, rechercheNonExpediees } from './shopify-non-expediees.ts';

const c = (n: number, o: Record<string, unknown> = {}) => ({
  name: `#${15400 + n}`, createdAt: '2026-12-07T09:00:00Z', cancelledAt: null, displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', ...o,
});
const page = (nodes: unknown[], suite: boolean, fin = 'Y3Vyc2Vm') => ({
  data: { orders: { nodes, pageInfo: { hasNextPage: suite, endCursor: suite ? fin : null } } },
  extensions: { cost: { requestedQueryCost: 102, actualQueryCost: 12, throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 1800, restoreRate: 100 } } },
});
function faux(pages: unknown[]): { config: ConfigShopify; corps: { query: string; variables: Record<string, unknown> }[] } {
  const corps: { query: string; variables: Record<string, unknown> }[] = [];
  const f = (async (_u: string | URL | Request, init?: RequestInit) => {
    corps.push(JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> });
    return new Response(JSON.stringify(pages[corps.length - 1] ?? pages.at(-1)), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { config: { handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-07', fetch: f }, corps };
}
const MAINTENANT = new Date('2026-12-19T10:00:00Z');

describe('decoderCommandeNonExpediee', () => {
  it('numéro, dates, deux statuts ; annulation lue', () => {
    const d = decoderCommandeNonExpediee(c(1));
    assert.deepEqual([d.numero, d.creeeLe.toISOString(), d.annuleeLe, d.statutPaiement, d.statutExpedition], ['#15401', '2026-12-07T09:00:00.000Z', null, 'PAID', 'UNFULFILLED']);
    assert.equal(decoderCommandeNonExpediee(c(2, { cancelledAt: '2026-12-08T10:00:00Z' })).annuleeLe?.toISOString(), '2026-12-08T10:00:00.000Z');
  });
  it('forme inattendue (n° qui n\'est pas #12345, date illisible, objet absent) : la lecture échoue, jamais une ligne à moitié', () => {
    for (const m of [null, 'x', c(1, { name: '15401' }), c(1, { name: '#1540' }), c(1, { createdAt: 'hier' }), c(1, { createdAt: null }), c(1, { cancelledAt: 'x' })]) {
      assert.throws(() => decoderCommandeNonExpediee(m), (e: { code?: string }) => e.code === 'forme_inattendue');
    }
  });
});

describe('lireCommandesNonExpediees', () => {
  it('une page : requête de lecture seule filtrée (payées, non expédiées, ouvertes, créées depuis 30 jours), aucun champ de cliente', async () => {
    const f = faux([page([c(1), c(2)], false)]);
    const r = await lireCommandesNonExpediees(f.config, 'jeton-fictif', MAINTENANT);
    assert.deepEqual([r.complet, r.pages, r.coutDemande, r.commandes.map((x) => x.numero)], [true, 1, 102, ['#15401', '#15402']]);
    assert.equal(f.corps.length, 1);
    const q = f.corps[0]!;
    assert.match(q.query, /^query /);
    assert.doesNotMatch(q.query, /mutation|customer|email|phone|address|shippingAddress|billingAddress/i);
    assert.equal(q.variables.recherche, "fulfillment_status:unfulfilled financial_status:paid status:open created_at:>='2026-11-19T10:00:00Z'");
    assert.equal(rechercheNonExpediees(new Date('2026-11-19T10:00:00Z')), q.variables.recherche);
  });
  it('suit les pages par curseur ; borne de pages atteinte : incomplet (l\'appelant n\'écrit rien)', async () => {
    const f = faux([page([c(1)], true, 'AAA'), page([c(2)], false)]);
    const r = await lireCommandesNonExpediees(f.config, 'j', MAINTENANT);
    assert.deepEqual([r.complet, r.pages, r.commandes.length], [true, 2, 2]);
    assert.deepEqual(f.corps.map((x) => x.variables.apres), [null, 'AAA']);
    const g = faux([page([c(1)], true)]);
    const i = await lireCommandesNonExpediees(g.config, 'j', MAINTENANT, { pagesMax: 2 });
    assert.deepEqual([i.complet, i.pages, g.corps.length], [false, 2, 2]);
    assert.equal(PAGES_MAX_NON_EXPEDIEES, 3);
    const h = faux([page([c(1)], true)]);
    assert.equal((await lireCommandesNonExpediees(h.config, 'j', MAINTENANT, { continuer: () => false })).complet, false);
  });
  it('page illisible ou suite annoncée sans curseur : échec', async () => {
    await assert.rejects(lireCommandesNonExpediees(faux([page([c(1, { name: 'x' })], false)]).config, 'j', MAINTENANT), (e: { code?: string }) => e.code === 'forme_inattendue');
    const sansCurseur = { data: { orders: { nodes: [c(1)], pageInfo: { hasNextPage: true, endCursor: null } } } };
    await assert.rejects(lireCommandesNonExpediees(faux([sansCurseur]).config, 'j', MAINTENANT), (e: { code?: string }) => e.code === 'forme_inattendue');
  });
});

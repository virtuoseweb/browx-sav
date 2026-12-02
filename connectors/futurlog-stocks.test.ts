// GetStocks (lecture seule par un POST au corps vide) : chemin, méthode et corps figés par construction ; normalisation stricte. Valeurs fictives.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import { ErreurAuthFuturlog, ErreurFuturlog } from './futurlog.ts';
import type { ConfigFuturlog } from './futurlog.ts';
import { attenteStocks, lireStocks, normaliserStocks } from './futurlog-stocks.ts';

const CLE = 'cle-fictive-1a2b3c';
const json = (corps: unknown, statut = 200): Response => new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });
function fauxFetch(reponses: Array<Response | Error>) {
  const appels: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), init: init ?? {} });
    const r = reponses[Math.min(appels.length - 1, reponses.length - 1)]!;
    if (r instanceof Error) throw r;
    return r.clone();
  }) as typeof fetch;
  return { fetch: f, appels };
}
const config = (f: typeof fetch): ConfigFuturlog => ({ baseUrl: 'https://jws.exemple.test/', merchantCode: 'BRW', login: 'login.fictif', apiKey: CLE, fetch: f });
const produit = (extra: Record<string, unknown> = {}) => ({
  Code: 'LL0000001', BarCode: '3700000000017', AvailableQuantity: 12, ReservedQuantity: 3,
  BatchesStock: [{ Number: 'L2026-11', OnHandQuantity: 15, SaleDeadline: '2027-06-30T00:00:00' }], ...extra,
});

beforeEach(() => {
  attenteStocks.baseMs = 0;
});

describe('GetStocks', () => {
  it('POST sur /v2/Product/GetStocks/{marchand}, corps `{}`, en-têtes, ni clé ni login dans l\'URL', async () => {
    const { fetch, appels } = fauxFetch([json({ Data: [produit()], LogId: 3 })]);
    const r = await lireStocks(config(fetch), { delaiMs: 1000, essais: 0 });
    assert.equal(appels.length, 1);
    assert.equal(appels[0]!.url, 'https://jws.exemple.test/v2/Product/GetStocks/BRW');
    assert.equal(appels[0]!.init.method, 'POST');
    assert.equal(appels[0]!.init.body, '{}');
    const h = appels[0]!.init.headers as Record<string, string>;
    assert.equal(h['X-FuturLog-Key'], CLE);
    assert.ok(!appels[0]!.url.includes(CLE));
    assert.deepEqual(r, [{ code: 'LL0000001', codeBarre: '3700000000017', disponible: 12, reserve: 3, lots: [{ numero: 'L2026-11', quantite: 15, dateLimite: '2027-06-30T00:00:00' }] }]);
  });

  it('500 : un réessai puis erreur ; 401 : refus d\'accès sans réessai ; réseau : erreur `reseau`', async () => {
    const a = fauxFetch([json({}, 500)]);
    await assert.rejects(lireStocks(config(a.fetch), { delaiMs: 1000, essais: 1 }), (e: ErreurFuturlog) => e.code === 'HTTP_500');
    assert.equal(a.appels.length, 2);
    const b = fauxFetch([json({}, 401)]);
    await assert.rejects(lireStocks(config(b.fetch), { delaiMs: 1000, essais: 1 }), (e: unknown) => e instanceof ErreurAuthFuturlog);
    assert.equal(b.appels.length, 1);
    const c = fauxFetch([new Error('coupé')]);
    await assert.rejects(lireStocks(config(c.fetch), { delaiMs: 1000, essais: 1 }), (e: ErreurFuturlog) => e.code === 'reseau');
  });

  it('forme stricte : produit sans code, lots non tableau, Data non tableau : erreur ; quantité illisible = null, jamais 0 ; Data nulle = []', () => {
    const forme = (e: ErreurFuturlog) => e.code === 'forme_inattendue';
    for (const p of [produit({ Code: '' }), produit({ Code: 12 }), produit({ BatchesStock: {} }), produit({ BatchesStock: [3] }), 'x']) assert.throws(() => normaliserStocks({ Data: [p] }), forme);
    assert.throws(() => normaliserStocks({ Data: 'x' }), forme);
    assert.throws(() => normaliserStocks({ Error: { Code: 'E_METHOD_NOT_ALLOWED' } }), (e: unknown) => e instanceof ErreurAuthFuturlog);
    const [p] = normaliserStocks([produit({ AvailableQuantity: 'beaucoup', ReservedQuantity: undefined, BatchesStock: null, BarCode: ' ' })]);
    assert.deepEqual(p, { code: 'LL0000001', codeBarre: null, disponible: null, reserve: null, lots: [] });
    assert.equal(normaliserStocks([produit({ AvailableQuantity: -4 })])[0]!.disponible, -4, 'un disponible négatif reste tel quel (rupture)');
    assert.deepEqual(normaliserStocks({ Data: null }), []);
  });
});

describe('lecture seule par construction', () => {
  const source = readFileSync(new URL('./futurlog-stocks.ts', import.meta.url), 'utf8');
  it('un seul chemin d\'API, GetStocks ; une seule méthode ; un seul corps, le littéral `{}`', () => {
    assert.deepEqual([...source.matchAll(/\/v2\/([A-Za-z]+\/[A-Za-z]+)/g)].map((m) => m[1]), ['Product/GetStocks']);
    assert.deepEqual([...source.matchAll(/method:\s*'([A-Z]+)'/g)].map((m) => m[1]), ['POST']);
    assert.deepEqual([...source.matchAll(/body:\s*([A-Za-z_'{}]+)/g)].map((m) => m[1]), ['CORPS_VIDE']);
    assert.match(source, /const CORPS_VIDE = '\{\}';/);
    for (const interdit of ['Create', 'Reply', 'Set', 'Update', 'Delete', 'PUT', 'PATCH', 'DELETE', 'JSON.stringify']) assert.ok(!source.includes(interdit), interdit);
  });
});

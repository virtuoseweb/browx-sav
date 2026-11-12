// Lectures en direct avec un fetch simulé : aucun appel réseau (le fetch global est remplacé par un refus pendant chaque test).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { reessais } from '../../connectors/gmail.ts';
import { reessaisFuturlog } from '../../connectors/futurlog.ts';
import { reessaisShopify } from '../../connectors/shopify.ts';
import { hacherDemandeur } from '../../store/db.ts';
import { FILS_MAX, borner, lireClientShopify, lireCommandeFuturlog, lireCommandeShopify, lireFils } from './lecture-directe.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const MAINTENANT = new Date('2026-11-12T10:00:00Z');
const ENV_SHOPIFY = { SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'id-fictif', SHOPIFY_CLIENT_SECRET: 'secret-fictif', SHOPIFY_API_VERSION: '2026-07' };
const ENV_FUTURLOG = { FUTURLOG_API_BASE_URL: 'https://futurlog.example.test', FUTURLOG_MERCHANT_CODE: 'MARCHAND', FUTURLOG_LOGIN: 'login-fictif', FUTURLOG_API_KEY: 'cle-fictive' };
const ENV_GMAIL = { GOOGLE_REFRESH_TOKEN: 'rt-fictif', GOOGLE_CLIENT_ID: 'id-fictif', GOOGLE_CLIENT_SECRET: 'secret-fictif' };

interface Appel { url: string; init: RequestInit }
const json = (corps: unknown, statut = 200): Response => new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });

// Fetch simulé : une réponse par motif d'URL, appels relevés.
function simule(routes: [RegExp, (a: Appel) => Response | Promise<Response>][]): { fetch: typeof fetch; appels: Appel[] } {
  const appels: Appel[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const a = { url: String(url), init: init ?? {} };
    appels.push(a);
    const r = routes.find(([m]) => m.test(a.url));
    if (!r) throw new Error(`appel inattendu : ${a.url}`);
    return r[1](a);
  }) as typeof fetch;
  return { fetch: f, appels };
}

const reseauReel = globalThis.fetch;
let appelsGlobaux = 0;
beforeEach(() => {
  appelsGlobaux = 0;
  globalThis.fetch = (async () => {
    appelsGlobaux++;
    throw new Error('réseau interdit dans les tests');
  }) as typeof fetch;
  reessaisShopify.max = 0;
  reessaisFuturlog.max = 0;
  reessais.max = 0;
});
afterEach(() => {
  globalThis.fetch = reseauReel;
});

const commande = (nom: string, email: string, extra: Record<string, unknown> = {}) => ({
  name: nom, email, createdAt: '2026-11-02T09:15:00Z', cancelledAt: null, displayFulfillmentStatus: 'FULFILLED',
  totalRefundedSet: { shopMoney: { amount: '0.0' } }, customer: { firstName: 'Prenom-Test', displayName: 'Prenom-Test Nom-Test', tags: ['pro'], numberOfOrders: '3' },
  shippingAddress: { zip: '99999', company: null }, returns: { nodes: [] }, lineItems: { nodes: [{ name: 'Produit A', quantity: 1, currentQuantity: 1 }], pageInfo: { hasNextPage: false } },
  tags: ['salon'], ...extra,
});

describe('sans variables : indisponible, aucun appel', () => {
  it('Gmail, Shopify et Futurlog rendent non_configure sans toucher au réseau ; une valeur au modèle compte comme absente', async () => {
    const r = await Promise.all([
      lireFils({}, ['f1']),
      lireClientShopify({}, 'e', ['#1'], MAINTENANT),
      lireCommandeShopify({ ...ENV_SHOPIFY, SHOPIFY_CLIENT_SECRET: 'REMPLACER_client_secret' }, '#1'),
      lireCommandeFuturlog({ ...ENV_FUTURLOG, FUTURLOG_API_KEY: ' ' }, '#1', MAINTENANT),
    ]);
    for (const x of r) assert.deepEqual(x, { etat: 'indisponible', raison: 'non_configure', code: null });
    assert.equal(appelsGlobaux, 0);
  });
});

describe('Shopify en direct', () => {
  it('fiche client : jeton puis une fiche par n° cité ; la commande du client (même empreinte) donne le nom, les tags et l\'historique ; aucune adresse rendue', async () => {
    const CLIENTE = 'cliente.fictive@example.test';
    const { fetch, appels } = simule([
      [/oauth\/access_token$/, () => json({ access_token: 'jeton-fictif', expires_in: 86399 })],
      [/graphql\.json$/, (a) => {
        const corps = JSON.parse(String(a.init.body)) as { query: string; variables: { recherche: string } };
        assert.match(corps.query, /^\s*query\b/);
        if (corps.query.includes('FicheCommande')) {
          const nom = corps.variables.recherche.replace('name:', '');
          return json({ data: { orders: { nodes: [commande(nom, nom === '#15400' ? 'Cliente.Fictive@Example.test' : 'autre@example.test')] } } });
        }
        assert.match(corps.variables.recherche, /^email:cliente\.fictive@example\.test created_at:>=/);
        return json({ data: { orders: { nodes: [commande('#15400', CLIENTE), commande('#15300', CLIENTE)], pageInfo: { hasNextPage: false } } } });
      }],
    ]);
    const r = await lireClientShopify(ENV_SHOPIFY, hacherDemandeur(CLIENTE)!, ['#15400', '#15401'], MAINTENANT, { fetch });
    assert.equal(r.etat, 'ok');
    if (r.etat !== 'ok') return;
    assert.deepEqual(r.valeur.fiches.map((f) => [f.numero, f.commande?.numero, f.duClient, f.tags]), [['#15400', '#15400', true, ['salon']], ['#15401', '#15401', false, ['salon']]]);
    assert.deepEqual(r.valeur.client, { nom: 'Prenom-Test Nom-Test', tags: ['pro'], commandes: 3 });
    assert.deepEqual(r.valeur.historique?.map((c) => c.numero), ['#15400', '#15300']);
    assert.ok(!JSON.stringify(r).includes('@'), 'aucune adresse dans ce que la page reçoit');
    assert.equal(appels.length, 4, 'jeton, deux fiches, historique');
    assert.equal(appelsGlobaux, 0);
  });

  it('aucune commande citée n\'est celle du client : pas de nom ni d\'historique', async () => {
    const { fetch } = simule([
      [/oauth/, () => json({ access_token: 'j' })],
      [/graphql/, () => json({ data: { orders: { nodes: [commande('#15401', 'autre@example.test')] } } })],
    ]);
    const r = await lireClientShopify(ENV_SHOPIFY, hacherDemandeur('cliente@example.test')!, ['#15401'], MAINTENANT, { fetch });
    assert.ok(r.etat === 'ok');
    assert.deepEqual([r.valeur.client, r.valeur.historique, r.valeur.fiches[0]!.duClient], [null, null, false]);
  });

  it('fiche commande ; jeton refusé : indisponible (refus), avec le code court du connecteur', async () => {
    const ok = simule([[/oauth/, () => json({ access_token: 'j' })], [/graphql/, () => json({ data: { orders: { nodes: [commande('#15400', 'x@example.test')] } } })]]);
    const r = await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch: ok.fetch });
    assert.ok(r.etat === 'ok' && r.valeur !== null);
    assert.deepEqual([r.valeur.commande.numero, r.valeur.tags, r.valeur.client?.nom, 'email' in r.valeur.commande], ['#15400', ['salon'], 'Prenom-Test Nom-Test', false]);
    const refus = simule([[/oauth/, () => json({ error: 'invalid_client' }, 401)]]);
    assert.deepEqual(await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch: refus.fetch }), { etat: 'indisponible', raison: 'refus', code: 'invalid_client' });
  });
});

describe('Futurlog en direct', () => {
  it('GetShipments sur 60 jours, filtré sur le n° ; identifiants en en-têtes, jamais dans l\'URL', async () => {
    const { fetch, appels } = simule([[/GetShipments/, () => json({ LogId: 7, Data: [
      { OrderNumber: '15400', State: 'Expédiée', StateCode: 60, Parcels: [{ CarrierCode: 'COLP', TrackingNumber: 'TRK-FICTIF', State: 'Livré', StateCode: 90 }] },
      { OrderNumber: '15999', State: 'Préparée', StateCode: 40 },
    ] })]]);
    const r = await lireCommandeFuturlog(ENV_FUTURLOG, '#15400', MAINTENANT, { fetch });
    assert.ok(r.etat === 'ok');
    assert.deepEqual(r.valeur.map((e) => [e.numero, e.codeEtat, e.colis.map((c) => c.numeroSuivi)]), [['#15400', 60, ['TRK-FICTIF']]]);
    assert.equal(appels[0]!.url, 'https://futurlog.example.test/v2/Order/GetShipments/MARCHAND/2026-09-13T10:00:00');
    assert.ok(!appels[0]!.url.includes('cle-fictive') && !appels[0]!.url.includes('login-fictif'));
    assert.equal((appels[0]!.init.headers as Record<string, string>)['X-FuturLog-Key'], 'cle-fictive');
  });

  it('une erreur métier Futurlog : indisponible (refus), code sûr ; une réponse lente : indisponible (delai)', async () => {
    const refus = simule([[/GetShipments/, () => json({ Error: { Code: 'E_UNKNOWN_USER_OR_KEY', Message: 'texte libre' }, LogId: 3 })]]);
    assert.deepEqual(await lireCommandeFuturlog(ENV_FUTURLOG, '#1', MAINTENANT, { fetch: refus.fetch }), { etat: 'indisponible', raison: 'refus', code: 'E_UNKNOWN_USER_OR_KEY' });
    const lent = simule([[/GetShipments/, () => new Promise<Response>(() => {})]]);
    const debut = Date.now();
    assert.deepEqual(await lireCommandeFuturlog(ENV_FUTURLOG, '#1', MAINTENANT, { fetch: lent.fetch, delaiMs: 50 }), { etat: 'indisponible', raison: 'delai', code: null });
    assert.ok(Date.now() - debut < 1000);
  });
});

describe('Gmail en direct (fetch global simulé)', () => {
  const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
  const message = (id: string, de: string, texte: string, date: number, labels: string[] = ['INBOX']) => ({
    id, labelIds: labels, internalDate: String(date),
    payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: de }, { name: 'Subject', value: 'Colis fictif' }], body: { data: b64(texte) } },
  });

  it('jeton puis un fil par id, messages dans l\'ordre du temps, brouillons signalés ; le texte reste du texte', async () => {
    const { fetch, appels } = simule([
      [/oauth2\.googleapis\.com\/token$/, () => json({ access_token: 'at-fictif' })],
      [/\/threads\/f1\?format=full$/, (a) => {
        assert.equal((a.init.headers as Record<string, string>).authorization, 'Bearer at-fictif');
        return json({ id: 'f1', historyId: '9', messages: [
          message('m2', 'SAV <sav@example.test>', 'Réponse fictive', 2000, ['DRAFT']),
          message('m1', 'Cliente Fictive <cliente@example.test>', 'Où est <b>mon</b> colis ?', 1000),
        ] });
      }],
    ]);
    globalThis.fetch = fetch;
    const r = await lireFils(ENV_GMAIL, ['f1']);
    assert.ok(r.etat === 'ok');
    assert.deepEqual(r.valeur.fils[0]!.messages.map((m) => [m.id, m.de, m.brouillon, m.texte]), [
      ['m1', 'Cliente Fictive', false, 'Où est <b>mon</b> colis ?'],
      ['m2', 'SAV', true, 'Réponse fictive'],
    ]);
    assert.ok(appels.every((a) => (a.init.method ?? 'GET') === 'GET' || /token$/.test(a.url)), 'lecture seule : GET, hors échange du jeton');
  });

  it('un fil supprimé (404) parmi deux : les messages du fil lisible restent, le fil manquant est signalé seul', async () => {
    globalThis.fetch = simule([
      [/token$/, () => json({ access_token: 'at-fictif' })],
      [/\/threads\/f1\?/, () => json({ id: 'f1', historyId: '9', messages: [message('m1', 'Cliente Fictive <cliente@example.test>', 'Texte fictif', 1000)] })],
      [/\/threads\/f2\?/, () => json({ error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' } }, 404)],
    ]).fetch;
    const r = await lireFils(ENV_GMAIL, ['f1', 'f2']);
    assert.ok(r.etat === 'ok', JSON.stringify(r));
    assert.deepEqual(r.valeur.fils.map((f) => [f.id, f.messages.map((m) => m.id)]), [['f1', ['m1']]]);
    assert.deepEqual(r.valeur.manquants, [{ id: 'f2', code: 'NOT_FOUND' }]);
  });

  it('tous les fils en erreur : indisponible, classé comme une lecture seule (portée retirée : refus)', async () => {
    globalThis.fetch = simule([
      [/token$/, () => json({ access_token: 'at-fictif' })],
      [/\/threads\//, () => json({ error: { code: 403, status: 'PERMISSION_DENIED' } }, 403)],
    ]).fetch;
    assert.deepEqual(await lireFils(ENV_GMAIL, ['f1', 'f2']), { etat: 'indisponible', raison: 'refus', code: 'PERMISSION_DENIED' });
  });

  it(`au plus ${FILS_MAX} fils lus ; les suivants sont comptés comme non lus`, async () => {
    const { fetch, appels } = simule([
      [/token$/, () => json({ access_token: 'at-fictif' })],
      [/\/threads\/(f\d+)\?/, (a) => json({ id: /threads\/(f\d+)/.exec(a.url)![1], historyId: '1', messages: [] })],
    ]);
    globalThis.fetch = fetch;
    const ids = Array.from({ length: FILS_MAX + 1 }, (_, i) => `f${i}`);
    const r = await lireFils(ENV_GMAIL, ids);
    assert.ok(r.etat === 'ok');
    assert.equal(appels.filter((a) => /\/threads\//.test(a.url)).length, FILS_MAX);
    assert.equal(r.valeur.fils.length, FILS_MAX);
    assert.equal(r.valeur.nonLus, 1);
  });

  it('jeton refusé par Google : indisponible (refus)', async () => {
    globalThis.fetch = simule([[/token$/, () => json({ error: 'invalid_grant' }, 400)]]).fetch;
    assert.deepEqual(await lireFils(ENV_GMAIL, ['f1']), { etat: 'indisponible', raison: 'refus', code: 'invalid_grant' });
  });
});

describe('borner', () => {
  it('une erreur quelconque : indisponible (erreur), sans code ni message', async () => {
    assert.deepEqual(await borner(async () => { throw new Error('secret dans le message'); }, 100), { etat: 'indisponible', raison: 'erreur', code: null });
  });
});

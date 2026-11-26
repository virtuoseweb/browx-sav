// Chemins HTTP de la vague 3 par le câblage réel (sourcesReelles, connecteursReels), sans faux connecteur : GetOrderErrors (serveur HTTP local, vrai fetch,
// ce que le fil reçoit réellement), deliveredAt dans la requête GraphQL des commandes, renvoi T64 (orderCreate, chercherRenvoi, relecture), e-mail de
// Futurlog lu par Gmail puis décodé en constat. Aucun appel réseau réel : le fetch global est remplacé par un routeur qui ne laisse passer que 127.0.0.1
// (serveur local, port éphémère) et jette tout autre hôte. Valeurs fictives ; la clé et le login contiennent des caractères qu'un encodage d'URL changerait.
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { ErreurAuthFuturlog, ErreurFuturlog, reessaisFuturlog } from '../connectors/futurlog.ts';
import { reessais as reessaisGmail } from '../connectors/gmail.ts';
import { reessaisShopify, ErreurShopify } from '../connectors/shopify.ts';
import { MARQUEUR_ZENDESK, statutRetenu } from '../core/futurlog-mail.ts';
import { connecteursReels } from './actions.ts';
import type { DemandeRenvoi } from '../connectors/shopify-ecriture.ts';
import { DOMAINE_FUTURLOG, lireMailFuturlog } from './entree.ts';
import { VARIABLES, sourcesReelles, type Config } from './passage.ts';

const CLE = 'cle+fictive/9f8e=7d6c';
const LOGIN = 'login.fictif@exemple.test';
const JETON_SHOPIFY = 'jeton-shopify-fictif-77aa';
const JETON_GMAIL = 'jeton-gmail-fictif-55bb';
const VERSION = '2026-07';
const GRAPHQL = `https://boutique-fictive.myshopify.com/admin/api/${VERSION}/graphql.json`;

interface Requete { methode: string; url: string; entetes: Record<string, string>; corps: string }
interface Reponse { statut: number; corps: string; entetes?: Record<string, string> }

// --- Serveur Futurlog local (vrai HTTP, vrai fetch) ---
let serveur: Server;
let base = '';
const recues: Requete[] = [];
let repondre: (n: number) => Reponse = () => ({ statut: 200, corps: '[]' });
before(async () => {
  serveur = createServer(async (req: IncomingMessage, res) => {
    const morceaux: Buffer[] = [];
    for await (const m of req) morceaux.push(m as Buffer);
    const entetes: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) entetes[k] = String(v);
    recues.push({ methode: req.method ?? '', url: req.url ?? '', entetes, corps: Buffer.concat(morceaux).toString('utf8') });
    const r = repondre(recues.length);
    res.writeHead(r.statut, { 'content-type': 'application/json', connection: 'close', ...(r.entetes ?? {}) });
    res.end(r.corps);
  });
  await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', ok));
  const port = (serveur.address() as AddressInfo).port;
  assert.ok(port < 3190 || port > 3192, 'port interdit');
  base = `http://127.0.0.1:${port}`;
});
after(async () => {
  serveur.closeAllConnections();
  await new Promise((ok) => serveur.close(ok));
});

// --- Routeur du fetch global : Google, Shopify, Gmail simulés ; 127.0.0.1 passe au vrai fetch ; tout autre hôte est une erreur ---
const originalFetch = globalThis.fetch;
const vues: Requete[] = [];
let shopify: (q: { query: string; variables: Record<string, unknown> }) => Reponse = () => ({ statut: 200, corps: '{"data":{}}' });
let gmail: (url: string) => Reponse = () => ({ statut: 404, corps: '{}' });

async function lireCorps(entree: string | URL | Request, init?: RequestInit): Promise<string> {
  const b = init?.body ?? (entree instanceof Request ? await entree.clone().text() : undefined);
  return b === undefined || b === null ? '' : String(b);
}
function entetesDe(entree: string | URL | Request, init?: RequestInit): Record<string, string> {
  const h = new Headers(init?.headers ?? (entree instanceof Request ? entree.headers : undefined));
  return Object.fromEntries([...h.entries()]);
}
const jeu = (r: Reponse): Response => new Response(r.corps, { status: r.statut, headers: { 'content-type': 'application/json', ...(r.entetes ?? {}) } });

beforeEach(() => {
  recues.length = 0;
  vues.length = 0;
  repondre = () => ({ statut: 200, corps: '[]' });
  shopify = () => ({ statut: 200, corps: '{"data":{}}' });
  gmail = () => ({ statut: 404, corps: '{}' });
  reessaisFuturlog.attenteBaseMs = 0;
  reessaisFuturlog.max = 2;
  reessaisShopify.attenteBaseMs = 0;
  reessaisShopify.max = 2;
  reessaisGmail.attenteBaseMs = 0;
  reessaisGmail.attenteQuotaMs = 0;
  globalThis.fetch = (async (entree: string | URL | Request, init?: RequestInit) => {
    const url = String(entree instanceof Request ? entree.url : entree);
    const hote = new URL(url).host;
    if (hote.startsWith('127.0.0.1:')) return originalFetch(entree, init);
    const r: Requete = { methode: String(init?.method ?? (entree instanceof Request ? entree.method : 'GET')).toUpperCase(), url, entetes: entetesDe(entree, init), corps: await lireCorps(entree, init) };
    vues.push(r);
    if (hote === 'oauth2.googleapis.com') return jeu({ statut: 200, corps: JSON.stringify({ access_token: JETON_GMAIL, expires_in: 3600 }) });
    if (url === 'https://boutique-fictive.myshopify.com/admin/oauth/access_token') return jeu({ statut: 200, corps: JSON.stringify({ access_token: JETON_SHOPIFY, expires_in: 3600 }) });
    if (url === GRAPHQL) return jeu(shopify(JSON.parse(r.corps) as { query: string; variables: Record<string, unknown> }));
    if (hote === 'gmail.googleapis.com') return jeu(gmail(url));
    throw new Error(`appel réseau non prévu : ${hote}`);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const config = (): Config =>
  ({
    ...Object.fromEntries(VARIABLES.map((k) => [k, `valeur-fictive-${k}`])),
    SHOPIFY_STORE_HANDLE: 'boutique-fictive',
    SHOPIFY_API_VERSION: VERSION,
    FUTURLOG_API_BASE_URL: base,
    FUTURLOG_MERCHANT_CODE: 'BRW',
    FUTURLOG_LOGIN: LOGIN,
    FUTURLOG_API_KEY: CLE,
  }) as Config;

const sansSecret = (texte: string): boolean => ![CLE, encodeURIComponent(CLE), LOGIN, encodeURIComponent(LOGIN)].some((s) => texte.includes(s));
const graphqlVus = (): Requete[] => vues.filter((r) => r.url === GRAPHQL);

// ---------------------------------------------------------------------------------------------------------------------------------------------
describe('GetOrderErrors par sourcesReelles : requête reçue par un vrai serveur HTTP', () => {
  it('GET, chemin exact sans paramètre, login et clé en en-têtes seulement (aussi sous encodage), aucun corps', async () => {
    repondre = () => ({ statut: 200, corps: JSON.stringify([{ OrderRef: 'BX-15432' }]) });
    const sources = await sourcesReelles(config());
    const erreurs = await sources.lireErreursCommandes!();
    assert.deepEqual([...erreurs!], ['#15432']);
    assert.equal(recues.length, 1);
    const r = recues[0]!;
    assert.equal(r.methode, 'GET');
    assert.equal(r.url, '/v2/Order/GetOrderErrors/BRW');
    assert.ok(!r.url.includes('?'));
    assert.ok(sansSecret(r.url) && sansSecret(decodeURIComponent(r.url)));
    assert.equal(r.entetes['x-futurlog-login'], LOGIN);
    assert.equal(r.entetes['x-futurlog-key'], CLE);
    assert.equal(r.corps, '');
  });

  it('tableau vide : ensemble vide ; { Data: [...] } lu ; 429 avec Retry-After 0 puis 200 : deux requêtes', async () => {
    const sources = await sourcesReelles(config());
    repondre = () => ({ statut: 200, corps: '[]' });
    assert.equal((await sources.lireErreursCommandes!())!.size, 0);
    recues.length = 0;
    repondre = (n) => (n === 1 ? { statut: 429, corps: '{}', entetes: { 'retry-after': '0' } } : { statut: 200, corps: JSON.stringify({ Data: [{ Commande: '#15433' }], LogId: 9 }) });
    assert.deepEqual([...(await sources.lireErreursCommandes!())!], ['#15433']);
    assert.equal(recues.length, 2);
    assert.ok(recues.every((r) => r.methode === 'GET' && r.url === '/v2/Order/GetOrderErrors/BRW' && r.entetes['x-futurlog-key'] === CLE));
  });

  it('réponses d\'erreur : 500 qui recopie la clé, corps non JSON, forme inconnue, erreur métier : null, jamais un ensemble vide', async () => {
    const sources = await sourcesReelles(config());
    const cas: Reponse[] = [
      { statut: 500, corps: JSON.stringify({ Message: `clé ${CLE}` }) },
      { statut: 400, corps: '{}' },
      { statut: 200, corps: '<html>pas du json</html>' },
      { statut: 200, corps: '{"LogId":5}' },
      { statut: 200, corps: JSON.stringify({ Error: { Code: 'E_AUTRE', Message: CLE } }) },
      { statut: 200, corps: JSON.stringify([{ message: 'sans numéro' }]) },
    ];
    for (const c of cas) {
      repondre = () => c;
      assert.equal(await sources.lireErreursCommandes!(), null, `${c.statut} ${c.corps.slice(0, 30)}`);
    }
  });

  it('500 persistant : nombre de requêtes = réessais + 1 ; 400 : une seule', async () => {
    const sources = await sourcesReelles(config());
    repondre = () => ({ statut: 500, corps: '{}' });
    await sources.lireErreursCommandes!();
    assert.equal(recues.length, reessaisFuturlog.max + 1);
    recues.length = 0;
    repondre = () => ({ statut: 400, corps: '{}' });
    await sources.lireErreursCommandes!();
    assert.equal(recues.length, 1);
  });

  it('refus d\'accès (401, 403, code d\'authentification en 200) : ErreurAuthFuturlog sans secret dans le message ni le code, aucun réessai', async () => {
    const sources = await sourcesReelles(config());
    for (const c of [{ statut: 401, corps: JSON.stringify({ Message: CLE }) }, { statut: 403, corps: '{}' }, { statut: 200, corps: JSON.stringify({ Error: { Code: 'E_UNKNOWN_USER_OR_KEY', Message: CLE } }) }]) {
      recues.length = 0;
      repondre = () => c;
      await assert.rejects(sources.lireErreursCommandes!(), (e: unknown) => {
        assert.ok(e instanceof ErreurAuthFuturlog);
        assert.ok(sansSecret(`${e.message} ${e.code}`));
        return true;
      });
      assert.equal(recues.length, 1);
    }
  });

  it('GetShipments par le même câblage : message d\'erreur sans la clé quand Futurlog la recopie', async () => {
    const sources = await sourcesReelles(config());
    repondre = () => ({ statut: 500, corps: JSON.stringify({ Message: CLE }) });
    await assert.rejects(sources.lireExpeditions(new Date('2026-11-01T08:30:15Z')), (e: unknown) => {
      assert.ok(e instanceof ErreurFuturlog);
      assert.ok(sansSecret(`${e.message} ${e.code}`));
      return true;
    });
    assert.equal(recues[0]!.url, '/v2/Order/GetShipments/BRW/2026-11-01T08:30:15');
    assert.equal(recues[0]!.methode, 'GET');
    assert.equal(recues[0]!.entetes['x-futurlog-login'], LOGIN);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
const noeudCommande = (extra: Record<string, unknown> = {}) => ({
  name: '#15400', email: 'cliente.fictive@exemple.test', createdAt: '2026-11-02T09:15:00Z', cancelledAt: null, displayFulfillmentStatus: 'FULFILLED',
  totalRefundedSet: { shopMoney: { amount: '0.0' } }, customer: { firstName: 'Prenom-Test' }, shippingAddress: { zip: '99999', company: null, countryCodeV2: 'FR' },
  displayFinancialStatus: 'PAID', refunds: [], shippingLines: { nodes: [{ title: 'Livraison fictive' }], pageInfo: { hasNextPage: false } }, returns: { nodes: [] },
  fulfillments: [{ deliveredAt: '2026-11-06T08:00:00Z' }],
  lineItems: { nodes: [{ name: 'Produit A', title: 'Produit A', quantity: 1, currentQuantity: 1 }], pageInfo: { hasNextPage: false } }, ...extra,
});

describe('deliveredAt par sourcesReelles : requête GraphQL des commandes (commandeParNom et commandesDuClient)', () => {
  it('commandeParNom : POST sur l\'URL GraphQL de la version, jeton en en-tête seulement, requête avec deliveredAt, variables, livraisonLe lue', async () => {
    shopify = () => ({ statut: 200, corps: JSON.stringify({ data: { orders: { nodes: [noeudCommande()] } } }) });
    const sources = await sourcesReelles(config());
    const c = await sources.commandeParNom('#15400');
    assert.equal(c?.livraisonLe, '2026-11-06T08:00:00Z');
    const [r] = graphqlVus();
    assert.equal(r!.methode, 'POST');
    assert.equal(r!.url, GRAPHQL);
    assert.equal(r!.entetes['x-shopify-access-token'], JETON_SHOPIFY);
    assert.ok(!r!.url.includes(JETON_SHOPIFY));
    const b = JSON.parse(r!.corps) as { query: string; variables: Record<string, unknown> };
    assert.match(b.query, /^query CommandeParNom\(/);
    assert.match(b.query, /fulfillments\(first: 5\) \{ status displayStatus deliveredAt createdAt \}/);
    assert.deepEqual(b.variables, { recherche: 'name:#15400' });
  });

  it('commandesDuClient : même fragment, POST, jeton en en-tête, variables de recherche', async () => {
    shopify = () => ({ statut: 200, corps: JSON.stringify({ data: { orders: { nodes: [noeudCommande()], pageInfo: { hasNextPage: false, endCursor: null } } } }) });
    const sources = await sourcesReelles(config());
    const liste = await sources.commandesDuClient('cliente.fictive@exemple.test', new Date('2026-11-10T00:00:00Z'));
    assert.equal(liste.length, 1);
    assert.equal(liste[0]!.livraisonLe, '2026-11-06T08:00:00Z');
    const [r] = graphqlVus();
    assert.equal(r!.methode, 'POST');
    assert.equal(r!.entetes['x-shopify-access-token'], JETON_SHOPIFY);
    const b = JSON.parse(r!.corps) as { query: string; variables: Record<string, string> };
    assert.match(b.query, /^query CommandesDuClient\(/);
    assert.match(b.query, /fulfillments\(first: 5\) \{ status displayStatus deliveredAt createdAt \}/);
    assert.match(b.variables.recherche!, /^email:/);
  });

  it('réponses d\'erreur : errors en HTTP 200, 500, 401, données sans commande : lecture refusée, jamais une commande inventée', async () => {
    const sources = await sourcesReelles(config());
    shopify = () => ({ statut: 200, corps: JSON.stringify({ data: { orders: { nodes: [noeudCommande()] } }, errors: [{ message: 'x', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] }) });
    await assert.rejects(sources.commandeParNom('#15400'), (e: unknown) => e instanceof ErreurShopify && e.code === 'INTERNAL_SERVER_ERROR');
    shopify = () => ({ statut: 500, corps: '{}' });
    await assert.rejects(sources.commandeParNom('#15400'), (e: unknown) => e instanceof ErreurShopify && e.statut === 500);
    shopify = () => ({ statut: 401, corps: '{}' });
    await assert.rejects(sources.commandeParNom('#15400'), (e: unknown) => e instanceof ErreurShopify && e.statut === 401);
    shopify = () => ({ statut: 200, corps: JSON.stringify({ data: { orders: { nodes: [] } } }) });
    assert.equal(await sources.commandeParNom('#15400'), null);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
const ADRESSE = { address1: '1 rue Fictive', address2: null, city: 'Villefictive', company: null, countryCode: 'FR', firstName: 'Prénom', lastName: 'Fictif', phone: null, provinceCode: null, zip: '00000' };
const demande: DemandeRenvoi = {
  geste: 7, origine: '#15432', client: 'gid://shopify/Customer/900', lignes: [{ variante: 'gid://shopify/ProductVariant/31', quantite: 2 }],
  adresse: ADRESSE, modesLivraison: [{ title: 'Point relais fictif', code: 'PR', source: 'mondial' }], attributs: [{ key: 'relais', value: 'FR-000' }],
};
const acces = () => {
  const c = config();
  return {
    boite: 'sav@exemple.test', refreshToken: c.GOOGLE_REFRESH_TOKEN, clientId: c.GOOGLE_CLIENT_ID, clientSecret: c.GOOGLE_CLIENT_SECRET,
    futurlog: { baseUrl: c.FUTURLOG_API_BASE_URL, merchantCode: c.FUTURLOG_MERCHANT_CODE, login: c.FUTURLOG_LOGIN, apiKey: c.FUTURLOG_API_KEY },
    shopify: { handle: c.SHOPIFY_STORE_HANDLE, clientId: c.SHOPIFY_CLIENT_ID, clientSecret: c.SHOPIFY_CLIENT_SECRET, version: c.SHOPIFY_API_VERSION },
  };
};

describe('renvoi T64 par connecteursReels : chemin Shopify réel du geste (orderCreate, recherche, relecture)', () => {
  it('creerRenvoi : un seul POST, URL de la version, jeton en en-tête seulement, mutation CreerRenvoi, options explicites, source du geste', async () => {
    shopify = () => ({ statut: 200, corps: JSON.stringify({ data: { orderCreate: { order: { id: 'gid://shopify/Order/5550099', name: '#15999' }, userErrors: [] } } }) });
    const c = await connecteursReels(acces());
    assert.deepEqual(await c.gestes.creerRenvoi(demande), { issue: 'ok', valeur: { id: 'gid://shopify/Order/5550099', numero: '#15999' } });
    const vus = graphqlVus();
    assert.equal(vus.length, 1);
    const r = vus[0]!;
    assert.equal(r.methode, 'POST');
    assert.equal(r.entetes['x-shopify-access-token'], JETON_SHOPIFY);
    assert.ok(!r.url.includes(JETON_SHOPIFY));
    const b = JSON.parse(r.corps) as { query: string; variables: { order: Record<string, unknown>; options: Record<string, unknown> } };
    assert.match(b.query, /^mutation CreerRenvoi\(/);
    assert.deepEqual(b.variables.options, { inventoryBehaviour: 'DECREMENT_OBEYING_POLICY', sendReceipt: false, sendFulfillmentReceipt: false });
    assert.equal(b.variables.order.sourceIdentifier, 'sav-geste-7');
    assert.ok(!(r.corps.includes(JETON_SHOPIFY)));
  });

  it('issue inconnue jamais rejouée : 503 puis coupure donnent ambigu en un seul POST ; refus utilisateur : code sûr', async () => {
    const c = await connecteursReels(acces());
    shopify = () => ({ statut: 503, corps: '{}' });
    assert.deepEqual(await c.gestes.creerRenvoi(demande), { issue: 'ambigu', code: 'HTTP_503' });
    assert.equal(graphqlVus().length, 1, 'aucun réessai d\'une écriture');
    shopify = () => ({ statut: 200, corps: JSON.stringify({ data: { orderCreate: { order: null, userErrors: [{ code: 'INVALID', field: ['order'], message: 'texte libre' }] } } }) });
    assert.deepEqual(await c.gestes.creerRenvoi(demande), { issue: 'refuse', code: 'INVALID' });
    shopify = () => ({ statut: 200, corps: '<html>' });
    assert.deepEqual(await c.gestes.creerRenvoi(demande), { issue: 'ambigu', code: 'reponse_illisible' });
  });

  it('chercherRenvoi et commande relue : POST en lecture, même en-tête, variables de recherche', async () => {
    shopify = () => ({ statut: 200, corps: JSON.stringify({ data: { orders: { nodes: [{ name: '#15999', sourceIdentifier: 'sav-geste-7', tags: [] }] } } }) });
    const c = await connecteursReels(acces());
    assert.equal(await c.gestes.chercherRenvoi(7), '#15999');
    shopify = () => ({ statut: 200, corps: JSON.stringify({ data: { orders: { nodes: [] } } }) });
    assert.equal(await c.gestes.commande('#15432'), null);
    const vus = graphqlVus();
    assert.equal(vus.length, 2);
    for (const r of vus) {
      assert.equal(r.methode, 'POST');
      assert.equal(r.entetes['x-shopify-access-token'], JETON_SHOPIFY);
      assert.ok(!(JSON.parse(r.corps) as { query: string }).query.startsWith('mutation'));
    }
    assert.deepEqual((JSON.parse(vus[1]!.corps) as { variables: unknown }).variables, { recherche: 'name:#15432' });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
const FORMULE = 'nous reconnaissons une erreur de preparation';
const SEPARATEUR = 'Historique de la conversation';
const b64 = (t: string): string => Buffer.from(t, 'utf8').toString('base64url');
const filFuturlog = (de: string, auth: string | null, texte: string) => ({
  id: 'fil1', historyId: '123',
  messages: [{
    id: 'mf1', labelIds: ['INBOX'], internalDate: String(Date.parse('2026-11-13T09:00:00Z')),
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'From', value: `Futurlog <${de}>` }, { name: 'Subject', value: '[Futurlog] Sujet : commande #15400' },
        ...(auth === null ? [] : [{ name: 'Authentication-Results', value: auth }]),
      ],
      body: { data: b64(texte), size: texte.length },
    },
  }],
});
const AUTH = `mx.google.com; dkim=pass header.i=@${DOMAINE_FUTURLOG}; spf=pass smtp.mailfrom=${DOMAINE_FUTURLOG}; dmarc=pass (p=NONE) header.from=${DOMAINE_FUTURLOG}`;
const CORPS = `${MARQUEUR_ZENDESK}\n\n${FORMULE}.\n\n${SEPARATEUR}\nAncien message. Votre demande (106613).\n`;
const REGLAGES = { formules: { erreur_reconnue: [FORMULE] }, separateur: SEPARATEUR } as const;

describe('constat lu dans l\'e-mail de Futurlog : lireFil (Gmail threads.get) puis lireMailFuturlog', () => {
  it('GET sur threads/<id>?format=full avec le jeton Bearer ; l\'en-tête d\'authentification survit au décodage ; constat erreur_reconnue, retenu pour F2 seulement', async () => {
    gmail = () => ({ statut: 200, corps: JSON.stringify(filFuturlog(`support@${DOMAINE_FUTURLOG}`, AUTH, CORPS)) });
    const sources = await sourcesReelles(config());
    const fil = await sources.lireFil('fil1');
    const g = vues.find((r) => r.url.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/threads/fil1'))!;
    assert.equal(g.methode, 'GET');
    assert.equal(g.url, 'https://gmail.googleapis.com/gmail/v1/users/me/threads/fil1?format=full');
    assert.equal(g.entetes.authorization, `Bearer ${JETON_GMAIL}`);
    assert.equal(g.corps, '');
    const lu = lireMailFuturlog(fil.messages[0]!, REGLAGES);
    assert.deepEqual(lu && lu.type === 'lu' ? [lu.ticket, lu.statut, lu.section] : lu, ['106613', 'erreur_reconnue', 'commentaire']);
    assert.ok(lu && lu.type === 'lu');
    assert.equal(statutRetenu(lu, 'F2'), 'erreur_reconnue');
    assert.equal(statutRetenu(lu, 'F7'), 'autre');
  });

  it('sans en-tête d\'authentification : écarté ; autre expéditeur : jamais un mail de Futurlog ; formule seulement dans l\'historique : autre', async () => {
    const sources = await sourcesReelles(config());
    gmail = () => ({ statut: 200, corps: JSON.stringify(filFuturlog(`support@${DOMAINE_FUTURLOG}`, null, CORPS)) });
    assert.deepEqual(lireMailFuturlog((await sources.lireFil('fil1')).messages[0]!, REGLAGES), { type: 'ecarte', raison: 'non_authentifie' });
    gmail = () => ({ statut: 200, corps: JSON.stringify(filFuturlog('quelqu-un@exemple.test', AUTH, CORPS)) });
    assert.equal(lireMailFuturlog((await sources.lireFil('fil1')).messages[0]!, REGLAGES), null);
    gmail = () => ({ statut: 200, corps: JSON.stringify(filFuturlog(`support@${DOMAINE_FUTURLOG}`, AUTH, `${MARQUEUR_ZENDESK}\n\nRien de neuf.\n\n${SEPARATEUR}\n${FORMULE}. (106613)\n`)) });
    const l = lireMailFuturlog((await sources.lireFil('fil1')).messages[0]!, REGLAGES);
    assert.equal(l && l.type === 'lu' ? l.statut : l, 'autre');
  });

  it('réponses d\'erreur de Gmail : 404 (fil introuvable), 500 persistant, 401 : lecture en échec avec code sûr, jamais un fil vide', async () => {
    const sources = await sourcesReelles(config());
    for (const statut of [404, 500, 401]) {
      gmail = () => ({ statut, corps: JSON.stringify({ error: { status: 'NOT_FOUND', message: `texte libre ${JETON_GMAIL}` } }) });
      await assert.rejects(sources.lireFil('fil1'), (e: unknown) => e instanceof Error && (e as { statut?: number }).statut === statut && !e.message.includes(JETON_GMAIL), String(statut));
    }
  });
});

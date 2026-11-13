// Lectures en direct avec un fetch simulé : aucun appel réseau (le fetch global est remplacé par un refus pendant chaque test).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { reessais } from '../../connectors/gmail.ts';
import { reessaisShopify } from '../../connectors/shopify.ts';
import { hacherDemandeur } from '../../store/db.ts';
import {
  FILS_MAX, MARGE_JETON_MS, TROUVES_MAX, borner, lireActiviteClient, lireClientShopify, lireClientsShopify, lireCommandeShopify, lireComptesSegments, lireFicheClient, lireFilBrut,
  lireFils, lireNomsClients, lireSegment, lireVentes, rechercherClientsShopify, viderJetons,
} from './lecture-directe.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';

const MAINTENANT = new Date('2026-11-12T10:00:00Z');
const ENV_SHOPIFY = { SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'id-fictif', SHOPIFY_CLIENT_SECRET: 'secret-fictif', SHOPIFY_API_VERSION: '2026-07' };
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
  viderJetons();
  appelsGlobaux = 0;
  globalThis.fetch = (async () => {
    appelsGlobaux++;
    throw new Error('réseau interdit dans les tests');
  }) as typeof fetch;
  reessaisShopify.max = 0;
  reessais.max = 0;
});
afterEach(() => {
  globalThis.fetch = reseauReel;
});

const commande = (nom: string, email: string, extra: Record<string, unknown> = {}) => ({
  name: nom, email, createdAt: '2026-11-02T09:15:00Z', cancelledAt: null, displayFulfillmentStatus: 'FULFILLED',
  totalRefundedSet: { shopMoney: { amount: '0.0' } }, customer: { id: 'gid://shopify/Customer/4242', firstName: 'Prenom-Test', displayName: 'Prenom-Test Nom-Test', tags: ['pro'], numberOfOrders: '3' },
  shippingAddress: { zip: '99999', company: null }, returns: { nodes: [] }, lineItems: { nodes: [{ name: 'Produit A', quantity: 1, currentQuantity: 1 }], pageInfo: { hasNextPage: false } },
  tags: ['salon'], ...extra,
});

describe('sans variables : indisponible, aucun appel', () => {
  it('Gmail et Shopify rendent non_configure sans toucher au réseau ; une valeur au modèle compte comme absente', async () => {
    const r = await Promise.all([
      lireFils({}, ['f1']),
      lireClientShopify({}, 'e', ['#1'], MAINTENANT),
      lireCommandeShopify({ ...ENV_SHOPIFY, SHOPIFY_CLIENT_SECRET: 'REMPLACER_client_secret' }, '#1'),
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
    assert.deepEqual(r.valeur.client, { id: '4242', nom: 'Prenom-Test Nom-Test', tags: ['pro'], commandes: 3 });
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
    viderJetons(); // le jeton de la lecture précédente est gardé : on veut ici un échange refusé
    const refus = simule([[/oauth/, () => json({ error: 'invalid_client' }, 401)]]);
    assert.deepEqual(await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch: refus.fetch }), { etat: 'indisponible', raison: 'refus', code: 'invalid_client' });
  });
});

describe('lecture bornée', () => {
  it('une réponse lente : indisponible (delai), sans attendre la réponse', async () => {
    const lent = simule([[/oauth/, () => new Promise<Response>(() => {})]]);
    const debut = Date.now();
    assert.deepEqual(await lireCommandeShopify(ENV_SHOPIFY, '#1', { fetch: lent.fetch, delaiMs: 50 }), { etat: 'indisponible', raison: 'delai', code: null });
    assert.ok(Date.now() - debut < 1000);
  });

  it('Futurlog ne se lit plus en direct : aucun import du connecteur (état lu en base, store/etats-futurlog.ts)', () => {
    assert.doesNotMatch(readFileSync(new URL('./lecture-directe.ts', import.meta.url), 'utf8'), /connectors\/futurlog|lireExpeditions/);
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
    assert.deepEqual(await lireFils(ENV_GMAIL, ['f1', 'f2']), { etat: 'indisponible', raison: 'refus', code: 'PERMISSION_DENIED', statut: 403 });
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
    assert.deepEqual(await lireFils(ENV_GMAIL, ['f1']), { etat: 'indisponible', raison: 'refus', code: 'invalid_grant', statut: 400 });
  });
});

describe('borner', () => {
  it('une erreur quelconque : indisponible (erreur), sans code ni message', async () => {
    assert.deepEqual(await borner(async () => { throw new Error('secret dans le message'); }, 100), { etat: 'indisponible', raison: 'erreur', code: null });
  });
});

// ---------- cache des jetons (lot L7b) ----------

describe('cache des jetons d\'accès : un échange par expiration, pas par affichage', () => {
  const oauth = (compte: { n: number }, expires_in: number | undefined = 86399) => (): Response => { compte.n++; return json({ access_token: `jeton-${compte.n}`, ...(expires_in === undefined ? {} : { expires_in }) }); };
  const graphqlOk = (): Response => json({ data: { orders: { nodes: [commande('#15400', 'x@example.test')] } } });

  it('Shopify : trois affichages, un seul échange (avant le cache : trois) ; le jeton gardé est celui de l\'en-tête des appels suivants', async () => {
    const compte = { n: 0 };
    const jetonsVus: string[] = [];
    const { fetch } = simule([[/oauth/, oauth(compte)], [/graphql/, (a) => { jetonsVus.push((a.init.headers as Record<string, string>)['x-shopify-access-token']!); return graphqlOk(); }]]);
    for (let i = 0; i < 3; i++) assert.equal((await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch })).etat, 'ok');
    assert.equal(compte.n, 1);
    assert.deepEqual(jetonsVus, ['jeton-1', 'jeton-1', 'jeton-1']);
  });

  it('Gmail : trois affichages, un seul échange ; une durée absente : pas de cache (un échange par affichage, comme avant)', async () => {
    const compte = { n: 0 };
    const routes: [RegExp, () => Response][] = [
      [/token$/, () => { compte.n++; return json({ access_token: `at-${compte.n}`, expires_in: 3599 }); }],
      [/\/threads\/f1/, () => json({ id: 'f1', historyId: '1', messages: [] })],
    ];
    globalThis.fetch = simule(routes).fetch;
    for (let i = 0; i < 3; i++) assert.equal((await lireFils(ENV_GMAIL, ['f1'])).etat, 'ok');
    assert.equal(compte.n, 1);
    viderJetons();
    compte.n = 0;
    routes[0] = [/token$/, () => { compte.n++; return json({ access_token: `at-${compte.n}` }); }];
    globalThis.fetch = simule(routes).fetch;
    for (let i = 0; i < 3; i++) await lireFils(ENV_GMAIL, ['f1']);
    assert.equal(compte.n, 3);
  });

  it('expiration moins la marge : le jeton est renouvelé, pas avant', async () => {
    const compte = { n: 0 };
    const { fetch } = simule([[/oauth/, oauth(compte, 3600)], [/graphql/, graphqlOk]]);
    let horloge = 1_000_000;
    const o = { fetch, maintenant: () => horloge };
    await lireCommandeShopify(ENV_SHOPIFY, '#15400', o);
    horloge += 3600_000 - MARGE_JETON_MS - 1; // juste avant la marge
    await lireCommandeShopify(ENV_SHOPIFY, '#15400', o);
    assert.equal(compte.n, 1);
    horloge += 2; // dans la marge
    await lireCommandeShopify(ENV_SHOPIFY, '#15400', o);
    assert.equal(compte.n, 2);
  });

  it('deux affichages simultanés : un seul échange', async () => {
    const compte = { n: 0 };
    const { fetch } = simule([[/oauth/, async () => { await new Promise((r) => setTimeout(r, 20)); return oauth(compte)(); }], [/graphql/, graphqlOk]]);
    await Promise.all([lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch }), lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch }), lireFicheClient(ENV_SHOPIFY, '1', { fetch })]);
    assert.equal(compte.n, 1);
  });

  it('refus d\'authentification avec un jeton gardé : le cache est vidé et la lecture rejouée une fois avec un jeton neuf', async () => {
    const compte = { n: 0 };
    let refuser = false;
    const { fetch } = simule([
      [/oauth/, oauth(compte)],
      [/graphql/, (a) => (refuser && (a.init.headers as Record<string, string>)['x-shopify-access-token'] === 'jeton-1' ? json({}, 401) : graphqlOk())],
    ]);
    await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch });
    refuser = true; // jeton-1 révoqué côté Shopify
    const r = await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch });
    assert.equal(r.etat, 'ok');
    assert.equal(compte.n, 2, 'jeton neuf échangé');
    await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch });
    assert.equal(compte.n, 2, 'le jeton neuf est gardé');
  });

  it('refus persistant : indisponible (refus), cache vide, un échange à la lecture suivante ; un échange refusé ne laisse rien en cache', async () => {
    const compte = { n: 0 };
    const { fetch } = simule([[/oauth/, oauth(compte)], [/graphql/, () => json({}, 403)]]);
    assert.deepEqual(await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch }), { etat: 'indisponible', raison: 'refus', code: 'HTTP_403' });
    assert.equal(compte.n, 1, 'jeton neuf refusé : pas de rejeu');
    await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch });
    assert.equal(compte.n, 2, 'rien n\'était gardé');
    // Le jeton refusé n'est pas resté en cache : une lecture qui réussit ensuite échange un jeton neuf.
    viderJetons();
    await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch });
    const apres = { n: 0 };
    const sain = simule([[/oauth/, oauth(apres)], [/graphql/, graphqlOk]]);
    assert.equal((await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch: sain.fetch })).etat, 'ok');
    assert.equal(apres.n, 1, 'le jeton refusé a été vidé : un échange neuf, pas le jeton gardé');
    viderJetons(); // le jeton de la lecture saine ci-dessus est gardé
    const refusEchange = simule([[/oauth/, () => { compte.n++; return json({ error: 'invalid_client' }, 401); }]]);
    await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch: refusEchange.fetch });
    await lireCommandeShopify(ENV_SHOPIFY, '#15400', { fetch: refusEchange.fetch });
    assert.equal(compte.n, 5, 'deux échanges refusés : le second échange est refait, rien de refusé n\'est gardé');
  });

  it('Gmail : un fil refusé (401) avec un jeton gardé vide le cache et rejoue avec un jeton neuf ; une erreur sans rapport (404) ne vide rien', async () => {
    const compte = { n: 0 };
    let revoque = false;
    globalThis.fetch = simule([
      [/token$/, () => { compte.n++; return json({ access_token: `at-${compte.n}`, expires_in: 3599 }); }],
      [/\/threads\/f1/, (a) => (revoque && (a.init.headers as Record<string, string>).authorization === 'Bearer at-1' ? json({ error: { code: 401, status: 'UNAUTHENTICATED' } }, 401) : json({ id: 'f1', historyId: '1', messages: [] }))],
      [/\/threads\/f2/, () => json({ error: { code: 404, status: 'NOT_FOUND' } }, 404)],
    ]).fetch;
    await lireFils(ENV_GMAIL, ['f1']);
    revoque = true;
    assert.equal((await lireFils(ENV_GMAIL, ['f1'])).etat, 'ok');
    assert.equal(compte.n, 2);
    await lireFils(ENV_GMAIL, ['f2']);
    await lireFils(ENV_GMAIL, ['f2']);
    assert.equal(compte.n, 2, '404 : le jeton reste gardé');
  });

  it('ACCESS_DENIED sur un champ (HTTP 200) : refus affiché, mais le jeton gardé n\'est pas vidé (un échange pour trois affichages)', async () => {
    const compte = { n: 0 };
    const { fetch } = simule([[/oauth/, oauth(compte)], [/graphql/, () => json({ errors: [{ message: 'x', extensions: { code: 'ACCESS_DENIED' } }], data: null })]]);
    for (let i = 0; i < 3; i++) assert.deepEqual(await lireClientsShopify(ENV_SHOPIFY, null, { fetch }), { etat: 'indisponible', raison: 'refus', code: 'ACCESS_DENIED' });
    assert.equal(compte.n, 1);
  });

  it('Gmail : un 400 ou un 403 sur un fil ne vide pas le jeton gardé (seul un 401 le met en cause)', async () => {
    const compte = { n: 0 };
    globalThis.fetch = simule([
      [/token$/, () => { compte.n++; return json({ access_token: `at-${compte.n}`, expires_in: 3599 }); }],
      [/\/threads\/f400/, () => json({ error: { code: 400, status: 'INVALID_ARGUMENT' } }, 400)],
      [/\/threads\/f403/, () => json({ error: { code: 403, status: 'PERMISSION_DENIED' } }, 403)],
    ]).fetch;
    for (const id of ['f400', 'f403', 'f400']) assert.equal((await lireFilBrut(ENV_GMAIL, id)).etat, 'indisponible');
    assert.equal(compte.n, 1, 'un seul échange : les erreurs de fil n\'ont pas touché au jeton');
  });

  it('jamais écrit hors de la mémoire : le module n\'écrit ni fichier ni base', () => {
    const source = readFileSync(new URL('./lecture-directe.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /writeFile|appendFile|createWriteStream|node:fs|localStorage|\.insert\(|\.update\(|sql`/);
  });
});

// ---------- clients Shopify (lot L7b) ----------

describe('clients Shopify : liste, fiche, noms, recherche', () => {
  const E1 = 'cliente1@example.test';
  const E2 = 'cliente1.pro@example.test';
  const noeudClient = (id: number, email: string | null, extra: Record<string, unknown> = {}) => ({
    id: `gid://shopify/Customer/${id}`, displayName: `Prenom-${id} Nom-${id}`, defaultEmailAddress: email === null ? null : { emailAddress: email }, defaultPhoneNumber: { phoneNumber: '+33000000042' },
    numberOfOrders: '2', amountSpent: { amount: '80.0', currencyCode: 'EUR' }, tags: ['pro'], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', lastOrder: null, ...extra,
  });
  const oauth = [/oauth/, () => json({ access_token: 'j', expires_in: 3600 })] as [RegExp, () => Response];

  it('liste : un client par ligne, la jointure par empreinte de son adresse ; ni adresse, ni téléphone dans ce que la page reçoit', async () => {
    const { fetch } = simule([oauth, [/graphql/, () => json({ data: { customers: { nodes: [noeudClient(1, 'Cliente1@Example.test'), noeudClient(2, null)], pageInfo: { hasNextPage: true, endCursor: 'cur==' } } } })]]);
    const r = await lireClientsShopify(ENV_SHOPIFY, null, { fetch });
    assert.ok(r.etat === 'ok');
    assert.deepEqual(r.valeur.clients.map((c) => [c.id, c.empreinte]), [['1', hacherDemandeur(E1)], ['2', null]]);
    assert.equal(r.valeur.suivant, 'cur==');
    const rendu = JSON.stringify(r);
    assert.ok(!rendu.includes('@') && !rendu.includes('+33000000042'), 'aucune adresse ni téléphone');
  });

  it('liste : refus, Shopify non configuré, délai : indisponible, jamais un faux', async () => {
    assert.deepEqual(await lireClientsShopify({}, null), { etat: 'indisponible', raison: 'non_configure', code: null });
    const refus = simule([[/oauth/, () => json({ error: 'invalid_client' }, 401)]]);
    assert.deepEqual(await lireClientsShopify(ENV_SHOPIFY, null, { fetch: refus.fetch }), { etat: 'indisponible', raison: 'refus', code: 'invalid_client' });
    const lent = simule([[/oauth/, () => new Promise<Response>(() => {})]]);
    assert.deepEqual(await lireClientsShopify(ENV_SHOPIFY, null, { fetch: lent.fetch, delaiMs: 30 }), { etat: 'indisponible', raison: 'delai', code: null });
  });

  it('fiche : deux adresses d\'un même client (la sienne et celle d\'une commande) donnent deux empreintes ; adresses et téléphone rendus à la page, hors du client affiché', async () => {
    const { fetch } = simule([oauth, [/graphql/, () => json({ data: { customer: { ...noeudClient(1, E1), orders: { nodes: [commande('#15400', E1), commande('#15300', E2)], pageInfo: { hasNextPage: false, endCursor: null } } } } })]]);
    const r = await lireFicheClient(ENV_SHOPIFY, '1', { fetch });
    assert.ok(r.etat === 'ok' && r.valeur !== null);
    const f = r.valeur;
    assert.deepEqual(f.empreintes, [hacherDemandeur(E1), hacherDemandeur(E2)]);
    assert.deepEqual(f.emails, [E1, E2]);
    assert.equal(f.telephone, '+33000000042');
    assert.ok(!JSON.stringify([f.client, f.commandes]).includes('@'), 'ni le client ni les commandes ne portent d\'adresse');
    assert.ok(f.commandes.every((c) => !('email' in c)));
  });

  it('fiche : un client qui compte plus de commandes que Shopify n\'en rend : l\'écart est signalé, jamais un historique donné pour complet', async () => {
    const reponse = (n: string, nodes: unknown[], suite = false) => simule([oauth, [/graphql/, () => json({ data: { customer: { ...noeudClient(1, E1, { numberOfOrders: n }), orders: { nodes, pageInfo: { hasNextPage: suite, endCursor: suite ? 'c==' : null } } } } })]]).fetch;
    const lue = async (fetch: typeof globalThis.fetch) => { viderJetons(); const r = await lireFicheClient(ENV_SHOPIFY, '1', { fetch }); assert.ok(r.etat === 'ok' && r.valeur !== null); return r.valeur; };
    assert.equal((await lue(reponse('12', []))).commandesHorsFenetre, 12, 'douze commandes, aucune lisible');
    assert.equal((await lue(reponse('3', [commande('#15400', E1)]))).commandesHorsFenetre, 2);
    assert.equal((await lue(reponse('1', [commande('#15400', E1)]))).commandesHorsFenetre, 0, 'tout est lu');
    assert.equal((await lue(reponse('30', [commande('#15400', E1)], true))).commandesHorsFenetre, 0, 'plafond de lecture : l\'autre note s\'applique');
  });

  it('fiche : client inconnu → null ; Shopify indisponible → indisponible', async () => {
    const { fetch } = simule([oauth, [/graphql/, () => json({ data: { customer: null } })]]);
    assert.deepEqual(await lireFicheClient(ENV_SHOPIFY, '5', { fetch }), { etat: 'ok', valeur: null });
    assert.deepEqual(await lireFicheClient({}, '5'), { etat: 'indisponible', raison: 'non_configure', code: null });
  });

  it('noms : la commande citée donne le nom seulement si l\'empreinte de son adresse est celle du client ; une commande d\'un autre : pas de nom', async () => {
    const A = hacherDemandeur(E1)!;
    const B = hacherDemandeur('client2@example.test')!;
    const requetes: string[] = [];
    const { fetch } = simule([oauth, [/graphql/, (a) => {
      requetes.push(String((JSON.parse(String(a.init.body)) as { variables: { recherche: string } }).variables.recherche));
      return json({ data: { orders: { nodes: [
        { name: '#15400', email: 'Cliente1@Example.test', customer: { id: 'gid://shopify/Customer/1', displayName: 'Prenom-1 Nom-1' } },
        { name: '#15401', email: 'tiers@example.test', customer: { id: 'gid://shopify/Customer/9', displayName: 'Tiers' } },
      ] } } });
    }]]);
    const r = await lireNomsClients(ENV_SHOPIFY, [{ empreinte: A, numeros: ['#15400'] }, { empreinte: B, numeros: ['#15401', '#15400'] }], { fetch });
    assert.ok(r.etat === 'ok');
    assert.deepEqual(r.valeur, { [A]: { id: '1', nom: 'Prenom-1 Nom-1' } }, 'B cite #15401 mais l\'adresse de cette commande n\'est pas la sienne : pas de nom');
    assert.equal(requetes.length, 1, 'une requête pour toute la page');
    assert.equal(requetes[0], 'name:#15400 OR name:#15401');
    assert.deepEqual(await lireNomsClients(ENV_SHOPIFY, [{ empreinte: A, numeros: [] }], { fetch }), { etat: 'ok', valeur: {} }, 'aucun n° : aucun appel');
  });

  it('noms : un n° cité qui n\'est pas une commande Shopify (« # », « #15400/2 ») est écarté, il ne fait pas tomber la page', async () => {
    const A = hacherDemandeur(E1)!;
    const requetes: string[] = [];
    const { fetch } = simule([oauth, [/graphql/, (a) => {
      requetes.push(String((JSON.parse(String(a.init.body)) as { variables: { recherche: string } }).variables.recherche));
      return json({ data: { orders: { nodes: [{ name: '#15400', email: E1, customer: { id: 'gid://shopify/Customer/1', displayName: 'Prenom-1 Nom-1' } }] } } });
    }]]);
    const r = await lireNomsClients(ENV_SHOPIFY, [{ empreinte: A, numeros: ['#', '#15400/2', '#15400'] }], { fetch });
    assert.deepEqual(r, { etat: 'ok', valeur: { [A]: { id: '1', nom: 'Prenom-1 Nom-1' } } });
    assert.deepEqual(requetes, ['name:#15400']);
    assert.deepEqual(await lireNomsClients(ENV_SHOPIFY, [{ empreinte: A, numeros: ['#'] }], { fetch }), { etat: 'ok', valeur: {} }, 'rien de valide : aucun appel');
    assert.equal(requetes.length, 1);
  });

  it('recherche par nom : la saisie ne part que dans le corps du POST GraphQL ; aucun nom, adresse ni téléphone dans le résultat hors identifiant, nom affiché et compte', async () => {
    const saisie = 'Prenom-1 Nom-1';
    const { fetch, appels } = simule([oauth, [/graphql/, () => json({ data: { customers: { nodes: [noeudClient(1, E1)], pageInfo: { hasNextPage: false } } } })]]);
    const r = await rechercherClientsShopify(ENV_SHOPIFY, saisie, { fetch });
    assert.ok(r.etat === 'ok');
    assert.deepEqual(r.valeur, [{ id: '1', nom: 'Prenom-1 Nom-1', commandes: 2 }]);
    assert.ok(!JSON.stringify(r).includes('@') && !JSON.stringify(r).includes('+33'));
    for (const a of appels) assert.ok(!a.url.includes('Prenom') && !a.url.includes(encodeURIComponent(saisie)) && !a.url.includes('?'), 'aucune saisie dans une URL');
    const graphqlAppel = appels.find((a) => /graphql/.test(a.url))!;
    assert.equal((JSON.parse(String(graphqlAppel.init.body)) as { variables: { recherche: string } }).variables.recherche, 'Prenom-1 Nom-1');
  });

  it('recherche par adresse, téléphone : champ visé, résultat sans la saisie ; dix chiffres sans « # » = téléphone, « #15400 » = commande', async () => {
    const vus: string[] = [];
    const { fetch } = simule([oauth, [/graphql/, (a) => {
      const c = JSON.parse(String(a.init.body)) as { query: string; variables: { recherche: string } };
      vus.push(`${/customers\(/.test(c.query) ? 'clients' : 'commandes'}:${c.variables.recherche}`);
      return /customers\(/.test(c.query)
        ? json({ data: { customers: { nodes: [noeudClient(1, E1)], pageInfo: { hasNextPage: false } } } })
        : json({ data: { orders: { nodes: [{ name: '#15400', email: E1, customer: { id: 'gid://shopify/Customer/1', displayName: 'Prenom-1 Nom-1' } }] } } });
    }]]);
    const parAdresse = await rechercherClientsShopify(ENV_SHOPIFY, 'Cliente1@Example.test', { fetch });
    const parTel = await rechercherClientsShopify(ENV_SHOPIFY, '0612345678', { fetch });
    const parNumero = await rechercherClientsShopify(ENV_SHOPIFY, '#15400', { fetch });
    assert.deepEqual(vus, ['clients:email:"cliente1@example.test"', 'clients:phone:"0612345678"', 'commandes:name:#15400']);
    for (const r of [parAdresse, parTel, parNumero]) assert.ok(r.etat === 'ok' && !JSON.stringify(r).includes('@') && !JSON.stringify(r).includes('0612345678'));
    assert.deepEqual(parNumero, { etat: 'ok', valeur: [{ id: '1', nom: 'Prenom-1 Nom-1', commandes: null }] });
  });

  it(`recherche : saisie vide ou sans caractère de recherche : aucun appel ; au plus ${TROUVES_MAX} résultats ; Shopify non configuré : non_configure`, async () => {
    const { fetch, appels } = simule([oauth, [/graphql/, () => json({ data: { customers: { nodes: Array.from({ length: 25 }, (_, i) => noeudClient(i + 1, null)), pageInfo: { hasNextPage: true } } } })]]);
    assert.deepEqual(await rechercherClientsShopify(ENV_SHOPIFY, '  *:" ', { fetch }), { etat: 'ok', valeur: [] });
    assert.equal(appels.length, 0);
    const r = await rechercherClientsShopify(ENV_SHOPIFY, 'dupont', { fetch });
    assert.ok(r.etat === 'ok' && r.valeur.length === TROUVES_MAX);
    assert.deepEqual(await rechercherClientsShopify({}, 'dupont'), { etat: 'indisponible', raison: 'non_configure', code: null });
  });
});

// ---------- CRM business (lot L17) ----------

describe('CRM business : segments, compteurs, fiche enrichie, ventes', () => {
  const oauth = [/oauth/, () => json({ access_token: 'j', expires_in: 3600 })] as [RegExp, () => Response];
  const corps = (a: Appel) => JSON.parse(String(a.init.body)) as { query: string; variables: Record<string, unknown> };
  const op = (a: Appel) => /query (\w+)/.exec(corps(a).query)?.[1];
  const membre = (id: number, n: string, montant: string) => ({ node: { id: `gid://shopify/CustomerSegmentMember/${id}`, numberOfOrders: n, amountSpent: { amount: montant, currencyCode: 'EUR' }, lastOrderId: null } });
  const fiche = (id: number, email: string) => ({
    id: `gid://shopify/Customer/${id}`, displayName: `Prenom-${id} Nom-${id}`, defaultEmailAddress: { emailAddress: email }, numberOfOrders: '9', amountSpent: { amount: '1.0', currencyCode: 'EUR' },
    tags: [], createdAt: '2025-01-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', lastOrder: { name: '#15400', createdAt: '2026-11-02T09:15:00Z' },
  });

  it('segment : variables envoyées (ShopifyQL composé, sortKey, sens, curseur) ; ordre du segment gardé ; chiffres du segment ; nom et empreinte de la fiche ; aucune adresse rendue', async () => {
    const { fetch, appels } = simule([oauth, [/graphql/, (a) => {
      if (op(a) === 'MembresDuSegment') return json({ data: { customerSegmentMembers: { totalCount: 1177, edges: [membre(2, '5', '600.00'), membre(1, '3', '90.30'), membre(3, '4', '10.00')], pageInfo: { hasNextPage: true, endCursor: 'suite==' } } } });
      return json({ data: { nodes: [fiche(1, 'Cliente1@Example.test'), fiche(2, 'deux@example.test'), null] } });
    }]]);
    const r = await lireSegment(ENV_SHOPIFY, { segment: 'fideles', filtres: { derniere: 'moins_90j' }, tri: 'depense', inverse: false, apres: 'avant==' }, { fetch });
    assert.ok(r.etat === 'ok');
    const gql = appels.filter((a) => /graphql/.test(a.url));
    assert.deepEqual(gql.map(op), ['MembresDuSegment', 'ClientsParIdentifiant']);
    assert.deepEqual(corps(gql[0]!).variables, { requete: 'number_of_orders >= 3 AND last_order_date >= -365d AND last_order_date >= -90d', tri: 'amount_spent', inverse: false, apres: 'avant==', taille: 25 });
    assert.deepEqual(corps(gql[1]!).variables, { ids: ['gid://shopify/Customer/2', 'gid://shopify/Customer/1', 'gid://shopify/Customer/3'] });
    assert.deepEqual([r.valeur.total, r.valeur.suivant], [1177, 'suite==']);
    assert.deepEqual(r.valeur.lignes.map((l) => [l.id, l.nom, l.commandes, l.depense?.montant, l.panier]), [
      ['2', 'Prenom-2 Nom-2', 5, '600.00', 12000], ['1', 'Prenom-1 Nom-1', 3, '90.30', 3010], ['3', null, 4, '10.00', 250],
    ]);
    assert.equal(r.valeur.lignes[1]!.empreinte, hacherDemandeur('cliente1@example.test'));
    assert.ok(!JSON.stringify(r).includes('@'), 'aucune adresse dans ce que la page reçoit');
  });

  it('segment : segment vide, aucune seconde requête ; refus, non configuré : indisponible', async () => {
    const { fetch, appels } = simule([oauth, [/graphql/, () => json({ data: { customerSegmentMembers: { totalCount: 0, edges: [], pageInfo: { hasNextPage: false, endCursor: null } } } })]]);
    const r = await lireSegment(ENV_SHOPIFY, { segment: 'pros', tri: 'commandes', inverse: true }, { fetch });
    assert.deepEqual(r, { etat: 'ok', valeur: { total: 0, suivant: null, lignes: [] } });
    assert.equal(appels.filter((a) => /graphql/.test(a.url)).length, 1);
    assert.deepEqual(await lireSegment({}, { segment: 'pros', tri: 'commandes', inverse: true }), { etat: 'indisponible', raison: 'non_configure', code: null });
    viderJetons();
    const refus = simule([[/oauth/, () => json({ error: 'invalid_client' }, 401)]]);
    assert.deepEqual(await lireSegment(ENV_SHOPIFY, { segment: 'pros', tri: 'commandes', inverse: true }, { fetch: refus.fetch }), { etat: 'indisponible', raison: 'refus', code: 'invalid_client' });
  });

  it('compteurs : un par segment ; une condition refusée par Shopify donne « inconnu » pour ce segment seul, jamais 0 ; tous refusés : indisponible', async () => {
    const vus: unknown[] = [];
    const { fetch } = simule([oauth, [/graphql/, (a) => {
      const q = corps(a).variables.requete as string;
      vus.push(q);
      if (q.startsWith('first_order_date')) return json({ errors: [{ message: 'x', extensions: { code: 'INVALID_SEGMENT' } }] });
      return json({ data: { customerSegmentMembers: { totalCount: q.length } } });
    }]]);
    const r = await lireComptesSegments(ENV_SHOPIFY, ['acheteurs', 'nouveaux', 'fideles'], { fetch });
    assert.deepEqual(r, { etat: 'ok', valeur: { acheteurs: 'number_of_orders >= 1'.length, nouveaux: null, fideles: 'number_of_orders >= 3 AND last_order_date >= -365d'.length } });
    assert.equal(vus.length, 3);
    viderJetons();
    const tous = simule([oauth, [/graphql/, () => json({ errors: [{ message: 'x', extensions: { code: 'INVALID_SEGMENT' } }] })]]);
    assert.deepEqual(await lireComptesSegments(ENV_SHOPIFY, ['acheteurs', 'nouveaux'], { fetch: tous.fetch }), { etat: 'indisponible', raison: 'erreur', code: 'INVALID_SEGMENT' });
  });

  it('fiche enrichie : RFM, commandes légères, ventes calculées sans les annulées ; client inconnu : null', async () => {
    const legere = (name: string, createdAt: string, amount: string, cancelledAt: string | null = null) => ({ name, createdAt, cancelledAt, totalPriceSet: { shopMoney: { amount, currencyCode: 'EUR' } } });
    const { fetch, appels } = simule([oauth, [/graphql/, () => json({ data: { customer: { id: 'gid://shopify/Customer/7', statistics: { rfmGroup: 'AT_RISK', predictedSpendTier: 'MEDIUM' }, orders: {
      nodes: [legere('#3', '2026-11-10T00:00:00Z', '30.00'), legere('#2', '2026-10-01T00:00:00Z', '500.00', '2026-10-02T00:00:00Z'), legere('#1', '2026-09-01T00:00:00Z', '70.00')], pageInfo: { hasNextPage: false } } } } })]]);
    const r = await lireActiviteClient(ENV_SHOPIFY, '7', { fetch });
    assert.ok(r.etat === 'ok' && r.valeur !== null);
    assert.deepEqual([r.valeur.rfm, r.valeur.palier, r.valeur.partiel, r.valeur.commandes.length], ['AT_RISK', 'MEDIUM', false, 3]);
    assert.deepEqual(r.valeur.ventes, { commandes: 2, annulees: 1, total: 10000, devise: 'EUR', panier: 5000 });
    assert.equal(op(appels.find((a) => /graphql/.test(a.url))!), 'HistoriqueClient');
    const inconnu = simule([oauth, [/graphql/, () => json({ data: { customer: null } })]]);
    assert.deepEqual(await lireActiviteClient(ENV_SHOPIFY, '8', { fetch: inconnu.fetch }), { etat: 'ok', valeur: null });
  });

  it('ventes de 30 jours : depuis maintenant − 30 j ; somme de toutes les pages ; borne de temps atteinte : la somme lue, marquée partielle, avant le délai de la page', async () => {
    const page = (i: number, suite: boolean) => json({ data: { orders: { nodes: [{ name: `#${i}`, createdAt: '2026-11-01T00:00:00Z', cancelledAt: null, totalPriceSet: { shopMoney: { amount: '10.50', currencyCode: 'EUR' } } }], pageInfo: { hasNextPage: suite, endCursor: suite ? `c${i}` : null } } } });
    let n = 0;
    const complet = simule([oauth, [/graphql/, () => page(++n, n < 3)]]);
    const r = await lireVentes(ENV_SHOPIFY, MAINTENANT, { fetch: complet.fetch });
    assert.ok(r.etat === 'ok');
    assert.deepEqual([r.valeur.commandes, r.valeur.total, r.valeur.panier, r.valeur.partiel, r.valeur.jours], [3, 3150, 1050, false, 30]);
    assert.equal(corps(complet.appels.find((a) => /graphql/.test(a.url))!).variables.recherche, 'created_at:>=2026-10-13T10:00:00Z');
    viderJetons();
    let m = 0;
    const lent = simule([oauth, [/graphql/, async () => { await new Promise((ok) => setTimeout(ok, 40)); return page(++m, true); }]]);
    const debut = Date.now();
    const p = await lireVentes(ENV_SHOPIFY, MAINTENANT, { fetch: lent.fetch, budgetMs: 100, delaiMs: 2_000 });
    assert.ok(p.etat === 'ok', 'partielle, pas indisponible');
    assert.equal(p.valeur.partiel, true);
    assert.ok(p.valeur.commandes >= 1 && p.valeur.commandes <= 4, String(p.valeur.commandes));
    assert.ok(Date.now() - debut < 1_000);
  });
});

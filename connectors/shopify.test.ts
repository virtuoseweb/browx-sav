import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  commandeParNom,
  commandesDuClient,
  decoderCommande,
  ErreurAuthShopify,
  ErreurShopify,
  FENETRE_JOURS,
  ficheDeCommande,
  obtenirJeton,
  reessaisShopify,
  type ConfigShopify,
} from './shopify.ts';

// Valeurs fictives : aucune donnée réelle.
const SECRET = 'secret-fictif-5c4b3a';
const JETON = 'jeton-fictif-1a2b3c';
const EMAIL = 'cliente.fictive@exemple.test';

interface Appel {
  url: string;
  init: RequestInit;
}

const json = (corps: unknown, statut = 200, entetes: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json', ...entetes } });

function fauxFetch(reponses: Array<Response | Error>): { fetch: typeof fetch; appels: Appel[] } {
  const appels: Appel[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), init: init ?? {} });
    const r = reponses[Math.min(appels.length - 1, reponses.length - 1)]!;
    if (r instanceof Error) throw r;
    return r.clone();
  }) as typeof fetch;
  return { fetch: f, appels };
}

const config = (f: typeof fetch): ConfigShopify => ({
  handle: 'boutique-fictive',
  clientId: 'client-fictif',
  clientSecret: SECRET,
  version: '2026-07',
  fetch: f,
});

const noeud = (extra: Record<string, unknown> = {}) => ({
  name: '#15400',
  email: 'Cliente.Fictive@Exemple.test',
  createdAt: '2026-11-02T09:15:00Z',
  cancelledAt: null,
  displayFulfillmentStatus: 'UNFULFILLED',
  totalRefundedSet: { shopMoney: { amount: '0.0' } },
  customer: { firstName: 'Prenom-Test' },
  shippingAddress: { zip: '99999', company: 'Societe Fictive' },
  returns: { nodes: [] },
  lineItems: {
    nodes: [
      { name: 'Produit A - 50', quantity: 1, currentQuantity: 1 },
      { name: 'Produit B', quantity: 2, currentQuantity: 2 },
    ],
    pageInfo: { hasNextPage: false },
  },
  ...extra,
});

const reponseOrders = (nodes: unknown[], pageInfo?: unknown) => json({ data: { orders: { nodes, ...(pageInfo ? { pageInfo } : {}) } } });

const corpsGraphql = (a: Appel) => JSON.parse(String(a.init.body)) as { query: string; variables: Record<string, string | null> };

beforeEach(() => {
  reessaisShopify.attenteBaseMs = 0;
  reessaisShopify.max = 2;
});

describe('jeton client_credentials', () => {
  it('POST formulaire sur /admin/oauth/access_token, sans scope, rend jeton, échéance et portées', async () => {
    const { fetch, appels } = fauxFetch([json({ access_token: JETON, scope: 'read_orders,write_returns', expires_in: 86399 })]);
    const t = await obtenirJeton(config(fetch), 1_000_000);
    assert.deepEqual(t, { jeton: JETON, expireLe: 1_000_000 + 86_399_000, portees: ['read_orders', 'write_returns'] });
    assert.equal(appels.length, 1);
    const { url, init } = appels[0]!;
    assert.equal(url, 'https://boutique-fictive.myshopify.com/admin/oauth/access_token');
    assert.equal(init.method, 'POST');
    const corps = new URLSearchParams(String(init.body));
    assert.deepEqual([...corps.keys()].sort(), ['client_id', 'client_secret', 'grant_type']);
    assert.equal(corps.get('grant_type'), 'client_credentials');
    assert.equal(corps.get('client_secret'), SECRET);
    assert.ok(!url.includes(SECRET));
  });

  it('durée absente : une heure par prudence', async () => {
    const { fetch } = fauxFetch([json({ access_token: JETON })]);
    const t = await obtenirJeton(config(fetch), 0);
    assert.equal(t.expireLe, 3_600_000);
    assert.deepEqual(t.portees, []);
  });

  it('secret refusé : erreur d\'authentification, sans réessai ni secret dans le message', async () => {
    const { fetch, appels } = fauxFetch([json({ error: 'invalid_client', error_description: `texte libre ${SECRET}` }, 400)]);
    await assert.rejects(obtenirJeton(config(fetch)), (e: ErreurShopify) => {
      assert.ok(e instanceof ErreurAuthShopify);
      assert.equal(e.code, 'invalid_client');
      assert.ok(!e.message.includes(SECRET) && !e.message.includes('texte libre'));
      return true;
    });
    assert.equal(appels.length, 1);
  });

  it('réponse sans jeton ou HTTP 500 persistant : erreur ; 500 puis succès : réessai', async () => {
    await assert.rejects(obtenirJeton(config(fauxFetch([json({ scope: 'x' })]).fetch)), (e: ErreurShopify) => e instanceof ErreurShopify && !(e instanceof ErreurAuthShopify));
    const ko = fauxFetch([json({}, 500)]);
    await assert.rejects(obtenirJeton(config(ko.fetch)), (e: ErreurShopify) => e.statut === 500);
    assert.equal(ko.appels.length, reessaisShopify.max + 1);
    const ok = fauxFetch([json({}, 503, { 'retry-after': '0' }), json({ access_token: JETON, expires_in: 10 })]);
    assert.equal((await obtenirJeton(config(ok.fetch), 0)).jeton, JETON);
  });

  it('identifiant de boutique invalide : erreur avant tout appel', async () => {
    const { fetch, appels } = fauxFetch([json({})]);
    await assert.rejects(obtenirJeton({ ...config(fetch), handle: 'x.evil.test/' }), (e: ErreurShopify) => e.code === 'config_invalide');
    assert.equal(appels.length, 0);
  });
});

describe('commande par nom', () => {
  it('requête GraphQL POST avec jeton en en-tête et nom en variable ; décode la commande', async () => {
    const { fetch, appels } = fauxFetch([reponseOrders([noeud()])]);
    const c = await commandeParNom(config(fetch), JETON, '15400');
    assert.deepEqual(c, {
      numero: '#15400',
      email: 'cliente.fictive@exemple.test',
      creeeLe: '2026-11-02T09:15:00Z',
      annuleeLe: null,
      statutExpedition: 'UNFULFILLED',
      remboursement: false,
      articleRembourse: false,
      statutsRetours: [],
      codePostal: '99999',
      raisonSociale: 'Societe Fictive',
      prenom: 'Prenom-Test',
      lignes: ['Produit A - 50', 'Produit B'],
    });
    const { url, init } = appels[0]!;
    assert.equal(url, 'https://boutique-fictive.myshopify.com/admin/api/2026-07/graphql.json');
    assert.equal(init.method, 'POST');
    assert.equal((init.headers as Record<string, string>)['x-shopify-access-token'], JETON);
    assert.ok(!url.includes(JETON));
    const corps = corpsGraphql(appels[0]!);
    assert.match(corps.query, /^\s*query\b/);
    assert.equal(corps.variables.recherche, 'name:#15400');
  });

  it('égalité stricte du nom : un résultat voisin n\'est pas la commande', async () => {
    const { fetch } = fauxFetch([reponseOrders([noeud({ name: '#154001' }), noeud({ name: '#15400-A' })])]);
    assert.equal(await commandeParNom(config(fetch), JETON, '#15400'), null);
    const ok = fauxFetch([reponseOrders([noeud({ name: '#154001' }), noeud()])]);
    assert.equal((await commandeParNom(config(ok.fetch), JETON, '#15400'))?.numero, '#15400');
    assert.equal(await commandeParNom(config(fauxFetch([reponseOrders([])]).fetch), JETON, '#15400'), null);
  });

  it('nom hostile : refusé avant tout appel', async () => {
    const { fetch, appels } = fauxFetch([reponseOrders([])]);
    for (const nom of ['', '#', '15400 OR name:*', 'x"y', '15400\nemail:a@b.c', 'a'.repeat(40)]) {
      await assert.rejects(commandeParNom(config(fetch), JETON, nom), (e: ErreurShopify) => e.code === 'argument_invalide');
    }
    assert.equal(appels.length, 0);
  });
});

describe('commandes d\'un client', () => {
  const maintenant = new Date('2026-11-10T12:00:00Z');

  it('recherche sur l\'e-mail et la fenêtre de 60 jours ; écarte les commandes d\'un autre e-mail', async () => {
    const autre = noeud({ name: '#15401', email: 'autre.fictif@exemple.test' });
    const { fetch, appels } = fauxFetch([reponseOrders([noeud(), autre], { hasNextPage: false, endCursor: null })]);
    const liste = await commandesDuClient(config(fetch), JETON, ` ${EMAIL.toUpperCase()} `, maintenant);
    assert.deepEqual(liste.map((c) => c.numero), ['#15400']);
    assert.equal(FENETRE_JOURS, 60);
    const corps = corpsGraphql(appels[0]!);
    assert.match(corps.query, /^\s*query\b/);
    assert.equal(corps.variables.recherche, `email:${EMAIL} created_at:>=2026-09-11T12:00:00Z`);
    assert.equal(corps.variables.apres, null);
  });

  it('pagine avec le curseur', async () => {
    const { fetch, appels } = fauxFetch([
      reponseOrders([noeud({ name: '#15400' })], { hasNextPage: true, endCursor: 'curseur-1' }),
      reponseOrders([noeud({ name: '#15399' })], { hasNextPage: false, endCursor: null }),
    ]);
    const liste = await commandesDuClient(config(fetch), JETON, EMAIL, maintenant);
    assert.deepEqual(liste.map((c) => c.numero), ['#15400', '#15399']);
    assert.equal(corpsGraphql(appels[1]!).variables.apres, 'curseur-1');
  });

  it('historique sans fin : lecture partielle, jamais une liste tronquée', async () => {
    const { fetch } = fauxFetch([reponseOrders([noeud()], { hasNextPage: true, endCursor: 'c' })]);
    await assert.rejects(commandesDuClient(config(fetch), JETON, EMAIL, maintenant), (e: ErreurShopify) => e.code === 'lecture_partielle');
  });

  it('adresse hostile : refusée avant tout appel', async () => {
    const { fetch, appels } = fauxFetch([reponseOrders([])]);
    for (const adresse of ['', 'sans-arobase', 'a@b.c OR email:*', 'a"b@c.d', 'a b@c.d', 'a@b.c created_at:>2000', 'a*@b.c']) {
      await assert.rejects(commandesDuClient(config(fetch), JETON, adresse, maintenant), (e: ErreurShopify) => e.code === 'argument_invalide');
    }
    await assert.rejects(commandesDuClient(config(fetch), JETON, EMAIL, new Date('x')), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.equal(appels.length, 0);
  });
});

describe('décodage', () => {
  it('annulation, remboursement, retours, article retiré, champs nuls', () => {
    const c = decoderCommande(
      noeud({
        cancelledAt: '2026-11-03T10:00:00Z',
        displayFulfillmentStatus: 'ON_HOLD',
        totalRefundedSet: { shopMoney: { amount: '12.50' } },
        returns: { nodes: [{ status: 'OPEN' }, { status: 'CANCELED' }] },
        customer: null,
        email: null,
        shippingAddress: { zip: null, company: '  ' },
        lineItems: { nodes: [{ name: 'Produit A - 50', quantity: 2, currentQuantity: 1 }], pageInfo: { hasNextPage: false } },
      }),
    );
    assert.equal(c.annuleeLe, '2026-11-03T10:00:00Z');
    assert.equal(c.statutExpedition, 'ON_HOLD');
    assert.equal(c.remboursement, true);
    assert.equal(c.articleRembourse, true);
    assert.deepEqual(c.statutsRetours, ['OPEN', 'CANCELED']);
    assert.deepEqual([c.email, c.prenom, c.codePostal, c.raisonSociale], [null, null, null, null]);
    const sans = decoderCommande(noeud({ shippingAddress: null }));
    assert.deepEqual([sans.codePostal, sans.raisonSociale], [null, null]);
  });

  it('plus de 50 lignes : lignes non lues (null)', () => {
    const c = decoderCommande(noeud({ lineItems: { nodes: [{ name: 'A', quantity: 1, currentQuantity: 1 }], pageInfo: { hasNextPage: true } } }));
    assert.equal(c.lignes, null);
  });

  it('champ non nul manquant ou forme inconnue : erreur, jamais de valeur par défaut', () => {
    const sans = (cle: string) => {
      const n = noeud() as Record<string, unknown>;
      delete n[cle];
      return n;
    };
    for (const mauvais of [null, 'x', sans('name'), sans('createdAt'), sans('displayFulfillmentStatus'), sans('totalRefundedSet'), sans('lineItems'), sans('returns'), noeud({ name: '' }), noeud({ lineItems: { nodes: [{ name: 'A' }] } })]) {
      assert.throws(() => decoderCommande(mauvais), (e: ErreurShopify) => e instanceof ErreurShopify && e.code === 'forme_inattendue');
    }
  });
});

describe('erreurs GraphQL et HTTP', () => {
  it('« errors » avec données partielles : la lecture échoue', async () => {
    const partielle = json({ data: { orders: { nodes: [noeud({ customer: null })] } }, errors: [{ message: `texte libre ${JETON}`, extensions: { code: 'SOMETHING_ELSE' } }] });
    await assert.rejects(commandeParNom(config(fauxFetch([partielle]).fetch), JETON, '#15400'), (e: ErreurShopify) => {
      assert.ok(e instanceof ErreurShopify && !(e instanceof ErreurAuthShopify));
      assert.equal(e.code, 'SOMETHING_ELSE');
      assert.ok(!e.message.includes('texte libre') && !e.message.includes(JETON));
      return true;
    });
    await assert.rejects(commandeParNom(config(fauxFetch([json({ data: {}, errors: 'x' })]).fetch), JETON, '#15400'), (e: ErreurShopify) => e.code === 'erreur_graphql');
  });

  it('ACCESS_DENIED, HTTP 401 et 403 : erreur d\'authentification, sans réessai', async () => {
    const denied = fauxFetch([json({ errors: [{ extensions: { code: 'ACCESS_DENIED' } }] })]);
    await assert.rejects(commandeParNom(config(denied.fetch), JETON, '#15400'), (e: ErreurShopify) => e instanceof ErreurAuthShopify && e.code === 'ACCESS_DENIED');
    assert.equal(denied.appels.length, 1);
    for (const statut of [401, 403]) {
      const f = fauxFetch([json({ errors: 'Invalid API key or access token' }, statut)]);
      await assert.rejects(commandeParNom(config(f.fetch), JETON, '#15400'), (e: ErreurShopify) => e instanceof ErreurAuthShopify && e.statut === statut);
      assert.equal(f.appels.length, 1);
    }
  });

  it('THROTTLED puis succès : réessai ; THROTTLED persistant : erreur après les réessais', async () => {
    const throttled = () => json({ errors: [{ extensions: { code: 'THROTTLED' } }] });
    const ok = fauxFetch([throttled(), reponseOrders([noeud()])]);
    assert.equal((await commandeParNom(config(ok.fetch), JETON, '#15400'))?.numero, '#15400');
    assert.equal(ok.appels.length, 2);
    const ko = fauxFetch([throttled()]);
    await assert.rejects(commandeParNom(config(ko.fetch), JETON, '#15400'), (e: ErreurShopify) => e.code === 'THROTTLED');
    assert.equal(ko.appels.length, reessaisShopify.max + 1);
  });

  it('429 et 5xx réessayés, erreur réseau puis succès, 400 sans réessai', async () => {
    const f = fauxFetch([json({}, 429, { 'retry-after': '0' }), json({}, 502), new Error('coupé'), reponseOrders([])]);
    reessaisShopify.max = 5;
    assert.equal(await commandeParNom(config(f.fetch), JETON, '#15400'), null);
    assert.equal(f.appels.length, 4);
    const b = fauxFetch([json({}, 400)]);
    await assert.rejects(commandeParNom(config(b.fetch), JETON, '#15400'), (e: ErreurShopify) => e.statut === 400 && e.code === 'HTTP_400');
    assert.equal(b.appels.length, 1);
  });

  it('corps sans « data » ou illisible : erreur de forme ; version d\'API invalide : erreur de configuration', async () => {
    await assert.rejects(commandeParNom(config(fauxFetch([json({})]).fetch), JETON, '#15400'), (e: ErreurShopify) => e.code === 'forme_inattendue');
    await assert.rejects(commandeParNom(config(fauxFetch([new Response('<html>')]).fetch), JETON, '#15400'), (e: ErreurShopify) => e.code === 'forme_inattendue');
    await assert.rejects(commandeParNom({ ...config(fauxFetch([json({})]).fetch), version: '../x' }, JETON, '#15400'), (e: ErreurShopify) => e.code === 'config_invalide');
  });
});

describe('lecture seule par construction', () => {
  const source = readFileSync(new URL('./shopify.ts', import.meta.url), 'utf8');

  it('le source ne contient jamais le mot « mutation », quelle que soit la casse', () => {
    assert.ok(!/mutation/i.test(source));
  });
  it('deux chemins seulement : l\'échange du jeton et graphql.json', () => {
    assert.deepEqual([...source.matchAll(/'(\/admin\/[^'`]*)'|`(\/admin\/[^`]*)`/g)].map((m) => m[1] ?? m[2]), ['/admin/oauth/access_token', '/admin/api/${config.version}/graphql.json']);
  });
  it('seule méthode d\'envoi : POST ; aucun autre verbe', () => {
    assert.deepEqual([...new Set([...source.matchAll(/method:\s*'([A-Z]+)'/g)].map((m) => m[1]))], ['POST']);
  });
  it('tout document GraphQL du source commence par « query »', () => {
    const documents = [...source.matchAll(/const REQUETE_\w+ = `([^`]*)`/g)].map((m) => m[1]!);
    assert.equal(documents.length, 3); // commande par nom, commandes du client, fiche de l'application
    for (const d of documents) assert.match(d, /^query\s/);
  });
});

describe('fiche de commande (application) : commande, tags et client Shopify, lecture seule', () => {
  it('une requête « query » par le nom, nom revérifié ; tags de la commande, nom affiché, tags et nombre de commandes du client', async () => {
    const { fetch, appels } = fauxFetch([reponseOrders([
      noeud({ name: '#154001' }),
      noeud({ tags: ['pro', ' ', 'VIP'], customer: { firstName: 'Prenom-Test', displayName: 'Prenom-Test Nom-Test', tags: ['grossiste'], numberOfOrders: '12' } }),
    ])]);
    const f = await ficheDeCommande(config(fetch), JETON, '#15400');
    assert.equal(appels.length, 1);
    const corps = corpsGraphql(appels[0]!);
    assert.match(corps.query, /^\s*query\b/);
    assert.match(corps.query, /customer \{ displayName tags numberOfOrders \}/);
    assert.deepEqual(corps.variables, { recherche: 'name:#15400' });
    assert.equal(appels[0]!.init.headers && (appels[0]!.init.headers as Record<string, string>)['x-shopify-access-token'], JETON);
    assert.equal(f!.commande.numero, '#15400');
    assert.equal(f!.commande.statutExpedition, 'UNFULFILLED');
    assert.deepEqual(f!.tags, ['pro', 'VIP']);
    assert.deepEqual(f!.client, { nom: 'Prenom-Test Nom-Test', tags: ['grossiste'], commandes: 12 });
  });

  it('sans client ni tags : client null, tags vides ; aucun nom exact : null', async () => {
    const sans = await ficheDeCommande(config(fauxFetch([reponseOrders([noeud({ customer: null })])]).fetch), JETON, '15400');
    assert.deepEqual([sans!.tags, sans!.client], [[], null]);
    assert.equal(await ficheDeCommande(config(fauxFetch([reponseOrders([noeud({ name: '#154001' })])]).fetch), JETON, '15400'), null);
  });

  it('un n° qui n\'a pas la forme d\'un n° : refusé avant tout appel ; un refus d\'accès : ErreurAuthShopify', async () => {
    const { fetch, appels } = fauxFetch([reponseOrders([])]);
    await assert.rejects(ficheDeCommande(config(fetch), JETON, '15400 OR name:*'), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.equal(appels.length, 0);
    const refus = fauxFetch([json({ errors: [{ message: 'x', extensions: { code: 'ACCESS_DENIED' } }] })]);
    await assert.rejects(ficheDeCommande(config(refus.fetch), JETON, '15400'), (e: ErreurShopify) => e instanceof ErreurAuthShopify);
  });
});

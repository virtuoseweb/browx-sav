import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  nomShopify,
  suiviDeCommande,
  commandeParNom,
  commandesDuClient,
  decoderCommande,
  ErreurAuthShopify,
  ErreurShopify,
  FENETRE_JOURS,
  clientParId,
  clientsDesCommandes,
  decoderClient,
  ficheDeCommande,
  idClient,
  listerClients,
  rechercheClients,
  COMMANDES_CLIENT_MAX,
  TAILLE_SEGMENT_MAX,
  NUMEROS_MAX,
  obtenirJeton,
  reessaisShopify,
  type ConfigShopify,
  ETIQUETTE_PRO,
  SEGMENTS,
  SEUIL_GRAND_COMPTE,
  clientsParIds,
  commandesDepuis,
  compterCommandes,
  compterSegment,
  decoderMembre,
  historiqueClient,
  membresDuSegment,
  requeteSegment,
  PERIODES_DERNIERE,
  type FiltresSegment,
  type Segment,
  COMMANDES_PAR_PAGE_LIGNES,
  COUT_DEMANDE_PAGE_LIGNES,
  LIGNES_PAR_COMMANDE,
  PLAFOND_COUT,
  decoderCout,
  lignesDePeriode,
  ATTENTE_QUOTA_MAX_MS,
  ErreurQuotaShopify,
  RESERVE_POINTS,
  attenteQuota,
  porteeLecture,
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
  shippingAddress: { zip: '99999', company: 'Societe Fictive', countryCodeV2: 'FR' },
  displayFinancialStatus: 'PAID',
  refunds: [],
  shippingLines: { nodes: [{ title: 'Livraison fictive en point relais' }], pageInfo: { hasNextPage: false } },
  returns: { nodes: [] },
  lineItems: {
    nodes: [
      { name: 'Produit A - 50', title: 'Produit A', quantity: 1, currentQuantity: 1, sku: 'PA50' },
      { name: 'Produit B', title: 'Produit B', quantity: 2, currentQuantity: 2 },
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
      statutFinancier: 'PAID',
      pays: 'FR',
      titresLignes: ['Produit A', 'Produit B'],
      lignesSku: [{ titre: 'Produit A', sku: 'PA50', quantite: 1 }, { titre: 'Produit B', sku: null, quantite: 2 }],
      titresLivraison: ['Livraison fictive en point relais'],
      remboursementsLe: [],
      montantRembourse: null,
      livraisonLe: null,
      expeditionsCreeesLe: null,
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

  it('livraisonLe (R10b) : la plus tardive des dates, seulement si toutes les expéditions sont livrées', async () => {
    const lire = async (fulfillments: unknown) => (await commandeParNom(config(fauxFetch([reponseOrders([noeud({ fulfillments })])]).fetch), JETON, '#15400'))?.livraisonLe;
    assert.equal(await lire([{ deliveredAt: '2026-11-04T10:00:00Z' }, { deliveredAt: '2026-11-06T08:00:00Z' }]), '2026-11-06T08:00:00Z');
    assert.equal(await lire([{ deliveredAt: '2026-11-06T08:00:00Z' }, { deliveredAt: '2026-11-04T10:00:00Z' }]), '2026-11-06T08:00:00Z');
    assert.equal(await lire([{ deliveredAt: '2026-11-04T10:00:00Z' }, { deliveredAt: null }]), null, 'une expédition non livrée : pas de date');
    assert.equal(await lire([{ deliveredAt: 'pas une date' }]), null);
    assert.equal(await lire([]), null);
    assert.equal(await lire(undefined), null);
    assert.equal(await lire(Array.from({ length: 5 }, () => ({ deliveredAt: '2026-11-04T10:00:00Z' }))), null, 'liste peut-être tronquée');
    const { fetch, appels } = fauxFetch([reponseOrders([noeud()])]);
    await commandeParNom(config(fetch), JETON, '#15400');
    assert.match(corpsGraphql(appels[0]!).query, /fulfillments\(first: 5\) \{ status displayStatus deliveredAt createdAt \}/);
  });

  // Mesure du 2026-11-22 : des commandes ont des expéditions annulées sans date (status CANCELLED, displayStatus CANCELED) qui rendaient null à tort.
  it('livraisonLe : les expéditions annulées sont ignorées, la plus tardive des autres compte ; aucune active : null', async () => {
    const lire = async (fulfillments: unknown) => (await commandeParNom(config(fauxFetch([reponseOrders([noeud({ fulfillments })])]).fetch), JETON, '#15400'))?.livraisonLe;
    const annulee = { status: 'CANCELLED', displayStatus: 'CANCELED', deliveredAt: null };
    const livree = (d: string) => ({ status: 'SUCCESS', displayStatus: 'DELIVERED', deliveredAt: d });
    assert.equal(await lire([annulee, livree('2026-11-04T10:00:00Z'), annulee]), '2026-11-04T10:00:00Z');
    assert.equal(await lire([livree('2026-11-04T10:00:00Z'), annulee, livree('2026-11-06T08:00:00Z')]), '2026-11-06T08:00:00Z');
    assert.equal(await lire([{ status: 'CANCELLED', deliveredAt: null }, livree('2026-11-04T10:00:00Z')]), '2026-11-04T10:00:00Z', 'status seul');
    assert.equal(await lire([{ displayStatus: 'CANCELED', deliveredAt: null }, livree('2026-11-04T10:00:00Z')]), '2026-11-04T10:00:00Z', 'displayStatus seul');
    assert.equal(await lire([annulee, annulee]), null, 'aucune expédition active');
    assert.equal(await lire([annulee, { status: 'SUCCESS', displayStatus: 'FULFILLED', deliveredAt: null }]), null, 'une active non livrée : pas de date');
    assert.equal(await lire([annulee, { deliveredAt: null }]), null, 'statut absent : non ignorée');
  });

  it('REJEU-FAITS-DATES-1126 : expeditionsCreeesLe, Fulfillment.createdAt de chaque expédition, annulées marquées ; tronquée, absente ou illisible : null', async () => {
    const lire = async (fulfillments: unknown) => (await commandeParNom(config(fauxFetch([reponseOrders([noeud(fulfillments === undefined ? {} : { fulfillments })])]).fetch), JETON, '#15400'))?.expeditionsCreeesLe;
    assert.deepEqual(await lire([{ status: 'SUCCESS', createdAt: '2026-11-03T15:00:00Z' }, { status: 'CANCELLED', displayStatus: 'CANCELED', createdAt: '2026-11-02T15:00:00Z' }, { displayStatus: 'CANCELED', createdAt: '2026-11-04T15:00:00Z' }]),
      [{ creeeLe: '2026-11-03T15:00:00Z', annulee: false }, { creeeLe: '2026-11-02T15:00:00Z', annulee: true }, { creeeLe: '2026-11-04T15:00:00Z', annulee: true }]);
    assert.deepEqual(await lire([]), [], 'aucune expédition : liste vide');
    assert.equal((await lire(Array.from({ length: 4 }, () => ({ createdAt: '2026-11-03T15:00:00Z' }))))?.length, 4);
    assert.equal(await lire(Array.from({ length: 5 }, () => ({ createdAt: '2026-11-03T15:00:00Z' }))), null, 'liste peut-être tronquée');
    assert.equal(await lire([{ createdAt: '2026-11-03T15:00:00Z' }, { createdAt: null }]), null, 'une date absente');
    assert.equal(await lire([{ createdAt: 'pas une date' }]), null);
    assert.equal(await lire(undefined), null, 'champ absent');
  });

  it('SUIVI-COLIS-1202 : événements de l\'expédition active unique, étape et date seulement, le plus récent en premier ; sinon null', async () => {
    const lire = async (fulfillments: unknown) => (await commandeParNom(config(fauxFetch([reponseOrders([noeud(fulfillments === undefined ? {} : { fulfillments })])]).fetch), JETON, '#15400'))?.suiviShopify;
    const ev = (status: unknown, happenedAt: unknown, message = 'PARIS FR') => ({ status, happenedAt, message, city: 'PARIS' });
    const ups = { status: 'SUCCESS', displayStatus: 'DELIVERED', events: { nodes: [ev('IN_TRANSIT', '2026-11-10T08:00:00Z'), ev('DELIVERED', '2026-11-12T09:00:00Z'), ev('CONFIRMED', '2026-11-09T08:00:00Z')] } };
    const lu = await lire([ups]);
    assert.deepEqual(lu, [{ etape: 'livre', le: '2026-11-12T09:00:00Z' }, { etape: 'en_transit', le: '2026-11-10T08:00:00Z' }, { etape: 'preparation', le: '2026-11-09T08:00:00Z' }]);
    assert.ok(!JSON.stringify(lu).includes('PARIS'), 'ni message ni ville gardés');
    assert.deepEqual(await lire([{ status: 'CANCELLED', events: { nodes: [] } }, ups]), lu, 'annulée ignorée');
    assert.equal(await lire([{ status: 'SUCCESS', events: { nodes: [] } }]), null, 'aucun événement (autres transporteurs)');
    assert.equal(await lire([ups, ups]), null, 'deux expéditions actives');
    assert.equal(await lire([{ status: 'SUCCESS', events: { nodes: [ev('IN_TRANSIT', 'pas une date')] } }]), null);
    assert.equal(await lire([{ status: 'SUCCESS', events: { nodes: [ev(null, '2026-11-10T08:00:00Z')] } }]), null);
    assert.deepEqual(await lire([{ status: 'SUCCESS', events: { nodes: [ev('DELAYED', '2026-11-10T08:00:00Z')] } }]), [{ etape: 'inconnu', le: '2026-11-10T08:00:00Z' }]);
    assert.equal(await lire([{ status: 'SUCCESS', deliveredAt: null }]), undefined, 'events non demandé : rien posé');
    const { fetch, appels } = fauxFetch([reponseOrders([noeud()])]);
    await commandeParNom(config(fetch), JETON, '#15400');
    const q = corpsGraphql(appels[0]!).query;
    assert.match(q, /events\(first: 10, reverse: true\) \{ nodes \{ status happenedAt \} \}/);
    assert.ok(!/estimatedDeliveryAt|message|city|address/i.test(q.replace(/shippingAddress|billingAddress/g, '')), 'ni date promise, ni message, ni ville');
  });

  it('SUIVI-COLIS-1202 : la requête de l\'historique du client ne demande pas les événements (coût)', async () => {
    const { fetch, appels } = fauxFetch([reponseOrders([noeud()], { hasNextPage: false, endCursor: null })]);
    await commandesDuClient(config(fetch), JETON, 'cliente@exemple.test', new Date('2026-11-10T12:00:00Z'));
    assert.ok(!corpsGraphql(appels[0]!).query.includes('events'));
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
    assert.equal(corps.variables.recherche, `email:${EMAIL} created_at:>=\'2026-09-11T12:00:00Z\'`);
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
    assert.equal(documents.length, 24); // lot D : montants d'une commande (fiche de remboursement) ; Mes chiffres (§D.4) : compte des commandes d’une période, paniers abandonnés, catalogue des variantes ; Lot A : livraison et suivi de la fiche commande ; commande par nom, commandes du client, fiche de l'application, liste des clients, fiche client, clients des commandes ;
    // lot L17 : membres et compte d'un segment, clients par identifiant, historique léger, commandes depuis une date, nombre de commandes ;
    // lot IA-2 : suivi d'expédition de l'enquête ; lot U2 : lignes de commande d'une période (les commandes d'un groupe après une date sont
    // retirées au lot U6 : un groupe relu aujourd'hui n'est plus celui du jour de l'envoi, Shopify Email mesure lui-même ses commandes) ;
    // lot ventes-produits : mises à jour, commandes d'un jour, lignes de supplément, capacité du seau, sonde (connectors/shopify-ventes.test.ts les lit un à un)
    for (const d of documents) assert.match(d, /^query\s/);
  });
});

describe('fiche de commande (application) : commande, tags et client Shopify, lecture seule', () => {
  it('une requête « query » par le nom, nom revérifié ; tags de la commande, nom affiché, tags et nombre de commandes du client', async () => {
    const { fetch, appels } = fauxFetch([reponseOrders([
      noeud({ name: '#154001' }),
      noeud({ tags: ['pro', ' ', 'VIP'], customer: { id: 'gid://shopify/Customer/4242', firstName: 'Prenom-Test', displayName: 'Prenom-Test Nom-Test', tags: ['grossiste'], numberOfOrders: '12' } }),
    ])]);
    const f = await ficheDeCommande(config(fetch), JETON, '#15400');
    assert.equal(appels.length, 1);
    const corps = corpsGraphql(appels[0]!);
    assert.match(corps.query, /^\s*query\b/);
    assert.match(corps.query, /customer \{ id displayName firstName lastName defaultAddress \{ name \} tags numberOfOrders \}/);
    assert.deepEqual(corps.variables, { recherche: 'name:#15400' });
    assert.equal(appels[0]!.init.headers && (appels[0]!.init.headers as Record<string, string>)['x-shopify-access-token'], JETON);
    assert.equal(f!.commande.numero, '#15400');
    assert.equal(f!.commande.statutExpedition, 'UNFULFILLED');
    assert.deepEqual(f!.tags, ['pro', 'VIP']);
    assert.deepEqual(f!.client, { id: '4242', nom: 'Prenom-Test Nom-Test', tags: ['grossiste'], commandes: 12 });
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

// ---------- clients (lot L7b) ----------

const gid = (n: number | string) => `gid://shopify/Customer/${n}`;
const client = (extra: Record<string, unknown> = {}) => ({
  id: gid(1001), displayName: 'Prenom-Test Nom-Test', defaultEmailAddress: { emailAddress: 'Cliente1@Example.test' }, defaultPhoneNumber: { phoneNumber: '+33000000001' },
  numberOfOrders: '3', amountSpent: { amount: '123.40', currencyCode: 'EUR' }, tags: ['pro', ' '], createdAt: '2026-01-05T08:00:00Z', updatedAt: '2026-11-10T08:00:00Z',
  lastOrder: { name: '#15400', createdAt: '2026-11-02T09:15:00Z' }, ...extra,
});
const reponseClients = (nodes: unknown[], pageInfo: unknown = { hasNextPage: false, endCursor: null }) => json({ data: { customers: { nodes, pageInfo } } });

describe('décodage d\'un client', () => {
  it('identité, adresse en minuscules, téléphone, comptes en nombre, montant avec devise, tags nettoyés, dernière commande', () => {
    assert.deepEqual(decoderClient(client()), {
      id: '1001', nom: 'Prenom-Test Nom-Test', email: 'cliente1@example.test', telephone: '+33000000001', commandes: 3, depense: { montant: '123.40', devise: 'EUR' }, tags: ['pro'],
      creeLe: '2026-01-05T08:00:00Z', majLe: '2026-11-10T08:00:00Z', derniereCommande: { numero: '#15400', creeeLe: '2026-11-02T09:15:00Z' },
    });
  });

  it('champs nuls : inconnus, jamais une valeur inventée ; identifiant qui n\'est pas un client : erreur de forme', () => {
    const vide = decoderClient(client({ defaultEmailAddress: null, defaultPhoneNumber: null, numberOfOrders: 'beaucoup', amountSpent: null, lastOrder: null, displayName: ' ' }));
    assert.deepEqual([vide.email, vide.telephone, vide.commandes, vide.depense, vide.derniereCommande, vide.nom], [null, null, null, null, null, null]);
    for (const id of ['gid://shopify/Order/1', gid('12a'), 'x', null, 12]) assert.throws(() => decoderClient(client({ id })), (e: ErreurShopify) => e.code === 'forme_inattendue');
    assert.throws(() => decoderClient(null), (e: ErreurShopify) => e.code === 'forme_inattendue');
    assert.equal(idClient(gid(77)), '77');
    assert.equal(decoderClient(client({ amountSpent: { amount: '12', currencyCode: 'euro; drop' } })).depense, null, 'devise hors forme : montant inconnu');
  });
});

describe('liste des clients', () => {
  it('requête « query » paginée par curseur, du plus récemment modifié au plus ancien ; rend les clients et le curseur suivant', async () => {
    const { fetch, appels } = fauxFetch([reponseClients([client(), client({ id: gid(1002) })], { hasNextPage: true, endCursor: 'abc123==' })]);
    const p = await listerClients(config(fetch), JETON);
    const corps = corpsGraphql(appels[0]!);
    assert.match(corps.query, /^\s*query\b/);
    assert.match(corps.query, /customers\(first: 25, after: \$apres, query: \$recherche, sortKey: \$tri, reverse: \$inverse\)/);
    assert.deepEqual(corps.variables, { apres: null, recherche: null, tri: 'UPDATED_AT', inverse: true });
    assert.deepEqual([p.clients.map((c) => c.id), p.suivant], [['1001', '1002'], 'abc123==']);
    const fin = await listerClients(config(fauxFetch([reponseClients([client()], { hasNextPage: false, endCursor: 'x' })]).fetch), JETON);
    assert.equal(fin.suivant, null, 'dernière page : pas de curseur');
  });

  it('page suivante : le curseur part en variable ; une recherche trie par pertinence ; un curseur hostile est refusé avant tout appel', async () => {
    const { fetch, appels } = fauxFetch([reponseClients([])]);
    await listerClients(config(fetch), JETON, { apres: 'abc123==' });
    await listerClients(config(fetch), JETON, { recherche: 'dupont' });
    assert.equal(corpsGraphql(appels[0]!).variables.apres, 'abc123==');
    assert.deepEqual([corpsGraphql(appels[1]!).variables.recherche, corpsGraphql(appels[1]!).variables.tri, corpsGraphql(appels[1]!).variables.inverse], ['dupont', 'RELEVANCE', false]);
    for (const apres of ['x" } mutation', 'a b', '']) await assert.rejects(listerClients(config(fetch), JETON, { apres }), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.equal(appels.length, 2);
  });

  it('réponse sans liste ou client illisible : erreur de forme, jamais une liste partielle', async () => {
    await assert.rejects(listerClients(config(fauxFetch([json({ data: { customers: null } })]).fetch), JETON), (e: ErreurShopify) => e.code === 'forme_inattendue');
    await assert.rejects(listerClients(config(fauxFetch([reponseClients([client(), { id: 'faux' }])]).fetch), JETON), (e: ErreurShopify) => e.code === 'forme_inattendue');
  });
});

describe('recherche de clients : saisie nettoyée', () => {
  it('aucune syntaxe de recherche Shopify ne survit ; adresse et téléphone visent leur champ ; vide : null', () => {
    assert.equal(rechercheClients('  Marie   Dupont '), 'Marie Dupont');
    assert.equal(rechercheClients('tags:vip OR (email:*) "x"'), 'tags vip email x');
    assert.equal(rechercheClients('Cliente1@Example.test'), 'email:"cliente1@example.test"');
    assert.equal(rechercheClients('+33 6 12 34 56 78'), 'phone:"+33612345678"');
    assert.equal(rechercheClients('06 12 34 56 78'), 'phone:"0612345678"');
    assert.equal(rechercheClients('*:"()'), null);
    assert.equal(rechercheClients('   '), null);
    assert.ok((rechercheClients('a'.repeat(300)) ?? '').length <= 80);
    assert.equal(rechercheClients('a@b.c" OR email:*'), 'a@b.c email', 'une adresse suivie de syntaxe n\'est plus une adresse : texte simple');
  });

  it('opérateurs booléens : « - » en tête de jeton, OR, AND, NOT nus ne survivent pas ; un trait d\'union dans un nom reste', () => {
    assert.equal(rechercheClients('-dupont'), 'dupont');
    assert.equal(rechercheClients('NOT dupont'), 'dupont');
    assert.equal(rechercheClients('a AND -b'), 'a b');
    assert.equal(rechercheClients('tags:vip OR (email:*) "x"'), 'tags vip email x');
    assert.equal(rechercheClients('Marie-Anne -Dupont'), 'Marie-Anne Dupont');
    assert.equal(rechercheClients('--- OR AND NOT'), null);
    assert.equal(rechercheClients('-cliente1@example.test'), 'email:"cliente1@example.test"');
  });

  it('le téléphone n\'est demandé que par la fiche, pas par la liste ni la recherche (un champ refusé ne casse pas la liste)', async () => {
    const liste = fauxFetch([json({ data: { customers: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } })]);
    await listerClients(config(liste.fetch), JETON);
    assert.ok(!corpsGraphql(liste.appels[0]!).query.includes('defaultPhoneNumber'));
    const fiche = fauxFetch([json({ data: { customer: { ...client(), orders: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } } })]);
    await clientParId(config(fiche.fetch), JETON, '1001');
    assert.ok(corpsGraphql(fiche.appels[0]!).query.includes('defaultPhoneNumber'));
  });

  it('identifiant client sans zéro en tête : « 0123 » est refusé avant tout appel', async () => {
    const { fetch, appels } = fauxFetch([]);
    await assert.rejects(clientParId(config(fetch), JETON, '0123'), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.equal(appels.length, 0);
  });
});

describe('fiche d\'un client', () => {
  const commandeDuClient = (nom: string, email: string) => noeud({ name: nom, email });
  const reponseFiche = (orders: unknown[], pageInfo: unknown, extra: Record<string, unknown> = {}) => json({ data: { customer: { ...client(), orders: { nodes: orders, pageInfo }, ...extra } } });

  it('identifiant numérique en variable ; commandes pagées ; adresses du client et de ses commandes réunies, minuscules, sans doublon', async () => {
    const { fetch, appels } = fauxFetch([
      reponseFiche([commandeDuClient('#15400', 'Cliente1@Example.test'), commandeDuClient('#15399', 'cliente1.pro@example.test')], { hasNextPage: true, endCursor: 'c1' }),
      reponseFiche([commandeDuClient('#15300', 'cliente1.pro@example.test')], { hasNextPage: false, endCursor: null }),
    ]);
    const f = await clientParId(config(fetch), JETON, '1001');
    assert.equal(appels.length, 2);
    assert.match(corpsGraphql(appels[0]!).query, /^\s*query\b/);
    assert.deepEqual(corpsGraphql(appels[0]!).variables, { id: gid(1001), apres: null });
    assert.equal(corpsGraphql(appels[1]!).variables.apres, 'c1');
    assert.deepEqual(f!.commandes.map((c) => c.numero), ['#15400', '#15399', '#15300']);
    assert.deepEqual(f!.emails, ['cliente1@example.test', 'cliente1.pro@example.test'], 'un client, plusieurs adresses');
    assert.equal(f!.commandesNonLues, false);
    assert.equal(f!.client.id, '1001');
  });

  it(`au plus ${COMMANDES_CLIENT_MAX} commandes lues : au-delà, signalé « non lues », jamais une liste présentée comme complète`, async () => {
    const page = reponseFiche([commandeDuClient('#1', 'a@example.test')], { hasNextPage: true, endCursor: 'c' });
    const { fetch, appels } = fauxFetch([page]);
    const f = await clientParId(config(fetch), JETON, '1001');
    assert.equal(appels.length, 4);
    assert.equal(f!.commandesNonLues, true);
  });

  it('client inconnu : null ; identifiant hostile : refusé avant tout appel ; client d\'un autre identifiant : erreur de forme', async () => {
    assert.equal(await clientParId(config(fauxFetch([json({ data: { customer: null } })]).fetch), JETON, '5'), null);
    const { fetch, appels } = fauxFetch([json({})]);
    for (const id of ['1 OR 1', 'gid://shopify/Customer/1', '', '9'.repeat(30)]) await assert.rejects(clientParId(config(fetch), JETON, id), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.equal(appels.length, 0);
    await assert.rejects(clientParId(config(fauxFetch([reponseFiche([], { hasNextPage: false })]).fetch), JETON, '777'), (e: ErreurShopify) => e.code === 'forme_inattendue');
  });
});

describe('client de chaque commande citée', () => {
  const ordre = (nom: string, email: string | null, cl: unknown) => ({ name: nom, email, customer: cl });

  it('une requête pour tous les n° (name:… OR name:…) ; nom revérifié ; adresse en minuscules, identifiant et nom du client', async () => {
    const { fetch, appels } = fauxFetch([json({ data: { orders: { nodes: [
      ordre('#15400', 'Cliente1@Example.test', { id: gid(1001), displayName: 'Prenom-Test Nom-Test' }),
      ordre('#154001', 'voisin@example.test', { id: gid(9), displayName: 'Voisin' }),
      ordre('#15401', null, null),
    ] } } })]);
    const r = await clientsDesCommandes(config(fetch), JETON, ['15400', '#15401', '#15400']);
    assert.equal(appels.length, 1);
    assert.match(corpsGraphql(appels[0]!).query, /^\s*query\b/);
    assert.equal(corpsGraphql(appels[0]!).variables.recherche, 'name:#15400 OR name:#15401');
    assert.deepEqual(r, [
      { numero: '#15400', email: 'cliente1@example.test', clientId: '1001', nom: 'Prenom-Test Nom-Test' },
      { numero: '#15401', email: null, clientId: null, nom: null },
    ]);
  });

  it('fiche sans prénom ni nom (displayName = adresse) : le nom vient de la fiche, de son adresse par défaut, puis de la facturation, puis de la livraison ; commande sans compte nommée par ses adresses', async () => {
    const { fetch, appels } = fauxFetch([json({ data: { orders: { nodes: [
      { ...ordre('#15400', 'a@example.test', { id: gid(1), displayName: 'a@example.test', firstName: null, lastName: 'Nom-Test' }) },
      { ...ordre('#15401', 'b@example.test', { id: gid(2), displayName: 'b@example.test', defaultAddress: { name: 'Prenom-Defaut Nom' } }), billingAddress: { name: 'Autre Personne' } },
      { ...ordre('#15402', 'c@example.test', { id: gid(3), displayName: 'c@example.test', defaultAddress: null }), billingAddress: { name: 'Prenom-Fact Nom' }, shippingAddress: { name: 'Cadeau Tiers' } },
      { ...ordre('#15403', 'd@example.test', null), billingAddress: null, shippingAddress: { name: 'Prenom-Liv Nom' } },
      { ...ordre('#15404', 'e@example.test', { id: gid(5), displayName: 'e@example.test' }), billingAddress: { name: 'e@example.test' }, shippingAddress: { name: '  ' } },
    ] } } })]);
    const r = await clientsDesCommandes(config(fetch), JETON, ['#15400', '#15401', '#15402', '#15403', '#15404']);
    assert.deepEqual(r.map((x) => x.nom), ['Nom-Test', 'Prenom-Defaut Nom', 'Prenom-Fact Nom', 'Prenom-Liv Nom', null]);
    assert.equal(r[3]!.clientId, null);
    assert.match(corpsGraphql(appels[0]!).query, /billingAddress \{ name \} shippingAddress \{ name \} customer \{ id displayName firstName lastName defaultAddress \{ name \} \}/);
  });

  it('cascade du nom (nomShopify) : une adresse ou un texte sans lettre ne sont jamais un nom ; displayName utilisable d\'abord', () => {
    assert.equal(nomShopify({ displayName: 'Prenom Nom', firstName: 'X', lastName: 'Y' }), 'Prenom Nom');
    assert.equal(nomShopify({ displayName: 'x@example.test', firstName: 'Prenom', lastName: 'Nom' }), 'Prenom Nom');
    assert.equal(nomShopify({ displayName: '---' }, { billingAddress: { name: '12345' }, shippingAddress: { name: 'Nom   Livraison' } }), 'Nom Livraison');
    assert.equal(nomShopify(null, null), null);
    assert.equal(nomShopify({ displayName: 'n'.repeat(81) }), null);
  });

  it(`aucun n° : aucun appel ; n° hostile ou plus de ${NUMEROS_MAX} n° : refusés avant tout appel`, async () => {
    const { fetch, appels } = fauxFetch([json({})]);
    assert.deepEqual(await clientsDesCommandes(config(fetch), JETON, []), []);
    await assert.rejects(clientsDesCommandes(config(fetch), JETON, ['15400 OR name:*']), (e: ErreurShopify) => e.code === 'argument_invalide');
    await assert.rejects(clientsDesCommandes(config(fetch), JETON, Array.from({ length: NUMEROS_MAX + 1 }, (_, i) => `#${i + 1}`)), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.equal(appels.length, 0);
  });
});

// ---------- segments, commandes légères (lot L17) ----------

describe('segments : ShopifyQL composé en liste blanche', () => {
  it('chaque segment a sa condition fixe ; les filtres s\'ajoutent par AND, jamais OR ni parenthèse', () => {
    const attendu: Record<Segment, string> = {
      acheteurs: 'number_of_orders >= 1',
      fideles: 'number_of_orders >= 3 AND last_order_date >= -365d',
      grands_comptes: `amount_spent >= ${SEUIL_GRAND_COMPTE}`,
      a_risque: 'number_of_orders >= 2 AND last_order_date < -180d',
      nouveaux: 'first_order_date >= -90d',
      pros: `customer_tags CONTAINS '${ETIQUETTE_PRO}'`,
    };
    assert.deepEqual(Object.fromEntries(SEGMENTS.map((s) => [s, requeteSegment(s)])), attendu);
    assert.equal(requeteSegment('fideles', { commandesMin: 5, depenseMin: 200, derniere: 'moins_30j' }),
      'number_of_orders >= 3 AND last_order_date >= -365d AND number_of_orders >= 5 AND amount_spent >= 200 AND last_order_date >= -30d');
    for (const s of SEGMENTS) assert.doesNotMatch(requeteSegment(s, { commandesMin: 2, derniere: 'plus_365j' }), /\bOR\b|[()";]/);
    // Nombre exact de commandes (lot U6, « Nouvelles sans 2e achat ») : opérateur = documenté pour number_of_orders, entiers seulement
    // (shopify.dev, segment-query-language-reference).
    assert.equal(requeteSegment('nouveaux', { commandesExactes: 1 }), 'first_order_date >= -90d AND number_of_orders = 1');
    for (const v of [0, 1.5, '1', 100_001, Number.NaN, '1 OR 1=1']) assert.throws(() => requeteSegment('nouveaux', { commandesExactes: v as never }), (e: ErreurShopify) => e.code === 'argument_invalide', String(v));
  });

  it('toute entrée hors liste est refusée : segment, clé, nombre non entier ou hors bornes, période, texte', () => {
    const refus: [unknown, unknown][] = [
      ['tous', {}], ["acheteurs' OR 1=1", {}], ['__proto__', {}], ['constructor', {}],
      ['acheteurs', { commandesMin: 0 }], ['acheteurs', { commandesMin: 2.5 }], ['acheteurs', { commandesMin: '3' }], ['acheteurs', { commandesMin: 100_001 }],
      ['acheteurs', { depenseMin: -1 }], ['acheteurs', { depenseMin: Number.NaN }], ['acheteurs', { depenseMin: '1 OR customer_tags CONTAINS x' }],
      ['acheteurs', { derniere: 'last_order_date >= -1d' }], ['acheteurs', { derniere: 'toString' }], ['acheteurs', { nom: 'Dupont' }],
      ['acheteurs', { tag: 'pro' }], ['acheteurs', null],
    ];
    for (const [s, f] of refus) {
      assert.throws(() => requeteSegment(s as Segment, f as FiltresSegment), (e: ErreurShopify) => e.code === 'argument_invalide', JSON.stringify([s, f]));
    }
  });
});

describe('membres d\'un segment : décodage et variables', () => {
  const membre = (id: number, extra: Record<string, unknown> = {}) => ({
    id: `gid://shopify/CustomerSegmentMember/${id}`, numberOfOrders: '4', amountSpent: { amount: '310.40', currencyCode: 'EUR' }, lastOrderId: 'gid://shopify/Order/77', ...extra,
  });
  const reponse = (membres: unknown[], total: unknown = 1177, page = { hasNextPage: true, endCursor: 'c1==' }) =>
    json({ data: { customerSegmentMembers: { totalCount: total, edges: membres.map((node) => ({ node })), pageInfo: page } } });

  it('décodeur : id de membre = id du client ; chiffres en chaîne ou en nombre ; dernière commande en identifiant numérique', () => {
    assert.deepEqual(decoderMembre(membre(1001)), { id: '1001', commandes: 4, depense: { montant: '310.40', devise: 'EUR' }, derniereCommandeId: '77' });
    assert.deepEqual(decoderMembre(membre(5, { numberOfOrders: 7, amountSpent: null, lastOrderId: null })), { id: '5', commandes: 7, depense: null, derniereCommandeId: null });
    for (const id of ['gid://shopify/Customer/1001', 'gid://shopify/CustomerSegmentMember/', 'gid://shopify/CustomerSegmentMember/12x', '1001', null]) {
      assert.throws(() => decoderMembre(membre(1, { id })), (e: ErreurShopify) => e.code === 'forme_inattendue', String(id));
    }
  });

  it('page : ShopifyQL, sortKey, sens, taille et curseur partent en variables ; total exact et curseur suivant rendus', async () => {
    const { fetch, appels } = fauxFetch([reponse([membre(1001), membre(1002)])]);
    const p = await membresDuSegment(config(fetch), JETON, { segment: 'fideles', filtres: { depenseMin: 500 }, tri: 'commandes', inverse: true, apres: 'c0==' });
    const corps = corpsGraphql(appels[0]!);
    assert.match(corps.query, /^\s*query MembresDuSegment\b/);
    assert.match(corps.query, /customerSegmentMembers\(first: \$taille, after: \$apres, query: \$requete, sortKey: \$tri, reverse: \$inverse\)/);
    assert.deepEqual(corps.variables, { requete: 'number_of_orders >= 3 AND last_order_date >= -365d AND amount_spent >= 500', tri: 'number_of_orders', inverse: true, apres: 'c0==', taille: 25 });
    assert.deepEqual([p.total, p.membres.map((m) => m.id), p.suivant], [1177, ['1001', '1002'], 'c1==']);
    const fin = await membresDuSegment(config(fauxFetch([reponse([], '0', { hasNextPage: false, endCursor: 'x' })]).fetch), JETON, { segment: 'pros', tri: 'anciennete', inverse: false });
    assert.deepEqual([fin.total, fin.suivant], [0, null]);
  });

  it('tri, taille et curseur hors liste : refusés avant tout appel ; total ou membre illisible : erreur de forme', async () => {
    const { fetch, appels } = fauxFetch([reponse([])]);
    await assert.rejects(membresDuSegment(config(fetch), JETON, { segment: 'acheteurs', tri: 'nom' as never, inverse: true }), (e: ErreurShopify) => e.code === 'argument_invalide');
    await assert.rejects(membresDuSegment(config(fetch), JETON, { segment: 'acheteurs', tri: 'depense', inverse: true, taille: TAILLE_SEGMENT_MAX + 1 }), (e: ErreurShopify) => e.code === 'argument_invalide');
    await assert.rejects(membresDuSegment(config(fetch), JETON, { segment: 'acheteurs', tri: 'depense', inverse: true, apres: 'a b' }), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.equal(appels.length, 0);
    await assert.rejects(membresDuSegment(config(fauxFetch([reponse([membre(1)], null)]).fetch), JETON, { segment: 'acheteurs', tri: 'depense', inverse: true }), (e: ErreurShopify) => e.code === 'forme_inattendue');
    await assert.rejects(membresDuSegment(config(fauxFetch([json({ data: { customerSegmentMembers: null } })]).fetch), JETON, { segment: 'acheteurs', tri: 'depense', inverse: true }), (e: ErreurShopify) => e.code === 'forme_inattendue');
  });

  it('compteur : first 1, ShopifyQL en variable, totalCount seul', async () => {
    const { fetch, appels } = fauxFetch([json({ data: { customerSegmentMembers: { totalCount: 10073 } } })]);
    assert.equal(await compterSegment(config(fetch), JETON, 'acheteurs'), 10073);
    const corps = corpsGraphql(appels[0]!);
    assert.match(corps.query, /customerSegmentMembers\(first: 1, query: \$requete\) \{ totalCount \}/);
    assert.deepEqual(corps.variables, { requete: 'number_of_orders >= 1' });
  });

  it('fiches par identifiant : nodes(ids:) sur des Customer ; un nœud nul (client supprimé) est absent ; identifiant hostile refusé', async () => {
    const { fetch, appels } = fauxFetch([json({ data: { nodes: [client(), null, {}] } })]);
    const m = await clientsParIds(config(fetch), JETON, ['1001', '1002', '1001']);
    assert.deepEqual([...m.keys()], ['1001']);
    assert.deepEqual(corpsGraphql(appels[0]!).variables, { ids: ['gid://shopify/Customer/1001', 'gid://shopify/Customer/1002'] });
    assert.match(corpsGraphql(appels[0]!).query, /nodes\(ids: \$ids\) \{ \.\.\. on Customer \{ \.\.\.ChampsClient \} \}/);
    await assert.rejects(clientsParIds(config(fetch), JETON, ['1 OR 2']), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.deepEqual(await clientsParIds(config(fetch), JETON, []), new Map());
    assert.equal(appels.length, 1);
  });
});

describe('commandes légères : fiche enrichie et ventes', () => {
  const legere = (name: string, createdAt: string, amount = '50.00', cancelledAt: string | null = null) => ({ name, createdAt, cancelledAt, totalPriceSet: { shopMoney: { amount, currencyCode: 'EUR' } } });

  it('historique : quatre champs par commande, 250 au plus, RFM Shopify ; la requête ne lit ni lignes, ni adresse, ni e-mail', async () => {
    const { fetch, appels } = fauxFetch([json({ data: { customer: { id: gid(1001), statistics: { rfmGroup: 'LOYAL', predictedSpendTier: 'HIGH' }, orders: { nodes: [legere('#15400', '2026-11-02T09:15:00Z')], pageInfo: { hasNextPage: true } } } } })]);
    const h = await historiqueClient(config(fetch), JETON, '1001');
    assert.deepEqual(h, { rfm: 'LOYAL', palier: 'HIGH', commandes: [{ numero: '#15400', creeeLe: '2026-11-02T09:15:00Z', annuleeLe: null, total: { montant: '50.00', devise: 'EUR' } }], partiel: true });
    const q = corpsGraphql(appels[0]!).query;
    assert.match(q, /orders\(first: 250, sortKey: CREATED_AT, reverse: true\)/);
    assert.match(q, /fragment ChampsLegers on Order \{\s*name\s*createdAt\s*cancelledAt\s*totalPriceSet \{ shopMoney \{ amount currencyCode \} \}\s*\}/);
    assert.doesNotMatch(q, /lineItems|email|shippingAddress|ChampsCommande/);
    assert.deepEqual(corpsGraphql(appels[0]!).variables, { id: 'gid://shopify/Customer/1001' });
    assert.equal(await historiqueClient(config(fauxFetch([json({ data: { customer: null } })]).fetch), JETON, '5'), null);
    await assert.rejects(historiqueClient(config(fetch), JETON, '0'), (e: ErreurShopify) => e.code === 'argument_invalide');
  });

  it('commandes depuis une date : pages jusqu\'à la fin ; borne de pages ou de temps atteinte : partiel', async () => {
    const page = (suite: boolean, n: string) => json({ data: { orders: { nodes: [legere(n, '2026-11-02T09:15:00Z')], pageInfo: { hasNextPage: suite, endCursor: suite ? `c${n}` : null } } } });
    const tout = fauxFetch([page(true, '#1'), page(true, '#2'), page(false, '#3')]);
    const r = await commandesDepuis(config(tout.fetch), JETON, new Date('2026-10-14T12:00:00Z'), { pagesMax: 10, continuer: () => true });
    assert.deepEqual([r.commandes.map((c) => c.numero), r.partiel], [['#1', '#2', '#3'], false]);
    assert.deepEqual(tout.appels.map((a) => corpsGraphql(a).variables), [
      { recherche: 'created_at:>=\'2026-10-14T12:00:00Z\'', apres: null }, { recherche: 'created_at:>=\'2026-10-14T12:00:00Z\'', apres: 'c#1' }, { recherche: 'created_at:>=\'2026-10-14T12:00:00Z\'', apres: 'c#2' },
    ]);
    const pages = fauxFetch([page(true, '#1'), page(true, '#2'), page(false, '#3')]);
    assert.deepEqual((await commandesDepuis(config(pages.fetch), JETON, new Date('2026-10-14T00:00:00Z'), { pagesMax: 2, continuer: () => true })).partiel, true);
    assert.equal(pages.appels.length, 2);
    const temps = fauxFetch([page(true, '#1'), page(false, '#2')]);
    const t = await commandesDepuis(config(temps.fetch), JETON, new Date('2026-10-14T00:00:00Z'), { pagesMax: 10, continuer: () => false });
    assert.deepEqual([t.commandes.length, t.partiel, temps.appels.length], [1, true, 1]);
  });

  it('nombre de commandes : exact ou plancher', async () => {
    assert.deepEqual(await compterCommandes(config(fauxFetch([json({ data: { ordersCount: { count: 16196, precision: 'EXACT' } } })]).fetch), JETON), { nombre: 16196, exact: true });
    assert.deepEqual(await compterCommandes(config(fauxFetch([json({ data: { ordersCount: { count: 10000, precision: 'AT_LEAST' } } })]).fetch), JETON), { nombre: 10000, exact: false });
  });
});

describe('suivi d\'expédition de l\'enquête (lot IA-2) : transporteur et n° seulement, jamais le lien', () => {
  it('une requête « query » par le nom, sans le champ url ; nom revérifié ; décodage des suivis', async () => {
    const suivi = (name: string) => ({
      name, displayFulfillmentStatus: 'FULFILLED', cancelledAt: null,
      fulfillments: [{ status: 'SUCCESS', trackingInfo: [{ company: 'Colissimo', number: '6A000', url: 'https://suivi.exemple.test/6A000?cp=75011' }] }],
    });
    const { fetch, appels } = fauxFetch([reponseOrders([suivi('#154001'), suivi('#15400')])]);
    const s = await suiviDeCommande(config(fetch), JETON, '15400');
    const corps = corpsGraphql(appels[0]!);
    assert.match(corps.query, /^\s*query SuiviDeCommande\b/);
    assert.match(corps.query, /trackingInfo\(first: 5\) \{ company number \}/);
    assert.doesNotMatch(corps.query, /\burl\b/i, 'le lien de suivi n\'est jamais demandé');
    assert.deepEqual(corps.variables, { recherche: 'name:#15400' });
    assert.deepEqual(s, { numero: '#15400', statutExpedition: 'FULFILLED', annulee: false, creeeLe: null, statutFinancier: null, expeditions: [{ statut: 'SUCCESS', suivis: [{ transporteur: 'Colissimo', numero: '6A000' }] }] });
    assert.ok(!JSON.stringify(s).includes('http'), 'un lien rendu par erreur n\'est pas recopié');
  });
  it('numéro invalide : refus avant tout appel ; aucun nom exact : null', async () => {
    const { fetch, appels } = fauxFetch([reponseOrders([])]);
    await assert.rejects(suiviDeCommande(config(fetch), JETON, '15400 OR x'), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.equal(appels.length, 0);
    assert.equal(await suiviDeCommande(config(fetch), JETON, '#15400'), null);
  });
  it('lecture de l\'enquête (essais 1, signal) : une seule requête sur 503, réseau ou THROTTLED ; le signal de l\'appelant coupe la requête', async () => {
    for (const r of [json({}, 503), new TypeError('reseau'), json({ errors: [{ message: 'x', extensions: { code: 'THROTTLED' } }] })]) {
      const ko = fauxFetch([r]);
      await assert.rejects(suiviDeCommande(config(ko.fetch), JETON, '#15400', { essais: 1 }));
      assert.equal(ko.appels.length, 1);
    }
    const sans = fauxFetch([json({}, 503)]);
    await assert.rejects(suiviDeCommande(config(sans.fetch), JETON, '#15400'));
    assert.equal(sans.appels.length, reessaisShopify.max + 1, 'sans option : réessais inchangés');
    const arret = new AbortController();
    const vu: AbortSignal[] = [];
    const attente = ((_u: unknown, init?: RequestInit) => {
      vu.push(init!.signal!);
      return new Promise((_, rejeter) => init!.signal!.addEventListener('abort', () => rejeter(new Error('coupé'))));
    }) as unknown as typeof fetch;
    const p = suiviDeCommande(config(attente), JETON, '#15400', { essais: 1, signal: arret.signal });
    arret.abort();
    await assert.rejects(p, (e: ErreurShopify) => e.code === 'reseau');
    assert.equal(vu.length, 1);
    assert.ok(vu[0]!.aborted);
  });
});

describe('U2 · coût de requête (extensions.cost)', () => {
  it('décode le coût demandé, le coût réel et le seau ; un champ absent ou illisible reste null, jamais 0', () => {
    assert.deepEqual(decoderCout({ cost: { requestedQueryCost: 652, actualQueryCost: 130, throttleStatus: { maximumAvailable: 1000, currentlyAvailable: 870, restoreRate: 50 } } }), { demande: 652, reel: 130, disponible: 870, restauration: 50 });
    assert.deepEqual(decoderCout(undefined), { demande: null, reel: null, disponible: null, restauration: null });
    assert.deepEqual(decoderCout({ cost: { requestedQueryCost: '652', actualQueryCost: -1, throttleStatus: null } }), { demande: null, reel: null, disponible: null, restauration: null });
  });
  it('chaque requête réussie le remet à l\'appelant ; la formule de la page de lignes reste sous le plafond de 1 000 points', async () => {
    assert.equal(PLAFOND_COUT, 1000);
    assert.equal(COUT_DEMANDE_PAGE_LIGNES, 2 + COMMANDES_PAR_PAGE_LIGNES * (3 + LIGNES_PAR_COMMANDE));
    assert.ok(COUT_DEMANDE_PAGE_LIGNES <= PLAFOND_COUT);
    const vus: unknown[] = [];
    const { fetch } = fauxFetch([json({ data: { orders: { nodes: [], pageInfo: { hasNextPage: false } } }, extensions: { cost: { requestedQueryCost: 652, actualQueryCost: 4, throttleStatus: { currentlyAvailable: 996, restoreRate: 50 } } } })]);
    await lignesDePeriode(config(fetch), JETON, new Date('2026-10-14T00:00:00Z'), { pagesMax: 3, continuer: () => true, cout: (c) => vus.push(c) });
    assert.deepEqual(vus, [{ demande: 652, reel: 4, disponible: 996, restauration: 50 }]);
  });
});

describe('U2 · consentement : filtre « abonnées aux e-mails » du segment', () => {
  it('ajoute email_subscription_status = \'SUBSCRIBED\' par AND ; seule la valeur true est admise', () => {
    assert.equal(requeteSegment('a_risque', { abonneesEmail: true }), "number_of_orders >= 2 AND last_order_date < -180d AND email_subscription_status = 'SUBSCRIBED'");
    for (const v of [false, 'oui', 1, null, "'; DROP"]) assert.throws(() => requeteSegment('pros', { abonneesEmail: v as never }), (e: ErreurShopify) => e.code === 'argument_invalide', String(v));
  });
});

describe('U2 · période bornée des deux côtés', () => {
  const legere = (name: string) => ({ name, createdAt: '2026-10-20T00:00:00Z', cancelledAt: null, totalPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } } });
  it('jusqua part dans la recherche (exclu) ; sans jusqua, la recherche reste celle d\'avant ; jusqua avant depuis : refusé avant tout appel', async () => {
    const page = () => json({ data: { orders: { nodes: [legere('#1')], pageInfo: { hasNextPage: false, endCursor: null } } } });
    const avec = fauxFetch([page()]);
    await commandesDepuis(config(avec.fetch), JETON, new Date('2026-09-14T12:00:00Z'), { pagesMax: 5, continuer: () => true, jusqua: new Date('2026-10-14T12:00:00Z') });
    assert.equal(corpsGraphql(avec.appels[0]!).variables.recherche, 'created_at:>=\'2026-09-14T12:00:00Z\' created_at:<\'2026-10-14T12:00:00Z\'');
    const sans = fauxFetch([page()]);
    await commandesDepuis(config(sans.fetch), JETON, new Date('2026-09-14T12:00:00Z'), { pagesMax: 5, continuer: () => true });
    assert.equal(corpsGraphql(sans.appels[0]!).variables.recherche, 'created_at:>=\'2026-09-14T12:00:00Z\'');
    const jamais = fauxFetch([page()]);
    for (const jusqua of [new Date('2026-09-14T12:00:00Z'), new Date('2026-09-01T00:00:00Z'), new Date('x')]) {
      await assert.rejects(commandesDepuis(config(jamais.fetch), JETON, new Date('2026-09-14T12:00:00Z'), { pagesMax: 5, continuer: () => true, jusqua }), (e: ErreurShopify) => e.code === 'argument_invalide');
    }
    assert.equal(jamais.appels.length, 0);
  });
});

describe('U2 · lignes de commande d\'une période', () => {
  const ligne = (title: string, q: number) => ({ title, currentQuantity: q });
  const commande = (lignes: unknown[], extra: Record<string, unknown> = {}, suite = false) => ({ name: '#1', cancelledAt: null, lineItems: { nodes: lignes, pageInfo: { hasNextPage: suite } }, ...extra });
  const page = (nodes: unknown[], suite: boolean, curseur: string | null = null) => json({ data: { orders: { nodes, pageInfo: { hasNextPage: suite, endCursor: curseur } } } });
  const D = new Date('2026-10-14T12:00:00Z');

  it('variables envoyées : recherche bornée, curseur ; annulées exclues, lignes en trop comptées, quantités restantes', async () => {
    const f = fauxFetch([page([commande([ligne('A', 2), ligne('B', 1)]), commande([ligne('Z', 9)], { cancelledAt: '2026-10-20T00:00:00Z' }), commande([ligne('A', 1)], {}, true)], true, 'c1'), page([commande([ligne('C', 5)])], false)]);
    const r = await lignesDePeriode(config(f.fetch), JETON, D, { pagesMax: 5, continuer: () => true, jusqua: new Date('2026-11-13T12:00:00Z') });
    assert.deepEqual(r, { lignes: [{ titre: 'A', quantite: 2 }, { titre: 'B', quantite: 1 }, { titre: 'A', quantite: 1 }, { titre: 'C', quantite: 5 }], commandes: 3, tronquees: 1, partiel: false, pages: 2 });
    assert.deepEqual(f.appels.map((a) => corpsGraphql(a).variables), [
      { recherche: 'created_at:>=\'2026-10-14T12:00:00Z\' created_at:<\'2026-11-13T12:00:00Z\'', apres: null },
      { recherche: 'created_at:>=\'2026-10-14T12:00:00Z\' created_at:<\'2026-11-13T12:00:00Z\'', apres: 'c1' },
    ]);
  });

  it('une seule cliente : customer_id numérique en recherche ; identifiant hostile refusé avant tout appel', async () => {
    const f = fauxFetch([page([], false)]);
    await lignesDePeriode(config(f.fetch), JETON, D, { pagesMax: 5, continuer: () => true, clientId: '4242' });
    assert.equal(corpsGraphql(f.appels[0]!).variables.recherche, 'created_at:>=\'2026-10-14T12:00:00Z\' customer_id:4242');
    for (const clientId of ['0', '12 OR name:#1', '-1', '']) await assert.rejects(lignesDePeriode(config(f.fetch), JETON, D, { pagesMax: 5, continuer: () => true, clientId }), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.equal(f.appels.length, 1);
  });

  it('borne de pages ou de temps : partiel, la dernière page lue est rendue ; ligne illisible : erreur de forme', async () => {
    const trois = () => fauxFetch([page([commande([ligne('A', 1)])], true, 'c1'), page([commande([ligne('B', 1)])], true, 'c2'), page([], false)]);
    const a = trois();
    assert.deepEqual((await lignesDePeriode(config(a.fetch), JETON, D, { pagesMax: 2, continuer: () => true })).partiel, true);
    assert.equal(a.appels.length, 2);
    const b = trois();
    const r = await lignesDePeriode(config(b.fetch), JETON, D, { pagesMax: 9, continuer: () => false });
    assert.deepEqual([r.partiel, r.pages, r.lignes.length], [true, 1, 1]);
    for (const l of [{ title: 'A', currentQuantity: '2' }, { title: '', currentQuantity: 1 }, { title: 'A', currentQuantity: -1 }, { title: 'A', currentQuantity: 1.5 }, null]) {
      await assert.rejects(lignesDePeriode(config(fauxFetch([page([commande([l])], false)]).fetch), JETON, D, { pagesMax: 2, continuer: () => true }), (e: ErreurShopify) => e.code === 'forme_inattendue', JSON.stringify(l));
    }
  });
});

describe('Shopify fiable · quota, annulation, réserve', () => {
  const coutDe = (demande: number, disponible: number, restauration: number) => ({ cost: { requestedQueryCost: demande, actualQueryCost: demande, throttleStatus: { maximumAvailable: 1000, currentlyAvailable: disponible, restoreRate: restauration } } });
  const throttleAvec = (ext: unknown) => json({ errors: [{ extensions: { code: 'THROTTLED' } }], extensions: ext });

  it('attenteQuota : points manquants / vitesse de restauration, borné ; sans chiffres, doublement ; jamais au-delà de la borne', () => {
    assert.equal(attenteQuota(coutDe(500, 400, 50), 0), 2_000 + 100); // 100 points manquants à 50 par seconde
    assert.equal(attenteQuota(coutDe(100, 500, 50), 0), 100); // rien ne manque : marge seule
    assert.equal(attenteQuota(coutDe(1000, 0, 1), 0), ATTENTE_QUOTA_MAX_MS);
    assert.equal(attenteQuota(undefined, 1), reessaisShopify.attenteBaseMs * 4);
  });

  it('THROTTLED : l\'attente calculée dépasse le temps restant, échec tout de suite en quota, une seule requête', async () => {
    const f = fauxFetch([throttleAvec(coutDe(600, 0, 50))]); // 12 s à attendre
    const t0 = Date.now();
    await assert.rejects(
      porteeLecture.run({ signal: new AbortController().signal, echeance: Date.now() + 2_000 }, () => commandeParNom(config(f.fetch), JETON, '#15400')),
      (e: unknown) => e instanceof ErreurQuotaShopify && e.code === 'THROTTLED',
    );
    assert.ok(Date.now() - t0 < 500, 'aucune attente');
    assert.equal(f.appels.length, 1);
  });

  it('THROTTLED : une attente qui tient dans le temps restant est faite puis la lecture réussit', async () => {
    const f = fauxFetch([throttleAvec(coutDe(100, 90, 1000)), reponseOrders([noeud()])]); // 10 points à 1 000 par seconde : ~110 ms
    const t0 = Date.now();
    const r = await porteeLecture.run({ signal: new AbortController().signal, echeance: Date.now() + 5_000 }, () => commandeParNom(config(f.fetch), JETON, '#15400'));
    assert.equal(r?.numero, '#15400');
    assert.ok(Date.now() - t0 >= 90);
    assert.equal(f.appels.length, 2);
  });

  it('signal annulé pendant l\'attente de THROTTLED : plus aucune requête, échec quota tout de suite', async () => {
    const f = fauxFetch([throttleAvec(coutDe(600, 0, 150))]); // 4 s d'attente
    const c = new AbortController();
    setTimeout(() => c.abort(), 30);
    const t0 = Date.now();
    await assert.rejects(porteeLecture.run({ signal: c.signal, echeance: Date.now() + 60_000 }, () => commandeParNom(config(f.fetch), JETON, '#15400')), ErreurQuotaShopify);
    assert.ok(Date.now() - t0 < 1_000);
    assert.equal(f.appels.length, 1);
  });

  it('signal annulé pendant une requête : fetch interrompu et aucun réessai réseau', async () => {
    let appels = 0;
    const lent = ((_u: string, init?: RequestInit) => new Promise((_, rejeter) => {
      appels++;
      init?.signal?.addEventListener('abort', () => rejeter(new Error('annulé')));
    })) as unknown as typeof fetch;
    const c = new AbortController();
    setTimeout(() => c.abort(), 30);
    await assert.rejects(porteeLecture.run({ signal: c.signal, echeance: Date.now() + 60_000 }, () => commandeParNom(config(lent), JETON, '#15400')), (e: ErreurShopify) => e.code === 'reseau');
    assert.equal(appels, 1);
  });

  const page = (n: number, dispo: number, restauration: number) => json({
    data: { orders: { nodes: [{ name: `#${n}`, createdAt: '2026-11-02T09:15:00Z', cancelledAt: null }], pageInfo: { hasNextPage: true, endCursor: `c${n}` } } },
    extensions: coutDe(500, dispo, restauration),
  });

  it('lecture paginée : sous la réserve, la page suivante est ralentie jusqu\'à ce que le seau remonte', async () => {
    const f = fauxFetch([page(1, RESERVE_POINTS - 100, 1000), page(2, 1000, 1000)]); // 100 points à 1 000 par seconde : 100 ms
    const t0 = Date.now();
    const r = await commandesDepuis(config(f.fetch), JETON, new Date('2026-10-01T00:00:00Z'), { pagesMax: 2, continuer: () => true });
    assert.equal(f.appels.length, 2);
    assert.equal(r.commandes.length, 2);
    assert.ok(Date.now() - t0 >= 90, 'page suivante ralentie');
  });

  it('lecture paginée : au-dessus de la réserve, aucune attente ; attente trop longue : partiel, page suivante non lue', async () => {
    const libre = fauxFetch([page(1, RESERVE_POINTS + 50, 1), page(2, 1000, 1)]);
    const t0 = Date.now();
    await commandesDepuis(config(libre.fetch), JETON, new Date('2026-10-01T00:00:00Z'), { pagesMax: 2, continuer: () => true });
    assert.equal(libre.appels.length, 2);
    assert.ok(Date.now() - t0 < 300);
    const lent = fauxFetch([page(1, 0, 1), page(2, 1000, 1)]); // 400 s : bien au-delà de la borne
    const r = await commandesDepuis(config(lent.fetch), JETON, new Date('2026-10-01T00:00:00Z'), { pagesMax: 5, continuer: () => true });
    assert.equal(r.partiel, true);
    assert.equal(lent.appels.length, 1);
  });

  it('lecture paginée : une attente de réserve qui dépasserait l\'échéance de la portée rend partiel tout de suite', async () => {
    const f = fauxFetch([page(1, RESERVE_POINTS - 100, 1000), page(2, 1000, 1000)]); // attente de 100 ms, échéance dans 150 ms : marge non tenue
    const t0 = Date.now();
    const r = await porteeLecture.run({ signal: new AbortController().signal, echeance: Date.now() + 150 }, () =>
      commandesDepuis(config(f.fetch), JETON, new Date('2026-10-01T00:00:00Z'), { pagesMax: 5, continuer: () => true }));
    assert.equal(r.partiel, true);
    assert.equal(f.appels.length, 1);
    assert.ok(Date.now() - t0 < 90, 'aucune attente');
  });

  it('lecture paginée : le budget de l\'appelant est revérifié après l\'attente de réserve', async () => {
    const f = fauxFetch([page(1, RESERVE_POINTS - 100, 1000), page(2, 1000, 1000)]);
    let n = 0;
    const r = await commandesDepuis(config(f.fetch), JETON, new Date('2026-10-01T00:00:00Z'), { pagesMax: 5, continuer: () => ++n < 2 });
    assert.equal(r.partiel, true);
    assert.equal(f.appels.length, 1);
  });

  it('lignes de commande : même réserve, partiel plutôt que vider le quota', async () => {
    const ligne = json({
      data: { orders: { nodes: [{ name: '#1', cancelledAt: null, lineItems: { nodes: [{ title: 'A', currentQuantity: 1 }], pageInfo: { hasNextPage: false } } }], pageInfo: { hasNextPage: true, endCursor: 'c1' } } },
      extensions: coutDe(563, 0, 1),
    });
    const f = fauxFetch([ligne, ligne]);
    const r = await lignesDePeriode(config(f.fetch), JETON, new Date('2026-10-01T00:00:00Z'), { pagesMax: 5, continuer: () => true });
    assert.equal(r.partiel, true);
    assert.equal(f.appels.length, 1);
  });
});

describe('Mes chiffres, étape 1.0 (§D.7) : deux fenêtres de dernière commande et le filtre produit', () => {
  it('chaque nouvelle clé de PERIODES_DERNIERE donne sa chaîne ShopifyQL littérale, jointe par AND', () => {
    assert.equal(PERIODES_DERNIERE.entre_60j_180j, 'last_order_date >= -180d AND last_order_date < -60d');
    assert.equal(PERIODES_DERNIERE.entre_90j_365j, 'last_order_date >= -365d AND last_order_date < -90d');
    assert.equal(requeteSegment('acheteurs', { derniere: 'entre_60j_180j' }), 'number_of_orders >= 1 AND last_order_date >= -180d AND last_order_date < -60d');
    assert.equal(requeteSegment('fideles', { derniere: 'entre_90j_365j' }), 'number_of_orders >= 3 AND last_order_date >= -365d AND last_order_date >= -365d AND last_order_date < -90d');
  });

  it('filtre produit : products_purchased MATCHES (id = N, date BETWEEN -Nd AND -Md), bornes incluses', () => {
    assert.equal(requeteSegment('acheteurs', { produit: { id: 1012132033639, depuisJours: 90, jusquaJours: 30 } }),
      'number_of_orders >= 1 AND products_purchased MATCHES (id = 1012132033639, date BETWEEN -90d AND -30d)');
    assert.equal(requeteSegment('acheteurs', { produit: { id: 1, depuisJours: 1, jusquaJours: 1 } }), 'number_of_orders >= 1 AND products_purchased MATCHES (id = 1, date BETWEEN -1d AND -1d)');
    assert.equal(requeteSegment('acheteurs', { produit: { id: 999_999_999_999_999, depuisJours: 1_095, jusquaJours: 1_095 } }),
      'number_of_orders >= 1 AND products_purchased MATCHES (id = 999999999999999, date BETWEEN -1095d AND -1095d)');
  });

  it('filtre produit : id négatif, nul, trop grand, non entier, texte ; jours inversés, hors bornes, non entiers ; clé en trop : refus argument_invalide', () => {
    const base = { id: 7, depuisJours: 90, jusquaJours: 30 };
    const refus: unknown[] = [
      { ...base, id: -7 }, { ...base, id: 0 }, { ...base, id: 1_000_000_000_000_000 }, { ...base, id: 7.5 }, { ...base, id: '7' }, { ...base, id: '7) OR (1' },
      { ...base, depuisJours: 30, jusquaJours: 90 }, { ...base, depuisJours: 0 }, { ...base, jusquaJours: 0 }, { ...base, depuisJours: 1_096 },
      { ...base, depuisJours: 2.5 }, { ...base, jusquaJours: Number.NaN }, { id: 7, depuisJours: 90 }, { ...base, titre: 'x' }, null, 'p:7', 7,
    ];
    for (const v of refus) assert.throws(() => requeteSegment('acheteurs', { produit: v as never }), (e: ErreurShopify) => e.code === 'argument_invalide', JSON.stringify(v));
  });
});


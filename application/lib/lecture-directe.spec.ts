// Lectures en direct avec un fetch simulé : aucun appel réseau (le fetch global est remplacé par un refus pendant chaque test).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { reessais } from '../../connectors/gmail.ts';
import { reessaisShopify } from '../../connectors/shopify.ts';
import { hacherDemandeur } from '../../store/db.ts';
import {
  NOMS_FILS_MAX, lireNomsDesFils,
  FILS_MAX, MARGE_JETON_MS, TROUVES_MAX, borner, colisImmobiles, lireActiviteClient, lireClientShopify, lireClientsShopify, lireColisImmobiles, lireCommandeShopify, lireLivraisonShopify,
  lireComptesSegments, lireConsentementSegment, lireFicheClient, lireFilBrut, lireFils, lireNombreCommandes, lireNomsClients, lirePaniersAbandonnes, lireProduitsComparees, lireSegment, lireSegmentPage, lireVentes, lireVentesComparees,
  rechercherClientsShopify, requeteColisEnRoute, viderJetons,
} from './lecture-directe.ts';
import type { ColisEnRoute } from './lecture-directe.ts';
import { COUT_DEMANDE_PAGE_LIGNES } from '../../connectors/shopify.ts';
import { cleCurseurs, creerMemoire } from './pages-liste.ts';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schemaBase from '../../store/schema.ts';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { after, before } from 'node:test';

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

  it('livraison et suivi (Lot A) : requête en lecture seule avec les champs d\'adresse et de suivi, décodée ; sans configuration, aucun appel', async () => {
    const noeud = {
      name: '#15400', email: 'x@example.test', phone: null,
      shippingAddress: { name: 'Camille Exemple', company: 'Tabac Test', address1: '5 place Fictive', address2: null, zip: '75000', city: 'Ville-Test', country: 'France', phone: null },
      billingAddress: null, shippingLines: { nodes: [{ title: 'Point Relais', code: 'MR', source: 'app' }] }, customAttributes: [],
      fulfillments: [{ status: 'SUCCESS', displayStatus: 'IN_TRANSIT', createdAt: '2026-11-10T09:00:00Z', deliveredAt: null, trackingInfo: [{ company: 'Colissimo', number: 'AB1', url: 'https://www.laposte.fr/s?c=AB1' }] }],
    };
    const { fetch, appels } = simule([[/oauth/, () => json({ access_token: 'j' })], [/graphql/, () => json({ data: { orders: { nodes: [noeud] } } })]]);
    const r = await lireLivraisonShopify(ENV_SHOPIFY, '#15400', { fetch });
    assert.ok(r.etat === 'ok' && r.valeur !== null);
    assert.equal(r.valeur.pointRelais?.nom, 'Tabac Test');
    assert.equal(r.valeur.expeditions[0]!.suivis[0]!.url, 'https://www.laposte.fr/s?c=AB1');
    const requete = String(JSON.parse(String(appels.find((a) => /graphql/.test(a.url))!.init.body)).query);
    assert.match(requete, /^query /);
    assert.doesNotMatch(requete, /mutation/);
    for (const champ of ['shippingAddress', 'billingAddress', 'shippingLines', 'customAttributes', 'trackingInfo(first: 5) { company number url }']) assert.ok(requete.includes(champ), champ);
    assert.deepEqual(await lireLivraisonShopify({}, '#15400', { fetch }), { etat: 'indisponible', raison: 'non_configure', code: null });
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

  it('pièces jointes : transmises à l\'affichage ; telechargeable seulement avec un attachmentId ; aucun attachmentId exposé', async () => {
    globalThis.fetch = simule([
      [/token$/, () => json({ access_token: 'at-fictif' })],
      [/\/threads\/f1\?/, () => json({ id: 'f1', historyId: '9', messages: [{
        id: 'm1', labelIds: ['INBOX'], internalDate: '1000',
        payload: { mimeType: 'multipart/mixed', headers: [{ name: 'From', value: 'Cliente Fictive <cliente@example.test>' }, { name: 'Subject', value: 'Colis fictif' }], parts: [
          { partId: '0', mimeType: 'text/plain', body: { data: b64('Texte fictif') } },
          { partId: '1', mimeType: 'application/pdf', filename: 'bordereau-test.pdf', body: { attachmentId: 'ATT-SECRET-1', size: 4000 } },
          { partId: '2', mimeType: 'image/jpeg', filename: 'petite.jpg', body: { data: 'AAAA', size: 3 } },
        ] },
      }] })],
    ]).fetch;
    const r = await lireFils(ENV_GMAIL, ['f1']);
    assert.ok(r.etat === 'ok', JSON.stringify(r));
    const pieces = r.valeur.fils[0]!.messages[0]!.pieces;
    assert.deepEqual(pieces, [
      { cle: '1', nom: 'bordereau-test.pdf', type: 'application/pdf', taille: 4000, telechargeable: true, enLigne: false, emailJoint: false },
      { cle: '2', nom: 'petite.jpg', type: 'image/jpeg', taille: 3, telechargeable: false, enLigne: false, emailJoint: false },
    ]);
    assert.ok(!JSON.stringify(r.valeur).includes('ATT-SECRET-1'), 'aucun attachmentId dans ce que la page reçoit');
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
    assert.deepEqual(r.valeur.manquants, [{ id: 'f2', code: 'notFound' }]); // 404 : code unique, fil abandonné sans réessai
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

  it('noms lus dans les fils (dernier recours de la cascade) : formulaire Shopify par son champ « Nom », sinon l\'expéditeur ; une collègue en copie ne nomme pas la cliente ; fil illisible : sans nom', async () => {
    const formulaire = (id: string, date: number) => ({ id, labelIds: ['INBOX'], internalDate: String(date),
      payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'Boutique <mailer@shopify.com>' }, { name: 'Reply-To', value: 'forme@example.test' },
        { name: 'Subject', value: 'Nouveau message de client sur Boutique Fictive' }], body: { data: b64('Nom:\nPrenom-Form Nom-Form\n\nE-mail:\nforme@example.test\n\nMessage:\nTexte fictif') } } });
    globalThis.fetch = simule([
      [/token$/, () => json({ access_token: 'at-fictif' })],
      [/\/threads\/f1\?/, () => json({ id: 'f1', historyId: '1', messages: [
        message('m1', 'Cliente Fictive <cliente@example.test>', 'Texte fictif', 1000),
        message('m2', 'Collegue Fictive <collegue@example.test>', 'Texte fictif', 2000),
        message('m3', 'Brouillon Fictif <cliente@example.test>', 'Texte fictif', 3000, ['DRAFT']),
      ] })],
      [/\/threads\/f2\?/, () => json({ id: 'f2', historyId: '1', messages: [message('m1', 'sansnom@example.test', 'Texte fictif', 1000)] })],
      [/\/threads\/f3\?/, () => json({ error: { code: 404, status: 'NOT_FOUND' } }, 404)],
      [/\/threads\/f4\?/, () => json({ id: 'f4', historyId: '1', messages: [formulaire('m1', 1000)] })],
    ]).fetch;
    const E = (a: string) => hacherDemandeur(a)!;
    const r = await lireNomsDesFils(ENV_GMAIL, [{ filId: 'f1', empreinte: E('cliente@example.test') }, { filId: 'f2', empreinte: E('sansnom@example.test') },
      { filId: 'f3', empreinte: E('perdu@example.test') }, { filId: 'f4', empreinte: E('forme@example.test') }]);
    assert.ok(r.etat === 'ok', JSON.stringify(r));
    assert.deepEqual(r.valeur, { [E('cliente@example.test')]: 'Cliente Fictive', [E('forme@example.test')]: 'Prenom-Form Nom-Form' });
  });

  it(`noms lus dans les fils : au plus ${NOMS_FILS_MAX} fils, aucun appel sans fil`, async () => {
    const { fetch, appels } = simule([
      [/token$/, () => json({ access_token: 'at-fictif' })],
      [/\/threads\/(f\d+)\?/, (a) => json({ id: /threads\/(f\d+)/.exec(a.url)![1], historyId: '1', messages: [] })],
    ]);
    globalThis.fetch = fetch;
    assert.deepEqual(await lireNomsDesFils(ENV_GMAIL, []), { etat: 'ok', valeur: {} });
    const r = await lireNomsDesFils(ENV_GMAIL, Array.from({ length: NOMS_FILS_MAX + 5 }, (_, i) => ({ filId: `f${i}`, empreinte: `e${i}` })));
    assert.ok(r.etat === 'ok');
    assert.equal(appels.filter((a) => /\/threads\//.test(a.url)).length, NOMS_FILS_MAX);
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

  // Segment simulé de `total` membres, ids 1..total dans l'ordre du tri ; le tri inversé les rend de total à 1. Curseur = « c » + décalage.
  function segmentSimule(total: number) {
    return simule([oauth, [/graphql/, (a) => {
      const v = corps(a).variables as { apres?: string | null; taille?: number; inverse?: boolean; ids?: string[] };
      if (op(a) === 'CompteDuSegment') return json({ data: { customerSegmentMembers: { totalCount: total } } });
      if (op(a) === 'MembresDuSegment') {
        const debut = v.apres ? Number(v.apres.slice(1)) : 0;
        const fin = Math.min(total, debut + v.taille!);
        const ids = Array.from({ length: fin - debut }, (_, i) => (v.inverse ? total - (debut + i) : debut + i + 1));
        return json({ data: { customerSegmentMembers: { totalCount: total, edges: ids.map((id) => membre(id, '2', '10.00')), pageInfo: { hasNextPage: fin < total, endCursor: `c${fin}` } } } });
      }
      return json({ data: { nodes: v.ids!.map((g) => fiche(Number(g.split('/').pop()), `c${g.split('/').pop()}@example.test`)) } });
    }]]);
  }
  const demande = { segment: 'acheteurs', tri: 'depense', inverse: false, taille: 25 } as const;
  const gqlDe = (appels: Appel[]) => appels.filter((a) => /graphql/.test(a.url));
  const idsDe = (r: Awaited<ReturnType<typeof lireSegmentPage>>) => (r.etat === 'ok' ? r.valeur.lignes.map((l) => Number(l.id)) : []);
  const plage = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

  it('page numérotée : « Dernière » lit le tri inversé avec la taille du reste, remet les lignes dans l\'ordre, et le total donne « Page 6 sur 6 »', async () => {
    const { fetch, appels } = segmentSimule(130);
    const r = await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 6 }, { fetch, memoire: creerMemoire() });
    assert.ok(r.etat === 'ok');
    assert.deepEqual(idsDe(r), plage(126, 130));
    assert.deepEqual([r.valeur.page, r.valeur.pages, r.valeur.taille, r.valeur.suivant, r.valeur.sautImpossible, r.valeur.total], [6, 6, 25, null, false, 130]);
    const gql = gqlDe(appels);
    assert.deepEqual(gql.map(op), ['CompteDuSegment', 'MembresDuSegment', 'ClientsParIdentifiant']);
    assert.deepEqual([corps(gql[1]!).variables.inverse, corps(gql[1]!).variables.taille, corps(gql[1]!).variables.apres], [true, 5, null]);
  });

  it('page numérotée : le curseur de l\'adresse sert tel quel (aucun compte, aucun parcours) et la mémoire retient les pages vues, pour y revenir sans curseur', async () => {
    const { fetch, appels } = segmentSimule(130);
    const memoire = creerMemoire();
    const r = await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 3, apres: 'c50' }, { fetch, memoire });
    assert.deepEqual(idsDe(r), plage(51, 75));
    assert.deepEqual(gqlDe(appels).map(op), ['MembresDuSegment', 'ClientsParIdentifiant']);
    assert.equal(corps(gqlDe(appels)[0]!).variables.apres, 'c50');
    assert.ok(r.etat === 'ok' && r.valeur.suivant === 'c75' && r.valeur.page === 3);
    // Un curseur d'adresse n'est jamais mémorisé (rien ne prouve qu'il va avec cette page) : la mémoire partagée reste vide.
    const cle3 = cleCurseurs(demande);
    assert.deepEqual([memoire.lire(cle3, 3), memoire.lire(cle3, 4)], [undefined, undefined]);
    // Une page lue depuis la page 1 (curseurs venus de Shopify) est en revanche mémorisée : retour sans curseur, sans parcours ni compte.
    await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 1 }, { fetch, memoire });
    appels.length = 0;
    assert.deepEqual(idsDe(await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 2 }, { fetch, memoire })), plage(26, 50));
    assert.deepEqual(gqlDe(appels).map(op), ['MembresDuSegment', 'ClientsParIdentifiant']);
    // Une autre taille est une autre liste : la mémoire de la taille 25 ne lui sert pas.
    appels.length = 0;
    const autre = await lireSegmentPage(ENV_SHOPIFY, { ...demande, taille: 50, page: 2 }, { fetch, memoire });
    assert.equal(gqlDe(appels).map(op)[0], 'CompteDuSegment');
    assert.deepEqual([idsDe(autre).length, autre.etat === 'ok' ? autre.valeur.pages : 0], [50, 3]);
  });

  it('page numérotée : sans curseur connu, avance de page en page (sans fiches) quand c\'est le plus court, et mémorise chaque curseur croisé', async () => {
    const { fetch, appels } = segmentSimule(130);
    const memoire = creerMemoire();
    const r = await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 3 }, { fetch, memoire });
    assert.deepEqual(idsDe(r), plage(51, 75));
    assert.deepEqual(gqlDe(appels).map(op), ['CompteDuSegment', 'MembresDuSegment', 'MembresDuSegment', 'MembresDuSegment', 'ClientsParIdentifiant']);
    assert.deepEqual(gqlDe(appels).slice(1, 4).map((a) => corps(a).variables.apres), [null, 'c25', 'c50']);
    const cle = cleCurseurs(demande);
    assert.deepEqual([memoire.lire(cle, 2), memoire.lire(cle, 3), memoire.lire(cle, 4)], ['c25', 'c50', 'c75']);
  });

  it('page numérotée : une page proche de la fin se lit à rebours (tri inversé : reste, puis pages pleines), remise dans l\'ordre', async () => {
    const { fetch, appels } = segmentSimule(130);
    const r = await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 5 }, { fetch, memoire: creerMemoire() });
    assert.deepEqual(idsDe(r), plage(101, 125));
    const m = gqlDe(appels).filter((a) => op(a) === 'MembresDuSegment').map((a) => corps(a).variables);
    assert.deepEqual(m.map((v) => [v.inverse, v.taille, v.apres]), [[true, 5, null], [true, 25, 'c5']]);
  });

  it('page numérotée : trop loin sans curseur, dans les deux sens : saut impossible, la page 1 est rendue, et la lecture reste bornée', async () => {
    const { fetch, appels } = segmentSimule(1000);
    const r = await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 20 }, { fetch, memoire: creerMemoire() });
    assert.ok(r.etat === 'ok' && r.valeur.sautImpossible && r.valeur.page === 1 && r.valeur.pages === 40);
    assert.deepEqual(idsDe(r), plage(1, 25));
    assert.deepEqual(gqlDe(appels).map(op), ['CompteDuSegment', 'MembresDuSegment', 'ClientsParIdentifiant']);
  });

  it('page numérotée : un curseur d\'adresse décalé ne pollue pas la mémoire partagée (une autre lecture, sans curseur, rend la bonne page)', async () => {
    const { fetch } = segmentSimule(1000);
    const memoire = creerMemoire();
    await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 2, apres: 'c500' }, { fetch, memoire });
    assert.deepEqual(idsDe(await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 2 }, { fetch, memoire })), plage(26, 50));
    assert.equal(memoire.lire(cleCurseurs(demande), 3), 'c50', 'la page 3 vient de Shopify (page 2 lue sans curseur), pas du c525 forgé');
  });

  it('page numérotée : le curseur de l\'adresse passe avant la mémoire', async () => {
    const { fetch } = segmentSimule(1000);
    const memoire = creerMemoire();
    memoire.noter(cleCurseurs(demande), 2, 'c500');
    assert.deepEqual(idsDe(await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 2, apres: 'c25' }, { fetch, memoire })), plage(26, 50));
  });

  it('page numérotée : une page au-delà du nombre de pages avec un curseur est ramenée dans la liste, jamais « Page 50 sur 40 », rien de faux en mémoire', async () => {
    const { fetch } = segmentSimule(1000);
    const memoire = creerMemoire();
    const r = await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 50, apres: 'c25' }, { fetch, memoire });
    assert.ok(r.etat === 'ok');
    assert.ok(r.valeur.page <= r.valeur.pages, `page ${r.valeur.page} sur ${r.valeur.pages}`);
    assert.deepEqual(idsDe(r), plage((r.valeur.page - 1) * 25 + 1, r.valeur.page * 25));
    assert.equal(memoire.lire(cleCurseurs(demande), 51), undefined);
  });

  it('page numérotée : Précédente est annoncée impossible quand la page d\'avant est hors de portée (mémoire perdue, loin des deux bouts), possible sinon', async () => {
    const { fetch } = segmentSimule(1000);
    const loin = await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 11, apres: 'c250' }, { fetch, memoire: creerMemoire() });
    assert.ok(loin.etat === 'ok' && loin.valeur.page === 11 && loin.valeur.precedentePossible === false);
    const proche = await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 3, apres: 'c50' }, { fetch, memoire: creerMemoire() });
    assert.ok(proche.etat === 'ok' && proche.valeur.precedentePossible === true);
    const fin = await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 38, apres: 'c925' }, { fetch, memoire: creerMemoire() });
    assert.ok(fin.etat === 'ok' && fin.valeur.precedentePossible === true, 'la page 37 est à 3 pages de la fin : atteignable à rebours');
    const memoire = creerMemoire();
    memoire.noter(cleCurseurs(demande), 10, 'c225');
    const connue = await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 11, apres: 'c250' }, { fetch, memoire });
    assert.ok(connue.etat === 'ok' && connue.valeur.precedentePossible === true, 'curseur de la page 10 en mémoire');
  });

  it('page numérotée : page 1 sans compte ni mémoire ; non configuré : indisponible, aucun appel', async () => {
    const { fetch, appels } = segmentSimule(130);
    assert.deepEqual(idsDe(await lireSegmentPage(ENV_SHOPIFY, { ...demande, page: 1 }, { fetch, memoire: creerMemoire() })), plage(1, 25));
    assert.deepEqual(gqlDe(appels).map(op), ['MembresDuSegment', 'ClientsParIdentifiant']);
    assert.deepEqual(await lireSegmentPage({}, { ...demande, page: 2 }), { etat: 'indisponible', raison: 'non_configure', code: null });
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
    assert.equal(corps(complet.appels.find((a) => /graphql/.test(a.url))!).variables.recherche, 'created_at:>=\'2026-10-13T10:00:00Z\'');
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

// ============ lot U2 : lectures ajoutées pour les écrans de l'équipe ============

// ---- faux Shopify du lot U2 : coût demandé calculé comme Shopify, plafond de 1 000 points (copie de scratchpad/u2/faux-shopify.ts) ----
// Faux Shopify du lot U2 (copie étendue des stubs l7b et l17) : aucune connexion, données synthétiques. Ajout : le coût demandé de chaque
// requête est calculé comme Shopify le fait (scalaire 0, objet 1, connexion 2 + first × nœud ; nodes, edges, node, pageInfo traversés sans
// coût propre), renvoyé dans extensions.cost, et une requête au-dessus de 1 000 points est refusée en HTTP 200 avec le code MAX_COST_EXCEEDED.
// Le coût réel (actualQueryCost) est pris égal au coût demandé : Shopify rend le coût réel plus bas, à sonder sur la vraie boutique.
interface Noeud { nom: string; first: number | string | null; enfants: Noeud[] | null; spread: string | null; enLigne: boolean }

function lire(jetons: string[]): { fragments: Map<string, Noeud[]>; racine: Noeud[] } {
  let i = 0;
  const fragments = new Map<string, Noeud[]>();
  const saut = (ouvre: string, ferme: string): string[] => {
    const prises: string[] = [];
    let n = 0;
    do {
      const t = jetons[i++]!;
      if (t === ouvre) n++;
      else if (t === ferme) n--;
      prises.push(t);
    } while (n > 0);
    return prises;
  };
  const selection = (): Noeud[] => {
    i++; // {
    const r: Noeud[] = [];
    while (jetons[i] !== '}') {
      if (jetons[i] === '...') {
        i++;
        if (jetons[i] === 'on') { i += 2; r.push({ nom: '', first: null, enfants: selection(), spread: null, enLigne: true }); } else r.push({ nom: '', first: null, enfants: null, spread: jetons[i++]!, enLigne: false });
        continue;
      }
      const nom = jetons[i++]!;
      let first: number | string | null = null;
      if (jetons[i] === '(') {
        const args = saut('(', ')');
        const k = args.indexOf('first');
        if (k >= 0) first = /^\d+$/.test(args[k + 2]!) ? Number(args[k + 2]) : args[k + 3]!;
      }
      r.push({ nom, first, enfants: jetons[i] === '{' ? selection() : null, spread: null, enLigne: false });
    }
    i++; // }
    return r;
  };
  let racine: Noeud[] = [];
  while (i < jetons.length) {
    const t = jetons[i++]!;
    if (t === 'fragment') { const nom = jetons[i++]!; i += 2; fragments.set(nom, selection()); } else if (t === 'query') {
      while (jetons[i] !== '{') { if (jetons[i] === '(') saut('(', ')'); else i++; }
      racine = selection();
    }
  }
  return { fragments, racine };
}

function coutDemande(query: string, variables: Record<string, unknown>): number {
  const { fragments, racine } = lire(query.match(/\.\.\.|\$?[A-Za-z_]\w*|\d+|[^\s]/g) ?? []);
  const LIBRES = new Set(['nodes', 'edges', 'node', 'pageInfo']);
  const somme = (ns: Noeud[]): number => ns.reduce((t, n) => t + cout(n), 0);
  const cout = (n: Noeud): number => {
    if (n.spread !== null) return somme(fragments.get(n.spread) ?? []);
    if (n.enfants === null) return 0;
    if (n.enLigne || LIBRES.has(n.nom)) return somme(n.enfants);
    if (n.first !== null) {
      const taille = typeof n.first === 'number' ? n.first : Number(variables[n.first.slice(1)]);
      const noeuds = n.enfants.filter((e) => e.nom === 'nodes' || e.nom === 'edges');
      return 2 + taille * noeuds.reduce((t, e) => t + (e.nom === 'edges' ? (e.enfants ?? []).filter((x) => x.nom === 'node').reduce((u, x) => u + 1 + somme(x.enfants ?? []), 0) : 1 + somme(e.enfants ?? [])), 0);
    }
    return 1 + somme(n.enfants);
  };
  return somme(racine);
}

const reponseAvecCout = (query: string, variables: Record<string, unknown>, data: unknown): Response => {
  const demande = coutDemande(query, variables);
  const entetes = { 'content-type': 'application/json' };
  if (demande > 1000) {
    return new Response(JSON.stringify({ errors: [{ message: `Query cost is ${demande}, which exceeds the single query max cost limit (1000)`, extensions: { code: 'MAX_COST_EXCEEDED', cost: demande, maxCost: 1000 } }] }), { status: 200, headers: entetes });
  }
  return new Response(JSON.stringify({ data, extensions: { cost: { requestedQueryCost: demande, actualQueryCost: demande, throttleStatus: { maximumAvailable: 1000, currentlyAvailable: 1000 - demande, restoreRate: 50 } } } }), { status: 200, headers: entetes });
};

const jetonU2: [RegExp, () => Response] = [/oauth/, () => json({ access_token: 'jeton-u2', expires_in: 86399 })];
const lireCorps = (a: Appel) => JSON.parse(String(a.init.body)) as { query: string; variables: Record<string, string | number | null> };
const nomOp = (a: Appel): string => /query (\w+)/.exec(lireCorps(a).query)![1]!;
const graphqlU2 = (appels: (q: { op: string; v: Record<string, string | number | null> }) => unknown): [RegExp, (a: Appel) => Response] => [/graphql/, (a) => {
  const c = lireCorps(a);
  return reponseAvecCout(c.query, c.variables, appels({ op: nomOp(a), v: c.variables }));
}];
const appelsGraphql = (appels: Appel[]): Appel[] => appels.filter((a) => /graphql/.test(a.url));
const legereU2 = (name: string, createdAt: string, amount: string, extra: Record<string, unknown> = {}) => ({ name, createdAt, cancelledAt: null, totalPriceSet: { shopMoney: { amount, currencyCode: 'EUR' } }, ...extra });
const NOW = new Date('2026-11-13T12:00:00Z');

describe('U2 · ventes des 30 jours et des 30 jours d\'avant, bornées des deux côtés', () => {
  const route = () => graphqlU2(({ v }) => {
    const r = String(v.recherche);
    const nodes = r.includes("<'2026-10-14T12:00:00Z'") ? [legereU2('#1', '2026-10-01T00:00:00Z', '100.00'), legereU2('#2', '2026-10-02T00:00:00Z', '100.00')] : [legereU2('#3', '2026-11-01T00:00:00Z', '150.00'), legereU2('#4', '2026-11-02T00:00:00Z', '150.00'), legereU2('#5', '2026-11-03T00:00:00Z', '60.00', { cancelledAt: '2026-11-04T00:00:00Z' })];
    return { orders: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } };
  });

  it('deux requêtes : [maintenant − 30 j, maintenant[ puis [maintenant − 60 j, maintenant − 30 j[, sans recouvrement ; écarts calculés', async () => {
    const { fetch, appels } = simule([jetonU2, route()]);
    const r = await lireVentesComparees(ENV_SHOPIFY, NOW, { fetch });
    assert.ok(r.etat === 'ok');
    assert.deepEqual(appelsGraphql(appels).map((a) => lireCorps(a).variables.recherche), [
      'created_at:>=\'2026-10-14T12:00:00Z\' created_at:<\'2026-11-13T12:00:00Z\'',
      'created_at:>=\'2026-09-14T12:00:00Z\' created_at:<\'2026-10-14T12:00:00Z\'',
    ]);
    assert.deepEqual([r.valeur.courante.total, r.valeur.courante.commandes, r.valeur.courante.annulees, r.valeur.precedente.total, r.valeur.precedente.commandes], [30000, 2, 1, 20000, 2]);
    assert.deepEqual(r.valeur.comparaison, { commandes: 0, total: 50, panier: 50 });
  });

  it('une période partielle : les sommes lues sont rendues, la comparaison est null (jamais un écart faux)', async () => {
    let n = 0;
    const lent = simule([jetonU2, [/graphql/, async (a) => {
      await new Promise((ok) => setTimeout(ok, 40));
      const c = lireCorps(a);
      return reponseAvecCout(c.query, c.variables, { orders: { nodes: [legereU2(`#${++n}`, '2026-11-01T00:00:00Z', '10.00')], pageInfo: { hasNextPage: true, endCursor: `c${n}` } } });
    }]]);
    const r = await lireVentesComparees(ENV_SHOPIFY, NOW, { fetch: lent.fetch, budgetMs: 60, delaiMs: 5_000 });
    assert.ok(r.etat === 'ok');
    assert.equal(r.valeur.courante.partiel, true);
    assert.equal(r.valeur.comparaison, null);
  });

  it('échec : indisponible (refus, erreur), jamais une valeur ; sans variables : non_configure sans appel', async () => {
    const refus = simule([jetonU2, [/graphql/, () => json({}, 403)]]);
    assert.deepEqual(await lireVentesComparees(ENV_SHOPIFY, NOW, { fetch: refus.fetch }), { etat: 'indisponible', raison: 'refus', code: 'HTTP_403' });
    viderJetons();
    const panne = simule([jetonU2, [/graphql/, () => json({}, 500)]]);
    assert.deepEqual(await lireVentesComparees(ENV_SHOPIFY, NOW, { fetch: panne.fetch }), { etat: 'indisponible', raison: 'erreur', code: 'HTTP_500' });
    assert.deepEqual(await lireVentesComparees({}, NOW), { etat: 'indisponible', raison: 'non_configure', code: null });
    assert.equal(appelsGlobaux, 0);
  });
});

describe('U2 · produits vendus, ce qui monte et ce qui baisse, coût mesuré contre le plafond', () => {
  const ligne = (title: string, q: number) => ({ title, currentQuantity: q });
  const commande = (lignes: unknown[], extra: Record<string, unknown> = {}) => ({ name: '#1', cancelledAt: null, lineItems: { nodes: lignes, pageInfo: { hasNextPage: false } }, ...extra });
  const route = () => graphqlU2(({ v }) => ({
    orders: {
      nodes: String(v.recherche).includes("<'2026-10-14T12:00:00Z'")
        ? [commande([ligne('Henné brun', 4), ligne('Fixateur', 6)]), commande([ligne('Henné blond', 2)])]
        : [commande([ligne('Henné brun', 9), ligne('Fixateur', 2)]), commande([ligne('henné brun ', 1), ligne('Pinceau', 3)]), commande([ligne('Annulé', 99)], { cancelledAt: '2026-11-05T00:00:00Z' })],
      pageInfo: { hasNextPage: false, endCursor: null },
    },
  }));

  it('titres regroupés (casse et espaces), annulées exclues ; monte et baisse en unités ; coût demandé relevé sous le plafond', async () => {
    const { fetch, appels } = simule([jetonU2, route()]);
    const r = await lireProduitsComparees(ENV_SHOPIFY, NOW, { fetch });
    assert.ok(r.etat === 'ok');
    assert.deepEqual(r.valeur.courante.produits.map((p) => [p.titre, p.quantite]), [['Henné brun', 10], ['Pinceau', 3], ['Fixateur', 2]]);
    assert.equal(r.valeur.courante.commandes, 2);
    assert.deepEqual(r.valeur.evolution!.monte.map((e) => [e.titre, e.ecart]), [['Henné brun', 6], ['Pinceau', 3]]);
    assert.deepEqual(r.valeur.evolution!.baisse.map((e) => [e.titre, e.ecart]), [['Fixateur', -4], ['Henné blond', -2]]);
    // Coût : mesuré sur extensions.cost, égal à la formule du connecteur, sous le plafond de 1 000 points.
    assert.deepEqual(r.valeur.cout, { plafond: 1000, demandeMax: COUT_DEMANDE_PAGE_LIGNES, reelMax: COUT_DEMANDE_PAGE_LIGNES, disponibleMin: 1000 - COUT_DEMANDE_PAGE_LIGNES, requetes: 2 });
    assert.ok(COUT_DEMANDE_PAGE_LIGNES <= 1000);
    const q = lireCorps(appelsGraphql(appels)[0]!).query;
    assert.equal(coutDemande(q, {}), COUT_DEMANDE_PAGE_LIGNES, 'la formule du connecteur est celle du document envoyé');
    assert.match(q, /orders\(first: 50,/);
    assert.match(q, /lineItems\(first: 10\)/);
    assert.doesNotMatch(q, /email|customer|shippingAddress|phone/i, 'aucune donnée de cliente demandée');
  });

  it('250 commandes par page : refusé par le plafond (MAX_COST_EXCEEDED), la lecture devient indisponible', async () => {
    assert.ok(coutDemande('query X { orders(first: 250) { nodes { name lineItems(first: 10) { nodes { title currentQuantity } } } } }', {}) > 1000);
    const { fetch } = simule([jetonU2, [/graphql/, (a) => {
      const c = lireCorps(a);
      return reponseAvecCout(c.query.replace(/orders\(first: 50,/, 'orders(first: 250,'), c.variables, {});
    }]]);
    assert.deepEqual(await lireProduitsComparees(ENV_SHOPIFY, NOW, { fetch }), { etat: 'indisponible', raison: 'erreur', code: 'MAX_COST_EXCEEDED' });
  });

  it('une période partielle : évolution null ; commandes de plus de 10 lignes comptées « tronquées »', async () => {
    let n = 0;
    const lent = simule([jetonU2, [/graphql/, async (a) => {
      await new Promise((ok) => setTimeout(ok, 40));
      const c = lireCorps(a);
      return reponseAvecCout(c.query, c.variables, { orders: { nodes: [commande([ligne('A', 1)], { lineItems: { nodes: [ligne('A', 1)], pageInfo: { hasNextPage: true } } })], pageInfo: { hasNextPage: true, endCursor: `c${++n}` } } });
    }]]);
    const r = await lireProduitsComparees(ENV_SHOPIFY, NOW, { fetch: lent.fetch, budgetMs: 60, delaiMs: 5_000 });
    assert.ok(r.etat === 'ok');
    assert.equal(r.valeur.courante.partiel, true);
    assert.equal(r.valeur.evolution, null);
    assert.ok(r.valeur.courante.tronquees >= 1);
  });

  it('ligne illisible : erreur de forme, jamais une quantité inventée', async () => {
    const { fetch } = simule([jetonU2, graphqlU2(() => ({ orders: { nodes: [commande([{ title: 'A', currentQuantity: 'beaucoup' }])], pageInfo: { hasNextPage: false } } }))]);
    assert.deepEqual(await lireProduitsComparees(ENV_SHOPIFY, NOW, { fetch }), { etat: 'indisponible', raison: 'erreur', code: 'forme_inattendue' });
  });
});

describe('U2 · consentement marketing d\'un groupe', () => {
  const route = (abonnees: number, total = 96) => graphqlU2(({ v }) => ({ customerSegmentMembers: { totalCount: String(v.requete).includes("email_subscription_status = 'SUBSCRIBED'") ? abonnees : total } }));

  it('deux comptes exacts du même segment : tous, puis abonnées aux e-mails ; le ShopifyQL part en variable, composé en liste blanche', async () => {
    const { fetch, appels } = simule([jetonU2, route(71)]);
    const r = await lireConsentementSegment(ENV_SHOPIFY, 'a_risque', { derniere: 'plus_180j' }, { fetch });
    assert.deepEqual(r, { etat: 'ok', valeur: { total: 96, abonnees: 71, nonAbonnees: 25 } });
    const requetes = appelsGraphql(appels).map((a) => lireCorps(a).variables.requete);
    assert.deepEqual(requetes.sort(), [
      'number_of_orders >= 2 AND last_order_date < -180d AND last_order_date < -180d',
      "number_of_orders >= 2 AND last_order_date < -180d AND last_order_date < -180d AND email_subscription_status = 'SUBSCRIBED'",
    ].sort());
  });

  it('un compte en échec : indisponible (pas de total seul) ; plus d\'abonnées que de clientes : erreur de forme ; segment hors liste : refusé avant tout appel graphql', async () => {
    const un = simule([jetonU2, graphqlU2(({ v }) => { if (String(v.requete).includes('SUBSCRIBED')) throw new Error('x'); return { customerSegmentMembers: { totalCount: 5 } }; })]);
    assert.equal((await lireConsentementSegment(ENV_SHOPIFY, 'pros', {}, { fetch: un.fetch })).etat, 'indisponible');
    viderJetons();
    const trop = simule([jetonU2, route(120, 96)]);
    assert.deepEqual(await lireConsentementSegment(ENV_SHOPIFY, 'pros', {}, { fetch: trop.fetch }), { etat: 'indisponible', raison: 'erreur', code: 'forme_inattendue' });
    viderJetons();
    const hors = simule([jetonU2, route(1)]);
    assert.deepEqual(await lireConsentementSegment(ENV_SHOPIFY, 'tous' as never, {}, { fetch: hors.fetch }), { etat: 'indisponible', raison: 'erreur', code: 'argument_invalide' });
    assert.equal(appelsGraphql(hors.appels).length, 0);
  });
});

describe('Mes chiffres · paniers abandonnés : un compte seul sur 30 jours, jamais un faux zéro', () => {
  it('un seul appel abandonedCheckoutsCount, fenêtre [maintenant − 30 j, …[ entre apostrophes ; exact ou plafonné', async () => {
    const exact = simule([jetonU2, graphqlU2(({ op }) => { assert.equal(op, 'PaniersAbandonnes'); return { abandonedCheckoutsCount: { count: 37, precision: 'EXACT' } }; })]);
    assert.deepEqual(await lirePaniersAbandonnes(ENV_SHOPIFY, NOW, { fetch: exact.fetch }), { etat: 'ok', valeur: { nombre: 37, exact: true, jours: 30 } });
    const corps = appelsGraphql(exact.appels).map(lireCorps);
    assert.equal(corps.length, 1);
    assert.equal(corps[0]!.variables.recherche, "created_at:>='2026-10-14T12:00:00Z'");
    viderJetons();
    const plafond = simule([jetonU2, graphqlU2(() => ({ abandonedCheckoutsCount: { count: 10000, precision: 'AT_LEAST' } }))]);
    assert.deepEqual(await lirePaniersAbandonnes(ENV_SHOPIFY, NOW, { fetch: plafond.fetch }), { etat: 'ok', valeur: { nombre: 10000, exact: false, jours: 30 } });
  });

  it('forme inattendue, refus ou boutique non configurée : indisponible, aucun nombre', async () => {
    const vide = simule([jetonU2, graphqlU2(() => ({ abandonedCheckoutsCount: null }))]);
    assert.equal((await lirePaniersAbandonnes(ENV_SHOPIFY, NOW, { fetch: vide.fetch })).etat, 'indisponible');
    viderJetons();
    const refus = simule([jetonU2, [/graphql/, () => json({ errors: [{ message: 'Access denied' }] }, 403)]]);
    assert.equal((await lirePaniersAbandonnes(ENV_SHOPIFY, NOW, { fetch: refus.fetch })).etat, 'indisponible');
    viderJetons();
    const sans = simule([]);
    assert.deepEqual(await lirePaniersAbandonnes({}, NOW, { fetch: sans.fetch }), { etat: 'indisponible', raison: 'non_configure', code: null });
    assert.equal(sans.appels.length, 0);
  });
});

describe('U2 · colis immobiles sur toute la boutique (base, lecture seule)', () => {
  const J = 86_400_000;
  const il = (jours: number): Date => new Date(NOW.getTime() - jours * J);
  const ligne = (commande: string, etat: number, depuis: number, vue = 0, expeditions: ColisEnRoute['expeditions'] = null): ColisEnRoute => ({ commande, etat, etatDepuis: il(depuis), derniereVue: il(vue), expeditions });
  const exp = (date: string | null) => [{ etat: 'Expédiée', codeEtat: 40, colis: [{ transporteur: 'COL_EXP', numeroSuivi: 'X', etat: 'x', codeEtat: 50, dateExpedition: date }] }];

  it('immobile = jours depuis l\'état (55, 60) ou depuis la date d\'expédition (40, quand elle est gardée) ; seuil 5 j inclus ; les plus anciens d\'abord', () => {
    const r = colisImmobiles([
      ligne('#1', 40, 2, 0, exp('2026-11-01')), // état vu hier mais expédié il y a 12 j : immobile 12 j
      ligne('#2', 55, 5), ligne('#3', 60, 4), ligne('#4', 40, 9, 0, exp(null)), ligne('#5', 40, 1, 0, exp('2026-11-12')),
    ], NOW);
    assert.deepEqual([r.nombre, r.enRoute, r.joursMax, r.commandes, r.seuilJours, r.partiel], [3, 5, 12, ['#1', '#4', '#2'], 5, false]);
    assert.deepEqual(colisImmobiles([], NOW), { nombre: 0, seuilJours: 5, enRoute: 0, enlevements: 0, suiviInterrompu: { nombre: 0, seuilJours: 15, joursMax: null, commandes: [] }, joursMax: null, commandes: [], derniereObservation: null, partiel: false });
  });

  const enl = (code: string | null, n = 1) => [{ etat: 'Expédiée', codeEtat: 40, colis: Array.from({ length: n }, () => ({ transporteur: code, numeroSuivi: null, etat: null, codeEtat: 40, dateExpedition: '2026-10-01' })) }];

  it('enlèvement à l\'entrepôt : exclu d\'après le code transporteur ENL_, même avec un n° standard ; compté à part, jamais listé', () => {
    const r = colisImmobiles([
      ligne('#15000', 40, 30, 0, enl('ENL_COL')), // n° standard, code ENL : écarté
      ligne('#CMDSORTIEBXRU', 40, 30, 0, enl('ENL_COL')), ligne('#S-CONSO', 55, 30, 0, enl('ENL_COL', 2)),
      ligne('#15001', 55, 8, 0, enl('COL_EXP')), // même n° standard, vrai transporteur : compté
    ], NOW);
    assert.deepEqual([r.nombre, r.enRoute, r.enlevements, r.commandes, r.suiviInterrompu.nombre], [1, 1, 3, ['#15001'], 0]);
  });

  it('#14975BIS (réexpédition Chronopost CHR_13P) est un vrai colis : compté ; ENL mêlé à un autre transporteur : pas un enlèvement ; entrée absente ou vide : pas un enlèvement', () => {
    const mixte = [{ etat: 'x', codeEtat: 55, colis: [{ transporteur: 'ENL_COL', numeroSuivi: null, etat: null, codeEtat: 55, dateExpedition: null }, { transporteur: 'CHR_13P', numeroSuivi: 'X', etat: null, codeEtat: 55, dateExpedition: null }] }];
    const r = colisImmobiles([ligne('#14975BIS', 55, 9, 0, enl('CHR_13P')), ligne('#2', 55, 9, 0, mixte), ligne('#3', 55, 9, 0, null), ligne('#4', 55, 9, 0, []), ligne('#5', 55, 9, 0, enl(null))], NOW);
    assert.deepEqual([r.nombre, r.enlevements, r.commandes.length], [5, 0, 5]);
  });

  it('état 40 : bornes du suivi interrompu (14 et 15 jours restent immobiles, 16 jours sort du compte) ; 55 et 60 inchangés à 40 jours', () => {
    const e = (j: number) => exp(il(j).toISOString().slice(0, 10));
    const r = colisImmobiles([
      ligne('#14', 40, 14, 0, e(14)), ligne('#15', 40, 15, 0, e(15)), ligne('#16', 40, 16, 0, e(16)), ligne('#60j', 40, 60, 0, e(60)),
      ligne('#55', 55, 40), ligne('#60', 60, 40),
    ], NOW);
    assert.deepEqual([r.nombre, r.commandes, r.enRoute], [4, ['#55', '#60', '#15', '#14'], 4]);
    assert.deepEqual([r.suiviInterrompu.nombre, r.suiviInterrompu.commandes, r.suiviInterrompu.joursMax, r.suiviInterrompu.seuilJours], [2, ['#60j', '#16'], 60, 15]);
    assert.equal(r.joursMax, 40);
  });

  it('suivi interrompu : replié sur la première vue de l\'état quand aucune date d\'expédition n\'est gardée ; plafonné à COMMANDES_LISTEES_MAX', () => {
    const r = colisImmobiles([ligne('#A', 40, 20, 0, null), ...Array.from({ length: 25 }, (_, i) => ligne(`#B${String(i).padStart(2, '0')}`, 40, 30, 0, exp('2026-10-01')))], NOW);
    assert.equal(r.suiviInterrompu.nombre, 26);
    assert.equal(r.suiviInterrompu.commandes.length, 20);
    assert.equal(r.suiviInterrompu.commandes[0], '#B00');
    assert.equal(r.nombre, 0);
  });

  it('plus de 5 000 lignes : partiel ; fraîcheur de la mesure rendue', () => {
    const beaucoup = Array.from({ length: 5001 }, (_, i) => ligne(`#${i}`, 55, 10, 1));
    const r = colisImmobiles(beaucoup, NOW);
    assert.deepEqual([r.partiel, r.enRoute, r.nombre, r.commandes.length, r.derniereObservation?.toISOString()], [true, 5000, 5000, 20, il(1).toISOString()]);
  });

  it('la requête : états 40, 55, 60 seulement, lignes revues dans les 3 derniers jours, jointure sur l\'état Futurlog gardé, lecture seule', () => {
    const db = drizzle.mock({ schema: schemaBase });
    const q = requeteColisEnRoute(db, NOW).toSQL();
    assert.match(q.sql, /^select "observations_colis"\."commande", "observations_colis"\."etat", "observations_colis"\."etat_depuis", "observations_colis"\."derniere_vue", "etats_futurlog"\."expeditions" from "observations_colis" left join "etats_futurlog" on/);
    assert.match(q.sql, /"observations_colis"\."etat" in \(\$1, \$2, \$3\) and "observations_colis"\."derniere_vue" >= \$4/);
    assert.match(q.sql, /limit \$5$/);
    assert.deepEqual(q.params.slice(0, 3), [40, 55, 60]);
    assert.equal(new Date(String(q.params[3])).toISOString(), il(3).toISOString());
    assert.equal(q.params[4], 5001);
    assert.doesNotMatch(q.sql, /insert|update|delete/i);
  });

  it('échec de la base : indisponible (jamais zéro) ; délai : indisponible', async () => {
    const casse = { select: () => { throw new Error('base coupée'); } } as never;
    assert.deepEqual(await lireColisImmobiles(casse, NOW), { etat: 'indisponible', raison: 'erreur', code: null });
    const muette = { select: () => ({ from: () => ({ leftJoin: () => ({ where: () => ({ orderBy: () => ({ limit: () => new Promise(() => {}) }) }) }) }) }) } as never;
    assert.deepEqual(await lireColisImmobiles(muette, NOW, { delaiMs: 30 }), { etat: 'indisponible', raison: 'delai', code: null });
  });
});

// Même lecture contre une vraie base Postgres : jouée seulement quand SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée.
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
describe('U2 · colis immobiles sur une vraie base', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const il = (jours: number): Date => new Date(NOW.getTime() - jours * 86_400_000);
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate observations_colis, etats_futurlog`;
    const obs = (commande: string, etat: number, depuis: number, vue: number) => ({ commande, etat, colise: true, premiereVue: il(30), derniereVue: il(vue), etatDepuis: il(depuis), coliseDepuis: il(30) });
    await base.db.insert(schemaBase.observationsColis).values([
      obs('#1', 40, 2, 0), obs('#2', 55, 6, 1), obs('#3', 60, 4, 0), obs('#4', 90, 20, 0), obs('#5', 55, 40, 20), obs('#6', 40, 8, 0),
    ]);
    await base.db.insert(schemaBase.etatsFuturlog).values({ commande: '#1', vuLe: il(0), expeditions: [{ etat: 'Expédiée', codeEtat: 40, colis: [{ transporteur: 'COL_EXP', numeroSuivi: 'X', etat: 'x', codeEtat: 50, dateExpedition: '2026-11-01' }] }] });
  });
  after(async () => { await base.fermer(); });

  it('#1 (expédié il y a 12 j), #2 (55, 6 j), #6 (40 sans date, 8 j) immobiles ; #3 trop récent, #4 livré, #5 plus revu depuis 20 j : absents', async () => {
    const r = await lireColisImmobiles(base.db, NOW);
    assert.ok(r.etat === 'ok');
    assert.deepEqual([r.valeur.nombre, r.valeur.enRoute, r.valeur.commandes, r.valeur.joursMax], [3, 4, ['#1', '#6', '#2'], 12]);
  });
});

describe('Shopify fiable · annulation au délai et raison « quota »', () => {
  const jeton = () => json({ access_token: 'jeton-fictif', expires_in: 86399, scope: 'read_orders' });
  const cout = (demande: number, disponible: number, restauration: number) => ({ cost: { requestedQueryCost: demande, actualQueryCost: demande, throttleStatus: { maximumAvailable: 1000, currentlyAvailable: disponible, restoreRate: restauration } } });

  it('au délai, la lecture est annulée : signal interrompu, aucune requête de plus après coup', async () => {
    reessaisShopify.max = 3;
    reessaisShopify.attenteBaseMs = 0;
    let signal: AbortSignal | null | undefined;
    const lent = simule([
      [/oauth/, jeton],
      [/graphql/, (a) => new Promise<Response>((_, rejeter) => {
        signal = a.init.signal;
        signal?.addEventListener('abort', () => rejeter(new Error('annulé')));
      })],
    ]);
    const r = await lireNombreCommandes(ENV_SHOPIFY, { fetch: lent.fetch, delaiMs: 50 });
    assert.deepEqual(r, { etat: 'indisponible', raison: 'delai', code: null });
    await new Promise((fin) => setTimeout(fin, 150));
    assert.equal(signal?.aborted, true, 'la requête abandonnée est coupée');
    assert.equal(lent.appels.filter((a) => /graphql/.test(a.url)).length, 1, 'aucun réessai après le délai');
  });

  it('THROTTLED dont l\'attente dépasse le temps restant : raison « quota » tout de suite (code THROTTLED), pas « delai »', async () => {
    reessaisShopify.max = 3;
    const f = simule([
      [/oauth/, jeton],
      [/graphql/, () => json({ errors: [{ extensions: { code: 'THROTTLED' } }], extensions: cout(600, 0, 50) })], // 12 s à attendre
    ]);
    const debut = Date.now();
    assert.deepEqual(await lireNombreCommandes(ENV_SHOPIFY, { fetch: f.fetch, delaiMs: 2_000 }), { etat: 'indisponible', raison: 'quota', code: 'THROTTLED' });
    assert.ok(Date.now() - debut < 500);
    assert.equal(f.appels.filter((a) => /graphql/.test(a.url)).length, 1);
  });

  it('borner : une lecture qui rejette après le délai ne laisse aucun rejet non traité', async () => {
    let rejeter: (e: Error) => void = () => {};
    const r = await borner(() => new Promise<number>((_, rej) => { rejeter = rej; }), 20);
    assert.equal(r.etat === 'indisponible' && r.raison, 'delai');
    rejeter(new Error('tard'));
    await new Promise((fin) => setTimeout(fin, 20));
  });
});

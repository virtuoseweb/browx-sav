// Lectures de l'agrégat quotidien des ventes (connectors/shopify.ts, fin du fichier) avec un faux fetch : aucun appel réseau. Documents « query » seuls et
// sans donnée personnelle, filtre `>=`, tri par mise à jour, jour lu en entier ou rien, lignes au-delà de la dixième, quantité restante, montant d'origine,
// taille de page sous la capacité du seau.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  COMMANDES_PAR_PAGE_JOUR, COUT_DEMANDE_PAGE_JOUR, COUT_DEMANDE_PAGE_MISES_A_JOUR, COUT_DEMANDE_PAGE_SUPPLEMENT, PLAFOND_COUT, RESERVE_POINTS,
  capaciteDuSeau, commandesDuJour, commandesMisesAJour, commandesParPageJour, coutPageJour, decoderCapacite, decoderCommandeDuJour, reessaisShopify, sonderMisesAJour,
} from './shopify.ts';
import type { CommandeTouchee, ConfigShopify } from './shopify.ts';

interface Appel { query: string; variables: Record<string, unknown> }
const json = (corps: unknown): Response => new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });
function simule(reponses: ((a: Appel) => unknown)[]): { config: ConfigShopify; appels: Appel[] } {
  const appels: Appel[] = [];
  const f = (async (_url: string | URL | Request, init?: RequestInit) => {
    const corps = JSON.parse(String(init?.body)) as Appel;
    appels.push(corps);
    const r = reponses[appels.length - 1];
    if (r === undefined) throw new Error(`appel inattendu n° ${appels.length}`);
    return json(r(corps));
  }) as typeof fetch;
  return { config: { handle: 'boutique-fictive', clientId: 'i', clientSecret: 's', version: '2026-07', fetch: f }, appels };
}
const cout = (maximum = 1000, disponible = 900) => ({ cost: { requestedQueryCost: 10, actualQueryCost: 5, throttleStatus: { maximumAvailable: maximum, currentlyAvailable: disponible, restoreRate: 50 } } });
const gid = (t: string, n: number) => `gid://shopify/${t}/${n}`;
const ligne = (titre: string, courante: number, produit: number | null = 7, quantite = courante) => ({ title: titre, quantity: quantite, currentQuantity: courante, product: produit === null ? null : { id: gid('Product', produit) } });
const commande = (n: number, o: Record<string, unknown> = {}, lignes: unknown[] = [ligne('Gel', 1)], suite = false) => ({
  id: gid('Order', n), createdAt: '2026-11-10T10:00:00Z', cancelledAt: null,
  totalPriceSet: { shopMoney: { amount: '100.00', currencyCode: 'EUR' } }, currentTotalPriceSet: { shopMoney: { amount: '80.00', currencyCode: 'EUR' } },
  totalRefundedSet: { shopMoney: { amount: '20.00' } }, lineItems: { nodes: lignes, pageInfo: { hasNextPage: suite } }, ...o,
});
const page = (nodes: unknown[], suite = false, fin: string | null = null, extensions: unknown = cout()) => ({ data: { orders: { nodes, pageInfo: { hasNextPage: suite, endCursor: fin } } }, extensions });
const DEBUT = new Date('2026-11-09T23:00:00Z');
const FIN = new Date('2026-11-10T23:00:00Z');
const toujours = () => true;

beforeEach(() => { reessaisShopify.max = 0; reessaisShopify.attenteBaseMs = 0; });

describe('coût demandé et taille de page', () => {
  it('une page de 20 commandes de 10 lignes demande 542 points ; un supplément de lignes 103 ; une page de mises à jour 252, tous sous le plafond', () => {
    assert.equal(COUT_DEMANDE_PAGE_JOUR, 2 + 20 * (1 + 2 + 2 + 2 + 10 * 2));
    assert.equal(COUT_DEMANDE_PAGE_JOUR, 542);
    assert.equal(COUT_DEMANDE_PAGE_SUPPLEMENT, 103);
    assert.equal(COUT_DEMANDE_PAGE_MISES_A_JOUR, 252);
    assert.ok(Math.max(COUT_DEMANDE_PAGE_JOUR, COUT_DEMANDE_PAGE_SUPPLEMENT, COUT_DEMANDE_PAGE_MISES_A_JOUR) <= PLAFOND_COUT);
  });

  it('la taille de page garde le coût demandé sous (capacité du seau − réserve) ; seau trop petit : 0, aucune lecture', () => {
    assert.equal(commandesParPageJour(1000), COMMANDES_PAR_PAGE_JOUR);
    assert.equal(commandesParPageJour(null), COMMANDES_PAR_PAGE_JOUR);
    for (const capacite of [1000, 2000, 700, 600, 500, 430, 428, 427]) {
      const n = commandesParPageJour(capacite);
      if (n > 0) assert.ok(coutPageJour(n) <= capacite - RESERVE_POINTS, `${capacite} : ${coutPageJour(n)} points demandés`);
      if (n > 0 && n < COMMANDES_PAR_PAGE_JOUR) assert.ok(coutPageJour(n + 1) > capacite - RESERVE_POINTS, `${capacite} : une commande de plus ne tiendrait pas`);
    }
    assert.equal(commandesParPageJour(600), 7);
    assert.equal(commandesParPageJour(RESERVE_POINTS), 0);
  });

  it('le décodeur de capacité lit throttleStatus.maximumAvailable ; absent ou illisible : null', () => {
    assert.equal(decoderCapacite(cout(2000)), 2000);
    assert.equal(decoderCapacite(undefined), null);
    assert.equal(decoderCapacite({ cost: { throttleStatus: { maximumAvailable: '1000' } } }), null);
  });

  it('capaciteDuSeau : une requête à un point, la capacité et les points disponibles lus dans la réponse', async () => {
    const { config, appels } = simule([() => ({ data: { shop: { id: gid('Shop', 1) } }, extensions: cout(2000, 1900) })]);
    const r = await capaciteDuSeau(config, 'jeton');
    assert.equal(r.maximum, 2000);
    assert.equal(r.cout.disponible, 1900);
    assert.match(appels[0]!.query, /^query /);
  });
});

describe('commandesMisesAJour', () => {
  const touchee = (c: string, u: string) => ({ createdAt: c, updatedAt: u });

  it('filtre updated_at:>= (inclus), tri par mise à jour, créée et mise à jour seulement ; les pages arrivent dans l\'ordre et surPage est attendue avant la suivante', async () => {
    const journal: string[] = [];
    const { config, appels } = simule([
      () => { journal.push('requete 1'); return page([touchee('2026-11-01T10:00:00Z', '2026-11-15T09:00:00Z')], true, 'c1=='); },
      () => { journal.push('requete 2'); return page([touchee('2026-11-14T10:00:00Z', '2026-11-15T09:30:00Z')]); },
    ]);
    const lues: CommandeTouchee[][] = [];
    const r = await commandesMisesAJour(config, 'jeton', new Date('2026-11-15T09:57:30Z'), {
      pagesMax: 10, continuer: toujours, surPage: async (p) => { journal.push('page'); lues.push(p); },
    });
    assert.deepEqual(r, { complet: true, pages: 2 });
    assert.deepEqual(journal, ['requete 1', 'page', 'requete 2', 'page']);
    assert.equal(appels[0]!.variables.recherche, 'updated_at:>=\'2026-11-15T09:57:30Z\'');
    assert.match(appels[0]!.query, /sortKey: UPDATED_AT/);
    assert.match(appels[0]!.query, /nodes \{ createdAt updatedAt \}/);
    assert.equal(appels[1]!.variables.apres, 'c1==');
    assert.deepEqual(lues.map((p) => p.map((c) => c.misAJourLe.toISOString())), [['2026-11-15T09:00:00.000Z'], ['2026-11-15T09:30:00.000Z']]);
  });

  it('borne de pages ou de temps : arrêt, complet faux, jamais une page de plus', async () => {
    const un = simule([() => page([touchee('2026-11-01T10:00:00Z', '2026-11-15T09:00:00Z')], true, 'c1==')]);
    assert.deepEqual(await commandesMisesAJour(un.config, 'j', new Date(), { pagesMax: 1, continuer: toujours, surPage: async () => {} }), { complet: false, pages: 1 });
    const deux = simule([() => page([touchee('2026-11-01T10:00:00Z', '2026-11-15T09:00:00Z')], true, 'c1==')]);
    assert.deepEqual(await commandesMisesAJour(deux.config, 'j', new Date(), { pagesMax: 9, continuer: () => false, surPage: async () => {} }), { complet: false, pages: 1 });
    assert.equal(un.appels.length + deux.appels.length, 2);
  });

  it('une réponse illisible (date manquante) fait échouer la lecture', async () => {
    const { config } = simule([() => page([{ createdAt: '2026-11-01T10:00:00Z' }])]);
    await assert.rejects(commandesMisesAJour(config, 'j', new Date(), { pagesMax: 1, continuer: toujours, surPage: async () => {} }), /illisible/);
  });
});

describe('commandesDuJour', () => {
  it('minuit à minuit : created_at:>= début et created_at:< fin (la borne de fin exclue)', async () => {
    const { config, appels } = simule([() => page([])]);
    await commandesDuJour(config, 'j', DEBUT, FIN, { pagesMax: 5, continuer: toujours });
    assert.equal(appels[0]!.variables.recherche, 'created_at:>=\'2026-11-09T23:00:00Z\' created_at:<\'2026-11-10T23:00:00Z\'');
  });

  it('garde : une commande que Shopify renvoie hors de [début, fin) n\'est jamais comptée (filtre élargi à la veille, sonde du 2026-11-15)', async () => {
    const { config } = simule([() => page([commande(1, { createdAt: '2026-11-09T22:59:59Z' }), commande(2), commande(3, { createdAt: '2026-11-10T23:00:00Z' })])]);
    const r = await commandesDuJour(config, 'j', DEBUT, FIN, { pagesMax: 5, continuer: toujours });
    assert.equal(r.commandes.length, 1);
    assert.equal(r.commandes[0]!.creeeLe, '2026-11-10T10:00:00Z');
  });

  it('montant d\'origine (totalPriceSet), quantité restante (currentQuantity), remboursement à part ; jamais currentTotalPriceSet ni quantity', async () => {
    const { config, appels } = simule([() => page([commande(1, {}, [ligne('Gel', 1, 7, 3)])])]);
    const r = await commandesDuJour(config, 'j', DEBUT, FIN, { pagesMax: 5, continuer: toujours });
    assert.equal(r.complet, true);
    assert.equal(r.commandes[0]!.total?.montant, '100.00');
    assert.equal(r.commandes[0]!.rembourse, '20.00');
    assert.deepEqual(r.commandes[0]!.lignes, [{ produitId: 7, titre: 'Gel', quantite: 1 }]);
    assert.match(appels[0]!.query, /totalPriceSet/);
    assert.match(appels[0]!.query, /currentQuantity/);
    assert.doesNotMatch(appels[0]!.query, /currentTotalPriceSet|\bquantity\b/);
  });

  it('un produit supprimé (product null) : identifiant nul ; un identifiant de produit illisible fait échouer la lecture', async () => {
    const ok = simule([() => page([commande(1, {}, [ligne('Gel supprimé', 2, null)])])]);
    assert.equal((await commandesDuJour(ok.config, 'j', DEBUT, FIN, { pagesMax: 5, continuer: toujours })).commandes[0]!.lignes[0]!.produitId, null);
    assert.throws(() => decoderCommandeDuJour(commande(1, {}, [{ title: 'x', currentQuantity: 1, product: { id: 'n importe quoi' } }])), /illisible/);
  });

  it('une commande de plus de dix lignes : toutes les lignes sont relues par order(id) avec after (la 11e n\'est pas perdue)', async () => {
    const dix = Array.from({ length: 10 }, (_, i) => ligne(`P${i}`, 1, 100 + i));
    const cinquante = Array.from({ length: 50 }, (_, i) => ligne(`P${i}`, 1, 100 + i));
    const reste = [ligne('P50', 1, 150), ligne('P51', 4, 151)];
    const { config, appels } = simule([
      () => page([commande(1, {}, dix, true), commande(2)]),
      () => ({ data: { order: { lineItems: { nodes: cinquante, pageInfo: { hasNextPage: true, endCursor: 'l1==' } } } }, extensions: cout() }),
      () => ({ data: { order: { lineItems: { nodes: reste, pageInfo: { hasNextPage: false, endCursor: null } } } }, extensions: cout() }),
    ]);
    const r = await commandesDuJour(config, 'j', DEBUT, FIN, { pagesMax: 10, continuer: toujours });
    assert.equal(r.complet, true);
    assert.equal(r.commandes.length, 2);
    assert.equal(r.commandes[0]!.lignes.length, 52);
    assert.equal(r.commandes[0]!.lignes.reduce((s, l) => s + l.quantite, 0), 55);
    assert.equal(r.commandes[1]!.lignes.length, 1);
    assert.equal(appels[1]!.variables.id, gid('Order', 1));
    assert.equal(appels[1]!.variables.apres, null);
    assert.equal(appels[2]!.variables.apres, 'l1==');
    assert.match(appels[1]!.query, /order\(id: \$id\)/);
    assert.match(appels[1]!.query, /lineItems\(first: 50, after: \$apres\)/);
  });

  it('borne de pages atteinte : jour NON lu en entier (complet faux), l\'appelant n\'écrit rien', async () => {
    const { config, appels } = simule([() => page([commande(1)], true, 'c1==')]);
    const r = await commandesDuJour(config, 'j', DEBUT, FIN, { pagesMax: 1, continuer: toujours });
    assert.equal(r.complet, false);
    assert.equal(appels.length, 1);
    const dans = simule([() => page([commande(1, {}, [ligne('P', 1)], true)])]);
    assert.equal((await commandesDuJour(dans.config, 'j', DEBUT, FIN, { pagesMax: 1, continuer: toujours })).complet, false);
  });

  it('temps épuisé (continuer faux) : complet faux', async () => {
    const { config } = simule([() => page([commande(1)], true, 'c1==')]);
    assert.equal((await commandesDuJour(config, 'j', DEBUT, FIN, { pagesMax: 9, continuer: () => false })).complet, false);
  });

  it('la page demandée tient sous la capacité du seau moins la réserve ; seau trop petit : refus net, aucune requête', async () => {
    for (const capacite of [1000, 700, 600]) {
      const { config, appels } = simule([() => page([])]);
      await commandesDuJour(config, 'j', DEBUT, FIN, { pagesMax: 5, continuer: toujours, capacite });
      const n = appels[0]!.variables.n as number;
      assert.ok(coutPageJour(n) <= capacite - RESERVE_POINTS, `${capacite} : ${n} commandes, ${coutPageJour(n)} points`);
    }
    const { config, appels } = simule([]);
    await assert.rejects(commandesDuJour(config, 'j', DEBUT, FIN, { pagesMax: 5, continuer: toujours, capacite: 300 }), /seau de points/);
    assert.equal(appels.length, 0);
  });

  it('documents en lecture seule et sans donnée personnelle : aucun mutation, e-mail, client, adresse, téléphone, nom', async () => {
    const m = simule([() => page([touchee()])]);
    function touchee() { return { createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-15T09:00:00Z' }; }
    await commandesMisesAJour(m.config, 'j', new Date(), { pagesMax: 1, continuer: toujours, surPage: async () => {} });
    const j = simule([() => page([commande(1, {}, [ligne('P', 1)], true)]), () => ({ data: { order: { lineItems: { nodes: [ligne('P', 1)], pageInfo: { hasNextPage: false, endCursor: null } } } }, extensions: cout() })]);
    await commandesDuJour(j.config, 'j', DEBUT, FIN, { pagesMax: 5, continuer: toujours });
    const c = simule([() => ({ data: { shop: { id: 'x' } }, extensions: cout() })]);
    await capaciteDuSeau(c.config, 'j');
    for (const a of [...m.appels, ...j.appels, ...c.appels]) {
      assert.match(a.query, /^query \w+/);
      assert.doesNotMatch(a.query, /mutation|email|customer|shippingAddress|billingAddress|phone|\bname\b|\bnote\b/i, a.query);
    }
  });
});

describe('sonde de l\'hypothèse updatedAt (lecture seule)', () => {
  const MAINTENANT = new Date('2026-11-13T15:07:00Z');
  const rembourse = (maj: string, remb: string) => ({ updatedAt: maj, cancelledAt: null, refunds: [{ createdAt: remb }] });

  it('l\'échantillon ne dépend pas de la variable testée : tri par date de CRÉATION sur 60 jours, 100 commandes, jamais par updatedAt', async () => {
    const { config, appels } = simule([() => ({ data: { orders: { nodes: [] } }, extensions: cout() }), () => ({ data: { orders: { nodes: [] } }, extensions: cout() })]);
    await sonderMisesAJour(config, 'j', MAINTENANT);
    assert.equal(appels.length, 2);
    for (const a of appels) {
      assert.match(a.query, /sortKey: CREATED_AT/);
      assert.doesNotMatch(a.query, /sortKey: UPDATED_AT/);
      assert.match(a.query, /first: 100/);
      assert.match(String(a.variables.recherche), /created_at:>='2026-09-14T\d\d:\d\d:\d\dZ'/);
      assert.doesNotMatch(a.query, /email|customer|shippingAddress|phone|mutation/i);
    }
  });

  it('une commande remboursée dont updatedAt est ANCIEN reste dans l\'échantillon et réfute l\'hypothèse (enRetard)', async () => {
    const reponse = { data: { orders: { nodes: [rembourse('2026-10-01T10:00:00Z', '2026-10-20T10:00:00Z'), rembourse('2026-10-21T10:00:00Z', '2026-10-20T10:00:00Z'), { updatedAt: '2026-10-02T00:00:00Z', cancelledAt: null, refunds: [] }] } }, extensions: cout() };
    const { config } = simule([() => reponse, () => ({ data: { orders: { nodes: [] } }, extensions: cout() })]);
    const s = await sonderMisesAJour(config, 'j', MAINTENANT);
    assert.deepEqual(s.remboursees, { lues: 3, evenements: 2, enRetard: 1 });
    assert.deepEqual(s.annulees, { lues: 0, evenements: 0, enRetard: 0 });
  });
});

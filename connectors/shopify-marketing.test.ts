// Module Marketing (lot M1) : listes préétablies et lecture des destinataires dans Shopify, par fetch bouchonné (aucun appel réseau). Données fictives.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CODES_LISTES, LISTES_MARKETING, PLAFOND_DESTINATAIRES, abonneesDeLaListe, decoderDestinataire, destinatairesParIds, listeDeCode } from './shopify-marketing.ts';
import { ErreurShopify, requeteSegment } from './shopify.ts';
import type { ConfigShopify } from './shopify.ts';
import { CODES_LISTES_MARKETING } from '../store/schema-marketing.ts';

const JETON = 'jeton-fictif-marketing';
const json = (corps: unknown, statut = 200): Response => new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });
function fauxFetch(reponses: Response[]): { fetch: typeof fetch; corps: { query: string; variables: Record<string, unknown> }[] } {
  const corps: { query: string; variables: Record<string, unknown> }[] = [];
  const f = (async (_url: string | URL | Request, init?: RequestInit) => {
    corps.push(JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> });
    return reponses[Math.min(corps.length - 1, reponses.length - 1)]!.clone();
  }) as typeof fetch;
  return { fetch: f, corps };
}
const config = (f: typeof fetch): ConfigShopify => ({ handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-07', fetch: f });
const client = (id: number, extra: Record<string, unknown> = {}) => ({
  id: `gid://shopify/Customer/${id}`, firstName: 'Camille', defaultEmailAddress: { emailAddress: `Cliente${id}@Exemple.test`, marketingState: 'SUBSCRIBED' }, ...extra,
});

describe('listes préétablies', () => {
  it('cinq listes, codes égaux à la liste fermée de la base, critère en clair, ShopifyQL composé par le connecteur (jamais écrit ici)', () => {
    assert.deepEqual([...CODES_LISTES], ['reachat', 'une_commande', 'meilleures', 'inactives', 'nouvelles_mois']);
    assert.deepEqual([...CODES_LISTES_MARKETING], [...CODES_LISTES]);
    const requetes = Object.fromEntries(LISTES_MARKETING.map((l) => [l.code, requeteSegment(l.segment, { ...l.filtres, abonneesEmail: true })]));
    assert.deepEqual(requetes, {
      reachat: "number_of_orders >= 1 AND number_of_orders >= 2 AND last_order_date >= -180d AND last_order_date < -60d AND email_subscription_status = 'SUBSCRIBED'",
      une_commande: "number_of_orders >= 1 AND number_of_orders = 1 AND last_order_date >= -365d AND last_order_date < -90d AND email_subscription_status = 'SUBSCRIBED'",
      meilleures: "amount_spent >= 1000 AND last_order_date >= -365d AND email_subscription_status = 'SUBSCRIBED'",
      inactives: "number_of_orders >= 1 AND last_order_date < -365d AND email_subscription_status = 'SUBSCRIBED'",
      nouvelles_mois: "number_of_orders >= 1 AND first_order_date >= -30d AND email_subscription_status = 'SUBSCRIBED'",
    });
    for (const l of LISTES_MARKETING) assert.ok(l.critere.length > 20 && l.nom !== '' && !/—/.test(l.critere + l.nom + l.but), l.code);
    assert.equal(listeDeCode('reachat')?.code, 'reachat');
    for (const c of ['', 'tous', '__proto__', 'REACHAT']) assert.equal(listeDeCode(c), null, c);
  });
});

describe('« Nouvelles clientes du mois » (suite M1 du lot M2)', () => {
  it('première commande dans les 30 jours, revenue depuis ou non : first_order_date, jamais « une seule commande »', () => {
    const l = listeDeCode('nouvelles_mois')!;
    const q = requeteSegment(l.segment, l.filtres);
    assert.match(q, /\bfirst_order_date >= -30d\b/);
    assert.doesNotMatch(q, /number_of_orders = 1|last_order_date/, 'une nouvelle cliente déjà revenue reste dans la liste');
    assert.throws(() => requeteSegment('acheteurs', { premiere: 'moins_90j' as never }), /période/);
  });
});

describe('destinataires : décodage', () => {
  it('adresse en minuscules, prénom, consentement relu ; état inconnu ou adresse absente gardés comme tels, jamais inventés', () => {
    assert.deepEqual(decoderDestinataire(client(12)), { id: '12', email: 'cliente12@exemple.test', prenom: 'Camille', consentement: 'SUBSCRIBED' });
    assert.deepEqual(decoderDestinataire(client(3, { firstName: '  ', defaultEmailAddress: null })), { id: '3', email: null, prenom: null, consentement: 'inconnu' });
    assert.equal(decoderDestinataire(client(3, { defaultEmailAddress: { emailAddress: 'a@b.test', marketingState: 'AUTRE' } })).consentement, 'inconnu');
    assert.equal(decoderDestinataire(client(3, { defaultEmailAddress: { emailAddress: 'a@b.test', marketingState: 'UNSUBSCRIBED' } })).consentement, 'UNSUBSCRIBED');
    for (const id of ['gid://shopify/CustomerSegmentMember/1', '12', null]) assert.throws(() => decoderDestinataire(client(1, { id })), (e: ErreurShopify) => e.code === 'forme_inattendue');
  });

  it('par identifiants : une requête nodes(ids:) dédiée, client supprimé absent, identifiant invalide refusé avant tout appel', async () => {
    const { fetch, corps } = fauxFetch([json({ data: { nodes: [client(7), null, {}] } })]);
    const lus = await destinatairesParIds(config(fetch), JETON, ['7', '8', '9', '7']);
    assert.deepEqual([...lus.keys()], ['7']);
    assert.match(corps[0]!.query, /nodes\(ids: \$ids\) \{ \.\.\. on Customer \{ id firstName defaultEmailAddress \{ emailAddress marketingState \} \} \}/);
    assert.deepEqual(corps[0]!.variables, { ids: ['gid://shopify/Customer/7', 'gid://shopify/Customer/8', 'gid://shopify/Customer/9'] });
    const rien = fauxFetch([json({})]);
    await assert.rejects(destinatairesParIds(config(rien.fetch), JETON, ['1 OR 1']), (e: ErreurShopify) => e.code === 'argument_invalide');
    assert.equal(rien.corps.length, 0);
    assert.equal((await destinatairesParIds(config(rien.fetch), JETON, [])).size, 0);
  });
});

describe('abonnées d\'une liste', () => {
  const page = (ids: number[], total: number, suite: string | null) => json({ data: { customerSegmentMembers: {
    totalCount: total, edges: ids.map((id) => ({ node: { id: `gid://shopify/CustomerSegmentMember/${id}`, numberOfOrders: '2', amountSpent: null, lastOrderId: null } })),
    pageInfo: { hasNextPage: suite !== null, endCursor: suite ?? 'fin' } } } });
  const fiches = (ids: number[]) => json({ data: { nodes: ids.map((id) => client(id)) } });

  it('segment des abonnées seulement, trié par dépense décroissante, pages suivies jusqu\'au plafond, total exact, partiel au-delà', async () => {
    const { fetch, corps } = fauxFetch([page([1, 2], 3, 'c1=='), fiches([1, 2]), page([3], 3, null), fiches([])]);
    const r = await abonneesDeLaListe(config(fetch), JETON, listeDeCode('meilleures')!);
    assert.deepEqual(r.abonnees.map((a) => [a.id, a.email]), [['1', 'cliente1@exemple.test'], ['2', 'cliente2@exemple.test'], ['3', null]]);
    assert.deepEqual([r.total, r.partiel], [3, false]);
    assert.deepEqual(corps[0]!.variables, { requete: "amount_spent >= 1000 AND last_order_date >= -365d AND email_subscription_status = 'SUBSCRIBED'", tri: 'amount_spent', inverse: true, apres: null, taille: 100 });
    assert.equal(corps[2]!.variables.apres, 'c1==');
    const coupe = fauxFetch([page([1, 2], 1500, 'c1=='), fiches([1, 2])]);
    const p = await abonneesDeLaListe(config(coupe.fetch), JETON, listeDeCode('reachat')!, 2);
    assert.deepEqual([p.abonnees.length, p.total, p.partiel, coupe.corps.length], [2, 1500, true, 2]);
    assert.equal(PLAFOND_DESTINATAIRES, 900);
  });
});

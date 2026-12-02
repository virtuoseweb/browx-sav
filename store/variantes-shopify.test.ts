// Variantes Shopify gardées (NOMS-PRODUITS-SKU-1202, migration 0081) : règle du doublon, SKU normalisé, relevé remplacé en entier seulement s'il y a quelque chose
// à garder, date de lecture écrite avec les lignes, réglage qui coupe la lecture, et le relevé réel du passage (releverRetoursEtStocks, dépôt réel, faux fetch
// Shopify) sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées). Données fictives seulement.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { ConfigShopify } from '../connectors/shopify.ts';
import { lireVariantes } from '../connectors/shopify-variantes.ts';
import type { VarianteShopify } from '../connectors/shopify-variantes.ts';
import { depotLogistiqueReel, releverRetoursEtStocks } from '../jobs/retours-stocks.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { derniereLecture, lignesVariantes, remplacerVariantes, variantesAutorisees, variantesGardees } from './logistique.ts';
import { CLE_RELEVE_VARIANTES } from './schema-logistique.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T = new Date('2026-12-02T10:05:00Z');
const muet = (): void => {};
const v = (n: number, o: Partial<VarianteShopify> = {}): VarianteShopify => ({ varianteId: n, sku: `LL000000${n}`, titreVariante: null, produitId: 100 + n, titreProduit: `Produit fictif ${n}`, statut: 'ACTIVE', ...o });

describe('lignesVariantes (sans base)', () => {
  it('SKU normalisé en clé (majuscules, sans espace) ; « Default Title » déjà retiré ; titres bornés à 300', () => {
    const { lignes } = lignesVariantes([v(1, { sku: ' ll 0000001 ', titreProduit: 'x'.repeat(400) })], T);
    assert.equal(lignes[0]!.sku, 'LL0000001');
    assert.equal(lignes[0]!.titreProduit.length, 300);
    assert.deepEqual(Object.keys(lignes[0]!), ['sku', 'varianteId', 'produitId', 'titreProduit', 'titreVariante', 'statut', 'luLe']);
  });
  it('doublon : la variante d\'un produit actif l\'emporte, quel que soit l\'ordre de lecture ; sinon la première ; chaque doublon est compté', () => {
    const archive = v(1, { sku: 'DUP', statut: 'ARCHIVED' });
    const actif = v(2, { sku: 'dup ', statut: 'ACTIVE' });
    const autre = v(3, { sku: 'DUP', statut: 'ACTIVE' });
    const a = lignesVariantes([archive, actif], T);
    assert.deepEqual([a.lignes.map((l) => l.varianteId), a.doublons], [[2], 1]);
    const b = lignesVariantes([actif, archive], T);
    assert.deepEqual([b.lignes.map((l) => l.varianteId), b.doublons], [[2], 1]);
    const c = lignesVariantes([actif, autre], T);
    assert.deepEqual([c.lignes.map((l) => l.varianteId), c.doublons], [[2], 1], 'deux actifs : la première');
    const d = lignesVariantes([archive, v(4, { sku: 'DUP', statut: 'DRAFT' })], T);
    assert.deepEqual([d.lignes.map((l) => l.varianteId), d.doublons], [[1], 1], 'aucun actif : la première');
  });
  it('variante sans SKU (absent, vide, trop long) : jamais gardée, comptée à part', () => {
    const r = lignesVariantes([v(1, { sku: null }), v(2, { sku: '  ' }), v(3, { sku: 'A'.repeat(81) }), v(4)], T);
    assert.deepEqual([r.lignes.length, r.sansSku, r.doublons], [1, 3, 0]);
  });
});

describe('variantes sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  const nettoyer = async (): Promise<void> => {
    await base.sql`truncate variantes_shopify`;
    await base.sql`delete from curseurs where cle = ${CLE_RELEVE_VARIANTES}`;
    await base.sql`delete from parametres where cle = 'connaissance_fiches_actives'`;
  };

  it('remplace le relevé en entier avec la date de lecture, doublon réglé en base ; une lecture sans SKU ne remplace rien', async () => {
    await nettoyer();
    const b = await remplacerVariantes(base.db, [v(1), v(2, { sku: 'dup' }), v(3, { sku: 'DUP', statut: 'ARCHIVED' }), v(4, { sku: null })], T);
    assert.deepEqual(b, { gardees: 2, doublons: 1, sansSku: 1 });
    const l = await variantesGardees(base.db);
    assert.deepEqual(l.lignes.map((x) => [x.sku, x.produitId]), [['DUP', 102], ['LL0000001', 101]]);
    assert.equal(l.luLe?.toISOString(), T.toISOString());
    // Relevé suivant : un SKU disparu disparaît, la date avance.
    const T2 = new Date(T.getTime() + 3_600_000);
    await remplacerVariantes(base.db, [v(1, { titreProduit: 'Renommé' })], T2);
    const m = await variantesGardees(base.db);
    assert.deepEqual(m.lignes.map((x) => [x.sku, x.titreProduit]), [['LL0000001', 'Renommé']]);
    assert.equal(m.luLe?.toISOString(), T2.toISOString());
    // Rien à garder : le dernier relevé et sa date restent.
    assert.equal(await remplacerVariantes(base.db, [], new Date(T2.getTime() + 1000)), null);
    assert.equal(await remplacerVariantes(base.db, [v(9, { sku: null })], new Date(T2.getTime() + 1000)), null);
    assert.deepEqual([(await variantesGardees(base.db)).lignes.length, (await derniereLecture(base.db, CLE_RELEVE_VARIANTES))?.toISOString()], [1, T2.toISOString()]);
  });

  it('réglage `connaissance_fiches_actives` : absent = coupé, « oui » ouvre, « non » coupe, valeur inconnue lève', async () => {
    await nettoyer();
    assert.equal(await variantesAutorisees(base.db), false);
    await base.sql`insert into parametres (cle, valeur) values ('connaissance_fiches_actives', 'oui')`;
    assert.equal(await variantesAutorisees(base.db), true);
    await base.sql`update parametres set valeur = 'non' where cle = 'connaissance_fiches_actives'`;
    assert.equal(await variantesAutorisees(base.db), false);
    await base.sql`update parametres set valeur = 'peut-être' where cle = 'connaissance_fiches_actives'`;
    await assert.rejects(variantesAutorisees(base.db));
  });

  it('relevé du passage sur le dépôt réel et un faux Shopify : coupé = aucune requête ; ouvert = relevé écrit ; panne = compte, relevé gardé', async () => {
    await nettoyer();
    let requetes = 0;
    let reponse: () => Response = () => new Response('{}', { status: 500 });
    const config: ConfigShopify = {
      handle: 'boutique-fictive', clientId: 'c', clientSecret: 's', version: '2026-07',
      fetch: (async () => { requetes++; return reponse(); }) as typeof fetch,
    };
    const lecteurs = { lireRetours: async () => [], lireStocks: async () => [], lireVariantes: () => lireVariantes(config, 'jeton-fictif', {}) };
    const page = (nodes: unknown[]) => new Response(JSON.stringify({ data: { productVariants: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } }), { status: 200, headers: { 'content-type': 'application/json' } });
    const noeud = (n: number, sku: string | null, statut = 'ACTIVE') => ({ id: `gid://shopify/ProductVariant/${n}`, sku, title: 'Default Title', product: { id: `gid://shopify/Product/${100 + n}`, title: `Produit fictif ${n}`, status: statut } });
    const depot = depotLogistiqueReel(base.db);
    const variantes = (c: Record<string, number>) => Object.fromEntries(Object.entries(c).filter(([k]) => k.startsWith('variantes_')));

    reponse = () => page([noeud(1, 'LL0000001')]);
    assert.deepEqual(variantes(await releverRetoursEtStocks(depot, lecteurs, T, muet)), { variantes_shopify_coupees: 1 });
    assert.equal(requetes, 0, 'réglage coupé : aucune requête Shopify');
    assert.equal((await variantesGardees(base.db)).lignes.length, 0);

    await base.sql`insert into parametres (cle, valeur) values ('connaissance_fiches_actives', 'oui')`;
    reponse = () => page([noeud(1, ' ll0000001'), noeud(2, 'LL0000002', 'ARCHIVED'), noeud(3, 'LL0000002'), noeud(4, null)]);
    assert.deepEqual(variantes(await releverRetoursEtStocks(depot, lecteurs, T, muet)), { variantes_shopify_lues: 2, variantes_shopify_doublons: 1, variantes_shopify_sans_sku: 1 });
    assert.equal(requetes, 1);
    assert.deepEqual((await variantesGardees(base.db)).lignes.map((x) => [x.sku, x.produitId]), [['LL0000001', 101], ['LL0000002', 103]]);

    reponse = () => new Response('{}', { status: 500 });
    const panne = await releverRetoursEtStocks(depot, lecteurs, new Date(T.getTime() + 60_000), muet);
    assert.deepEqual(variantes(panne), { variantes_shopify_echec_HTTP_500: 1 });
    assert.equal((await variantesGardees(base.db)).lignes.length, 2, 'le dernier relevé est gardé');
    assert.equal((await variantesGardees(base.db)).luLe?.toISOString(), T.toISOString());
    await nettoyer();
  });
});

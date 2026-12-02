// Retours et stocks gardés (STOCKS-RETOURS-1202) : lignes reconstruites champ par champ, requêtes, et sur base jetable locale (SAV_TEST_DATABASE_URL,
// migrations appliquées) : upsert idempotent par (commande, date d'annonce), jamais par une lecture plus ancienne ; stocks remplacés en entier, jamais
// par une réponse vide ; date de dernière lecture écrite avec les lignes ; demande SAV liée par la commande. Données fictives seulement.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { RetourFuturlog } from '../connectors/futurlog.ts';
import type { StockFuturlog } from '../connectors/futurlog-stocks.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import {
  garderRetours, ligneRetour, ligneStock, remplacerStocks, remplacerVariantes, requeteGarderRetours, requeteRetours, requeteRetoursDesCommandes, retoursDesCommandes, retoursGardes,
  retoursUniques, stockDuProduit, stocksGardes,
} from './logistique.ts';
import { etatStockProduit } from '../core/stock-produit.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const faux = drizzle({ client: postgres('postgres://x@127.0.0.1:1/x') });

const retour = (o: Partial<RetourFuturlog> = {}): RetourFuturlog => ({
  commande: '#29501', etat: 'Retour annoncé', codeEtat: 200, annonceLe: new Date('2026-11-20T09:00:00Z'), revenuLe: null, transporteur: 'Colissimo retour',
  numeroSuivi: null, lignes: [{ codeProduit: 'LL0000001', quantiteRevenue: 2, quantiteAbimee: 0, motifCode: 'R1', motifLibelle: 'Ne convient pas' }], ...o,
});
const stock = (code: string, disponible: number | null = 5): StockFuturlog => ({ code, codeBarre: null, disponible, reserve: 1, lots: [{ numero: 'L1', quantite: 6, dateLimite: null }] });

describe('lignes et requêtes (sans base)', () => {
  it('une ligne de retour est reconstruite champ par champ : un champ en trop sur l\'objet lu n\'y entre pas ; libellés bornés à 80', () => {
    const lu = { ...retour({ transporteur: 'x'.repeat(200) }), adresse: 'rue Fictive 12', lignes: [{ ...retour().lignes[0]!, email: 'cliente.fictive@exemple.test' }] } as unknown as RetourFuturlog;
    const l = ligneRetour(lu, new Date('2026-12-02T10:00:00Z'));
    assert.deepEqual(Object.keys(l), ['commande', 'annonceLe', 'etatCode', 'etat', 'revenuLe', 'transporteur', 'numeroSuivi', 'lignes', 'premiereVue', 'vuLe']);
    assert.doesNotMatch(JSON.stringify(l), /Fictive|cliente\.fictive/);
    assert.equal(l.transporteur!.length, 80);
    const s = ligneStock({ ...stock('A'), nom: 'x' } as unknown as StockFuturlog, new Date());
    assert.deepEqual(Object.keys(s), ['code', 'codeBarre', 'disponible', 'reserve', 'lots', 'luLe']);
  });
  it('un retour lu deux fois dans la même réponse : une ligne, la dernière occurrence', () => {
    const v = new Date();
    const u = retoursUniques([ligneRetour(retour({ codeEtat: 200 }), v), ligneRetour(retour({ codeEtat: 300 }), v), ligneRetour(retour({ commande: '#29502' }), v)]);
    assert.deepEqual(u.map((l) => [l.commande, l.etatCode]), [['#29501', 300], ['#29502', 200]]);
  });
  it('upsert par (commande, annonce_le), sans toucher la première vue, jamais par une lecture plus ancienne ; demande liée par la commande', () => {
    const q = requeteGarderRetours(faux, [ligneRetour(retour(), new Date())]).toSQL().sql;
    assert.match(q, /on conflict \("commande","annonce_le"\) do update set /);
    assert.doesNotMatch(q.slice(q.indexOf('do update')), /premiere_vue/);
    assert.match(q, /where excluded\.vu_le >= "retours_futurlog"\."vu_le"$/);
    assert.match(requeteRetours(faux).toSQL().sql, /\(select max\("d"\."id"\) from "dossiers" "d" where "d"\."commande" = "retours_futurlog"\."commande"\)/);
  });
  it('lecture par commandes (fiche, commande, demande) : une requête sur la seule table des retours, bornée, du plus récent au plus ancien, sans jointure vers une cliente', () => {
    const q = requeteRetoursDesCommandes(faux, ['#29501', '#29502']).toSQL().sql;
    assert.match(q, /where "retours_futurlog"\."commande" in \(\$1, \$2\) order by "retours_futurlog"\."annonce_le" desc, "retours_futurlog"\."commande" asc limit \$3$/);
    assert.doesNotMatch(q, /dossiers|join|e_?mail|adresse|nom\b/i);
  });
});

describe('retours et stocks sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate retours_futurlog, stocks_futurlog restart identity`;
    await base.sql`delete from curseurs where cle like 'futurlog:%'`;
  });
  after(async () => { await base?.fermer(); });

  it('retours : relus, ils mettent à jour la même ligne (état, date de retour, n° de suivi), jamais une seconde ; une lecture plus ancienne ne revient pas en arrière', async () => {
    const t1 = new Date('2026-12-01T10:00:00Z');
    const t2 = new Date('2026-12-02T10:00:00Z');
    assert.equal(await garderRetours(base.db, [retour(), retour({ commande: '#29502', annonceLe: new Date('2026-11-25T08:00:00Z') })], t1), 2);
    await garderRetours(base.db, [retour({ codeEtat: 300, etat: 'Retournée au stock', revenuLe: new Date('2026-11-28T15:00:00Z'), numeroSuivi: '8R1' })], t2);
    await garderRetours(base.db, [retour({ codeEtat: 200, etat: 'Retour annoncé' })], t1); // relecture tardive d'un vieux relevé
    const lignes = await base.sql`select commande, etat_code, revenu_le, numero_suivi, premiere_vue, vu_le from retours_futurlog order by commande`;
    assert.equal(lignes.length, 2);
    assert.deepEqual([lignes[0]!.etat_code, lignes[0]!.numero_suivi, new Date(lignes[0]!.revenu_le as string).toISOString()], [300, '8R1', '2026-11-28T15:00:00.000Z']);
    assert.equal(new Date(lignes[0]!.premiere_vue as string).toISOString(), t1.toISOString());
    assert.equal(new Date(lignes[0]!.vu_le as string).toISOString(), t2.toISOString());
    const [c] = await base.sql`select valeur from curseurs where cle = 'futurlog:retours'`;
    assert.equal(c!.valeur, t2.toISOString(), 'la date de la dernière lecture ne revient jamais en arrière');
  });

  it('lecture de l\'application : demande SAV la plus récente de la commande, date du relevé', async () => {
    await base.sql`insert into dossiers (commande, etat) values ('#29501', 'AUTO'), ('#29501', 'HUMAIN')`;
    const [d] = await base.sql`select max(id)::int as id from dossiers where commande = '#29501'`;
    const r = await retoursGardes(base.db);
    assert.deepEqual(r.lignes.map((l) => [l.commande, l.demande]), [['#29502', null], ['#29501', d!.id]], 'tri : annonce la plus récente d\'abord');
    assert.equal(r.luLe!.toISOString(), '2026-12-02T10:00:00.000Z');
    assert.deepEqual(r.lignes[1]!.lignes, retour().lignes);
  });

  it('retours par commandes : n° normalisés comme à l\'écriture (avec ou sans #, espaces), du plus récent au plus ancien, rien pour une commande sans retour ni pour un n° illisible', async () => {
    await garderRetours(base.db, [retour({ annonceLe: new Date('2026-12-01T09:00:00Z'), codeEtat: 215, etat: 'Livré' })], new Date('2026-12-02T10:00:00Z')); // second retour de #29501
    const r = await retoursDesCommandes(base.db, ['29501', ' #29501 ', '29502', '#29999', '', 'a b']);
    assert.deepEqual([...r.keys()].sort(), ['#29501', '#29502']);
    assert.deepEqual(r.get('#29501')!.map((l) => [l.annonceLe.toISOString(), l.etatCode]), [['2026-12-01T09:00:00.000Z', 215], ['2026-11-20T09:00:00.000Z', 300]]);
    assert.deepEqual(r.get('#29502')!.map((l) => l.etatCode), [200]);
    assert.deepEqual(Object.keys(r.get('#29502')![0]!).sort(), ['annonceLe', 'commande', 'etatCode', 'lignes', 'numeroSuivi', 'revenuLe', 'transporteur', 'vuLe'], 'aucune donnée de cliente, aucune demande');
    assert.equal((await retoursDesCommandes(base.db, [])).size, 0);
    assert.equal((await retoursDesCommandes(base.db, ['', ' '])).size, 0);
  });

  it('stocks : remplacés en entier (un produit disparu disparaît) ; une réponse vide ne remplace rien ni la date', async () => {
    const t1 = new Date('2026-12-01T10:00:00Z');
    const t2 = new Date('2026-12-02T10:00:00Z');
    assert.equal(await remplacerStocks(base.db, [stock('A', 0), stock('B', 12), stock('A', 3)], t1), true);
    assert.equal(await remplacerStocks(base.db, [stock('B', 11), stock('C', -2)], t2), true);
    assert.equal(await remplacerStocks(base.db, [], new Date('2026-12-03T10:00:00Z')), false);
    const s = await stocksGardes(base.db);
    assert.deepEqual(s.lignes.map((l) => [l.code, l.disponible]), [['B', 11], ['C', -2]]);
    assert.equal(s.luLe!.toISOString(), t2.toISOString());
    assert.deepEqual(s.lignes[0]!.lots, [{ numero: 'L1', quantite: 6, dateLimite: null }]);
  });

  it('écriture refusée (contrainte) : rien n\'est écrit, ni lignes ni date (une seule transaction)', async () => {
    await assert.rejects(remplacerStocks(base.db, [stock('D'), stock('x'.repeat(81))], new Date('2026-12-04T10:00:00Z')));
    const s = await stocksGardes(base.db);
    assert.deepEqual(s.lignes.map((l) => l.code), ['B', 'C']);
    assert.equal(s.luLe!.toISOString(), '2026-12-02T10:00:00.000Z');
  });

  // COLIS-BLOQUE-RUPTURE-1202 (décision 37) : stock d'un produit, variantes Shopify du produit croisées par SKU normalisé avec le dernier relevé Futurlog.
  it('stock du produit : variantes du seul produit, SKU relié normalisé, variante sans stock non reliée, code en double illisible ; puis rupture ou disponible', async () => {
    const T = new Date('2026-12-05T10:00:00Z');
    await remplacerVariantes(base.db, [
      { varianteId: 1, sku: 'PK-1', titreVariante: null, produitId: 9001, titreProduit: 'Produit fictif', statut: 'ACTIVE' },
      { varianteId: 2, sku: 'pk-2', titreVariante: 'Grand', produitId: 9001, titreProduit: 'Produit fictif', statut: 'ACTIVE' },
      { varianteId: 3, sku: 'PK-3', titreVariante: 'Petit', produitId: 9001, titreProduit: 'Produit fictif', statut: 'ACTIVE' },
      { varianteId: 4, sku: 'AUTRE-1', titreVariante: null, produitId: 9002, titreProduit: 'Autre produit', statut: 'ACTIVE' },
    ], T);
    await remplacerStocks(base.db, [stock('pk-1 ', 0), stock('PK-2', -1), stock('AUTRE-1', 9)], T);
    const lignes = await stockDuProduit(base.db, 9001);
    assert.deepEqual(lignes.map((l) => [l.titreProduit, l.stock?.disponible ?? 'non reliée']), [['Produit fictif', 0], ['Produit fictif', -1], ['Produit fictif', 'non reliée']]);
    assert.deepEqual(etatStockProduit(lignes, new Date('2026-12-05T12:00:00Z')), { etat: 'rupture', titre: 'Produit fictif' });
    assert.equal(etatStockProduit(lignes, new Date('2026-12-06T10:00:01Z')).etat, 'inconnu', 'relevé de plus de 24 h');
    assert.equal(etatStockProduit(await stockDuProduit(base.db, 9002), new Date('2026-12-05T12:00:00Z')).etat, 'disponible');
    assert.deepEqual(await stockDuProduit(base.db, 9999), []);
    await remplacerStocks(base.db, [stock('PK-1', 4), stock('pk-1', 0), stock('PK-2', 0)], T);
    const doubles = await stockDuProduit(base.db, 9001);
    assert.deepEqual(doubles.map((l) => (l.stock === null ? 'non reliée' : l.stock.disponible)), [null, 0, 'non reliée'], 'deux codes pour un SKU : illisible');
    assert.equal(etatStockProduit(doubles, new Date('2026-12-05T12:00:00Z')).etat, 'inconnu');
  });
});

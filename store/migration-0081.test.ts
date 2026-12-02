// Migration 0081 (variantes Shopify pour nommer les produits de « Stocks », NOMS-PRODUITS-SKU-1202) : fichier, journal et schéma sans base ; sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : colonnes, clé, contraintes, aucune donnée de cliente, retour arrière rejoué dans une transaction annulée.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0081_variantes_shopify.sql');
const JOURNAL = (JSON.parse(lire('./migrations/meta/_journal.json')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const ordres = montee.split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
const RETOUR = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|DROP TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const COLONNES = ['sku', 'variante_id', 'produit_id', 'titre_produit', 'titre_variante', 'statut', 'lu_le'];

describe('migration 0081 : fichier, journal et schéma', () => {
  it('une table neuve, purement additive ; colonnes exactes, aucune donnée de cliente, de prix ni de stock ; schéma drizzle concordant', () => {
    assert.equal(ordres.length, 1);
    assert.match(ordres[0]!, /^CREATE TABLE IF NOT EXISTS "variantes_shopify" \(/);
    assert.doesNotMatch(montee, /\b(DELETE|UPDATE|INSERT|TRUNCATE|DROP|ALTER)\b/);
    assert.deepEqual([...ordres[0]!.matchAll(/^\t"(\w+)" /gm)].map((m) => m[1]), COLONNES);
    assert.doesNotMatch(montee, /"(nom|prenom|adresse|email|telephone|client|url|lien|prix|price|stock|barcode|code_barre)\w*"/i);
    const schema = lire('./schema-logistique.ts');
    for (const c of COLONNES) assert.match(schema, new RegExp(`\\('${c}'`), c);
    assert.match(schema, /pgTable\('variantes_shopify'/);
    assert.match(lire('../drizzle.config.ts'), /'\.\/store\/schema-logistique\.ts'/);
  });
  it('journal : idx 81 juste après la 0080, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0081_variantes_shopify');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0080_geste_retour', 81, 81]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.deepEqual(RETOUR, ['DROP TABLE IF EXISTS "variantes_shopify";', 'DELETE FROM "curseurs" WHERE "cle" = \'shopify:variantes\';',
      `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};`]);
  });
});

describe('migration 0081 sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  it('clé par SKU, longueurs bornées ; retour arrière rejoué puis annulé', async () => {
    await base.sql`truncate variantes_shopify`;
    const ligne = (o: { sku?: string; titre?: string; variante?: string | null; statut?: string | null } = {}) => base.sql`insert into variantes_shopify
      (sku, variante_id, produit_id, titre_produit, titre_variante, statut, lu_le) values (${o.sku ?? 'LL1'}, 1, 2, ${o.titre ?? 'Produit fictif'}, ${o.variante ?? null}, ${o.statut ?? null}, now())`;
    const refus = async (p: Promise<unknown>, contrainte: string) => {
      await assert.rejects(p, (e: { constraint_name?: string }) => e.constraint_name === contrainte, contrainte);
    };
    await ligne();
    await refus(ligne(), 'variantes_shopify_pkey');
    await refus(ligne({ sku: '' }), 'variantes_shopify_courts');
    await refus(ligne({ sku: 'x'.repeat(81) }), 'variantes_shopify_courts');
    await refus(ligne({ sku: 'L2', titre: '' }), 'variantes_shopify_courts');
    await refus(ligne({ sku: 'L3', variante: 'x'.repeat(301) }), 'variantes_shopify_courts');
    await refus(ligne({ sku: 'L4', statut: 'x'.repeat(21) }), 'variantes_shopify_courts');
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const o of RETOUR.slice(0, 2)) await tx.unsafe(o);
      const [r] = await tx`select count(*)::int as n from information_schema.tables where table_name = 'variantes_shopify'`;
      assert.equal(r!.n, 0, 'retour arrière : table retirée');
      throw new Error('annulé');
    }), /annulé/);
    const [r] = await base.sql`select count(*)::int as n from variantes_shopify`;
    assert.equal(r!.n, 1);
    await base.sql`truncate variantes_shopify`;
  });
});

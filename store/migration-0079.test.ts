// Migration 0079 (retours et stocks Futurlog pour l'application, STOCKS-RETOURS-1202) : fichier, journal et schéma sans base ; sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : tables, clés, contraintes, aucune colonne de donnée de cliente, retour arrière rejoué dans une transaction
// annulée. Données fictives seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0079_retours_stocks_futurlog.sql');
const JOURNAL = (JSON.parse(lire('./migrations/meta/_journal.json')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const ordres = montee.split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
const RETOUR = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|DROP TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const COLONNES_RETOURS = ['commande', 'annonce_le', 'etat_code', 'etat', 'revenu_le', 'transporteur', 'numero_suivi', 'lignes', 'premiere_vue', 'vu_le'];
const COLONNES_STOCKS = ['code', 'code_barre', 'disponible', 'reserve', 'lots', 'lu_le'];

describe('migration 0079 : fichier, journal et schéma', () => {
  it('deux tables neuves, purement additives ; colonnes exactes, aucune colonne de donnée de cliente ; schéma drizzle concordant', () => {
    assert.equal(ordres.length, 2);
    assert.match(ordres[0]!, /^CREATE TABLE IF NOT EXISTS "retours_futurlog" \(/);
    assert.match(ordres[1]!, /^CREATE TABLE IF NOT EXISTS "stocks_futurlog" \(/);
    assert.doesNotMatch(montee, /\b(DELETE|UPDATE|INSERT|TRUNCATE|DROP|ALTER)\b/);
    const colonnes = (o: string) => [...o.matchAll(/^\t"(\w+)" /gm)].map((m) => m[1]);
    assert.deepEqual(colonnes(ordres[0]!), COLONNES_RETOURS);
    assert.deepEqual(colonnes(ordres[1]!), COLONNES_STOCKS);
    assert.doesNotMatch(montee, /"(nom|prenom|adresse|email|telephone|client|url|lien|zip|code_postal|billing|address)\w*"/i);
    assert.match(ordres[0]!, /CONSTRAINT "retours_futurlog_pk" PRIMARY KEY\("commande","annonce_le"\)/);
    const schema = lire('./schema-logistique.ts');
    assert.match(schema, /primaryKey\(\{ name: 'retours_futurlog_pk', columns: \[t\.commande, t\.annonceLe\] \}\)/);
    for (const c of [...COLONNES_RETOURS, ...COLONNES_STOCKS]) assert.match(schema, new RegExp(`\\('${c}'`), c);
    assert.match(lire('../drizzle.config.ts'), /'\.\/store\/schema-logistique\.ts'/);
  });
  it('journal : idx 79 juste après la 0078, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0079_retours_stocks_futurlog');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0078_recherche_francais', 79, 79]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.deepEqual(RETOUR, ['DROP TABLE IF EXISTS "retours_futurlog";', 'DROP TABLE IF EXISTS "stocks_futurlog";', 'DELETE FROM "curseurs" WHERE "cle" IN (\'futurlog:retours\', \'futurlog:stocks\');',
      `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};`]);
  });
});

describe('migration 0079 sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  it('contraintes : clé (commande, annonce), longueurs, lignes et lots en tableau ; retour arrière rejoué puis annulé', async () => {
    await base.sql`truncate retours_futurlog, stocks_futurlog`;
    const retour = (o: { commande?: string; transporteur?: string; lignes?: string } = {}) => base.sql`insert into retours_futurlog
      (commande, annonce_le, lignes, premiere_vue, vu_le, transporteur) values (${o.commande ?? '#29601'}, '2026-11-20T09:00:00Z', ${o.lignes ?? '[]'}::jsonb, now(), now(), ${o.transporteur ?? null})`;
    const refus = async (p: Promise<unknown>, contrainte: string) => {
      await assert.rejects(p, (e: { constraint_name?: string }) => e.constraint_name === contrainte, contrainte);
    };
    await retour();
    await refus(retour(), 'retours_futurlog_pk');
    await refus(retour({ commande: '#29602', transporteur: 'x'.repeat(81) }), 'retours_futurlog_courts');
    await refus(retour({ commande: '#29603', lignes: '{}' }), 'retours_futurlog_lignes');
    await refus(base.sql`insert into stocks_futurlog (code, lots, lu_le) values ('A', '{}'::jsonb, now())`, 'stocks_futurlog_lots');
    await refus(base.sql`insert into stocks_futurlog (code, lots, lu_le) values (${'x'.repeat(81)}, '[]'::jsonb, now())`, 'stocks_futurlog_courts');
    await base.sql`insert into stocks_futurlog (code, lots, lu_le) values ('A', '[]'::jsonb, now())`;
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const o of RETOUR.slice(0, 3)) await tx.unsafe(o);
      const [r] = await tx`select count(*)::int as n from information_schema.tables where table_name in ('retours_futurlog', 'stocks_futurlog')`;
      assert.equal(r!.n, 0, 'retour arrière : tables retirées');
      throw new Error('annulé');
    }), /annulé/);
    const [r] = await base.sql`select (select count(*)::int from retours_futurlog) as a, (select count(*)::int from stocks_futurlog) as b`;
    assert.deepEqual([r!.a, r!.b], [1, 1]);
  });
});

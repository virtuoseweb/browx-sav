// Migration 0078 (recherche en français, KB-PERTINENCE-1202, décision n° 43 de Simon) : fichier, journal et schéma sans base ; sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : l'index plein texte de `connaissance_entrees` est en configuration `french`, la requête du magasin
// l'utilise (EXPLAIN), la migration rejouée ne change rien, retour arrière rejoué dans une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0078_recherche_francais.sql');
const JOURNAL = (JSON.parse(lire('./migrations/meta/_journal.json')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const ordres = montee.split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
const RETOUR = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|DROP INDEX|CREATE INDEX) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('migration 0078 : fichier, journal et schéma', () => {
  it('un seul index refait, en `french`, aucune donnée ni extension ; schéma drizzle et magasin identiques', () => {
    assert.equal(ordres.length, 2);
    assert.doesNotMatch(montee, /\b(INSERT|UPDATE|DELETE|TRUNCATE|CREATE TABLE|ADD COLUMN|CREATE EXTENSION|unaccent)\b/i);
    assert.match(ordres[0]!, /^DROP INDEX IF EXISTS "connaissance_entrees_recherche";?$/);
    assert.match(ordres[1]!, /^CREATE INDEX IF NOT EXISTS "connaissance_entrees_recherche" ON "connaissance_entrees" USING gin \(to_tsvector\('french', "cle_recherche"\)\);?$/);
    assert.match(lire('./schema-connaissance.ts'), /index\('connaissance_entrees_recherche'\)\.using\('gin', sql`to_tsvector\('french', \$\{t\.cleRecherche\}\)`\)/);
    const magasin = lire('./connaissance.ts');
    assert.match(magasin, /const vecteurRecherche = sql`to_tsvector\('french', \$\{connaissanceEntrees\.cleRecherche\}\)`/);
    assert.doesNotMatch(magasin, /'simple'/);
  });
  it('journal : idx 78 juste après la 0077, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0078_recherche_francais');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0077_geste_tva', 78, 78]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.equal(RETOUR.at(-1), `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};`);
    assert.equal(RETOUR.length, 3);
  });
});

describe('migration 0078 sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  const def = async (): Promise<string> => (await base.sql`select indexdef from pg_indexes where indexname = 'connaissance_entrees_recherche'`)[0]!.indexdef as string;

  it('index en `french`, utilisé par la requête du magasin ; rejouée, la montée laisse le même index ; retour arrière rejoué puis annulé', async () => {
    assert.match(await def(), /to_tsvector\('french'::regconfig, cle_recherche\)/);
    await base.sql`set enable_seqscan = off`; // table vide : le planificateur préfère sinon le parcours séquentiel ; on prouve que l'expression correspond à l'index
    const plan = await base.sql`explain select id from connaissance_entrees where to_tsvector('french', cle_recherche) @@ to_tsquery('french', 'livraison | colis')`;
    assert.match(plan.map((l) => String(l['QUERY PLAN'])).join('\n'), /connaissance_entrees_recherche/);
    const ancien = await base.sql`explain select id from connaissance_entrees where to_tsvector('simple', cle_recherche) @@ to_tsquery('simple', 'livraison')`;
    assert.doesNotMatch(ancien.map((l) => String(l['QUERY PLAN'])).join('\n'), /Bitmap Index Scan on connaissance_entrees_recherche/, 'l\'ancienne expression n\'utilise plus l\'index');
    await base.sql`reset enable_seqscan`;
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const o of ordres) await tx.unsafe(o);
      const r = await tx`select indexdef from pg_indexes where indexname = 'connaissance_entrees_recherche'`;
      assert.match(r[0]!.indexdef as string, /'french'/, 'rejouée : même index');
      for (const o of RETOUR.slice(0, 2)) await tx.unsafe(o);
      const s = await tx`select indexdef from pg_indexes where indexname = 'connaissance_entrees_recherche'`;
      assert.match(s[0]!.indexdef as string, /'simple'/, 'retour arrière : configuration d\'avant');
      throw new Error('annulé');
    }), /annulé/);
    assert.match(await def(), /'french'/);
  });
});

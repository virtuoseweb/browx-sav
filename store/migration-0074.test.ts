// Migration 0074 (KB-CANDIDATES-1126 : candidates élargies aux fiches générales) : fichier, journal et schéma, sans base. Seule la borne du CHECK
// `reponses_base_entrees` change (8 devient ENTREES_MAX, 128) ; la borne sur base est prouvée par store/connaissance-candidates.test.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ENTREES_MAX } from '../core/connaissance-controle.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0074_reponses_base_entrees.sql');
const JOURNAL = (JSON.parse(lire('./migrations/meta/_journal.json')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = (sql: string): string => sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');

describe('migration 0074 : borne des entrées de reponses_base', () => {
  it('deux ordres, la contrainte reconstruite à ENTREES_MAX, aucune donnée écrite ; le schéma dit la même borne', () => {
    const ordres = montee(SQL).split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
    assert.equal(ordres.length, 2);
    assert.match(ordres[0]!, /^ALTER TABLE "reponses_base" DROP CONSTRAINT IF EXISTS "reponses_base_entrees";$/);
    assert.match(ordres[1]!, new RegExp(`^ALTER TABLE "reponses_base" ADD CONSTRAINT "reponses_base_entrees" CHECK \\("reponses_base"\\."entrees" is null or cardinality\\("reponses_base"\\."entrees"\\) between 1 and ${ENTREES_MAX}\\);$`));
    assert.equal(ENTREES_MAX, 128);
    assert.doesNotMatch(montee(SQL), /\b(DELETE|UPDATE|INSERT|TRUNCATE|DROP TABLE|DROP COLUMN)\b/);
    assert.match(lire('./schema-connaissance.ts'), new RegExp(`cardinality\\(\\$\\{t\\.entrees\\}\\) between 1 and ${ENTREES_MAX}\``));
  });
  it('journal : idx 74 juste après la 0073, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0074_reponses_base_entrees');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0073_marketing_ventes_reponses', 74, 74]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.match(SQL, new RegExp(`^--\\s+DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};$`, 'm'));
    assert.match(SQL, /^--\s+ALTER TABLE "reponses_base" ADD CONSTRAINT "reponses_base_entrees" CHECK \("entrees" is null or cardinality\("entrees"\) between 1 and 8\);$/m);
  });
});

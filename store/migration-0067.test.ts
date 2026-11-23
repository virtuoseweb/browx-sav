// Migration 0067 (lot « faits de la demande », chemins de rattachement) : fichier et journal sans base ; la contrainte est prouvée sur base jetable
// (store/dossiers.test.ts, écriture d'une décision rattachée par chaque chemin, SAV_TEST_DATABASE_URL).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CHEMINS_IDENTITE } from './schema.ts';

const SQL = readFileSync(new URL('./migrations/0067_identite_chemins.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const MONTEE = SQL.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim();

describe('migration 0067 : fichier et journal', () => {
  it('contrainte decisions_retrouve_par remplacée par la liste fermée CHEMINS_IDENTITE, rien d\'autre', () => {
    const liste = CHEMINS_IDENTITE.map((c) => `'${c}'`).join(', ');
    assert.equal(MONTEE, [
      'ALTER TABLE "decisions" DROP CONSTRAINT "decisions_retrouve_par";--> statement-breakpoint',
      `ALTER TABLE "decisions" ADD CONSTRAINT "decisions_retrouve_par" CHECK ("decisions"."retrouve_par" in (${liste}));`,
    ].join('\n'));
  });
  it('journal : idx 67 à la suite de 0066, date croissante, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0067_identite_chemins');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0066_portail_auteur_relire', 67, 67]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
    assert.match(SQL, new RegExp(`^--\\s+DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};$`, 'm'));
  });
});

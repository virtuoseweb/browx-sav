// Migration 0066 (portail MyFuturLog, auteur relu par IsExtendedOperationsUser ou IsSuperAdmin, 2026-11-23) : fichier et journal sans base. L'effet sur base
// (détail relu, auteur corrigé) est prouvé par jobs/portail-futurlog.test.ts sur base jetable locale (SAV_TEST_DATABASE_URL).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const SQL = readFileSync(new URL('./migrations/0066_portail_auteur_relire.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const MONTEE = SQL.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim();

describe('migration 0066 : fichier et journal', () => {
  it('une seule instruction : `detail_maj_le` remis à null sur tickets_portail, aucune autre colonne, aucun texte écrit', () => {
    assert.equal(MONTEE, 'UPDATE "tickets_portail" SET "detail_maj_le" = NULL;');
  });
  it('journal : idx 66 à la suite de 0065, date croissante, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0066_portail_auteur_relire');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0065_etat_simule_r1', 66, 66]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
    assert.match(SQL, new RegExp(`^--\\s+DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};$`, 'm'));
  });
});

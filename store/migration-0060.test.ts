// Migration 0060 (lot « mesures réelles », `observations_colis.etat_avant_vu_le` et `livree_vue_le`) : fichier, journal et schéma sans base ; sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : colonne nullable de type instant, lignes existantes nulles, retour arrière rejoué dans une transaction annulée.
// Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { observationsColis } from './schema.ts';

const SQL = readFileSync(new URL('./migrations/0060_etat_avant_vu_le.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1798000000000;

describe('migration 0060 : fichier, journal et schéma', () => {
  it('deux instructions : colonnes nullables ajoutées (etat_avant_vu_le, livree_vue_le), aucune écriture, aucune donnée réécrite', () => {
    assert.equal(montee, 'ALTER TABLE "observations_colis" ADD COLUMN IF NOT EXISTS "etat_avant_vu_le" timestamp with time zone;\nALTER TABLE "observations_colis" ADD COLUMN IF NOT EXISTS "livree_vue_le" timestamp with time zone;');
    assert.doesNotMatch(montee, /NOT NULL|\b(INSERT|DELETE|UPDATE|RENAME|TRUNCATE)\b/i);
  });
  it('retour arrière écrit, journal retiré en dernier', () => {
    assert.deepEqual(retourArriere, ['ALTER TABLE "observations_colis" DROP COLUMN IF EXISTS "livree_vue_le";', 'ALTER TABLE "observations_colis" DROP COLUMN IF EXISTS "etat_avant_vu_le";', `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${QUAND};`]);
  });
  it('journal : idx 60 à la suite de 0059, date croissante', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0060_etat_avant_vu_le');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when, i], ['0059_trop_tard_evenement', 60, QUAND, 60]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
  });
  it('schéma drizzle : colonnes etat_avant_vu_le et livree_vue_le nullables', () => {
    for (const nom of ['etat_avant_vu_le', 'livree_vue_le']) {
      const c = getTableConfig(observationsColis).columns.find((x) => x.name === nom);
      assert.ok(c && !c.notNull, nom);
    }
  });
});

describe('migration 0060 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  it('colonnes présentes, nullables, de type timestamptz ; une ligne sans les valeurs les reçoit nulles', async () => {
    const cols = await base.sql`select column_name, is_nullable, data_type from information_schema.columns where table_name = 'observations_colis' and column_name in ('etat_avant_vu_le', 'livree_vue_le') order by column_name`;
    assert.deepEqual(cols.map((c) => [c.column_name, c.is_nullable, c.data_type]), [['etat_avant_vu_le', 'YES', 'timestamp with time zone'], ['livree_vue_le', 'YES', 'timestamp with time zone']]);
    await base.sql`delete from observations_colis where commande = '#19990'`;
    await base.sql`insert into observations_colis (commande, etat, colise, premiere_vue, derniere_vue, etat_depuis) values ('#19990', 90, false, now(), now(), now())`;
    const [l] = await base.sql`select etat_avant_vu_le, livree_vue_le from observations_colis where commande = '#19990'`;
    assert.deepEqual([l!.etat_avant_vu_le, l!.livree_vue_le], [null, null]);
    await base.sql`delete from observations_colis where commande = '#19990'`;
  });
  it('retour arrière rejoué dans une transaction annulée : les colonnes disparaissent dedans, restent dehors', async () => {
    const ANNULER = new Error('annuler');
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const instruction of retourArriere.slice(0, 2)) await tx.unsafe(instruction.replace(/;$/, ''));
      const [c] = await tx`select count(*)::int as n from information_schema.columns where table_name = 'observations_colis' and column_name in ('etat_avant_vu_le', 'livree_vue_le')`;
      assert.equal(c!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    const [c] = await base.sql`select count(*)::int as n from information_schema.columns where table_name = 'observations_colis' and column_name in ('etat_avant_vu_le', 'livree_vue_le')`;
    assert.equal(c!.n, 2);
  });
});

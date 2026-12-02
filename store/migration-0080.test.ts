// Migration 0080 (geste « retour » et ticket F9, F9-TICKET-RETOUR-1202, décision 28 de Simon du 2026-12-02) : fichier, journal et schéma sans base ; sur base
// jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : une fiche `retour` par la voie `ticket_f9` est admise, toute autre combinaison refusée par
// `gestes_type_voie`, un ticket F9 admis par `tickets_code_action`, `retours_futurlog.signale_le` nulle et nullable, retour arrière rejoué dans une transaction
// annulée. Aucune insertion dans `parametres`. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { ETAPES_GESTE, TYPES_GESTE, VOIES_GESTE } from '../core/gestes.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { CODES_TICKET } from './schema.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0080_geste_retour.sql');
const JOURNAL = (JSON.parse(lire('./migrations/meta/_journal.json')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const ordres = montee.split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
const RETOUR = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const liste = (nom: string): string[] => {
  const o = ordres.find((x) => x.includes(`ADD CONSTRAINT "${nom}" CHECK`)) ?? '';
  return [...(/ in \(([^)]*)\)/.exec(o)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]!);
};

describe('migration 0080 : fichier, journal et schéma', () => {
  it('cinq contraintes redéfinies et une colonne nullable, rien d\'autre ; listes égales aux constantes ; schéma drizzle identique', () => {
    assert.equal(ordres.length, 11);
    assert.doesNotMatch(montee, /\b(INSERT|UPDATE|DELETE|TRUNCATE|CREATE TABLE|parametres)\b/);
    assert.deepEqual(liste('gestes_type'), [...TYPES_GESTE]);
    assert.deepEqual(liste('gestes_voie'), [...VOIES_GESTE]);
    assert.deepEqual(liste('gestes_etape'), [...ETAPES_GESTE]);
    assert.deepEqual(liste('tickets_code_action'), [...CODES_TICKET]);
    assert.ok(CODES_TICKET.includes('F9'));
    const tv = ordres.find((x) => x.includes('"gestes_type_voie" CHECK'))!;
    assert.match(tv, /when 'tva' then "voie" = 'orderupdate' when 'retour' then "voie" = 'ticket_f9' else false end/);
    assert.match(lire('./schema-gestes.ts'), /when 'retour' then \$\{t\.voie\} = 'ticket_f9' else false end/);
    assert.deepEqual(ordres.filter((x) => /ADD COLUMN/.test(x)), ['ALTER TABLE "retours_futurlog" ADD COLUMN IF NOT EXISTS "signale_le" timestamp with time zone;']);
    assert.match(lire('./schema-logistique.ts'), /signaleLe: instant\('signale_le'\),/);
  });
  it('journal : idx 80 juste après la 0079, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0080_geste_retour');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0079_retours_stocks_futurlog', 80, 80]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.equal(RETOUR.at(-1), `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};`);
    assert.equal(RETOUR.length, 12);
  });
});

describe('migration 0080 sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  it('type retour : voie ticket_f9 seule ; ticket F9 admis ; signale_le nullable ; retour arrière rejoué puis annulé', async () => {
    const lignes = await base.sql`select conname, pg_get_constraintdef(oid) as def from pg_constraint where conname in ('gestes_type', 'gestes_voie', 'gestes_type_voie', 'gestes_etape', 'tickets_code_action')`;
    const def = (n: string): string => lignes.find((l) => l.conname === n)!.def as string;
    assert.match(def('gestes_type'), /'retour'/);
    assert.match(def('gestes_voie'), /'ticket_f9'/);
    assert.match(def('gestes_etape'), /'ticket_f9'/);
    assert.match(def('gestes_type_voie'), /'retour'.*'ticket_f9'/);
    assert.match(def('tickets_code_action'), /'F9'/);
    const [col] = await base.sql`select is_nullable, data_type from information_schema.columns where table_name = 'retours_futurlog' and column_name = 'signale_le'`;
    assert.deepEqual([col?.is_nullable, col?.data_type], ['YES', 'timestamp with time zone']);
    const cases: [string, string, boolean][] = [
      ['retour', 'ticket_f9', true], ['retour', 'ticket_f6', false], ['retour', 'orderupdate', false], ['annulation', 'ticket_f9', false],
      ['tva', 'ticket_f9', false], ['annulation', 'ticket_f6', true], ['tva', 'orderupdate', true],
    ];
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const [type, voie, admis] of cases) {
        const r = await tx.unsafe(`select (select count(*) from (select 1 where case '${type}' when 'annulation' then '${voie}' = 'ticket_f6' when 'adresse' then '${voie}' = 'ticket_f7' when 'renvoi' then '${voie}' = 'ordercreate' when 'tva' then '${voie}' = 'orderupdate' when 'retour' then '${voie}' = 'ticket_f9' else false end) x)::int as n`);
        assert.equal(r[0]!.n === 1, admis, `${type}/${voie}`);
      }
      for (const o of RETOUR.slice(0, 11)) await tx.unsafe(o);
      const r = await tx`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'tickets_code_action'`;
      assert.doesNotMatch(r[0]!.def as string, /'F9'/, 'retour arrière : F9 retiré');
      const c = await tx`select 1 from information_schema.columns where table_name = 'retours_futurlog' and column_name = 'signale_le'`;
      assert.equal(c.length, 0, 'retour arrière : colonne retirée');
      throw new Error('annulé');
    }), /annulé/);
    const [r] = await base.sql`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'gestes_type'`;
    assert.match(r!.def as string, /'retour'/);
  });
});

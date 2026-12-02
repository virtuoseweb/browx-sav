// Migration 0077 (geste « tva », FACTURE-1201, décision n° 20 de Simon du 2026-12-01) : fichier, journal et schéma sans base ; sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : une fiche `tva` par la voie `orderupdate` est admise, toute autre combinaison est refusée par
// `gestes_type_voie`, les trois anciens types gardent leur voie, retour arrière rejoué dans une transaction annulée. Aucune insertion dans `parametres`.
// Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { ETAPES_GESTE, TYPES_GESTE, VOIES_GESTE } from '../core/gestes.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0077_geste_tva.sql');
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

describe('migration 0077 : fichier, journal et schéma', () => {
  it('quatre contraintes redéfinies, rien d\'autre ; listes égales aux constantes de core/gestes.ts ; schéma drizzle identique', () => {
    assert.equal(ordres.length, 8);
    assert.doesNotMatch(montee, /\b(INSERT|UPDATE|DELETE|TRUNCATE|CREATE TABLE|ADD COLUMN|parametres)\b/);
    // 0080 (F9-TICKET-RETOUR-1202) ajoute `retour`, `ticket_f9` : listes d'alors, sans eux.
    assert.deepEqual(liste('gestes_type'), TYPES_GESTE.filter((x) => x !== 'retour'));
    assert.deepEqual(liste('gestes_voie'), VOIES_GESTE.filter((x) => x !== 'ticket_f9'));
    assert.deepEqual(liste('gestes_etape'), ETAPES_GESTE.filter((x) => x !== 'ticket_f9'));
    const tv = ordres.find((x) => x.includes('"gestes_type_voie" CHECK'))!;
    assert.match(tv, /when 'tva' then "voie" = 'orderupdate' else false end/);
    const schema = lire('./schema-gestes.ts');
    assert.match(schema, /when 'tva' then \$\{t\.voie\} = 'orderupdate' (when 'retour' then \$\{t\.voie\} = 'ticket_f9' )?else false end/); // 0080 : retour à la suite
  });
  it('journal : idx 77 juste après la 0076, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0077_geste_tva');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0076_relances_futurlog', 77, 77]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.equal(RETOUR.at(-1), `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};`);
    assert.equal(RETOUR.length, 9);
  });
});

describe('migration 0077 sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  it('type tva : voie orderupdate seule ; les trois types d\'avant gardent leur voie ; retour arrière rejoué puis annulé', async () => {
    const lignes = await base.sql`select conname, pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'gestes'::regclass and conname in ('gestes_type', 'gestes_voie', 'gestes_type_voie', 'gestes_etape')`;
    const def = (n: string): string => lignes.find((l) => l.conname === n)!.def as string;
    assert.match(def('gestes_type'), /'tva'/);
    assert.match(def('gestes_voie'), /'orderupdate'/);
    assert.match(def('gestes_etape'), /'orderupdate'/);
    assert.match(def('gestes_type_voie'), /'tva'.*'orderupdate'/);
    const cases: [string, string, boolean][] = [
      ['tva', 'orderupdate', true], ['tva', 'ordercreate', false], ['tva', 'ticket_f6', false], ['annulation', 'orderupdate', false],
      ['adresse', 'orderupdate', false], ['renvoi', 'orderupdate', false], ['annulation', 'ticket_f6', true], ['adresse', 'ticket_f7', true], ['renvoi', 'ordercreate', true],
    ];
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const [type, voie, admis] of cases) {
        const sp = `s${Math.random().toString(36).slice(2, 8)}`;
        await tx.unsafe(`savepoint ${sp}`);
        const r = await tx.unsafe(`select (select count(*) from (select 1 where case '${type}' when 'annulation' then '${voie}' = 'ticket_f6' when 'adresse' then '${voie}' = 'ticket_f7' when 'renvoi' then '${voie}' = 'ordercreate' when 'tva' then '${voie}' = 'orderupdate' else false end) x)::int as n`);
        assert.equal(r[0]!.n === 1, admis, `${type}/${voie}`);
        await tx.unsafe(`rollback to savepoint ${sp}`);
      }
      for (const o of RETOUR.slice(0, 8)) await tx.unsafe(o);
      const r = await tx`select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'gestes'::regclass and conname = 'gestes_type'`;
      assert.doesNotMatch(r[0]!.def as string, /'tva'/, 'retour arrière : type tva retiré');
      throw new Error('annulé');
    }), /annulé/);
    const [r] = await base.sql`select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'gestes'::regclass and conname = 'gestes_type'`;
    assert.match(r!.def as string, /'tva'/);
  });
});

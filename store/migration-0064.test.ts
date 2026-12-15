// Migration 0064 (moteur en dernier recours, lot 1, Simon, 2026-11-23 : usage `recours` dans `appels_ia`) : fichier, journal et schéma sans base ; sur base
// jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : la base accepte l'usage `recours` et les appels du jour le comptent à part ; retour arrière
// rejoué dans une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { appelsRecoursDuJour, appelsMoteurDuJour, enregistrerAppel } from './appels-ia.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { USAGES_IA } from './schema-appels-ia.ts';

const SQL = readFileSync(new URL('./migrations/0064_recours_usage.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const MONTEE = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '');
const RETOUR = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1798400000000;
const montee = MONTEE.join('\n');
const usagesDe = (texte: string): string[] => [...(/"usage" in \(([^)]*)\)/.exec(texte)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]!);

describe('migration 0064 : fichier, journal et schéma', () => {
  it('CHECK égal à USAGES_IA, `recours` en dernier ; seul le CHECK des usages change', () => {
    assert.deepEqual(usagesDe(montee), USAGES_IA.filter((u) => u !== 'marketing_contenu' && u !== 'traduction')); // 0072 ajoute `marketing_contenu`, 0087 `traduction`
    assert.equal(USAGES_IA.at(-3), 'recours');
    assert.doesNotMatch(montee, /\b(RENAME|UPDATE|DELETE|INSERT|TRUNCATE|CREATE)\b|DROP (TABLE|COLUMN)|ADD COLUMN/i);
    assert.deepEqual([...montee.matchAll(/DROP CONSTRAINT IF EXISTS "(\w+)"/g)].map((m) => m[1]), ['appels_ia_usage']);
  });
  it('retour arrière écrit : appels retirés, ancien CHECK sans `recours`, journal en dernier', () => {
    assert.equal(RETOUR.length, 4);
    assert.deepEqual(usagesDe(RETOUR[2]!), USAGES_IA.filter((u) => u !== 'recours' && u !== 'marketing_contenu' && u !== 'traduction'));
    assert.equal(RETOUR.at(-1), `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${QUAND};`);
  });
  it('journal : idx 64 à la suite de 0063, date croissante', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0064_recours_usage');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when, i], ['0063_suites_mesure', 64, QUAND, 64]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
  });
});

describe('migration 0064 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  const ANNULER = new Error('annuler');

  it('usage `recours` accepté et compté à part du moteur ; retour arrière dans une transaction annulée', async () => {
    await base.sql`truncate appels_ia restart identity cascade`;
    const jetons = { inputTokens: 10, outputTokens: 5, cacheCreationTokens: 0, cacheReadTokens: 0 };
    assert.equal(await enregistrerAppel(base.db, { usage: 'recours', modele: 'claude-sonnet-5-5', jetons, passageId: null }), true);
    assert.equal(await enregistrerAppel(base.db, { usage: 'moteur', modele: 'claude-sonnet-5-5', jetons, passageId: null }), true);
    assert.deepEqual([await appelsRecoursDuJour(base.db, new Date()), await appelsMoteurDuJour(base.db, new Date())], [1, 1]);
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const r of RETOUR.slice(0, -1)) await tx.unsafe(r);
      assert.equal((await tx`select count(*)::int as n from appels_ia where usage = 'recours'`)[0]!.n, 0, 'retour : appels `recours` retirés');
      await assert.rejects(tx`insert into appels_ia (usage, modele, jetons_entree, jetons_sortie, jetons_cache_ecriture, jetons_cache_lecture, cout_usd, version_tarif) values ('recours', 'x', 1, 1, 0, 0, 0, 'v')`.then(() => tx`select 1`), /appels_ia_usage/);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal(await appelsRecoursDuJour(base.db, new Date()), 1, 'transaction annulée : l\'appel reste');
  });
});

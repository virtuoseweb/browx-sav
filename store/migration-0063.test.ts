// Migration 0063 (lot suites, Simon, 2026-11-23 : colonnes de mesure des suites sur `simulations`, usage `suite` dans `appels_ia`) : fichier, journal et schéma
// sans base ; sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : la base refuse une mesure de suite au rang 1, une mesure partielle ou
// hors liste, accepte l'usage `suite` ; retour arrière rejoué dans une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { ISSUES_SUITE, SOURCES_SUITE, TYPES_SUITE } from '../core/suite.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import * as s from './schema.ts';
import { USAGES_IA } from './schema-appels-ia.ts';
import { ISSUES_SUITE_BASE, SOURCES_SUITE_BASE, TYPES_SUITE_BASE, simulations } from './schema-simulations.ts';

const SQL = readFileSync(new URL('./migrations/0063_suites_mesure.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const MONTEE = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '');
const RETOUR = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1798300000000;
const montee = MONTEE.join('\n');
const listeApres = (champ: string): string[] => {
  const m = new RegExp(`"${champ}" in \\(([^)]*)\\)`).exec(montee);
  return m === null ? [] : [...m[1]!.matchAll(/'(\w+)'/g)].map((x) => x[1]!);
};

describe('migration 0063 : fichier, journal et schéma', () => {
  it('listes du CHECK égales aux constantes du code (core/suite.ts et copie du schéma) ; usage `suite` en dernier', () => {
    assert.deepEqual(listeApres('suite_type'), [...TYPES_SUITE]);
    assert.deepEqual(listeApres('suite_source'), [...SOURCES_SUITE]);
    assert.deepEqual(listeApres('suite_issue'), [...ISSUES_SUITE]);
    assert.deepEqual([[...TYPES_SUITE_BASE], [...SOURCES_SUITE_BASE], [...ISSUES_SUITE_BASE]], [[...TYPES_SUITE], [...SOURCES_SUITE], [...ISSUES_SUITE]]);
    assert.deepEqual(listeApres('usage'), USAGES_IA.filter((u) => u !== 'recours' && u !== 'marketing_contenu' && u !== 'traduction')); // 0064 ajoute `recours`, 0072 `marketing_contenu`, 0087 `traduction`
    assert.equal(USAGES_IA.at(-4), 'suite');
  });
  it('additive hormis le CHECK des usages ; aucune insertion dans parametres ; aucune colonne de texte', () => {
    assert.doesNotMatch(montee, /\b(RENAME|UPDATE|DELETE|INSERT|TRUNCATE)\b|DROP (TABLE|COLUMN)|NOT NULL|DEFAULT/i);
    assert.deepEqual([...montee.matchAll(/ADD COLUMN IF NOT EXISTS "(\w+)" text/g)].map((m) => m[1]), ['suite_type', 'suite_source', 'suite_issue']);
    assert.deepEqual([...montee.matchAll(/DROP CONSTRAINT IF EXISTS "(\w+)"/g)].map((m) => m[1]), ['appels_ia_usage']);
    assert.match(montee, /"simulations"\."rang" > 1/);
  });
  it('retour arrière écrit : appels retirés, ancien CHECK sans `suite`, contrainte et colonnes retirées, journal en dernier', () => {
    assert.equal(RETOUR.length, 6);
    assert.ok(RETOUR[2]!.includes(`'juge_redaction'));`) && !RETOUR[2]!.includes(`'suite'`));
    assert.equal(RETOUR.at(-1), `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${QUAND};`);
  });
  it('journal : idx 63 à la suite de 0062, date croissante', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0063_suites_mesure');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when, i], ['0062_redaction_modeles_appris', 63, QUAND, 63]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
  });
  it('schéma drizzle : trois colonnes et la contrainte nommée', () => {
    const t = getTableConfig(simulations);
    assert.deepEqual(t.columns.map((c) => c.name).filter((n) => n.startsWith('suite_')).sort(), ['suite_issue', 'suite_source', 'suite_type']);
    assert.ok(t.checks.some((c) => c.name === 'simulations_suite'));
  });
});

describe('migration 0063 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  const ANNULER = new Error('annuler');

  it('mesure refusée au rang 1, partielle ou hors liste ; acceptée au rang 2 ; usage `suite` accepté ; retour arrière dans une transaction annulée', async () => {
    await base.sql`truncate passages, fils, decisions, simulations, appels_ia restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    await base.db.insert(s.fils).values({ id: 'fil-s', etat: 'HUMAIN' });
    const [d] = await base.db.insert(s.decisions).values({
      passageId: p!.id, filId: 'fil-s', messageGmail: 'm-s', versionRouteur: 'v', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [], motif: 'suite_remerciement', regle: 'suite', urgente: false,
    }).returning();
    const ligne = (rang: number, suite: { suiteType?: string; suiteSource?: string; suiteIssue?: string }) => base.db.insert(simulations).values({
      decisionId: d!.id, filId: 'fil-s', rang, rangsDuFil: rang, messageGmail: `c${rang}`, contexteEquipeRetire: rang > 1, versionOmbre: `v${Math.random()}`, passageId: p!.id, route: 'aucune_action', routeAujourdhui: 'exception',
      codeMessage: null, actions: [], urgente: false, motif: 'suite_remerciement', regle: 'suite', prenomPresent: false, etape: 'fin', sansClassifieur: false, source: 'chaine', ...suite,
    } as never);
    const refuse = (e: unknown) => /simulations_suite/.test(String((e as { cause?: unknown }).cause ?? e));
    const complete = { suiteType: 'remerciement', suiteSource: 'regle', suiteIssue: 'sans_action' };
    await assert.rejects(ligne(1, complete), refuse, 'rang 1');
    await assert.rejects(ligne(2, { suiteType: 'remerciement' }), refuse, 'partielle');
    await assert.rejects(ligne(2, { ...complete, suiteType: 'rembourser' }), refuse, 'hors liste');
    await ligne(2, complete);
    await ligne(1, {});
    assert.deepEqual((await base.sql`select rang, suite_type, suite_source, suite_issue from simulations order by rang`).map((r) => [r.rang, r.suite_type, r.suite_source, r.suite_issue]),
      [[1, null, null, null], [2, 'remerciement', 'regle', 'sans_action']]);
    await base.sql`insert into appels_ia (usage, modele, jetons_entree, jetons_sortie, jetons_cache_ecriture, jetons_cache_lecture, cout_usd, version_tarif) values ('suite', 'x', 1, 1, 0, 0, 0, 'v')`;
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const r of RETOUR.slice(0, -1)) await tx.unsafe(r);
      const cols = await tx`select column_name from information_schema.columns where table_name = 'simulations' and column_name like 'suite_%'`;
      assert.equal(cols.length, 0, 'retour : colonnes absentes');
      assert.equal((await tx`select count(*)::int as n from appels_ia`)[0]!.n, 0, 'retour : appels `suite` retirés');
      await assert.rejects(tx`insert into appels_ia (usage, modele, jetons_entree, jetons_sortie, jetons_cache_ecriture, jetons_cache_lecture, cout_usd, version_tarif) values ('suite', 'x', 1, 1, 0, 0, 0, 'v')`.then(() => tx`select 1`), /appels_ia_usage/);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await base.sql`select count(*)::int as n from simulations where suite_type is not null`)[0]!.n, 1, 'transaction annulée : la mesure reste');
  });
});

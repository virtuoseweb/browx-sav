// Migration 0068 (rejeu par fil entier, lot R3, 2026-11-23 : deux colonnes de codes sur `simulations`, tables `executions_mesure` et `verdicts_fil`, vue
// `etapes_mesurees`) : fichier, journal et schéma sans base ; sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : contraintes, vue sans
// les fils de contrôle, retour arrière rejoué dans une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { CAUSES_ETAPE, STATUTS_ETAPE } from '../core/comparateur-etape.ts';
import { EXCLUSIONS_DURES } from '../core/exclusions-dures.ts';
import { CODES_MASQUE } from '../core/faits-a-la-date.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { CAUSES_ETAPE_BASE, ETAPES_MAX, executionsMesure, FORMAT_ETIQUETTE, STATUTS_ETAPE_BASE, verdictsFil } from './schema-mesure.ts';
import { CODES_MASQUE_BASE, EXCLUSIONS_DURES_BASE, simulations } from './schema-simulations.ts';

const SQL = readFileSync(new URL('./migrations/0068_mesure_rejeu_fil.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
const RETOUR = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE|DROP TABLE|DROP VIEW) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const QUAND = 1798800000000;
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const listeDe = (contrainte: string, colonne: string): string[] => {
  const c = new RegExp(`CONSTRAINT "${contrainte}" CHECK \\(([^\\n]*)`).exec(montee)![1]!;
  return [...(new RegExp(`"${colonne}" (?:in \\(|<@ array\\[)([^)\\]]*)`).exec(c)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]!);
};

describe('migration 0068 : fichier, journal et schéma', () => {
  it('listes des CHECK égales aux constantes du code (masques, exclusions dures, statuts, causes) ; étapes au plus 8 ; étiquette au format de l\'ombre', () => {
    assert.deepEqual([...CODES_MASQUE_BASE], [...CODES_MASQUE]);
    assert.deepEqual([...EXCLUSIONS_DURES_BASE], [...EXCLUSIONS_DURES]);
    assert.deepEqual(listeDe('simulations_faits_masques', 'faits_masques'), [...CODES_MASQUE]);
    assert.deepEqual(listeDe('simulations_exclusion_dure', 'exclusion_dure'), [...EXCLUSIONS_DURES]);
    assert.deepEqual([...STATUTS_ETAPE_BASE], [...STATUTS_ETAPE]);
    assert.deepEqual([...CAUSES_ETAPE_BASE], [...CAUSES_ETAPE]);
    assert.deepEqual(listeDe('verdicts_fil_verdict', 'verdict'), [...STATUTS_ETAPE]);
    assert.deepEqual(listeDe('verdicts_fil_cause', 'cause_rupture'), [...CAUSES_ETAPE]);
    assert.match(montee, new RegExp(`cardinality\\("simulations"."faits_masques"\\) <= ${ETAPES_MAX}`));
    assert.match(montee, /"nb_etapes" between 0 and 8/);
    assert.ok(montee.includes(`~ '${FORMAT_ETIQUETTE}'`));
  });
  it('additive : aucune donnée modifiée, aucune insertion dans parametres, aucune colonne de texte libre sur les simulations', () => {
    assert.doesNotMatch(montee, /\b(RENAME|UPDATE|DELETE|INSERT|TRUNCATE)\b|DROP (TABLE|COLUMN|VIEW|CONSTRAINT)/i);
    assert.deepEqual([...montee.matchAll(/ALTER TABLE "simulations" ADD COLUMN IF NOT EXISTS "(\w+)"/g)].map((m) => m[1]), ['faits_masques', 'exclusion_dure']);
    assert.match(montee, /WHERE v\."echantillon" = 'mesure';$/, 'la vue ne montre jamais un fil de contrôle');
  });
  it('retour arrière écrit : vue, tables, contraintes et colonnes retirées, journal en dernier', () => {
    assert.equal(RETOUR.length, 8);
    assert.equal(RETOUR[0], 'DROP VIEW IF EXISTS "etapes_mesurees";');
    assert.equal(RETOUR.at(-1), `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${QUAND};`);
  });
  it('journal : idx 68 à la suite de 0067, date croissante', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0068_mesure_rejeu_fil');
    assert.deepEqual([JOURNAL[i - 1]!.tag.slice(0, 4), JOURNAL[i]!.idx, JOURNAL[i]!.when, i], ['0067', 68, QUAND, 68]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
  });
  it('schéma drizzle : mêmes colonnes et mêmes contraintes nommées que la migration', () => {
    for (const [table, nom] of [[executionsMesure, 'executions_mesure'], [verdictsFil, 'verdicts_fil']] as const) {
      const t = getTableConfig(table);
      const bloc = new RegExp(`CREATE TABLE IF NOT EXISTS "${nom}" \\(([\\s\\S]*?)\\n\\);`).exec(montee)![1]!;
      assert.deepEqual(t.columns.map((c) => c.name).sort(), [...bloc.matchAll(/^\t"(\w+)" /gm)].map((m) => m[1]).sort(), nom);
      assert.deepEqual(t.checks.map((c) => c.name).sort(), [...bloc.matchAll(new RegExp(`CONSTRAINT "(${nom}_\\w+)"`, 'g'))].map((m) => m[1]).sort(), nom);
    }
    const sim = getTableConfig(simulations);
    assert.ok(['faits_masques', 'exclusion_dure'].every((c) => sim.columns.some((x) => x.name === c)));
    assert.ok(['simulations_faits_masques', 'simulations_exclusion_dure'].every((c) => sim.checks.some((x) => x.name === c)));
  });
});

describe('migration 0068 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let execution = 0;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate executions_mesure, verdicts_fil, fils restart identity cascade`;
    await base.sql`insert into fils (id) values ('f1'), ('f2')`;
    [{ id: execution }] = await base.sql`insert into executions_mesure (mode, etiquette, version_juge, version_comparateur) values ('rejeu', 'ref1', 'j', 'c') returning id` as unknown as { id: number }[];
  });
  const ANNULER = new Error('annuler');
  const etape = (statut: string, chaine = false) => ({ rang: 1, simulation_id: null, statut, cause: null, meme_finalite: null, memes_actions: true, resolution_correcte: null, actions_service: ['annulation'], actions_equipe: [], source_verdict: 'code', chaine_divergente: chaine, rouge_masque: false, masques: [] });
  const verdict = (o: Record<string, unknown>) => {
    const v = { fil_id: 'f1', echantillon: 'mesure', etapes: [etape('rouge')], nb_etapes: 1, etape_rupture: 1, cause_rupture: 'silence', verdict: 'rouge', verdict_controle: null, accord_controle: null, ...o };
    return base.sql`insert into verdicts_fil (execution_id, fil_id, echantillon, etapes, nb_etapes, etape_rupture, cause_rupture, verdict, verdict_controle, accord_controle)
      values (${execution}, ${v.fil_id as string}, ${v.echantillon as string}, ${JSON.stringify(v.etapes)}::jsonb, ${v.nb_etapes as number}, ${v.etape_rupture as number | null},
      ${v.cause_rupture as string | null}, ${v.verdict as string}, ${v.verdict_controle as string | null}, ${v.accord_controle as boolean | null})`;
  };

  it('contraintes : rupture exigée hors vert, nulle au vert, dans les étapes ; contrôle sur un fil de contrôle seulement ; un fil par exécution ; codes fermés', async () => {
    await verdict({});
    await assert.rejects(verdict({ fil_id: 'f2', etape_rupture: null }), /verdicts_fil_rupture/);
    await assert.rejects(verdict({ fil_id: 'f2', verdict: 'vert', cause_rupture: null }), /verdicts_fil_rupture/);
    await assert.rejects(verdict({ fil_id: 'f2', etape_rupture: 2 }), /verdicts_fil_rupture/);
    await assert.rejects(verdict({ fil_id: 'f2', nb_etapes: 2 }), /verdicts_fil_etapes/);
    await assert.rejects(verdict({ fil_id: 'f2', verdict_controle: 'rouge', accord_controle: true }), /verdicts_fil_controle/);
    await assert.rejects(verdict({ fil_id: 'f2', cause_rupture: 'texte libre' }), /verdicts_fil_cause/);
    await assert.rejects(verdict({}), /verdicts_fil_execution_fil/);
    await assert.rejects(base.sql`insert into executions_mesure (mode, etiquette, version_juge, version_comparateur) values ('rejeu', 'Ref 1', 'j', 'c')`, /executions_mesure_etiquette/);
    await assert.rejects(base.sql`update executions_mesure set statut = 'reussi'`, /executions_mesure_fin/);
  });
  it('simulations : masques en codes fermés (8 au plus), exclusion dure en code fermé et sur une exception seulement ; null accepté (lignes d\'avant)', async () => {
    await base.sql`truncate passages, decisions, simulations restart identity cascade`;
    const [{ id: p }] = await base.sql`insert into passages (statut, mode, comptes) values ('reussi', 'ombre', '{}') returning id` as unknown as { id: number }[];
    const [{ id: d }] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente)
      values (${p}, 'f1', 'm1', 'r', 'exception', 'exception', '{}', 'm', 'r', false) returning id` as unknown as { id: number }[];
    let rang = 0;
    const sim = (route: string, masques: string[] | null, exclusion: string | null) => { rang += 1; return base.sql`insert into simulations (decision_id, fil_id, rang, rangs_du_fil, message_gmail, message_le, contexte_equipe_retire, version_ombre, passage_id, route, route_aujourdhui, actions, urgente, motif, regle, prenom_present, etape, sans_classifieur, source, faits_masques, exclusion_dure)
      values (${d}, 'f1', ${rang}, 8, ${`m${rang}`}, now(), ${rang > 1}, 'v', ${p}, ${route}, 'exception', '{}', false, 'm', 'r', false, 'fin', false, 'chaine', ${masques}, ${exclusion})`; };
    await sim('exception', null, null);
    await sim('exception', ['futurlog_non_date', 'commande_posterieure'], 'sante');
    await assert.rejects(sim('exception', ['numero_12345'], null), /simulations_faits_masques/);
    await assert.rejects(sim('exception', [...CODES_MASQUE, 'futurlog_non_date'], null), /simulations_faits_masques/);
    await assert.rejects(sim('exception', [], 'texte libre'), /simulations_exclusion_dure/);
    await assert.rejects(sim('modele_brow_x', [], 'sante'), /simulations_exclusion_dure/);
  });
  it('vue : une ligne par étape des fils de mesure, colonnes typées ; un fil de contrôle n\'y est jamais', async () => {
    await verdict({ etapes: [{ ...etape('vert'), rang: 1 }, { ...etape('ecart'), rang: 2 }, { ...etape('rouge', true), rang: 3 }], nb_etapes: 3, etape_rupture: 2, verdict: 'ecart', cause_rupture: 'chemin_different' });
    await verdict({ fil_id: 'f2', echantillon: 'controle', verdict_controle: 'rouge', accord_controle: true });
    const v = await base.sql`select fil_id, etape, rang, statut, chaine_divergente, memes_actions, actions_service, etape_rupture, verdict_fil, mode, etiquette from etapes_mesurees order by etape`;
    assert.deepEqual(v.map((r) => ({ ...r })), [1, 2, 3].map((n) => ({
      fil_id: 'f1', etape: n, rang: n, statut: ['vert', 'ecart', 'rouge'][n - 1], chaine_divergente: n === 3, memes_actions: true, actions_service: ['annulation'], etape_rupture: 2,
      verdict_fil: 'ecart', mode: 'rejeu', etiquette: 'ref1',
    })));
  });
  it('retour arrière rejoué dans une transaction annulée : vue, tables et colonnes retirées', async () => {
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const r of RETOUR.slice(0, -1)) await tx.unsafe(r);
      const [n] = await tx`select count(*)::int as n from information_schema.columns where table_name = 'simulations' and column_name in ('faits_masques', 'exclusion_dure')`;
      const [t] = await tx`select count(*)::int as n from pg_class where relname in ('executions_mesure', 'verdicts_fil', 'etapes_mesurees')`;
      assert.deepEqual([n!.n, t!.n], [0, 0]);
      throw ANNULER;
    }), (e) => e === ANNULER);
    const [t] = await base.sql`select count(*)::int as n from pg_class where relname in ('executions_mesure', 'verdicts_fil', 'etapes_mesurees')`;
    assert.equal(t!.n, 3, 'transaction annulée : tout reste');
  });
});

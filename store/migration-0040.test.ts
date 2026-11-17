// Migration 0040 (lot 3, tranche 1, simulations.etat_simule et faits_non_dates) : additive, colonnes nulles pour les lignes d'avant, retour arrière documenté dans le
// fichier même et PROUVÉ sur base jetable : montée, ligne écrite, retour (colonnes et contrainte absentes, ligne gardée), remontée (ligne gardée, colonnes nulles).
// Base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) ; données synthétiques.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import * as s from './schema.ts';
import { simulations } from './schema-simulations.ts';

const FICHIER = readFileSync(new URL('./migrations/0040_simulations_etat_chaine.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
// Montée : les instructions du fichier, hors commentaires. Retour : les lignes « --   ALTER ... » du fichier (jamais écrites ailleurs).
const MONTEE = FICHIER.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '');
const RETOUR = FICHIER.split('\n').filter((l) => /^--\s+ALTER TABLE/.test(l)).map((l) => l.replace(/^--\s+/, ''));

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('migration 0040 : fichier et journal', () => {
  it('additive (colonnes IF NOT EXISTS, nulles, sans défaut ni NOT NULL), une contrainte de forme, retour arrière écrit ; journal idx 40 après 0039', () => {
    assert.doesNotMatch(MONTEE.join('\n'), /\b(DROP|RENAME|CREATE TABLE|UPDATE|DELETE|INSERT)\b|NOT NULL|DEFAULT/i);
    assert.deepEqual(MONTEE.map((x) => x.match(/^ALTER TABLE "(\w+)" (ADD COLUMN IF NOT EXISTS "(\w+)"|ADD CONSTRAINT "(\w+)")/)?.slice(1).filter((y, i) => i !== 1 && y !== undefined).join(':')),
      ['simulations:etat_simule', 'simulations:faits_non_dates', 'simulations:simulations_etat_simule']);
    assert.equal(RETOUR.length, 3);
    assert.ok(RETOUR.every((x) => /\bDROP\b/.test(x) && /\bIF EXISTS\b/.test(x)));
    const i = JOURNAL.findIndex((x) => x.tag === '0040_simulations_etat_chaine');
    assert.equal(JOURNAL[i]!.idx, 40);
    assert.equal(JOURNAL[i - 1]!.tag, '0039_modeles_versions_codes_t19_t22');
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
  });
});

describe('migration 0040 : montée, retour, remontée sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const colonnes = async () => (await base.sql`select column_name from information_schema.columns where table_name = 'simulations' and column_name in ('etat_simule', 'faits_non_dates') order by 1`).map((x) => x.column_name as string);
  const contrainte = async () => (await base.sql`select conname from pg_constraint where conname = 'simulations_etat_simule'`).length;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  it('une ligne écrite avec les colonnes survit au retour (colonnes et contrainte absentes) et à la remontée (colonnes nulles, contrainte revenue)', async () => {
    await base.sql`truncate passages, fils, decisions, simulations restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    await base.db.insert(s.fils).values({ id: 'fil-m', etat: 'HUMAIN' });
    const [d] = await base.db.insert(s.decisions).values({
      passageId: p!.id, filId: 'fil-m', messageGmail: 'm-m', versionRouteur: 'v', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [], motif: 'fil_humain', regle: 'R11 a', urgente: false,
    }).returning();
    await base.db.insert(simulations).values({
      decisionId: d!.id, filId: 'fil-m', rang: 1, rangsDuFil: 1, messageGmail: 'c1', contexteEquipeRetire: false, versionOmbre: 'v1', passageId: p!.id, route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x',
      codeMessage: 'T6', actions: [], urgente: false, motif: 'modele', regle: '§test', prenomPresent: false, etape: 'fin', sansClassifieur: false, source: 'chaine',
      etatSimule: { modeleDejaEnvoye: 'T6', messagesSortants: 1, envois: [{ code: 'T6', le: '2026-11-10T07:00:00.000Z' }], ticketF1: null }, faitsNonDates: false,
    });
    assert.deepEqual(await colonnes(), ['etat_simule', 'faits_non_dates']);
    assert.equal(await contrainte(), 1);
    for (const r of RETOUR) await base.sql.unsafe(r);
    assert.deepEqual(await colonnes(), [], 'retour : colonnes absentes');
    assert.equal(await contrainte(), 0, 'retour : contrainte absente');
    assert.deepEqual((await base.sql`select rang, route, code_message from simulations`).map((x) => [x.rang, x.route, x.code_message]), [[1, 'modele_brow_x', 'T6']], 'retour : la ligne est gardée');
    for (const m of MONTEE) await base.sql.unsafe(m);
    assert.deepEqual(await colonnes(), ['etat_simule', 'faits_non_dates']);
    assert.equal(await contrainte(), 1);
    assert.deepEqual((await base.sql`select rang, etat_simule, faits_non_dates from simulations`).map((x) => [x.rang, x.etat_simule, x.faits_non_dates]), [[1, null, null]], 'remontée : la ligne est gardée, colonnes nulles (donc lue « sans état »)');
  });
});

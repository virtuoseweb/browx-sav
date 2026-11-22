// Migration 0059 (lot V5, V5-T13-TROP-TARD : type d'événement de suite `trop_tard:<geste>` ajouté aux deux CHECK de `etapes_conversation`) : fichier, journal et schéma sans base ;
// sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : `trop_tard:` accepté en événement et en sujet, un type inconnu refusé, retour arrière rejoué dans
// une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { TYPES_EVENEMENT, TYPES_SUITE } from '../core/conversation.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { etapesConversation } from './schema-conversations.ts';

const SQL = readFileSync(new URL('./migrations/0059_trop_tard_evenement.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1797900000000;

describe('migration 0059 : fichier, journal et schéma', () => {
  it('les deux CHECK réécrits énumèrent exactement les types de core/conversation.ts, trop_tard compris', () => {
    const listes = [...montee.matchAll(/ADD CONSTRAINT "(etapes_conversation_(?:evenement|sujet))" CHECK \([^']*'\^\(([^)]*)\):/g)];
    assert.deepEqual(listes.map((m) => m[1]), ['etapes_conversation_evenement', 'etapes_conversation_sujet']);
    for (const m of listes) assert.deepEqual(m[2]!.split('|'), [...TYPES_EVENEMENT], m[1]);
    assert.ok(TYPES_EVENEMENT.includes('trop_tard') && TYPES_SUITE.includes('trop_tard'));
    const schema = getTableConfig(etapesConversation).checks.filter((c) => c.name === 'etapes_conversation_evenement' || c.name === 'etapes_conversation_sujet');
    assert.equal(schema.length, 2, 'les deux CHECK existent au schéma drizzle');
  });
  it('additive : contraintes remplacées, aucune écriture ni colonne ; retour arrière écrit, journal retiré en dernier', () => {
    assert.doesNotMatch(montee, /\b(INSERT|DELETE|UPDATE|RENAME|TRUNCATE)\b|DROP (TABLE|COLUMN)|ADD COLUMN/i);
    assert.deepEqual([...montee.matchAll(/DROP CONSTRAINT IF EXISTS "(\w+)"/g)].map((x) => x[1]), ['etapes_conversation_evenement', 'etapes_conversation_sujet']);
    assert.match(retourArriere.at(-1)!, new RegExp(`^DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${QUAND};$`));
    assert.ok(retourArriere.some((l) => /ADD CONSTRAINT "etapes_conversation_evenement" CHECK .*paiement_recu\):/.test(l)), 'ancien CHECK rétabli');
  });
  it('journal : idx 59 à la suite de 0058, date croissante (0060 : lot mesures réelles, à la suite)', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0059_trop_tard_evenement');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when, i], ['0058_constats_lus', 59, QUAND, 59]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
  });
});

describe('migration 0059 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let dossierId: number;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate etapes_conversation, dossiers restart identity cascade`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'AUTO', now()) returning id`;
    dossierId = d!.id as number;
  });
  const ANNULER = new Error('annuler');
  const ecrire = (evenement: string, sujet: string | null) => base.sql`insert into etapes_conversation (dossier_id, evenement, source, etape_avant, etape_apres, issue, version_moteur, sujet)
    values (${dossierId}, ${evenement}, 'moteur', 'initiale', 'initiale', 'prevu', 'test', ${sujet})`;

  it('trop_tard est accepté en événement et en sujet, chaque type de la liste aussi', async () => {
    for (const [i, t] of TYPES_EVENEMENT.entries()) await ecrire(`${t}:g${i}`, `${t}:s${i}`);
    assert.equal((await base.sql`select count(*)::int as n from etapes_conversation`)[0]!.n, TYPES_EVENEMENT.length);
  });
  it('un type hors liste est refusé, en événement (etapes_conversation_evenement) comme en sujet (etapes_conversation_sujet)', async () => {
    await assert.rejects(ecrire('trop_tot:1', null), /etapes_conversation_evenement/);
    await assert.rejects(ecrire('trop_tard:', null), /etapes_conversation_evenement/);
    await assert.rejects(ecrire('trop_tard:1', 'trop_tot:1'), /etapes_conversation_sujet/);
  });
  it('retour arrière rejoué dans une transaction annulée : l\'ancien CHECK refuse trop_tard ; 0059 reste en place', async () => {
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 1);
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      await assert.rejects(tx.savepoint((sp) => sp`insert into etapes_conversation (dossier_id, evenement, source, etape_avant, etape_apres, issue, version_moteur) values (${dossierId}, 'trop_tard:1', 'moteur', 'initiale', 'initiale', 'prevu', 'test')`), /etapes_conversation_evenement/);
      assert.equal((await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 1);
  });
});

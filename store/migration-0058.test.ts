// Migration 0058 (lot V3a, constats lus de Futurlog : `mails_futurlog_statut` élargi à `erreur_reconnue` et `adresse_modifiee`) : fichier, journal et schéma sans base ;
// sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : statuts neufs acceptés, statut inconnu refusé, retour arrière rejoué dans une transaction
// annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { STATUTS_MAIL_FUTURLOG as STATUTS_CORE } from '../core/futurlog-mail.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { STATUTS_MAIL_FUTURLOG, mailsFuturlog } from './schema.ts';

const SQL = readFileSync(new URL('./migrations/0058_constats_lus.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1797800000000;

describe('migration 0058 : fichier, journal et schéma', () => {
  it('liste du CHECK égale à la constante du schéma et à celle de core/futurlog-mail.ts', () => {
    const m = /ADD CONSTRAINT "mails_futurlog_statut" CHECK \("statut" in \(([^)]*)\)\)/.exec(montee);
    assert.ok(m, 'contrainte réécrite');
    assert.deepEqual([...m[1]!.matchAll(/'(\w+)'/g)].map((x) => x[1]), [...STATUTS_MAIL_FUTURLOG]);
    assert.deepEqual([...STATUTS_MAIL_FUTURLOG], [...STATUTS_CORE]);
    assert.ok(STATUTS_MAIL_FUTURLOG.includes('erreur_reconnue') && STATUTS_MAIL_FUTURLOG.includes('adresse_modifiee'));
  });
  it('additive : la contrainte est remplacée, aucune écriture ni colonne ; retour arrière écrit, journal retiré en dernier', () => {
    assert.doesNotMatch(montee, /\b(INSERT|DELETE|UPDATE|RENAME|TRUNCATE)\b|DROP (TABLE|COLUMN)|ADD COLUMN/i);
    assert.deepEqual([...montee.matchAll(/DROP CONSTRAINT IF EXISTS "(\w+)"/g)].map((x) => x[1]), ['mails_futurlog_statut']);
    assert.match(retourArriere.at(-1)!, new RegExp(`^DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${QUAND};$`));
    assert.ok(retourArriere.some((l) => /ADD CONSTRAINT "mails_futurlog_statut" CHECK \("statut" in \('recue', 'mise_a_jour', 'resolue', 'autre'\)\);$/.test(l)), 'ancien CHECK rétabli');
  });
  it('journal : idx 58 à la suite de 0057, date croissante (0059 : lot V5, à la suite)', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0058_constats_lus');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when, i], ['0057_juge_v2', 58, QUAND, 58]);
  });
  it('schéma drizzle : le CHECK existe sous le même nom', () => {
    assert.ok(getTableConfig(mailsFuturlog).checks.some((c) => c.name === 'mails_futurlog_statut'));
  });
});

describe('migration 0058 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let dossierId: number;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate mails_futurlog, dossiers restart identity cascade`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'AUTO', now()) returning id`;
    dossierId = d!.id as number;
  });
  const ANNULER = new Error('annuler');
  const ecrire = (statut: string, id: string) => base.sql`insert into mails_futurlog (ticket_futurlog, dossier_id, statut, recu_le, message_gmail) values ('106613', ${dossierId}, ${statut}, now(), ${id})`;

  it('les six statuts de la liste sont acceptés', async () => {
    for (const [i, s] of STATUTS_MAIL_FUTURLOG.entries()) await ecrire(s, `m${i}`);
    assert.equal((await base.sql`select count(*)::int as n from mails_futurlog`)[0]!.n, STATUTS_MAIL_FUTURLOG.length);
  });
  it('un statut hors liste est refusé (mails_futurlog_statut)', async () => {
    await assert.rejects(ecrire('perte_confirmee', 'x1'), /mails_futurlog_statut/);
    await assert.rejects(ecrire('Erreur_reconnue', 'x2'), /mails_futurlog_statut/);
  });
  it('retour arrière rejoué dans une transaction annulée : l\'ancien CHECK refuse les statuts neufs ; 0058 reste en place', async () => {
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 1);
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      await assert.rejects(tx.savepoint((sp) => sp`insert into mails_futurlog (ticket_futurlog, dossier_id, statut, recu_le, message_gmail) values ('106613', ${dossierId}, 'erreur_reconnue', now(), 'r1')`), /mails_futurlog_statut/);
      assert.equal((await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 1);
  });
});

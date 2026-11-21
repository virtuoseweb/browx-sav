// Migration 0054 (H13, fin : renvoi de bout en bout) : fichier, journal et schéma sans base ; sur base jetable locale (SAV_TEST_DATABASE_URL, migrations
// appliquées) : colonnes et contraintes neuves, retour arrière rejoué dans une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { CONSTATS_GESTE, MOTIFS_ATTENTE } from '../core/gestes.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { gestes } from './schema-gestes.ts';

const SQL = readFileSync(new URL('./migrations/0054_h13_renvoi.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const instructions = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '');
const montee = instructions.join('\n');
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const listeDe = (contrainte: string): string[] => {
  const m = new RegExp(`"${contrainte}" CHECK \\("\\w+" is null or "\\w+" in \\(([^)]*)\\)`).exec(montee);
  return [...(m?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]!);
};
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1797400000000;

describe('migration 0054 : fichier, journal et schéma', () => {
  it('listes des CHECK égales aux constantes de core/gestes.ts', () => {
    assert.deepEqual(listeDe('gestes_constat'), [...CONSTATS_GESTE]);
    assert.deepEqual(listeDe('gestes_motif_attente'), [...MOTIFS_ATTENTE]);
  });
  it('additive : aucune insertion, aucune écriture dans `parametres`, aucune réécriture ; retour arrière écrit, journal retiré en dernier', () => {
    assert.doesNotMatch(montee, /parametres/i);
    assert.doesNotMatch(montee, /\b(INSERT|DELETE|UPDATE|RENAME|TRUNCATE)\b|DROP (TABLE|COLUMN)/i);
    assert.deepEqual([...montee.matchAll(/DROP CONSTRAINT IF EXISTS "(\w+)"/g)].map((m) => m[1]), ['gestes_constat', 'gestes_motif_attente']);
    assert.match(retourArriere.at(-1)!, new RegExp(`^DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${QUAND};$`));
  });
  it('journal : idx 54 à la suite de 0053, date croissante', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0054_h13_renvoi');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when], ['0053_h13_actions', 54, QUAND]);
    assert.ok(JOURNAL.slice(i + 1).every((x, k) => x.idx === 55 + k && x.when > QUAND), 'les suivantes à la suite');
  });
  it('schéma drizzle : colonnes et contraintes ajoutées présentes', () => {
    const noms = getTableConfig(gestes).columns.map((c) => c.name);
    const checks = getTableConfig(gestes).checks.map((c) => c.name);
    for (const m of montee.matchAll(/ALTER TABLE "gestes" ADD COLUMN IF NOT EXISTS "(\w+)"/g)) assert.ok(noms.includes(m[1]!), m[1]);
    for (const m of montee.matchAll(/ALTER TABLE "gestes" ADD CONSTRAINT "(\w+)" CHECK/g)) assert.ok(checks.includes(m[1]!), m[1]);
    assert.deepEqual([...montee.matchAll(/ADD COLUMN IF NOT EXISTS "(\w+)"/g)].map((m) => m[1]), ['valeur_centimes', 'prepare_par', 'prepare_le']);
  });
});

describe('migration 0054 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => { await base.sql`truncate gestes, dossiers_fils, dossiers, decisions, fils, passages restart identity cascade`; });
  const ANNULER = new Error('annuler');

  async function decor(): Promise<{ dossierId: number; decisionId: number; filId: string }> {
    const filId = 'e'.repeat(16);
    await base.sql`insert into fils (id, etat) values (${filId}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'AUTO', now()) returning id`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${filId}, 'm1', 'v', 'exception', 'exception', '[]'::jsonb, 'erreur_produit', '§3.1', false, ${d!.id}, now()) returning id`;
    return { dossierId: d!.id as number, decisionId: x!.id as number, filId };
  }
  const renvoi = (d: Awaited<ReturnType<typeof decor>>, extra: { preparePar?: string | null; prepareLe?: Date | null; valeur?: number | null } = {}) => base.sql`
    insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, etape, etat, position, simule, lignes, prepare_par, prepare_le, valeur_centimes)
    values (${d.dossierId}, ${d.decisionId}, ${d.filId}, 'm1', '#15432', 'renvoi', 'ordercreate', 'ordercreate', 'a_confirmer', 'confirme', false,
      ${JSON.stringify([{ sku: 'BX-KIT-01', quantite: 1 }])}::jsonb, ${extra.preparePar === undefined ? 'myriam@exemple.test' : extra.preparePar},
      ${extra.prepareLe === undefined ? new Date().toISOString() : extra.prepareLe === null ? null : extra.prepareLe.toISOString()}::timestamptz, ${extra.valeur ?? null}) returning id`;

  it('renvoi réel sans personne qui l\'a préparé : refusé ; auteur sans heure : refusé ; valeur hors bornes ou sur un autre type : refusée', async () => {
    const d = await decor();
    await assert.rejects(renvoi(d, { preparePar: null, prepareLe: null }).then(() => undefined), /gestes_renvoi_prepare/);
    await assert.rejects(renvoi(d, { prepareLe: null }).then(() => undefined), /gestes_prepare/);
    await assert.rejects(renvoi(d, { valeur: -1 }).then(() => undefined), /gestes_valeur/);
    const [g] = await renvoi(d, { valeur: 4490 });
    assert.equal((await base.sql`select valeur_centimes as v from gestes where id = ${g!.id}`)[0]!.v, 4490);
    await assert.rejects(base.sql`update gestes set type = 'annulation', voie = 'ticket_f6', etape = 'ticket_f6', lignes = null where id = ${g!.id}`.then(() => undefined), /gestes_valeur/);
  });
  it('constat `renvoi_cree_main` et motif `valeur_inconnue` acceptés ; une autre valeur refusée', async () => {
    const d = await decor();
    const [g] = await renvoi(d);
    await base.sql`update gestes set etat = 'confirme', confirme_par = 'cindy@exemple.test', confirme_le = now(), etape = 'renvoi_shopify_main' where id = ${g!.id}`;
    await base.sql`update gestes set constat = 'renvoi_cree_main', constat_par = 'cindy@exemple.test', constat_le = now(), commande_renvoi = '#15999' where id = ${g!.id}`;
    await base.sql`update gestes set motif_attente = 'valeur_inconnue' where id = ${g!.id}`;
    await assert.rejects(base.sql`update gestes set motif_attente = 'autre' where id = ${g!.id}`.then(() => undefined), /gestes_motif_attente/);
    await assert.rejects(base.sql`update gestes set constat = 'renvoi_fait' where id = ${g!.id}`.then(() => undefined), /gestes_constat/);
  });
  it('retour arrière rejoué dans une transaction annulée : colonnes retirées, CHECK d\'avant rétablis, journal retiré ; 0054 reste en place', async () => {
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 1);
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      const colonnes = (await tx`select column_name as c from information_schema.columns where table_name = 'gestes'`).map((r) => r.c as string);
      for (const c of ['valeur_centimes', 'prepare_par', 'prepare_le']) assert.ok(!colonnes.includes(c), c);
      const constat = (await tx`select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'gestes_constat'`)[0]!.d as string;
      assert.doesNotMatch(constat, /renvoi_cree_main/);
      const motif = (await tx`select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'gestes_motif_attente'`)[0]!.d as string;
      assert.doesNotMatch(motif, /valeur_inconnue/);
      assert.equal((await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.ok((await base.sql`select column_name as c from information_schema.columns where table_name = 'gestes'`).some((r) => r.c === 'prepare_par'));
  });
});

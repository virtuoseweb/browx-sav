// Migration 0053 (H13, lot R) : fichier, journal et schéma sans base ; sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) :
// réécriture des fiches CancelOrder en demande F6, colonnes et contraintes neuves, retour arrière rejoué dans une transaction annulée.
// Aucune insertion dans `parametres` : positions, plafonds et preuves se posent dans /reglages par l'administration. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { ETAPES_GESTE, MOTIFS_ATTENTE, REPONSES_VUES, VOIES_GESTE } from '../core/gestes.ts';
import { ETATS_FICHE, ETATS_TENANT_LA_COMMANDE } from '../core/remboursement.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { envois, passages } from './schema.ts';
import { fichesRemboursement } from './schema-remboursements.ts';
import { gestes } from './schema-gestes.ts';

const SQL = readFileSync(new URL('./migrations/0053_h13_actions.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const instructions = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '');
const montee = instructions.join('\n');
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE|DROP INDEX|CREATE UNIQUE INDEX) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const listeDe = (contrainte: string): string[] => {
  const m = new RegExp(`"${contrainte}" CHECK \\((?:\\(?"\\w+" is null\\)? (?:or|=) )?[^']*?"\\w+" in \\(([^)]*)\\)`).exec(montee);
  return [...(m?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]!);
};
const colonnesAjoutees = (table: string): string[] => [...montee.matchAll(new RegExp(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "(\\w+)"`, 'g'))].map((m) => m[1]!);
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1797300000000;

describe('migration 0053 : fichier, journal et schéma', () => {
  it('listes des CHECK égales aux constantes de core/gestes.ts et core/remboursement.ts', () => {
    assert.deepEqual(listeDe('gestes_voie'), VOIES_GESTE.filter((v) => v !== 'orderupdate' && v !== 'ticket_f9'), 'orderupdate : migration 0077 ; ticket_f9 : migration 0080');
    assert.deepEqual(listeDe('gestes_etape'), ETAPES_GESTE.filter((e) => e !== 'orderupdate' && e !== 'ticket_f9'), 'orderupdate : migration 0077 ; ticket_f9 : migration 0080');
    assert.deepEqual(listeDe('gestes_motif_attente'), MOTIFS_ATTENTE.filter((m) => m !== 'valeur_inconnue'), 'valeur_inconnue : migration 0054');
    assert.deepEqual(/"reponse_vue_code" in \(([^)]*)\)/.exec(montee)![1]!.match(/T\d+/g), [...REPONSES_VUES]);
    assert.deepEqual(listeDe('fiches_remboursement_etat'), [...ETATS_FICHE]);
    const ouverte = /"fiches_remboursement_ouverte"[^;]*WHERE "etat" in \(([^)]*)\)/.exec(montee)![1]!;
    assert.deepEqual([...ouverte.matchAll(/'(\w+)'/g)].map((x) => x[1]), [...ETATS_TENANT_LA_COMMANDE]);
  });

  it('aucune insertion ni écriture dans `parametres` (H13 : réglages posés par l\'administration seule) ; seules réécritures : la voie CancelOrder', () => {
    assert.doesNotMatch(montee, /parametres/i);
    assert.ok(!retourArriere.some((l) => /parametres/i.test(l)));
    assert.doesNotMatch(montee, /\b(INSERT|DELETE|RENAME|TRUNCATE)\b|DROP (TABLE|COLUMN)/i);
    assert.deepEqual([...montee.matchAll(/UPDATE "(\w+)" SET "(\w+)" = '(\w+)' WHERE "\w+" = '(\w+)'/g)].map((m) => `${m[1]}.${m[2]}:${m[4]}>${m[3]}`), [
      'gestes.voie:cancelorder>ticket_f6', 'gestes.etape:cancelorder>ticket_f6', 'gestes.etape:ordercancel_apres_cancelorder>ordercancel_apres_f6',
    ]);
    assert.match(retourArriere.at(-1)!, new RegExp(`^DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${QUAND};$`));
  });

  it('journal : idx 53 à la suite de 0052, date croissante', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0053_h13_actions');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when], ['0052_gestes', 53, QUAND]);
    assert.ok(JOURNAL.slice(i + 1).every((x, k) => x.idx === 54 + k && x.when > QUAND), 'les suivantes à la suite');
  });

  it('schéma drizzle : colonnes et contraintes ajoutées présentes dans les tables', () => {
    const noms = (t: Parameters<typeof getTableConfig>[0]) => getTableConfig(t).columns.map((c) => c.name);
    const checks = (t: Parameters<typeof getTableConfig>[0]) => getTableConfig(t).checks.map((c) => c.name);
    for (const [table, t] of [['gestes', gestes], ['fiches_remboursement', fichesRemboursement], ['envois', envois], ['passages', passages]] as const) {
      for (const c of colonnesAjoutees(table)) assert.ok(noms(t).includes(c), `${table}.${c}`);
      for (const m of montee.matchAll(new RegExp(`ALTER TABLE "${table}" ADD CONSTRAINT "(\\w+)" CHECK`, 'g'))) assert.ok(checks(t).includes(m[1]!), `${table} ${m[1]}`);
    }
    assert.deepEqual(colonnesAjoutees('fiches_remboursement'), ['geste_id', 'faite_par_service', 'refund_id', 'cle_idempotence', 'detail', 'rembourse_le']);
    assert.ok(getTableConfig(fichesRemboursement).indexes.some((x) => x.config.name === 'fiches_remboursement_cle_idempotence'));
  });
});

describe('migration 0053 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate gestes, fiches_remboursement, envois, dossiers_fils, dossiers, decisions, fils, passages restart identity cascade`;
  });
  const ANNULER = new Error('annuler');

  async function decision(): Promise<{ dossierId: number; decisionId: number; filId: string }> {
    const filId = 'd'.repeat(16);
    await base.sql`insert into fils (id, etat) values (${filId}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'AUTO', now()) returning id`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, ${filId}, 'm1', 'v', 'exception', 'exception', '[]'::jsonb, 'intention_annulation_sans_flux', '§3.1', false, ${d!.id}, now()) returning id`;
    return { dossierId: d!.id as number, decisionId: x!.id as number, filId };
  }

  it('montée rejouée sur l\'état d\'avant (retour arrière, fiche CancelOrder simulée, montée) : la fiche passe en demande F6 ; puis la voie est refusée', async () => {
    const d = await decision();
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      await tx`insert into gestes (dossier_id, decision_id, fil_id, message_gmail, commande, type, voie, etape, etat, position, simule)
        values (${d.dossierId}, ${d.decisionId}, ${d.filId}, 'm1', '#15432', 'annulation', 'cancelorder', 'ordercancel_apres_cancelorder', 'a_confirmer', 'ombre', true)`;
      for (const q of instructions) await tx.unsafe(q);
      const [g] = await tx`select voie, etape from gestes`;
      assert.deepEqual([g!.voie, g!.etape], ['ticket_f6', 'ordercancel_apres_f6']);
      await assert.rejects(tx`update gestes set voie = 'cancelorder'`.then(() => undefined), /gestes_(type_)?voie/);
      throw ANNULER;
    }), (e) => e === ANNULER);
  });

  it('colonnes neuves : version d\'API au format AAAA-MM ; ligne BASE sans réponse de la base refusée', async () => {
    const [p] = await base.sql`insert into passages (statut, mode, version_api_shopify) values ('reussi', 'ombre', '2026-01') returning id`;
    assert.equal((await base.sql`select version_api_shopify as v from passages where id = ${p!.id}`)[0]!.v, '2026-01');
    await assert.rejects(base.sql`update passages set version_api_shopify = 'unstable' where id = ${p!.id}`.then(() => undefined), /passages_version_api_shopify/);
    const def = (await base.sql`select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'envois_reponse_base'`)[0]!.d as string;
    assert.match(def, /code_message.*BASE.*reponse_base_id IS NOT NULL/s);
  });

  it('retour arrière rejoué dans une transaction annulée : colonnes neuves retirées, CHECK d\'avant rétablis, journal drizzle retiré ; 0053 reste en place', async () => {
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 1);
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      const colonnes = async (t: string) => (await tx`select column_name as c from information_schema.columns where table_name = ${t}`).map((r) => r.c as string);
      for (const [t, c] of [['gestes', 'motif_attente'], ['gestes', 'reponse_vue_code'], ['fiches_remboursement', 'geste_id'], ['fiches_remboursement', 'cle_idempotence'],
        ['envois', 'reponse_base_id'], ['passages', 'version_api_shopify']]) assert.ok(!(await colonnes(t!)).includes(c!), `${t}.${c}`);
      const voie = (await tx`select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'gestes_voie'`)[0]!.d as string;
      assert.match(voie, /cancelorder/);
      const etat = (await tx`select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'fiches_remboursement_etat'`)[0]!.d as string;
      assert.doesNotMatch(etat, /ambigu|rembourse_en_cours/);
      assert.equal((await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 1);
    assert.ok((await base.sql`select column_name as c from information_schema.columns where table_name = 'gestes'`).some((r) => r.c === 'motif_attente'));
  });

  it('aucun réglage posé par les migrations : `parametres` ne contient ni position, ni plafond, ni preuve après migration complète', async () => {
    const n = (await base.sql`select count(*)::int as n from parametres where cle like 'geste_%' or cle like 'preuve_%' or cle like '%_max_%' or cle = 'disjoncteur_gestes'`)[0]!.n;
    assert.equal(n, 0);
  });
});

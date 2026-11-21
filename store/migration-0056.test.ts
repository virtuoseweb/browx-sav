// Migration 0056 (revue de la page Réglages : conversation sûre figée à la réservation d'un remboursement par le service) : fichier, journal et schéma
// sans base ; sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : colonne, clé étrangère vers `decisions`, CHECK d'une fiche
// réelle, retour arrière rejoué dans une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { fichesRemboursement } from './schema-remboursements.ts';

const SQL = readFileSync(new URL('./migrations/0056_h13_conversation_figee.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1797600000000;

describe('migration 0056 : fichier, journal et schéma', () => {
  it('additive : une colonne nullable et un CHECK, aucune écriture ni insertion dans `parametres` ; retour arrière écrit, journal retiré en dernier', () => {
    assert.doesNotMatch(montee, /parametres/i);
    assert.doesNotMatch(montee, /\b(INSERT|DELETE|UPDATE|RENAME|TRUNCATE)\b|DROP /i);
    assert.match(montee, /ADD COLUMN IF NOT EXISTS "decision_conversation_id" integer REFERENCES "decisions"\("id"\)/);
    assert.doesNotMatch(montee, /NOT NULL/i);
    assert.match(retourArriere.at(-1)!, new RegExp(`^DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${QUAND};$`));
  });
  it('journal : idx 56 à la suite de 0055, date croissante, suivie de 0057 (juge v2)', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0056_h13_conversation_figee');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when, i], ['0055_h13_base_auto', 56, QUAND, 56]); // les lots suivants (0057, 0058 : lot V3a) s'ajoutent après : le rang ne dépend pas de la fin du journal
    assert.equal(JOURNAL[i + 1]!.tag, '0057_juge_v2');
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
  });
  it('schéma drizzle : la colonne et son CHECK décrits sur `fiches_remboursement`', () => {
    const c = getTableConfig(fichesRemboursement);
    assert.ok(c.columns.some((x) => x.name === 'decision_conversation_id' && !x.notNull));
    assert.ok(c.checks.some((x) => x.name === 'fiches_remboursement_conversation_reelle'));
  });
});

describe('migration 0056 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => { await base.sql`truncate fiches_remboursement, dossiers_fils, dossiers, decisions, fils, passages restart identity cascade`; });
  const ANNULER = new Error('annuler');

  async function decor(): Promise<{ decisionId: number; dossierId: number }> {
    await base.sql`insert into fils (id, etat) values ('f000000000000056', 'NOUVEAU')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values ('#15432', 'NOUVEAU', now()) returning id`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, decide_le)
      values (${p!.id}, 'f000000000000056', 'm1', 'v', 'exception', 'exception', '[]'::jsonb, 'intention_annulation_sans_flux', '§3.1', false, ${d!.id}, now()) returning id`;
    return { decisionId: x!.id as number, dossierId: d!.id as number };
  }
  const fiche = (d: { dossierId: number }, simulee: boolean, decision: number | null) => base.sql`insert into fiches_remboursement
    (dossier_id, commande, regle, simulee, montant_propose_centimes, manques, etat, decision_conversation_id)
    values (${d.dossierId}, ${simulee ? '#15433' : '#15432'}, 'annulation_avant_expedition', ${simulee}, 3000, '[]'::jsonb, 'a_valider', ${decision}) returning id`;

  it('colonne nullable ; une décision existante sur une fiche réelle ; refusée sur une fiche simulée ou vers une décision absente', async () => {
    const d = await decor();
    await fiche(d, false, null);
    await base.sql`truncate fiches_remboursement restart identity cascade`;
    await fiche(d, false, d.decisionId);
    await assert.rejects(fiche(d, true, d.decisionId), /fiches_remboursement_conversation_reelle/);
    await base.sql`truncate fiches_remboursement restart identity cascade`;
    await assert.rejects(fiche(d, false, d.decisionId + 999), /foreign key|clé étrangère/i);
  });
  it('retour arrière rejoué dans une transaction annulée : colonne et journal retirés ; 0056 reste en place', async () => {
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 1);
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      const cols = (await tx`select column_name as n from information_schema.columns where table_name = 'fiches_remboursement'`).map((r) => r.n as string);
      assert.ok(!cols.includes('decision_conversation_id'));
      assert.equal((await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await base.sql`select count(*)::int as n from information_schema.columns where table_name = 'fiches_remboursement' and column_name = 'decision_conversation_id'`)[0]!.n, 1);
  });
});

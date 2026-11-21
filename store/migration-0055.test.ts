// Migration 0055 (H13, fin : réponse tirée de la base en automatique, K8) : fichier, journal et schéma sans base ; sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : deux index uniques d'envois, contrôle de doublon nommé, retour arrière rejoué dans une transaction
// annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { envois } from './schema.ts';

const SQL = readFileSync(new URL('./migrations/0055_h13_base_auto.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const instructions = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '');
const montee = instructions.join('\n');
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|DROP INDEX|ALTER TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1797500000000;

describe('migration 0055 : fichier, journal et schéma', () => {
  it('additive : deux index, un contrôle et le CHECK des étapes de conversation élargi à BASE ; aucune écriture, aucune insertion dans `parametres` ; retour arrière écrit, journal retiré en dernier', () => {
    assert.doesNotMatch(montee, /parametres/i);
    assert.doesNotMatch(montee, /\b(INSERT|DELETE|UPDATE|RENAME|TRUNCATE)\b|DROP (TABLE|COLUMN|INDEX)/i);
    assert.deepEqual([...montee.matchAll(/DROP CONSTRAINT "(\w+)"/g)].map((m) => m[1]), ['etapes_conversation_modele'], 'seul le CHECK du code de modèle est remplacé');
    assert.match(montee, /ADD CONSTRAINT "etapes_conversation_modele" CHECK \("code_modele" is null or "code_modele" ~ '\^\(\[TF\]\[1-9\]\[0-9\]\{0,2\}\|BASE\)\$'\)/);
    assert.deepEqual([...montee.matchAll(/CREATE UNIQUE INDEX IF NOT EXISTS "(\w+)"/g)].map((m) => m[1]), ['envois_reponse_base_unique', 'envois_une_reponse_produit']);
    assert.match(montee, /RAISE EXCEPTION 'migration 0055 : deux réponses de question produit/);
    assert.match(retourArriere.at(-1)!, new RegExp(`^DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${QUAND};$`));
  });
  it('journal : idx 55 à la suite de 0054, date croissante, suivie de 0056', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0055_h13_base_auto');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when, JOURNAL[i + 1]?.tag], ['0054_h13_renvoi', 55, QUAND, '0056_h13_conversation_figee']);
  });
  it('schéma drizzle : les deux index décrits sur `envois`', () => {
    const noms = getTableConfig(envois).indexes.map((x) => x.config.name);
    for (const n of ['envois_reponse_base_unique', 'envois_une_reponse_produit']) assert.ok(noms.includes(n), n);
  });
});

describe('migration 0055 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => { await base.sql`truncate etapes_conversation, envois, reponses_base, dossiers_fils, dossiers, decisions, fils, passages restart identity cascade`; });
  const ANNULER = new Error('annuler');

  async function decor(): Promise<{ passageId: number; decisionId: number; dossierId: number }> {
    await base.sql`insert into fils (id, etat) values ('f000000000000055', 'NOUVEAU')`;
    const [d] = await base.sql`insert into dossiers (commande, etat, maj_le) values (null, 'NOUVEAU', now()) returning id`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, code_message, dossier_id, decide_le)
      values (${p!.id}, 'f000000000000055', 'm1', 'v', 'modele_brow_x', 'modele_brow_x', '[]'::jsonb, 'question_produit_attente', '§3.1', false, 'T15', ${d!.id}, now()) returning id`;
    return { passageId: p!.id as number, decisionId: x!.id as number, dossierId: d!.id as number };
  }
  const reponse = (dossierId: number) => base.sql`insert into reponses_base (chemin, jeu, issue, simulee, dossier_id, gabarit, entrees, empreinte_entrees, version)
    values ('passage', 'auto', 'ok', false, ${dossierId}, 'Bonjour {prenom},\n\nLe kit contient dix pads.', '{7}', ${'a'.repeat(64)}, 1) returning id`;
  const envoi = (d: Awaited<ReturnType<typeof decor>>, code: string, message: string, rb: number | null, id: string) => base.sql`
    insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, reponse_base_id, au_plus_tot)
    values (${d.passageId}, ${d.decisionId}, 'f000000000000055', ${message}, ${code}, 'x', ${id}, 'planifie', ${rb}, now())`.then(() => undefined);

  it('une réponse tirée de la base ne part qu\'une fois ; une seule réponse de question produit par message (BASE puis T15 : refusée) ; une autre question du fil reste possible', async () => {
    const d = await decor();
    const [r] = await reponse(d.dossierId);
    await envoi(d, 'BASE', 'm1', r!.id, '<a@boite.test>');
    await assert.rejects(envoi(d, 'T15', 'm1', null, '<b@boite.test>'), /envois_une_reponse_produit/);
    await assert.rejects(envoi(d, 'T9', 'm2', r!.id, '<c@boite.test>'), /envois_reponse_base_unique/);
    await envoi(d, 'T15', 'm2', null, '<d@boite.test>');
    await envoi(d, 'T9', 'm1', null, '<e@boite.test>'); // un autre code que BASE et T15 : hors de l'index par message
  });
  it('contrôle de doublon : nommé, la migration échoue sans rien supprimer', async () => {
    const d = await decor();
    const bloc = instructions.find((x) => x.startsWith('DO $$'))!;
    await assert.rejects(base.sql.begin(async (tx) => {
      await tx`drop index envois_une_reponse_produit`;
      const [r] = await tx`insert into reponses_base (chemin, jeu, issue, simulee, dossier_id, version) values ('passage', 'auto', 'non_couverte', false, ${d.dossierId}, 1) returning id`;
      await tx`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, reponse_base_id) values (${d.passageId}, ${d.decisionId}, 'f000000000000055', 'm1', 'BASE', 'x', '<a@boite.test>', 'annule', ${r!.id})`;
      await tx`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut) values (${d.passageId}, ${d.decisionId}, 'f000000000000055', 'm1', 'T15', 'x', '<b@boite.test>', 'planifie')`;
      await tx.unsafe(bloc);
    }), /migration 0055 : deux réponses de question produit pour le même message \(fil \/ message : f000000000000055 \/ m1\)/);
    assert.equal((await base.sql`select count(*)::int as n from pg_indexes where indexname = 'envois_une_reponse_produit'`)[0]!.n, 1, 'transaction annulée : l\'index reste');
  });
  it('étapes de conversation : `BASE` admis, tout autre code hors modèles refusé', async () => {
    const d = await decor();
    const etape = (code: string, n: number) => base.sql`insert into etapes_conversation (dossier_id, evenement, source, etape_avant, etape_apres, code_modele, issue, version_moteur)
      values (${d.dossierId}, ${`message:m${n}`}, 'moteur', 'nouvelle', 'nouvelle', ${code}, 'prevu', 'v')`.then(() => undefined);
    await etape('BASE', 1);
    await etape('T15', 2);
    await assert.rejects(etape('BASEX', 3), /etapes_conversation_modele/);
    await assert.rejects(etape('X1', 4), /etapes_conversation_modele/);
  });
  it('retour arrière rejoué dans une transaction annulée : index retirés, journal retiré ; 0055 reste en place', async () => {
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 1);
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      const idx = (await tx`select indexname as n from pg_indexes where tablename = 'envois'`).map((r) => r.n as string);
      for (const n of ['envois_reponse_base_unique', 'envois_une_reponse_produit']) assert.ok(!idx.includes(n), n);
      assert.equal((await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await base.sql`select count(*)::int as n from pg_indexes where indexname = 'envois_reponse_base_unique'`)[0]!.n, 1);
  });
});

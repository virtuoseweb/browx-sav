// Migration 0075 (REJEU-AUTOCORRECTION-1126 : `simulations.faits_redaction`, faits de rédaction de la voie C à la date de l'étape, en codes) : fichier,
// journal et schéma sans base ; sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : contrainte, colonne nullable, retour arrière
// rejoué dans une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { FAITS_REDACTION as TOUS_LES_FAITS } from '../core/redaction.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { FAITS_REDACTION_BASE } from './schema-simulations.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0075_simulations_faits_redaction.sql');
const JOURNAL = (JSON.parse(lire('./migrations/meta/_journal.json')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
// Faits du 2026-12-24, eux aussi du seul passage qui répond : retirés ici, le reste de la liste est plus bas.
const { appel_souhaite: _appel, relais_a_choisir: _relais, ...FAITS_REDACTION } = TOUS_LES_FAITS;
const montee = (sql: string): string => sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const RETOUR = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('migration 0075 : fichier, journal et schéma', () => {
  it('deux ordres additifs ; liste du CHECK égale aux faits de la voie C, sauf ceux du seul passage qui répond ; le schéma dit la même contrainte', () => {
    const ordres = montee(SQL).split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
    assert.equal(ordres.length, 2);
    assert.equal(ordres[0], 'ALTER TABLE "simulations" ADD COLUMN IF NOT EXISTS "faits_redaction" text[];');
    const liste = [...(/<@ array\[([^\]]*)\]/.exec(ordres[1]!)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]!);
    assert.deepEqual(liste, [...FAITS_REDACTION_BASE]);
    assert.deepEqual([...FAITS_REDACTION_BASE], Object.keys(FAITS_REDACTION).filter((f) => !['piece_recue', 'commande_connue', 'suivi_joint', 'remboursement_annonce', 'commande_remboursee',
      'retour_en_route', 'retour_arrive', 'retours_partiels', 'casse_a_documenter', 'casse_photo_recue', 'remboursement_choisi', 'remboursement_prevu', 'remboursement_au_retour', 'remboursement_des_envoi', 'attestation_jointe', 'justificatifs_joints',
      'lien_partage', 'fichier_non_recu', 'commande_colisee', 'ticket_relais', 'ticket_colis', 'ticket_preuve', 'choix_propose', 'choix_recu', 'capture_relais_recue', 'colis_revenu'].includes(f)));
    assert.match(ordres[1]!, /cardinality\("simulations"\."faits_redaction"\) <= 7/);
    assert.doesNotMatch(montee(SQL), /\b(DELETE|UPDATE|INSERT|TRUNCATE|DROP)\b/);
    assert.match(lire('./schema-simulations.ts'), /check\('simulations_faits_redaction', sql`\$\{t\.faitsRedaction\} is null or \(cardinality\(\$\{t\.faitsRedaction\}\) <= 7 and \$\{t\.faitsRedaction\} <@ array\[\$\{liste\(FAITS_REDACTION_BASE\)\}\]::text\[\]\)`\)/);
  });
  it('journal : idx 75 juste après la 0074, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0075_simulations_faits_redaction');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0074_reponses_base_entrees', 75, 75]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.ok(RETOUR.includes(`DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};`));
  });
});

describe('migration 0075 sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  it('colonne nullable ; codes connus acceptés ; piece_recue, valeur ou code inconnu refusés ; retour arrière rejoué puis annulé', async () => {
    const [c] = await base.sql`select is_nullable, data_type from information_schema.columns where table_name = 'simulations' and column_name = 'faits_redaction'`;
    assert.deepEqual([c!.is_nullable, c!.data_type], ['YES', 'ARRAY']);
    // La définition de la contrainte en base, évaluée sur une valeur : celle que Postgres applique vraiment à la colonne.
    const tester = async (v: string[] | null): Promise<boolean> => {
      const [d] = await base.sql`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'simulations_faits_redaction'`;
      const def = String(d!.def).replace(/^CHECK \(/, '').replace(/\)$/, '').replaceAll('faits_redaction', 'v.f');
      const [o] = await base.sql.unsafe(`select (${def}) as ok from (select $1::text[] as f) v`, [v as never]);
      return o!.ok === true;
    };
    assert.equal(await tester(null), true);
    assert.equal(await tester(['prenom_connu', 'commande_identifiee', 'commande_livree']), true);
    assert.equal(await tester(['piece_recue']), false);
    assert.equal(await tester(['#15400']), false);
    assert.equal(await tester(['commande_livree', 'inconnu']), false);
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const o of RETOUR.filter((x) => x.startsWith('ALTER TABLE'))) await tx.unsafe(o);
      const [r] = await tx`select count(*)::int as n from information_schema.columns where table_name = 'simulations' and column_name = 'faits_redaction'`;
      assert.equal(r!.n, 0, 'retour arrière : colonne retirée');
      throw new Error('annulé');
    }), /annulé/);
    const [r] = await base.sql`select count(*)::int as n from information_schema.columns where table_name = 'simulations' and column_name = 'faits_redaction'`;
    assert.equal(r!.n, 1);
  });
});

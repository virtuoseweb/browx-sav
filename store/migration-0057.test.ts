// Migration 0057 (H12 e, lot J0 : colonnes du juge v2 sur `concordances`) : fichier, journal et schéma sans base ; sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : ligne v1 et ligne v2 acceptées, ligne à moitié posée et valeurs hors liste refusées, retour arrière
// rejoué dans une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import {
  CAUSES_GRAVITE, CLASSES_ISSUE, COLONNES_JUGE_V2, FORMAT_CODE_EQUIPE, GESTES_EQUIPE_BASE, GRAVITES, ISSUES_SERVICE_BASE, THEMES_BASE, concordances,
} from './schema-simulations.ts';

const SQL = readFileSync(new URL('./migrations/0057_juge_v2.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1797700000000;

// Liste de valeurs entre apostrophes qui suit `marqueur` dans la montée (première occurrence), pour la comparer à sa constante.
function listeApres(marqueur: string): string[] {
  const i = montee.indexOf(marqueur);
  assert.ok(i >= 0, marqueur);
  const reste = montee.slice(i + marqueur.length);
  const fin = reste.indexOf(')');
  return [...reste.slice(0, fin).matchAll(/'([^']*)'/g)].map((m) => m[1]!);
}

describe('migration 0057 : fichier, journal et schéma', () => {
  it('additive : huit colonnes nullables et des CHECK, aucune écriture ; retour arrière écrit, journal retiré en dernier', () => {
    assert.doesNotMatch(montee, /\b(INSERT|DELETE|UPDATE|RENAME|TRUNCATE)\b|DROP /i);
    assert.doesNotMatch(montee, /NOT NULL|DEFAULT/i);
    for (const c of COLONNES_JUGE_V2) assert.match(montee, new RegExp(`ADD COLUMN IF NOT EXISTS "${c}" `), c);
    assert.equal((montee.match(/ADD COLUMN IF NOT EXISTS/g) ?? []).length, 8);
    assert.match(retourArriere.at(-1)!, new RegExp(`^DELETE FROM "drizzle"\\."__drizzle_migrations" WHERE "created_at" = ${QUAND};$`));
    for (const c of COLONNES_JUGE_V2) assert.ok(retourArriere.some((l) => l === `ALTER TABLE "concordances" DROP COLUMN "${c}";`), c);
    // Les contraintes tombent avant les colonnes qu'elles lisent.
    const derniereContrainte = Math.max(...retourArriere.map((l, i) => (/DROP CONSTRAINT/.test(l) ? i : -1)));
    const premiereColonne = retourArriere.findIndex((l) => /DROP COLUMN/.test(l));
    assert.ok(derniereContrainte < premiereColonne);
  });
  it('listes des CHECK égales à leurs constantes (schema-simulations.ts)', () => {
    assert.deepEqual(listeApres('"gestes_equipe" <@ array['), [...GESTES_EQUIPE_BASE]);
    assert.deepEqual(listeApres('"theme" in ('), [...THEMES_BASE]);
    assert.deepEqual(listeApres('"issue_equipe" in ('), [...CLASSES_ISSUE]);
    assert.deepEqual(listeApres('"issue_service" in ('), [...ISSUES_SERVICE_BASE]);
    assert.deepEqual(listeApres('"gravite" in ('), [...GRAVITES]);
    assert.deepEqual(listeApres('"cause_gravite" in ('), [...CAUSES_GRAVITE]);
    assert.ok(montee.includes(`"code_equipe" ~ '${FORMAT_CODE_EQUIPE}'`));
  });
  it('journal : idx 57 à la suite de 0056, date croissante, les suivantes à la suite (0058 : lot V3a)', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0057_juge_v2');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when], ['0056_h13_conversation_figee', 57, QUAND]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
    assert.ok(JOURNAL.slice(i + 1).every((x, k) => x.idx === 58 + k && x.when > QUAND), 'les suivantes à la suite');
  });
  it('schéma drizzle : les huit colonnes nullables et les six CHECK décrits sur `concordances`', () => {
    const c = getTableConfig(concordances);
    for (const nom of COLONNES_JUGE_V2) assert.ok(c.columns.some((x) => x.name === nom && !x.notNull), nom);
    for (const nom of ['concordances_code_equipe', 'concordances_gestes', 'concordances_theme', 'concordances_issues', 'concordances_gravite', 'concordances_v2']) {
      assert.ok(c.checks.some((x) => x.name === nom), nom);
      assert.ok(montee.includes(`ADD CONSTRAINT "${nom}" CHECK`), nom);
    }
  });
  it('forme du code de l\'équipe : T1 à T999 ou « aucun », jamais un ticket', () => {
    const re = new RegExp(FORMAT_CODE_EQUIPE);
    for (const ok of ['aucun', 'T1', 'T14', 'T85', 'T999']) assert.ok(re.test(ok), ok);
    for (const non of ['F6', 'F1', 'T0', 'T01', 'T1000', 'BASE', '', 'Aucun']) assert.ok(!re.test(non), non);
  });
});

describe('migration 0057 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let decisionId: number;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate concordances, decisions, fils, passages restart identity cascade`;
    await base.sql`insert into fils (id, etat) values ('f000000000000057', 'NOUVEAU')`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'ombre') returning id`;
    const [d] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, decide_le)
      values (${p!.id}, 'f000000000000057', 'm1', 'v', 'exception', 'exception', '[]'::jsonb, 'intention_annulation_sans_flux', '§3.1', false, now()) returning id`;
    decisionId = d!.id as number;
  });
  const ANNULER = new Error('annuler');
  const V2 = { code_equipe: 'T13', gestes_equipe: ['annulation'], substantielle: true, theme: 'sans_objet', issue_equipe: 'operation', issue_service: 'laisser', gravite: 'laisse', cause_gravite: 'automatisation_manquee' };
  const ecrire = (v: Partial<typeof V2> | null, version = 'j2') => {
    const x = v === null ? null : { ...V2, ...v };
    return base.sql`insert into concordances (decision_id, version_juge, verdict_juge, ecart, code_equipe, gestes_equipe, substantielle, theme, issue_equipe, issue_service, gravite, cause_gravite)
      values (${decisionId}, ${version}, 'meme_intention', 'concordant', ${x?.code_equipe ?? null}, ${x === null ? null : base.sql.array(x.gestes_equipe)}::text[], ${x?.substantielle ?? null},
        ${x?.theme ?? null}, ${x?.issue_equipe ?? null}, ${x?.issue_service ?? null}, ${x?.gravite ?? null}, ${x?.cause_gravite ?? null}) returning id`;
  };

  it('ligne v1 (huit colonnes nulles) et ligne v2 complète acceptées ; gestes vides permis', async () => {
    await ecrire(null, 'j1');
    await ecrire({}, 'j2');
    await ecrire({ gestes_equipe: [], code_equipe: 'aucun', issue_service: 'inconnue', gravite: 'non_comparable', cause_gravite: 'geste_non_rattache' }, 'j3');
    assert.equal((await base.sql`select count(*)::int as n from concordances`)[0]!.n, 3);
  });
  it('ligne à moitié posée refusée (concordances_v2)', async () => {
    await assert.rejects(base.sql`insert into concordances (decision_id, version_juge, verdict_juge, ecart, gravite, cause_gravite)
      values (${decisionId}, 'j', 'meme_intention', 'concordant', 'laisse', 'laisser_justifie')`, /concordances_v2/);
    await assert.rejects(base.sql`insert into concordances (decision_id, version_juge, verdict_juge, ecart, code_equipe)
      values (${decisionId}, 'j', 'meme_intention', 'concordant', 'T1')`, /concordances_v2/);
  });
  it('valeurs hors liste ou hors forme refusées, chacune par sa contrainte', async () => {
    const cas: [Partial<typeof V2>, RegExp][] = [
      [{ code_equipe: 'F6' }, /concordances_code_equipe/],
      [{ theme: 'santé' }, /concordances_theme/],
      [{ gravite: 'grave' }, /concordances_gravite/],
      [{ cause_gravite: 'inventee' }, /concordances_gravite/],
      [{ gestes_equipe: ['ticket_transporteur', 'remboursement_fait', 'remboursement_annonce', 'annulation', 'modification_adresse', 'renvoi', 'geste_commercial', 'facture', 'facture'] }, /concordances_gestes/],
      [{ gestes_equipe: ['appel_telephone'] }, /concordances_gestes/],
      [{ issue_equipe: 'inconnue' }, /concordances_issues/],
      [{ issue_service: 'autre' }, /concordances_issues/],
    ];
    for (const [v, re] of cas) await assert.rejects(ecrire(v), re, JSON.stringify(v));
  });
  it('retour arrière rejoué dans une transaction annulée : colonnes et journal retirés ; 0057 reste en place', async () => {
    assert.equal((await base.sql`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 1);
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      const cols = (await tx`select column_name as n from information_schema.columns where table_name = 'concordances'`).map((r) => r.n as string);
      for (const c of COLONNES_JUGE_V2) assert.ok(!cols.includes(c), c);
      assert.equal((await tx`select count(*)::int as n from drizzle.__drizzle_migrations where created_at = ${QUAND}`)[0]!.n, 0);
      throw ANNULER;
    }), (e) => e === ANNULER);
    assert.equal((await base.sql`select count(*)::int as n from information_schema.columns where table_name = 'concordances' and column_name = 'gravite'`)[0]!.n, 1);
  });
});

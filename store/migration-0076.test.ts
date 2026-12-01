// Migration 0076 (relances des réclamations Futurlog, décision de Brow.X du 2026-11-30) : fichier, journal et schéma sans base ; sur base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) : contraintes (rang, statut, piste, code, détail, unicité ticket + piste + rang) et retour arrière rejoué
// dans une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { CODES_MODELE_RELANCE, STATUTS_RELANCE } from '../core/relance-futurlog.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';

const lire = (chemin: string): string => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const SQL = lire('./migrations/0076_relances_futurlog.sql');
const JOURNAL = (JSON.parse(lire('./migrations/meta/_journal.json')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = (sql: string): string => sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
const RETOUR = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|DROP TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('migration 0076 : fichier, journal et schéma', () => {
  it('un seul ordre, additif (table neuve) ; listes des CHECK égales aux constantes de core ; contrainte 0044 non touchée', () => {
    const ordres = montee(SQL).split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
    assert.equal(ordres.length, 1);
    assert.match(ordres[0]!, /^CREATE TABLE IF NOT EXISTS "relances_futurlog" \(/);
    assert.doesNotMatch(montee(SQL), /\b(DELETE|UPDATE|INSERT|TRUNCATE|DROP|ALTER)\b/);
    assert.doesNotMatch(montee(SQL), /conversations/);
    const liste = (nom: string): string[] => [...(new RegExp(`"${nom}" CHECK \\([^)]*in \\(([^)]*)\\)`).exec(ordres[0]!)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]!);
    assert.deepEqual(liste('relances_futurlog_statut'), [...STATUTS_RELANCE]);
    assert.deepEqual(liste('relances_futurlog_code'), [...CODES_MODELE_RELANCE]);
    assert.match(ordres[0]!, /CONSTRAINT "relances_futurlog_rang" UNIQUE\("ticket_id","simulee","rang"\)/);
    assert.match(lire('./schema.ts'), /unique\('relances_futurlog_rang'\)\.on\(t\.ticketId, t\.simulee, t\.rang\)/);
  });
  it('journal : idx 76 juste après la 0075, `when` au-dessus de toutes les entrées d\'avant, retour arrière nommé', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0076_relances_futurlog');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, i], ['0075_simulations_faits_redaction', 76, 76]);
    for (const e of JOURNAL.slice(0, i)) assert.ok(JOURNAL[i]!.when > e.when, e.tag);
    assert.deepEqual(RETOUR, ['DROP TABLE IF EXISTS "relances_futurlog";', `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${JOURNAL[i]!.when};`]);
  });
});

describe('migration 0076 sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  it('contraintes : rang ≥ 1, statut et code connus, piste cohérente, détail borné, unicité (ticket, piste, rang) ; retour arrière rejoué puis annulé', async () => {
    await base.sql`truncate relances_futurlog, tickets, decisions, dossiers, fils, passages restart identity cascade`;
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    await base.sql`insert into fils (id, etat) values ('c7c7c7c7c7c7c7c7', 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (commande, etat) values ('#29401', 'AUTO') returning id`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id)
      values (${p!.id}, 'c7c7c7c7c7c7c7c7', 'm76', 'v', 'flux_1_C', 'flux_1_C', '["F1"]'::jsonb, 'colis_immobile', 'x', false, ${d!.id}) returning id`;
    const [t] = await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, ticket_futurlog)
      values (${p!.id}, ${x!.id}, '#29401', 'F1', 'cree', ${d!.id}, '500001') returning id`;
    const inserer = (o: { rang?: number; simulee?: boolean; statut?: string; code?: string; detail?: string | null }) => base.sql`insert into relances_futurlog
      (ticket_id, rang, simulee, passage_id, code_modele, statut, detail) values (${t!.id}, ${o.rang ?? 1}, ${o.simulee ?? false}, ${p!.id}, ${o.code ?? 'F8'}, ${o.statut ?? 'prevu'}, ${o.detail ?? null})`;
    const refus = async (o: Parameters<typeof inserer>[0], contrainte: string) => {
      await assert.rejects(inserer(o), (e: { constraint_name?: string }) => e.constraint_name === contrainte, contrainte);
    };
    await refus({ rang: 0 }, 'relances_futurlog_rang_positif');
    await refus({ statut: 'partie' }, 'relances_futurlog_statut');
    await refus({ code: 'T2' }, 'relances_futurlog_code');
    await refus({ simulee: true, statut: 'envoyee' }, 'relances_futurlog_piste');
    await refus({ simulee: false, statut: 'simulee' }, 'relances_futurlog_piste');
    await refus({ detail: 'x'.repeat(201) }, 'relances_futurlog_detail_court');
    await inserer({});
    await inserer({ simulee: true, statut: 'simulee' });
    await refus({ statut: 'envoyee' }, 'relances_futurlog_rang');
    await inserer({ rang: 2, code: 'F4', detail: 'x'.repeat(200) });
    await assert.rejects(base.sql.begin(async (tx) => {
      await tx.unsafe(RETOUR[0]!);
      const [r] = await tx`select count(*)::int as n from information_schema.tables where table_name = 'relances_futurlog'`;
      assert.equal(r!.n, 0, 'retour arrière : table retirée');
      throw new Error('annulé');
    }), /annulé/);
    const [r] = await base.sql`select count(*)::int as n from relances_futurlog`;
    assert.equal(r!.n, 3);
  });
});

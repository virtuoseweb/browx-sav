// Migration 0061 (relevé des tickets Futurlog au portail MyFuturLog : table `tickets_portail`, type d'alerte `portail_futurlog_en_echec`) : fichier,
// journal et schéma sans base ; sur base jetable locale (SAV_TEST_DATABASE_URL, migrations appliquées) : contraintes, aucune colonne de texte libre,
// retour arrière rejoué dans une transaction annulée. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { STATUTS_PORTAIL } from '../connectors/futurlog-portail.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { AUTEURS_TICKET_PORTAIL, STATUTS_TICKET_PORTAIL, TYPES_ALERTE, ticketsPortail } from './schema.ts';

const SQL = readFileSync(new URL('./migrations/0061_tickets_portail.sql', import.meta.url), 'utf8');
const JOURNAL = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
const montee = SQL.split('--> statement-breakpoint').map((x) => x.split('\n').filter((l) => !l.startsWith('--')).join('\n').trim()).filter((x) => x !== '').join('\n');
const retourArriere = SQL.split('\n').filter((l) => /^--\s+(DELETE FROM|ALTER TABLE|DROP TABLE) /.test(l)).map((l) => l.replace(/^--\s+/, ''));
const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const QUAND = 1798100000000;
const listeDe = (contrainte: string): string[] => {
  const m = new RegExp(`CONSTRAINT "${contrainte}" CHECK \\([^)]*in \\(([^)]*)\\)\\)`).exec(montee);
  return m === null ? [] : [...m[1]!.matchAll(/'(\w+)'/g)].map((x) => x[1]!);
};

describe('migration 0061 : fichier, journal et schéma', () => {
  it('listes des CHECK égales aux constantes : statuts (schéma et connecteur), auteurs, types d\'alerte courants', () => {
    assert.deepEqual(listeDe('tickets_portail_statut'), [...STATUTS_TICKET_PORTAIL]);
    assert.deepEqual([...STATUTS_TICKET_PORTAIL], [...STATUTS_PORTAIL]);
    assert.deepEqual(listeDe('tickets_portail_auteur'), [...AUTEURS_TICKET_PORTAIL]);
    assert.deepEqual(listeDe('alertes_type'), [...TYPES_ALERTE]);
    assert.ok(TYPES_ALERTE.includes('portail_futurlog_en_echec'));
  });
  it('additive hormis le CHECK des alertes ; aucune insertion dans parametres ; aucune colonne de texte libre', () => {
    assert.doesNotMatch(montee, /\b(RENAME|UPDATE|DELETE|INSERT|TRUNCATE)\b|DROP (TABLE|COLUMN)/i);
    assert.deepEqual([...montee.matchAll(/DROP CONSTRAINT IF EXISTS "(\w+)"/g)].map((m) => m[1]), ['alertes_type']);
    assert.doesNotMatch(SQL, /"(sujet|subject|description|corps|body|texte|nom|email|adresse|objet)"/i);
  });
  it('retour arrière écrit : alertes du type retirées, ancien CHECK de 0051 rétabli, table retirée, journal en dernier', () => {
    assert.equal(retourArriere.length, 5);
    assert.match(retourArriere[0]!, /^DELETE FROM "alertes" WHERE "type" = 'portail_futurlog_en_echec';$/);
    assert.ok(retourArriere[2]!.includes(`'valeur_perimee'));`) && !retourArriere[2]!.includes('portail_futurlog_en_echec'));
    assert.equal(retourArriere[3], 'DROP TABLE IF EXISTS "tickets_portail";');
    assert.equal(retourArriere.at(-1), `DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = ${QUAND};`);
  });
  it('journal : idx 61 à la suite de 0060, date croissante', () => {
    const i = JOURNAL.findIndex((x) => x.tag === '0061_tickets_portail');
    assert.deepEqual([JOURNAL[i - 1]!.tag, JOURNAL[i]!.idx, JOURNAL[i]!.when, i], ['0060_etat_avant_vu_le', 61, QUAND, 61]);
    assert.ok(JOURNAL[i]!.when > JOURNAL[i - 1]!.when);
  });
  it('schéma drizzle : mêmes colonnes et mêmes contraintes nommées que la migration', () => {
    const t = getTableConfig(ticketsPortail);
    assert.deepEqual(t.columns.map((c) => c.name).sort(), [...montee.matchAll(/^\t"(\w+)" /gm)].map((m) => m[1]).sort());
    assert.deepEqual(t.checks.map((c) => c.name).sort(), [...montee.matchAll(/CONSTRAINT "(tickets_portail_\w+)"/g)].map((m) => m[1]).sort());
  });
});

describe('migration 0061 sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => { await base.sql`truncate tickets_portail, alertes restart identity cascade`; });
  const ANNULER = new Error('annuler');
  const ecrire = (o: Record<string, unknown> = {}) => {
    const l = { ticket_futurlog: '106613', statut: 'en_cours', statut_brut: 'open', commande: '#15400', messages: 2, dernier_message_le: null, dernier_auteur: null, dernier_message_empreinte: null, ...o };
    return base.sql`insert into tickets_portail (ticket_futurlog, statut, statut_brut, commande, cree_le, maj_le, messages, dernier_message_le, dernier_auteur, dernier_message_empreinte, releve_le)
      values (${l.ticket_futurlog as string}, ${l.statut as string}, ${l.statut_brut as string}, ${l.commande as string | null}, now(), now(), ${l.messages as number},
        ${l.dernier_message_le as string | null}::timestamptz, ${l.dernier_auteur as string | null}, ${l.dernier_message_empreinte as string | null}, now())`;
  };

  it('une ligne sûre passe ; chaque contrainte refuse sa valeur hors forme', async () => {
    await ecrire();
    await ecrire({ ticket_futurlog: '106614', dernier_message_le: '2026-11-21T08:00:00Z', dernier_auteur: 'futurlog', dernier_message_empreinte: 'a'.repeat(64) });
    for (const [o, c] of [
      [{ ticket_futurlog: 'ABC' }, 'tickets_portail_ticket'], [{ statut: 'open' }, 'tickets_portail_statut'], [{ statut_brut: 'Open!' }, 'tickets_portail_statut_brut'],
      [{ commande: 'Mme Exemple' }, 'tickets_portail_commande'], [{ messages: -1 }, 'tickets_portail_messages'],
      [{ dernier_message_le: '2026-11-21T08:00:00Z', dernier_auteur: 'cliente', dernier_message_empreinte: 'a'.repeat(64) }, 'tickets_portail_auteur'],
      [{ dernier_message_le: '2026-11-21T08:00:00Z', dernier_auteur: 'futurlog', dernier_message_empreinte: 'texte' }, 'tickets_portail_empreinte'],
      [{ dernier_message_le: '2026-11-21T08:00:00Z' }, 'tickets_portail_dernier'],
    ] as const) await assert.rejects(ecrire({ ...{ ticket_futurlog: '106699' }, ...o } as Record<string, unknown>), new RegExp(c), c);
    await assert.rejects(base.sql`insert into alertes (type, detail) values ('portail_inconnu', 'x')`, /alertes_type/);
    await base.sql`insert into alertes (type, detail) values ('portail_futurlog_en_echec', 'portail_futurlog delai')`;
  });
  it('aucune colonne de texte libre : seules les colonnes de code bornées sont de type texte', async () => {
    const cols = await base.sql`select column_name from information_schema.columns where table_name = 'tickets_portail' and data_type = 'text' order by 1`;
    assert.deepEqual(cols.map((c) => c.column_name), ['commande', 'dernier_auteur', 'dernier_message_empreinte', 'statut', 'statut_brut', 'ticket_futurlog']);
  });
  it('retour arrière rejoué dans une transaction annulée : table et type retirés dedans, restent dehors', async () => {
    await base.sql`insert into alertes (type, detail) values ('portail_futurlog_en_echec', 'portail_futurlog delai')`;
    await assert.rejects(base.sql.begin(async (tx) => {
      for (const q of retourArriere) await tx.unsafe(q);
      const [t] = await tx`select count(*)::int as n from information_schema.tables where table_name = 'tickets_portail'`;
      assert.equal(t!.n, 0);
      await assert.rejects(tx.savepoint((sp) => sp`insert into alertes (type, detail) values ('portail_futurlog_en_echec', 'x')`), /alertes_type/);
      throw ANNULER;
    }), (e) => e === ANNULER);
    const [t] = await base.sql`select count(*)::int as n from information_schema.tables where table_name = 'tickets_portail'`;
    assert.equal(t!.n, 1);
  });
});

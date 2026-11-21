// Lot E (rupture 15) sur base jetable locale (SAV_TEST_DATABASE_URL) : l'exception d'un rebond reçu après notre envoi, par le vrai magasin
// (store/rebonds.ts). Données synthétiques. Le parcours complet, par le vrai passage, est dans jobs/parcours/rebond.test.ts.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { cleRebond, ecrireExceptionRebond } from './rebonds.ts';
import { requeteExceptions } from './tableau.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T0 = new Date('2026-11-02T09:00:00Z');

describe('ecrireExceptionRebond sur base jetable', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate exceptions_traitees, tickets, mails_futurlog, dossiers_fils, dossiers, decisions, fils, passages restart identity cascade`;
  });

  // Un fil décidé, son dossier, et (si demandé) un ticket F1 ouvert.
  async function fil(ticket: 'cree' | 'leve'): Promise<{ fil: string; passage: number; dossier: number }> {
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    const f = 'e1e1e1e1e1e1e1e1';
    await base.sql`insert into fils (id, etat) values (${f}, 'AUTO')`;
    const [d] = await base.sql`insert into dossiers (demandeur_hache, commande, etat, maj_le) values ('hache-fictive', '#15400', 'AUTO', ${T0.toISOString()}::timestamptz) returning id`;
    await base.sql`insert into dossiers_fils (dossier_id, fil_id) values (${d!.id}, ${f})`;
    const [x] = await base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, demandeur_hache, decide_le)
      values (${p!.id}, ${f}, 'c1', 'v1', 'flux_1_C', 'flux_1_C', '["F1"]'::jsonb, 'colis_immobile', 'x', false, ${d!.id}, 'hache-fictive', ${T0.toISOString()}::timestamptz) returning id`;
    {
      await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut, dossier_id, cree_le) values (${p!.id}, ${x!.id}, '#15400', 'F1', ${ticket}, ${d!.id}, ${T0.toISOString()}::timestamptz)`;
    }
    return { fil: f, passage: p!.id as number, dossier: d!.id as number };
  }
  const lignes = (f: string) => base.sql`select id, message_gmail, version_routeur, route, route_aujourdhui, motif, regle, urgente, code_message, actions, demandeur_hache, dossier_id
    from decisions where fil_id = ${f} and message_gmail like 'envoi:rebond:%' order by id`;

  it('première écriture : exception adresse_client_invalide (R15 a), sans message ni action, urgente avec un F1 ouvert, sur le dossier du fil', async () => {
    const c = await fil('cree');
    assert.equal(await ecrireExceptionRebond(base.db, { filId: c.fil, rebond: 'b1', passageId: c.passage, versionRouteur: 'v2' }), 'ecrite');
    const [l] = await lignes(c.fil);
    assert.deepEqual({ ...l, id: undefined }, {
      id: undefined, message_gmail: cleRebond('b1'), version_routeur: 'v2', route: 'exception', route_aujourdhui: 'exception', motif: 'adresse_client_invalide', regle: 'R15 a',
      urgente: true, code_message: null, actions: [], demandeur_hache: 'hache-fictive', dossier_id: c.dossier,
    });
    const vues = await requeteExceptions(base.db, null, null, 10, 'a_traiter');
    assert.deepEqual(vues.map((v) => [v.filId, v.motif, v.urgente]), [[c.fil, 'adresse_client_invalide', true]]);
    assert.equal((await base.sql`select count(*)::int as n from envois`)[0]!.n, 0, 'aucune réponse à un rebond');
  });

  it('ticket levé : exception non urgente', async () => {
    const c = await fil('leve');
    await ecrireExceptionRebond(base.db, { filId: c.fil, rebond: 'b1', passageId: c.passage, versionRouteur: 'v1' });
    assert.equal((await lignes(c.fil))[0]!.urgente, false);
  });

  it('second appel, même version ou autre version : deja, une seule ligne', async () => {
    const c = await fil('cree');
    assert.equal(await ecrireExceptionRebond(base.db, { filId: c.fil, rebond: 'b1', passageId: c.passage, versionRouteur: 'v1' }), 'ecrite');
    assert.equal(await ecrireExceptionRebond(base.db, { filId: c.fil, rebond: 'b1', passageId: c.passage, versionRouteur: 'v1' }), 'deja');
    assert.equal(await ecrireExceptionRebond(base.db, { filId: c.fil, rebond: 'b1', passageId: c.passage, versionRouteur: 'v2' }), 'deja');
    assert.equal((await lignes(c.fil)).length, 1);
  });

  it('exception marquée traitée, puis rappel (autre version) : toujours une seule, jamais rouverte', async () => {
    const c = await fil('cree');
    await ecrireExceptionRebond(base.db, { filId: c.fil, rebond: 'b1', passageId: c.passage, versionRouteur: 'v1' });
    const [l] = await lignes(c.fil);
    await base.sql`insert into exceptions_traitees (decision_id, traitee_par) values (${l!.id}, 'cindy@exemple.test')`;
    assert.deepEqual((await requeteExceptions(base.db, null, null, 10, 'a_traiter')).map((v) => v.filId), []);
    assert.equal(await ecrireExceptionRebond(base.db, { filId: c.fil, rebond: 'b1', passageId: c.passage, versionRouteur: 'v2' }), 'deja');
    assert.deepEqual((await requeteExceptions(base.db, null, null, 10, 'a_traiter')).map((v) => v.filId), []);
    assert.equal((await lignes(c.fil)).length, 1);
  });

  it('un autre rebond du même fil : une exception de plus (une par rebond)', async () => {
    const c = await fil('cree');
    await ecrireExceptionRebond(base.db, { filId: c.fil, rebond: 'b1', passageId: c.passage, versionRouteur: 'v1' });
    assert.equal(await ecrireExceptionRebond(base.db, { filId: c.fil, rebond: 'b2', passageId: c.passage, versionRouteur: 'v1' }), 'ecrite');
    assert.deepEqual((await lignes(c.fil)).map((x) => x.message_gmail), [cleRebond('b1'), cleRebond('b2')]);
  });
});

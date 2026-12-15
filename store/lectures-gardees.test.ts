// Lectures Shopify gardées (LECTURES-GARDEES-1215) : base d'abord, relecture différée si périmée, repli sur la version gardée, jamais d'adresse.
// Base Postgres jetable locale (SAV_TEST_DATABASE_URL) ; sans elle, la partie base est sautée.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import { garderLecture, lireLectureGardee, oublierLecturesShopifyChiffres, purgerLecturesAnciennes } from './lectures-gardees.ts';
import type { Base } from './db.ts';
import { avecGarde, sansAdresse } from '../application/lib/lecture-gardee.ts';
import type { ClientShopify } from '../application/lib/lecture-directe.ts';

const URL_BASE = /^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1)[:/]/.test(process.env.SAV_TEST_DATABASE_URL ?? '') ? process.env.SAV_TEST_DATABASE_URL : undefined;

describe('lecture gardée : sans adresse (sans base)', () => {
  it('retire code postal et raison sociale des fiches et de l’historique', () => {
    const cmd = { numero: '#1', creeeLe: '2026-12-01', annuleeLe: null, statutExpedition: 'FULFILLED', remboursement: false, articleRembourse: false, statutsRetours: [], codePostal: '75001', raisonSociale: 'Salon', prenom: 'A', lignes: null };
    const c = sansAdresse({ fiches: [{ numero: '#1', commande: cmd, tags: [], duClient: true }], client: null, historique: [cmd] } as ClientShopify);
    assert.equal(c.fiches[0]!.commande!.codePostal, null);
    assert.equal(c.historique![0]!.raisonSociale, null);
  });
});

describe('lecture gardée sur base réelle', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); await base.sql`truncate lectures_gardees`; });
  after(async () => { await base.fermer(); });

  it('absente : lue puis gardée ; présente et fraîche : aucune lecture ; périmée : relue après coup ; prestataire en échec : version gardée', async () => {
    let lectures = 0;
    let valeur = { v: 'v1' };
    const lire = async () => { lectures++; return { etat: 'ok' as const, valeur }; };
    const differees: (() => Promise<void>)[] = [];
    const g = { db: base.db, differer: (t: () => Promise<void>) => { differees.push(t); } };
    assert.deepEqual(await avecGarde(g, 'shopify:client:1', lire), { etat: 'ok', valeur: { v: 'v1' } });
    assert.equal(lectures, 1);
    valeur = { v: 'v2' };
    assert.deepEqual(await avecGarde(g, 'shopify:client:1', lire), { etat: 'ok', valeur: { v: 'v1' } });
    assert.equal(lectures, 1);
    assert.equal(differees.length, 0);
    await base.sql`update lectures_gardees set lu_le = ${new Date(Date.now() - 3_600_000).toISOString()}::timestamptz where cle = 'shopify:client:1'`;
    assert.deepEqual(await avecGarde(g, 'shopify:client:1', lire), { etat: 'ok', valeur: { v: 'v1' } });
    assert.equal(differees.length, 1);
    await differees[0]!();
    assert.deepEqual(await avecGarde(g, 'shopify:client:1', lire), { etat: 'ok', valeur: { v: 'v2' } });
    await base.sql`update lectures_gardees set lu_le = ${new Date(Date.now() - 3_600_000).toISOString()}::timestamptz`;
    const panne = async () => ({ etat: 'indisponible' as const, raison: 'delai' as const, code: null });
    assert.deepEqual(await avecGarde(g, 'shopify:client:1', panne), { etat: 'ok', valeur: { v: 'v2' } });
    assert.equal((await avecGarde(g, 'shopify:client:2', panne)).etat, 'indisponible');
    const [n] = await base.sql`select count(*)::int as n from lectures_gardees`;
    assert.equal(n!.n, 1);
  });

  it('« Actualiser » de Mes chiffres oublie chiffres et listes, pas le reste ; la collecte purge ce qui n’a pas été relu depuis 30 jours', async () => {
    await base.sql`delete from lectures_gardees`;
    await garderLecture(base.db, 'shopify:chiffres:a1', { n: 1 });
    await garderLecture(base.db, 'shopify:liste:b2', { lignes: [] });
    await garderLecture(base.db, 'shopify:client:9', { v: 1 });
    await oublierLecturesShopifyChiffres(base.db);
    assert.equal(await lireLectureGardee(base.db, 'shopify:chiffres:a1'), null);
    assert.equal(await lireLectureGardee(base.db, 'shopify:liste:b2'), null);
    assert.deepEqual((await lireLectureGardee(base.db, 'shopify:client:9'))?.valeur, { v: 1 });
    await garderLecture(base.db, 'shopify:chiffres:vieux', { n: 2 }, new Date(Date.now() - 31 * 86_400_000));
    assert.equal(await purgerLecturesAnciennes(base.db), 1);
    assert.equal(await lireLectureGardee(base.db, 'shopify:chiffres:vieux'), null);
    assert.notEqual(await lireLectureGardee(base.db, 'shopify:client:9'), null);
  });
});

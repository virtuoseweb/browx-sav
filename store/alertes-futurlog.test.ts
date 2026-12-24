// Alertes de Futurlog gardées en base (ALERTES-FUTURLOG-1224), sur une base locale jetable (SAV_TEST_DATABASE_URL) ; sans elle, ce fichier saute. Données fictives.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { AlerteGardee } from '../core/alertes-futurlog.ts';
import { CLE_ALERTES, CLE_ERREURS, garderErreurs, garderMemoireAlertes, lireAlertes, lireMemoireAlertes } from './alertes-futurlog.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { CLE_LECTURE, garderLecture } from './lectures-gardees.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

it('les deux clés ont la forme acceptée par lectures_gardees (sinon rien ne serait écrit)', () => {
  for (const cle of [CLE_ALERTES, CLE_ERREURS]) assert.match(cle, CLE_LECTURE);
});

describe('alertes gardées en base', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); await base.sql`delete from lectures_gardees`; });
  after(async () => { await base?.fermer(); });
  const alerte: AlerteGardee = { id: 'm1', le: '2026-12-22T08:00:00.000Z', type: 'livraison', commande: '#90101', transporteur: 'DHL' };

  it('jamais relevé : listes vides, date null', async () => {
    assert.deepEqual(await lireAlertes(base.db), { alertes: [], enErreur: [], erreursLuesLe: null });
  });
  it('écrit puis relu à l\'identique ; chaque liste garde la date de sa propre lecture', async () => {
    const hier = new Date('2026-12-23T10:00:00Z');
    assert.equal(await garderErreurs(base.db, ['#90102'], hier), true);
    assert.equal(await garderMemoireAlertes(base.db, { alertes: [alerte], ignores: ['m2'] }, new Date('2026-12-24T10:00:00Z')), true);
    assert.deepEqual(await lireMemoireAlertes(base.db), { alertes: [alerte], ignores: ['m2'] });
    assert.deepEqual(await lireAlertes(base.db), { alertes: [alerte], enErreur: ['#90102'], erreursLuesLe: hier });
  });
  it('valeur abîmée en base : listes vides, jamais une page en erreur', async () => {
    await garderLecture(base.db, CLE_ALERTES, 'abîmé', new Date('2026-12-25T10:00:00Z'));
    await garderLecture(base.db, CLE_ERREURS, { a: 1 }, new Date('2026-12-25T10:00:00Z'));
    assert.deepEqual(await lireAlertes(base.db), { alertes: [], enErreur: [], erreursLuesLe: null });
  });
});

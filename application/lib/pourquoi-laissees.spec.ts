import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { POURQUOI, derriereCourt, periodePourquoi } from './pourquoi-laissees.ts';
import { libelleMotif } from './libelles.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

describe('Pourquoi laissées (POURQUOI-1216)', () => {
  it('période : 7, 30 ou 90 jours, 30 sinon', () => {
    assert.deepEqual([periodePourquoi('7'), periodePourquoi(['90']), periodePourquoi('12'), periodePourquoi(undefined)], [7, 90, 30, 30]);
  });
  it('conversations reprises : « Toutes » ou « Dont n », sans mot technique', () => {
    assert.match(POURQUOI.reprises(3, 3), /^Toutes /);
    assert.match(POURQUOI.reprises(2, 5), /^Dont 2 /);
    for (const t of [POURQUOI.reprises(2, 5), POURQUOI.intro, POURQUOI.total(3, 30)]) assert.deepEqual(trouverMotsInterdits(t).map((m) => m.mot), [], t);
  });
  it('derrière une pièce : jamais « étape interne »', () => {
    assert.doesNotMatch(derriereCourt('suite_a_classer', libelleMotif)!, /interne/);
    assert.equal(derriereCourt('divergence_ab', libelleMotif), libelleMotif('divergence_ab'));
  });
});

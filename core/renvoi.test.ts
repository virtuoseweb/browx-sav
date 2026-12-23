// RENVOI-SUIVI-1223 (core/renvoi.ts) : fonctions pures, n° inventés.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clesSuivies, commandeDeBase, entreesSuivies } from './renvoi.ts';
import { lienSuiviConforme, lienSuiviReconstruit } from './route/lien-suivi.ts';

const index = (...l: [string, number | null][]) => new Map(l.map(([n, codeEtat]) => [n, [{ codeEtat }]]));

describe('RENVOI-SUIVI-1223', () => {
  it('commande d\'un renvoi : les formes vues chez Futurlog, rien d\'autre', () => {
    for (const n of ['#15400BIS', '#15400BISBIS', '#15400BIS2', '#15400BIS1', '#15400BISS', '#15400bis']) assert.equal(commandeDeBase(n), '#15400', n);
    for (const n of ['#15400', '#15400CT', 'CMDSORTIEBXRU', 'S-CONSO']) assert.equal(commandeDeBase(n), n);
  });
  it('le dernier renvoi non annulé remplace la commande ; sans renvoi, la commande', () => {
    assert.equal(clesSuivies(index(['#1', 6], ['#1BIS', 50]))('#1'), '#1BIS');
    assert.equal(clesSuivies(index(['#1', 50], ['#1BIS', 90], ['#1BIS2', 30]))('#1'), '#1BIS2');
    assert.equal(clesSuivies(index(['#1', 50], ['#1BIS', 6]))('#1'), '#1');
    assert.equal(clesSuivies(index(['#1', 50], ['#10BIS', 50]))('#1'), '#1');
    assert.equal(clesSuivies(index())('#1'), '#1');
  });
  it('état d\'une commande : le renvoi seul si le premier colis est annulé ou livré ; premier colis encore en route : les deux, donc aucun état dit', () => {
    const codes = (...l: [string, number | null][]) => entreesSuivies(index(...l))('#1')?.map((e) => e.codeEtat);
    assert.deepEqual(codes(['#1', 6], ['#1BIS', 90]), [90]);
    assert.deepEqual(codes(['#1', 90], ['#1BIS', 60]), [60]);
    assert.deepEqual(codes(['#1BIS', 60]), [60]);
    assert.deepEqual(codes(['#1', 60], ['#1BIS', 90]), [90, 60]);
    assert.deepEqual(codes(['#1', 80], ['#1BIS', 90]), [90, 80]);
    assert.deepEqual(codes(['#1', 60]), [60]);
    assert.equal(codes(['#2', 60]), undefined);
  });
  it('lien reconstruit : accepté par la règle des liens de suivi ; Colis Privé, transporteur inconnu ou n° douteux : aucun', () => {
    for (const t of ['MRE_24R', 'CHR_13H', 'COL_DOM', 'UPS_STD', 'DHL_EXP', 'GLS_BP']) {
      const url = lienSuiviReconstruit(t, 'AB12345678');
      assert.deepEqual(lienSuiviConforme([{ numeroSuivi: 'AB12345678', url }]), { ok: true, lien: url }, t);
    }
    for (const [t, n] of [['CPR_STD', 'AB12345678'], [null, 'AB12345678'], ['COL_DOM', null], ['COL_DOM', 'A B&x=1']] as const) assert.equal(lienSuiviReconstruit(t, n), null);
  });
});

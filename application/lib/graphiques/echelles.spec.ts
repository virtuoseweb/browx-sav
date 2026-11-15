// Échelles (lot G) : domaine nul, 0 inclus, pas 1-2-5, au plus 6 graduations, maximum jamais inférieur à la plus grande valeur, écarts négatifs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { echelleLineaire, graduations, graduationsSymetriques } from './echelles.ts';

describe('echelleLineaire', () => {
  it('projette linéairement, y compris une plage inversée (axe vertical)', () => {
    const e = echelleLineaire([0, 100], [200, 0]);
    assert.equal(e(0), 200);
    assert.equal(e(100), 0);
    assert.equal(e(25), 150);
  });
  it('domaine nul : le milieu de la plage, jamais NaN', () => {
    const e = echelleLineaire([5, 5], [0, 100]);
    assert.equal(e(5), 50);
    assert.equal(e(99), 50);
  });
});

describe('graduations', () => {
  it('0 toujours inclus, maximum propre, pas 1-2-5', () => {
    assert.deepEqual(graduations(10), { valeurs: [0, 5, 10], max: 10 });
    assert.deepEqual(graduations(100), { valeurs: [0, 50, 100], max: 100 });
    assert.deepEqual(graduations(87), { valeurs: [0, 50, 100], max: 100 });
    for (const max of [1, 3, 7, 9, 13, 87, 410_000, 0.37, 12_345_678]) {
      const g = graduations(max);
      assert.equal(g.valeurs[0], 0);
      const pas = g.valeurs[1]! - g.valeurs[0]!;
      const mantisse = pas / 10 ** Math.floor(Math.log10(pas));
      assert.ok([1, 2, 5].some((m) => Math.abs(m - mantisse) < 1e-9), `pas ${pas} de ${max} n’est pas 1, 2 ou 5 × 10^k`);
      g.valeurs.forEach((v, i) => assert.ok(Math.abs(v - i * pas) < pas * 1e-9, 'pas régulier'));
    }
  });
  it('au plus six graduations, quelle que soit la cible demandée', () => {
    for (let k = 0; k < 400; k += 1) {
      const max = 10 ** ((k % 80) / 10 - 3) * (1 + (k % 7) / 3);
      for (const cible of [1, 2, 4, 5, 8, 50]) assert.ok(graduations(max, cible).valeurs.length <= 6, `${max} cible ${cible}`);
    }
  });
  it('le maximum n’est jamais inférieur à la plus grande valeur', () => {
    for (let k = 0; k < 600; k += 1) {
      const max = 10 ** ((k % 90) / 10 - 3) * (1 + (k % 11) / 7);
      const g = graduations(max);
      assert.ok(g.max >= max, `${g.max} < ${max}`);
      assert.equal(g.valeurs[g.valeurs.length - 1], g.max);
    }
    assert.equal(graduations(100).max, 100, 'valeur déjà propre : pas d’arrondi supérieur inutile');
    assert.deepEqual(graduations(101), { valeurs: [0, 50, 100, 150], max: 150 });
  });
  it('maximum nul, négatif ou non fini : 0 et 1', () => {
    for (const m of [0, -5, NaN, Infinity]) assert.deepEqual(graduations(m), { valeurs: [0, 1], max: 1 });
  });
});

describe('graduationsSymetriques', () => {
  it('écarts : domaine de −max à +max, zéro au milieu, au plus cinq valeurs', () => {
    const g = graduationsSymetriques(73);
    assert.equal(g.valeurs[Math.floor(g.valeurs.length / 2)], 0);
    assert.ok(g.max >= 73);
    assert.equal(g.valeurs[0], -g.max);
    assert.ok(g.valeurs.length <= 5);
    assert.deepEqual(graduationsSymetriques(100).valeurs, [-100, -50, 0, 50, 100]);
    assert.deepEqual(graduationsSymetriques(0).valeurs, [-1, 0, 1]);
  });
});

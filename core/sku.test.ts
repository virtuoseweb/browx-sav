// Clé de rapprochement SKU ↔ code d'entrepôt (NOMS-PRODUITS-SKU-1202). Données fictives.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SKU_MAX, normaliserSku } from './sku.ts';

describe('normaliserSku', () => {
  it('majuscules et tous les espaces retirés ; absent, vide ou espaces seuls : pas de clé', () => {
    assert.equal(normaliserSku('ll127 4980'), 'LL1274980');
    assert.equal(normaliserSku(' Ll0000001\t'), 'LL0000001');
    for (const v of [null, undefined, '', '  \n']) assert.equal(normaliserSku(v), null);
  });
  it('plus long que la borne : pas de clé (jamais une clé tronquée qui en rejoindrait une autre)', () => {
    assert.equal(normaliserSku('A'.repeat(SKU_MAX)), 'A'.repeat(SKU_MAX));
    assert.equal(normaliserSku('A'.repeat(SKU_MAX + 1)), null);
  });
  it('deux écritures du même code donnent la même clé', () => {
    assert.equal(normaliserSku('demo-serum'), normaliserSku(' DEMO-SERUM '));
  });
});

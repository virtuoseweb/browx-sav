// AVIS-REEL-1220 : le passage réel n'applique que les corrections fermantes de l'équipe (laisser, ne plus proposer), jamais « préférer ».
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleFine } from '../core/consignes-equipe.ts';
import { consignesFermantes } from './avis-fermants.ts';

const CTX = 'commande=aucune;expedition=-;transporteur=-;immobile=-;livree=-;message=premier;familles=-';
const cle = (motif: string) => cleFine(motif, 'autre_sav', 'autre_sav', CTX);

describe('avis de l’équipe au passage réel', () => {
  it('laisser et exclure sont gardés ; préférer est écarté ; aucune correction fermante : rien de posé', () => {
    const r = consignesFermantes({ consignes: [
      { id: 1, cle: cle('m1'), sens: 'laisser', code: null }, { id: 2, cle: cle('m2'), sens: 'exclure', code: 'T9' }, { id: 3, cle: cle('m3'), sens: 'preferer', code: 'T12' },
    ], exemples: [] });
    assert.deepEqual([...r!.actives.values()].map((c) => c.id).sort(), [1, 2]);
    assert.equal(r!.valides.size, 0);
    assert.equal(consignesFermantes({ consignes: [{ id: 3, cle: cle('m3'), sens: 'preferer', code: 'T12' }], exemples: [] }), undefined);
  });
  it('une correction contredite par un exemple « C’est juste » de même clé est bloquée', () => {
    const r = consignesFermantes({ consignes: [{ id: 1, cle: cle('m1'), sens: 'laisser', code: null }], exemples: [{ cle: cle('m1'), route: 'modele_brow_x', code: 'T9' }] });
    assert.equal(r, undefined);
  });
});

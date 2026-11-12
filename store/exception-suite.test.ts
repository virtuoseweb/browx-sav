// Règle « une exception a une suite » (lot L11), pure : strictement postérieure, hors annulé et échec.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { STATUTS_SANS_SUITE, suiteApres } from './exception-suite.ts';

const T0 = new Date('2026-11-12T10:00:00.000Z');
const apres = (ms: number, statut: string) => ({ le: new Date(T0.getTime() + ms), statut });

describe('suite d\'une exception', () => {
  it('un effet strictement postérieur compte, quel que soit son statut hors annulé et échec', () => {
    for (const statut of ['envoye', 'planifie', 'prevu', 'ambigu', 'brouillon_prevu']) assert.equal(suiteApres(T0, [apres(1, statut)]), true, statut);
  });

  it('annulé et échec ne comptent pas (la liste est celle du SQL : STATUTS_SANS_SUITE)', () => {
    assert.deepEqual([...STATUTS_SANS_SUITE], ['annule', 'echec']);
    for (const statut of STATUTS_SANS_SUITE) assert.equal(suiteApres(T0, [apres(1, statut)]), false, statut);
    assert.equal(suiteApres(T0, [apres(1, 'annule'), apres(2, 'envoye')]), true, 'un autre effet valable suffit');
  });

  it('à la même milliseconde ou avant : pas de suite (strictement postérieur)', () => {
    assert.equal(suiteApres(T0, [apres(0, 'envoye')]), false);
    assert.equal(suiteApres(T0, [apres(-1, 'envoye')]), false);
    assert.equal(suiteApres(T0, []), false);
  });
});

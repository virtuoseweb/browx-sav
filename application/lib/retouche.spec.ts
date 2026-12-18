import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { separerSignature } from './retouche.ts';
import { SIGNATURE_EQUIPE, TEXTE_PREREMPLI } from './libelles.ts';

describe('retouche : signature mise de côté (COPILOTE-1218)', () => {
  it('retire la signature de fin et la rend telle que le champ la pose', () => {
    const r = separerSignature(`Bonjour Léa,\nVotre colis arrive.${TEXTE_PREREMPLI}\n`, SIGNATURE_EQUIPE);
    assert.equal(r.corps, 'Bonjour Léa,\nVotre colis arrive.');
    assert.equal(`${r.corps}${r.signature}`, `Bonjour Léa,\nVotre colis arrive.${TEXTE_PREREMPLI}`);
  });
  it('sans signature : tout le texte, rien ajouté', () => {
    assert.deepEqual(separerSignature('Bonjour,\nMerci.', SIGNATURE_EQUIPE), { corps: 'Bonjour,\nMerci.', signature: '' });
  });
});

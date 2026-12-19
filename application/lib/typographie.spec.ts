import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { insecables } from './typographie.ts';

describe('insecables', () => {
  it('colle la ponctuation haute et les guillemets au mot voisin', () => {
    assert.equal(insecables('Merci pour votre confiance !'), 'Merci pour votre confiance\u00a0!');
    assert.equal(insecables('Sujet « Question produit ».'), 'Sujet «\u00a0Question produit\u00a0».');
    assert.equal(insecables('Bonjour,\nOù en est-elle ? Merci ; à bientôt : oui'), 'Bonjour,\nOù en est-elle\u00a0? Merci\u00a0; à bientôt\u00a0: oui');
  });
  it('ne touche ni les retours à la ligne ni le reste', () => {
    assert.equal(insecables('Belle journée\n! Fin'), 'Belle journée\n! Fin');
    assert.equal(insecables('https://exemple.test/a?b=1'), 'https://exemple.test/a?b=1');
  });
});

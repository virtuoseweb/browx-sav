import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { etatEtape, progressionDe } from './progression.ts';

describe('écran de progression d’un passage forcé', () => {
  const debut = new Date('2026-12-15T14:00:00Z');
  it('aucun passage encore : attente, la première étape en cours', () => {
    const p = progressionDe(undefined);
    assert.equal(p.etat, 'attente');
    assert.equal(etatEtape('demarrage', p), 'en_cours');
    assert.equal(etatEtape('colis', p), 'a_venir');
  });
  it('en cours sur les e-mails : colis faits, e-mails en cours, la suite à venir ; étape inconnue : démarrage', () => {
    const p = progressionDe({ statut: 'en_cours', etape: 'emails', debut, fin: null });
    assert.deepEqual(['demarrage', 'colis', 'emails', 'lecture'].map((c) => etatEtape(c as never, p)), ['faite', 'faite', 'en_cours', 'a_venir']);
    assert.equal(progressionDe({ statut: 'en_cours', etape: null, debut, fin: null }).etape, 'demarrage');
  });
  it('réussi : tout est fait ; échec : rien n’est dit fait', () => {
    const ok = progressionDe({ statut: 'reussi', etape: 'envois', debut, fin: debut });
    assert.equal(etatEtape('fini', ok), 'faite');
    const ko = progressionDe({ statut: 'echec', etape: 'emails', debut, fin: debut });
    assert.equal(ko.etat, 'echec');
    assert.equal(etatEtape('colis', ko), 'a_venir');
  });
});

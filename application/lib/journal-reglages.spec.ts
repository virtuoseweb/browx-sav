// Journal des réglages en phrases (node --test) : aucune cellule ne montre un code quand la clé est connue.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { phraseJournal } from './journal-reglages.ts';

describe('journal des réglages', () => {
  it('chaque clé connue se lit en phrase, les codes restent en infobulle', () => {
    assert.deepEqual(phraseJournal({ cle: 'envoi_manuel_leve', avant: 'ambigu', apres: 'annule', motif: 'ligne 1' }).changement, 'Message de l\'équipe n° 1 : issue incertaine → annulé');
    assert.equal(phraseJournal({ cle: 'relance_fil', avant: '0e0cd974735046c2', apres: 'fil', motif: 'accepte' }).changement, 'Fil 0e0cd974 redécidé');
    assert.equal(phraseJournal({ cle: 'relance_fil', avant: '0e0cd974735046c2', apres: 'fil', motif: 'accepte' }).motif, 'accepté par GitHub');
    assert.equal(phraseJournal({ cle: 'passage_lance', avant: 'envoi_manuel', apres: 'manuels', motif: 'accepte' }).changement, 'Passage des messages de l\'équipe');
    assert.equal(phraseJournal({ cle: 'passage_lance', avant: null, apres: 'ombre', motif: 'refus_403' }).motif, 'refusé par GitHub (403)');
    assert.equal(phraseJournal({ cle: 'envoi_actif', avant: 'non', apres: 'oui', motif: null }).changement, 'coupé → actif');
    assert.equal(phraseJournal({ cle: 'mode_flux_1', avant: null, apres: 'envoi', motif: null }).changement, 'par défaut → mode envoi');
    assert.equal(phraseJournal({ cle: 'campagne', avant: 'message', apres: '1:3', motif: 'accepte' }).changement, 'Campagne n° 1 : message de l\'équipe, 3 cibles');
    assert.match(phraseJournal({ cle: 'envoi_manuel_leve', avant: 'ambigu', apres: 'annule', motif: 'ligne 1' }).codes, /ambigu/);
    for (const l of [{ cle: 'disjoncteur_flux_1', avant: 'ouvert', apres: 'ferme', motif: 'verifications_8_4_declarees' }, { cle: 'plafond_envois_passage', avant: '20', apres: '10', motif: null }]) {
      const p = phraseJournal(l);
      assert.ok(!/_/.test(p.changement) && !/_/.test(p.motif ?? ''), JSON.stringify(p));
    }
  });
});

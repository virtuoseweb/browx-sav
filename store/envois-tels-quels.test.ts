import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AUTEUR_TEL_QUEL, envoiTelQuel, variantesTelQuel } from './envois-tels-quels.ts';
import { avisValide } from './revue-simulations.ts';
import { SIGNATURE_CODE } from '../core/filtre-texte-ia.ts';

const T = 'Bonjour {prenom},\n\nVotre commande {numero_commande} est en route.\n\nL’équipe Brow.X Professionnel ✨';

describe('réponse type envoyée telle quelle (COPILOTE-1218, idée 4)', () => {
  it('compte : texte rempli, avec ou sans la signature du champ, prénom absent', () => {
    assert.ok(envoiTelQuel(T, 'Bonjour Léa,\n\nVotre commande #1234 est en route.\n\nL’équipe Brow.X Professionnel ✨'));
    assert.ok(envoiTelQuel(T, `Bonjour Léa,\nVotre commande #1234 est en route.\nL’équipe Brow.X Professionnel ✨\n\n${SIGNATURE_CODE}`));
    assert.ok(envoiTelQuel(T, 'Bonjour,\n\nVotre commande #1234 est en route.\n\nL’équipe Brow.X Professionnel ✨'));
  });
  it('compte malgré l’historique cité en dessous', () => {
    assert.ok(envoiTelQuel(T, 'Bonjour Léa,\nVotre commande #1234 est en route.\nL’équipe Brow.X Professionnel ✨\n\nLe lun. 14 déc. 2026, Léa a écrit :\n> Où est mon colis ?'));
  });
  it('ne compte pas : un mot changé, une phrase ajoutée, une phrase glissée dans une variable', () => {
    assert.ok(!envoiTelQuel(T, 'Bonjour Léa,\nVotre commande #1234 est bien en route.\nL’équipe Brow.X Professionnel ✨'));
    assert.ok(!envoiTelQuel(T, 'Bonjour Léa,\nVotre commande #1234 est en route.\nElle arrive demain.\nL’équipe Brow.X Professionnel ✨'));
    assert.ok(!envoiTelQuel(T, 'Bonjour Léa, merci pour votre patience,\nVotre commande #1234 est en route.\nL’équipe Brow.X Professionnel ✨'));
    assert.ok(!envoiTelQuel(T, ''));
  });
  it('valeur à renseigner remplie', () => {
    const m = 'Bonjour {prenom},\nVotre code : {A_RENSEIGNER:code_formation}';
    assert.ok(variantesTelQuel(m).some((v) => v.includes('{code_formation}')));
    assert.ok(envoiTelQuel(m, 'Bonjour Léa,\nVotre code : LIFT-2026'));
  });
  it('l’auteur fixe passe la règle des auteurs d’avis', () => {
    assert.equal(avisValide({ auteur: AUTEUR_TEL_QUEL, cible: { genre: 'simulation', id: 1 }, verdict: 'juste' }).auteur, AUTEUR_TEL_QUEL);
  });
});

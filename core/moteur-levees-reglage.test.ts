// Moteur partout (Simon, 2026-11-23) : plafond d'appels du moteur par jour et réglage `moteur_levees` (lecture, valeur effective, sens du changement,
// empreinte de décision). Fonctions pures, aucune base ; la lecture des appels du jour est prouvée sur base (store/appels-ia.db.test.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { budgetMoteurNeuf, moteurActif, PLAFOND_APPELS_MOTEUR_JOUR } from './moteur.ts';
import { CLE_MOTEUR_LEVEES, LEVEES_MOTEUR, LEVEES_TOUTES, leveesMoteurDeValeur } from './route/types.ts';
import { CLES_REGLABLES, sensDuChangement, valeurEffective } from '../store/reglages.ts';
import { reglagesDesParcours } from '../store/modeles.ts';

describe('moteur partout : plafond d\'appels par jour', () => {
  it('appels du jour sous le plafond : moteur actif ; au plafond ou au-delà : coupé (mutant : restantJour ignoré)', () => {
    assert.equal(moteurActif(true, budgetMoteurNeuf(false, 0)), true);
    assert.equal(moteurActif(true, budgetMoteurNeuf(false, PLAFOND_APPELS_MOTEUR_JOUR - 1)), true);
    assert.equal(moteurActif(true, budgetMoteurNeuf(false, PLAFOND_APPELS_MOTEUR_JOUR)), false);
    assert.equal(moteurActif(true, budgetMoteurNeuf(false, PLAFOND_APPELS_MOTEUR_JOUR + 40)), false);
  });
  it('les appels de l\'exécution comptent contre le reste du jour', () => {
    const b = budgetMoteurNeuf(false, PLAFOND_APPELS_MOTEUR_JOUR - 2);
    assert.equal(b.restantJour, 2);
    b.appels = 1;
    assert.equal(moteurActif(true, b), true);
    b.appels = 2;
    assert.equal(moteurActif(true, b), false);
  });
  it('compte illisible (NaN) : aucun appel permis ; compte non fourni : aucun plafond du jour (tests d\'avant)', () => {
    assert.equal(budgetMoteurNeuf(false, Number.NaN).restantJour, 0);
    assert.equal(moteurActif(true, budgetMoteurNeuf(false, Number.NaN)), false);
    assert.equal('restantJour' in budgetMoteurNeuf(), false);
    assert.equal(moteurActif(true, budgetMoteurNeuf()), true);
  });
});

describe('moteur partout : réglage moteur_levees', () => {
  it('absent ou vide : aucune levée ; liste canonique triée lue ; valeur inconnue ou non canonique : erreur', () => {
    assert.deepEqual(leveesMoteurDeValeur(null), []);
    assert.deepEqual(leveesMoteurDeValeur(''), []);
    assert.deepEqual(leveesMoteurDeValeur(LEVEES_TOUTES), [...LEVEES_MOTEUR].sort());
    assert.deepEqual(leveesMoteurDeValeur('piece_neutre'), ['piece_neutre']);
    for (const v of ['tout', 'veto_famille,piece_neutre', 'piece_neutre,piece_neutre', 'piece_neutre, veto_famille', 'sante']) assert.throws(() => leveesMoteurDeValeur(v), v);
  });
  it('les levées ne nomment jamais une exclusion fermée', () => {
    for (const l of LEVEES_MOTEUR) assert.doesNotMatch(l, /sante|menace|consigne|fil_humain|mixte|preuve|divergen|identite|evenement|verifications/);
  });
  it('réglable, valeur effective canonique, ajouter une levée = départ (administration), en retirer = arrêt', () => {
    assert.ok(CLES_REGLABLES.includes(CLE_MOTEUR_LEVEES));
    assert.equal(valeurEffective(CLE_MOTEUR_LEVEES, null), '');
    assert.equal(valeurEffective(CLE_MOTEUR_LEVEES, LEVEES_TOUTES), LEVEES_TOUTES);
    assert.throws(() => valeurEffective(CLE_MOTEUR_LEVEES, 'tout'));
    assert.equal(sensDuChangement(CLE_MOTEUR_LEVEES, null, 'piece_neutre'), 'depart');
    assert.equal(sensDuChangement(CLE_MOTEUR_LEVEES, 'piece_neutre', LEVEES_TOUTES), 'depart');
    assert.equal(sensDuChangement(CLE_MOTEUR_LEVEES, LEVEES_TOUTES, 'piece_neutre'), 'arret');
    assert.equal(sensDuChangement(CLE_MOTEUR_LEVEES, LEVEES_TOUTES, ''), 'arret');
    assert.equal(sensDuChangement(CLE_MOTEUR_LEVEES, 'illisible', ''), 'depart');
  });
  it('empreinte de décision : levées absentes = aucune clé (empreinte d\'avant inchangée) ; posées = liste triée', () => {
    assert.deepEqual(reglagesDesParcours({}), []);
    assert.deepEqual(reglagesDesParcours({ leveesMoteur: [] }), []);
    assert.deepEqual(reglagesDesParcours({ leveesMoteur: ['veto_famille', 'piece_neutre'] }), [[CLE_MOTEUR_LEVEES, 'piece_neutre,veto_famille']]);
  });
});

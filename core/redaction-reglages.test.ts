// Voie C : lecture des trois réglages (absent = ombre active, envoi fermé, 30 par jour ; seul « non » coupe ; valeur abîmée : coupe ou lève), copie de la
// clé d'envoi dans core/gestes-positions.ts égale à l'original, `envoi` protégé (administration et panneau), sens des changements (couper : l'équipe).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as G from './gestes-positions.ts';
import {
  CLE_APPRIS_ACTIFS, CLE_APPRIS_MAX, CLE_REDACTION_ENVOI, CLE_REDACTION_MAX_JOUR, CLE_REDACTION_OMBRE, DEFAUT_APPRIS_MAX, DEFAUT_REDACTION_JOUR, apprisActifsDeValeur,
  apprisMaxDeValeur, redactionEnvoiDeValeur, redactionEnvoiMaxJourDeValeur, redactionMaxJourDeValeur, redactionOmbreDeValeur,
} from './redaction-reglages.ts';
import { APPRIS_PAR_INTENTION_MAX, DEFAUT_REDACTION_MAX_JOUR, corpsRedaction, EXCUSE_RETARD, redactionEnvoyable } from './redaction.ts';
import { SIGNATURE_CODE } from './filtre-texte-ia.ts';
import { sensDuChangement } from '../store/reglages.ts';

describe('réglages de la voie C', () => {
  it('ombre : absente ou « oui » = active ; « non » ou valeur abîmée = coupée', () => {
    assert.deepEqual([null, 'oui', 'non', 'Oui', ''].map(redactionOmbreDeValeur), [true, true, false, false, false]);
  });
  it('envoi : absent = ombre ; « envoi » lu ; valeur inconnue : lève (jamais ouvert par défaut)', () => {
    assert.equal(redactionEnvoiDeValeur(null), 'ombre');
    assert.equal(redactionEnvoiDeValeur('envoi'), 'envoi');
    assert.throws(() => redactionEnvoiDeValeur('auto'), /redaction_envoi/);
  });
  it('par jour : absent = 5000 (PLAFONDS-LEVES, 2026-11-24 ; ancien 30), 1 à 10000 ; 0, 10001 ou illisible : lève', () => {
    assert.equal(DEFAUT_REDACTION_JOUR, DEFAUT_REDACTION_MAX_JOUR);
    assert.deepEqual([null, '1', '30', '10000'].map(redactionMaxJourDeValeur), [5000, 1, 30, 10000]);
    for (const v of ['0', '10001', '05', 'trente', '-1']) assert.throws(() => redactionMaxJourDeValeur(v), /redaction_max_jour/, v);
  });
  it('REDACTION-ENVOI-1220, envoyées par jour : absent = 20, 1 à 100 ; 0, 101, 05 ou illisible : lève', () => {
    assert.deepEqual([null, '1', '20', '100'].map(redactionEnvoiMaxJourDeValeur), [20, 1, 20, 100]);
    for (const v of ['0', '101', '05', 'vingt', '-1', '']) assert.throws(() => redactionEnvoiMaxJourDeValeur(v), /redaction_envoi_max_jour/, v);
  });
  it('REDACTION-ENVOI-1220, envoyable : issue ok, juge accepte sans code, gabarit sans marqueur ; rendu : prénom, n°, signature, jamais une accolade', () => {
    const G = 'Bonjour {prenom},\n\nNos formations sont présentées sur notre site.';
    const ok = { issue: 'ok', juge: 'accepte', jugeCodes: [] as string[], gabarit: G };
    assert.equal(redactionEnvoyable(ok), null);
    assert.equal(redactionEnvoyable({ ...ok, issue: 'juge_refus' }), 'issue_juge_refus');
    assert.equal(redactionEnvoyable({ ...ok, juge: 'refuse' }), 'juge');
    assert.equal(redactionEnvoyable({ ...ok, jugeCodes: ['repond_partie'] }), 'juge');
    assert.equal(redactionEnvoyable({ ...ok, gabarit: null }), 'sans_gabarit');
    assert.equal(redactionEnvoyable({ ...ok, gabarit: `${G} Durée : [à personnaliser : durée].` }), 'a_personnaliser');
    assert.equal(corpsRedaction(G, null, null, []), `Bonjour,\n\nNos formations sont présentées sur notre site.\n\n${SIGNATURE_CODE}`);
    assert.equal(corpsRedaction(G, 'Léa', null, []), `Bonjour Léa,\n\nNos formations sont présentées sur notre site.\n\n${SIGNATURE_CODE}`);
    const C = 'Bonjour {prenom},\n\nVotre commande {commande} est bien notée.';
    assert.equal(corpsRedaction(C, null, null, []), null, '{commande} sans n° : jamais rendu');
    assert.match(corpsRedaction(C, null, '#15400', [])!, /Votre commande #15400 est bien notée\./);
    assert.equal(corpsRedaction('Bonjour,\n\nSans salutation à variable.', null, null, []), null);
    assert.equal(corpsRedaction(`${G} {adresse}`, null, null, []), null);
    assert.equal(corpsRedaction(`${G} Voir https://exemple.test.`, null, null, []), null, 'filtre de la voie C rejoué');
    // SPAM-REPOND-1225 : réponse tardive : le code s'excuse une fois, sauf si le texte le fait ; l'état ajouté remplace « nous vérifions l'avancement ».
    assert.equal(corpsRedaction(G, 'Léa', null, [], null, null, true), `Bonjour Léa,\n\n${EXCUSE_RETARD}\n\nNos formations sont présentées sur notre site.\n\n${SIGNATURE_CODE}`);
    assert.doesNotMatch(corpsRedaction(`${G} Nous sommes désolés pour l'attente.`, null, null, [], null, null, true)!, /réponse tardive/);
    assert.equal(corpsRedaction("Bonjour {prenom},\n\nNous vérifions l'avancement de votre commande pour répondre à votre question.", null, null, [], 'Votre colis est livré.', null, true),
      `Bonjour,\n\n${EXCUSE_RETARD}\n\nVotre colis est livré.\n\n${SIGNATURE_CODE}`);
  });
  it('modèles appris : proposés par défaut (seul « non » les retire) ; 20 par sujet par défaut (5 avant le 2026-11-24), 1 à 20', () => {
    assert.deepEqual([null, 'oui', 'non', 'x'].map(apprisActifsDeValeur), [true, true, false, false]);
    assert.equal(DEFAUT_APPRIS_MAX, APPRIS_PAR_INTENTION_MAX);
    assert.deepEqual([null, '1', '20'].map(apprisMaxDeValeur), [20, 1, 20]);
    for (const v of ['0', '21', '05', 'cinq']) assert.throws(() => apprisMaxDeValeur(v), /modeles_appris_max/, v);
    assert.equal(sensDuChangement(CLE_APPRIS_ACTIFS, null, 'non'), 'arret');
    assert.equal(sensDuChangement(CLE_APPRIS_MAX, null, '8'), 'arret', 'défaut 20 : passer à 8 baisse');
    assert.equal(sensDuChangement(CLE_APPRIS_MAX, '5', '8'), 'depart');
  });
  it('clé d\'envoi copiée dans gestes-positions égale ; « envoi » protégé, « ombre » non', () => {
    assert.equal(G.CLE_REDACTION_ENVOI, CLE_REDACTION_ENVOI);
    assert.equal(G.ecritureProtegee(CLE_REDACTION_ENVOI, 'envoi'), true);
    assert.equal(G.ecritureProtegee(CLE_REDACTION_ENVOI, 'ombre'), false);
  });
  it('sens : couper, revenir à l\'ombre ou baisser = arrêt (équipe) ; rouvrir, envoyer ou monter = départ (administration)', () => {
    assert.equal(sensDuChangement(CLE_REDACTION_OMBRE, 'oui', 'non'), 'arret');
    assert.equal(sensDuChangement(CLE_REDACTION_OMBRE, 'non', 'oui'), 'depart');
    assert.equal(sensDuChangement(CLE_REDACTION_ENVOI, 'ombre', 'envoi'), 'depart');
    assert.equal(sensDuChangement(CLE_REDACTION_ENVOI, 'envoi', 'ombre'), 'arret');
    assert.equal(sensDuChangement(CLE_REDACTION_MAX_JOUR, '30', '10'), 'arret');
    assert.equal(sensDuChangement(CLE_REDACTION_MAX_JOUR, '30', '50'), 'depart');
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { construireRecapitulatif, heureDeRecapitulatif, jourDeParis, verifierSansDonneeClient } from './recapitulatif.ts';
import type { DonneesJour } from './recapitulatif.ts';

// Mardi 10 novembre 2026, 17 h 45 à Paris.
const MAINTENANT = new Date('2026-11-10T16:45:00Z');

const JOUR: DonneesJour = {
  decisions: [
    { route: 'flux_1_A2', motif: 'colisee_en_attente' }, { route: 'modele_brow_x', motif: 'demande_precision' },
    { route: 'exception', motif: 'preuve_invalide' }, { route: 'exception', motif: 'preuve_invalide' }, { route: 'exception', motif: 'numero_absent' },
  ],
  envois: [{ statut: 'envoye' }, { statut: 'envoye' }, { statut: 'echec' }],
  brouillons: [{ statut: 'cree' }],
  tickets: [{ statut: 'cree' }],
  ticketsSimules: 2,
  alertes: [{ type: 'passage_manquant' }],
  disjoncteursOuverts: ['flux_1'],
};

describe('récapitulatif : comptes seuls, phrases courtes', () => {
  it('décisions, exceptions par motif, envois par statut, brouillons, tickets, alertes, disjoncteurs', () => {
    const { objet, texte } = construireRecapitulatif(JOUR, MAINTENANT);
    assert.equal(objet, '[SAV Brow.X] Récapitulatif du 10/11');
    assert.deepEqual(texte.split('\n'), [
      'Récapitulatif du SAV Brow.X du 10/11.',
      'Décisions : 5 (3 en exception).',
      'Exceptions par motif : 3 (numero_absent 1, preuve_invalide 2).',
      'Envois : 3 (echec 1, envoye 2).',
      'Brouillons : 1 (cree 1).',
      'Tickets Futurlog : 1 (cree 1).',
      'Tickets simulés : 2.',
      'Alertes du jour : 1 (passage_manquant 1).',
      'Disjoncteurs ouverts : flux_1.',
      '',
    ]);
  });

  it('un jour vide : « aucun » partout', () => {
    const { texte } = construireRecapitulatif({ decisions: [], envois: [], brouillons: [], tickets: [], ticketsSimules: 0, alertes: [], disjoncteursOuverts: [] }, MAINTENANT);
    assert.match(texte, /^Décisions : aucun\.$/m);
    assert.match(texte, /^Envois : aucun\.$/m);
    assert.match(texte, /^Disjoncteurs ouverts : aucun\.$/m);
  });

  it('aucune adresse ni nom : un texte à chercher avec @ et les champs client, sur des lignes qui en portent', () => {
    // Les lignes lues par la base ne portent que route et motif ; même si une ligne en portait davantage, rien n'en sort.
    const sale = {
      ...JOUR,
      decisions: [{ route: 'exception', motif: 'preuve_invalide', filId: '18f3a9c2b7d4e5f6', demandeurHache: 'ab12cd34', numeroRetenu: '#15400', messageGmail: 'm-18f3', prenom: 'Camille', email: 'cliente@exemple.test' }],
      envois: [{ statut: 'envoye', commande: '#15400', destinataire: 'cliente@exemple.test' }],
    } as unknown as DonneesJour;
    const { objet, texte } = construireRecapitulatif(sale, MAINTENANT);
    const tout = `${objet}\n${texte}`;
    assert.doesNotMatch(tout, /@/);
    assert.doesNotMatch(tout, /#\d|\d{5,}/);
    for (const champ of ['18f3a9c2b7d4e5f6', 'ab12cd34', '15400', 'Camille', 'exemple.test', 'demandeur', 'filId', 'prenom', 'email', 'destinataire', 'commande']) {
      assert.ok(!tout.includes(champ), champ);
    }
  });

  it('un motif ou un statut inattendu (adresse, nom, espace) ne sort jamais tel quel', () => {
    const { texte } = construireRecapitulatif({
      ...JOUR, decisions: [{ route: 'exception', motif: 'cliente@exemple.test' }, { route: 'exception', motif: 'Camille Durand' }], disjoncteursOuverts: ['Camille'],
    }, MAINTENANT);
    assert.doesNotMatch(texte, /@|Camille|Durand|exemple/);
    assert.match(texte, /autre 2/);
  });

  it('un code qui ressemble à un n° (motif « cmd_15400 ») passe le filtre de codes mais pas la vérification finale : récapitulatif refusé', () => {
    assert.throws(() => construireRecapitulatif({ ...JOUR, decisions: [{ route: 'exception', motif: 'cmd_15400' }] }, MAINTENANT), /donnée client/);
  });

  it('verifierSansDonneeClient refuse @, un n° de commande, une suite de 5 chiffres', () => {
    assert.throws(() => verifierSansDonneeClient('mail : a@b.test'), /donnée client/);
    assert.throws(() => verifierSansDonneeClient('commande #15400'), /donnée client/);
    assert.throws(() => verifierSansDonneeClient('suivi 1540012'), /donnée client/);
    assert.doesNotThrow(() => verifierSansDonneeClient('Décisions : 12 (3 en exception).'));
  });
});

describe('jour de Paris', () => {
  it('[minuit, minuit suivant) heure de Paris', () => {
    const { debut, fin } = jourDeParis(MAINTENANT);
    assert.deepEqual([debut.toISOString(), fin.toISOString()], ['2026-11-09T23:00:00.000Z', '2026-11-10T23:00:00.000Z']);
  });

  it('jour de changement d\'heure (25 octobre 2026, 25 h) et fin de mois', () => {
    const j = jourDeParis(new Date('2026-10-25T16:45:00Z'));
    assert.deepEqual([j.debut.toISOString(), j.fin.toISOString()], ['2026-10-24T22:00:00.000Z', '2026-10-25T23:00:00.000Z']);
    const f = jourDeParis(new Date('2026-11-30T16:45:00Z'));
    assert.equal(f.fin.toISOString(), '2026-11-30T23:00:00.000Z');
  });

  it('un récapitulatif tardif (23 h 30 Paris) reste sur le jour de Paris, pas sur l\'UTC', () => {
    const { debut } = jourDeParis(new Date('2026-11-10T22:30:00Z')); // 23 h 30 à Paris
    assert.equal(debut.toISOString(), '2026-11-09T23:00:00.000Z');
  });
});

describe('heure du récapitulatif', () => {
  it('17 h à Paris, en semaine : un des deux crons UTC', () => {
    assert.equal(heureDeRecapitulatif(new Date('2026-11-10T16:45:00Z')), true); // hiver
    assert.equal(heureDeRecapitulatif(new Date('2026-11-10T15:45:00Z')), false);
    assert.equal(heureDeRecapitulatif(new Date('2026-10-23T15:45:00Z')), true); // été
    assert.equal(heureDeRecapitulatif(new Date('2026-11-14T16:45:00Z')), false); // samedi
  });
});

describe('isolement', () => {
  it('recapitulatif.ts n\'appelle aucune API et ne touche pas aux modules d\'écriture', () => {
    const source = readFileSync(new URL('./recapitulatif.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\bfetch\(|\/send|gmail-envoi|futurlog-support|envoyerCourrier/);
  });
});

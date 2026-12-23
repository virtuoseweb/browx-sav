// Repères de lecture rapide (réunion du 21/12) : n° de commande, profil de la cliente, horloge des passages en heure de Paris.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dansCombien, heureParis, horlogePassages, momentParis, numerosAffiches, profilCliente } from './repere-demande.ts';

describe('numéros de commande affichés', () => {
  it('garde le #, l’ajoute à un n° nu, sans doublon ni référence sans chiffre', () => {
    assert.deepEqual(numerosAffiches(['#15400', '15400', '15401', 'S-CONSO', null, '']), ['#15400', '#15401']);
    assert.deepEqual(numerosAffiches(['14975BIS']), ['14975BIS']);
    assert.deepEqual(numerosAffiches(['1', '2', '3', '4']), ['#1', '#2', '#3']);
  });
});

describe('profil de la cliente', () => {
  it('premium au-delà de 1 000 € dépensés, même avec peu de commandes', () => {
    assert.equal(profilCliente({ commandes: 2, total: 120_000, devise: 'EUR' })?.cle, 'premium');
    assert.equal(profilCliente({ commandes: 1, total: 5_000, devise: 'EUR', rfm: 'CHAMPIONS' })?.cle, 'premium');
  });
  it('fidèle à partir de 3 commandes, nouvelle avec une seule', () => {
    assert.equal(profilCliente({ commandes: 3, total: 30_000, devise: 'EUR' })?.cle, 'fidele');
    assert.equal(profilCliente({ commandes: 1, total: 4_000, devise: 'EUR' })?.libelle, 'Nouvelle');
    assert.equal(profilCliente({ commandes: 1, total: 4_000, devise: 'EUR' })?.detail, '1 commande, 40 € dépensés');
  });
  it('deux commandes sous le seuil, aucune commande ou lecture absente : aucun badge', () => {
    assert.equal(profilCliente({ commandes: 2, total: 9_000, devise: 'EUR' }), null);
    assert.equal(profilCliente({ commandes: 0, total: 0, devise: 'EUR' }), null);
    assert.equal(profilCliente(null), null);
  });
  it('une autre devise ne compte pas comme un montant en euros', () => {
    assert.equal(profilCliente({ commandes: 2, total: 500_000, devise: 'USD' }), null);
  });
});

describe('horloge des passages (heure de Paris)', () => {
  it('heures et moments en heure de Paris, quel que soit le fuseau', () => {
    const d = new Date('2026-12-21T18:30:00Z'); // 19 h 30 à Paris (hiver)
    assert.equal(heureParis(d), '19\u00a0h\u00a030');
    assert.equal(heureParis(new Date('2026-12-21T10:00:00Z')), '11\u00a0h');
    assert.equal(momentParis(new Date('2026-12-22T10:00:00Z'), d), 'demain à 11\u00a0h');
  });
  it('dans combien de temps', () => {
    assert.equal(dansCombien(30_000), 'dans moins d’une minute');
    assert.equal(dansCombien(12 * 60_000), 'dans 12\u00a0min');
    assert.equal(dansCombien(125 * 60_000), 'dans 2\u00a0h\u00a005');
  });
  it('lundi soir après 19 h 30 : prochain passage demain à 11 h ; dernier passage en cours pendant 15 minutes', () => {
    const maintenant = new Date('2026-12-21T18:40:00Z'); // lundi 19 h 40 à Paris
    const h = horlogePassages(maintenant, new Date('2026-12-21T18:30:00Z'));
    assert.equal(h.maintenant, '19\u00a0h\u00a040');
    assert.equal(h.dernier, 'aujourd’hui à 19\u00a0h\u00a030');
    assert.equal(h.enCours, true);
    assert.equal(h.prochain, 'demain à 11\u00a0h, dans 15\u00a0h\u00a020');
    assert.equal(horlogePassages(new Date('2026-12-21T19:00:00Z'), new Date('2026-12-21T18:30:00Z')).enCours, false);
    assert.equal(horlogePassages(maintenant, null).dernier, null);
  });
});

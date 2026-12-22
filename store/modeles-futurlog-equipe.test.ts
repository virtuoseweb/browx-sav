// Réponses types Futurlog gardées par l'équipe (réunion du 21/12) : variables posées à l'enregistrement, titre proposé.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { controlerModele, generaliser, titreDe } from './modeles-futurlog-equipe.ts';
import { remplirFuturlog } from '../application/lib/modeles-futurlog.ts';

describe('réponses types Futurlog de l\'équipe', () => {
  it('le n° de commande (avec ou sans #) et le n° de ticket deviennent des variables, mots entiers seulement', () => {
    const t = generaliser('Bonjour, pour la commande #19646 (ticket 777001), merci de changer le point relais. Réf 1964612.', { commande: '#19646', ticket: '777001' });
    assert.equal(t, 'Bonjour, pour la commande {numero_commande} (ticket {numero_ticket}), merci de changer le point relais. Réf 1964612.');
    assert.equal(generaliser('Commande 19646', { commande: null, ticket: null }), 'Commande 19646', 'sans commande connue : inchangé');
    assert.equal(remplirFuturlog(t, { numero_commande: '#18894', numero_suivi: null, transporteur: null, numero_ticket: '5' }).startsWith('Bonjour, pour la commande 18894 (ticket 5)'), true, 'remplie pour une autre commande');
  });
  it('titre : l\'objet, sinon la première ligne, 60 caractères au plus', () => {
    assert.equal(titreDe('  Changement   de point relais ', 'x'), 'Changement de point relais');
    assert.equal(titreDe(null, '\n\nBonjour Futurlog,\nmerci'), 'Bonjour Futurlog,');
    assert.equal([...titreDe(null, 'a'.repeat(100))].length, 60);
  });
  it('création et modification passent le même contrôle : espaces réduits, titre et message exigés, objet vide = réponse dans un ticket', () => {
    assert.deepEqual(controlerModele({ titre: ' Point  relais ', sujet: ' ', texte: 'a\r\nb ' }), { ok: true, valeurs: { titre: 'Point relais', sujet: null, texte: 'a\nb' } });
    assert.deepEqual(controlerModele({ titre: ' ', sujet: null, texte: 'a' }), { ok: false, code: 'titre_invalide' });
    assert.deepEqual(controlerModele({ titre: 'x', sujet: null, texte: ' ' }), { ok: false, code: 'texte_invalide' });
  });
});

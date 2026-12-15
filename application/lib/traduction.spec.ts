import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleMessageEnFrancais, texteATraduire } from './traduction.ts';
import { TRADUCTION } from './vocabulaire-traduction.ts';

test('texte à traduire : une autre langue oui, le français ou trois mots de moins non, la citation retirée', () => {
  assert.equal(texteATraduire('Bonjour, je n’ai pas reçu ma commande, pouvez-vous me dire où elle est ?'), null);
  assert.equal(texteATraduire('Thanks!'), null);
  assert.equal(texteATraduire('Hello, I have not received my order yet, where is it?'), 'Hello, I have not received my order yet, where is it?');
  const avecCitation = 'Hola, todavía no he recibido mi pedido.\n\nLe 12 déc. 2026, Brow.X <sav@exemple.test> a écrit :\n> Bonjour, votre commande est partie.';
  assert.equal(texteATraduire(avecCitation), 'Hola, todavía no he recibido mi pedido.');
  assert.match(cleMessageEnFrancais('Hola, todavía no he recibido mi pedido.'), /^message:[0-9a-f]{40}:fr$/);
});

test('mots : langue nommée, élision, langue inconnue', () => {
  assert.equal(TRADUCTION.traduitDe('en'), 'Traduit de l’anglais');
  assert.equal(TRADUCTION.traduitDe('pt'), 'Traduit du portugais');
  assert.equal(TRADUCTION.traduitDe('xx'), 'Traduit d’une autre langue');
  assert.equal(TRADUCTION.traduireReponse('es'), 'Traduire en espagnol');
  assert.equal(TRADUCTION.traduireReponse('xx'), 'Traduire dans sa langue');
});

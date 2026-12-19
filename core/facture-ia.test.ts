import { test } from 'node:test';
import assert from 'node:assert/strict';
import { controlerCorrection, lireCorrectionIa, parametresFactureIa } from './facture-ia.ts';

const MESSAGE = `Bonjour, pouvez-vous refaire ma facture au nom de l'Institut Beauté Lumière,
12 rue des Lilas, 69003 Lyon. Mon numéro de TVA : FR 40 303 265 045. Merci !`;

test('Haiku 5.5, sortie JSON', () => {
  const p = parametresFactureIa(MESSAGE) as { model: string; output_config: { format: { type: string } } };
  assert.equal(p.model, 'claude-haiku-5-5');
  assert.equal(p.output_config.format.type, 'json_schema');
});

test('le code ne garde que ce qui figure dans le message', () => {
  const c = controlerCorrection(MESSAGE, { nom: 'Marie Dupont', societe: 'Institut Beauté Lumière', adresse: '12 rue des Lilas\n69003 Lyon', tva: 'FR40303265045' });
  assert.equal(c.nom, null); // inventé : retiré
  assert.equal(c.societe, 'Institut Beauté Lumière');
  assert.equal(c.adresse, '12 rue des Lilas\n69003 Lyon');
  assert.equal(c.tva, 'FR40303265045');
  assert.equal(controlerCorrection(MESSAGE, { nom: '', societe: '', adresse: '12 rue des Lilas\n75001 Paris', tva: '' }).adresse, null);
});

test('appel simulé : réponse lue et contrôlée ; échec du modèle : rien', async () => {
  const client = { messages: { create: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 },
    content: [{ type: 'text', text: JSON.stringify({ nom: '', societe: 'Institut Beauté Lumière', adresse: '', tva: '' }) }] }) } };
  const r = await lireCorrectionIa(client, MESSAGE);
  assert.equal(r.issue, 'ok');
  if (r.issue === 'ok') assert.equal(r.correction.societe, 'Institut Beauté Lumière');
  const muet = { messages: { create: async () => { throw new Error('coupé'); } } };
  assert.equal((await lireCorrectionIa(muet, MESSAGE)).issue, 'echec');
});

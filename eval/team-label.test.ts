import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { codeBlocks, familyOfFile, labelReply, labelThread, loadTemplates, ngrams, parseTemplate } from './team-label.ts';

const templates = loadTemplates('templates');

// Reprend le premier bloc d'un modèle réel en remplissant les variables par des valeurs fictives.
function fill(file: string, index = 0): string {
  const md = parseFile(file);
  return codeBlocks(md)[index].replace(/\{[^}]*\}/g, 'Exemple');
}
function parseFile(file: string): string {
  return readFileSync(`templates/${file}`, 'utf8');
}

test('familles : seuls les modèles client sont étiquetés', () => {
  assert.equal(familyOfFile('client-colisee-en-attente.fr.md'), 'colisee-en-attente');
  assert.equal(familyOfFile('client-erreur-produit-resolution.fr.md'), 'erreur-produit');
  assert.equal(familyOfFile('futurlog-ticket-reclamation.md'), null);
  const families = new Set(templates.map((t) => t.family));
  assert.deepEqual([...families].sort(), ['colisee-en-attente', 'erreur-produit', 'livre-non-recu', 'reclamation-en-cours', 'retractation']);
  assert.ok(templates.every((t) => t.source.startsWith('client-')));
});

test('n-grammes : accents, casse et variables ignorés', () => {
  assert.deepEqual([...ngrams('Bonjour {prenom}, ÉCOUTEZ bien ceci')], ['ecoutez bien ceci']);
  assert.equal(ngrams('deux mots').size, 0);
});

test('un modèle rempli est reconnu, avec formules de politesse changées', () => {
  assert.equal(labelReply(fill('client-retractation-retour.fr.md'), templates), 'retractation');
  assert.equal(labelReply(fill('client-colisee-en-attente.fr.md'), templates), 'colisee-en-attente');
  assert.equal(labelReply(fill('client-reclamation-en-cours.fr.md'), templates), 'reclamation-en-cours');
  assert.equal(labelReply(fill('client-livre-non-recu-numero.fr.md'), templates), 'livre-non-recu');
  assert.equal(labelReply(fill('client-erreur-produit-justificatifs.fr.md'), templates), 'erreur-produit');
  // Citation d'historique ajoutée autour du modèle : le recouvrement du modèle reste élevé.
  const quoted = `Salut,\n${fill('client-retractation-retour.fr.md')}\n> message cité du client fictif Paul Exemple`;
  assert.equal(labelReply(quoted, templates), 'retractation');
});

test('réponse libre et texte sans rapport : reponse_libre', () => {
  assert.equal(labelReply('Bonjour, votre colis est parti hier avec un autre transporteur, bonne journée.', templates), 'reponse_libre');
  assert.equal(labelReply('', templates), 'reponse_libre');
});

test('seuil : une réponse qui ne reprend que le début du modèle est refusée au seuil 0,9', () => {
  const full = fill('client-colisee-en-attente.fr.md');
  const half = full.slice(0, Math.floor(full.length / 3));
  assert.equal(labelReply(full, templates, 0.9), 'colisee-en-attente');
  assert.equal(labelReply(half, templates, 0.9), 'reponse_libre');
});

test('fil : première famille reconnue, réponse libre, aucune réponse, libellés Gmail', () => {
  const free = 'Merci, nous regardons cela et revenons vers vous demain matin sans faute.';
  const t1 = labelThread({ teamReplies: [free, fill('client-retractation-retour.fr.md')], labels: ['Futurlog', 'Autre'] }, templates);
  assert.equal(t1.label, 'retractation');
  assert.deepEqual(t1.replyLabels, ['reponse_libre', 'retractation']);
  assert.deepEqual(t1.gmailHints, ['futurlog']);
  assert.equal(labelThread({ teamReplies: [free], labels: [] }, templates).label, 'reponse_libre');
  const none = labelThread({ teamReplies: [], labels: ['COLIS À PROBLEME'] }, templates);
  assert.equal(none.label, 'aucune_reponse');
  assert.deepEqual(none.gmailHints, ['colis a probleme']);
});

test('modèle sans bloc de code : ignoré', () => {
  assert.deepEqual(parseTemplate('client-retractation-retour.fr.md', '# Titre\nrien'), []);
});

// CHOIX-CLIENTE-1225 : règle pure. Mutants visés : négation ignorée, question oubliée, deux solutions nommées, article deviné entre deux.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROPOSITION_CHOIX, articleNomme, choixDeLaCliente, choixPropose, souhaitDeLaCliente } from './choix-cliente.ts';

const LIGNES = [
  { titre: 'Noemi - Innovate Cysteamine Lash Lift - Step 1x2 - Duo Pack', sku: 'NOEMDUO1', quantite: 1 },
  { titre: 'Noemi - Innovate Cysteamine Lash Lift - Step 2x2 - Duo Pack', sku: 'NOEMDUO2', quantite: 1 },
  { titre: 'Brow.X Pro - Patchs Yeux en Silicone Réutilisables', sku: 'BXPATCH', quantite: 2 },
];
describe('choix de la cliente : renvoi ou remboursement', () => {
  it('la proposition du service est reconnue comme telle, un message sans question ou à une seule solution non', () => {
    assert.equal(choixPropose(`Bonjour,\n\nMerci pour votre photo.\n\n${PROPOSITION_CHOIX}`), true);
    assert.equal(choixPropose('Préférez-vous un renvoi du produit ou un remboursement ?'), true, 'question de l\'équipe');
    for (const x of [null, 'Nous étudions votre demande de remboursement.', 'Souhaitez-vous un remboursement ?']) assert.equal(choixPropose(x), false);
  });
  it('réponse claire : le choix ; négation, question, deux solutions, attente ou reproche : une personne', () => {
    const c = (t: string) => choixDeLaCliente(PROPOSITION_CHOIX, t);
    for (const t of ['Le renvoi s\'il vous plaît, merci', 'Je préfère que vous me renvoyiez... le renvoi du produit : patchs yeux', 'Un remplacement svp']) assert.equal(c(t), 'renvoi', t);
    for (const t of ['Le remboursement merci', 'Je préfère être remboursée des patchs', 'El reembolso por favor']) assert.equal(c(t), 'remboursement', t);
    for (const t of ['Je ne veux pas de remboursement', 'Le renvoi ou le remboursement, comme vous voulez', 'Le remboursement est sous combien de temps ?', 'Toujours aucun remboursement', 'Merci beaucoup']) assert.equal(c(t), null, t);
    assert.equal(choixDeLaCliente('Nous vérifions votre demande.', 'Le remboursement merci'), null, 'rien n\'a été proposé');
  });
  it('souhait dit dès le premier message', () => {
    assert.equal(souhaitDeLaCliente('Il manque un article. Pouvez-vous me renvoyer les patchs ?'), 'renvoi');
    assert.equal(souhaitDeLaCliente('Je souhaite un remboursement.'), 'remboursement');
    for (const t of ['Il manque un article.', 'Merci de me renvoyer l\'article manquant ou d\'effectuer le remboursement', 'Je ne souhaite pas de remboursement']) assert.equal(souhaitDeLaCliente(t), null, t);
  });
  it('article nommé : un mot qui n\'est que dans ce titre ; deux articles possibles ou aucun : jamais deviné', () => {
    assert.equal(articleNomme(LIGNES, 'il manque les patchs yeux'), 2);
    assert.equal(articleNomme(LIGNES, 'il manque le duo pack Noemi'), null);
    assert.equal(articleNomme(LIGNES, 'il manque un produit'), null);
    assert.equal(articleNomme(LIGNES.slice(0, 1), 'peu importe'), 0);
    assert.equal(articleNomme(null, 'patchs'), null);
  });
});

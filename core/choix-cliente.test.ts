// CHOIX-CLIENTE-1225 : règle pure. Mutants visés : négation ignorée, question oubliée, deux solutions nommées, article deviné entre deux.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROPOSITION_CHOIX, articleNomme, attenteChoisie, choixDeLaCliente, choixSeul, choixDeReexpedition, choixPropose, souhaitDeLaCliente } from './choix-cliente.ts';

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

describe('CHOIX-REEXPEDITION-1229 (947) : colis revenu, la cliente choisit', () => {
  const EQUIPE = 'Votre commande nous a bien été retournée à l\'entrepôt. Nous pouvons tout à fait vous la renvoyer. Merci de nous indiquer l\'option souhaitée : • Envoi en point relais : 5,99 € • Envoi à domicile : 7,99 €';
  const T181 = 'Deux solutions sont possibles : une réexpédition, à régler d’avance : 5,99 € en point relais Mondial Relay ou 7,99 € à domicile ; un remboursement de vos produits. Merci de nous indiquer l’option choisie.';
  it('une seule option nommée : son choix', () => {
    for (const propose of [EQUIPE, T181]) {
      assert.equal(choixDeReexpedition(propose, 'Bonjour, je souhaite une livraison à domicile. 12 rue des Lilas. Je vous remercie.'), 'domicile');
      assert.equal(choixDeReexpedition(propose, 'En point relais s\'il vous plaît, merci'), 'relais');
    }
    assert.equal(choixDeReexpedition(T181, 'Je préfère le remboursement, merci.'), 'remboursement');
  });
  it('rien de proposé, deux options, une question ou un doute : une personne lit', () => {
    for (const [n, t] of [
      [null, 'À domicile, merci'], ['Nous vérifions votre demande.', 'À domicile, merci'], ['Votre colis vous attend au point relais.', 'Livraison à domicile, merci'],
      [EQUIPE, 'À domicile ou en point relais, comme vous voulez'], [EQUIPE, 'Est-ce possible à domicile sans frais ?'], [EQUIPE, 'Je ne veux pas payer pour une livraison à domicile'],
      [EQUIPE, 'Merci pour votre réponse, bonne journée'],
    ] as const) assert.equal(choixDeReexpedition(n, t), null, t);
  });
});

describe('CHOIX-ATTENTE-1230 (986) : produit en rupture, elle choisit d\'attendre', () => {
  const EQUIPE = 'Le Gel Exemple est actuellement en rupture de stock. Vous pouvez choisir la solution qui vous convient le mieux : Attendre le réassort du Gel Exemple. Être remboursée du Gel Exemple et recevoir le reste. Opter pour une autre gamme. Il vous suffit de répondre à cet e-mail en nous indiquant votre choix.';
  it('elle attend le réassort : son choix', () => {
    for (const t of ['Bonjour J’attends le réassort du gel', 'Je préfère attendre, merci.', 'Je vais patienter jusqu\'au réassort. Bonne journée', 'J’attends le réassort Envoyé à partir de Outlook pour iOS<https://exemple.fr/x?a=1>'.replace('?a=1', '')]) assert.equal(attenteChoisie(EQUIPE, t), true, t);
  });
  it('rien de proposé, autre solution, question, délai ou reproche : une personne lit', () => {
    for (const [n, t] of [
      [null, 'J\'attends le réassort'], ['Votre commande est en préparation.', 'J\'attends le réassort'], ['Il faut attendre le réassort de ce produit.', 'Je préfère attendre'],
      [EQUIPE, 'J\'attends votre réponse'], [EQUIPE, 'J\'attends le remboursement'], [EQUIPE, 'J\'attends le réassort depuis trois semaines'], [EQUIPE, 'Je ne veux pas attendre le réassort'],
      [EQUIPE, 'Je préfère attendre, vous l\'aurez quand ?'], [EQUIPE, 'Plutôt que d\'attendre le réassort je préfère opter pour l\'autre gamme'], [EQUIPE, 'Merci, bonne journée'],
    ] as const) assert.equal(attenteChoisie(n, t), false, t);
  });
});

// CHOIX-SEUL-1231 (demande 926)
describe('elle ne dit que son choix : accusé à texte fixe', () => {
  const N = 'Pourriez-vous nous indiquer si vous souhaitez le renvoi des produits manquants ou bien leur remboursement ?';
  it('le choix, avec au plus sa raison', () => {
    assert.equal(choixSeul(N, 'Plutôt un remboursement si possible, j\'ai trouvé les produits dans une autre boutique'), 'remboursement');
    assert.equal(choixSeul(N, 'Bonjour, le renvoi du shampoing, merci'), 'renvoi');
  });
  it('une autre demande, une question, un doute, rien de proposé : l\'IA rédige, comme avant', () => {
    for (const t of ['Le remboursement, et je voudrais aussi la facture', 'Un remboursement, sous quel délai', 'Le remboursement ?', 'Le renvoi à une autre adresse, 3 rue des Lilas', 'Pas de remboursement', 'Le renvoi ou le remboursement']) {
      assert.equal(choixSeul(N, t), null, t);
    }
    assert.equal(choixSeul('Nous vérifions votre demande.', 'Un remboursement'), null);
  });
});

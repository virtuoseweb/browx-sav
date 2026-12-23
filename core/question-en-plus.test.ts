import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { questionHorsT7 } from './question-en-plus.ts';

describe('QUESTION-EN-PLUS-1223 : question à laquelle l\'attestation (T7) ne répond pas', () => {
  for (const t of [
    // Demande 861, réécrite : coupures de ligne d'un e-mail en texte brut.
    'Bonjour. Ma commande est affichée livrée alors que je ne l’ai pas reçue. J’ai besoin des\nproduits et j’aimerais refaire une commande. Je voulais savoir,\nsi je fais une nouvelle commande, celle qui ne m’a pas été livrée\npourrait être remboursée ou j’aurais des produits en double?',
    'Bonjour, colis indiqué livré, rien reçu. J’ai déjà fait une réclamation, à ce jour sans réponse.',
    'Je n’ai rien reçu, une enquête est déjà en cours chez le transporteur.',
    'Colis non reçu. Où est mon colis, et puis-je recommander en attendant ?',
    'Colis non reçu. Pouvez-vous me transmettre une preuve de prise en charge ?',
    'Je n’ai rien reçu. Vos formations sont-elles ouvertes en janvier ?',
  ]) it(`à l'équipe : ${t.slice(0, 60).replace(/\n/g, ' ')}`, () => assert.equal(questionHorsT7(t), true));

  for (const t of [
    'Bonjour, ma commande est indiquée livrée mais je n’ai rien reçu.',
    'Pourriez-vous me dire où est mon colis svp ?',
    'Pouvez-vous me donner rapidement des informations concernant la livraison et me dire où se trouve ma commande ?',
    'Pourriez-vous me dire si vous avez des informations à ce sujet ?',
    'Bonjour où est le soi-disant colis livré ?',
    'J’ai toujours rien reçu, est-ce normal ?',
    'Je souhaiterais savoir s’il y a du retard sur les commandes ?',
    'Que dois-je faire ? Pouvez-vous m’aider ?',
    'Pouvez-vous me rembourser ou me renvoyer mes produits ?',
    'Serait-il possible d’envisager une réexpédition rapide ?',
    'Pouvez-vous ouvrir une réclamation ?',
    'Le suivi est ici : https://exemple.test/suivi?colis=1 et je n’ai rien.',
    'Je fais une réclamation car je n’ai rien reçu.',
  ]) it(`T7 suffit : ${t.slice(0, 60)}`, () => assert.equal(questionHorsT7(t), false));
});

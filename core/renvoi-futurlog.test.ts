// RENVOI-FUTURLOG-1219 : issue lue dans les messages de Futurlog (formulations fermées), puis lignes du renvoi. Textes fictifs, inspirés des formulations relevées.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { issueAvant, issueDuMessage } from './renvoi-futurlog.ts';

describe('issue d\'un message de Futurlog', () => {
  it('renvoi conseillé ou proposé', () => {
    for (const t of [
      'Bonjour, Je vous conseil de faire une commande de renvoi, je vais regarder ce qui s\'est passé.',
      'Bonjour, Le colis est en retour expéditeur, nous vous conseillons d\'envoyer une commande de renvoi.',
      'Je n\'ai pas eu de retour. Souhaitez vous réaliser une commande de renvoi.',
      'Je vais voir avec UPS. Je vous laisse faire une commande de renvoi.',
    ]) assert.equal(issueDuMessage(t), 'renvoi_conseille', t);
  });
  it('perte validée par le transporteur', () => {
    assert.equal(issueDuMessage('Bonjour, Le litige a été validé par notre partenaire. Le remboursement est en cours.'), 'perte_validee');
  });
  it('rien : réclamation ouverte, demande du n° de renvoi, stock vérifié, négation', () => {
    for (const t of [
      'Je vais ouvrir une réclamation pour perte auprès de notre partenaire transport.',
      'Pourriez-vous m\'envoyer le numéro de la commande de renvoi du produit manquant svp',
      'Nous vérifions les stocks et vous tenons informé pour la prise en charge de la commande de renvoi.',
      'Inutile de faire une commande de renvoi, le colis est reparti.',
      'Pas besoin de passer une commande de renvoi.',
    ]) assert.equal(issueDuMessage(t), null, t);
  });
});

describe('issue du ticket à une date', () => {
  const m = (jour: number, auteur: 'futurlog' | 'marchand', texte: string) => ({ le: new Date(`2026-12-${String(jour).padStart(2, '0')}T10:00:00Z`), auteur, texte });
  const fil = [m(8, 'futurlog', 'Je fais la demande auprès de notre partenaire.'), m(15, 'futurlog', 'Souhaitez vous réaliser une commande de renvoi.'), m(16, 'marchand', 'Merci de faire une commande de renvoi')];
  it('seulement les messages de Futurlog écrits avant la date', () => {
    assert.equal(issueAvant(fil, new Date('2026-12-14T00:00:00Z')), null);
    assert.equal(issueAvant(fil, new Date('2026-12-16T00:00:00Z')), 'renvoi_conseille');
    assert.equal(issueAvant([fil[2]!], new Date('2026-12-20T00:00:00Z')), null, 'le marchand ne compte jamais');
  });
});

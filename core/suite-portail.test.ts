// SUITE-PORTAIL-1223 : tri en code de ce que Futurlog écrit sur un ticket. Textes synthétiques, sur les tournures relevées au portail (anonymisées) le 2026-12-23.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ditUneNouvelle, nouvellesDuTicket, sansSignatureFuturlog, sorteReponseFuturlog, ditRecu, nouvelleDite } from './suite-portail.ts';

const SIGNE = '\nBien cordialement,\nEquipe Supply Chain et Support Client\n9h00 – 12h30 | 13h30 – 17h\nT. 0100000000';
const NUM = '#19541';
const sorte = (t: string, nonRecu = false) => sorteReponseFuturlog(`Bonjour,\n${t}${SIGNE}`, NUM, nonRecu);

describe('SUITE-PORTAIL-1223 : « ok on regarde » n\'est pas une réponse', () => {
  for (const t of ['Je fais la demande auprès de notre partenaire et reviens vers vous dès que possible.', 'je transmets à l\'entrepot.', 'Je relance MRE sur le sujet.', 'Je leur transmets.',
    'L\'enquete est en cours du coté de UPS nous vous tenons informé de leur retour.', 'je vais voir avec l\'entrepot, je reviens vers vous.', 'Demande faite à Colissimo.',
    'J\'ai relancé UPS afin qu\'il assure la livraison le plus rapidement possible.', 'nous ne pouvons pas encore vous confirmer la livraison de ce colis.', 'Noté',
    'Commande expédiée hier nous verifions si la livraison se fait aujourd\'hui', 'Pas de problème, merci pour votre retour. Je vous souhaite une agréable journée.'])
    it(t, () => assert.equal(sorte(t), 'accuse'));
  it('ticket réuni à un autre', () => assert.equal(sorteReponseFuturlog('Fusionné dans #113000 19541 - Ou est le colis. Ce ticket est maintenant clos.', NUM), 'accuse'));
  it('rien que la signature', () => assert.equal(sorteReponseFuturlog(SIGNE, NUM), 'vide'));
});

describe('SUITE-PORTAIL-1223 : une vraie nouvelle du colis', () => {
  for (const t of ['Malheureusement Chronopost sont passés trop tard à l\'entrepot vendredi le colis sera expédiée aujourd\'hui.', 'Le colis a été déposé en point relais aujourd\'hui. Bonne journée',
    'Le colis a été retourné chez nous à Paris, nous le renvoyons.', 'le colis est en cours de livraison.', 'La commande 19541 a été livrée dans les temps.', 'elle a été terminée samedi elle part bien ce soir',
    'Le colis de votre cliente n\'a pas été récupéré au point relais dans les délais.', 'Le colis est bloqué en dédouanement depuis le 09/12.', 'Je demande une relivraison du colis au point relais.'])
    it(t, () => assert.equal(sorte(t), 'nouvelle'));
  it('le renvoi de la commande du ticket', () => assert.equal(sorte('La commande 19541BISBIS est en cours de livraison.'), 'nouvelle'));
  it('« livré » à une cliente qui dit ne rien avoir reçu : une personne répond', () => assert.equal(sorte('La commande est livrée.', true), 'equipe'));
});

describe('SUITE-PORTAIL-1223 : jamais dit à la cliente sans une personne', () => {
  for (const t of ['Le colis a été retrouvé, est-ce que vous voulez que nous le renvoyions ?', 'merci de me donner la commande de renvoi', 'Le colis est en retour expéditeur, nous vous conseillons d\'envoyer une commande de renvoi.',
    // Relecture du 2026-12-23 : signature coupée trop tôt, nouvelle niée, colis remis à quelqu'un d'autre.
    'Bloqué en agence. Le transporteur est responsable du colis perdu.', 'Bloqué en agence. Une personne chargée du dossier est absente, souhaitez-vous le renvoyer ?', 'Le colis n\'a pas été retrouvé.',
    'Le colis a été livré à une mauvaise adresse.', 'Le colis a été livré chez un autre client par erreur.', 'Le colis est introuvable, il n\'est plus localisé.', 'Le colis n\'est plus localisé en agence.',
    // Deuxième relecture : nouvelle supposée, renvoi d'une autre commande.
    'Le colis devrait être livré demain.', 'Le colis aurait été livré ce matin.', 'Le colis semble avoir été livré.', 'La commande 19666BISBIS est en cours de livraison.', 'La commande 19666BIS2 est en cours de livraison.',
    'La commande est bien annulée.', 'Mondial Relay ne reconnait pas la contestation de livraison.', 'Le colis est perdu.', 'La commande 19666 a été livrée.', 'J\'attends vos instructions.'])
    it(t, () => assert.equal(sorte(t), 'equipe'));
  for (const t of ['Le litige a été validé par notre partenaire. Le remboursement est en cours et l\'avoir apparaîtra sur la facture du mois en cours.', 'le colis a été retourné, nous vous avons remboursé les frais de transport.',
    'Vous êtes déjà remboursée'])
    it(t, () => assert.equal(sorte(t), 'interne'));
});

describe('SUITE-PORTAIL-1223 : nouvelles d\'un ticket', () => {
  const m = (id: string, h: number, texte: string) => ({ id, le: new Date(Date.UTC(2026, 11, 23, h)), texte: `${texte}${SIGNE}` });
  it('accusé puis nouvelle : la nouvelle seule, sans signature, sous sa clé', () => {
    assert.deepEqual(nouvellesDuTicket([m('2', 15, 'Le colis est en cours de livraison.'), m('1', 12, 'Je relance UPS.')], NUM), { cle: '2', le: new Date(Date.UTC(2026, 11, 23, 15)), texte: 'Le colis est en cours de livraison.' });
  });
  it('nouvelle puis « je vous tiens au courant » : même clé, une seule suite', () => {
    const n = nouvellesDuTicket([m('1', 12, 'Le colis est en cours de livraison.'), m('2', 15, 'Je vous tiens au courant.')], NUM);
    assert.equal(typeof n === 'string' ? n : n.cle, '1');
  });
  it('nouvelle puis question à l\'équipe ou argent : rien', () => {
    assert.equal(nouvellesDuTicket([m('1', 12, 'Le colis a été retrouvé.'), m('2', 15, 'Souhaitez-vous que nous le renvoyions ?')], NUM), 'equipe');
    assert.equal(nouvellesDuTicket([m('1', 12, 'Le colis a été retrouvé.'), m('2', 15, 'Le remboursement est sur votre facture.')], NUM), 'interne');
  });
  it('aucun message, ou accusé seul', () => {
    assert.equal(nouvellesDuTicket([], NUM), 'vide');
    assert.equal(nouvellesDuTicket([m('1', 12, 'Je fais la demande.')], NUM), 'accuse');
  });
  it('la signature ne compte jamais (« Support Client », « Account Manager »)', () => assert.equal(sansSignatureFuturlog(`Je transmets.${SIGNE}`), 'Je transmets.'));
});

describe('SUITE-PORTAIL-1223 : la suite écrite dit la nouvelle, sinon elle ne part pas', () => {
  for (const [t, dit] of [
    ['Nous comprenons votre attente. Notre logisticien nous indique que votre colis a été déposé en point relais.', true],
    ['Notre logisticien nous indique que votre commande se trouve en entrepôt et qu\'elle va partir.', true],
    ['Notre logisticien nous indique que le colis va poursuivre son chemin.', true],
    ['Notre logisticien nous indique des éléments sur votre commande, que nous prenons en compte.', false],
    ['Nous vérifions l\'avancement de votre commande pour vous donner la situation de votre colis.', false],
    ['Nous comprenons que votre colis n\'est toujours pas livré. Nous vérifions la suite donnée à ce dossier.', false],
  ] as const) it(`${dit ? 'dite' : 'non dite'} : ${t}`, () => assert.equal(ditUneNouvelle(t), dit));
});

describe('UNE-REPONSE-PAR-DEMANDE-1229', () => {
  it('colis dit reçu : la nouvelle de sa livraison est dépassée', () => {
    for (const t of ['J\'ai une question sur ma commande, bien reçue hier.', 'J\'ai reçu mon colis ce matin.', 'Mon colis est bien arrivé, merci.', 'J\'ai enfin reçu ma commande.']) assert.equal(ditRecu(t), true, t);
    for (const t of ['J\'ai bien reçu votre message, où est mon colis ?', 'Je n\'ai pas reçu mon colis.', 'Je n\'ai pas encore bien reçu ma commande.', 'Je n\'ai rien reçu.', 'Où est mon colis ?']) assert.equal(ditRecu(t), false, t);
  });
  it('un retour demandé doit être dit', () => {
    assert.equal(nouvelleDite('Notre logisticien nous indique que votre commande est colisée et qu\'il demande son retour.', 'Commande colisée, je demande le retour.'), true);
    assert.equal(nouvelleDite('Notre logisticien nous indique que votre commande est colisée.', 'Commande colisée, je demande le retour.'), false);
    assert.equal(nouvelleDite('Notre logisticien nous indique que votre colis a été retrouvé.', 'Le colis a été retrouvé.'), true);
  });
});

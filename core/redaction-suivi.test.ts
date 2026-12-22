// Voie C, suivi et livraison (SUIVI-REPONSE-IA-1222, NUMERO-CONNU-1222, REMBOURSEMENT-ANNONCE-1222) : fonctions pures de core/redaction.ts.
// Données synthétiques seulement ; la reprise part du vrai router() (core/banc-redaction.ts), les champs visés sont ensuite posés un à un.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commandeReprise, NUMERO } from './banc-reprise.ts';
import { reprise } from './banc-redaction.ts';
import { commandeConnue, numeroDemande, paragrapheSuivi, remboursementAnnonce, sansEtatDuColis, suiviJoignable } from './redaction.ts';
import type { AutreCommande, CommandeLue, Entree, FaitsReprise } from './route/types.ts';

const LIEN = 'https://www.laposte.fr/outils/suivre-vos-envois?code=6A12345678901';
const colisSuivi = [{ numeroSuivi: '6A12345678901', url: LIEN }];
const base = reprise();
const faits = (p: Partial<FaitsReprise> = {}): FaitsReprise => ({
  ...base.sortie.diagnostic.reprise!, intention: 'suivi_colis', numeroRetenu: NUMERO, identiteConfirmee: true, numeroFaible: false, ...p,
});
const entreeAvec = (c: Partial<CommandeLue> = {}): Entree => ({ ...base.entree, commandes: { [NUMERO]: commandeReprise({ colisSuivi, ...c }) } });

describe('suiviJoignable', () => {
  it('suivi_colis et point_relais, commande ancrée, lien conforme : vrai', () => {
    for (const intention of ['suivi_colis', 'point_relais'] as const) assert.equal(suiviJoignable(entreeAvec(), faits({ intention })), true, intention);
  });
  it('en seconde demande aussi ; autre intention sans seconde demande de suivi : faux', () => {
    for (const d of ['suivi_colis', 'point_relais']) assert.equal(suiviJoignable(entreeAvec(), faits({ intention: 'facture' }), d), true, d);
    assert.equal(suiviJoignable(entreeAvec(), faits({ intention: 'facture' })), false);
    assert.equal(suiviJoignable(entreeAvec(), faits({ intention: 'facture' }), 'autre_sav'), false);
  });
  it('sans lien conforme : faux (aucun colis suivi, lien absent, hôte hors liste)', () => {
    assert.equal(suiviJoignable(entreeAvec({ colisSuivi: [] }), faits()), false);
    assert.equal(suiviJoignable(entreeAvec({ colisSuivi: [{ numeroSuivi: '6A12345678901', url: null }] }), faits()), false);
    assert.equal(suiviJoignable(entreeAvec({ colisSuivi: [{ numeroSuivi: '6A12345678901', url: 'https://suivi.example.test/6A12345678901' }] }), faits()), false);
  });
  it('commande non ancrée : faux (n° faible, identité non confirmée, aucun n°), commande absente aussi', () => {
    assert.equal(suiviJoignable(entreeAvec(), faits({ numeroFaible: true })), false);
    assert.equal(suiviJoignable(entreeAvec(), faits({ identiteConfirmee: false })), false);
    assert.equal(suiviJoignable(entreeAvec(), faits({ identiteConfirmee: null })), false);
    assert.equal(suiviJoignable(entreeAvec(), faits({ numeroRetenu: null })), false);
    assert.equal(suiviJoignable({ ...base.entree, commandes: {} }, faits()), false);
  });
  it('commande annulée (6) ou état que rien ne sait dire : faux', () => {
    assert.equal(suiviJoignable(entreeAvec({ etat: 6, etatsColis: [40] }), faits()), false);
    assert.equal(suiviJoignable(entreeAvec({ etat: 30, etatsColis: [30] }), faits()), false);
  });
});

describe('paragrapheSuivi', () => {
  it('en route (40, 55, 60) : acheminement et lien', () => {
    assert.equal(paragrapheSuivi([40, 55, 60], LIEN), `Votre colis est en cours d’acheminement. Vous pouvez suivre son évolution ici : ${LIEN}`);
  });
  it('point relais (70)', () => {
    assert.equal(paragrapheSuivi([70, 70], LIEN), `Votre colis est disponible dans votre point relais. Vous pouvez consulter les informations de retrait ici : ${LIEN}`);
  });
  it('livré (90), avec l\'invitation à répondre', () => {
    assert.equal(paragrapheSuivi([90, 90], LIEN), `Votre colis est indiqué comme livré par le transporteur. Vous pouvez consulter le détail de la livraison ici : ${LIEN}\n\nSi vous ne l’avez pas, répondez simplement à ce message.`);
  });
  it('mixte : le lien seul, sans état', () => {
    for (const etats of [[40, 40, 70], [70, 70, 90], [40, 40, 90]]) assert.equal(paragrapheSuivi(etats, LIEN), `Vous pouvez suivre votre commande ici : ${LIEN}`, String(etats));
  });
  it('rien à dire : préparation, annulée, aucun colis, aucun état', () => {
    assert.equal(paragrapheSuivi([30, 30], LIEN), null);
    assert.equal(paragrapheSuivi([40, 40, 35], LIEN), null, 'un colis encore à l\'entrepôt');
    assert.equal(paragrapheSuivi([6, 40], LIEN), null, 'commande annulée');
    assert.equal(paragrapheSuivi([40], LIEN), null, 'aucun colis');
    assert.equal(paragrapheSuivi([], LIEN), null);
  });
});

describe('sansEtatDuColis', () => {
  const SALUT = 'Bonjour {prenom},';
  it('retire les phrases d\'état et « nous vérifions le suivi », garde le reste', () => {
    const g = `${SALUT}\n\nNous comprenons votre attente. Votre commande a été expédiée. Nous vérifions le suivi auprès du transporteur. Nous restons à votre écoute.`;
    assert.equal(sansEtatDuColis(g), `${SALUT}\n\nNous comprenons votre attente. Nous restons à votre écoute.`);
    assert.equal(sansEtatDuColis(`${SALUT}\n\nVotre colis a été livré.\n\nMerci pour votre patience.`), `${SALUT}\n\nMerci pour votre patience.`, 'pas de blanc triple');
  });
  it('retire les autres formes de « nous regardons où en est votre colis »', () => {
    for (const ph of ['Nous vérifions l\'acheminement de votre colis.', 'Nous vérifions auprès du transporteur.', 'Nous suivons votre colis de près.', 'Nous vérifions où en est votre livraison.', 'Nous regardons l\'état de votre livraison.'])
      assert.equal(sansEtatDuColis(`${SALUT}\n\n${ph} Merci pour votre patience.`), `${SALUT}\n\nMerci pour votre patience.`, ph);
  });
  it('garde la réponse à une autre demande qui parle de livraison ou de colis', () => {
    for (const ph of ['Nous vérifions votre demande de modification de livraison.', 'Nous vérifions que votre colis est complet.', 'Nous étudions votre demande de remplacement du colis.']) {
      const g = `${SALUT}\n\n${ph}`;
      assert.equal(sansEtatDuColis(g), g, ph);
    }
  });
  it('garde les questions, même sur le suivi ou l\'état', () => {
    const g = `${SALUT}\n\nAvez-vous consulté le suivi de votre colis ? Votre colis a-t-il été livré chez un voisin ?`;
    assert.equal(sansEtatDuColis(g), g);
  });
});

describe('commandeConnue', () => {
  const recu = '2026-11-10T09:00:00+01:00';
  const autre = (p: Partial<AutreCommande> = {}): AutreCommande => ({ numero: '#15400', etat: 40, colise: false, creeeLe: '2026-11-05T09:00:00+01:00', ...p } as AutreCommande);
  const entree = (autres: AutreCommande[], p: Partial<Entree> = {}): Entree => ({ ...base.entree, messages: [{ texte: 'Où est ma commande ?', recuLe: recu }], autresCommandes: autres, ...p });
  const f = (p: Partial<FaitsReprise> = {}): FaitsReprise => ({ ...base.sortie.diagnostic.reprise!, numeroRetenu: null, numerosStricts: 0, numerosNonAncres: 0, ...p });
  it('une seule commande antérieure au message : vrai', () => {
    assert.equal(commandeConnue(entree([autre()]), f()), true);
    assert.equal(commandeConnue(entree([autre(), autre({ numero: '#15401', etat: 6 })]), f()), true, 'une annulée ne compte pas');
    assert.equal(commandeConnue(entree([autre(), autre({ numero: '#15402', creeeLe: '2026-11-11T09:00:00+01:00' })]), f()), true, 'passée après le message : ignorée');
  });
  it('zéro ou deux : faux', () => {
    assert.equal(commandeConnue(entree([]), f()), false);
    assert.equal(commandeConnue(entree([autre(), autre({ numero: '#15401' })]), f()), false);
  });
  it('seule commande annulée, sans numéro, sans date, ou passée après le message : faux', () => {
    assert.equal(commandeConnue(entree([autre({ etat: 6 })]), f()), false);
    assert.equal(commandeConnue(entree([autre({ numero: null })]), f()), false);
    assert.equal(commandeConnue(entree([autre({ creeeLe: null })]), f()), false);
    assert.equal(commandeConnue(entree([autre({ creeeLe: '2026-11-11T09:00:00+01:00' })]), f()), false);
  });
  it('historique non lu, numéro déjà cité ou retenu : faux', () => {
    assert.equal(commandeConnue(entree([autre()], { historiqueLu: false }), f()), false);
    assert.equal(commandeConnue(entree([autre()]), f({ numeroRetenu: NUMERO })), false);
    assert.equal(commandeConnue(entree([autre()]), f({ numerosStricts: 1 })), false);
    assert.equal(commandeConnue(entree([autre()]), f({ numerosNonAncres: 1 })), false);
  });
});

describe('remboursementAnnonce', () => {
  const equipe = (t: string): string => `Équipe : ${t}`;
  const cliente = (t: string): string => `Cliente : ${t}`;
  const fil = (...m: string[]): string => m.join('\n\n');
  const FERME = 'Nous procédons au remboursement de votre commande.';
  const CONDITION = 'Si le colis revient, nous procédons au remboursement de votre commande.';
  it('annonce ferme de l\'équipe : vrai', () => {
    assert.equal(remboursementAnnonce(fil(cliente('Où en est mon colis ?'), equipe(FERME))), true);
    assert.equal(remboursementAnnonce(equipe('Votre remboursement est en cours.')), true);
  });
  it('annonce conditionnelle, niée ou partielle : faux', () => {
    assert.equal(remboursementAnnonce(equipe(CONDITION)), false);
    assert.equal(remboursementAnnonce(equipe('Nous ne procédons pas au remboursement de votre commande.')), false);
    assert.equal(remboursementAnnonce(equipe('Nous procédons au remboursement partiel de votre commande.')), false);
  });
  it('la dernière parole de l\'équipe sur le remboursement l\'emporte, dans les deux sens', () => {
    assert.equal(remboursementAnnonce(fil(equipe(FERME), cliente('Merci'), equipe(CONDITION))), false);
    assert.equal(remboursementAnnonce(fil(equipe(CONDITION), cliente('Il est revenu'), equipe(FERME))), true);
    assert.equal(remboursementAnnonce(fil(equipe(FERME), equipe('Bonne journée à vous.'))), true, 'un message sans remboursement ne retire rien');
  });
  it('absence d\'échanges, d\'annonce ou de parole de l\'équipe : faux', () => {
    assert.equal(remboursementAnnonce(undefined), false);
    assert.equal(remboursementAnnonce(''), false);
    assert.equal(remboursementAnnonce(equipe('Bonne journée à vous.')), false);
    assert.equal(remboursementAnnonce(cliente(FERME)), false, 'la cliente ne l\'annonce pas pour nous');
  });
});

describe('numeroDemande', () => {
  it('formes qui demandent le numéro', () => {
    for (const t of [
      'Pouvez-vous nous indiquer votre numéro de commande ?', 'Merci de nous envoyer le n° de votre commande.', 'Quelle est la référence de la commande ?',
      'Votre numéro de commande nous serait utile.', 'Merci de préciser les numéros des commandes concernées.', 'Indiquez le no de commande.',
    ]) assert.equal(numeroDemande(t), true, t);
  });
  it('formes voisines qui ne le demandent pas', () => {
    for (const t of [
      'Votre commande est bien prise en compte.', 'Votre numéro de suivi figure ci-dessous.', 'Merci pour votre commande.',
      'La référence du produit est dans votre commande.', 'Nous vous appelons au numéro indiqué.',
      'Votre commande n° {commande} est bien prise en compte.', 'Nous avons retrouvé la commande n° {commande}.',
      'Nous avons bien votre numéro de commande.', 'Nous avons bien noté la référence de votre commande.', 'Inutile de nous redonner votre numéro de commande.',
      'Vous n\'avez pas besoin de nous renvoyer le numéro de commande.',
    ]) assert.equal(numeroDemande(t), false, t);
  });
  it('dire ce que nous avons n\'excuse pas une demande du numéro, dans la phrase ou à côté', () => {
    for (const t of [
      'Nous avons bien votre message, mais il nous manque votre numéro de commande.', 'Nous avons besoin de votre numéro de commande.',
      'Nous avons bien votre numéro de téléphone. Quel est votre numéro de commande ?', 'Nous n\'avons pas votre numéro de commande.',
    ]) assert.equal(numeroDemande(t), true, t);
  });
});

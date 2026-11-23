// Lot « faits de la demande », concordance d'identité (directive de Simon du 2026-11-23). Chemin réel : router() sur une entrée typée (même décor que
// core/route-commande-ancree.test.ts). Le niveau est une MESURE : aucune garde de divulgation n'est relâchée (R13 c, C7). Données fictives.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { router, sousRaisons } from './route.ts';
import { emailProche } from './faits.ts';
import type { CommandeLue, Entree, SortieClassifieur } from './route.ts';

const N = '#15432';
const ECRITE = 'Bonjour Camille ici, est-ce que ma commande n°15432 est partie ? Merci de me tenir au courant.';
const cl = (p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention: 'suivi_colis', sousType: null, numero: '15432', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: ['Merci de me tenir au courant'], raisonSociale: null, ...p,
});
const cmd = (p: Partial<CommandeLue> = {}): CommandeLue => ({
  numero: N, etat: 1, etatsColis: [], carrierCode: null, colise: false, ageColisageMinJO: null, ageColisageMaxJO: null, immobileJO: null,
  changementEtatDate: false, colisSuivi: [], preuveTransporteur: null, creeeIlYaJours: 1, creeeIlYaJO: 1, expedieeIlYaJours: null, livreeIlYaJours: null,
  etatRelu: true, ecartParcelOrderLines: null, fulfillment: 'UNFULFILLED', retourExistant: false, remboursement: false, annulee: false,
  articleRembourse: false, commandeIncomplete: false, articleRecuEgalLigneCommandee: true, lignes: null, casEnregistre: false, emailIdentique: false,
  codePostal: null, raisonSociale: null, prenom: 'Camille', ...p,
});
function entree(texte: string, c: Partial<CommandeLue> = {}): Entree {
  return {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
    },
    canal: 'email', categorie: null, objet: 'Ma commande', messages: [{ texte, recuLe: '2026-11-10T09:00:00+01:00' }], texteMasque: '', piecesJointes: 0, imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false,
      envoiAmbigu: null,
    },
    A: cl(), B: cl(), commandes: { [N]: cmd(c) }, autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [],
    doublons: { autresFils: 0, elu: true }, corroboration: false,
  };
}

describe('emailProche : faute de frappe', () => {
  it('même domaine à deux lettres près, ou même partie locale et domaine voisin ; sinon non', () => {
    assert.equal(emailProche('camille.exemple@exemple.invalid', 'camile.exemple@exemple.invalid'), true);
    assert.equal(emailProche('camille.exemple@gmail.com', 'camille.exemple@gmail.fr'), true);
    assert.equal(emailProche('camille.exemple@gmail.com', 'camille.exemple@gmial.com'), true);
    assert.equal(emailProche('camille.exemple@gmail.com', 'camille.exemple@gmail.com'), false, 'identiques : pas proche');
    assert.equal(emailProche('camille.exemple@gmail.com', 'dominique.autre@gmail.com'), false);
    assert.equal(emailProche('abc@gmail.com', 'abd@gmail.com'), false, 'partie locale trop courte');
    assert.equal(emailProche('camille.exemple@gmail.com', 'camille.exempl@yahoo.fr'), false);
  });
});

describe('concordance d\'identité (mesure, garde inchangée)', () => {
  it('identique : voie 1, sortie de la table (T10 divulgue le n°)', () => {
    const s = router(entree(ECRITE, { emailIdentique: true, emailProche: false }));
    assert.equal(s.diagnostic.concordanceIdentite, 'identique');
    assert.equal(s.codeMessage, 'T10');
  });
  it('proche (faute de frappe, prénom lu, n° écrit) : toujours identite_non_confirmee, niveau « proche » compté en sous-raison', () => {
    const e = entree(ECRITE, { emailProche: true });
    const s = router(e);
    assert.equal(s.route, 'exception');
    assert.equal(s.motif, 'identite_non_confirmee');
    assert.equal(s.diagnostic.concordanceIdentite, 'proche');
    assert.deepEqual(sousRaisons(e, s), ['concordance_proche']);
  });
  it('proche sans prénom lu, ou sans n° écrit (n° de la base, R4) : « differente »', () => {
    assert.equal(router(entree(ECRITE.replace('Camille ici', 'ici'), { emailProche: true })).diagnostic.concordanceIdentite, 'differente');
    const base = entree('Bonjour Camille ici, est-ce que ma commande est partie ? Merci de me tenir au courant.', { emailProche: true });
    const s = router({ ...base, A: cl({ numero: null }), B: cl({ numero: null }), numerosConnusBase: ['15432'] });
    assert.equal(s.motif, 'identite_non_confirmee');
    assert.equal(s.diagnostic.concordanceIdentite, 'differente');
  });
  it('concordante : code postal de la commande cité (voie 2 de R13, inchangée)', () => {
    const s = router(entree(`${ECRITE} Adresse : 75011 Paris.`, { codePostal: '75011', emailProche: false }));
    assert.equal(s.diagnostic.concordanceIdentite, 'concordante');
    assert.notEqual(s.motif, 'identite_non_confirmee');
  });
  it('emailProche absent (scénarios figés) : aucun niveau écrit au diagnostic', () => {
    const s = router(entree(ECRITE));
    assert.equal(s.motif, 'identite_non_confirmee');
    assert.equal('concordanceIdentite' in s.diagnostic, false);
    assert.deepEqual(sousRaisons(entree(ECRITE), s), []);
  });
});

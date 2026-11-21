// Lot V5 (D-V5, décision 13 ; h12/auto-validations.md) : `remerciementSeul`, le prédicat commun au routeur et à l'exécuteur des gestes, et la
// correction L2-MERCI-SOUS-RE (un « Merci » sous un objet « Re: » est un remerciement seul si son corps hors citation l'est). Chemin réel : router().
// Données fictives seulement.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { remerciementSeul, router } from './route.ts';
import type { CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';

const msg = (texte: string, over: { imagesEnLigneKo?: number[]; piecesJointes?: number } = {}) => ({ texte, imagesEnLigneKo: over.imagesEnLigneKo ?? [], piecesJointes: over.piecesJointes ?? 0 });
const CITATION = '\n\nLe 10 novembre 2026 à 09:00, Brow.X Professionnel a écrit :\n> Bonjour, votre annulation est demandée à Futurlog. Nous revenons vers vous.\n> Cordialement.';

describe('remerciementSeul : un remerciement seul, citation retirée', () => {
  it('formules de clôture seules : oui ; avec « ? », une demande ou un texte vide : non', () => {
    for (const t of ['Merci', 'Merci !', 'Merci beaucoup', 'merci.']) assert.equal(remerciementSeul(msg(t)), true, t);
    for (const t of ['Merci, et l’adresse ?', 'Merci mais où est mon colis', 'Bonjour, merci pour votre retour', '', '   ']) assert.equal(remerciementSeul(msg(t)), false, t);
  });
  it('la citation de notre message sous le « Merci » ne change rien ; une citation seule ne vaut pas remerciement', () => {
    assert.equal(remerciementSeul(msg(`Merci${CITATION}`)), true);
    assert.equal(remerciementSeul(msg(`Merci, et l’adresse ?${CITATION}`)), false);
    assert.equal(remerciementSeul(msg(CITATION.trim())), false);
  });
  // Revue de la vague 3 : un seul prédicat. Une demande écrite SOUS la citation (stripQuoted ne la rend jamais) ou un « ? » faisaient répondre l'exécuteur au message
  // que le routeur mettait en exception ; sans « ? », le routeur clôturait même la demande sans que personne la voie.
  it('« ? » seul, ou texte écrit sous la citation de notre message : non', () => {
    assert.equal(remerciementSeul(msg('Merci ?')), false);
    assert.equal(remerciementSeul(msg(`Merci${CITATION}\n\nEt ma commande 15401 ?`)), false);
    assert.equal(remerciementSeul(msg(`Merci${CITATION}\n\nAnnulez aussi ma commande 15401 svp`)), false);
    assert.equal(remerciementSeul(msg(`Merci${CITATION}\n\n`)), true, 'rien sous la citation : toujours un remerciement seul');
  });
  it('pièce jointe, ou image en ligne de plus de 30 Ko (R12 d) : non ; 29 Ko (signature) : oui', () => {
    assert.equal(remerciementSeul(msg('Merci', { imagesEnLigneKo: [49] })), false);
    assert.equal(remerciementSeul(msg('Merci', { imagesEnLigneKo: [29] })), true);
    assert.equal(remerciementSeul(msg('Merci', { piecesJointes: 1 })), false);
  });
});

const classifieur = (): SortieClassifieur => ({
  intention: 'autre_sav', sousType: null, numero: null, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: [], raisonSociale: null,
});
const commande = (): CommandeLue => ({} as CommandeLue);
function decider(objet: string, texte: string, over: { imagesEnLigneKo?: number[]; messages?: string[] } = {}): Sortie {
  const e: Entree = {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
    },
    canal: 'email', categorie: null, objet, messages: (over.messages ?? [texte]).map((t, i) => ({ texte: t, recuLe: `2026-11-10T09:0${i}:00+01:00` })),
    texteMasque: '', piecesJointes: 0, imagesEnLigneKo: over.imagesEnLigneKo ?? [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 1, modeleDejaEnvoye: 'T54', messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false, envoiAmbigu: null,
    },
    A: classifieur(), B: classifieur(), commandes: { ['#15432']: commande() }, autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [],
    doublons: { autresFils: 0, elu: true }, corroboration: false,
  };
  return router(e);
}

describe('L2-MERCI-SOUS-RE : « Merci » sous un objet « Re: », par le routeur', () => {
  it('« Merci » puis la citation, puis une demande écrite dessous (avec ou sans « ? ») : jamais une clôture, sous « Re: » comme sans objet', () => {
    for (const objet of ['Re: Votre annulation (commande #15432)', 'Votre annulation']) {
      for (const dessous of ['Et ma commande 15401 ?', 'Annulez aussi ma commande 15401 svp']) {
        const s = decider(objet, `Merci${CITATION}\n\n${dessous}`);
        assert.notEqual(s.motif, 'cloture_formule', `${objet} / ${dessous}`);
        assert.notEqual(s.route, 'aucune_action');
      }
    }
  });
  it('« Re: » + « Merci » seul (objet qui n’est pas une formule) : clôture, comme un « Merci » sans objet', () => {
    const s = decider('Re: Votre annulation est demandée (commande #15432)', 'Merci');
    assert.equal(s.motif, 'cloture_formule');
    assert.equal(s.route, 'aucune_action');
  });
  it('avec la citation de notre message : clôture aussi', () => {
    assert.equal(decider('Re: Votre annulation', `Merci${CITATION}`).motif, 'cloture_formule');
  });
  it('« Re: » + « Merci, et l’adresse ? » : jamais une clôture (formule avec marqueur ou demande)', () => {
    assert.notEqual(decider('Re: Votre annulation', 'Merci, et l’adresse ?').motif, 'cloture_formule');
  });
  it('« Re: » + « Merci » + image en ligne de 49 Ko : pas une clôture (pièce possible)', () => {
    assert.notEqual(decider('Re: Votre annulation', 'Merci', { imagesEnLigneKo: [49] }).motif, 'cloture_formule');
  });
  it('un objet nu (sans « Re: ») n’est pas élargi : l’objet reste lu avec le message, la clôture ne s’applique pas', () => {
    assert.notEqual(decider('Votre annulation est demandée', 'Merci').motif, 'cloture_formule');
  });
  it('« Re: » avec un message postérieur qui n’est pas un remerciement : pas une clôture', () => {
    assert.notEqual(decider('Re: Votre annulation', 'Merci', { messages: ['Où est mon colis', 'Merci'] }).motif, 'cloture_formule');
  });
});

// Lot V5 (D-V5, décision 13 ; h12/auto-validations.md) : `remerciementSeul`, le prédicat commun au routeur et à l'exécuteur des gestes, et la
// correction L2-MERCI-SOUS-RE (un « Merci » sous un objet « Re: » est un remerciement seul si son corps hors citation l'est). Chemin réel : router().
// Données fictives seulement.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MOTIF_MERCI, merciApresReponse, remerciementSeul, router } from './route.ts';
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

// MERCI-APRES-REPONSE-1223 : conversation reprise par l'équipe (HUMAIN), ou conversation neuve d'une cliente à qui l'équipe a déjà répondu ailleurs.
describe('un merci après la réponse de l\'équipe ne lui rend pas la demande', () => {
  const sansDemande = (): SortieClassifieur => ({ ...classifieur(), intention: 'sans_demande' });
  const entree = (texte: string, over: Partial<Entree> = {}): Entree => ({
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false, merciFermeActif: true,
    },
    canal: 'email', categorie: null, objet: 'Re: Ma commande', messages: [{ texte, recuLe: '2026-11-10T09:00:00+01:00' }], texteMasque: '', piecesJointes: 0, imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'HUMAIN', messagesSortants: 1, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false, envoiAmbigu: null,
    },
    A: sansDemande(), B: sansDemande(), commandes: {}, autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true }, corroboration: false,
    ...over,
  });
  const jour = (e: Entree): string => { const s = router(e); return `${s.route}>${s.routeAujourdhui}/${s.motif}`; };
  // REFUS-POLI-1231 (demande 930)
  it('l\'équipe a répondu à une proposition, elle remercie et décline : rien à répondre ; toute condition, demande ou réclamation : l\'équipe', () => {
    const hors = (): SortieClassifieur => ({ ...classifieur(), intention: 'hors_perimetre' });
    const jouer = (t: string, over: Partial<Entree> = {}): string => jour(entree(t, { objet: 'Re: Proposition de partenariat', A: hors(), B: hors(), ...over }));
    const REFUS = 'Bonjour,\n\nMerci beaucoup pour votre retour et pour votre proposition.\n\nMalheureusement, nous ne sommes pas intéressés : nous n\'avons jamais essayé cette gamme et nous travaillons déjà avec notre marque.\n\nJe vous souhaite de belles fêtes.\nhttps://exemple.test/?a=1';
    assert.equal(jouer(REFUS), `aucune_action>aucune_action/${MOTIF_MERCI}`);
    for (const t of [
      'Merci, je ne suis pas intéressée par l\'avoir, je veux un remboursement.', 'Merci pour votre retour. Pas intéressée par ce programme, mais un code promo me conviendrait.',
      'Merci, pas intéressée par le programme. Un code promo me conviendrait.', 'Merci, nous ne sommes pas intéressés. Pouvez-vous supprimer mes données', 'Pas intéressée.', 'Merci pour votre proposition, elle nous intéresse.', 'Merci, pas intéressés. Et pour ma commande',
    ]) assert.notEqual(jouer(t).split('/')[1], MOTIF_MERCI, t);
    assert.notEqual(jouer(REFUS, { piecesJointes: 1 }).split('/')[1], MOTIF_MERCI, 'pièce jointe');
    assert.notEqual(jouer(REFUS, { A: { ...hors(), intention: 'retractation' } }).split('/')[1], MOTIF_MERCI, 'une lecture dit autre chose');
  });
  const LONG = 'Merci beaucoup pour votre geste. Et j\'en profite pour vous dire que je suis très satisfaite des produits ! Merci et belles fêtes de fin d\'année à vous.';
  const RENDU = 'exception>exception/fil_humain';

  it('formule seule, ou message lu sans demande par A et B : aucune action, la demande garde son état', () => {
    assert.equal(jour(entree('Merci beaucoup', { A: null, B: null })), `aucune_action>aucune_action/${MOTIF_MERCI}`, 'sans lecture IA');
    for (const t of [LONG, 'merci aucun problème je reviens vers vous dès que je l\'ai fait', 'Bonjour, merci pour votre réponse, j\'ai bien reçu mon colis. Bonne journée']) assert.equal(jour(entree(t)), `aucune_action>aucune_action/${MOTIF_MERCI}`, t);
  });
  it('réglage fermé (cloture_sur_remerciement) : la demande revient à l\'équipe, sous son vrai motif', () => {
    const e = entree(LONG);
    delete e.contexte.merciFermeActif;
    assert.equal(jour(e), `aucune_action>exception/${MOTIF_MERCI}`);
  });
  it('conversation neuve d\'une cliente suivie ailleurs : même règle ; sans suivi ailleurs, le routeur d\'avant', () => {
    const neuf = entree(LONG);
    neuf.fil = { ...neuf.fil, etat: 'NOUVEAU', messagesSortants: 0 };
    neuf.contexte.relanceDossierSuivi = true;
    assert.equal(jour(neuf), `aucune_action>aucune_action/${MOTIF_MERCI}`);
    delete neuf.contexte.relanceDossierSuivi;
    assert.notEqual(router(neuf).motif, MOTIF_MERCI);
  });
  it('merci seul en anglais ou en espagnol (503), même lu comme un suivi ; une demande avec : l\'équipe', () => {
    for (const t of ['Hi Myriam, Thanks for the quick update regards Basheer', 'Thank you so much!', 'Hola, muchas gracias por su respuesta. Un saludo']) {
      assert.equal(jour(entree(t, { A: classifieur(), B: sansDemande() })), `aucune_action>aucune_action/${MOTIF_MERCI}`, t);
    }
    for (const t of ['Thanks, when will it arrive', 'Thanks but I need a refund', 'Thank you?', 'Hi, thanks for the update, please cancel my order', 'Gracias, pero no ha llegado']) assert.equal(jour(entree(t, { A: classifieur(), B: sansDemande() })), RENDU, t);
  });
  it('merci étranger que ni A ni B ne lit sans demande, ou plainte tournée en merci : l\'équipe', () => {
    assert.equal(jour(entree('Hola, muchas gracias', { A: classifieur(), B: classifieur() })), RENDU);
    for (const t of ['Parcel lost, thanks', 'Never received, thank you', 'Thanks for nothing', 'Wrong item thanks']) assert.equal(jour(entree(t, { A: classifieur(), B: sansDemande() })), RENDU, t);
    for (const t of ['Merci, j\'ai un problème', 'Merci, aucun problème mais je veux un geste', 'Merci, je suis en attente du colis', 'Merci, il faut me répondre', 'Merci, il faudrait un geste']) assert.equal(jour(entree(t)), RENDU, t);
  });
  it('une demande, un manque, un doute ou une pièce : toujours l\'équipe', () => {
    for (const t of [
      'Merci, et mon colis ?', 'Merci pour votre réponse mais je veux être remboursée', 'Merci, je n\'ai toujours rien reçu', 'Merci de me rembourser', 'Merci, j\'attends votre retour',
      'Merci, j\'ai une réaction allergique', 'Merci d\'annuler ma commande', `Merci beaucoup ${'pour votre aide '.repeat(25)}`, `Merci pour tout${CITATION}\n\nAnnulez aussi ma commande 15401 svp`,
    ]) assert.equal(jour(entree(t)), RENDU, t);
    assert.equal(jour(entree(LONG, { B: classifieur() })), RENDU, 'une seule lecture sans demande');
    assert.equal(jour(entree(LONG, { A: { ...sansDemande(), intentionSeconde: 'suivi_colis' } })), RENDU, 'une seconde demande lue');
    assert.equal(jour(entree(LONG, { A: null, B: null })), RENDU, 'non lu');
    assert.equal(jour(entree(LONG, { piecesJointes: 1 })), 'exception>exception/fil_humain', 'une pièce');
    const valide = entree('Merci');
    valide.fil.validationHumaine = true;
    assert.notEqual(router(valide).motif, MOTIF_MERCI, 'dossier validé par l\'équipe');
    assert.equal(merciApresReponse({ ...entree('Merci', { A: null, B: null }), messages: [{ texte: 'Où est mon colis', recuLe: '' }, { texte: 'Merci', recuLe: '' }] } as Entree), false, 'une demande avant le merci');
  });
});

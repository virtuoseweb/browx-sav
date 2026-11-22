// Lot V2 (décision D-V2, h12/auto-validations.md) : article manquant prouvé par les lignes de Futurlog, renvoi puis T64 au lieu de T4.
// Chemin réel : router() sur une entrée typée, et renvoiDeDecision (core/preparation.ts) sur la sortie du routeur. Données fictives seulement.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renvoiDeDecision } from './preparation.ts';
import { router } from './route.ts';
import { joursOuvresEntreInstants } from './route/calendrier.ts';
import { PAYS_UE } from './route/types.ts';
import type { CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';

const NUMERO = '#15432';
const MANQUE = [{ sku: 'PF0001', quantite: 1 }];

const classifieur = (p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention: 'erreur_preparation', sousType: null, numero: '15432', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: ['il manque un article dans ma commande'], raisonSociale: null, ...p,
});

// Commande livrée, un colis, manque pur prouvé, lecture sans erreur (R10 levée par les lignes), livrée la veille du message, en France.
function commande(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 90, etatsColis: [90], carrierCode: 'CHR_STD', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: null, colisSuivi: [], preuveTransporteur: null, creeeIlYaJours: 6, expedieeIlYaJours: 5, livreeIlYaJours: null, etatRelu: true,
    ecartParcelOrderLines: true, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false, annulee: false, articleRembourse: false,
    commandeIncomplete: false, articleRecuEgalLigneCommandee: false, manque: MANQUE, livreeLe: '2026-11-09T14:00:00Z', pays: 'FR', lignes: null,
    casEnregistre: false, emailIdentique: true, codePostal: null, raisonSociale: null, prenom: null, ...p,
  };
}

function decider(p: { c?: Partial<CommandeLue>; ouvert?: boolean; entree?: (e: Entree) => void } = {}): { s: Sortie; e: Entree } {
  const e: Entree = {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false, ...(p.ouvert === undefined ? {} : { renvoiSurManque: p.ouvert }),
    },
    canal: 'email', categorie: null, objet: '', messages: [{ texte: 'Bonjour, il manque un article dans ma commande #15432. Merci.', recuLe: '2026-11-10T09:00:00+01:00' }],
    texteMasque: '', piecesJointes: 0, imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false, envoiAmbigu: null,
    },
    A: classifieur(), B: classifieur(), commandes: { [NUMERO]: commande(p.c) }, autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [],
    doublons: { autresFils: 0, elu: true }, corroboration: false,
  };
  p.entree?.(e);
  return { s: router(e), e };
}

const renvoi = (s: Sortie): void => {
  assert.equal(s.route, 'flux_3', `${s.motif} ${s.regle}`);
  assert.equal(s.motif, 'article_manquant_renvoi');
  assert.equal(s.codeMessage, null, 'T64 part après le renvoi, jamais comme réponse du routeur');
  assert.deepEqual(s.actions, []);
  assert.equal(s.regle, 'T64, registre e-mail 10');
};
const t4 = (s: Sortie): void => {
  assert.equal(s.route, 'flux_3', `${s.motif} ${s.regle}`);
  assert.equal(s.codeMessage, 'T4');
  assert.equal(s.motif, 'erreur_preparation_justificatifs');
};

describe('T64 : renvoi sur manque prouvé par les lignes (routeur)', () => {
  it('réglage ouvert, manque pur, voie 1, UE, livrée la veille : renvoi, aucun T4', () => {
    renvoi(decider({ ouvert: true }).s);
  });
  it('réglage absent ou fermé : T4 comme avant', () => {
    t4(decider().s);
    t4(decider({ ouvert: false }).s);
  });
  it('sans manque lu (manque null ou absent) : T4', () => {
    t4(decider({ ouvert: true, c: { manque: null } }).s);
    t4(decider({ ouvert: true, c: { manque: undefined } }).s);
  });
  it('sans date de livraison ou date illisible : T4', () => {
    t4(decider({ ouvert: true, c: { livreeLe: null } }).s);
    t4(decider({ ouvert: true, c: { livreeLe: undefined } }).s);
    t4(decider({ ouvert: true, c: { livreeLe: 'pas une date' } }).s);
  });
  it('limite des deux jours ouvrés : livrée le lundi 9 (1) ou le vendredi 6 (2) : renvoi ; le jeudi 5 (3) : T4', () => {
    // Message le mardi 10 novembre 2026 à 9 h. Livrée le lundi 9 : 1 jour ouvré. Le vendredi 6 : lundi, mardi = 2. Le jeudi 5 : vendredi, lundi, mardi = 3.
    renvoi(decider({ ouvert: true, c: { livreeLe: '2026-11-09T14:00:00Z' } }).s);
    renvoi(decider({ ouvert: true, c: { livreeLe: '2026-11-06T14:00:00Z' } }).s);
    t4(decider({ ouvert: true, c: { livreeLe: '2026-11-05T14:00:00Z' } }).s);
  });
  it('livrée le jour même : zéro jour ouvré, renvoi ; livraison postérieure au message : T4', () => {
    renvoi(decider({ ouvert: true, c: { livreeLe: '2026-11-10T07:00:00Z' } }).s);
    t4(decider({ ouvert: true, c: { livreeLe: '2026-11-12T07:00:00Z' } }).s);
  });
  it('revue adverse : livrée le même jour mais après le message (Shopify 18 h, message 9 h) : T4 ; à l\'instant du message : renvoi', () => {
    // Message le mardi 10 à 9 h de Paris (8 h UTC) : joursOuvresEntreInstants rend 0, pas null ; la cliente a écrit avant la livraison.
    assert.equal(joursOuvresEntreInstants(new Date('2026-11-10T17:00:00Z'), new Date('2026-11-10T08:00:00Z')), 0);
    const apres = decider({ ouvert: true, c: { livreeLe: '2026-11-10T17:00:00Z' } });
    t4(apres.s);
    assert.equal(renvoiDeDecision(apres.e, { ...apres.s, motif: 'article_manquant_renvoi' }), null, 'la préparation relit la même condition');
    t4(decider({ ouvert: true, c: { livreeLe: '2026-11-10T08:00:01Z' } }).s);
    const egal = decider({ ouvert: true, c: { livreeLe: '2026-11-10T08:00:00Z' } });
    renvoi(egal.s);
    assert.notEqual(renvoiDeDecision(egal.e, egal.s), null, 'témoin de la préparation');
    assert.notEqual(renvoiDeDecision({ ...apres.e, commandes: egal.e.commandes }, { ...apres.s, motif: 'article_manquant_renvoi' }), null, 'témoin : même sortie forcée, livraison à l\'instant du message');
  });
  it('hors Union européenne, pays absent ou illisible : T4', () => {
    t4(decider({ ouvert: true, c: { pays: 'CH' } }).s);
    t4(decider({ ouvert: true, c: { pays: null } }).s);
    t4(decider({ ouvert: true, c: { pays: undefined } }).s);
    t4(decider({ ouvert: true, c: { pays: 'fr' } }).s);
  });
  it('pays de l’Union : la liste est fermée à 27 codes, la Grèce s’écrit GR', () => {
    assert.equal(PAYS_UE.length, 27);
    assert.equal(new Set(PAYS_UE).size, 27);
    assert.ok(PAYS_UE.includes('GR') && PAYS_UE.includes('FR') && PAYS_UE.includes('DE') && !PAYS_UE.includes('EL' as never) && !PAYS_UE.includes('CH' as never) && !PAYS_UE.includes('GB' as never));
    renvoi(decider({ ouvert: true, c: { pays: 'DE' } }).s);
  });
  it('voie 2 (autre adresse e-mail) ou expéditeur non authentifié ou Reply-To différent : T4 ou exception, jamais le renvoi', () => {
    const autre = decider({ ouvert: true, c: { emailIdentique: false, codePostal: '75001' }, entree: (e) => { e.messages[0]!.texte += ' Mon code postal 75001.'; } }).s;
    assert.equal(autre.motif, 'erreur_preparation_justificatifs', 'voie 2 confirmée : T4 comme avant, jamais le renvoi');
    assert.equal(autre.codeMessage, 'T4');
    const nonAuth = decider({ ouvert: true, entree: (e) => { e.expediteur.authentifie = false; } }).s;
    assert.notEqual(nonAuth.motif, 'article_manquant_renvoi');
    const replyTo = decider({ ouvert: true, entree: (e) => { e.expediteur.replyToDifferent = true; } }).s;
    assert.notEqual(replyTo.motif, 'article_manquant_renvoi');
  });
  it('numéro faible (retenu depuis la base, jamais écrit par la cliente) : jamais le renvoi', () => {
    const { s } = decider({
      ouvert: true,
      entree: (e) => { e.messages[0]!.texte = 'Bonjour, il manque un article dans ma commande. Merci.'; e.A = classifieur({ numero: null }); e.B = classifieur({ numero: null }); e.numerosConnusBase = ['15432']; },
    });
    assert.equal(s.diagnostic.numeroFaible, true, `précondition : le n° est faible (${s.motif})`);
    assert.notEqual(s.motif, 'article_manquant_renvoi');
  });
  it('R10 non levée (lecture en erreur, article reçu égal à la commandée), plusieurs colis, pas livrée : le motif d’avant, jamais le renvoi', () => {
    const r10 = decider({ ouvert: true, c: { commandeIncomplete: true } }).s;
    assert.equal(r10.motif, 'commande_incomplete_r10');
    assert.equal(decider({ ouvert: true, c: { articleRecuEgalLigneCommandee: true } }).s.motif, 'commande_incomplete_r10');
    assert.equal(decider({ ouvert: true, c: { etatsColis: [90, 90] } }).s.motif, 'colis_multiples_c8');
    assert.equal(decider({ ouvert: true, c: { etat: 40, etatsColis: [40] } }).s.motif, 'erreur_preparation_hors_90');
  });
  it('lignes des colis inconnues : l’exception d’avant, jamais le renvoi', () => {
    assert.equal(decider({ ouvert: true, c: { ecartParcelOrderLines: null } }).s.motif, 'parcel_lines_inconnues');
  });
  it('fil déjà répondu (un envoi sortant ou un modèle déjà parti) : jamais le renvoi, jamais deux réponses', () => {
    assert.notEqual(decider({ ouvert: true, entree: (e) => { e.fil.messagesSortants = 1; } }).s.motif, 'article_manquant_renvoi');
    assert.notEqual(decider({ ouvert: true, entree: (e) => { e.fil.modeleDejaEnvoye = 'T4'; } }).s.motif, 'article_manquant_renvoi');
  });
  // Revue de la vague 3 (constat T64 + remboursement) : la cliente demande l'argent, ou refuse le renvoi par écrit ; renvoyer contre sa demande écrite et ouvrir en
  // plus une fiche de remboursement pour le même message ferait payer deux fois. T4 comme avant (jamais le renvoi), mesuré en ombre.
  it('demande de remboursement ou refus écrit du renvoi : T4, jamais le renvoi', () => {
    for (const texte of [
      'Bonjour, il manque un article dans ma commande #15432. Je souhaite être remboursée de cet article, pas de renvoi.',
      'Bonjour, il manque un article dans ma commande #15432. Merci de me rembourser.',
      'Bonjour, il manque un article dans ma commande #15432. Je ne veux pas de renvoi.',
      'Bonjour, il manque un article dans ma commande #15432. Sans renvoi, merci.',
    ]) {
      const { s } = decider({ ouvert: true, entree: (e) => { e.messages[0]!.texte = texte; } });
      assert.notEqual(s.motif, 'article_manquant_renvoi', texte);
      t4(s);
    }
  });
  it('photos dès le premier message : la fiche de validation (G4) reste prioritaire, jamais le renvoi', () => {
    const s = decider({ ouvert: true, entree: (e) => { e.piecesJointes = 1; } }).s;
    assert.notEqual(s.motif, 'article_manquant_renvoi');
  });
});

describe('T64 : calendrier des jours ouvrés entre deux instants', () => {
  const j = (a: string, b: string): number | null => joursOuvresEntreInstants(new Date(a), new Date(b));
  it('compte les jours ouvrés après le jour de départ, jusqu’au jour d’arrivée compris, à l’heure de Paris', () => {
    assert.equal(j('2026-11-09T14:00:00Z', '2026-11-10T08:00:00Z'), 1);
    assert.equal(j('2026-11-06T14:00:00Z', '2026-11-10T08:00:00Z'), 2); // vendredi vers mardi : lundi, mardi
    assert.equal(j('2026-11-05T14:00:00Z', '2026-11-10T08:00:00Z'), 3);
    assert.equal(j('2026-11-10T06:00:00Z', '2026-11-10T08:00:00Z'), 0);
  });
  it('un jour férié ne compte pas (11 novembre), la minuit de Paris compte pour le jour de Paris', () => {
    assert.equal(j('2026-11-10T14:00:00Z', '2026-11-12T08:00:00Z'), 1); // mardi vers jeudi : le mercredi 11 est férié, il reste le jeudi
    assert.equal(j('2026-11-09T23:30:00Z', '2026-11-10T08:00:00Z'), 0); // 00 h 30 le 10 à Paris : même jour que le message
  });
  it('arrivée avant le départ ou date illisible : null', () => {
    assert.equal(j('2026-11-12T07:00:00Z', '2026-11-10T08:00:00Z'), null);
    assert.equal(joursOuvresEntreInstants(new Date('x'), new Date('2026-11-10T08:00:00Z')), null);
  });
});

describe('T64 : renvoiDeDecision lit le manque de la commande retenue, sur la sortie du routeur seule', () => {
  it('rend la commande et les lignes manquantes pour le motif du renvoi, jamais pour une autre sortie', () => {
    const { s, e } = decider({ ouvert: true });
    assert.deepEqual(renvoiDeDecision(e, s), { commande: NUMERO, lignes: MANQUE });
    const { s: autre, e: e2 } = decider();
    assert.equal(renvoiDeDecision(e2, autre), null);
    assert.equal(renvoiDeDecision(null, s), null);
    assert.equal(renvoiDeDecision(undefined, s), null);
  });
  it('un renvoi et une fiche de remboursement pour le même message : jamais les deux (la demande d\u2019argent écrite par la cliente est lue sur l\u2019entrée)', () => {
    const { s, e } = decider({ ouvert: true });
    assert.notEqual(renvoiDeDecision(e, s), null, 'précondition : sans demande d\u2019argent, le renvoi est préparé');
    e.messages[0]!.texte += ' Je souhaite être remboursée de cet article.';
    assert.equal(renvoiDeDecision(e, s), null, 'sortie du routeur forcée sur le renvoi, mais la demande d\u2019argent est lue : aucun renvoi');
  });
  it('commande sans manque lu : rien, même sur la bonne sortie', () => {
    const { s, e } = decider({ ouvert: true });
    e.commandes[NUMERO] = commande({ manque: null });
    assert.equal(renvoiDeDecision(e, s), null);
  });
  it('une sortie de la voie 2 ou d’un numéro faible ne prépare jamais de renvoi, même avec le motif forcé', () => {
    const { s, e } = decider({ ouvert: true });
    e.commandes[NUMERO] = commande({ emailIdentique: false });
    assert.equal(renvoiDeDecision(e, s), null, 'voie 1 relue sur l’entrée');
    const e3 = decider({ ouvert: true }).e;
    e3.expediteur.authentifie = false;
    assert.equal(renvoiDeDecision(e3, s), null);
    assert.equal(renvoiDeDecision(decider({ ouvert: true }).e, { ...s, diagnostic: { ...s.diagnostic, numeroFaible: true } }), null);
  });
});

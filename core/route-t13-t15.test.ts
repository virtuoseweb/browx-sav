// Branchement de T13 (« trop tard ») et de T15 (question produit, réponse d'attente), décisions de Simon du 2026-11-16 (docs/propositions-brow-x.md
// section G, docs/routage.md §3.1). Chemin réel : router() sur une entrée typée. Données synthétiques seulement (n°, prénoms, codes postaux fictifs).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BROUILLONS_BROWX, MESSAGES_ATTENTE, MODELES, router } from './route.ts';
import type { AutreCommande, CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';
import { SORTIES, cleDeSortie } from './route/graphe.ts';

const NUMERO = '#15432';
const LIEN = 'https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumerosLT=SUIVI0001';
const colisOk = [{ numeroSuivi: 'SUIVI0001', url: LIEN }];

const classifieur = (intention: SortieClassifieur['intention'], passage: string, p: Partial<SortieClassifieur> = {}): SortieClassifieur => ({
  intention, sousType: null, numero: '15432', langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false,
  signaux: [], articlesCites: [], passages: [passage], raisonSociale: null, ...p,
});

function commande(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 40, etatsColis: [40], carrierCode: 'CHR_STD', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: 1, changementEtatDate: true, colisSuivi: colisOk, preuveTransporteur: null, creeeIlYaJours: 3, creeeIlYaJO: 2, expedieeIlYaJours: 1,
    livreeIlYaJours: null, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false,
    annulee: false, articleRembourse: false, commandeIncomplete: false, articleRecuEgalLigneCommandee: true, lignes: null, casEnregistre: false,
    emailIdentique: true, codePostal: null, raisonSociale: null, prenom: null, ...p,
  };
}

interface Options {
  texte?: string;
  passage?: string;
  intention?: SortieClassifieur['intention'];
  a?: Partial<SortieClassifieur>;
  b?: Partial<SortieClassifieur>;
  corroboration?: boolean;
  entree?: (e: Entree) => void;
}

function decider(c: Partial<CommandeLue> | null, o: Options = {}): Sortie {
  const texte = o.texte ?? 'Bonjour, merci d\'annuler ma commande #15432, je n\'en ai plus besoin.';
  const passage = o.passage ?? 'merci d\'annuler ma commande';
  const intention = o.intention ?? 'annulation';
  const e: Entree = {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
    },
    canal: 'email', categorie: null, objet: '', messages: [{ texte, recuLe: '2026-11-10T09:00:00+01:00' }], texteMasque: '', piecesJointes: 0,
    imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'NOUVEAU', messagesSortants: 0, modeleDejaEnvoye: null, messageOrigine: null, precisionVariante: null, numeroDossier: null, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false,
      envoiAmbigu: null,
    },
    A: classifieur(intention, passage, o.a),
    B: classifieur(intention, passage, o.b),
    commandes: c === null ? {} : { [NUMERO]: commande(c) },
    autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true },
    corroboration: o.corroboration ?? false,
  };
  o.entree?.(e);
  return router(e);
}

// MODELES-MANQUANTS-1202 (décision 28 de Simon, 2026-12-02) : une annulation trop tardive reçoit T180 (retour demandé, remboursement à réception), sous les
// mêmes gardes que T13 ; ce fichier éprouve ces gardes communes : `motifDe` lit la sortie T180 comme la sortie « trop tard » T13. Le code propre à chaque
// intention est vérifié à part (« décision 28 » ci-dessous).
const T180 = 'modele_brow_x/T180/annulation_trop_tard_retour';
const T13 = 'modele_brow_x/T13/commande_trop_avancee';
const motifDe = (s: Sortie): string => { const m = `${s.route}/${s.codeMessage ?? '-'}/${s.motif}`; return m === T180 ? T13 : m; };
const MODIF = { texte: 'Bonjour, pouvez-vous ajouter un flacon de colle à ma commande #15432 ?', passage: 'ajouter un flacon de colle', intention: 'modification' as const };
const EN_ROUTE: Partial<CommandeLue> = { etat: 40, etatsColis: [40], immobileJO: 1, fulfillment: 'FULFILLED' };
const COLISE: Partial<CommandeLue> = { etat: 30, etatsColis: [30], colise: true, ageColisageMinJO: 0, ageColisageMaxJO: 1, fulfillment: 'UNFULFILLED', immobileJO: null };

describe('codes T13 et T15', () => {
  it('T13 et T15 ouverts (hors BROUILLONS_BROWX), T15 message d\'attente (T18 l\'est aussi depuis le lot 6), T14 jamais un code', () => {
    assert.ok(!BROUILLONS_BROWX.includes('T13') && !BROUILLONS_BROWX.includes('T15'));
    assert.deepEqual(MESSAGES_ATTENTE, ['T15', 'T18', 'T93', 'T95', 'T111', 'T112', 'T115', 'T140', 'T141', 'T142', 'T143']); // T140 à T143 : accusés des signalements (2026-11-24) ; T93 et T95 : flux manquants ; T111, T112, T115 : accusés de l'argent (ouvarg, 2026-11-23)
    assert.ok(!('T14' in MODELES));
    assert.equal(MODELES.T13, 'client-commande-trop-avancee');
    assert.equal(MODELES.T15, 'client-question-produit');
  });
  it('graphe : aucune sortie dupliquée (même route, code, motif et règle)', () => {
    const vues = new Set<string>();
    for (const s of SORTIES) {
      assert.ok(!vues.has(cleDeSortie(s)), `sortie en double : ${cleDeSortie(s)}`);
      vues.add(cleDeSortie(s));
    }
  });
});

describe('T13 : répond juste', () => {
  it('décision 28 : annulation en route à 40, 55 et 60 avec un changement daté, colisée depuis 1 jour ouvré au plus : T180 en ombre seule (modification : T13)', () => {
    const cas: Partial<CommandeLue>[] = [
      EN_ROUTE, { ...EN_ROUTE, etat: 55, etatsColis: [55], changementEtatDate: true }, { ...EN_ROUTE, etat: 60, etatsColis: [60], changementEtatDate: true }, COLISE,
      { ...COLISE, ageColisageMinJO: 1, ageColisageMaxJO: 1 },
    ];
    for (const c of cas) {
      const s = decider(c);
      assert.equal(`${s.route}/${s.codeMessage}/${s.motif}`, T180, JSON.stringify(c));
      assert.equal(s.routeAujourdhui, 'exception', 'ombre seule (MODELES_OMBRE_SEULE)');
      assert.equal(s.regle, '§3.1 trop tard, T180 (décision 28, MODELES-MANQUANTS-1202)');
      assert.equal(s.urgente, false);
    }
    const m = decider(EN_ROUTE, MODIF);
    assert.deepEqual([m.codeMessage, m.routeAujourdhui, m.regle], ['T13', 'modele_brow_x', '§3.1 trop tard, T13 (2026-11-16)']);
  });
  it('modification (ajout d\'un article) en route : T13', () => assert.equal(motifDe(decider(EN_ROUTE, MODIF)), T13));
  it('prénom de Shopify cité par la cliente : gardé', () => {
    const s = decider({ ...EN_ROUTE, prenom: 'Camille' }, { texte: 'Bonjour, merci d\'annuler ma commande #15432. Camille' });
    assert.equal(s.codeMessage, 'T180'); // décision 28 : annulation trop tardive
    assert.equal(s.prenom, 'Camille');
  });
  // Revue adverse, tour 3 : « Paris » n'est plus retiré comme signature (fin en forme de nom propre) ; hors vocabulaire, la demande va à l'équipe
  // (avant le tour 3 : T13). La voie 2 de T13 exige une ville (codesPostaux) : coût assumé, elle ne mène plus à T13.
  it('identité par le code postal cité seul (voie 2), « 75011 Paris. » : exception, jamais T13 (avant le tour 3 : T13)', () => {
    const s = decider({ ...EN_ROUTE, emailIdentique: false, codePostal: '75011' }, { texte: 'Bonjour, merci d\'annuler ma commande #15432, je n\'en ai plus besoin. 75011 Paris.' });
    assert.equal(s.route, 'exception', motifDe(s));
    assert.notEqual(s.codeMessage, 'T13');
  });
  // Revue finale (2026-11-17) : le mot « code postal » est un lieu évoqué ; la même cliente reste à l'équipe (coût assumé de la voie 2).
  it('revue finale : « Code postal 75011 » écrit en toutes lettres : changement_adresse_ou_relais, jamais T13', () => {
    const s = decider({ ...EN_ROUTE, emailIdentique: false, codePostal: '75011' }, { texte: 'Bonjour, merci d\'annuler ma commande #15432, je n\'en ai plus besoin. Code postal 75011.' });
    assert.equal(motifDe(s), 'exception/-/changement_adresse_ou_relais', s.motif);
  });
});

describe('T13 : reste à l\'équipe', () => {
  it('états où le modèle serait faux (1, 25, 30 non colisé, 70, 90) : exception d\'avant', () => {
    const cas: Partial<CommandeLue>[] = [
      { etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED' }, { etat: 25, etatsColis: [], fulfillment: 'UNFULFILLED' },
      { etat: 30, etatsColis: [], colise: false, fulfillment: 'UNFULFILLED' }, { etat: 70, etatsColis: [70] },
    ];
    for (const c of cas) {
      assert.equal(motifDe(decider(c)), 'exception/-/intention_annulation_sans_flux', JSON.stringify(c));
      assert.equal(motifDe(decider(c, MODIF)), 'exception/-/intention_modification_sans_flux', JSON.stringify(c));
    }
  });
  it('états où le modèle serait faux (90) : une annulation lue sur un colis livré est lue rétractation par les faits (2026-12-01), flux 2 sans veto, sinon le veto d\'annulation', () => {
    const livree: Partial<CommandeLue> = { etat: 90, etatsColis: [90], livreeIlYaJours: 1 };
    assert.equal(motifDe(decider(livree)), 'exception/-/veto_annulMod');
    assert.equal(motifDe(decider(livree, MODIF)), 'exception/-/intention_modification_sans_flux');
  });
  it('annulation à l\'état 1 ou 30 non colisé : urgente (R9)', () => {
    assert.equal(decider({ etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED' }).urgente, true);
    assert.equal(decider({ etat: 30, etatsColis: [], colise: false, fulfillment: 'UNFULFILLED' }).urgente, true);
  });
  it('sans n° : exception d\'avant, jamais T13', () => {
    const s = decider(EN_ROUTE, { texte: 'Bonjour, merci d\'annuler ma commande, je n\'en ai plus besoin.', a: { numero: null }, b: { numero: null } });
    assert.equal(motifDe(s), 'exception/-/intention_annulation_sans_flux');
  });
  it('changement d\'adresse ou de point relais : changement_adresse_ou_relais, jamais T13', () => {
    const textes = [
      'Bonjour, pouvez-vous changer l\'adresse de livraison de ma commande #15432 ?',
      'Bonjour, pouvez-vous livrer ma commande #15432 dans un locker près de chez moi ?',
      'Hello, can you change the shipping address of order #15432 please?',
      'Bonjour, pouvez-vous rediriger ma commande #15432 vers mon bureau ?',
    ];
    for (const texte of textes) {
      const langue = texte.startsWith('Hello') ? { langue: 'en' } : {};
      assert.equal(motifDe(decider(EN_ROUTE, { ...MODIF, texte, passage: texte.slice(9, 40), a: langue, b: langue })), 'exception/-/changement_adresse_ou_relais', texte);
    }
    // Revue du lot 5 : une modification sans marqueur positif de changement de contenu (lieu de livraison sans le mot « adresse ») n'est jamais
    // T13, à 40 comme à 55 ; l'équipe peut encore rediriger. Mutant : garde changementDeContenu (ex-CONTENU_MODIFIE) retirée, ces phrases repassent en T13.
    const lieux = [
      'Bonjour, est-il possible de faire livrer ma commande #15432 chez ma mère ?',
      'Bonjour, pouvez-vous livrer la commande #15432 à mon travail ?',
      'Bonjour, je voudrais changer le lieu de livraison de ma commande #15432.',
      'Bonjour, je ne peux pas retirer mon colis, faites livrer ma commande #15432 ailleurs.',
      // Marqueur de contenu ET lieu (mutant : LIEU_OU_ENVOI retiré) : le lieu l'emporte.
      'Bonjour, pouvez-vous faire livrer les produits de ma commande #15432 chez ma sœur ?',
      // Consignes de livraison avec « ajouter » : l'équipe peut encore les transmettre au transporteur, jamais T13.
      'Bonjour, pouvez-vous ajouter mon numéro de téléphone à ma commande #15432 ?',
      'Bonjour, pouvez-vous rajouter le digicode sur ma commande #15432 ?',
      'Bonjour, pouvez-vous ajouter le nom de ma voisine pour réceptionner ma commande #15432 ?',
      'Hello, can you add my phone number to order #15432?',
      // Mots français proches des jetons anglais (leçon des lexiques) : « production », « coloration » n'ouvrent pas T13.
      'Bonjour, la production de ma commande #15432 est-elle modifiable ?',
      'Bonjour, je voudrais modifier ma commande #15432 pour la coloration.',
    ];
    for (const c of [EN_ROUTE, { ...EN_ROUTE, etat: 55, etatsColis: [55], changementEtatDate: true }]) {
      for (const texte of lieux) {
        const langue = texte.startsWith('Hello') ? { langue: 'en' } : {};
        const s = decider(c, { ...MODIF, texte, passage: texte.slice(9, 40), a: langue, b: langue });
        assert.notEqual(s.codeMessage, 'T13', texte);
        // La voisine qui réceptionne lève aussi un signal de R8 avant la garde : l'équipe lit, motif d'avant.
        const attendu = texte.includes('voisine') ? 'exception/-/signal_verifications_deja_faites' : 'exception/-/intention_modification_sans_flux';
        assert.equal(motifDe(s), attendu, `${c.etat} : ${texte}`);
      }
    }
    // Témoins : un changement de contenu reste T13 ; l'annulation n'exige aucun marqueur.
    for (const texte of [
      'Bonjour, pouvez-vous rajouter une teinte à ma commande #15432 ?', 'Bonjour, je voudrais changer la quantité de ma commande #15432.',
      'Bonjour, pouvez-vous enlever un article de ma commande #15432 ?', 'Hello, can you add one more item to order #15432?',
    ]) {
      const langue = texte.startsWith('Hello') ? { langue: 'en' } : {};
      assert.equal(motifDe(decider(EN_ROUTE, { ...MODIF, texte, passage: texte.slice(9, 40), a: langue, b: langue })), T13, texte);
    }
    // « point relais » lève aussi le signal evenement_transporteur (lexique) : l'équipe lit, jamais T13.
    assert.equal(decider(EN_ROUTE, { ...MODIF, texte: 'Bonjour, pouvez-vous changer le point relais de ma commande #15432 ?' }).codeMessage, null);
  });
  it('colis immobile ou mouvement non daté : exception', () => {
    assert.equal(decider({ ...EN_ROUTE, immobileJO: 3 }).motif, 'trop_tard_colis_immobile');
    assert.equal(decider({ ...EN_ROUTE, immobileJO: null }).motif, 'historique_insuffisant');
    assert.equal(decider({ ...EN_ROUTE, etat: 55, etatsColis: [55], changementEtatDate: false }).motif, 'historique_insuffisant');
    assert.equal(decider({ ...EN_ROUTE, etat: 60, etatsColis: [60], changementEtatDate: undefined }).motif, 'historique_insuffisant');
  });
  it('colisée depuis 2 à 3 jours ouvrés : immobile ; âge inconnu : historique', () => {
    assert.equal(decider({ ...COLISE, ageColisageMinJO: 2, ageColisageMaxJO: 3 }).motif, 'trop_tard_colis_immobile');
    assert.equal(decider({ ...COLISE, ageColisageMinJO: null, ageColisageMaxJO: null }).motif, 'historique_colisage_insuffisant');
    assert.equal(decider({ ...COLISE, ageColisageMinJO: 0, ageColisageMaxJO: 2 }).motif, 'historique_colisage_insuffisant');
  });
  it('colis mêlés (un livré) ou sans colis : etats_colis_non_homogenes', () => {
    assert.equal(decider({ ...EN_ROUTE, etatsColis: [40, 90] }).motif, 'etats_colis_non_homogenes');
    assert.equal(decider({ ...EN_ROUTE, etatsColis: [] }).motif, 'etats_colis_non_homogenes');
  });
  it('colisée mais Shopify expédiée : C9', () => assert.equal(decider({ ...COLISE, fulfillment: 'FULFILLED' }).motif, 'etat_incoherent_futurlog_shopify'));
  it('retour ou remboursement existant : commande_deja_traitee', () => assert.equal(decider({ ...EN_ROUTE, remboursement: true }).motif, 'commande_deja_traitee'));
  it('identité par la seule corroboration : refusée (T13 divulgue le n°)', () => {
    const s = decider({ ...EN_ROUTE, emailIdentique: false }, { corroboration: true });
    assert.equal(motifDe(s), 'exception/-/identite_non_confirmee');
    assert.equal(s.regle, 'R13 c, C7 (T13 divulgue le n°)');
  });
  it('signal de A ou B, famille étrangère : exception', () => {
    assert.equal(decider(EN_ROUTE, { a: { signaux: ['defaut'] } }).codeMessage, null);
    assert.equal(decider(EN_ROUTE, { a: { signaux: ['evenement_transporteur'] }, b: { signaux: ['evenement_transporteur'] } }).motif, 'signal_evenement_transporteur');
    assert.equal(decider(EN_ROUTE, { texte: 'Bonjour, merci d\'annuler ma commande #15432, je me suis trompée de modèle.' }).codeMessage, null);
  });
  it('jamais deux réponses : modèle déjà envoyé dans le fil, envoi récent', () => {
    assert.equal(decider(EN_ROUTE, { entree: (e) => { e.fil.etat = 'AUTO'; e.fil.modeleDejaEnvoye = 'T10'; e.fil.messagesSortants = 1; } }).motif, 'reponse_apres_modele');
    assert.equal(decider(EN_ROUTE, { entree: (e) => { e.historiqueEnvois = [{ modele: 'T11', ilYaJours: 1 }]; } }).motif, 'relance_apres_envoi');
  });
});

const QP = {
  texte: 'Bonjour, le kit découverte contient-il les pads plats et ceux pour la courbure ?', passage: 'le kit découverte contient-il',
  intention: 'autre_sav' as const, a: { numero: null }, b: { numero: null },
};
const formulaire = (cat: string | null) => (e: Entree): void => {
  e.canal = 'formulaire';
  e.categorie = cat;
};
const QPF = { ...QP, entree: formulaire('Question sur un produit') };

describe('T15 : question produit, réponse d\'attente', () => {
  it('formulaire « Question sur un produit », autre_sav, sans n° : T15 sans prénom, envoi permis', () => {
    const s = decider(null, QPF);
    assert.equal(motifDe(s), 'modele_brow_x/T15/question_produit_attente');
    assert.equal(s.prenom, null);
    assert.equal(s.routeAujourdhui, 'modele_brow_x');
    assert.equal(s.modele, 'client-question-produit');
    assert.equal(s.regle, '§3.1 question produit, T15 (2026-11-16)');
  });
  it('prénom jamais posé, même quand Shopify en a un', () => {
    const s = decider({ ...EN_ROUTE, prenom: 'Camille' }, { ...QPF, texte: QP.texte + ' Camille' });
    assert.equal(s.codeMessage, 'T15');
    assert.equal(s.prenom, null);
  });
  it('restent à l\'équipe : intention_autre_sav_sans_flux (ou motif d\'avant)', () => {
    const cas: [string, Options][] = [
      ['e-mail', { ...QP }],
      ['catégorie « Autre demande »', { ...QP, entree: formulaire('Autre demande') }],
      ['catégorie traduite', { ...QP, entree: formulaire('Product question') }],
      ['hors périmètre', { ...QPF, intention: 'hors_perimetre' }],
      ['n° cité', { ...QPF, texte: QP.texte + ' Commande #15432.', a: {}, b: {} }],
      ['n° non ancré', { ...QPF, texte: QP.texte + ' Ma commande 15432.' }],
      ['signal défaut', { ...QPF, a: { numero: null, signaux: ['defaut'] } }],
      ['santé', { ...QPF, texte: 'Bonjour, ce produit provoque une irritation, quel pad choisir ?' }],
      ['famille seule (auto-erreur)', { ...QPF, texte: 'Bonjour, je me suis trompée de modèle de pads, lequel me conseillez-vous ?', passage: 'lequel me conseillez-vous' }],
      ['annulation glissée', { ...QPF, texte: 'Bonjour, le kit contient-il les pads ? Sinon annulez ma commande.', passage: 'le kit contient-il les pads' }],
      ['sous-type lu', { ...QPF, a: { numero: null, sousType: 'colis_vide' }, b: { numero: null, sousType: 'colis_vide' } }],
      ['expéditeur non authentifié', { ...QP, entree: (e) => { formulaire('Question sur un produit')(e); e.expediteur.authentifie = false; } }],
      ['déjà répondu', { ...QP, entree: (e) => { formulaire('Question sur un produit')(e); e.fil.messagesSortants = 1; } }],
    ];
    for (const [nom, o] of cas) {
      const s = decider(null, o);
      assert.equal(s.codeMessage, null, `${nom} : ${s.motif}`);
      assert.notEqual(s.route, 'modele_brow_x', nom);
    }
    assert.equal(decider(null, QP).motif, 'intention_autre_sav_sans_flux');
    assert.equal(decider(null, { ...QP, entree: formulaire('Autre demande') }).motif, 'intention_autre_sav_sans_flux');
  });
});

// Revue finale (2026-11-17, sonde p3) : T13 partait sur une annulation qui évoque un lieu ou un contact, et sur une modification mêlée à une
// correction d'adresse ou de contact, ou qui ne change pas le contenu du colis. Chaque cas : le lieu ou le contact est écrit À CÔTÉ d'un vrai
// changement de contenu (verbe et objet produit), pour que seule la liste visée puisse fermer.
describe('T13, revue finale : lieu, adresse, contact ou hors contenu, quelle que soit l\'intention : jamais T13', () => {
  const sortie = (texte: string, intention: 'annulation' | 'modification', langue = 'fr'): Sortie =>
    decider(EN_ROUTE, { texte, passage: texte.slice(9, 35), intention, a: { langue }, b: { langue } });
  const annulations = [
    'Bonjour, annulez ma commande #15432 ou sinon faites-la livrer chez ma mère.',
    'Bonjour, annulez ma commande #15432, j\'ai déménagé la semaine dernière.',
    'Bonjour, annulez ma commande #15432, j\'ai donné un mauvais numéro de téléphone.',
    'Bonjour, annulez ma commande #15432, je serai absente, ou envoyez-la au bureau.',
    'Bonjour, annulez ma commande #15432, la rue est fausse.',
    'Bonjour, annulez ma commande #15432, je me suis trompée de ville.',
    'Bonjour, annulez ma commande #15432, le code postal est faux.',
    'Bonjour, annulez ma commande #15432, mon tel a changé.',
    'Bonjour, annulez ma commande #15432, mauvais mail.',
    'Hello, please cancel order #15432, I moved to another city.',
    'Hello, please cancel order #15432, wrong phone number.',
    'Hello, please cancel order #15432, the zip is wrong.',
  ];
  for (const texte of annulations) {
    it(`annulation « ${texte} » : changement_adresse_ou_relais`, () => {
      const langue = texte.startsWith('Hello') ? 'en' : 'fr';
      const s = sortie(texte, 'annulation', langue);
      assert.notEqual(s.codeMessage, 'T13');
      assert.equal(s.route, 'exception', s.motif);
    });
  }
  it('annulation et remboursement demandés ensemble : jamais T13 (intention_annulation_sans_flux)', () => {
    assert.equal(motifDe(sortie('Bonjour, annulez ma commande #15432 et remboursez-moi s\'il vous plaît.', 'annulation')), 'exception/-/intention_annulation_sans_flux');
    assert.equal(motifDe(sortie('Bonjour, annulez ma commande #15432 et rendez-moi mon argent.', 'annulation')), 'exception/-/intention_annulation_sans_flux');
  });
  // Contenu ET lieu : le verbe et l'objet produit sont là, seul le lieu ou le contact ferme.
  const mixtes: [string, string][] = [
    ['fr', 'Bonjour, pouvez-vous ajouter un flacon et corriger mon code postal 75012 en 75011 sur ma commande #15432 ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter un article et corriger la ville sur ma commande #15432, c\'est Lyon ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter un article à ma commande #15432 et corriger ma rue, c\'est 12 rue des Lilas ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter un flacon et le code de la porte à ma commande #15432 ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter un tube et le numéro de mon appart à ma commande #15432 ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter un flacon et bât. B esc. 2 à ma commande #15432 ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter un flacon et mon tel à ma commande #15432 ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter un flacon et mon nouvel e-mail à ma commande #15432 ?'],
    ['en', 'Hello, can you add an item and my flat number to order #15432?'],
    ['en', 'Hello, can you add an item and the door code to order #15432?'],
    ['en', 'Hello, can you add an item and fix my postcode on order #15432?'],
    ['en', 'Hello, can you add an item and correct the zip code on order #15432?'],
    ['en', 'Hello, can you add one item, und die Lieferadresse ändern, order #15432?'],
  ];
  for (const [langue, texte] of mixtes) {
    it(`modification « ${texte} » : jamais T13`, () => {
      const s = sortie(texte, 'modification', langue);
      assert.notEqual(s.codeMessage, 'T13');
      assert.equal(s.route, 'exception', s.motif);
    });
  }
  // Pas un changement de contenu : verbe sans objet produit, verbe nié, ou objet hors contenu (paiement, facture, remise, cadeau, échantillon).
  const horsContenu: [string, string][] = [
    ['fr', 'Bonjour, je ne veux rien ajouter, je veux changer le moyen de paiement de ma commande #15432.'],
    ['fr', 'Bonjour, pouvez-vous ajouter mon numéro de TVA sur la facture de ma commande #15432 ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter le nom de ma société sur la facture de ma commande #15432 ?'],
    ['fr', 'Bonjour, pouvez-vous passer ma commande #15432 en express et ajouter un article ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter un mot cadeau dans ma commande #15432 ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter un emballage cadeau avec le flacon de ma commande #15432 ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter mon code promo à ma commande #15432 ?'],
    ['fr', 'Bonjour, pouvez-vous ajouter un échantillon à ma commande #15432 ?'],
    ['fr', 'Bonjour, je ne souhaite pas ajouter de flacon, je voulais juste savoir si ma commande #15432 est modifiable.'],
    ['fr', 'Bonjour, pouvez-vous ajoutter un flacon a ma comande #15432 avec une remise ?'],
    ['en', 'Hello, can you add my discount code to order #15432?'],
    ['en', 'Hello, I do not want to add any item, just change the payment card on order #15432.'],
  ];
  for (const [langue, texte] of horsContenu) {
    it(`modification hors contenu « ${texte} » : intention_modification_sans_flux`, () =>
      assert.equal(motifDe(sortie(texte, 'modification', langue)), 'exception/-/intention_modification_sans_flux'));
  }
  it('témoins : un vrai changement de contenu, sans lieu ni contact, reste T13 (fr, en, objet avant le verbe)', () => {
    for (const [langue, texte] of [
      ['fr', 'Bonjour, pouvez-vous rajouter une teinte à ma commande #15432 ?'],
      ['fr', 'Bonjour, pouvez-vous ajouter un flacon de colle à ma commande #15432 ?'],
      ['fr', 'Bonjour, ma commande #15432 : la teinte, pouvez-vous la changer ?'],
      ['en', 'Hello, can you add one more item to order #15432?'],
    ] as const) {
      assert.equal(motifDe(sortie(texte, 'modification', langue)), T13, texte);
    }
    assert.equal(motifDe(sortie('Bonjour, merci d\'annuler ma commande #15432, elle est déjà expédiée je crois.', 'annulation')), T13);
  });
});

// Revue adverse (2026-11-17) : la branche annulation n'avait aucune condition positive, la modification une paire verbe-objet ; seules des listes
// de lieux et de contacts les arrêtaient. Condition positive : chaque mot dans le vocabulaire fermé de T13 (français, ou anglais). Toute autre
// demande (lieu, personne, contact, fraude, « retirer » au sens d'aller chercher) reste à l'équipe. Sans signal, mixed faux, en route (40).
describe('revue adverse : T13 seulement sur un message réduit à la demande d\'annuler ou de changer le contenu', () => {
  const ADVERSE = (texte: string, intention: 'annulation' | 'modification', langue = 'fr'): Sortie =>
    decider(EN_ROUTE, { texte, passage: texte.slice(9, 35), intention, a: { langue }, b: { langue } });
  const cas: [string, 'annulation' | 'modification', string][] = [
    ['fr', 'annulation', 'Bonjour, annulez ma commande #15432, ou faites-la suivre à mon institut.'],
    ['fr', 'annulation', 'Bonjour, annulez ma commande #15432 ou envoyez-la plutôt à mon salon.'],
    ['fr', 'annulation', 'Bonjour, annulez ma commande #15432 ou faites-la porter à mon boulot.'],
    ['fr', 'annulation', 'Bonjour, annulez ma commande #15432, je ne serai pas à la maison.'],
    ['fr', 'annulation', 'Bonjour, annulez ma commande #15432, au fait mon numéro a changé : 06 11 22 33 44.'],
    ['fr', 'annulation', 'Bonjour, annulez ma commande #15432, mon gsm est faux.'],
    ['fr', 'annulation', 'Bonjour, annulez ma commande #15432 ou mettez-la à l\'attention de ma collègue Julie.'],
    ['fr', 'annulation', 'Bonjour, annulez ma commande #15432, sinon ma sœur la récupérera pour moi.'],
    ['en', 'annulation', 'Hello, please cancel order #15432, or redirect it to my office.'],
    ['en', 'annulation', 'Hi, cancel order #15432 please, nobody will be home to receive it.'],
    ['en', 'annulation', 'Hi, cancel order #15432 please, or have it dropped at my work.'],
    ['en', 'annulation', 'Hi, cancel order #15432 please, or have it left with my mum.'],
    ['es', 'annulation', 'Hola, cancelen el pedido #15432 o envíenlo a mi oficina.'],
    ['es', 'annulation', 'Hola, cancelen el pedido #15432 o mándenlo a casa de mi madre.'],
    ['de', 'annulation', 'Hallo, bitte stornieren Sie Bestellung #15432 oder schicken Sie sie ins Büro.'],
    ['de', 'annulation', 'Hallo, bitte stornieren Sie Bestellung #15432, ich bin umgezogen.'],
    // Fraude : « trop tard » y est faux, la commande contestée est une décision de l'équipe.
    ['fr', 'annulation', 'Bonjour, annulez la commande #15432, ce n\'est pas moi qui l\'ai passée, ma carte a été volée.'],
    ['fr', 'annulation', 'Bonjour, annulez la commande #15432 tout de suite, ma carte bancaire a été piratée.'],
    ['en', 'annulation', 'Hi, cancel order #15432 please, my card was stolen, I did not place it.'],
    ['fr', 'modification', 'Bonjour, pouvez-vous ajouter une teinte à ma commande #15432 et la faire arriver à mon institut ?'],
    ['fr', 'modification', 'Bonjour, pouvez-vous ajouter un flacon à ma commande #15432 et la mettre à l\'attention de Julie ?'],
    ['fr', 'modification', 'Bonjour, pouvez-vous ajouter un tube à ma commande #15432 ? Mon numéro a changé : 06 11 22 33 44.'],
    ['fr', 'modification', 'Bonjour, pouvez-vous ajouter un tube à ma commande #15432 et corriger mon gsm ?'],
    ['fr', 'modification', 'Bonjour, ajoutez un tube à ma commande #15432 et corrigez le c.p. 75012.'],
    ['en', 'modification', 'Hello, can you add a brush to order #15432 and redirect it to my office?'],
    ['en', 'modification', 'Hello, can you add one more bottle to order #15432 and forward it to my work?'],
    ['en', 'modification', 'Hello, please add a glue to order #15432, and leave it with my mum.'],
    ['en', 'modification', 'Hello, please add a glue to order #15432 and drop it at my salon.'],
    ['en', 'modification', 'Hello, please add a glue to order #15432 and add my house number 12.'],
    ['en', 'modification', 'Hello, please add a glue to order #15432 and fix the post code.'],
    // Régression du lot 5 : « retirer le kit » au sens d'aller le chercher (exception à HEAD, T13 avant ce correctif).
    ['fr', 'modification', 'Bonjour, commande #15432 : je souhaite retirer le kit à la poste plutôt que de le recevoir.'],
    ['fr', 'modification', 'Bonjour, pour ma commande #15432 je préfère retirer le kit moi-même à l\'agence Chronopost.'],
    ['fr', 'modification', 'Bonjour, commande #15432 : je viendrai retirer le kit au dépôt.'],
    ['fr', 'modification', 'Bonjour, commande #15432 : je passerai retirer le kit à votre entrepôt demain.'],
    ['fr', 'modification', 'Bonjour, commande #15432 : je souhaite changer le kit de la commande pour le kit complet.'],
    ['fr', 'modification', 'Bonjour, commande #15432 : vous avez remplacé la colle par une autre, je veux changer la colle.'],
  ];
  for (const [langue, intention, texte] of cas) {
    it(`${intention} ${langue} « ${texte} » : exception, jamais T13`, () => {
      const s = ADVERSE(texte, intention, langue);
      assert.equal(s.route, 'exception', `${motifDe(s)} ${s.regle}`);
      assert.notEqual(s.codeMessage, 'T13');
    });
  }
  it('témoins : la demande seule reste T13 (fr, en)', () => {
    for (const [langue, intention, texte] of [
      ['fr', 'annulation', 'Bonjour, merci d\'annuler ma commande #15432, je n\'en ai plus besoin.'],
      ['en', 'annulation', 'Hello, please cancel order #15432, I no longer need it.'],
      ['fr', 'modification', 'Bonjour, pouvez-vous rajouter une teinte à ma commande #15432 ?'],
    ] as const) assert.equal(motifDe(ADVERSE(texte, intention, langue)), T13, texte);
  });
});

// Revue adverse, tour 3 (2026-11-17), point 3 : (1) une fin capitalisée (« Fraude. », « Carte Volée », « Commandée Deux Fois. ») était retirée
// comme signature avant le vocabulaire fermé de T13, seule garde fermée contre la fraude ; (2) la négation n'était lue nulle part en annulation
// (« ne », « n' », « plus », « no longer » au vocabulaire) et sur quatre mots seulement en modification.
describe('revue adverse, tour 3 : T13, fin capitalisée et négation', () => {
  const jamaisT13 = (s: Sortie, texte: string): void => {
    assert.equal(s.route, 'exception', `${texte} : ${motifDe(s)} ${s.regle}`);
    assert.notEqual(s.codeMessage, 'T13', texte);
  };
  const FINS = ['Fraude.', 'Piratage.', 'Usurpation.', 'Commandée Deux Fois.', 'Décès.', 'Arnaque.', 'Doublon.', 'Erreur.', 'Carte Volée.'];
  for (const [nom, c] of [['en route (40)', EN_ROUTE], ['colisée (30)', COLISE]] as const) {
    for (const fin of FINS) {
      it(`annulation, ${nom}, « … #15432. ${fin} » : exception`, () => {
        const texte = `Bonjour, je souhaite annuler ma commande #15432. ${fin}`;
        jamaisT13(decider(c, { texte, passage: texte.slice(9, 35) }), texte);
      });
    }
  }
  for (const texte of [
    'Bonjour, annulez ma commande #15432 !! Fraude !!',
    'Bonjour, je souhaite annuler ma commande #15432.\nCarte Volée',
    'Bonjour, je souhaite annuler ma commande #15432.\n--\nFraude',
  ]) it(`« ${texte.replace(/\n/g, ' / ')} » : exception`, () => jamaisT13(decider(EN_ROUTE, { texte, passage: texte.slice(9, 35) }), texte));
  for (const [intention, langue, texte] of [
    ['annulation', 'fr', 'Bonjour, je ne souhaite plus annuler ma commande #15432, merci.'],
    ['annulation', 'en', 'Hi, I no longer need to cancel my order #15432, thanks.'],
    ['modification', 'fr', 'Bonjour, je ne voudrais plus, s\'il vous plaît, changer la teinte de ma commande #15432, merci.'],
    ['annulation', 'fr', 'Bonjour, je n\'en ai plus besoin d\'annuler ma commande #15432.'],
  ] as const) {
    it(`${intention} « ${texte} » : la demande est retirée, exception`, () =>
      jamaisT13(decider(EN_ROUTE, { texte, passage: texte.slice(9, 35), intention, a: { langue }, b: { langue } }), texte));
  }
  it('témoins : la raison « je n\'en ai plus besoin » (« I no longer need it ») et une signature connue restent T13', () => {
    assert.equal(motifDe(decider(EN_ROUTE)), T13);
    const en = 'Hello, please cancel order #15432, I no longer need it.';
    assert.equal(motifDe(decider(EN_ROUTE, { texte: en, passage: en.slice(7, 30), a: { langue: 'en' }, b: { langue: 'en' } })), T13);
    const signe = 'Bonjour, je souhaite annuler ma commande #15432. Léa Fictive';
    jamaisT13(decider(EN_ROUTE, { texte: signe, passage: signe.slice(9, 35) }), signe);
    const s = decider(EN_ROUTE, { texte: signe, passage: signe.slice(9, 35), entree: (e) => { e.expediteur.nomAffichage = 'Léa Fictive'; } });
    assert.equal(motifDe(s), T13);
  });
});

// Revue adverse, tour 4 (2026-11-17) : le vocabulaire fermé de T13 admettait tout nombre ; un second n° écrit nu (« ma commande 15432, 15433 »),
// un téléphone ou une adresse en chiffres partait en T13. Seul le n° retenu est un nombre admis.
describe('revue adverse, tour 4 : T13, seul le n° retenu est un nombre admis', () => {
  const autre = (p: Partial<AutreCommande>): AutreCommande => ({
    numero: '#15433', etat: 90, colise: false, creeeIlYaJours: 9, expedieeIlYaJours: 7, livreeIlYaJours: 5, ...p,
  });
  const contextes: [string, (e: Entree) => void][] = [
    ['aucune autre commande', () => {}],
    ['15433 livrée il y a 5 jours', (e) => { e.autresCommandes = [autre({})]; }],
    ['15433 annulée', (e) => { e.autresCommandes = [autre({ etat: 6, expedieeIlYaJours: null, livreeIlYaJours: null })]; }],
    ['15433 absente, connue en base', (e) => { e.numerosConnusBase = ['#15433']; }],
  ];
  const cas: [SortieClassifieur['intention'], 'fr' | 'en', string][] = [
    ['annulation', 'fr', 'Bonjour, je voudrais annuler ma commande 15432, 15433, merci.'],
    ['annulation', 'fr', 'Bonjour, je voudrais annuler la commande 15432 15433'],
    ['annulation', 'fr', 'Bonjour, pouvez-vous annuler commande 15432 / 15433 svp'],
    ['annulation', 'fr', 'Bonjour, pouvez-vous annuler commande 15432 + 15433 svp'],
    ['annulation', 'fr', 'Bonjour, je souhaite annuler la commande 15432 - 15433'],
    ['modification', 'fr', 'Bonjour, pouvez-vous ajouter un flacon à ma commande 15432, 15433'],
    ['annulation', 'en', 'Hi, please cancel my order 15432, 15433, thanks'],
    ['annulation', 'en', 'Hi, can you cancel order 15432 15433 please'],
    ['annulation', 'fr', 'Bonjour, je voudrais annuler ma commande 15432, 06 12 34 56 78, merci.'],
    ['annulation', 'fr', 'Bonjour, je voudrais annuler ma commande 15432 : 0612345678'],
    ['annulation', 'fr', 'Bonjour, je voudrais annuler ma commande 15432, +33 6 12 34 56 78'],
    ['modification', 'fr', 'Bonjour, pouvez-vous ajouter un article à ma commande 15432 : 0612345678'],
    ['annulation', 'en', 'Hi, please cancel my order 15432, 07700 900123, thanks'],
    ['modification', 'en', 'Hi, can you add one more item to my order 15432, 07700900123'],
  ];
  for (const [nom, f] of contextes) {
    for (const [intention, langue, texte] of cas) {
      it(`${nom}, ${intention} « ${texte} » : exception, jamais T13`, () => {
        const s = decider(EN_ROUTE, { texte, passage: texte.slice(9, 35), intention, a: { langue }, b: { langue }, entree: f });
        assert.equal(s.route, 'exception', `${texte} : ${motifDe(s)}`);
        assert.notEqual(s.codeMessage, 'T13');
      });
    }
  }
  it('témoins : le n° retenu seul, écrit nu ou avec « # », reste T13 (fr, en)', () => {
    for (const [intention, langue, texte] of [
      ['annulation', 'fr', 'Bonjour, je voudrais annuler ma commande 15432, merci.'],
      ['annulation', 'fr', 'Bonjour, je voudrais annuler ma commande #15432, merci.'],
      ['annulation', 'en', 'Hi, please cancel my order 15432, thanks'],
    ] as const) assert.equal(motifDe(decider(EN_ROUTE, { texte, passage: texte.slice(9, 35), intention, a: { langue }, b: { langue } })), T13, texte);
  });
});

// Arbitrage du 2026-11-17 : un pictogramme est ignoré à la lecture et ne ferme rien (les clientes en écrivent sans cesse).
describe('arbitrage du 2026-11-17 : un pictogramme ne ferme pas le vocabulaire de T13', () => {
  for (const texte of ['Bonjour, je voudrais annuler ma commande 15432 🙏', 'Bonjour, je voudrais annuler ma commande 15432 😊', 'Bonjour, je voudrais annuler ma commande 15432 😡']) {
    it(`« ${texte} » : T13`, () => assert.equal(motifDe(decider(EN_ROUTE, { texte, passage: texte.slice(9, 35) })), T13));
  }
});

// Arbitrage du 2026-11-17 : une signature après une formule de politesse (une ou deux lignes courtes sans verbe) ne ferme rien, même inconnue ;
// un mot de demande dans ces lignes reste lu.
describe('arbitrage du 2026-11-17 : T13, signature après une formule de politesse', () => {
  for (const texte of [
    'Bonjour, je voudrais annuler ma commande 15432.\nCordialement,\nLéa Inconnue',
    'Bonjour, je voudrais annuler ma commande 15432. Merci, Nadia',
    'Bonjour, je voudrais annuler ma commande 15432.\nBonne journée\nMarie Dupont\nInstitut Lune',
  ]) it(`« ${texte.replace(/\n/g, ' / ')} » : T13`, () => assert.equal(motifDe(decider(EN_ROUTE, { texte, passage: texte.slice(9, 35) })), T13));
  for (const texte of [
    'Bonjour, je voudrais annuler ma commande 15432.\nCordialement,\nFraude',
    'Bonjour, je voudrais annuler ma commande 15432.\nCordialement,\nCarte Volée',
    'Bonjour, je voudrais annuler ma commande 15432.\nMerci,\nje veux être remboursée',
    'Bonjour, je voudrais annuler ma commande 15432.\nMerci,\nCommandée Deux Fois',
    'Bonjour, je voudrais annuler ma commande 15432. Merci, Arnaque',
  ]) {
    it(`« ${texte.replace(/\n/g, ' / ')} » : exception, jamais T13`, () => {
      const s = decider(EN_ROUTE, { texte, passage: texte.slice(9, 35) });
      assert.equal(s.route, 'exception', motifDe(s));
      assert.notEqual(s.codeMessage, 'T13');
    });
  }
});

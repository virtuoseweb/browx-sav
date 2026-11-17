// Branchement de T13 (« trop tard ») et de T15 (question produit, réponse d'attente), décisions de Simon du 2026-11-16 (docs/propositions-brow-x.md
// section G, docs/routage.md §3.1). Chemin réel : router() sur une entrée typée. Données synthétiques seulement (n°, prénoms, codes postaux fictifs).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MESSAGES_ATTENTE, MESSAGES_BLOQUES, MODELES, router } from './route.ts';
import type { CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';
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

const motifDe = (s: Sortie): string => `${s.route}/${s.codeMessage ?? '-'}/${s.motif}`;
const T13 = 'modele_brow_x/T13/commande_trop_avancee';
const MODIF = { texte: 'Bonjour, pouvez-vous ajouter un flacon de colle à ma commande #15432 ?', passage: 'ajouter un flacon de colle', intention: 'modification' as const };
const EN_ROUTE: Partial<CommandeLue> = { etat: 40, etatsColis: [40], immobileJO: 1, fulfillment: 'FULFILLED' };
const COLISE: Partial<CommandeLue> = { etat: 30, etatsColis: [30], colise: true, ageColisageMinJO: 0, ageColisageMaxJO: 1, fulfillment: 'UNFULFILLED', immobileJO: null };

describe('codes T13 et T15', () => {
  it('T13 et T15 ouverts (hors MESSAGES_BLOQUES), T15 message d\'attente (T18 l\'est aussi depuis le lot 6), T14 jamais un code', () => {
    assert.ok(!MESSAGES_BLOQUES.includes('T13') && !MESSAGES_BLOQUES.includes('T15'));
    assert.deepEqual(MESSAGES_ATTENTE, ['T15', 'T18']);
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
  it('annulation : en route à 40, 55 et 60 avec un changement daté, colisée depuis 1 jour ouvré au plus', () => {
    const cas: Partial<CommandeLue>[] = [
      EN_ROUTE, { ...EN_ROUTE, etat: 55, etatsColis: [55], changementEtatDate: true }, { ...EN_ROUTE, etat: 60, etatsColis: [60], changementEtatDate: true }, COLISE,
      { ...COLISE, ageColisageMinJO: 1, ageColisageMaxJO: 1 },
    ];
    for (const c of cas) {
      const s = decider(c);
      assert.equal(motifDe(s), T13, JSON.stringify(c));
      assert.equal(s.routeAujourdhui, 'modele_brow_x');
      assert.equal(s.regle, '§3.1 trop tard, T13 (2026-11-16)');
      assert.equal(s.urgente, false);
    }
  });
  it('modification (ajout d\'un article) en route : T13', () => assert.equal(motifDe(decider(EN_ROUTE, MODIF)), T13));
  it('prénom de Shopify cité par la cliente : gardé', () => {
    const s = decider({ ...EN_ROUTE, prenom: 'Camille' }, { texte: 'Bonjour, merci d\'annuler ma commande #15432. Camille' });
    assert.equal(s.codeMessage, 'T13');
    assert.equal(s.prenom, 'Camille');
  });
  it('identité par le code postal cité (voie 2) : T13', () => {
    const s = decider({ ...EN_ROUTE, emailIdentique: false, codePostal: '75011' }, { texte: 'Bonjour, merci d\'annuler ma commande #15432, je n\'en ai plus besoin. Code postal 75011.' });
    assert.equal(motifDe(s), T13, s.motif);
  });
});

describe('T13 : reste à l\'équipe', () => {
  it('états où le modèle serait faux (1, 25, 30 non colisé, 70, 90) : exception d\'avant', () => {
    const cas: Partial<CommandeLue>[] = [
      { etat: 1, etatsColis: [], fulfillment: 'UNFULFILLED' }, { etat: 25, etatsColis: [], fulfillment: 'UNFULFILLED' },
      { etat: 30, etatsColis: [], colise: false, fulfillment: 'UNFULFILLED' }, { etat: 70, etatsColis: [70] }, { etat: 90, etatsColis: [90], livreeIlYaJours: 1 },
    ];
    for (const c of cas) {
      assert.equal(motifDe(decider(c)), 'exception/-/intention_annulation_sans_flux', JSON.stringify(c));
      assert.equal(motifDe(decider(c, MODIF)), 'exception/-/intention_modification_sans_flux', JSON.stringify(c));
    }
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
    // T13, à 40 comme à 55 ; l'équipe peut encore rediriger. Mutant : garde CONTENU_MODIFIE retirée, ces phrases repassent en T13.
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

// Branchement de T10, T11, T12 (docs/routage.md §3.1 lignes A et B, §5.1 ; arbitrages de Simon du 2026-11-15, à confirmer par Brow.X).
// Chemin réel : router() sur une entrée typée. Données synthétiques seulement (n°, liens et adresses fictifs).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BROUILLONS_BROWX, MODELES, NATURE_APRES_T9, router } from './route.ts';
import type { CommandeLue, Entree, Sortie, SortieClassifieur } from './route.ts';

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
    immobileJO: 1, changementEtatDate: true, colisSuivi: colisOk, preuveTransporteur: null, creeeIlYaJours: 3, expedieeIlYaJours: 1,
    livreeIlYaJours: null, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false,
    annulee: false, articleRembourse: false, commandeIncomplete: true, articleRecuEgalLigneCommandee: true, lignes: null, casEnregistre: false,
    emailIdentique: true, codePostal: null, raisonSociale: null, prenom: null, ...p,
  };
}

interface Options {
  texte?: string;
  passage?: string;
  intention?: SortieClassifieur['intention'];
  a?: Partial<SortieClassifieur>;
  b?: Partial<SortieClassifieur>;
  langue?: string;
  corroboration?: boolean;
  entree?: (e: Entree) => void;
}

function decider(c: Partial<CommandeLue> | null, o: Options = {}): Sortie {
  const texte = o.texte ?? 'Bonjour, où en est ma commande #15432 ? Merci de me dire où elle se trouve.';
  const passage = o.passage ?? 'où en est ma commande';
  const intention = o.intention ?? 'suivi_colis';
  const lang = o.langue ?? 'fr';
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
    A: classifieur(intention, passage, { langue: lang, ...o.a }),
    B: classifieur(intention, passage, { langue: lang, ...o.b }),
    commandes: c === null ? {} : { [NUMERO]: commande(c) },
    autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [], doublons: { autresFils: 0, elu: true },
    corroboration: o.corroboration ?? false,
  };
  o.entree?.(e);
  return router(e);
}

const exception = (s: Sortie, motif: string): void => {
  assert.equal(s.route, 'exception', `${s.motif} ${s.regle}`);
  assert.equal(s.motif, motif);
  assert.equal(s.codeMessage, null);
  assert.equal(s.modele, null);
};
const envoi = (s: Sortie, code: 'T10' | 'T11' | 'T12'): void => {
  assert.equal(s.route, 'modele_brow_x', `${s.motif} ${s.regle}`);
  assert.equal(s.codeMessage, code);
  assert.equal(s.modele, MODELES[code]);
  // Décision G1 de Simon (2026-11-16) : ouverts au routeur, la route du jour est la route ; l'envoi reste retenu par les réglages
  // (envoi_actif, mode_cron, mode_flux_1), jamais par le modèle.
  assert.equal(s.routeAujourdhui, 'modele_brow_x');
  assert.deepEqual(s.actions, []);
};
// SUIVI-SANS-LIEN-1202 : T184, T185 et T187 sont en ombre seule (MODELES_OMBRE_SEULE) : route idéale = le modèle, route du jour = l'exception, aucune action.
const ombre = (s: Sortie, code: 'T184' | 'T185' | 'T187'): void => {
  assert.equal(s.route, 'modele_brow_x', `${s.motif} ${s.regle}`);
  assert.equal(s.codeMessage, code);
  assert.equal(s.modele, MODELES[code]);
  assert.equal(s.routeAujourdhui, 'exception');
  assert.deepEqual(s.actions, []);
};

// T10 : commande lue complète (commandeIncomplete: false) et créée il y a au plus un jour ouvré. Décor : en production, commandeLue
// pose commandeIncomplete à true quand GetOrderErrors n'est pas lu ou contient le n° (R10a, jobs/entree.ts) ; jobs/entree.test.ts prouve les deux cas.
const T10 = {
  etat: 25, etatsColis: [] as number[], colise: false, fulfillment: 'UNFULFILLED' as const, expedieeIlYaJours: null, immobileJO: null, colisSuivi: [],
  commandeIncomplete: false, creeeIlYaJO: 1,
};

describe('brouillons de la marque : seuls T19 à T22 se ferment (décision G1 de Simon, 2026-11-16 ; lot 12 ; lot V4 : réglage `brouillons_ouverts`)', () => {
  it('BROUILLONS_BROWX ne ferme que T19 à T22 ; MODELES porte les trois codes', () => {
    // Lot 12 : T19 à T22, brouillons non validés, sont fermés par défaut ; T10 à T12 restent ouverts.
    assert.deepEqual(BROUILLONS_BROWX, ['T19', 'T20', 'T21', 'T22']);
    assert.equal(MODELES.T10, 'client-commande-en-preparation');
    assert.equal(MODELES.T11, 'client-colis-en-acheminement');
    assert.equal(MODELES.T12, 'client-colis-point-relais');
  });
});

describe('T10 : commande en préparation (ligne A)', () => {
  it('états 1, 25 et 30 sans colis : T10', () => {
    for (const etat of [1, 25, 30]) envoi(decider({ ...T10, etat }), 'T10');
  });

  it('« où est ma commande » : suivi_colis, la formulation ne change pas la route', () => {
    envoi(decider({ ...T10 }, { texte: 'Bonjour, où est ma commande #15432 ? Je ne vois rien.', passage: 'où est ma commande' }), 'T10');
  });

  it('commande colisée (35 lu 30) : A2 inchangé, pas T10', () => {
    const s = decider({ ...T10, etat: 30, etatsColis: [30], colise: true, ageColisageMinJO: 0, ageColisageMaxJO: 1 });
    assert.equal(s.codeMessage, 'T1');
    assert.equal(s.route, 'flux_1_A2');
  });

  it('30 avec un colis non colisé (anomalie) : exception d\'avant, pas T10', () => {
    exception(decider({ ...T10, etat: 30, etatsColis: [30], colise: false }), 'trente_non_colise_sans_ligne');
  });

  it('Shopify déjà expédiée : Futurlog et Shopify se contredisent', () => {
    exception(decider({ ...T10, fulfillment: 'FULFILLED' }), 'etat_incoherent_futurlog_shopify');
    exception(decider({ ...T10, fulfillment: 'PARTIALLY_FULFILLED' }), 'etat_incoherent_futurlog_shopify');
  });

  // Garde d'âge (2026-11-16) : la préparation va de 21 h la veille à 15 h, l'enlèvement suit après 16 h (docs/capacites-sav.md) ; une commande
  // encore en 1, 25 ou 30 après plus d'un jour ouvré est une anomalie que l'équipe doit voir. Mutants : seuil à 3, garde retirée.
  it('garde d\'âge : au plus 1 jour ouvré ; au-delà, date illisible ou non lue : exception commande_en_preparation_en_retard', () => {
    envoi(decider({ ...T10, creeeIlYaJO: 0 }), 'T10');
    envoi(decider({ ...T10, creeeIlYaJO: 1 }), 'T10');
    exception(decider({ ...T10, creeeIlYaJO: 2 }), 'commande_en_preparation_en_retard');
    exception(decider({ ...T10, creeeIlYaJO: 3 }), 'commande_en_preparation_en_retard');
    exception(decider({ ...T10, creeeIlYaJO: null }), 'commande_en_preparation_en_retard');
    exception(decider({ ...T10, creeeIlYaJO: undefined }), 'commande_en_preparation_en_retard');
    // Le calendrier ne compte plus : 15 jours calendaires et 1 jour ouvré (lu par jobs/entree.ts) donnent T10.
    envoi(decider({ ...T10, creeeIlYaJours: 15, creeeIlYaJO: 1 }), 'T10');
  });

  it('commande incomplète ou en stock insuffisant (R10), ou non lue : exception commande_en_preparation_incomplete (mutant : retirer la garde)', () => {
    const s = decider({ ...T10, commandeIncomplete: true });
    exception(s, 'commande_en_preparation_incomplete');
    assert.match(s.regle, /R10/);
  });

  it('remboursement ou retour existant : commande déjà traitée, avant T10', () => {
    exception(decider({ ...T10, remboursement: true }), 'commande_deja_traitee');
    exception(decider({ ...T10, retourExistant: true }), 'commande_deja_traitee');
  });

  it('identité douteuse : e-mail différent sans code postal ni raison sociale, exception', () => {
    exception(decider({ ...T10, emailIdentique: false }), 'identite_non_confirmee');
  });

  it('la corroboration seule ne suffit pas : T10 divulgue le n° (mutant : retirer la garde)', () => {
    const s = decider({ ...T10, emailIdentique: false }, { corroboration: true });
    exception(s, 'identite_non_confirmee');
    assert.match(s.regle, /T10 divulgue/);
  });

  it('identité par le code postal cité dans le message : T10', () => {
    envoi(decider({ ...T10, emailIdentique: false, codePostal: '75001' }, { texte: 'Bonjour, où en est ma commande #15432 ? Code postal 75001 merci.' }), 'T10');
  });

  it('deuxième réponse interdite : un modèle déjà envoyé dans le fil, ou un envoi récent au même demandeur', () => {
    exception(decider({ ...T10 }, { entree: (e) => { e.fil.etat = 'AUTO'; e.fil.modeleDejaEnvoye = 'client-commande-en-preparation'; e.fil.messagesSortants = 1; } }), 'reponse_apres_modele');
    exception(decider({ ...T10 }, { entree: (e) => { e.historiqueEnvois = [{ modele: 'client-commande-en-preparation', ilYaJours: 1 }]; } }), 'relance_apres_envoi');
  });

  it('signaux de R8 bloquants : évènement transporteur, autre commande, santé', () => {
    exception(decider({ ...T10 }, { a: { signaux: ['evenement_transporteur'] } }), 'signal_evenement_transporteur');
    exception(decider({ ...T10 }, { b: { signaux: ['autre_commande'] } }), 'signal_autre_commande');
  });

  it('langue : la règle existante, non élargie (espagnol compris, écriture non latine refusée)', () => {
    envoi(decider({ ...T10 }, {
      texte: 'Hola, ¿dónde está mi pedido #15432? Gracias por su ayuda con este pedido.', passage: 'dónde está mi pedido', langue: 'es',
    }), 'T10');
    exception(decider({ ...T10 }, { texte: 'Здравствуйте, где мой заказ #15432 пожалуйста', passage: 'где мой заказ' }), 'ecriture_non_latine');
  });

  it('commande introuvable ou état non relu : exceptions d\'avant', () => {
    exception(decider(null), 'numero_introuvable');
    exception(decider({ ...T10, etatRelu: false }), 'etat_non_relu');
  });
});

describe('T11 : colis en acheminement (ligne B)', () => {
  it('état 40 avec ShippingDate de moins de 2 jours ouvrés : T11', () => {
    for (const immobileJO of [0, 1]) envoi(decider({ etat: 40, immobileJO }), 'T11');
  });

  it('bornes : 2 n\'est ni récent ni immobile : T187 (SUIVI-SANS-LIEN-1202, plus l\'exception mouvement_recent_cas_b), 3 est la ligne C inchangée', () => {
    ombre(decider({ etat: 40, immobileJO: 2 }), 'T187');
    const c = decider({ etat: 40, immobileJO: 3 });
    assert.equal(c.route, 'flux_1_C');
    assert.equal(c.codeMessage, 'T2');
    assert.deepEqual(c.actions, ['F1']);
  });

  it('40 sans ShippingDate lisible : T187 (SUIVI-SANS-LIEN-1202, plus l\'exception historique_insuffisant)', () => {
    ombre(decider({ etat: 40, immobileJO: null }), 'T187');
  });

  it('55 et 60 : mouvement récent seulement avec un changement d\'état daté par nos passages', () => {
    for (const etat of [55, 60]) {
      envoi(decider({ etat, etatsColis: [etat], immobileJO: 0, changementEtatDate: true }), 'T11');
      envoi(decider({ etat, etatsColis: [etat], immobileJO: 1, changementEtatDate: true }), 'T11');
      // première vue (borne basse) : ce n'est pas un mouvement daté
      // SUIVI-SANS-LIEN-1202 : plus d'exception, T187 (pris en charge, ni avancement ni date) ; la ligne C, elle, exige toujours sa preuve.
      ombre(decider({ etat, etatsColis: [etat], immobileJO: 1, changementEtatDate: false }), 'T187');
      ombre(decider({ etat, etatsColis: [etat], immobileJO: 1, changementEtatDate: undefined }), 'T187');
      // sans historique du tout
      ombre(decider({ etat, etatsColis: [etat], immobileJO: null, changementEtatDate: false }), 'T187');
      // au-delà de N : pas de ligne C sans preuve du transporteur (R14 b) ; T187 (jamais « le colis avance »), aucune action
      const sansPreuve = decider({ etat, etatsColis: [etat], immobileJO: 3, changementEtatDate: true });
      ombre(sansPreuve, 'T187');
      assert.deepEqual(sansPreuve.actions, []);
    }
  });

  it('lien de suivi absent : jamais T11, T184 (T11 sans lien, SUIVI-SANS-LIEN-1202) ; avec une demande d\'argent, l\'exception nommée d\'avant', () => {
    for (const colisSuivi of [undefined, [], [{ numeroSuivi: 'SUIVI0001', url: null }]]) {
      const s = decider({ colisSuivi });
      ombre(s, 'T184');
      assert.equal(s.motif, 'colis_en_acheminement_sans_lien');
      assert.equal(s.routeAujourdhui, 'exception');
    }
    exception(decider({ colisSuivi: undefined }, { texte: 'Bonjour, où en est ma commande #15432 ? Sinon je souhaite être remboursée. Camille' }), 'lien_suivi_absent');
  });

  it('lien hors liste, sans le n° de suivi, ou deux colis à liens différents : non conforme', () => {
    // SUIVI-SANS-LIEN-1202 : T184 (jamais le lien refusé dans le texte) ; l'exception nommée d'avant sous une demande d'argent.
    ombre(decider({ colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: 'https://suivi.example/SUIVI0001' }] }), 'T184');
    ombre(decider({ colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: 'https://www.dhl.com/autre' }] }), 'T184');
    ombre(decider({
      etatsColis: [40, 40],
      colisSuivi: [{ numeroSuivi: 'S1', url: 'https://www.dhl.com/S1' }, { numeroSuivi: 'S2', url: 'https://www.dhl.com/S2' }],
    }), 'T184');
    exception(decider({ colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: 'https://suivi.example/SUIVI0001' }] }, { texte: 'Bonjour, où en est ma commande #15432 ? Sinon je souhaite être remboursée. Camille' }), 'lien_suivi_non_conforme');
  });

  it('deux colis au même lien : T11', () => {
    const lien = 'https://www.dhl.com/track?ids=S1,S2';
    envoi(decider({ etatsColis: [40, 40], colisSuivi: [{ numeroSuivi: 'S1', url: lien }, { numeroSuivi: 'S2', url: lien }] }), 'T11');
  });

  it('colis à des étapes différentes (livré et en route) : exception', () => {
    exception(decider({ etat: 40, etatsColis: [40, 90], colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: LIEN }, { numeroSuivi: 'SUIVI0001', url: LIEN }] }), 'etats_colis_non_homogenes');
  });

  it('identité douteuse ou corroboration seule : exception', () => {
    exception(decider({ emailIdentique: false }), 'identite_non_confirmee');
    exception(decider({ emailIdentique: false }, { corroboration: true }), 'identite_non_confirmee');
  });

  it('deuxième réponse interdite', () => {
    exception(decider({}, { entree: (e) => { e.historiqueEnvois = [{ modele: 'client-colis-en-acheminement', ilYaJours: 1 }]; } }), 'relance_apres_envoi');
  });
});

describe('NATURE_APRES_T9 (C11, source unique de seconde_demande, lot 1 du 2026-11-16)', () => {
  it('« demande » : T4, T6, T7, T9 et T16 (photos) ; tout autre code est une réponse', () => {
    assert.deepEqual(Object.entries(NATURE_APRES_T9).filter(([, n]) => n === 'demande').map(([c]) => c).sort(), ['T16', 'T161', 'T164', 'T181', 'T183', 'T24', 'T4', 'T6', 'T7', 'T9']); // RELANCE-PIECES-REPONSE-1221 : T24 redemande les pièces ; // ARTICLE-MANQUANT-SANS-NUMERO-1202 : T183 demande le n°, les pièces et les attestations ; MODELES-MANQUANTS-1202 (2026-12-02) : T181 demande le mode de réexpédition ; NEGO-1201 (2026-12-01) : T161 et T164 demandent produits, quantités et trois précisions
    assert.deepEqual(Object.keys(NATURE_APRES_T9).sort(), Object.keys(MODELES).sort());
  });
});

describe('reprise après T9 (C11) : T10, T11 et T12 sont des actions de la route reprise, permises une fois', () => {
  const apresT9 = (e: Entree): void => { e.fil.etat = 'EN_ATTENTE_PRECISION'; e.fil.modeleDejaEnvoye = 'T9'; e.fil.messagesSortants = 1; };
  // Forme de production (lot 3, 2026-11-16) : etatApresEnvoi('T9') = NOUVEAU, message d'origine non gardé. Un n° seul ne dit pas ce que la
  // cliente demande : exception, jamais T10 (la reprise est appauvrie mais fermée).
  it('forme de production après T9 : « 15432 » seul ne donne jamais T10', () => {
    const production = (e: Entree): void => {
      e.canal = 'reponse_dans_fil'; e.fil.etat = 'NOUVEAU'; e.fil.modeleDejaEnvoye = 'T9'; e.fil.messagesSortants = 1; e.fil.messageOrigine = null;
    };
    for (const texte of ['15432', '#15432']) {
      const s = decider({ ...T10 }, { texte, passage: texte, entree: production });
      assert.equal(s.route, 'exception', `${texte} : ${s.motif}`);
      assert.notEqual(s.codeMessage, 'T10');
    }
  });

  it('fil en attente de précision, modèle T9 envoyé : T10, T11, T12 aboutissent (jamais seconde_demande)', () => {
    envoi(decider({ ...T10 }, { entree: apresT9 }), 'T10');
    envoi(decider({}, { entree: apresT9 }), 'T11');
    envoi(decider({ etat: 70, etatsColis: [70], immobileJO: 1, changementEtatDate: true }, { entree: apresT9 }), 'T12');
  });
});

describe('T12 : colis au point relais (état 70)', () => {
  const C70 = { etat: 70, etatsColis: [70], immobileJO: 1, changementEtatDate: true };

  it('état 70 avec suivi_colis : T12', () => {
    envoi(decider({ ...C70 }), 'T12');
  });

  it('état 70 avec l\'intention point_relais : T12', () => {
    envoi(decider({ ...C70 }, { intention: 'point_relais', texte: 'Bonjour, mon colis #15432 est-il arrivé au point relais ? Merci.', passage: 'est-il arrivé au point relais' }), 'T12');
  });

  it('la mention « point relais » de la cliente ne bloque pas T12 (mutant : retirer la dérogation)', () => {
    const s = decider({ ...C70 }, { texte: 'Bonjour, ma commande #15432 doit être au point relais, où puis-je la retirer ?', passage: 'doit être au point relais' });
    envoi(s, 'T12');
    assert.ok(!s.diagnostic.signaux.includes('evenement_transporteur'));
  });

  it('retrait en difficulté : T12 serait faux, exception nommée quelle que soit la négation (mutant : retirer la garde)', () => {
    const tours = [
      "Bonjour, je n'ai jamais eu de code de retrait pour ma commande #15432, comment la récupérer ?",
      "Bonjour, je n'ai pas reçu le code pour ma commande #15432, que dois-je faire ?",
      'Bonjour, je suis allée chercher ma commande #15432 mais ils ne la trouvent pas.',
      'Bonjour, le commerçant refuse de me donner ma commande #15432 sans code.',
      "Bonjour, ma commande #15432 : le magasin dit qu'il ne l'a pas, pourtant le suivi dit disponible.",
      'Bonjour, je suis passée deux fois pour ma commande #15432, le colis est introuvable.',
      'Hola, mi pedido #15432 está disponible pero no tengo el código de recogida, ¿qué hago?',
      "Bonjour, je n'arrive pas à récupérer ma commande #15432 au point relais.",
      'Bonjour, impossible de retirer ma commande #15432 au point relais.',
      "Bonjour, je n'ai pas pu récupérer ma commande #15432.",
      "Bonjour, je n'arrive pas à la récupérer, ma commande #15432.",
      'Bonjour, je ne peux pas retirer ma commande #15432, que faire ?',
    ];
    for (const texte of tours) {
      for (const intention of ['suivi_colis', 'point_relais'] as const) {
        const langue = texte.startsWith('Hola') ? 'es' : 'fr';
        exception(decider({ ...C70 }, { texte, passage: texte.slice(texte.indexOf(' ') + 1, texte.indexOf(' ') + 25), intention, langue }), 'retrait_en_difficulte');
      }
    }
  });

  it('retrait possible : la garde ne touche ni « où se trouve-t-elle », ni « où puis-je la retirer », ni un code postal cité', () => {
    envoi(decider({ ...C70 }, { texte: 'Bonjour, où se trouve-t-elle, ma commande #15432 ? Merci.', passage: 'où se trouve-t-elle' }), 'T12');
    envoi(decider({ ...C70 }, { texte: 'Bonjour, ma commande #15432 doit être arrivée, où puis-je la retirer ?', passage: 'où puis-je la retirer' }), 'T12');
    envoi(decider({ ...C70 }, { texte: 'Bonjour, ma commande #15432 doit être arrivée, où puis-je la récupérer ?', passage: 'où puis-je la récupérer' }), 'T12');
    envoi(decider({ ...C70 }, { texte: 'Bonjour, ma commande #15432 est-elle arrivée ? Je peux passer la récupérer demain.', passage: 'est-elle arrivée' }), 'T12');
    envoi(decider({ ...C70, emailIdentique: false, codePostal: '75001' }, { texte: 'Bonjour, où en est ma commande #15432 ? Code postal 75001 merci.' }), 'T12');
  });

  it('la garde est propre à T12 : à l\'état 40, « pas reçu le code » garde la route d\'avant (T11)', () => {
    envoi(decider({ etat: 40, immobileJO: 1 }, { texte: 'Bonjour, je n\'ai pas reçu le code de suivi de ma commande #15432, où en est-elle ?', passage: 'où en est-elle' }), 'T11');
  });

  it('un autre mot du signal bloque toujours, même avec « point relais »', () => {
    for (const mot of ['un avis de passage', 'un retour à l\'expéditeur', 'le bureau de poste']) {
      const s = decider({ ...C70 }, { texte: `Bonjour, ma commande #15432 est au point relais mais j'ai reçu ${mot}, merci de répondre.`, passage: 'est au point relais mais' });
      exception(s, 'signal_evenement_transporteur');
    }
  });

  it('« disponible au (ou en) point relais » : le mot « disponible au|en point » du signal bloque toujours (la dérogation ne retire que « point relais »)', () => {
    for (const tour of ['disponible au point relais', 'disponible en point relais', 'au relais']) {
      const s = decider({ ...C70 }, { texte: `Bonjour, ma commande #15432 est ${tour}, où puis-je la retirer ?`, passage: `est ${tour}` });
      exception(s, 'signal_evenement_transporteur');
    }
  });

  it('un signal evenement_transporteur de A ou B bloque toujours (sa cause est inconnue)', () => {
    exception(decider({ ...C70 }, { a: { signaux: ['evenement_transporteur'] } }), 'signal_evenement_transporteur');
    exception(decider({ ...C70 }, { b: { signaux: ['evenement_transporteur'] } }), 'signal_evenement_transporteur');
  });

  it('la dérogation est propre à la route T12 : à l\'état 40, « point relais » bloque comme avant', () => {
    const texte = 'Bonjour, ma commande #15432 doit être au point relais, où puis-je la retirer ?';
    exception(decider({ etat: 40, immobileJO: 1 }, { texte, passage: 'doit être au point relais' }), 'signal_evenement_transporteur');
    exception(decider({ ...T10 }, { texte, passage: 'doit être au point relais' }), 'signal_evenement_transporteur');
  });

  it('point_relais hors état 70 : exception d\'avant, motif inchangé', () => {
    const o = { intention: 'point_relais' as const, texte: 'Bonjour, mon colis #15432 est-il arrivé au point relais ? Merci.', passage: 'est-il arrivé au point relais' };
    for (const etat of [1, 25, 40, 55, 90]) exception(decider({ etat, etatsColis: [etat], immobileJO: 1 }, o), 'intention_point_relais_sans_flux');
  });

  it('point_relais à 70 : toute autre issue garde le motif d\'avant, sauf le lien (T185 sans lien, SUIVI-SANS-LIEN-1202)', () => {
    const o = { intention: 'point_relais' as const, texte: 'Bonjour, mon colis #15432 est-il arrivé au point relais ? Merci.', passage: 'est-il arrivé au point relais' };
    exception(decider({ ...C70, remboursement: true }, o), 'intention_point_relais_sans_flux');
    exception(decider({ ...C70, emailIdentique: false }, { ...o, corroboration: false }), 'intention_point_relais_sans_flux');
    ombre(decider({ ...C70, colisSuivi: [] }, o), 'T185');
  });

  it('lien absent ou non conforme : T185 ; colis mélangés, identité : exceptions nommées', () => {
    ombre(decider({ ...C70, colisSuivi: undefined }), 'T185');
    ombre(decider({ ...C70, colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: 'https://www.dhl.com/xxx' }] }), 'T185');
    exception(decider({ ...C70, colisSuivi: undefined }, { texte: 'Bonjour, où en est ma commande #15432 ? Sinon je souhaite être remboursée. Camille' }), 'lien_suivi_absent');
    exception(decider({ ...C70, etatsColis: [70, 55], colisSuivi: [{ numeroSuivi: 'SUIVI0001', url: LIEN }, { numeroSuivi: 'SUIVI0001', url: LIEN }] }), 'etats_colis_non_homogenes');
    exception(decider({ ...C70, emailIdentique: false }), 'identite_non_confirmee');
    exception(decider({ ...C70, emailIdentique: false }, { corroboration: true }), 'identite_non_confirmee');
  });

  it('remboursement ou retour existant : commande déjà traitée (avant T12)', () => {
    exception(decider({ ...C70, remboursement: true }), 'commande_deja_traitee');
  });

  it('deuxième réponse interdite', () => {
    exception(decider({ ...C70 }, { entree: (e) => { e.historiqueEnvois = [{ modele: 'client-colis-point-relais', ilYaJours: 2 }]; } }), 'relance_apres_envoi');
  });
});

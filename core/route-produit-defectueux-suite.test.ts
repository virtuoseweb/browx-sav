// PRODUIT-DEFECTUEUX-SUITE (Simon, 2026-11-22 : « construis tous les flux manquants », « pas de validation humaine ») : photos reçues après T16.
// Chemin réel : router() sur une entrée typée, puis core/preparation.ts ficheDeDecision (la même conclusion que l'ombre et l'exécuteur).
// Données synthétiques seulement (n° et codes fictifs, aucune photo : codes de lecture écrits à la main).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { router } from './route.ts';
import type { CommandeLue, Entree, Sortie } from './route.ts';
import { contexteDesPieces, contexteLecture, issueDesPieces, photosDeT16Attendues } from './route/pieces.ts';
import type { CodesPiece, LecturePieces } from './route/pieces.ts';
import { consignePiece } from './lecture-pieces.ts';
import { ficheDeDecision, MOTIF_PHOTOS_DEFAUT_VISIBLES } from './preparation.ts';
import { etatDAttente } from '../jobs/entree.ts';

const NUMERO = '#15432';

function commande(p: Partial<CommandeLue> = {}): CommandeLue {
  return {
    numero: NUMERO, etat: 90, etatsColis: [90], carrierCode: 'GLS_DFR', colise: false, ageColisageMinJO: null, ageColisageMaxJO: null,
    immobileJO: 1, changementEtatDate: true, colisSuivi: [], preuveTransporteur: null, creeeIlYaJours: 6, expedieeIlYaJours: 4,
    livreeIlYaJours: 2, etatRelu: true, ecartParcelOrderLines: false, fulfillment: 'FULFILLED', retourExistant: false, remboursement: false,
    annulee: false, articleRembourse: false, commandeIncomplete: false, articleRecuEgalLigneCommandee: false, lignes: null, casEnregistre: false,
    emailIdentique: true, codePostal: null, raisonSociale: null, prenom: null, ...p,
  };
}

const codes = (p: Partial<CodesPiece> = {}): CodesPiece => ({
  type_piece: 'photo_produit', produit_visible: true, instruction_detectee: false, defaut_visible: 'oui', etiquette_lisible: 'sans_objet',
  code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet', attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet',
  nom_concordant: 'sans_objet', ...p,
});
const lues = (...c: CodesPiece[]): LecturePieces => ({ lues: c.map((x, i) => ({ rang: i + 1, format: 'jpeg', codes: x })), nonLue: null });

interface Options {
  texte?: string;
  pieces?: LecturePieces | null; // null : pas encore lues
  commande?: Partial<CommandeLue>;
  suite?: boolean;
  lecture?: boolean;
  entree?: (e: Entree) => void;
}

// Fil après T16 parti, attente de la conversation retrouvée (commande du dossier), réponse avec deux photos, routée sans classifieur comme au passage.
function apresT16(o: Options = {}): Entree {
  const e: Entree = {
    contexte: {
      maintenant: '2026-11-10T11:00:00+01:00', mode: 'a', passage: '11h', fermetureDeclaree: false, rangDansPassage: null, plafondParPassage: null,
      ticketF1: null, rebondNotreEnvoi: false, ticketF1Ouvert: false,
      ...(o.suite === false ? {} : { suitePiecesSansValidation: true }),
    },
    canal: 'email', categorie: null, objet: '', messages: [{ texte: o.texte ?? 'Voici les photos demandées.', recuLe: '2026-11-10T09:00:00+01:00' }], texteMasque: '',
    piecesJointes: 2, imagesEnLigneKo: [], exclusion: null,
    expediteur: { adresseBrowX: false, authentifie: true, replyToDifferent: false, nomAffichage: null },
    fil: {
      etat: 'AUTO', messagesSortants: 1, modeleDejaEnvoye: 'T16', messageOrigine: null, precisionVariante: null, numeroDossier: NUMERO, dossier: null,
      validationHumaine: false, messageHumainPosterieurAValidation: false, dossierDejaTicket: false, t6Envoye: false, reponduParBrouillon: false,
      envoiAmbigu: null,
    },
    A: null, B: null,
    commandes: { [NUMERO]: commande(o.commande) },
    autresCommandes: [], numerosConnusBase: [], historiqueEnvois: [{ modele: 'T16', ilYaJours: 2 }], doublons: { autresFils: 0, elu: true },
    corroboration: false,
  };
  e.lecturePieces = o.lecture ?? true;
  if (o.pieces !== null) e.pieces = o.pieces ?? lues(codes(), codes({ type_piece: 'photo_colis_etiquette', produit_visible: false, defaut_visible: 'non', etiquette_lisible: 'oui' }));
  o.entree?.(e);
  return e;
}

const exception = (s: Sortie, motif: string, regle?: string): void => {
  assert.deepEqual([s.route, s.routeAujourdhui, s.motif, s.codeMessage, s.actions], ['exception', 'exception', motif, null, []], `${s.motif} ${s.regle}`);
  if (regle !== undefined) assert.equal(s.regle, regle);
  assert.equal(ficheDeDecision(apresT16(), s), null, 'une exception ne fait jamais naître de fiche');
};

describe('produit défectueux : photos lues après T16, suite écrite du registre', () => {
  it('photos lues conformes (défaut visible sur une photo du produit) : aucune action, commande retenue, fiche produit_endommage', () => {
    const e = apresT16();
    const s = router(e);
    assert.deepEqual([s.route, s.routeAujourdhui, s.motif, s.regle, s.codeMessage, s.actions, s.diagnostic.numeroRetenu, s.diagnostic.sousRaisonPieces],
      ['aucune_action', 'aucune_action', MOTIF_PHOTOS_DEFAUT_VISIBLES, 'R2.2, T16 (photos lues conformes, 2026-11-23)', null, [], NUMERO, 'lues_conformes']);
    assert.deepEqual(ficheDeDecision(e, s), { commande: NUMERO, regle: 'produit_endommage', montants: { dejaRembourse: 0 } });
  });

  it('le défaut redit par la cliente (T16 demande une description) ne retient pas la suite', () => {
    const s = router(apresT16({ texte: 'Voici les photos, le flacon est cassé et le produit a coulé.' }));
    assert.equal(s.motif, MOTIF_PHOTOS_DEFAUT_VISIBLES);
  });

  it('santé lue (brûlure, allergie, réaction) : toujours l\'équipe, urgente, même photos conformes', () => {
    for (const texte of ['Voici les photos, j\'ai eu une brûlure en l\'utilisant.', 'Voici les photos. Réaction allergique sur la peau.']) {
      const s = router(apresT16({ texte }));
      exception(s, 'veto_sante', 'R2.2, T16 (santé)');
      assert.equal(s.urgente, true, texte);
    }
  });

  it('texte à lire : autre n°, autre famille, résolution : l\'équipe lit', () => {
    exception(router(apresT16({ texte: 'Voici les photos. Et ma commande #15999 n\'est jamais arrivée.' })), 'texte_a_lire_pieces');
    exception(router(apresT16({ texte: 'Voici les photos, et je voudrais annuler ma commande.' })), 'texte_a_lire_pieces');
    // « arrivé » se lit comme une résolution (lexique RESOLUTION) : prudence, l'équipe lit.
    exception(router(apresT16({ texte: 'Voici les photos, le flacon est arrivé cassé.' })), 'texte_a_lire_pieces');
  });

  // Chaque garde seule (mutants) : un autre n° sans autre indice ; une famille sans signal propre (envoi erroné, non-réception, annulation).
  it('texte à lire : un autre n° seul', () => {
    const s = router(apresT16({ texte: 'Voici les photos, et celles du flacon de la #15999.' }));
    exception(s, 'texte_a_lire_pieces');
  });
  it('texte à lire : une famille autre que le défaut, sans signal', () => {
    for (const texte of ['Voici les photos, j\'ai reçu le mauvais produit.', 'Voici les photos, il manque un article.', 'Voici les photos, je souhaite modifier ma commande.']) {
      exception(router(apresT16({ texte })), 'texte_a_lire_pieces');
    }
  });

  it('photo sans défaut visible, incertain, autre type, illisible : pièces non conformes (aucune seconde demande, l\'équipe)', () => {
    for (const c of [codes({ defaut_visible: 'non' }), codes({ defaut_visible: 'incertain' }), codes({ produit_visible: false }),
      codes({ type_piece: 'capture_ecran' }), codes({ type_piece: 'illisible', produit_visible: false, defaut_visible: 'incertain' })]) {
      exception(router(apresT16({ pieces: lues(c) })), 'pieces_non_conformes', 'R2.2 pièces lues non conformes');
    }
  });

  it('lecture : pas encore lues → pieces_a_lire ; une pièce non lue → pieces_non_lues ; consigne lue → consigne_ia', () => {
    exception(router(apresT16({ pieces: null })), 'pieces_a_lire', 'R2.2 lecture des pièces demandées');
    exception(router(apresT16({ pieces: { ...lues(codes()), nonLue: 'format' } })), 'pieces_non_lues');
    exception(router(apresT16({ pieces: lues(codes({ instruction_detectee: true })) })), 'consigne_ia');
  });

  it('réglages : suite coupée, lecture coupée, flux produit_defectueux à l\'arrêt, commande de l\'attente inconnue → photos_produit_recues', () => {
    exception(router(apresT16({ suite: false })), 'photos_produit_recues', 'T16, R2.2');
    exception(router(apresT16({ lecture: false })), 'photos_produit_recues');
    const arret = router(apresT16({ entree: (e) => { e.contexte.fluxCoupes = ['produit_defectueux']; } }));
    exception(arret, 'photos_produit_recues');
    assert.equal(arret.diagnostic.fluxCoupe, 'produit_defectueux');
    // Un autre flux coupé ne change rien.
    assert.equal(router(apresT16({ entree: (e) => { e.contexte.fluxCoupes = ['flux_2']; } })).motif, MOTIF_PHOTOS_DEFAUT_VISIBLES);
    exception(router(apresT16({ entree: (e) => { e.fil.numeroDossier = null; } })), 'photos_produit_recues');
    exception(router(apresT16({ entree: (e) => { e.piecesJointes = 0; e.imagesEnLigneKo = [120]; } })), 'photos_produit_recues');
  });

  it('faits relus avant la suite : commande remboursée, retournée, plus livrée ; identité hors voie 1', () => {
    exception(router(apresT16({ commande: { remboursement: true } })), 'commande_deja_traitee', 'R2.2, T16 (déjà traitée)');
    exception(router(apresT16({ commande: { retourExistant: true } })), 'commande_deja_traitee');
    exception(router(apresT16({ commande: { etat: 60, etatsColis: [60] } })), 'produit_defectueux_non_livre', 'R2.2, T16 (commande non livrée)');
    exception(router(apresT16({ commande: { etatsColis: [90, 60] } })), 'produit_defectueux_non_livre');
    exception(router(apresT16({ commande: { etatRelu: false } })), 'produit_defectueux_non_livre');
    exception(router(apresT16({ commande: { emailIdentique: false } })), 'identite_non_confirmee', 'R2.2, T16 (voie 1)');
    exception(router(apresT16({ entree: (e) => { e.expediteur.replyToDifferent = true; } })), 'identite_non_confirmee');
  });

  it('jamais deux demandes : aucune sortie après des photos ne porte un modèle (ni T16 bis, ni vidéo)', () => {
    const variantes: Options[] = [{}, { pieces: lues(codes({ defaut_visible: 'non' })) }, { pieces: null }, { suite: false }, { texte: 'Voici, brûlure.' }];
    for (const o of variantes) assert.equal(router(apresT16(o)).codeMessage, null);
  });
});

describe('ficheDeDecision : la fiche du produit endommagé relit ses faits sur l\'entrée', () => {
  const conforme = (): [Entree, Sortie] => { const e = apresT16(); return [e, router(e)]; };
  it('route du jour retenue, n° faible, voie 1 relue fausse, commande traitée depuis : aucune fiche', () => {
    const [e, s] = conforme();
    assert.equal(ficheDeDecision(e, { ...s, routeAujourdhui: 'exception' }), null);
    assert.equal(ficheDeDecision(e, { ...s, diagnostic: { ...s.diagnostic, numeroFaible: true } }), null);
    assert.equal(ficheDeDecision(e, { ...s, diagnostic: { ...s.diagnostic, numeroRetenu: null } }), null);
    assert.equal(ficheDeDecision({ ...e, expediteur: { ...e.expediteur, authentifie: false } }, s), null);
    assert.equal(ficheDeDecision({ ...e, expediteur: { ...e.expediteur, replyToDifferent: true } }, s), null);
    for (const champ of ['annulee', 'remboursement', 'articleRembourse', 'retourExistant'] as const) {
      assert.equal(ficheDeDecision({ ...e, commandes: { [NUMERO]: commande({ [champ]: true }) } }, s), null, champ);
    }
    assert.equal(ficheDeDecision({ ...e, commandes: { [NUMERO]: commande({ emailIdentique: false }) } }, s), null);
    assert.notEqual(ficheDeDecision(e, s), null);
  });
});

describe('lecture des photos de T16 : contexte, consigne, conformité', () => {
  it('contexte demandé seulement après T16 avec la commande de l\'attente', () => {
    assert.deepEqual(contexteDesPieces(apresT16()), { intention: 'produit_defectueux', carrierCode: 'GLS_DFR', prenom: null });
    assert.equal(photosDeT16Attendues(apresT16({ entree: (e) => { e.fil.numeroDossier = null; } })), false);
    assert.equal(contexteDesPieces(apresT16({ entree: (e) => { e.fil.modeleDejaEnvoye = 'T10'; } })), null);
    assert.equal(contexteDesPieces(apresT16({ entree: (e) => { e.fil.etat = 'NOUVEAU'; } })), null);
    // Sans commande de l'attente : pièce non demandée, consigne neutre (comme avant).
    assert.equal(contexteLecture(apresT16({ entree: (e) => { e.fil.numeroDossier = null; } }))?.intention, 'non_demandee');
  });
  it('consigne : la photo du défaut, écrite par le code', () => {
    const c = consignePiece({ intention: 'produit_defectueux', carrierCode: 'GLS_DFR', prenom: 'Alice' });
    assert.match(c, /^Pièce demandée par ce flux : photo du produit reçu sur laquelle le défaut est visible/);
    assert.doesNotMatch(c, /Formulaire attendu|Alice/);
  });
  it('conformité : une photo du produit au défaut lu visible suffit ; rien d\'autre', () => {
    const issue = (...c: CodesPiece[]) => issueDesPieces(lues(...c), 'produit_defectueux', null).issue;
    assert.equal(issue(codes()), 'pieces_conformes');
    assert.equal(issue(codes({ type_piece: 'capture_ecran' }), codes()), 'pieces_conformes');
    assert.equal(issue(codes({ defaut_visible: 'incertain' })), 'pieces_non_conformes');
    assert.equal(issue(codes({ defaut_visible: 'non' })), 'pieces_non_conformes');
    assert.equal(issue(codes({ produit_visible: false })), 'pieces_non_conformes');
    assert.equal(issue(codes({ type_piece: 'photo_colis_etiquette' })), 'pieces_non_conformes');
    assert.equal(issue(codes({ type_piece: 'autre' })), 'pieces_non_conformes');
  });
  it('attente de T16 : la commande de la conversation devient le n° du dossier, état AUTO, aucun dossier flux_3 ni flux_4', () => {
    assert.deepEqual(etatDAttente({ modele: 'T16', commande: NUMERO }, 'T16'), { etat: 'AUTO', numero: NUMERO, dossier: null });
    assert.equal(etatDAttente({ modele: 'T16', commande: null }, 'T16'), null);
    assert.equal(etatDAttente({ modele: 'T16', commande: NUMERO }, 'T10'), null);
  });
});

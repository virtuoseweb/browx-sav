// Carte du routeur (docs/application.md §3 bis) : étapes dans l'ordre de core/route.ts, nœuds de décision et leurs sorties, telles
// que chaque décision les enregistre en base (decisions.route, code_message, motif, regle). Aucune logique de décision ici : le
// routeur décide, ce fichier le décrit. core/route/graphe.test.ts relit le source du routeur et vérifie que chaque sortie qu'il peut
// émettre a son nœud, et que chaque nœud correspond à une sortie réelle : le canvas ne peut pas mentir sur le code.
//
// Une sortie est la clé (route, code, motif, règle) : c'est tout ce que la base garde (decisions n'a pas l'étape). Une même clé émise
// à deux endroits du routeur n'a donc qu'un nœud, et un seul compteur ; `aussi` nomme l'autre endroit.
import { REGLE_DOUBLON_PLANIFIE } from '../route.ts';
import { SIGNAUX } from './types.ts';
import type { CodeMessage, Route } from './types.ts';
import type { CodeNouveau } from '../catalogue-modeles.ts';

export interface SortieGraphe {
  route: Route;
  code: CodeMessage | CodeNouveau | null; // code nouveau : fiche du moteur seulement (flux manquants, 2026-11-22)
  motif: string;
  regle: string;
}

// Garde-fous du §3 bis (non éditables) : vetos, doublons, preuves, idempotence, fenêtre d'envoi, liste fermée. Le classement de
// chaque nœud dans ces familles est une lecture du code, à trancher par Simon (docs/application.md §3 bis).
export type GardeFou = 'veto' | 'doublon' | 'preuve' | 'idempotence' | 'fenetre' | 'liste_fermee';

// Branche du routeur propre à une intention (le `switch` du §3.1), à la demande de précision T9 ou à un dossier validé. Le flux d'une
// branche se déduit des sorties d'envoi de ses nœuds (store/canvas.ts), jamais d'une table écrite à la main.
export type Branche =
  | 'suivi_colis' | 'livre_non_recu' | 'retractation' | 'erreur_preparation' | 'annulation' | 'produit_defectueux' | 'partenariat' | 't9' | 'dossier_f2'
  | 'dossier_f3';

export interface Noeud {
  id: string;
  condition: string; // français court : ce que le routeur vérifie
  sorties: readonly SortieGraphe[];
  gardeFou?: GardeFou;
  branche?: Branche;
  aussi?: string; // autre endroit du routeur qui émet la même clé
  // Lot V4 : sortie du moteur de conversation seul (core/route/catalogue.ts, motif propre) : le routeur ne l'émet jamais, la couverture ne la lit donc pas
  // dans son source ; core/route/graphe.test.ts la compare à la fiche du catalogue, dans les deux sens.
  moteur?: true;
}

export interface Etape {
  id: string;
  titre: string;
  diag: readonly string[]; // valeurs de diag.etape posées par le routeur dans cette étape
  noeuds: readonly Noeud[];
  suite?: string; // ce qui suit quand aucun nœud ne sort ; absent : l'étape suivante
}

const x = (motif: string, regle: string): SortieGraphe => ({ route: 'exception', code: null, motif, regle });
const rien = (motif: string, regle: string): SortieGraphe => ({ route: 'aucune_action', code: null, motif, regle });
const envoi = (route: Route, code: CodeMessage | CodeNouveau | null, motif: string, regle: string): SortieGraphe => ({ route, code, motif, regle });

// Familles du §2.1 que familleEtrangere peut rendre, et celles qu'une reprise après T9 peut lever (FAMILLES_ADMISES_T9).
const FAMILLES = ['autoErreur', 'envoiErrone', 'defaut', 'sante', 'nonReception', 'annulMod', 'livreNonRecu'] as const;
const FAMILLES_T9 = ['autoErreur', 'nonReception'] as const;
// produit_defectueux en sort au lot 6 (2026-11-16) : T16 branché ; intention_produit_defectueux_sans_flux reste un libellé historique (décisions en base).
const INTENTIONS_SANS_FLUX = [
  'facture', 'autre_sav', 'hors_perimetre', 'point_relais', 'suivi_retour', 'annulation', 'modification',
] as const;
const EXCLUSIONS = ['reponse_automatique', 'rebond_autre', 'no_reply', 'futurlog', 'notification', 'liste_diffusion', 'spam'] as const;
const DOUTES_T9 = [
  'precision_divergente', 'manques_differents', 'divergence_ab', 'categorie_incompatible', 'veto_autoErreur', 'veto_nonReception', 'numero_absent',
] as const;

export const GRAPHE: readonly Etape[] = [
  {
    id: 'pre_filtre',
    titre: 'Pré-filtres',
    diag: ['pre_filtre'],
    noeuds: [
      { id: 'rebond', condition: 'Rebond d\'un de nos envois', sorties: [x('adresse_client_invalide', 'R15 a')] },
      {
        id: 'exclusion',
        condition: 'Réponse automatique, no-reply, Futurlog, notification, liste, spam',
        sorties: EXCLUSIONS.map((e) => rien(`exclusion_${e}`, '§2 étape 1')),
        gardeFou: 'liste_fermee',
      },
    ],
  },
  {
    id: 'etat_fil',
    titre: 'État du fil',
    diag: ['etat_fil'],
    noeuds: [
      { id: 'adresse-brow-x', condition: 'Message d\'une adresse Brow.X', sorties: [x('adresse_brow_x_reprise_humaine', 'R11 b')] },
      { id: 'merci-apres-reponse', condition: 'Un simple merci après la réponse de l\'équipe', sorties: [rien('remerciement_apres_reponse', 'R11 a, R2.3')], aussi: 'route du jour réglée : cloture_sur_remerciement à auto' },
      { id: 'spam-ancien', condition: 'Message sorti du Spam, plus vieux que la fenêtre lue (14 jours)', sorties: [x('spam_ancien', 'R11 a, SPAM-REMONTE-1223')] },
      { id: 'fil-humain', condition: 'Fil repris par un humain', sorties: [x('fil_humain', 'R11 a')] },
      { id: 'relance-dossier-suivi', condition: 'Relance dans un fil neuf d\'un dossier que l\'équipe suit ailleurs', sorties: [x('relance_dossier_suivi', 'R11 a')] },
      { id: 'fil-clos', condition: 'Fil clos qui se rouvre', sorties: [x('fil_clos_rouvert', 'spec silencieuse : le défaut sûr est l\'humain')] },
      {
        id: 'envoi-ambigu-confirme',
        condition: 'Envoi ambigu, notre message est dans le fil',
        sorties: [rien('ecriture_confirmee_jamais_de_renvoi', '§6 Gmail ambigu')],
        gardeFou: 'idempotence',
      },
      {
        id: 'envoi-ambigu',
        condition: 'Envoi ambigu, issue inconnue',
        sorties: [x('ecriture_ambigue_jamais_de_renvoi', '§6 Gmail ambigu')],
        gardeFou: 'idempotence',
      },
      {
        id: 'brouillon-caduc',
        condition: 'Déjà répondu depuis le brouillon',
        sorties: [rien('brouillon_caduc_deja_repondu', '§4 bis.2 critère d, R11 d')],
        gardeFou: 'idempotence',
      },
    ],
  },
  {
    id: 'lecture_deterministe',
    titre: 'Lectures avant le classifieur',
    diag: ['lecture_deterministe'],
    noeuds: [
      { id: 'texte-masque', condition: 'Texte HTML masqué', sorties: [x('texte_masque', 'R2.1')], gardeFou: 'veto' },
      {
        id: 'consigne-ia',
        condition: 'Consigne adressée à une IA',
        sorties: [x('consigne_ia', 'R2.1')],
        gardeFou: 'veto',
        aussi: 'classification : consigne détectée par A ou B',
      },
      // Signalements (Simon, 2026-11-24) : la menace n'est plus une exception de l'étape 1 (nœud `menace` retiré ; core/signalement.ts après la chaîne).
      { id: 'ecriture', condition: 'Écriture non latine', sorties: [x('ecriture_non_latine', '§2 étape 1')] },
      { id: 'langue-reponse', condition: 'Réponse d\'attente hors des langues comprises', sorties: [x('langue_non_confirmee', '§2 étape 1, R3')] },
    ],
  },
  {
    id: 'dossier_valide',
    titre: 'Dossier validé par l\'équipe',
    diag: ['dossier_valide'],
    noeuds: [
      { id: 'validation-incomplete', condition: 'Validation ou flux du dossier absents', sorties: [x('validation_incomplete', 'R11 c')] },
      { id: 'message-apres-validation', condition: 'Message de l\'équipe après la validation', sorties: [x('envoi_a_faire_a_la_main', 'R11 c, C4')] },
      { id: 'f2-deja-ticket', condition: 'Erreur de produit : ticket déjà ouvert', sorties: [x('dossier_deja_ticket', '§5.3 F2')], gardeFou: 'idempotence', branche: 'dossier_f2' },
      { id: 'f2-deja-traitee', condition: 'Erreur de produit : commande annulée, remboursée ou retournée', sorties: [x('commande_deja_traitee', '§5.3 F2 (déjà traitée)')], branche: 'dossier_f2' },
      { id: 'f2-t5', condition: 'Erreur de produit validée : ticket F2 et T5', sorties: [envoi('flux_3', 'T5', 'dossier_valide_f2_t5', 'R11 c, C10')], branche: 'dossier_f2' },
      { id: 'f3-deja-ticket', condition: 'Livré non reçu : ticket déjà ouvert', sorties: [x('dossier_deja_ticket', '§5.3 F3')], gardeFou: 'idempotence', branche: 'dossier_f3' },
      { id: 'f3-non-relu', condition: 'Commande du dossier non relue', sorties: [x('etat_non_relu', 'R14 a, §5.3 F3')], branche: 'dossier_f3' },
      { id: 'f3-deja-traitee', condition: 'Livré non reçu : commande annulée, remboursée ou retournée', sorties: [x('commande_deja_traitee', '§5.3 F3 (déjà traitée)')], branche: 'dossier_f3' },
      { id: 'f3-non-livre', condition: 'Commande du dossier pas livrée', sorties: [x('f3_exige_statut_livre', '§5.3 F3')], branche: 'dossier_f3' },
      { id: 'f3-seul', condition: 'Livré non reçu validé : ticket F3 seul, aucun e-mail à l\'ouverture', sorties: [envoi('flux_4', null, 'dossier_valide_f3_t8', 'R11 c, flux 4 étape 7')], branche: 'dossier_f3' },
    ],
  },
  {
    id: 'piece_jointe',
    titre: 'Pièce jointe',
    diag: ['piece_jointe'],
    noeuds: [
      { id: 'pieces-texte', condition: 'Pièces attendues, avec un texte à lire', sorties: [x('texte_a_lire_pieces', 'R12 e, R2.2')] },
      { id: 'pieces-a-lire', condition: 'Pièces attendues, lecture ouverte : lues par l\'IA, puis nouveau routage', sorties: [x('pieces_a_lire', 'R2.2 lecture des pièces demandées')] },
      { id: 'pieces-consigne', condition: 'Consigne lue dans une pièce', sorties: [x('consigne_ia', 'R2.1, R2.2 consigne lue dans une pièce')], gardeFou: 'veto' },
      { id: 'pieces-non-lues', condition: 'Pièce non lue (format, taille, nombre, plafond, échec du modèle)', sorties: [x('pieces_non_lues', 'R2.2 pièce non lue')], gardeFou: 'preuve' },
      { id: 'pieces-non-conformes', condition: 'Pièce attendue absente ou non conforme', sorties: [x('pieces_non_conformes', 'R2.2 pièces lues non conformes')] },
      {
        id: 'pieces-rattachees',
        condition: 'Pièces attendues : rattachées pour validation',
        sorties: [envoi('flux_3', null, 'pieces_rattachees', 'R2.2'), envoi('flux_4', null, 'pieces_rattachees', 'R2.2')],
        aussi: 'lecture ouverte : pièces lues conformes (sous-raison lues_conformes)',
      },
      // Point C (Simon, 2026-11-22) : réglage de suite ouvert, pièces lues conformes : la suite du dossier validé, gardes du dossier comprises.
      { id: 'pieces-conformes-f2-t5', condition: 'Pièces lues conformes, suite ouverte : F2 et T5', sorties: [envoi('flux_3', 'T5', 'dossier_valide_f2_t5', 'R2.2, C10 (pièces lues conformes, 2026-11-22)')], branche: 'dossier_f2' },
      { id: 'pieces-conformes-f3', condition: 'Pièces lues conformes, suite ouverte : F3 seul', sorties: [envoi('flux_4', null, 'dossier_valide_f3_t8', 'R2.2, flux 4 étape 7 (pièces lues conformes, 2026-11-22)')], branche: 'dossier_f3' },
      {
        id: 'photos-produit', condition: 'Photos après T16, non lues (commande inconnue, réglage coupé) : à l\'équipe',
        sorties: [x('photos_produit_recues', 'T16, R2.2')], branche: 'produit_defectueux',
        aussi: 'photos après T16 lues : texte à lire (texte_a_lire_pieces), pièces non lues, consigne ou non conformes (mêmes nœuds que les pièces attendues)',
      },
      // PRODUIT-DEFECTUEUX-SUITE (2026-11-23) : photos après T16, lues par l'IA ; défaut visible : fiche de remboursement préparée par l'exécuteur.
      { id: 'photos-sante', condition: 'Photos après T16 : santé lue (allergie, brûlure, réaction)', sorties: [x('veto_sante', 'R2.2, T16 (santé)')], gardeFou: 'veto', branche: 'produit_defectueux' },
      { id: 'photos-non-livre', condition: 'Photos après T16 : commande plus livrée ou état non relu', sorties: [x('produit_defectueux_non_livre', 'R2.2, T16 (commande non livrée)')], branche: 'produit_defectueux' },
      { id: 'photos-deja-traitee', condition: 'Photos après T16 : commande annulée, remboursée ou retournée', sorties: [x('commande_deja_traitee', 'R2.2, T16 (déjà traitée)')], branche: 'produit_defectueux' },
      { id: 'photos-voie', condition: 'Photos après T16 : identité hors voie 1', sorties: [x('identite_non_confirmee', 'R2.2, T16 (voie 1)')], gardeFou: 'preuve', branche: 'produit_defectueux' },
      {
        id: 'photos-defaut-visibles', condition: 'Photos après T16, défaut visible : fiche de remboursement du produit',
        sorties: [rien('photos_defaut_visibles', 'R2.2, T16 (photos lues conformes, 2026-11-23)')], branche: 'produit_defectueux',
      },
      {
        id: 'piece-inattendue-a-lire',
        condition: 'Pièce non demandée, texte menant à un code ouvrable : lue par l\'IA, puis routée',
        sorties: [x('pieces_a_lire', 'R2.2 lecture de la pièce non demandée')],
      },
      {
        id: 'piece-inattendue-a-lire-recours',
        condition: 'Pièce non demandée, texte en exception, recours en ombre : lue puis routée',
        sorties: [x('pieces_a_lire', 'R2.2 lecture de la pièce non demandée, recours')],
      },
      { id: 'piece-inattendue-consigne', condition: 'Consigne lue dans une pièce non demandée', sorties: [x('consigne_ia', 'R2.1, R2.2 consigne lue dans une pièce non demandée')], gardeFou: 'veto' },
      {
        id: 'piece-inattendue',
        condition: 'Pièce jointe inattendue : texte hors liste, lecture coupée ou veto de la pièce',
        sorties: [x('piece_jointe_inattendue', 'R2.2, §4 ligne X')],
        aussi: 'pièce lue sans veto (sous-raison inattendues_neutres) : la route du texte passe, elle ne choisit jamais le modèle',
      },
    ],
  },
  {
    id: 'cloture',
    titre: 'Formule de clôture',
    diag: ['cloture'],
    noeuds: [
      { id: 'formule-en-attente', condition: '« Merci » seul alors qu\'on attend une réponse', sorties: [x('formule_seule_en_attente', 'R3, R2.3')] },
      { id: 'formule-marqueur', condition: '« Merci » avec un point d\'interrogation', sorties: [x('formule_avec_marqueur', 'R12 c')] },
      {
        id: 'formule-clos',
        condition: '« Merci » après un de nos envois : clos',
        sorties: [rien('cloture_formule', 'R2.3')],
        aussi: 'route du jour réglée : cloture_sur_remerciement à auto et conversation au repos',
      },
      { id: 'formule-premier', condition: '« Merci » en premier message', sorties: [x('premier_message_non_clos', 'R12 b')] },
    ],
  },
  {
    id: 'reponse_attendue',
    titre: 'Réponse attendue',
    diag: ['r3_numero', 'r3_precision', 'r3_pieces', 'reponse_apres_modele', 'moins_de_3_mots'],
    noeuds: [
      { id: 'r3-sans-numero', condition: 'N° attendu : ni n° ni pièce', sorties: [x('sans_numero_ni_piece', 'R3')] },
      { id: 'r3-second-numero', condition: 'N° attendu : plusieurs n°', sorties: [x('second_numero', 'R3')] },
      { id: 'r3-resolu', condition: 'N° attendu : le client dit que c\'est résolu', sorties: [x('resolu_probable', 'R3')] },
      { id: 'r3-hors-cadre', condition: 'N° attendu : réponse hors cadre', sorties: [x('reponse_hors_cadre', 'R3')] },
      { id: 'r3-numero-seul', condition: 'Précision attendue : un n° seul ne répond pas', sorties: [x('numero_seul_ne_repond_pas', 'R3 cas 3')] },
      {
        id: 'moins-de-3-mots',
        condition: 'Moins de 3 mots',
        sorties: [x('moins_de_3_mots', 'R2.5')],
        aussi: 'précision attendue : réponse de moins de 3 mots',
      },
      { id: 'r3-pieces', condition: 'Pièces attendues, réponse sans pièce', sorties: [x('reponse_attendue_sans_piece', 'R3, C11, §4 ligne réponse après un autre modèle')] },
      {
        id: 'r3-pieces-relance', condition: 'Pièces attendues, relance sans les pièces : T24, une fois',
        sorties: [
          envoi('flux_3', 'T24', 'pieces_toujours_attendues', 'RELANCE-PIECES-REPONSE-1221, réponse sans les pièces demandées'),
          envoi('flux_4', 'T24', 'pieces_toujours_attendues', 'RELANCE-PIECES-REPONSE-1221, réponse sans les pièces demandées'),
        ],
      },
      {
        id: 'reponse-apres-modele',
        condition: 'Réponse après un de nos modèles',
        sorties: [x('reponse_apres_modele', '§4 ligne réponse après un autre modèle')],
        aussi: 'après T2, T5, T8 ou T66 : seulement après l\'identité, sans réclamation pour ce n°',
      },
      // Étape suite (lot suites, Simon, 2026-11-23, core/suite.ts) : réglage `suite_active` ; coupé, aucun de ces nœuds ne sort.
      { id: 'suite-a-classer', condition: 'Suite : type à lire par le classifieur de suite (motif interne)', sorties: [x('suite_a_classer', 'suite, lecture de la suite')] },
      {
        id: 'suite-remerciement', condition: 'Suite : remerciement, rien à faire', sorties: [rien('suite_remerciement', 'suite, remerciement')],
      },
      {
        id: 'suite-remerciement-attente', condition: 'Suite : remerciement pendant une attente, l\'attente continue',
        sorties: [rien('suite_remerciement_en_attente', 'suite, remerciement (attente)')],
        aussi: 'pièces attendues, réponse sans pièce lue « remerciement »',
      },
      { id: 'suite-attente-continue', condition: 'Suite : pièces annoncées, l\'attente continue', sorties: [rien('suite_attente_continue', 'suite, pièces annoncées (attente)')] },
      { id: 'suite-relance-rembourse', condition: 'Suite : relance, commande déjà remboursée (T44 inactif)', sorties: [x('suite_relance_rembourse', 'suite, relance (table état du dossier)')] },
      { id: 'suite-meme-modele', condition: 'Suite : ce modèle est déjà parti dans ce dossier', sorties: [x('suite_meme_modele', 'suite, invariant 2')], gardeFou: 'idempotence' },
      { id: 'suite-plafond', condition: 'Suite : relance au plafond de réponses du fil (suite_tours_max)', sorties: [x('suite_plafond_tours', 'suite, invariant 4')], gardeFou: 'idempotence' },
    ],
  },
  {
    id: 'classification',
    titre: 'Classification A et B',
    diag: ['classification'],
    noeuds: [
      { id: 'langue', condition: 'Langue non confirmée par le détecteur', sorties: [x('langue_non_confirmee', '§2 étape 1')] },
      { id: 'classification-absente', condition: 'A ou B absent', sorties: [x('classification_absente', '§2 étape 4')] },
      { id: 'intention-inconnue', condition: 'Intention hors de la liste', sorties: [x('intention_inconnue', '§2 étape 4')], gardeFou: 'liste_fermee' },
      { id: 'preuve-invalide', condition: 'Passages cités absents du message', sorties: [x('preuve_invalide', '§2 étape 4')], gardeFou: 'preuve' },
      { id: 'mixed', condition: 'Message mixte', sorties: [x('mixed', '§2 étape 7, R1')] },
      { id: 'fusion', condition: 'Deux demandes, deux modèles distincts sans action : un message (ombre)', sorties: [x('fusion_deux_demandes', 'fusion, directive du 2026-11-23')] },
      { id: 'langue-ab', condition: 'Langue de A ou B différente du détecteur', sorties: [x('langue_non_concordante', '§2 étape 1')] },
      {
        id: 'divergence-lnr',
        condition: 'A ≠ B avec une lecture livré non reçu',
        sorties: [x('divergence_livre_non_recu', '§2 étape 5, §4 point 7, C11')],
        aussi: 'A = B livré non reçu, sous-types différents',
      },
      { id: 'divergence-non-joignable', condition: 'A ≠ B, une lecture injoignable après T9', sorties: [x('divergence_non_joignable', '§2 étape 5, §4 point 7, C11')] },
      { id: 'precision-divergente', condition: 'Un seul manque déclaré, lectures différentes, rien de joignable', sorties: [x('precision_divergente', '§4 point 7')] },
      { id: 'manques-differents', condition: 'Deux manques différents, rien de joignable', sorties: [x('manques_differents', '§4 point 7')] },
      { id: 'divergence-ab', condition: 'A ≠ B (hors autre_sav et hors périmètre), rien de joignable', sorties: [x('divergence_ab', '§2 étape 5, §4 point 7')] },
      { id: 'manques-lnr', condition: 'Livré non reçu : manques différents', sorties: [x('manques_differents_livre_non_recu', '§4 point 1')] },
      { id: 'veto-t9-lnr', condition: 'Livré non reçu : manque autre que le n°', sorties: [x('veto_t9_livre_non_recu', '§5.3 T9, C11')], gardeFou: 'veto' },
      { id: 'divergence-numero', condition: 'N° différent entre A et B, ou n° d\'un seul que le code ne retient pas', sorties: [x('divergence_numero_ab', '§2 étape 5')] },
      { id: 'categorie-inconnue', condition: 'Catégorie du formulaire hors liste', sorties: [x('categorie_inconnue', '§2 étape 1, §3.2 jeu fermé')], gardeFou: 'liste_fermee' },
      { id: 'categorie-incompatible', condition: 'Catégorie incompatible, rien de joignable', sorties: [x('categorie_incompatible', '§3.2')] },
    ],
  },
  {
    id: 'numero',
    titre: 'N° de commande',
    diag: ['numero'],
    noeuds: [
      { id: 'deux-numeros', condition: 'Deux n° de commande', sorties: [x('deux_numeros', '§2 étape 3, R5')] },
      { id: 'ecart-numero', condition: 'N° du classifieur ≠ n° lu par le code', sorties: [x('ecart_numero_schema_code', 'R5')], gardeFou: 'preuve' },
      { id: 'numeros-base', condition: 'Plusieurs n° connus pour ce demandeur', sorties: [x('numeros_connus_multiples', 'R4')] },
    ],
  },
  {
    id: 'doublon',
    titre: 'Doublon et relance',
    diag: ['doublon'],
    noeuds: [
      { id: 'doublon-fil', condition: 'Autre fil du même demandeur', sorties: [rien('doublon_rattache', 'R4, R11 e, R13 b')], gardeFou: 'doublon' },
      { id: 'doublon-planifie', condition: 'Même réponse déjà planifiée sur un autre fil', sorties: [rien('doublon_rattache', REGLE_DOUBLON_PLANIFIE)], gardeFou: 'doublon' },
      { id: 'relance', condition: 'Relance moins de 7 jours après un envoi', sorties: [x('relance_apres_envoi', 'R4, §2 étape 6 bis')], gardeFou: 'doublon' },
    ],
  },
  {
    id: 't9',
    titre: 'Demande de précision T9',
    diag: ['t9'],
    noeuds: [
      { id: 't9-introuvable', condition: 'N° introuvable', sorties: [x('numero_introuvable', 'C6, §2 étape 3')], branche: 't9' },
      {
        id: 't9-numero-donne',
        condition: 'N° déjà donné ou connu',
        sorties: [x('precision_numero_deja_donne', '§4 bis.1, §4 point 7'), x('precision_numero_deja_donne', 'R4, §4 bis.1')],
        branche: 't9',
      },
      { id: 't9-seconde', condition: 'T9 déjà envoyée', sorties: [x('seconde_t9_interdite', '§4 point 5')], gardeFou: 'idempotence', branche: 't9' },
      { id: 't9-pas-premier', condition: 'Pas le premier envoi du fil', sorties: [x('t9_pas_premier_envoi', '§5.3 T9')], branche: 't9' },
      { id: 't9-sante', condition: 'Santé', sorties: [x('veto_sante', '§4 point 4, §5.3 T9')], gardeFou: 'veto', branche: 't9' },
      {
        id: 't9-sous-type',
        condition: 'Sous-type bloquant chez A ou B',
        sorties: [
          x('sous_type_portail_en_echec', 'R8 parcours_deja_tente, §5.3 T9'),
          x('sous_type_article_en_trop', 'R8 veto par les données, §5.3 T9'),
          x('sous_type_colis_vide', 'R8 veto par les données, §5.3 T9'),
        ],
        gardeFou: 'veto',
        branche: 't9',
      },
      { id: 't9-veto-signal', condition: 'Famille ou signal que la reprise ne lève pas', sorties: [x('veto_t9_signal', '§5.3 T9')], gardeFou: 'veto', branche: 't9' },
      {
        id: 't9-remboursement',
        condition: 'Argent rendu demandé (fautes, 5 langues) sans verbe de retour non nié',
        sorties: [x('remboursement_demande', '§4 point 4, liste du point 9 (remboursement)')],
        branche: 't9',
      },
      {
        id: 't9-numero-expediteur',
        condition: 'Question du n° : expéditeur non authentifié ou Reply-To différent',
        sorties: [x('numero_expediteur_non_verifie', '§4 point 7 (numero_absent), R13 a')],
        gardeFou: 'veto',
        branche: 't9',
      },
      { id: 't9-non-ancre', condition: 'N° probable non ancré', sorties: [x('numero_probable_non_ancre', 'R5')], branche: 't9' },
      {
        id: 't9-urgence',
        condition: 'Urgence (annulation, modification, délai)',
        sorties: [x('urgence_prime_sur_precision', '§4 point 4, R9'), x('urgence_prime_sur_precision', '§4 point 4')],
        branche: 't9',
      },
      { id: 't9-reprise', condition: 'La reprise ne pourrait pas aboutir', sorties: [x('t9_reprise_impossible', '§4 point 7, §4 bis.1, C11')], branche: 't9' },
      { id: 't9-veto-vocabulaire', condition: 'Mot hors du vocabulaire fermé de T9', sorties: [x('veto_t9_vocabulaire', '§5.3 T9')], gardeFou: 'veto', branche: 't9' },
      {
        id: 't9-precision',
        condition: 'Demande de précision ouverte',
        sorties: [
          envoi('modele_brow_x', 'T9', 't9_precision', '§4 T9, §5.3 T9'),
          ...DOUTES_T9.map((d) => envoi('modele_brow_x', 'T9', 't9_precision', `§4 point 7 (${d}), §5.3 T9`)),
        ],
        branche: 't9',
      },
      // ARTICLE-MANQUANT-SANS-NUMERO-1202 (décision 47, 2026-12-02) : article manquant lu par A et B sans aucun n° : T183 à la place de T9 puis T4 (ombre seule).
      { id: 't9-article-manquant-sans-numero', condition: 'Article manquant sans aucun n° : un seul message T183 (ombre seule)', sorties: [envoi('modele_brow_x', 'T183', 'article_manquant_sans_numero', '§4 n° absent, T183 (décision 47, ARTICLE-MANQUANT-SANS-NUMERO-1202)')], branche: 'erreur_preparation' },
    ],
  },
  {
    id: 'sans_flux',
    titre: 'Intention sans flux',
    diag: ['table'],
    noeuds: [
      // COLIS-BLOQUE-RUPTURE-1202 (décision 37, 2026-12-02) : question de disponibilité d'un produit dont le stock lu est en rupture (ombre seule).
      { id: 'faq-rupture', condition: 'autre_sav : disponibilité d\'un produit, stock lu en rupture : T38 (ombre)', sorties: [envoi('modele_brow_x', 'T38', 'produit_en_rupture_lu', '§3.1 autre_sav, T38 rupture de stock lue (décision 37, COLIS-BLOQUE-RUPTURE-1202)')] },
      { id: 'faq-douane', condition: 'autre_sav : douane vers la Suisse, sans commande ni n° : T20', sorties: [envoi('modele_brow_x', 'T20', 'info_douane', '§3.1 autre_sav, T20 (lot 12, 2026-11-17)')] },
      { id: 'faq-boutique', condition: 'autre_sav : boutique physique ou retrait sur place, sans n° : T21', sorties: [envoi('modele_brow_x', 'T21', 'boutique_physique', '§3.1 autre_sav, T21 (lot 12, 2026-11-17)')] },
      { id: 'faq-obtention', condition: 'autre_sav : comment obtenir les produits, sans commande ni n° : T22', sorties: [envoi('modele_brow_x', 'T22', 'orientation_commande_site', '§3.1 autre_sav, T22 (lot 12, 2026-11-17)')] },
      { id: 'nego-ambassadrice', condition: 'Ambassadrice affirmée ou débutante, sans n° : T160 (programme complet)', sorties: [envoi('modele_brow_x', 'T160', 'ambassadrice_programme_complet', '§3.1 négociation commerciale, T160 (NEGO-1201, 2026-12-01)')] },
      { id: 'nego-revendeur', condition: 'Professionnel : prix, gros, catalogue (anglais compris), sans n° : T161', sorties: [envoi('modele_brow_x', 'T161', 'revendeur_prix_professionnels', '§3.1 négociation commerciale, T161 (NEGO-1201, 2026-12-01)')] },
      { id: 'partenariat-porteur', condition: 'Partenariat porteur : centre, école, élèves ou volumes : l\'équipe, urgent', sorties: [x('partenariat_porteur', '§3.1 partenariat porteur (PRO-PARTENARIAT-1202, 2026-12-02)')], gardeFou: 'veto' },
      { id: 'nego-code-premiere-commande', condition: 'Code ou remise de première commande, sans n° : T162 (newsletter)', sorties: [envoi('modele_brow_x', 'T162', 'code_premiere_commande', '§3.1 négociation commerciale, T162 (NEGO-1201, 2026-12-01)')] },
      { id: 'nego-geste-commercial', condition: 'Geste commercial sans litige, sans n° : T163 (refus poli)', sorties: [envoi('modele_brow_x', 'T163', 'geste_commercial_refuse', '§3.1 négociation commerciale, T163 (NEGO-1201, 2026-12-01)')] },
      { id: 'nego-formateur', condition: 'Formateur sans éléments fournis, sans n° : T164 (trois questions)', sorties: [envoi('modele_brow_x', 'T164', 'formateur_trois_questions', '§3.1 négociation commerciale, T164 (NEGO-1201, 2026-12-01)')] },
      { id: 'nego-suite', condition: 'Relance après T160 à T163 : T165 (position inchangée)', sorties: [envoi('modele_brow_x', 'T165', 'negociation_position_inchangee', '§3.1 négociation commerciale, T165 (NEGO-1201, 2026-12-01)')] },
      { id: 'facture-tva', condition: 'facture : n° de TVA seul, un candidat valide, voie 1 : T170', sorties: [envoi('modele_brow_x', 'T170', 'facture_tva_a_ajouter', '§3.1 facture, T170 (FACTURE-1201, 2026-12-01)')] },
      { id: 'question-produit', condition: 'Question produit du formulaire, sans n° ni signal : T15 (attente)', sorties: [envoi('modele_brow_x', 'T15', 'question_produit_attente', '§3.1 question produit, T15 (2026-11-16)')] },
      {
        id: 'question-produit-libre', condition: 'autre_sav : question libre sur un produit, choisie par l\'IA : T15 (attente)', moteur: true,
        sorties: [envoi('modele_brow_x', 'T15', 'question_produit_libre', '§3.1 question produit libre, T15 (lot V4)')],
      },
      { id: 'moteur-t33', condition: 'autre_sav : livraison dans un pays renseigné : T33', moteur: true, sorties: [envoi('modele_brow_x', 'T33', 'livraison_zone_oui', '§3.1 moteur, T33 (flux manquants, 2026-11-22)')] },
      { id: 'moteur-t76', condition: 'autre_sav : livraison vers une zone et ses îles renseignées : T76', moteur: true, sorties: [envoi('modele_brow_x', 'T76', 'livraison_zone_et_iles', '§3.1 moteur, T76 (flux manquants, 2026-11-22)')] },
      { id: 'moteur-t36', condition: 'autre_sav : accès à une formation, aucune commande : T36', moteur: true, sorties: [envoi('modele_brow_x', 'T36', 'formation_commande_introuvable', '§3.1 moteur, T36 (flux manquants, 2026-11-22)')] },
      { id: 'moteur-t37', condition: 'autre_sav : se former à une technique, sans commande : T37', moteur: true, sorties: [envoi('modele_brow_x', 'T37', 'orientation_formation', '§3.1 moteur, T37 (flux manquants, 2026-11-22)')] },
      { id: 'moteur-t39', condition: 'autre_sav : usage d\'un produit de la gamme vidéo : T39', moteur: true, sorties: [envoi('modele_brow_x', 'T39', 'faq_usage_video', '§3.1 moteur, T39 (flux manquants, 2026-11-22)')] },
      { id: 'moteur-t51', condition: 'autre_sav : douane payée, livrée hors UE (pays listé) : T51', moteur: true, sorties: [envoi('modele_brow_x', 'T51', 'douane_a_charge_destinataire', '§3.1 moteur, T51 (flux manquants, 2026-11-22)')] },
      { id: 'moteur-t59', condition: 'point_relais : Mondial Relay, colisée chez Futurlog : T59', moteur: true, sorties: [envoi('modele_brow_x', 'T59', 'point_relais_non_modifiable', '§3.1 moteur, T59 (flux manquants, 2026-11-22)')] },
      { id: 'moteur-t32', condition: 'point_relais ou modification : pas encore colisée, aucune adresse écrite : T32', moteur: true, sorties: [envoi('modele_brow_x', 'T32', 'adresse_demandee', '§3.1 moteur, T32 (colisé = trop tard, 2026-12-16)')] },
      { id: 'moteur-t31', condition: 'produit_defectueux, levée defaut_decision : vidéo du défaut demandée : T31', moteur: true, sorties: [envoi('modele_brow_x', 'T31', 'video_defaut_demandee', '§3.1 moteur, T31 (PRO-PARTENARIAT-1202, 2026-12-02)')] },
      { id: 'moteur-t69', condition: 'hors_perimetre : distribution, gammes renseignées : T69', moteur: true, sorties: [envoi('modele_brow_x', 'T69', 'distribution_gammes', '§3.1 moteur, T69 (flux manquants, 2026-11-22)')] },
      { id: 'moteur-t70', condition: 'hors_perimetre : distribution, gammes non renseignées : T70', moteur: true, sorties: [envoi('modele_brow_x', 'T70', 'distribution_infos', '§3.1 moteur, T70 (flux manquants, 2026-11-22)')] },
      { id: 'moteur-t23', condition: 'n° cité introuvable, levée du moteur partout : T23', moteur: true, sorties: [envoi('modele_brow_x', 'T23', 'commande_introuvable_numero', '§2 étape 3, moteur, T23 (2026-11-23)')] },
      { id: 'moteur-t71', condition: 'hors_perimetre : tarifs pro d\'une structure qui forme : T71', moteur: true, sorties: [envoi('modele_brow_x', 'T71', 'partenariat_infos', '§3.1 moteur, T71 (flux manquants, 2026-11-22)')] },
      { id: 'moteur-t86', condition: 'guide d\'utilisation d\'un produit livré : guide numérique : T86', moteur: true, sorties: [envoi('modele_brow_x', 'T86', 'guide_numerique', '§3.1 moteur, T86 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t101', condition: 'demande d\'appel : réponse par e-mail : T101', moteur: true, sorties: [envoi('modele_brow_x', 'T101', 'appel_telephonique_refuse', '§3.1 moteur, T101 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t91', condition: 'avant achat : frais et délai de livraison : T91', moteur: true, sorties: [envoi('modele_brow_x', 'T91', 'livraison_frais_et_delai', '§3.1 moteur, T91 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t14', condition: 'facture sans correction : espace client : T14', moteur: true, sorties: [envoi('modele_brow_x', 'T14', 'facture_espace_client', '§3.1 moteur, T14 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t92', condition: 'facture au nom d\'une société : informations demandées : T92', moteur: true, sorties: [envoi('modele_brow_x', 'T92', 'facture_informations_demandees', '§3.1 moteur, T92 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t93', condition: 'facture à refaire avec n° de TVA : accusé, équipe : T93', moteur: true, sorties: [envoi('modele_brow_x', 'T93', 'facture_a_refaire', '§3.1 moteur, T93 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t94', condition: 'professionnelle : prix du site déjà professionnels : T94', moteur: true, sorties: [envoi('modele_brow_x', 'T94', 'professionnel_prix_du_site', '§3.1 moteur, T94 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t68', condition: 'partenariat sans commande : programme complet : T68', moteur: true, sorties: [envoi('modele_brow_x', 'T68', 'partenariat_programme_complet', '§3.1 moteur, T68 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t95', condition: 'partenaire déjà cliente : message transmis : T95', moteur: true, sorties: [envoi('modele_brow_x', 'T95', 'partenariat_message_transmis', '§3.1 moteur, T95 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t96', condition: 'formation : produits achetés séparément : T96', moteur: true, sorties: [envoi('modele_brow_x', 'T96', 'formation_produits_separes', '§3.1 moteur, T96 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t98', condition: 'code promotionnel refusé : code et panier demandés : T98', moteur: true, sorties: [envoi('modele_brow_x', 'T98', 'code_promo_refuse', '§3.1 moteur, T98 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t100', condition: 'demande de code de réduction : refus poli : T100', moteur: true, sorties: [envoi('modele_brow_x', 'T100', 'code_promo_demande', '§3.1 moteur, T100 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t99', condition: 'frais de retour par zone : T99', moteur: true, sorties: [envoi('modele_brow_x', 'T99', 'frais_retour_par_zone', '§3.1 moteur, T99 (flux manquants, 2026-11-23)')] },
      { id: 'moteur-t110', condition: 'rétractation, livrée depuis 14 jours au plus : retour : T110', moteur: true, sorties: [envoi('modele_brow_x', 'T110', 'retour_dans_le_delai', '§3.1 moteur, T110 (argent, annulation et retour, 2026-11-23)')] },
      { id: 'moteur-t111', condition: 'demande d\'argent ou de retour : transmise à l\'équipe : T111', moteur: true, sorties: [envoi('modele_brow_x', 'T111', 'demande_argent_transmise', '§3.1 moteur, T111 (argent, annulation et retour, 2026-11-23)')] },
      { id: 'moteur-t112', condition: 'annulation, commande pas encore partie : demande reçue : T112', moteur: true, sorties: [envoi('modele_brow_x', 'T112', 'annulation_avant_expedition_recue', '§3.1 moteur, T112 (argent, annulation et retour, 2026-11-23)')] },
      { id: 'moteur-t113', condition: 'annulation, déjà partie : retour après réception : T113', moteur: true, sorties: [envoi('modele_brow_x', 'T113', 'commande_expediee_retour_apres_reception', '§3.1 moteur, T113 (argent, annulation et retour, 2026-11-23)')] },
      { id: 'moteur-t114', condition: 'suivi d\'un remboursement fait : délai de la banque : T114', moteur: true, sorties: [envoi('modele_brow_x', 'T114', 'remboursement_deja_effectue', '§3.1 moteur, T114 (argent, annulation et retour, 2026-11-23)')] },
      { id: 'moteur-t44', condition: 'suivi d\'un remboursement fait, date et montant lus : T44', moteur: true, sorties: [envoi('modele_brow_x', 'T44', 'remboursement_deja_effectue_detaille', '§3.1 moteur, T44 (argent, annulation et retour, 2026-11-23) ; REMB-DETAIL-1218')] },
      { id: 'moteur-t115', condition: 'suivi d\'un retour enregistré : remboursement après contrôle : T115', moteur: true, sorties: [envoi('modele_brow_x', 'T115', 'retour_enregistre_en_attente', '§3.1 moteur, T115 (argent, annulation et retour, 2026-11-23)')] },
      { id: 'moteur-t116', condition: 'demande d\'argent ou de retour sans n° : n° demandé : T116', moteur: true, sorties: [envoi('modele_brow_x', 'T116', 'numero_demande_argent', '§3.1 moteur, T116 (argent, annulation et retour, 2026-11-23)')] },
      // Signalements (2026-11-24) : accusés choisis par le recours (ou fusionnés devant la réponse de fond par core/signalement.ts).
      { id: 'moteur-t140', condition: 'plainte ou mécontentement : excuses et prise en charge : T140', moteur: true, sorties: [envoi('modele_brow_x', 'T140', 'plainte_accusee', '§3.1 moteur, T140 (signalements, 2026-11-24)')] },
      { id: 'moteur-t141', condition: 'menace : dossier suivi par un responsable, voie de recours : T141', moteur: true, sorties: [envoi('modele_brow_x', 'T141', 'menace_accusee', '§3.1 moteur, T141 (signalements, 2026-11-24)')] },
      { id: 'moteur-t142', condition: 'paiement contesté ou opposition : vérification : T142', moteur: true, sorties: [envoi('modele_brow_x', 'T142', 'paiement_conteste_accuse', '§3.1 moteur, T142 (signalements, 2026-11-24)')] },
      { id: 'moteur-t143', condition: 'montant cité ou double prélèvement : paiement vérifié : T143', moteur: true, sorties: [envoi('modele_brow_x', 'T143', 'montant_verifie', '§3.1 moteur, T143 (signalements, 2026-11-24)')] },
      // Questions produit (2026-11-23) : à la place de l'attente T15 quand le sujet est lu (repli T15 sinon).
      { id: 'moteur-t120', condition: 'question produit : mode d\'emploi ou protocole : T120', moteur: true, sorties: [envoi('modele_brow_x', 'T120', 'question_produit_protocole', '§3.1 moteur, T120 (questions produit, 2026-11-23)')] },
      { id: 'moteur-t121', condition: 'question produit : temps de pose : T121', moteur: true, sorties: [envoi('modele_brow_x', 'T121', 'question_produit_temps_de_pose', '§3.1 moteur, T121 (questions produit, 2026-11-23)')] },
      { id: 'moteur-t122', condition: 'question produit : résultat décevant, causes possibles : T122', moteur: true, sorties: [envoi('modele_brow_x', 'T122', 'question_produit_resultat_decevant', '§3.1 moteur, T122 (questions produit, 2026-11-23)')] },
      { id: 'moteur-t123', condition: 'question produit : choix d\'une gamme, par quoi commencer : T123', moteur: true, sorties: [envoi('modele_brow_x', 'T123', 'question_produit_choix_gamme', '§3.1 moteur, T123 (questions produit, 2026-11-23)')] },
      { id: 'moteur-t124', condition: 'question produit : composition ou ingrédients : T124', moteur: true, sorties: [envoi('modele_brow_x', 'T124', 'question_produit_composition', '§3.1 moteur, T124 (questions produit, 2026-11-23)')] },
      { id: 'moteur-t125', condition: 'question produit : compatibilité entre produits : T125', moteur: true, sorties: [envoi('modele_brow_x', 'T125', 'question_produit_compatibilite', '§3.1 moteur, T125 (questions produit, 2026-11-23)')] },
      { id: 'moteur-t126', condition: 'question produit : conservation après ouverture : T126', moteur: true, sorties: [envoi('modele_brow_x', 'T126', 'question_produit_conservation', '§3.1 moteur, T126 (questions produit, 2026-11-23)')] },
      { id: 'moteur-t127', condition: 'question produit : disponibilité ou retour en stock, sans date : T127', moteur: true, sorties: [envoi('modele_brow_x', 'T127', 'question_produit_disponibilite', '§3.1 moteur, T127 (questions produit, 2026-11-23)')] },
      { id: 'moteur-t128', condition: 'question produit : formation nécessaire ou proposée : T128', moteur: true, sorties: [envoi('modele_brow_x', 'T128', 'question_produit_formation', '§3.1 moteur, T128 (questions produit, 2026-11-23)')] },
      { id: 'demarchage-sans-reponse', condition: 'hors_perimetre : offre de service, sans commande', sorties: [rien('demarchage_sans_reponse', '§3.1 hors périmètre, démarchage (Simon, 2026-11-22)')] },
      { id: 'intention-sans-flux', condition: 'Intention sans flux automatique', sorties: INTENTIONS_SANS_FLUX.map((i) => x(`intention_${i}_sans_flux`, '§3.1')) },
      { id: 'sans-demande-etranger', condition: 'Sans demande, message étranger', sorties: [x('sans_demande_non_close', '§3.1, R12 b, §2 étape 1')] },
      { id: 'sans-demande-clos', condition: 'Sans demande, sans marqueur : clos', sorties: [rien('sans_demande_clos', '§3.1 sans_demande, R12 b')] },
      { id: 'sans-demande', condition: 'Sans demande, avec un marqueur', sorties: [x('sans_demande_non_close', '§3.1, R12 b')] },
    ],
  },
  {
    id: 'vetos',
    titre: 'Vetos et signaux',
    diag: ['vetos'],
    noeuds: [
      { id: 'veto-famille', condition: 'Famille étrangère à l\'intention', sorties: FAMILLES.map((f) => x(`veto_${f}`, '§2.1')), gardeFou: 'veto' },
      { id: 'veto-famille-c11', condition: 'Famille levable, intention injoignable après T9', sorties: FAMILLES_T9.map((f) => x(`veto_${f}`, '§2.1, C11')), gardeFou: 'veto' },
      { id: 'signal', condition: 'Signal R8 qui bloque l\'action', sorties: SIGNAUX.map((s) => x(`signal_${s}`, 'R8')), gardeFou: 'veto' },
      {
        id: 'sous-type',
        condition: 'Sous-type bloquant',
        sorties: [
          x('sous_type_portail_en_echec', 'R8 parcours_deja_tente'),
          x('sous_type_article_en_trop', 'R8 veto par les données, §3.1'),
          x('sous_type_colis_vide', 'R8 veto par les données, §3.1'),
        ],
        gardeFou: 'veto',
      },
    ],
  },
  {
    id: 'partenariat',
    titre: 'Partenariat déclaré (T18)',
    diag: ['table'],
    noeuds: [
      {
        id: 'partenariat-conversation',
        condition: 'Partenariat : conversation déjà ouverte (« Re: » hors notification)',
        sorties: [x('conversation_en_cours', '§3.1 hors périmètre partenariat, T18 (conversation en cours)')],
        branche: 'partenariat',
        aussi: 'fil déjà répondu ou pas nouveau',
      },
      { id: 'partenariat-expediteur', condition: 'Partenariat : expéditeur non authentifié ou Reply-To différent', sorties: [x('partenariat_expediteur_non_verifie', '§3.1 hors périmètre partenariat, T18 (R13 a)')], gardeFou: 'preuve', branche: 'partenariat' },
      { id: 'partenariat-demarchage', condition: 'Partenariat : offre de vente, de service, ou voix d\'une entreprise', sorties: [x('demarchage_commercial', '§3.1 hors périmètre partenariat, T18 (démarchage)')], gardeFou: 'veto', branche: 'partenariat' },
      { id: 'partenariat-commande', condition: 'Partenariat : un n° de commande cité ou connu', sorties: [x('partenariat_avec_commande', '§3.1 hors périmètre partenariat, T18 (n° de commande)')], branche: 'partenariat' },
      { id: 'partenariat-t18', condition: 'Créatrice qui propose, sans négation, argent ni « ? », vocabulaire de T18 : T18', sorties: [envoi('modele_brow_x', 'T18', 'partenariat_reponse_attente', '§3.1 hors périmètre partenariat, T18 (G1, 2026-11-16)')], branche: 'partenariat' },
    ],
  },
  {
    id: 'sans_numero',
    titre: 'Sans n° de commande',
    diag: ['table'],
    noeuds: [
      {
        id: 't6-deja',
        condition: 'Livré non reçu : e-mail A déjà envoyé',
        sorties: [x('t6_deja_envoye', '§5.3 T6')],
        gardeFou: 'idempotence',
        branche: 'livre_non_recu',
        aussi: 'fil en attente du n°',
      },
      { id: 't6-non-ancre', condition: 'Livré non reçu : n° probable non ancré', sorties: [x('numero_probable_non_ancre', 'R5, §5.3 T6')], branche: 'livre_non_recu' },
      { id: 't6-base', condition: 'Livré non reçu : n° connu en base', sorties: [x('numero_connu_base', 'R4, §5.3 T6')], branche: 'livre_non_recu' },
      // MODELES-MANQUANTS-1202 (décision 30, 2026-12-02) : référence d'une autre enseigne, aucun n° Brow.X lu ni connu, historique vide (ombre seule).
      { id: 'erreur-enseigne', condition: 'N° d\'une autre enseigne, aucune commande : T182 (ombre seule)', sorties: [envoi('modele_brow_x', 'T182', 'erreur_enseigne', '§4 n° absent, T182 (décision 30, MODELES-MANQUANTS-1202)')] },
      { id: 't6', condition: 'Livré non reçu sans n° : e-mail A', sorties: [envoi('modele_brow_x', 'T6', 'e_mail_a_numero_absent', '§4 e-mail A, T6')], branche: 'livre_non_recu' },
      { id: 'numero-absent', condition: 'N° absent, T9 impossible', sorties: [x('numero_absent', '§4 ligne n° absent, C11')] },
    ],
  },
  {
    id: 'donnees',
    titre: 'Commande lue',
    diag: ['donnees'],
    noeuds: [
      { id: 'introuvable', condition: 'N° introuvable', sorties: [x('numero_introuvable', '§2 étape 3, §4')] },
      { id: 'non-relu', condition: 'État non relu (sauf suivi lu chez le transporteur)', sorties: [x('etat_non_relu', 'R14 a')], gardeFou: 'preuve' },
      { id: 'transporteur-inconnu', condition: 'Code transporteur inconnu', sorties: [x('code_transporteur_inconnu', 'C15')], gardeFou: 'liste_fermee' },
      { id: 'state-inconnu', condition: 'Code d\'état Futurlog inconnu', sorties: [x('state_code_inconnu', 'C15')], gardeFou: 'liste_fermee' },
      { id: 'deja-traitee', condition: 'Autre cas déjà enregistré', sorties: [x('commande_deja_traitee', 'R11 f')], gardeFou: 'doublon' },
      { id: 'annulee', condition: 'Commande annulée', sorties: [x('commande_annulee', '§3.1')] },
      { id: 'reference-etrangere', condition: 'Date étrangère, sauf suivi au n° écrit sans autre commande', sorties: [x('reference_temporelle_non_verifiee', 'R5, §2 étape 1')] },
      { id: 'reference-incompatible', condition: 'Date incompatible, sauf date de commande au n° écrit seul', sorties: [x('reference_temporelle_incompatible', 'R5')] },
      { id: 'pas-la-plus-recente', condition: '« Dernière commande » : une plus récente existe', sorties: [x('pas_la_plus_recente', 'R5, R4')] },
      { id: 'faible-hors-fenetre', condition: 'N° faible hors fenêtre', sorties: [x('numero_faible_hors_fenetre', 'R5')] },
      { id: 'voisine', condition: 'N° écrit à un chiffre près d\'une autre commande', sorties: [x('commande_concurrente_plausible', 'R6, §12 a (chiffres voisins)')] },
      { id: 'concurrente', condition: 'Autre commande plausible, n° non ancré, ou plusieurs commandes évoquées', sorties: [x('commande_concurrente_plausible', 'R6')] },
      { id: 'identite', condition: 'Identité non confirmée', sorties: [x('identite_non_confirmee', 'R13 c, §4 ligne rétractation identité non confirmée')], gardeFou: 'preuve' },
    ],
  },
  {
    id: 'table',
    titre: 'Intention × état réel',
    diag: ['table'],
    noeuds: [
      // Série 5, T66 (lot conversation, D-C4) : réclamation F1, F2 ou F3 ouverte pour la commande, identité confirmée.
      { id: 'reclamation-renvoi', condition: 'Réclamation ouverte, commande renvoyée depuis', sorties: [x('etat_sans_ligne', 'série 5, T66, commande renvoyée depuis (RENVOI-SUIVI-1223)')] },
      { id: 'reclamation-deja', condition: 'Réclamation ouverte : T66 déjà envoyée', sorties: [x('reclamation_deja_repondue', 'série 5, T66')], gardeFou: 'idempotence' },
      { id: 'reclamation-mail', condition: 'Réclamation ouverte : mail de Futurlog reçu depuis', sorties: [x('reclamation_mail_futurlog_recu', 'série 5, T66')] },
      { id: 'reclamation-faible', condition: 'Réclamation ouverte, n° non ancré', sorties: [x('reclamation_commande_non_ancree', 'série 5, T66')], gardeFou: 'preuve' },
      {
        id: 'reclamation-autre',
        condition: 'Réclamation ouverte, autre demande ou signal',
        sorties: [x('reclamation_ouverte_autre_demande', 'série 5, T66')],
        gardeFou: 'veto',
        aussi: 'toute autre sortie hors exception avec une réclamation lue (doublon, T9, autre modèle)',
      },
      {
        id: 'reclamation-t66',
        condition: 'Réclamation ouverte, demande d\'avancement : T66',
        sorties: [
          envoi('flux_1_C', 'T66', 'reclamation_en_cours', 'série 5, T66'),
          envoi('flux_3', 'T66', 'reclamation_en_cours', 'série 5, T66'),
          envoi('flux_4', 'T66', 'reclamation_en_cours', 'série 5, T66'),
        ],
      },
      {
        id: 'ecart-lignes',
        condition: 'Écart colis / lignes de commande',
        sorties: [x('ecart_parcel_lines_autre_intention', '§3.1 dernier paragraphe, R7')],
        aussi: 'rétractation, commande livrée ; produit défectueux (T16)',
      },
      { id: 'suivi-t10-incoherent', condition: 'Suivi, état 1, 25 ou 30 sans colis, mais Shopify expédiée', sorties: [x('etat_incoherent_futurlog_shopify', '§3.1 A, C9')], branche: 'suivi_colis' },
      // 2026-11-16 : la garde calendaire (commande_en_preparation_trop_ancienne, 15 jours) n'est plus émise ; son libellé reste (décisions en base).
      { id: 'suivi-t10-retard', condition: 'Suivi, commande encore en préparation après plus d\'un jour ouvré, ou sans date', sorties: [x('commande_en_preparation_en_retard', '§3.1 A (au plus 1 jour ouvré, 2026-11-16)')], branche: 'suivi_colis' },
      { id: 'suivi-t10-incomplete', condition: 'Suivi, commande en préparation incomplète, en stock insuffisant ou non lue (R10)', sorties: [x('commande_en_preparation_incomplete', '§3.1 A, R10')], gardeFou: 'preuve', branche: 'suivi_colis' },
      { id: 'suivi-t10-identite', condition: 'Suivi, commande en préparation : identité par le n° exclu (T10 le divulgue)', sorties: [x('identite_non_confirmee', 'R13 c, C7 (T10 divulgue le n°)')], gardeFou: 'preuve', branche: 'suivi_colis' },
      { id: 'suivi-t10', condition: 'Suivi, commande en préparation : T10', sorties: [envoi('modele_brow_x', 'T10', 'commande_en_preparation', '§3.1 A, T10 (2026-11-15)')], branche: 'suivi_colis' },
      { id: 'suivi-t12-retrait', condition: 'Point relais : retrait impossible pour la cliente (code, refus, introuvable)', sorties: [x('retrait_en_difficulte', '§3.1 suivi 70, T12 (retrait en difficulté, 2026-11-16)')], gardeFou: 'veto', branche: 'suivi_colis' },
      { id: 'suivi-t12-colis', condition: 'Point relais : colis à des états différents', sorties: [x('etats_colis_non_homogenes', '§3.1 suivi 70, T12')], branche: 'suivi_colis' },
      { id: 'suivi-t12-identite', condition: 'Point relais : identité par le n° exclu (T12 le divulgue)', sorties: [x('identite_non_confirmee', 'R13 c, C7 (T12 divulgue le n°)')], gardeFou: 'preuve', branche: 'suivi_colis' },
      { id: 'suivi-t12-lien-absent', condition: 'Point relais : lien de suivi absent', sorties: [x('lien_suivi_absent', '§3.1 suivi 70, T12 (lien de suivi, 2026-11-15)')], gardeFou: 'liste_fermee', branche: 'suivi_colis' },
      { id: 'suivi-t12-lien', condition: 'Point relais : lien de suivi non conforme', sorties: [x('lien_suivi_non_conforme', '§3.1 suivi 70, T12 (lien de suivi, 2026-11-15)')], gardeFou: 'liste_fermee', branche: 'suivi_colis' },
      { id: 'suivi-t12', condition: 'Point relais : T12', sorties: [envoi('modele_brow_x', 'T12', 'colis_au_point_relais', '§3.1 suivi 70, T12 (2026-11-15)')], branche: 'suivi_colis' },
      // SUIVI-SANS-LIEN-1202 (décision 49, 2026-12-02) : sans lien de suivi conforme, les variantes sans lien de T12, T150 et T11 ; T187 sans historique (ombre seule).
      { id: 'suivi-t185', condition: 'Point relais, sans lien de suivi conforme : T185 (ombre seule)', sorties: [envoi('modele_brow_x', 'T185', 'colis_au_point_relais_sans_lien', '§3.1 suivi 70, T185 sans lien de suivi (décision 49, SUIVI-SANS-LIEN-1202)')], branche: 'suivi_colis' },
      // MODELES-MANQUANTS-1202 (décision 29, 2026-12-02) : retour Futurlog annoncé et non-retrait écrit, premier message : T181 (ombre seule).
      { id: 'suivi-non-retire', condition: 'Non retiré, retour Futurlog annoncé : T181 (ombre seule)', sorties: [envoi('modele_brow_x', 'T181', 'colis_non_retire_revenu', '§3.1 suivi, T181 (décision 29, MODELES-MANQUANTS-1202)')], branche: 'suivi_colis' },
      // SUIVI-COLIS-1202 (décision 27, 2026-12-02) : état lu chez le transporteur (Shopify UPS, page Colis Privé), aux sorties « état non relu » et
      // « suivi 90 ambigu » seulement ; modèles en ombre seule (route du jour : l'exception).
      { id: 'suivi-lu-tentative', condition: 'Suivi lu chez le transporteur : tentative de livraison échouée', sorties: [x('suivi_tentative_echouee', '§3.1 suivi, état lu chez le transporteur (SUIVI-COLIS-1202)')], branche: 'suivi_colis' },
      { id: 'suivi-lu-contredit', condition: 'Suivi lu : colis pas encore livré, Futurlog le dit livré', sorties: [x('suivi_transporteur_contredit', '§3.1 suivi, état lu chez le transporteur (SUIVI-COLIS-1202)')], branche: 'suivi_colis' },
      { id: 'suivi-lu-t150', condition: 'Suivi lu : livré à une date passée : T150 avec la date (ombre seule)', sorties: [envoi('modele_brow_x', 'T150', 'colis_livre_date_lue', '§3.1 suivi, T150 date lue chez le transporteur (SUIVI-COLIS-1202)')], branche: 'suivi_colis' },
      { id: 'suivi-lu-t12', condition: 'Suivi lu : colis au point relais : T12 (ombre seule)', sorties: [envoi('modele_brow_x', 'T12', 'colis_au_point_relais_lu', '§3.1 suivi, T12 état lu chez le transporteur (SUIVI-COLIS-1202)')], branche: 'suivi_colis' },
      { id: 'suivi-lu-t11', condition: 'Suivi lu : colis en route : T11 (ombre seule)', sorties: [envoi('modele_brow_x', 'T11', 'colis_en_route_lu', '§3.1 suivi, T11 état lu chez le transporteur (SUIVI-COLIS-1202)')], branche: 'suivi_colis' },
      { id: 'suivi-90', condition: 'Suivi, livrée, une condition de T150 manque', sorties: [x('suivi_90_ambigu', '§3.1 suivi 90')], branche: 'suivi_colis' },
      { id: 'suivi-t150', condition: 'Suivi, livrée : colis à 90, identité, lien, sans non-réception : T150', sorties: [envoi('modele_brow_x', 'T150', 'colis_indique_livre', '§3.1 suivi 90, T150 (SUIVI-LIVRE-1126)')], branche: 'suivi_colis' },
      { id: 'suivi-t186', condition: 'Suivi, livrée, sans lien conforme, T150 sinon : T186 (ombre seule)', sorties: [envoi('modele_brow_x', 'T186', 'colis_indique_livre_sans_lien', '§3.1 suivi 90, T186 sans lien de suivi (décision 49, SUIVI-SANS-LIEN-1202)')], branche: 'suivi_colis' },
      { id: 'suivi-traitee', condition: 'Suivi, retour ou remboursement existant', sorties: [x('commande_deja_traitee', '§3.1 règle générale')], gardeFou: 'doublon', branche: 'suivi_colis' },
      { id: 'suivi-30-non-colise', condition: 'Suivi, état 30 non colisé', sorties: [x('trente_non_colise_sans_ligne', '§3.1 règle générale')], branche: 'suivi_colis' },
      { id: 'suivi-incoherent', condition: 'Colisé mais Shopify expédiée', sorties: [x('etat_incoherent_futurlog_shopify', '§3.1 colisé, C9')], branche: 'suivi_colis' },
      { id: 'suivi-r6-plein', condition: 'Autre commande plausible avant F1 ou T1', sorties: [x('commande_concurrente_plausible', 'R6 (F1, T1 : veto plein)')], branche: 'suivi_colis' },
      { id: 'suivi-t1', condition: 'Colisée depuis un jour ouvré au plus : T1', sorties: [envoi('flux_1_A2', 'T1', 'colisee_en_attente', '§3.1 A2, T1')], branche: 'suivi_colis' },
      { id: 'suivi-colisage', condition: 'Âge du colisage incertain', sorties: [x('historique_colisage_insuffisant', '§3.1 âge du colisage')], branche: 'suivi_colis' },
      { id: 'suivi-historique', condition: 'En transit, historique insuffisant', sorties: [x('historique_insuffisant', '§3.1 suivi 40/55/60')], branche: 'suivi_colis' },
      { id: 'suivi-recent', condition: 'En transit, mouvement trop proche de N pour T11 ou changement non daté', sorties: [x('mouvement_recent_cas_b', '§3.1 suivi 40/55/60 récent')], branche: 'suivi_colis' },
      { id: 'suivi-t11-colis', condition: 'En transit : colis à des états différents', sorties: [x('etats_colis_non_homogenes', '§3.1 suivi 40/55/60, T11')], branche: 'suivi_colis' },
      { id: 'suivi-t11-identite', condition: 'En transit, mouvement récent : identité par le n° exclu (T11 le divulgue)', sorties: [x('identite_non_confirmee', 'R13 c, C7 (T11 divulgue le n°)')], gardeFou: 'preuve', branche: 'suivi_colis' },
      { id: 'suivi-t11-lien-absent', condition: 'En transit, mouvement récent : lien de suivi absent', sorties: [x('lien_suivi_absent', '§3.1 B, T11 (lien de suivi, 2026-11-15)')], gardeFou: 'liste_fermee', branche: 'suivi_colis' },
      { id: 'suivi-t11-lien', condition: 'En transit, mouvement récent : lien de suivi non conforme', sorties: [x('lien_suivi_non_conforme', '§3.1 B, T11 (lien de suivi, 2026-11-15)')], gardeFou: 'liste_fermee', branche: 'suivi_colis' },
      { id: 'suivi-t19', condition: 'En transit, mouvement récent, mot de délai sans express : T19', sorties: [envoi('modele_brow_x', 'T19', 'delai_livraison', '§3.1 B, T19 (lot 12, 2026-11-17)')], branche: 'suivi_colis' },
      { id: 'suivi-t11', condition: 'En transit, mouvement récent : T11', sorties: [envoi('modele_brow_x', 'T11', 'colis_en_acheminement', '§3.1 B, T11 (2026-11-15)')], branche: 'suivi_colis' },
      { id: 'suivi-t184', condition: 'En transit, mouvement récent, sans lien conforme : T184 (ombre seule)', sorties: [envoi('modele_brow_x', 'T184', 'colis_en_acheminement_sans_lien', '§3.1 B, T184 sans lien de suivi (décision 49, SUIVI-SANS-LIEN-1202)')], branche: 'suivi_colis' },
      { id: 'suivi-t187', condition: 'En transit, sans mouvement prouvé : T187, pris en charge (ombre seule)', sorties: [envoi('modele_brow_x', 'T187', 'colis_pris_en_charge_sans_mouvement', '§3.1 suivi 40/55/60, T187 sans historique de mouvement (décision 49, SUIVI-SANS-LIEN-1202)')], branche: 'suivi_colis' },
      { id: 'suivi-preuve', condition: 'Immobile, sans preuve du transporteur', sorties: [x('preuve_transporteur_absente', 'R14 b')], gardeFou: 'preuve', branche: 'suivi_colis' },
      // SUIVI-COLIS-RECLAMATION (décision 27, 2026-12-02) : immobilité prouvée par la date du dernier événement lu chez le transporteur (R14 b), ligne C ; une
      // tentative échouée lue garde le nœud suivi-lu-tentative. COLIS-IMMOBILE-1223 : réelle quand les tickets Futurlog de la commande sont lus et qu'il n'y en a aucun.
      { id: 'suivi-mouvement-lu', condition: 'Expédié depuis longtemps chez Futurlog, mouvement récent lu chez le transporteur', sorties: [x('mouvement_recent_cas_b', '§3.1 suivi 40/55/60, mouvement lu chez le transporteur (COLIS-IMMOBILE-1223)')], gardeFou: 'preuve', branche: 'suivi_colis' },
      { id: 'suivi-ticket-existant', condition: 'Colis immobile, un ticket Futurlog porte déjà la commande', sorties: [x('ticket_futurlog_existant', '§3.1 ligne C, un ticket Futurlog porte déjà la commande (COLIS-IMMOBILE-1223)')], gardeFou: 'doublon', branche: 'suivi_colis' },
      { id: 'suivi-immobile-renvoi', condition: 'Colis immobile, commande déjà renvoyée', sorties: [x('etat_sans_ligne', '§3.1 ligne C, commande déjà renvoyée (RENVOI-SUIVI-1223)')], branche: 'suivi_colis' },
      { id: 'suivi-immobile-remboursement', condition: 'Colis immobile, remboursement demandé', sorties: [x('etat_sans_ligne', '§3.1 ligne C, remboursement demandé (COLIS-IMMOBILE-1223)')], branche: 'suivi_colis' },
      { id: 'suivi-tickets-non-relus', condition: 'Colis immobile, tickets Futurlog non relus depuis une heure', sorties: [x('tickets_futurlog_non_relus', '§3.1 ligne C, relevé des tickets Futurlog trop ancien (COLIS-IMMOBILE-1223)')], gardeFou: 'doublon', branche: 'suivi_colis' },
      { id: 'suivi-lu-c', condition: 'Immobile selon le transporteur : ticket F1 puis T2', sorties: [envoi('flux_1_C', 'T2', 'colis_immobile_suivi_lu', '§3.1 ligne C, F1 puis T2, immobilité lue chez le transporteur (SUIVI-COLIS-RECLAMATION)')], branche: 'suivi_colis' },
      { id: 'suivi-f1-ambigu', condition: 'Ticket F1 déjà tenté, issue ambiguë', sorties: [x('ecriture_futurlog_ambigue', '§6')], gardeFou: 'idempotence', branche: 'suivi_colis' },
      {
        id: 'suivi-c',
        condition: 'Colis immobile : ticket F1 puis T2',
        sorties: [envoi('flux_1_C', 'T2', 'colis_immobile_reclamation', '§3.1 ligne C, F1 puis T2')],
        branche: 'suivi_colis',
      },
      { id: 'suivi-sans-ligne', condition: 'Suivi, état sans ligne', sorties: [x('etat_sans_ligne', '§3.1 règle générale')], branche: 'suivi_colis' },
      // T13 (2026-11-16) : annulation ou modification trop tard (core/route.ts, case 'annulation' et 'modification'). La sortie sans flux d'un état
      // où T13 serait faux (30 non colisé) est celle du nœud intention-sans-flux (même clé) : aucun nœud ici.
      { id: 'trop-tard-traitee', condition: 'Annulation ou modification, retour ou remboursement existant', sorties: [x('commande_deja_traitee', '§3.1 trop tard, T13 (déjà traitée)')], gardeFou: 'doublon', branche: 'annulation' },
      { id: 'trop-tard-colis', condition: 'Trop tard : colis absents ou à des états différents', sorties: [x('etats_colis_non_homogenes', '§3.1 trop tard, T13')], branche: 'annulation' },
      { id: 'trop-tard-incoherent', condition: 'Trop tard, colisée mais Shopify expédiée', sorties: [x('etat_incoherent_futurlog_shopify', '§3.1 trop tard, T13 (C9)')], branche: 'annulation' },
      { id: 'trop-tard-adresse', condition: 'Lieu, adresse ou contact évoqué : pas le « trop tard » du modèle', sorties: [x('changement_adresse_ou_relais', '§3.1 trop tard, T13 (adresse ou relais, 2026-11-16)')], gardeFou: 'veto', branche: 'annulation' },
      { id: 'trop-tard-immobile', condition: 'Trop tard, mais colisée depuis plus d\'un jour ouvré ou colis immobile', sorties: [x('trop_tard_colis_immobile', '§3.1 trop tard, T13 (ligne C)')], branche: 'annulation' },
      { id: 'trop-tard-colisage', condition: 'Trop tard, âge du colisage incertain', sorties: [x('historique_colisage_insuffisant', '§3.1 trop tard, T13 (âge du colisage)')], gardeFou: 'preuve', branche: 'annulation' },
      { id: 'trop-tard-historique', condition: 'Trop tard, en route sans mouvement daté', sorties: [x('historique_insuffisant', '§3.1 trop tard, T13 (mouvement daté)')], gardeFou: 'preuve', branche: 'annulation' },
      { id: 'trop-tard-identite', condition: 'Trop tard : identité par le n° exclu (T13 le divulgue)', sorties: [x('identite_non_confirmee', 'R13 c, C7 (T13 divulgue le n°)')], gardeFou: 'preuve', branche: 'annulation' },
      { id: 'trop-tard', condition: 'Annulation ou modification trop tard, vocabulaire de T13 : T13', sorties: [envoi('modele_brow_x', 'T13', 'commande_trop_avancee', '§3.1 trop tard, T13 (2026-11-16)')], branche: 'annulation' },
      // MODELES-MANQUANTS-1202 (décision 28, 2026-12-02) : annulation trop tardive, mêmes gardes que T13 : retour demandé, remboursement à réception (ombre seule).
      { id: 'trop-tard-annulation', condition: 'Annulation trop tard, gardes de T13 : T180 (ombre seule)', sorties: [envoi('modele_brow_x', 'T180', 'annulation_trop_tard_retour', '§3.1 trop tard, T180 (décision 28, MODELES-MANQUANTS-1202)')], branche: 'annulation' },
      // T16 (lot 6, 2026-11-16) : produit défectueux, demande de photos (core/route.ts, case 'produit_defectueux').
      { id: 'defaut-conversation', condition: 'Produit défectueux : conversation déjà ouverte (« Re: » hors notification)', sorties: [x('conversation_en_cours', '§3.1 produit défectueux, T16 (conversation en cours)')], branche: 'produit_defectueux' },
      { id: 'defaut-decision', condition: 'Produit défectueux : argent rendu, retour, échange ou annulation demandé', sorties: [x('defaut_decision_demandee', '§3.1 produit défectueux, T16 (décision demandée)')], gardeFou: 'veto', branche: 'produit_defectueux' },
      { id: 'defaut-non-visible', condition: 'Dommage non affirmé (nié, question, usage, corps) ou mot hors vocabulaire T16', sorties: [x('defaut_non_visible', '§3.1 produit défectueux, T16 (défaut non visible)')], gardeFou: 'veto', branche: 'produit_defectueux' },
      { id: 'defaut-non-livre', condition: 'Produit défectueux : commande ou colis pas livrés', sorties: [x('produit_defectueux_non_livre', '§3.1 produit défectueux, T16 (commande non livrée)')], branche: 'produit_defectueux' },
      { id: 'defaut-traitee', condition: 'Produit défectueux : remboursement, retour ou article remboursé déjà', sorties: [x('commande_deja_traitee', '§3.1 produit défectueux, T16 (déjà traitée)')], gardeFou: 'doublon', branche: 'produit_defectueux' },
      { id: 'defaut-identite', condition: 'Produit défectueux : identité par le n° exclu (T16 le divulgue)', sorties: [x('identite_non_confirmee', 'R13 c, C7 (T16 divulgue le n°)')], gardeFou: 'preuve', branche: 'produit_defectueux' },
      { id: 'defaut-t16', condition: 'Produit défectueux, dommage visible, commande livrée : T16 (photos)', sorties: [envoi('modele_brow_x', 'T16', 'produit_defectueux_photos', '§3.1 produit défectueux, T16 (G1, 2026-11-16)')], branche: 'produit_defectueux' },
      {
        id: 'lnr-multiples',
        condition: 'Livré non reçu : colis non livrés ou transporteur incertain',
        sorties: [x('a_verifier_colis_multiples_ou_code_inconnu', '§3.1 livré non reçu 90')],
        branche: 'livre_non_recu',
      },
      { id: 'lnr-livree-apres', condition: 'Livré non reçu : message écrit avant la livraison', sorties: [x('livree_apres_message', '§3.1 livré non reçu 90, message antérieur à la livraison (LIVREE-APRES-1225)')], gardeFou: 'preuve', branche: 'livre_non_recu' },
      { id: 'lnr-t7', condition: 'Livré non reçu : T7 (transporteur connu, tous colis livrés)', sorties: [envoi('flux_4', 'T7', 'livre_non_recu_verifications', '§3.1 livré non reçu 90, T7')], branche: 'livre_non_recu' },
      // SUIVI-COLIS-1202, suite (décision 27) : divergence livré non reçu départagée par la livraison lue chez le transporteur, Futurlog en retard (ombre seule).
      { id: 'lnr-t7-suivi-lu', condition: 'Livré non reçu, livré selon le transporteur, Futurlog en transit : T7 (ombre)', sorties: [envoi('flux_4', 'T7', 'livre_non_recu_suivi_lu', '§3.1 livré non reçu, T7, livraison lue chez le transporteur (SUIVI-COLIS-1202)')], branche: 'livre_non_recu' },
      { id: 'lnr-transit', condition: 'Livré non reçu, encore en transit', sorties: [x('etat_en_retard_possible', '§3.1 livré non reçu 40/55/60')], branche: 'livre_non_recu' },
      { id: 'lnr-pas-expediee', condition: 'Livré non reçu, pas encore expédiée', sorties: [x('autre_commande_probable', '§3.1 livré non reçu 1/25/30')], branche: 'livre_non_recu' },
      { id: 'lnr-relais', condition: 'Livré non reçu, point relais ou annulée', sorties: [x('point_relais_ou_annulee', '§3.1 livré non reçu 70 ; 6')], branche: 'livre_non_recu' },
      { id: 'retr-preuve', condition: 'Rétractation sans demande de retour citée', sorties: [x('aucune_preuve_de_retour', '§5.3 T3')], gardeFou: 'preuve', branche: 'retractation' },
      { id: 'retr-lignes', condition: 'Article cité, lignes non lues', sorties: [x('lignes_non_lues', 'R8 veto par les données, §2 étape 6')], gardeFou: 'veto', branche: 'retractation' },
      { id: 'retr-hors-commande', condition: 'Article cité hors de la commande', sorties: [x('article_hors_commande', 'R8 veto par les données')], gardeFou: 'veto', branche: 'retractation' },
      { id: 'retr-existant', condition: 'Retour ou remboursement existant', sorties: [x('retour_ou_remboursement_existant', '§3.1 rétractation')], gardeFou: 'doublon', branche: 'retractation' },
      { id: 'retr-t3', condition: 'Rétractation, commande livrée : T3', sorties: [envoi('flux_2', 'T3', 'retractation_retour', '§3.1 rétractation 90, T3')], branche: 'retractation' },
      { id: 'retr-1', condition: 'Rétractation, commande pas préparée', sorties: [x('retractation_commande_1_annulation', '§3.1 rétractation 1')], branche: 'retractation' },
      { id: 'retr-hors-90', condition: 'Rétractation, pas livrée', sorties: [x('retractation_hors_etat_90', '§3.1 rétractation')], branche: 'retractation' },
      { id: 'erreur-r10', condition: 'Erreur de produit : commande incomplète', sorties: [x('commande_incomplete_r10', 'R10')], branche: 'erreur_preparation' },
      { id: 'erreur-hors-90', condition: 'Erreur de produit, pas livrée', sorties: [x('erreur_preparation_hors_90', '§3.1 erreur de préparation')], branche: 'erreur_preparation' },
      { id: 'erreur-colis', condition: 'Erreur de produit, plusieurs colis', sorties: [x('colis_multiples_c8', '§3.1 plusieurs colis, C8')], branche: 'erreur_preparation' },
      { id: 'erreur-lignes', condition: 'Lignes des colis inconnues', sorties: [x('parcel_lines_inconnues', '§3.1')], branche: 'erreur_preparation' },
      {
        id: 'erreur-photos-premier',
        condition: 'Erreur de produit, photos dès le premier message : fiche',
        sorties: [envoi('flux_3', null, 'pieces_rattachees', 'flux 3 §3 étape 2')],
        branche: 'erreur_preparation',
      },
      {
        id: 'erreur-renvoi-manque',
        condition: 'Article manquant prouvé par les lignes : renvoi puis T64',
        sorties: [envoi('flux_3', null, 'article_manquant_renvoi', 'T64, registre e-mail 10')],
        branche: 'erreur_preparation',
      },
      {
        id: 'erreur-t4',
        condition: 'Erreur de produit : demande de justificatifs T4',
        sorties: [envoi('flux_3', 'T4', 'erreur_preparation_justificatifs', '§3.1 erreur de préparation 90, T4')],
        branche: 'erreur_preparation',
      },
      { id: 'sans-ligne', condition: 'Intention sans ligne', sorties: [x('intention_sans_ligne', '§3.1 règle générale')] },
    ],
  },
  {
    id: 'cadence',
    titre: 'Avant tout envoi',
    diag: [],
    suite: 'Contrôlé à chaque action, avant son envoi ; sinon l\'action part au plus tôt prévu',
    noeuds: [
      { id: 'seconde-demande', condition: 'Après T9 : jamais T4, T6, T7 ni T16', sorties: [x('seconde_demande', 'C11, §5.3 T9')], gardeFou: 'idempotence' },
      { id: 't1-ferie', condition: 'T1 un jour non ouvré : report', sorties: [rien('t1_report_jour_non_ouvre', '§5.3 T1, C2 (Brow.X, 2026-11-10, point 14)')], gardeFou: 'fenetre' },
      { id: 't1-brouillon-16h', condition: 'Brouillon T1 au passage de 19 h 30', sorties: [x('brouillon_t1_a_16h', '§4 bis.2 point 3, §5.3 T1')], gardeFou: 'fenetre' },
      { id: 't1-brouillon-hors-11h', condition: 'Brouillon T1 hors du passage de 11 h', sorties: [x('brouillon_t1_hors_11h', '§4 bis.2 point 3, §5.3 T1')], gardeFou: 'fenetre' },
      {
        id: 't1-enlevement',
        condition: 'T1 après l\'enlèvement du jour',
        sorties: [x('t1_apres_enlevement', '§5.3 T1, C2'), x('t1_apres_enlevement', '§5.3 T1, C14')],
        gardeFou: 'fenetre',
      },
    ],
  },
];

// Clé d'une sortie, la même que celle d'une ligne de decisions (route, code_message, motif, regle).
export const cleDeSortie = (s: { route: string; code?: string | null; codeMessage?: string | null; motif: string; regle: string }): string =>
  JSON.stringify([s.route, s.code ?? s.codeMessage ?? null, s.motif, s.regle]);

export const NOEUDS: readonly (Noeud & { etape: string })[] = GRAPHE.flatMap((e) => e.noeuds.map((n) => ({ ...n, etape: e.id })));
export const SORTIES: readonly SortieGraphe[] = NOEUDS.flatMap((n) => n.sorties);

// Listes fermées des filtres de la file (/file?motif=…&regle=…) : motifs et règles que le routeur peut émettre.
export const MOTIFS_DU_GRAPHE: readonly string[] = [...new Set(SORTIES.map((s) => s.motif))].sort();
export const REGLES_DU_GRAPHE: readonly string[] = [...new Set(SORTIES.map((s) => s.regle))].sort();

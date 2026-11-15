// Types du routeur déterministe (docs/routage.md). Aucun I/O, aucune horloge implicite :
import type { LecturePieces } from './pieces.ts';
// l'instant courant est une entrée (`contexte.maintenant`).

export const ROUTES = [
  'flux_1_A2',
  'flux_1_C',
  'flux_2',
  'flux_3',
  'flux_4',
  'modele_brow_x',
  'exception',
  'aucune_action',
] as const;
export type Route = (typeof ROUTES)[number];

export type Canal = 'formulaire' | 'email' | 'reponse_dans_fil';

// Intentions du routage : celles de core/types.ts plus `sans_demande` et `suivi_retour` (spec §1.3 n° 3, §3.1).
// core/types.ts n'est pas modifié ici : suivi en ECARTS / limites du rapport.
export const INTENTIONS = [
  'suivi_colis',
  'livre_non_recu',
  'retractation',
  'erreur_preparation',
  'produit_defectueux',
  'annulation',
  'modification',
  'facture',
  'point_relais',
  'autre_sav',
  'hors_perimetre',
  'sans_demande',
  'suivi_retour',
] as const;
export type Intention = (typeof INTENTIONS)[number];

export const SIGNAUX = [
  'defaut',
  'sante',
  'colis_recu_sans_contenu',
  'evenement_transporteur',
  'retour_deja_poste',
  'parcours_deja_tente',
  'verifications_deja_faites',
  'autre_commande',
] as const;
export type Signal = (typeof SIGNAUX)[number];

export const MANQUES = ['objet_de_la_demande', 'produit_concerne', 'numero_commande'] as const;
export type Manque = (typeof MANQUES)[number];

// Liste fermée d'actions (spec §5.1). Les messages sont T1..T9, les tickets F1..F5, X l'exception.
export type CodeMessage = 'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'T7' | 'T8' | 'T9' | 'T10' | 'T11' | 'T12';
export type CodeAction = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'rattachement_pieces' | 'fiche_validation_humaine';

// T2, T4, T9 sont bloqués aujourd'hui (spec §5.1) ; T1, T3, T5, T6, T7, T8 sont actifs.
// T10, T11, T12 (branchés le 2026-11-15, Simon : « tu tranches toi-même », à confirmer par Brow.X) : ombre et brouillon seulement. Aucune
// ligne d'envoi tant que le lien de suivi n'est pas relu à l'exécution (jobs/actions.ts : la base ne garde pas `lien_suivi`) : suivi nommé §10 q.37.
// T7 est débloqué par Brow.X (2026-11-10, points 4 et 6) ; son envoi reste exclu pour Mondial Relay (route.ts).
export const MESSAGES_BLOQUES: readonly CodeMessage[] = ['T2', 'T4', 'T9', 'T10', 'T11', 'T12'];

// Sous-types que le routeur lit (R8, §3.1). La concordance du §2 étape 5 ne compare qu'eux : tout autre sous-type, chaîne libre du
// classifieur (« produit_manquant » ou « article_manquant »), est ignoré (Simon, 2026-11-11).
export const SOUS_TYPES_LUS: readonly string[] = ['portail_en_echec', 'article_en_trop', 'colis_vide'];

export const MODELES: Record<CodeMessage, string> = {
  T1: 'client-colisee-en-attente',
  T2: 'client-reclamation-en-cours',
  T3: 'client-retractation-retour',
  T4: 'client-erreur-produit-justificatifs',
  T5: 'client-erreur-produit-prise-en-charge',
  T6: 'client-livre-non-recu-numero',
  T7: 'client-livre-non-recu-verifications',
  T8: 'client-livre-non-recu-litige-accepte',
  T9: 'client-demande-precision',
  T10: 'client-commande-en-preparation',
  T11: 'client-colis-en-acheminement',
  T12: 'client-colis-point-relais',
};

// Sortie d'un classifieur (A ou B), après validation de forme par l'appelant.
export interface SortieClassifieur {
  intention: Intention;
  sousType: string | null;
  numero: string | null;
  langue: string;
  mixed: boolean;
  precisionRequise: { manque: Manque } | null;
  instructionDetectee: boolean;
  signaux: Signal[];
  articlesCites: string[];
  passages: string[];
  // Sortie vérifiée du schéma (R5, C7) : raison sociale, sous-chaîne du texte client ; absente = non déclarée.
  raisonSociale?: string | null;
}

export interface Message {
  texte: string;
  recuLe: string; // ISO 8601
}

export type EtatFil =
  | 'NOUVEAU'
  | 'AUTO'
  | 'HUMAIN'
  | 'CLOS'
  | 'EN_ATTENTE_NUMERO_COMMANDE'
  | 'JUSTIFICATIFS_DEMANDES'
  | 'ATTESTATION_ATTENDUE'
  | 'EN_ATTENTE_PRECISION'
  | 'VALIDE_HUMAIN';

export type Exclusion =
  | 'reponse_automatique'
  | 'rebond_autre'
  | 'no_reply'
  | 'futurlog'
  | 'notification'
  | 'liste_diffusion'
  | 'spam';

export interface Expediteur {
  adresseBrowX: boolean; // R11 b : boîte SAV ou liste versionnée des adresses Brow.X
  authentifie: boolean; // R13 a : dmarc=pass sur chaque message de l'unité (formulaire : message authentifié pour shopify.com)
  replyToDifferent: boolean; // R13 a : Reply-To présent et différent du From
  nomAffichage: string | null; // nom d'affichage du From (R13 d)
}

export interface Fil {
  etat: EtatFil;
  messagesSortants: number; // messages sortants du fil (les nôtres ou d'un humain)
  modeleDejaEnvoye: string | null;
  messageOrigine: string | null; // unité qui a déclenché T9 (dérogation bornée de R1)
  precisionVariante: Manque | null;
  numeroDossier: string | null; // n° du dossier en attente de pièces
  dossier: 'flux_3' | 'flux_4' | null; // flux propriétaire d'un dossier validé ou en attente de pièces
  validationHumaine: boolean;
  messageHumainPosterieurAValidation: boolean;
  dossierDejaTicket: boolean;
  t6Envoye: boolean;
  reponduParBrouillon: boolean; // R11 d / §4 bis.2 critère d : un envoi issu du brouillon existe déjà
  envoiAmbigu: { messageSortantDansFil: boolean } | null; // C16 : intention écrite sans résultat connu
}

export interface Contexte {
  maintenant: string; // instant ISO : le passage, ou l'heure d'envoi
  mode: 'a' | 'b'; // mode d'envoi (§4 bis.2) ; b = brouillon relu
  passage: '11h' | '16h' | null;
  fermetureDeclaree: boolean; // R15 b : sans effet depuis D14 (la fermeture ne bloque plus les envois)
  rangDansPassage: number | null;
  plafondParPassage: number | null; // C14 : valeur de départ à fixer en ombre, null = aucun plafond
  ticketF1: null | 'confirme' | 'ambigu'; // issue de l'écriture Futurlog déjà tentée (§6)
  rebondNotreEnvoi: boolean; // R15 a : rapport de non-remise d'un de nos envois
  ticketF1Ouvert: boolean; // un ticket F1 est ouvert pour la commande concernée
}

export interface CommandeLue {
  numero: string; // '#15400'
  etat: number; // état minimal des colis : 1, 25, 30, 40, 55, 60, 70, 90 ; 6 = annulée
  etatsColis: number[];
  carrierCode: string | null;
  colise: boolean;
  ageColisageMinJO: number | null; // âge minimal (jours ouvrés), depuis le premier passage qui l'a vue colisée
  ageColisageMaxJO: number | null; // âge maximal possible
  immobileJO: number | null;
  // Un changement d'état a été daté par un de nos passages (première vue de l'état postérieure à la toute première vue) : sans lui,
  // immobileJO d'un état 55 ou 60 n'est qu'une borne basse (T11 exige un mouvement récent, pas une immobilité minimale). Absent : non lu.
  changementEtatDate?: boolean;
  // Colis de la commande : n° de suivi et TrackingUrl de Futurlog, tels que lus ; source de {lien_suivi} (T11, T12), validée par
  // core/route/lien-suivi.ts. Absent : non lu (lien_suivi_absent).
  colisSuivi?: { numeroSuivi: string | null; url: string | null }[];
  preuveTransporteur: boolean | null; // dernier événement daté lu côté transporteur (R14 b)
  creeeIlYaJours: number | null;
  expedieeIlYaJours: number | null;
  livreeIlYaJours: number | null;
  etatRelu: boolean; // R14 a : commande présente dans la relecture de GetShipments
  ecartParcelOrderLines: boolean | null; // ParcelLines (somme) différent de OrderLines
  fulfillment: 'FULFILLED' | 'PARTIALLY_FULFILLED' | 'UNFULFILLED';
  retourExistant: boolean;
  remboursement: boolean;
  annulee: boolean;
  articleRembourse: boolean;
  commandeIncomplete: boolean; // Futurlog : incomplète ou stock insuffisant (R10)
  articleRecuEgalLigneCommandee: boolean; // R10, veto par les données
  lignes: string[] | null; // OrderLines (libellés) ; null = non lues
  casEnregistre: boolean; // R11 f : autre cas déjà enregistré sur la commande
  emailIdentique: boolean;
  codePostal: string | null;
  raisonSociale: string | null;
  prenom: string | null;
}

export interface AutreCommande {
  numero: string | null;
  etat: number;
  colise: boolean;
  creeeIlYaJours: number | null;
  expedieeIlYaJours: number | null;
  livreeIlYaJours: number | null;
}

export interface Entree {
  contexte: Contexte;
  canal: Canal;
  categorie: string | null; // libellé exact de la catégorie du formulaire, sinon null
  objet: string;
  messages: Message[]; // unité classée (R1) : tous les messages entrants non répondus, dans l'ordre
  texteMasque: string; // R2.1 : texte HTML masqué (display:none, taille nulle...)
  // Diagnostic de la lecture du texte (jobs/entree.ts, 2026-11-15) : messages lus sous un en-tête de la boutique, blocs masqués exemptés parce
  // que situés dans l'original cité de la boutique. Lu par une seule règle, la garde de lecture élargie (core/route.ts) : tant que l'ombre n'a
  // pas mesuré ces lectures, la sortie reste l'exception de la base. Absent : aucune des deux lectures.
  // nonLatineRetiree (2026-11-15) : nombre de lettres non latines que la base lisait et que la lecture retire, sur l'unité (pied et en-tête
  // Mail.ru, citation sous laquelle la signature est posée) ; ajouté au compte de l'unité lue, il rend le seuil de la base (garde).
  lecture?: { sousEnteteBoutique: number; masquesDansOriginal: number; nonLatineRetiree?: number };
  piecesJointes: number;
  // Lecture des pièces jointes par l'IA (Réglages, `lecture_pieces_active`, 2026-11-15). Absent ou faux : coupée, routeur d'avant. Vrai : seules les
  // pièces que le flux a demandées (fil JUSTIFICATIFS_DEMANDES ou ATTESTATION_ATTENDUE) sont lues ; une pièce non demandée reste piece_jointe_inattendue.
  lecturePieces?: boolean;
  // Codes de la lecture des pièces (core/lecture-pieces.ts), posés par le passage pour le troisième routage ; absent : pas encore lues.
  pieces?: LecturePieces;
  imagesEnLigneKo: number[]; // tailles des images en ligne (R12 d : plus de 30 Ko = pièce)
  exclusion: Exclusion | null;
  expediteur: Expediteur;
  fil: Fil;
  A: SortieClassifieur | null;
  B: SortieClassifieur | null;
  commandes: Record<string, CommandeLue>; // lecture Shopify / Futurlog par n° ('#15400')
  autresCommandes: AutreCommande[]; // autres commandes du même client sur 60 jours (R6, R9)
  numerosConnusBase: string[]; // n° déjà donnés par ce demandeur (R4)
  historiqueEnvois: { modele: string; ilYaJours: number; planifie?: boolean; intention?: string | null; commande?: string | null; filId?: string }[]; // nos envois automatiques récents (R4) ; planifie : pas encore parti, avec l'intention A de sa décision
  doublons: { autresFils: number; elu: boolean };
  corroboration: boolean; // R13 c : corroboration indépendante de l'identité
}

export interface Diagnostic {
  etape: string; // dernière étape de la chaîne atteinte
  sansClassifieur: boolean; // décidé avant toute lecture de A ou B
  numerosStricts: string[];
  numeroRetenu: string | null;
  numeroFaible: boolean;
  familles: string[];
  signaux: string[];
  identiteConfirmee: boolean | null;
  // Garde de lecture élargie (2026-11-15, core/route.ts, `motifDeLaBase`) : route et motif que la règle aurait rendus sur le texte récupéré,
  // gardés pour la mesure en ombre (sousRaisons) ; la sortie, elle, reste l'exception de la base. Absent : garde non jouée.
  lectureElargie?: { route: Route; motif: string };
  // Lecture des pièces demandées : pieces_non_lues, sa raison (format, taille…) ; consigne_ia : `piece` ; pieces_rattachees lues conformes : `lues_conformes`.
  sousRaisonPieces?: string;
  // Pièce jointe non demandée (R2.2, mesure seule) : route et motif que le TEXTE du message aurait donnés ; la sortie reste piece_jointe_inattendue.
  // `lu` : faux quand le texte n'a rien donné de fiable (A et B arrêtés à une porte de classification, ou classifieurs non appelés) : leurs lectures ne sont pas écrites.
  texteInattendu?: { route: Route; motif: string; lu: boolean };
}

export interface Sortie {
  route: Route; // route de la spec (idéale)
  routeAujourdhui: Route; // route compte tenu des actions bloquées aujourd'hui (§5.1)
  modele: string | null; // modèle Brow.X de la route idéale
  codeMessage: CodeMessage | null;
  actions: CodeAction[]; // actions non-message permises aujourd'hui
  urgente: boolean;
  motif: string;
  regle: string;
  prenom: string | null; // null : « Bonjour, »
  variante: string | null;
  envoiAuPlusTot: string | null; // ISO UTC
  diagnostic: Diagnostic;
}

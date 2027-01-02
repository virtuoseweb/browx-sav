// Types du routeur déterministe (docs/routage.md). Aucun I/O, aucune horloge implicite :
import type { LecturePieces } from './pieces.ts';
import type { NomPassage } from './calendrier.ts';
import type { SuiviTransporteur } from '../suivi-transporteur.ts';
import type { StockProduit } from '../stock-produit.ts';
import type { CauseAutre, IssueSuite, LectureSuite, ReglagesSuite, SourceSuite, TypeSuite } from '../suite.ts';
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

// T19 à T22 (lot 12, 2026-11-17) : délai de livraison, douane, boutique physique, orientation ; textes à valider par Brow.X, en ombre d'abord.
// Liste fermée d'actions (spec §5.1). Les messages sont T1 à T22 (sans T14 ni T17), les tickets F1..F5, X l'exception.
// T13, T15, T16, T18 (lot 1, 2026-11-16, décision G1 de Simon) : déclarés (fichier, variables, libellés, avis « à corriger ») ; T13 et T15 branchés
// au lot 5, T16 et T18 au lot 6 (docs/routage.md §3.1), en ombre d'abord. Jamais 'T14' (facture : aucune source du PDF, le texte annonce une
// pièce que le rendu ne joindrait pas ; sans le code, son émission est impossible à la compilation) ni 'T17' (colis non retiré : aucun état Futurlog
// connu ne prouve le retour à l'expéditeur ; templates/client-colis-non-retire.fr.md n'a aucun code). docs/routage.md §5.1.
export type CodeMessage =
  | 'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6' | 'T7' | 'T8' | 'T9' | 'T10' | 'T11' | 'T12' | 'T13' | 'T15' | 'T16' | 'T18' | 'T19' | 'T20' | 'T21' | 'T22'
  // T66 (« Où en est ma réclamation », lot conversation L2, D-C4, série 5) : réponse unique à une cliente dont la réclamation F1, F2 ou F3 est ouverte ;
  // route du jour en exception tant que `reponse_reclamation_en_cours` n'est pas `auto` (core/route.ts avecEnvoi, Contexte.reponseReclamationActive).
  | 'T66'
  // T150 (SUIVI-LIVRE-1126, 2026-11-26) : suivi d'une commande indiquée livrée (état 90), lien de suivi pour vérifier ; ombre seule (MODELES_OMBRE_SEULE).
  | 'T150'
  // NEGO-1201 (2026-12-01, décisions 17 et 25 de Simon) : négociation commerciale, pratique de l'équipe ; ombre seule (MODELES_OMBRE_SEULE). T160 ambassadrice,
  // T161 revendeur, T162 code de première commande, T163 geste commercial refusé, T164 formateur (trois questions), T165 suite (position inchangée).
  | 'T160' | 'T161' | 'T162' | 'T163' | 'T164' | 'T165'
  // FACTURE-1201 (2026-12-01, décision n° 20 de Simon) : n° de TVA ajouté à la commande (orderUpdate du seul `vat_number`), facture à télécharger dans l'espace client ;
  // ombre seule (MODELES_OMBRE_SEULE) : la réponse ne part que de l'exécuteur du geste `tva`, après l'écriture réussie (jobs/actions.ts). Plage T170 à T179 : facture.
  | 'T170'
  // MODELES-MANQUANTS-1202 (2026-12-02, décisions 28 à 30 de Simon) : réponses de l'équipe jusque-là sans modèle ; ombre seule (MODELES_OMBRE_SEULE). Plage T180 à
  // T189. T180 annulation trop tardive (retour demandé, remboursement à réception, décision 28), T181 colis non retiré revenu (réexpédition au choix, décision 29),
  // T182 numéro d'une autre enseigne (décision 30).
  | 'T180' | 'T181' | 'T182'
  // ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02, décision 47 de Simon : « Oui, un message ») : article manquant sans aucun n° de commande, UN message qui demande
  // le n°, les pièces et les deux attestations, à la place de T9 `numero_commande` puis T4 ; ombre seule (MODELES_OMBRE_SEULE), route du jour l'exception.
  | 'T183'
  // SUIVI-SANS-LIEN-1202 (2026-12-02, complément de la décision 49) : réponses du suivi de colis quand le service rend la main faute de lien de suivi conforme ou
  // d'historique de mouvement ; ombre seule (MODELES_OMBRE_SEULE). T184 en acheminement sans lien (T11), T185 à retirer en point relais sans lien (T12), T186 indiqué
  // livré par le transporteur sans lien (T150), T187 colis pris en charge par le transporteur, sans mouvement ni date, lien seulement s'il est conforme.
  | 'T184' | 'T185' | 'T186' | 'T187'
  // COLIS-BLOQUE-RUPTURE-1202 (2026-12-02, décision 37 de Simon) : produit en rupture de stock lue (fait « stock du produit », Contexte.stockProduit), texte
  // de l'équipe ; ombre seule (MODELES_OMBRE_SEULE). Code du registre H9 (core/catalogue-modeles.ts), sorti de CODES_NOUVEAUX : émis par le routeur seul.
  | 'T38'
  // RELANCE-PIECES-REPONSE-1221 (réunion de Brow.X du 2026-12-21) : « Rappel : documents attendus », émis aussi par le routeur quand la cliente relance
  // sans les pièces demandées (fil JUSTIFICATIFS_DEMANDES ou ATTESTATION_ATTENDUE), une fois par dossier.
  | 'T24';
// F6 (annulation) et F7 (modification d'adresse) : tickets des écritures de H12 b, ouverts par jobs/actions.ts (traiterGestes) seul, jamais émis par le
// routeur (CodeMessage n'est pas élargi : c'est l'ensemble des codes que le routeur peut émettre). F9 (F9-TICKET-RETOUR-1202, décision 28) : demande de retour
// du colis d'une annulation trop tardive, ticket du geste « retour », ouvert de même par l'exécuteur seul.
export type CodeAction = 'F1' | 'F2' | 'F3' | 'F4' | 'F5' | 'F6' | 'F7' | 'F9' | 'rattachement_pieces' | 'fiche_validation_humaine';

// Brouillons de Brow.X (lot V4, H13 : plus aucune fermeture en dur) : T19 à T22 sont des textes non validés par Brow.X, dont les flux (flux_1, question_produit)
// portent des modèles validés. Chacun reste fermé (route du jour : exception ; core/route.ts avecEnvoi, core/moteur.ts, jobs/actions.ts à la planification
// et à l'envoi) tant que son code ne figure pas dans le réglage `brouillons_ouverts` (core/gestes-positions.ts), vide par défaut : l'ajouter est réservé à
// l'administration (panneau, journal), le retirer est un arrêt permis à toute l'équipe. La validation d'un TEXTE par l'équipe (H11, page Réponses types)
// n'ouvre rien : l'ouverture d'un brouillon exige la question 9.8 et la mesure. T66 garde sa porte propre : `reponse_reclamation_en_cours` (core/route.ts).
export const BROUILLONS_BROWX: readonly CodeMessage[] = ['T19', 'T20', 'T21', 'T22'];
// Négociation commerciale (NEGO-1201) : les six codes de la plage T160 à T169, dans l'ordre. `CODES_NEGOCIATION_PREMIERS` : réponses à une première demande ;
// T165 répond à une relance quand le modèle déjà envoyé en est un.
export const CODES_NEGOCIATION: readonly CodeMessage[] = ['T160', 'T161', 'T162', 'T163', 'T164', 'T165'];
export const CODES_NEGOCIATION_REPONDUS: readonly string[] = ['T160', 'T161', 'T162', 'T163'];
// Ombre seule (SUIVI-LIVRE-1126, 2026-11-26) : route du jour toujours l'exception, quel que soit un réglage (core/route.ts avecEnvoi). Pas un brouillon :
// la clé `brouillons_ouverts` absente les ouvre tous (core/gestes-positions.ts). L'ouverture est une décision de Simon après la mesure, en code.
// MODELES-MANQUANTS-1202 (2026-12-02) : les trois codes de la plage T180 à T189, dans l'ordre.
export const CODES_MODELES_MANQUANTS: readonly CodeMessage[] = ['T180', 'T181', 'T182', 'T183', 'T184', 'T185', 'T186', 'T187']; // T183 : ARTICLE-MANQUANT-SANS-NUMERO-1202 ; T184 à T187 : SUIVI-SANS-LIEN-1202
export const MODELES_OMBRE_SEULE: readonly CodeMessage[] = ['T150', ...CODES_NEGOCIATION, 'T170', ...CODES_MODELES_MANQUANTS, 'T38'];
// Variante des décisions que le moteur de conversation a choisies (étape `moteur_choix`, core/moteur.ts) : la provenance d'une ligne d'envoi, relue à l'exécution
// (jobs/actions.ts, LigneDue.moteur). Un motif seul ne la dirait pas : T20 à T22 sont aussi des sorties du routeur. Aucune sortie du routeur ne la pose (core/moteur.test.ts).
export const VARIANTE_MOTEUR = 'moteur';
// Un code de `BROUILLONS_BROWX` encore absent de la liste ouverte ; tout autre code n'est jamais fermé par ce réglage.
export function brouillonFerme(code: string, ouverts: readonly string[]): boolean {
  return (BROUILLONS_BROWX as readonly string[]).includes(code) && !ouverts.includes(code);
}

// Réponses d'attente (lot 5, 2026-11-16) : le modèle dit lui-même « notre équipe reviendra vers vous ». Après son envoi, la demande reste à l'équipe :
// l'exécuteur écrit l'exception `reponse_attente_suite_equipe` dans la même transaction que l'issue (jobs/actions.ts), l'envoi manuel de l'équipe
// n'est pas refusé par cet envoi (jobs/envoi-manuel.ts, controlerFilManuel), l'onglet Simulé le compte « aurait fait patienter », jamais « aurait
// répondu seul » (application/lib/simule.ts), et « répondu seule » l'exclut (application/lib/aujourdhui.ts). Source unique. T18 (partenariat,
// « nous revenons vers vous si elle correspond à nos projets ») y entre au lot 6 (2026-11-16) : même mécanisme, aucune règle propre.
// Flux manquants (2026-11-23) : T93 (facture à refaire) et T95 (partenaire déjà cliente, message transmis), codes nouveaux du moteur, y entrent : même
// mécanisme (le type s'élargit aux codes nouveaux : ce ne sont pas des codes que le routeur émet).
// Argent, annulation et retour (ouvarg, Simon, 2026-11-23) : T111 (demande transmise), T112 (annulation reçue, commande non partie) et T115 (retour
// enregistré, remboursement après contrôle) disent « nous revenons vers vous » : même mécanisme.
// Signalements (2026-11-24) : les accusés T140 à T143 laissent le dossier suivi par l'équipe : même mécanisme.
export const MESSAGES_ATTENTE: readonly string[] = ['T15', 'T18', 'T93', 'T95', 'T111', 'T112', 'T115', 'T140', 'T141', 'T142', 'T143'];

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
  T13: 'client-commande-trop-avancee',
  T15: 'client-question-produit',
  T16: 'client-produit-defectueux-photos',
  T18: 'client-partenariat-attente',
  T19: 'client-delai-livraison',
  T20: 'client-info-douane',
  T21: 'client-boutique-physique',
  T22: 'client-commande-sur-le-site',
  T66: 'client-delai-reclamation',
  T150: 'client-colis-indique-livre',
  T160: 'client-ambassadrice-programme-complet',
  T161: 'client-revendeur-prix-professionnels',
  T162: 'client-code-premiere-commande',
  T163: 'client-geste-commercial-refuse',
  T164: 'client-formateur-trois-questions',
  T165: 'client-negociation-position-inchangee',
  T170: 'client-facture-tva-ajoutee',
  T180: 'client-annulation-trop-tard-retour',
  T181: 'client-colis-non-retire-reexpedition',
  T182: 'client-erreur-enseigne',
  T183: 'client-article-manquant-sans-numero',
  T184: 'client-colis-en-acheminement-sans-lien',
  T185: 'client-colis-point-relais-sans-lien',
  T186: 'client-colis-indique-livre-sans-lien',
  T187: 'client-colis-pris-en-charge',
  T38: 'client-produit-indisponible',
  T24: 'client-relance-pieces',
};

// Nature de chaque message après une demande de précision (C11, §5.3 T9, docs/routage.md) : source unique de la garde seconde_demande de
// core/route.ts (avecEnvoi). 'demande' : le message demande quelque chose à la cliente (numéro, photos, pièces, vérifications) ; après T9, ce serait
// une seconde demande, interdite. 'reponse' : le message répond à la demande reprise, permis une fois. T9 lui-même a sa garde propre
// (seconde_t9_interdite). Un Record exhaustif : un code ajouté sans nature fait échouer tsc, donc T16 (demande de photos) ne peut pas être oublié.
export const NATURE_APRES_T9: Readonly<Record<CodeMessage, 'demande' | 'reponse'>> = {
  T1: 'reponse', T2: 'reponse', T3: 'reponse', T4: 'demande', T5: 'reponse', T6: 'demande', T7: 'demande', T8: 'reponse', T9: 'demande',
  T10: 'reponse', T11: 'reponse', T12: 'reponse', T13: 'reponse', T15: 'reponse', T16: 'demande', T18: 'reponse',
  T19: 'reponse', T20: 'reponse', T21: 'reponse', T22: 'reponse', T66: 'reponse', T150: 'reponse',
  T160: 'reponse', T161: 'demande', T162: 'reponse', T163: 'reponse', T164: 'demande', T165: 'reponse',
  T170: 'reponse',
  T180: 'reponse', T181: 'demande', T182: 'reponse', T183: 'demande', T184: 'reponse', T185: 'reponse', T186: 'reponse', T187: 'reponse',
  T38: 'reponse',
  T24: 'demande',
};

// Sortie d'un classifieur (A ou B), après validation de forme par l'appelant.
import type { FaitIA } from '../faits.ts';
export interface SortieClassifieur {
  intention: Intention;
  sousType: string | null;
  numero: string | null;
  langue: string;
  mixed: boolean;
  // Intention de la SECONDE demande quand `mixed` est vrai (core/classifieurs.ts, facultatif : absent = null, annotations d'avant). Lue par la seule fusion.
  intentionSeconde?: Intention | null;
  // Passages des DEUX demandes quand `mixed` est vrai (core/classifieurs.ts, facultatifs : absents = null, annotations d'avant) : extraits exacts du message, mêmes règles
  // que `passages`. Lus par la seule fusion (core/route.ts fusionDeDeuxDemandes) : chaque demande est lue sur son passage ; absents ou en désaccord : le texte entier.
  passagePremiere?: string | null;
  passageSeconde?: string | null;
  precisionRequise: { manque: Manque } | null;
  instructionDetectee: boolean;
  signaux: Signal[];
  articlesCites: string[];
  passages: string[];
  // Sortie vérifiée du schéma (R5, C7) : raison sociale, sous-chaîne du texte client ; absente = non déclarée.
  raisonSociale?: string | null;
  // Lot « faits de la demande » : faits rendus par A (core/classifieurs.ts), NON contrôlés ; le routeur ne les lit pas. Contrôle : core/faits.ts.
  faits?: FaitIA[];
}

// Pays de l'Union européenne (codes ISO 3166-1 alpha-2, la Grèce est GR), liste fermée : condition de T64 (`core/catalogue-modeles.ts`, registre H9, e-mail 10).
export const PAYS_UE: readonly string[] = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
];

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
  photosDejaRecues?: ('photo_produit' | 'photo_etiquette')[]; // DOCUMENTS-IA-1223 : photos reçues avant la demande de justificatifs, non redemandées
  dossier: 'flux_3' | 'flux_4' | null; // flux propriétaire d'un dossier validé ou en attente de pièces
  validationHumaine: boolean;
  messageHumainPosterieurAValidation: boolean;
  dossierDejaTicket: boolean;
  t6Envoye: boolean;
  reponduParBrouillon: boolean; // R11 d / §4 bis.2 critère d : un envoi issu du brouillon existe déjà
  envoiAmbigu: { messageSortantDansFil: boolean } | null; // C16 : intention écrite sans résultat connu
}

// COLIS-IMMOBILE-1223 : `ouvert`, un ticket non résolu ; `recent`, résolu depuis peu (Futurlog vient de répondre) ; `ancien`, résolu depuis plus de 7 jours (une
// réclamation pour colis immobile peut s'ouvrir, jamais une réclamation « livré non reçu » sans une personne) ; `inconnu`, le relevé du portail est trop ancien.
export type TicketsCommande = 'aucun' | 'ouvert' | 'recent' | 'ancien' | 'inconnu';

export interface Contexte {
  maintenant: string; // instant ISO : le passage, ou l'heure d'envoi
  mode: 'a' | 'b'; // mode d'envoi (§4 bis.2) ; b = brouillon relu
  passage: NomPassage | null;
  fermetureDeclaree: boolean; // R15 b : sans effet depuis D14 (la fermeture ne bloque plus les envois)
  rangDansPassage: number | null;
  plafondParPassage: number | null; // C14 : valeur de départ à fixer en ombre, null = aucun plafond
  ticketF1: null | 'confirme' | 'ambigu'; // issue de l'écriture Futurlog déjà tentée (§6)
  rebondNotreEnvoi: boolean; // R15 a : rapport de non-remise d'un de nos envois
  ticketF1Ouvert: boolean; // un ticket F1 est ouvert pour la commande concernée
  // COLIS-IMMOBILE-1223 : tickets Futurlog de chaque commande lue, ceux de l'équipe compris (store/tickets-commande.ts : relevé du portail et messages écrits depuis
  // le dossier). Une réclamation F1 ne s'ouvre qu'à `aucun` ou `ancien`. Posé par le passage réel seul ; absent (rejeu, anciens dossiers d'essai) : non lu, routeur d'avant.
  ticketsFuturlog?: Readonly<Record<string, TicketsCommande>>;
  // Lot conversation L2 (champs optionnels : absents, comportement d'avant). Réclamations F1, F2 ou F3 ouvertes en base, par n° de commande cité ou
  // connu (store/db.ts reclamationsOuvertes, lot L4) : T66 (D-C4).
  reclamations?: Readonly<Record<string, ReclamationLue>>;
  // RELANCE-NOUVEAU-FIL-1219 (R11 a : « un nouveau fil du même demandeur est une relance, jamais un premier contact ») : le premier message d'un fil
  // neuf cite un message envoyé d'une adresse de la boutique (jobs/entree.ts citeUnMessageDeLaBoutique) ET l'équipe est la dernière autrice d'un AUTRE
  // fil du même demandeur sous 30 jours (store/db.ts equipeDerniereAilleurs). Posé par le passage, jamais en rejeu. Absent : routeur d'avant.
  relanceDossierSuivi?: boolean;
  spamAncien?: boolean; // SPAM-REMONTE-1223 : sorti du Spam plus de trois jours après son arrivée : à l'équipe. Absent : routeur d'avant.
  reponseReclamationActive?: boolean; // réglage `reponse_reclamation_en_cours` à `auto` : la route du jour T66 passe
  // Réglage `cloture_sur_remerciement` à `auto` ET conversation du dossier du fil au repos (D-C8) : un « Merci » seul n'a ni réponse ni exception.
  clotureFormuleActive?: boolean;
  // MERCI-APRES-REPONSE-1223 : même réglage, sans la condition de repos : l'équipe a déjà répondu, un merci ne change rien à ce qui reste dû.
  merciFermeActif?: boolean;
  // Lot V2 (D-V2) : réglage `renvoi_sur_manque_lignes` ouvert ET position du renvoi non coupée (jobs/passage.ts renvoiSurMangueOuvert). Absent : fermé,
  // un manque prouvé reste sur T4. Lu par `=== true`.
  renvoiSurManque?: boolean;
  // Lot V4 : codes de T19 à T22 ouverts par le réglage `brouillons_ouverts` (jobs/passage.ts, lu une fois par passage). Absent : tous fermés (brouillonFerme).
  brouillonsOuverts?: readonly string[];
  // Flux manquants (Simon, 2026-11-22, « construis tous les flux manquants ») : valeurs renseignées utilisables (H12 a, règle d'usage V2 de
  // docs/decisions-delegation.md), par nom du registre H10, en listes de chaînes : noms à reconnaître (`noms_reconnus_*`) ou titres des produits du
  // catalogue (`gamme_video`, `produit_*`). Lu seulement par les conditions du moteur (core/route/conditions.ts) et la reprise (`nomsRenseignesEcrits`).
  // Absent ou nom absent : aucune valeur, la condition qui en dépend vaut FAUX (la fiche n'est pas admissible). Posé par le passage (suite hors core).
  valeursRenseignees?: Readonly<Record<string, readonly string[]>>;
  // Point C (Simon, 2026-11-22, « pas de validation humaine, les parcours autonomes sont confirmés ») : pièces demandées lues conformes par la lecture des
  // pièces, la décision porte la suite de la branche du dossier validé (F2 puis T5, ou F3) au lieu de la fiche de validation. Absent ou faux : la fiche,
  // comme avant (sorties de référence inchangées). Posé par le passage depuis un réglage (suite hors core) ; lu par `=== true`.
  suitePiecesSansValidation?: boolean;
  // Flux coupés par l'interrupteur marche/arrêt de l'écran des flux (clés `marche_<flux>`, core/flux.ts), lus une fois par passage. Absent ou vide :
  // aucun flux coupé. Un flux coupé garde sa route calculée (ombre, mesure) ; sa route du jour devient l'exception (couperFlux).
  fluxCoupes?: readonly string[];
  // Moteur partout (Simon, 2026-11-23, « Oui, moteur partout ») : levées de garde ouvertes par le réglage `moteur_levees` (LEVEES_MOTEUR), lues une fois
  // par passage. Absent ou vide (défaut) : aucune levée, sorties d'avant à l'identique. Sans effet moteur coupé (Entree.moteurActif).
  leveesMoteur?: readonly string[];
  // Étape « suite » (lot suites, Simon, 2026-11-23, core/suite.ts) : réglages lus une fois par passage, posés seulement si `suite_active` est ouvert.
  // Absent : sorties d'avant, à l'identique (test de parité, core/route-suite.test.ts).
  suite?: ReglagesSuite;
  // F9-TICKET-RETOUR-1202 : demande de retour du colis (geste `retour`, ticket F9) coupée dans les réglages : une annulation trop tardive reçoit T13, jamais
  // T180 (dont le texte s'appuie sur le ticket de retour). Absent : T180 (sorties d'avant à l'identique).
  retourCoupe?: boolean;
  // COLIS-BLOQUE-RUPTURE-1202 (décision 37) : stock du produit nommé, posé par le passage pour une question de disponibilité seulement (core/stock-produit.ts) ;
  // jamais en rejeu. Absent : non lu, sorties d'avant à l'identique.
  stockProduit?: StockProduit;
}

// Levées du moteur partout (docs/decisions-delegation.md, 2026-11-23) : une garde de texte qu'on peut lever note son exception et la chaîne continue ;
// si la table aboutit à un code de CODES_TABLE_LEVEE, l'exception d'origine sort avec `diagnostic.reprise.codeTable` (le moteur juge si ce modèle répond).
//  - `veto_famille` : une seule famille étrangère du §2.1, hors santé (core/route.ts, vetos) ;
//  - `vocabulaire_t13` : vocabulaire fermé de T13 (et « modification de contenu ») ;
//  - `numero_introuvable` : n° cité absent de Shopify, fiche T23 (aucune donnée de commande révélée) ;
//  - `piece_neutre` : une reprise derrière une pièce non demandée lue neutre (G4) garde sa reprise ;
//  - `defaut_decision` (PRO-PARTENARIAT-1202, décision 33 de Simon du 2026-12-02) : produit qui ne fonctionne pas, retour, échange ou remboursement demandé,
//    au premier message, commande livrée, identité confirmée : l'exception `defaut_decision_demandee` sort avec une reprise où seule la fiche T31 (vidéo) est admissible.
// Jamais : consigne, santé, menace, fil humain, mixte, preuve invalide, divergences, R5, R6, identité, rang 2 et plus, signaux de R8.
export const LEVEES_MOTEUR = ['veto_famille', 'vocabulaire_t13', 'numero_introuvable', 'piece_neutre', 'defaut_decision'] as const;
export type LeveeMoteur = (typeof LEVEES_MOTEUR)[number];
// Argent au conditionnel (ouvarg, Simon, 2026-11-23 : « Rouvrir T10 à T12 aux messages qui mentionnent un remboursement au conditionnel ») : levée du
// recours SEUL, jamais un réglage (absente de LEVEES_MOTEUR et de `moteur_levees`). Posée par le routeur sur le constat du recours (Entree.constatRecours,
// ombre seule) quand le veto remboursement de T10, T11 ou T12 ne tient qu'à un mot d'argent dans un cadre conditionnel fermé
// (core/exclusions-dures.ts argentConditionnelSeul) ; la sortie réelle reste l'exception d'avant. Ouvre les seules fiches T10 à T12 (core/route/catalogue.ts).
export const LEVEE_ARGENT_CONDITIONNEL = 'argent_conditionnel';
// Recours-7 (2026-11-24, « il faut assouplir les règles ») : signal `evenement_transporteur` de R8 sur un suivi (ou un point relais), levée du recours
// SEUL comme `argent_conditionnel` (jamais un réglage). Jouée seulement sous Entree.leveesRecours (rejeu du routeur par core/recours.ts, ombre) : la table
// continue et, si elle aboutit à T10, T11 ou T12, le recours peut proposer ce modèle ; l'IA lit le signal dans le dossier en codes.
export const LEVEE_SIGNAL_TRANSPORTEUR = 'signal_transporteur';
export type LeveeFiche = LeveeMoteur | typeof LEVEE_ARGENT_CONDITIONNEL | typeof LEVEE_SIGNAL_TRANSPORTEUR;
// Moteur partout (Simon, 2026-11-23) : levées ouvertes (Contexte.leveesMoteur), administration seule pour en ajouter. Absent ou vide (défaut de la
// conception) : aucune levée. Valeur : codes de LEVEES_MOTEUR triés, séparés par des virgules, sans doublon ; toute autre valeur lève (le lecteur du
// passage la lit alors fermée, store/modeles.ts leveesMoteurLues).
export const CLE_MOTEUR_LEVEES = 'moteur_levees';
export const LEVEES_TOUTES = [...LEVEES_MOTEUR].sort().join(',');
export function leveesMoteurDeValeur(brute: string | null): string[] {
  if (brute === null || brute === '') return [];
  const canonique = [...new Set(brute.split(','))].sort();
  if (canonique.join(',') !== brute || !canonique.every((c) => (LEVEES_MOTEUR as readonly string[]).includes(c))) throw new Error(`${CLE_MOTEUR_LEVEES} : valeur inconnue`);
  return canonique;
}
// Codes de la table qu'une levée peut proposer : ceux que l'exécuteur relit dans Futurlog avant l'envoi (jobs/actions.ts suiviPermis), sans action.
// T19 (délai) n'y est pas : sa fiche du catalogue exige un message sans famille ; la table d'un délai y passe par T11 si le mot de délai manque.
export const CODES_TABLE_LEVEE = ['T10', 'T11', 'T12', 'T13'] as const;

// Réclamation Futurlog ouverte (ticket au statut créé, sans réponse) d'une commande : `mailDepuis`, un mail de fond de Futurlog rattaché au ticket
// après sa création (D-C5) ; `t66Envoye`, une T66 déjà planifiée, prévue, envoyée ou ambiguë pour cette réclamation, depuis la création de son ticket (store/db.ts reclamationsOuvertes, lot L4).
export interface ReclamationLue {
  code: 'F1' | 'F2' | 'F3';
  mailDepuis: boolean;
  t66Envoye: boolean;
}

export interface CommandeLue {
  renvoi?: boolean; // RENVOI-SUIVI-1223 : état, colis et suivi sont ceux du dernier renvoi (« BIS ») ; absent : commande d'origine
  numero: string; // '#15400'
  etat: number; // état minimal des colis : 1, 25, 30, 40, 55, 60, 70, 90 ; 6 = annulée
  etatsColis: number[];
  carrierCode: string | null;
  // RELAIS-AVANT-COLISAGE-1225 : mode de livraison Shopify « Mondial Relay ». Futurlog ne donne le transporteur qu'une fois le colis fermé (carrierCode null avant) : le
  // service ne reconnaissait un point relais que quand il était trop tard pour le changer (demande 882).
  livraisonRelais?: boolean;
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
  // SUIVI-COLIS-1202 (décisions 27, 42 et 46 de Simon, 2026-12-02) : suivi lu chez le transporteur (core/suivi-transporteur.ts : événements Shopify, UPS
  // aujourd'hui, ou page publique Colis Privé lue par le passage sous sa porte). Absent : non tenté (scénarios et référence inchangés) ; null : tenté,
  // rien de lisible. Lu par le routeur aux seules sorties `etat_non_relu` et `suivi_90_ambigu`, en ombre seule. `preuveTransporteur` reste null : la
  // ligne C (F1 puis T2) sur ce fait est un lot à part (SUIVI-COLIS-RECLAMATION).
  suiviTransporteur?: SuiviTransporteur | null;
  // MODELES-MANQUANTS-1202 (point 2, décision 29) : retour Futurlog annoncé pour cette commande (GetReturns relevé à chaque tournée, table retours_futurlog,
  // store/logistique.ts retoursDesCommandes), le plus récent ; `revenuLe` : date ISO du retour à l'entrepôt, null tant qu'il n'est pas revenu. Absent : non lu
  // (scénarios et référence inchangés) ; null : lu, aucun retour. Lu par le routeur à la seule réponse T181 (colis non retiré), en ombre seule.
  colisRetourne?: { revenuLe: string | null } | null;
  creeeIlYaJours: number | null;
  // Jours ouvrés depuis la création Shopify (jobs/entree.ts, joursOuvresEntre : fériés compris, heure de Paris) ; garde de T10 (§3.1 A,
  // 2026-11-16). null : date illisible ; absent : non lu. Dans les deux cas, T10 ne sort pas.
  creeeIlYaJO?: number | null;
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
  articleRecuEgalLigneCommandee: boolean; // R10, veto par les données (faux : un manque pur prouvé par les lignes, réglage `manque_prouve_par_lignes`, R10b)
  // Lot R10b : lignes commandées absentes des colis de Futurlog (jobs/entree.ts manquePur, calculé même réglage coupé) ; null : pas de manque pur prouvable.
  // livreeLe : date de livraison (ISO) : Shopify deliveredAt s'il existe, sinon la borne basse de nos observations (jobs/entree.ts livraisonBornee,
  // observations_colis.etat_avant_vu_le) ; null si non livrée, illisible ou sans borne sûre. Jamais lus par le routeur avant le lot V2.
  manque?: { sku: string; quantite: number }[] | null;
  livreeLe?: string | null;
  // LIVREE-APRES-1225 : instant (ISO) où la livraison est connue : Shopify deliveredAt, sinon première vue de l'état livré après une vue non livrée (Futurlog).
  // null ou absent : inconnu (déjà livrée à la première vue, renvoi). Sert à savoir si la cliente a écrit AVANT la livraison (core/livraison.ts ecritAvantLivraison).
  livreeConnueLe?: string | null;
  lignes: string[] | null; // OrderLines (libellés) ; null = non lues
  // RENVOI-PROPOSE-1219 : lignes Shopify (titre du produit, SKU, quantité commandée) ; lues par la préparation simulée d'un renvoi seule (core/preparation.ts),
  // jamais par le routeur. Absent : non lues ; null : plus de 50 lignes ou illisibles.
  lignesSku?: { titre: string; sku: string | null; quantite: number }[] | null;
  casEnregistre: boolean; // R11 f : autre cas déjà enregistré sur la commande
  emailIdentique: boolean;
  // Lot « faits de la demande » (concordance d'identité) : e-mail de la commande à une faute de frappe près de celui du demandeur (core/faits.ts
  // emailProche), calculé par le passage (jobs/entree.ts commandeLue) ; le routeur n'en reçoit que ce booléen, jamais l'adresse. Absent : non calculé
  // (scénarios figés) : aucun niveau de concordance n'est écrit au diagnostic, sorties d'avant à l'identique.
  emailProche?: boolean;
  codePostal: string | null;
  raisonSociale: string | null;
  prenom: string | null;
  // Lot D (tranche 7, lectures Shopify ajoutées au fragment ChampsCommande ; connectors/shopify.ts) : sources du moteur (core/route/sources.ts) et
  // condition `commande_payee`. Jamais lus par le routeur. Absents : non lus (décor de test, scénarios figés) ; null : lus et vides ou illisibles.
  pays?: string | null; // shippingAddress.countryCodeV2, deux lettres
  statutFinancier?: string | null; // displayFinancialStatus
  // REMB-DETAIL-1218 (Brow.X, 2026-12-18 : date et montant dans la réponse « déjà remboursé », en ombre d'abord) : date ISO du dernier remboursement
  // (Refund.createdAt) et somme remboursée (totalRefundedSet, « 12.90 »). Absents : non lus (scénarios et référence inchangés) ; null : rien de sûr.
  rembourseLe?: string | null;
  montantRembourse?: string | null;
}

export interface AutreCommande {
  numero: string | null;
  etat: number;
  colise: boolean;
  creeeIlYaJours: number | null;
  creeeIlYaJO?: number | null; // comme CommandeLue.creeeIlYaJO
  expedieeIlYaJours: number | null;
  livreeIlYaJours: number | null;
  // Date de création Shopify (ISO), telle que lue (jobs/entree.ts autreCommande). R6 écarte une commande créée après le dernier message de
  // l'unité (elle ne peut pas être celle dont parle la cliente). Absente ou illisible : jamais écartée (docs/routage.md R6, 2026-11-16).
  creeeLe?: string | null;
}

export interface Entree {
  // Passage d'UNE demande d'un message à deux demandes (décision de Simon du 2026-12-01, point 21) : posé par la seule fusion (core/route.ts fusionDeDeuxDemandes) pour
  // router chaque demande sur son extrait ; le routeur le lit à la place du texte pour les lexiques, vetos et familles. N° de commande, identité, langue, dates et
  // faits de la commande restent ceux du message entier. Jamais posé par un appelant.
  passageLu?: string;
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
  // RENVOI-PROPOSE-1219 : une pièce jointe dans un message de la cliente plus ancien du même fil (jobs/entree.ts pieceDansLeFil) ; lu par la seule
  // préparation simulée d'un renvoi (core/preparation.ts), jamais par le routeur. Absent : aucune, ou non lu.
  pieceDansLeFil?: true;
  // RENVOI-PROPOSE-1219 : sans n° écrit, la seule commande de l'expéditrice créée avant son message (historique Shopify déjà lu), posée en rejeu seulement
  // (jobs/passage.ts) ; jamais dans `commandes`, jamais lue par le routeur : seule la préparation simulée d'un renvoi ou d'une adresse la lit.
  commandeSeuleDuClient?: CommandeLue;
  // PIECE-JOINTE-OMBRE-1203 : toutes les pièces de l'unité sont décrites par l'arbre MIME et sont des images (hors e-mail joint) ; posé par jobs/entree.ts.
  // Absent : inconnu ou une pièce non image (PDF, document : elle peut porter une demande que le service ne lit pas), la garde reste sans ombre.
  piecesImagesSeules?: true;
  // Lecture des pièces jointes par l'IA (Réglages, `lecture_pieces_active`, 2026-11-15). Absent ou faux : coupée, routeur d'avant. Vrai : les
  // pièces que le flux a demandées (fil JUSTIFICATIFS_DEMANDES ou ATTESTATION_ATTENDUE) sont lues ; une pièce non demandée l'est aussi (G4,
  // 2026-11-16) quand le TEXTE mène à un code de CODES_OUVRABLES_PIECE, et ne fait que maintenir le veto ou laisser passer cette route.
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
  // Historique Shopify du demandeur lu (jobs/passage.ts, autresLues). `false` : lecture partielle ou refusée, T20 et T22 n'envoient pas (échec fermé).
  // Absent : décor de test ou rejeu sans lecture, traité comme lu.
  historiqueLu?: boolean;
  numerosConnusBase: string[]; // n° déjà donnés par ce demandeur (R4)
  historiqueEnvois: { modele: string; ilYaJours: number; planifie?: boolean; intention?: string | null; commande?: string | null; filId?: string }[]; // nos envois automatiques récents (R4) ; planifie : pas encore parti, avec l'intention A de sa décision
  doublons: { autresFils: number; elu: boolean };
  corroboration: boolean; // R13 c : corroboration indépendante de l'identité
  // Moteur de conversation (lot 3, tranche 2, interrupteur `moteur_actif`, coupé par défaut) : posé par le seul passage d'ombre, au routage final. Absent
  // ou faux : le routeur rend EXACTEMENT les sorties d'avant (fixtures/routage/sorties-reference.json). Vrai : une sortie `intention_*_sans_flux` d'un
  // premier message passe toutes les gardes, puis rend la même exception avec `diagnostic.reprise` (core/moteur.ts choisit ensuite, ou non).
  moteurActif?: boolean;
  // Moteur en dernier recours (lot 1, core/recours.ts) : posé par le passage sous ParametresPassage.recours (ombre seule) ; le routeur ajoute alors aux
  // exceptions rendues après la lecture de l'intention les faits en codes (Diagnostic.constatRecours). Absent : sorties d'avant, à l'identique.
  constatRecours?: boolean;
  // Recours-7 (2026-11-24) : posé par core/recours.ts SEUL, sur un rejeu du routeur pour le recours (jamais par le passage, jamais en réel) : les levées
  // de LEVEES_MOTEUR s'ouvrent sans le réglage `moteur_levees` ni le moteur, et la levée `signal_transporteur` aussi ; toutes leurs autres gardes restent
  // (santé, une seule famille, premier message, urgence R9, réclamation, garde de lecture). Absent : sorties d'avant, à l'identique.
  leveesRecours?: boolean;
  // Étape « suite » : type de la suite lu par le classifieur de suite (core/classifieurs.ts, vérifié par core/suite.ts suiteDeLIa), posé par le passage
  // après le motif interne `suite_a_classer`. Absent : le routeur lit les règles seules ; sans type sûr, il demande la lecture (suite_a_classer).
  lectureSuite?: LectureSuite;
}

// Faits d'une reprise (lot 3, tranche 2) : des codes seulement, jamais un texte de la cliente. Lus par core/route/conditions.ts.
export interface FaitsReprise {
  exceptionOrigine: string; // exception d'origine (intention_<intention>_sans_flux), rendue telle quelle par le routeur
  intention: Intention;
  numeroRetenu: string | null;
  numeroFaible: boolean;
  numerosStricts: number; // n° forts et faibles lus
  numerosNonAncres: number;
  familles: string[]; // familles actives du §2.1 (hors « livre » et « demande »), plus `livreNonRecu`
  signaux: string[];
  sousType: string | null;
  citationPresente: boolean; // citation d'un historique dans la partie lue
  objetDeReponse: boolean; // « Re: » hors notification de la boutique
  commandeAvantMessage: boolean; // commande lue ou historique non lu (échec fermé)
  remboursement: boolean; // mot de remboursement lu (veto commun, prolonge celui de T1, T10, T11, T12)
  identiteConfirmee: boolean | null; // R13 ; null : aucune commande retenue
  vetosTexte: string[]; // refus des branches T20 à T22 lus dans la partie écrite (core/route/lexiques.ts vetosFaq), en codes
  paysTiersListe: boolean; // un pays de la liste fermée de T20 (PAYS_TIERS_DOUANE) est écrit
  // Tranche 3b : prénom de la commande retenue, voie 1 de R13 seulement (core/route.ts prenomPour) ; null sinon. Absent : faits d'avant la tranche 3b.
  prenom?: string | null;
  // Flux manquants (2026-11-22) : mots lus dans la partie écrite, en codes (core/route/lexiques.ts motsDeReprise : `douane`, `express`,
  // `partenariat_revente`, `formation`) ; noms des valeurs `noms_reconnus_*` de Contexte.valeursRenseignees dont un nom est écrit. Absents : faits
  // d'avant le lot, les conditions qui les lisent valent FAUX.
  motsLus?: string[];
  nomsRenseignesEcrits?: string[];
  // Moteur partout (2026-11-23) : levée jouée (LEVEES_MOTEUR, hors `piece_neutre`) ; code que la table aurait donné sans la garde levée
  // (CODES_TABLE_LEVEE) ; n° cité introuvable (levée `numero_introuvable`) ; pièce non demandée lue neutre (levée `piece_neutre`). Absents : reprise
  // d'avant le lot (intention sans flux), aucune fiche de levée n'est admissible.
  levee?: string;
  codeTable?: string | null;
  numeroIntrouvable?: boolean;
  pieceNeutre?: boolean;
}

export interface PieceIgnoreeOmbre {
  ombreSeule: true;
  route: Route; // route que le texte aurait rendue (jamais exception ni aucune_action)
  routeAujourdhui: 'exception'; // toujours : la garde tient
  motif: string; // motif du texte
  regle: string;
  code: CodeMessage | null; // modèle que le texte aurait envoyé
  variante: string | null;
  prenomPresent: boolean; // la décision d'ombre porte un prénom (jamais le prénom lui-même : lu en direct à l'affichage)
  actions: CodeAction[];
  veto: string | null;
}

export interface Diagnostic {
  etape: string; // dernière étape de la chaîne atteinte
  // Pièce non demandée lue neutre sur une exception née avant le constat (lot des pièces, ombre) : les faits relus par le recours la portent
  // (FaitsReprise.pieceNeutre, core/recours.ts relireLectures), pour que admissibles garde le filtre des codes par la pièce.
  pieceNeutre?: boolean;
  sansClassifieur: boolean; // décidé avant toute lecture de A ou B
  numerosStricts: string[];
  numeroRetenu: string | null;
  numeroFaible: boolean;
  familles: string[];
  signaux: string[];
  identiteConfirmee: boolean | null;
  // Lot « faits de la demande » : niveau de concordance de l'identité, posé quand la commande lue porte emailProche (passage réel), en codes :
  // identique (voie 1), concordante (voies 2 ou 3 de R13, inchangées), proche (faute de frappe de l'e-mail, prénom de la commande lu, n° écrit), differente.
  // Mesure seulement : proche et differente restent l'exception identite_non_confirmee (aucune garde de divulgation relâchée, R13 c, C7).
  concordanceIdentite?: 'identique' | 'concordante' | 'proche' | 'differente';
  // Garde de lecture élargie (2026-11-15, core/route.ts, `motifDeLaBase`) : route et motif que la règle aurait rendus sur le texte récupéré,
  // gardés pour la mesure en ombre (sousRaisons) ; la sortie, elle, reste l'exception de la base. Absent : garde non jouée.
  lectureElargie?: { route: Route; motif: string };
  // Lecture des pièces demandées : pieces_non_lues, sa raison (format, taille…) ; consigne_ia : `piece` ; pieces_rattachees lues conformes : `lues_conformes`.
  // Pièce non demandée lue (G4) : `inattendues_neutres` (la route du texte passe) ou `veto_<code>` (piece_jointe_inattendue, vetoPieceNonDemandee).
  sousRaisonPieces?: string;
  // Pièce jointe non demandée (R2.2) : route et motif que le TEXTE du message aurait donnés, quand la sortie est piece_jointe_inattendue (ou pieces_a_lire,
  // consigne_ia de la voie G4).
  // `lu` : faux quand le texte n'a rien donné de fiable (A et B arrêtés à une porte de classification, ou classifieurs non appelés) : leurs lectures ne sont pas écrites.
  // `codeMessage` : le modèle que le texte aurait envoyé (G4 : le passage ne lit la pièce que pour un code de CODES_OUVRABLES_PIECE ; mesure).
  texteInattendu?: { route: Route; motif: string; lu: boolean; codeMessage: CodeMessage | null };
  // PIECE-JOINTE-OMBRE-1203 (ombre seule, mesure : la levée de la garde des pièces reste une décision de Simon) : ce que le TEXTE aurait répondu sans la garde
  // `piece_jointe_inattendue`, images seules, restrictions fermées (core/route.ts pieceIgnoreeEnOmbre). La sortie, elle, reste l'exception de la garde, champ
  // pour champ : route du jour toujours l'exception, aucun envoi, aucun geste, aucun ticket (`actions` ici n'est qu'un constat). `veto` : sous-raison de la
  // pièce (`veto_<code>`, `non_tentee_<raison>`), null si la pièce n'a pas été lue. Absent : la restriction a joué, ou le texte n'aurait pas répondu.
  pieceIgnoreeOmbre?: PieceIgnoreeOmbre;
  // Concordances de A et B levées par la décision de Simon du 2026-11-22 (core/route.ts, étape 5) : `precision_divergente` (même lecture, un seul
  // manque déclaré), `autre_sav_hors_perimetre` (lecture retenue autre_sav), `numero_un_seul` (n° d'un seul classifieur, égal à l'extracteur strict), `non_reception_departagee` (A ≠ B autour de `livre_non_recu`, non-réception confirmée par le lexique : 2026-12-01), `non_reception_sans_numero` (e-mail A sans n°), `livre_non_recu_par_les_faits` et `suivi_par_les_faits` (commande lue, 2026-12-01), `livre_non_recu_par_le_suivi` (divergence départagée par la livraison lue chez le transporteur, SUIVI-COLIS-1202), `signal_evenement_modele_seul` (T7), `signal_colis_sans_contenu_est_la_demande` (T4, produit_manquant ou quantite : 2026-12-01).
  // Absent quand aucune ne joue (les sorties de référence restent identiques).
  concordance?: string[];
  // Reprise par le moteur de conversation (Entree.moteurActif vrai seulement) : toutes les gardes sont passées, la sortie reste l'exception d'origine.
  reprise?: FaitsReprise;
  // Questions produit (2026-11-23) : T15 du formulaire rendue par la table, moteur actif, avec un sujet de question produit lu (core/route/lexiques.ts
  // SUJETS_PRODUIT) : faits en codes pour que le moteur choisisse une réponse T120 à T128 à la place de l'attente. La sortie reste T15 ; tout refus la
  // garde (core/moteur.ts). Absent : moteur coupé, ou aucun sujet lu (sorties identiques à celles d'avant).
  repriseQuestionProduit?: FaitsReprise;
  // Flux coupé par son interrupteur marche/arrêt (core/flux.ts couperFlux, Contexte.fluxCoupes) : la route calculée reste, la route du jour est l'exception.
  fluxCoupe?: string;
  // Étape « suite » (Contexte.suite posé) : type lu, sa source et l'issue (mesure : colonnes suite_* de simulations, migration 0063). Absent : pas une suite.
  // SUITE-AUTRE-OMBRE-1203 : `cause` d'un type `autre` lu par l'IA (LectureSuite.cause, mesure) ; `leveeOmbre` : levée en ombre seule jouée (route du jour
  // l'exception). Absents : sorties d'avant, à l'identique.
  suite?: { type: TypeSuite; source: SourceSuite; issue: IssueSuite; cause?: CauseAutre; leveeOmbre?: true };
  // Fusion (directive de Simon du 2026-11-23 après-midi, « UN message complet ») : deux modèles admissibles pour un message mêlé de deux demandes, rendus en
  // UN message (core/fusion.ts) ; `codeMessage` porte le premier, ce champ les deux. Depuis le 2026-12-01 (point 21) la route calculée est la réponse fusionnée ; la route du jour suit `suite_envoi`.
  fusion?: { codes: [CodeMessage, CodeMessage]; intentions: [Intention, Intention]; motifs?: [string, string] }; // motifs : concordance, où chaque demande aboutit seule
  // Moteur en dernier recours (lot 1) : faits en codes d'une exception (Entree.constatRecours), et ce que le recours a proposé (core/recours.ts). En ombre
  // seulement : la route du jour reste l'exception.
  constatRecours?: FaitsReprise;
  recours?: TraceRecours;
  // Signalements (Simon, 2026-11-24) : plainte, menace, montant cité ou paiement contesté lus dans le message (core/route/lexiques.ts signalementLu).
  // Jamais une raison de ne pas répondre ; core/signalement.ts en tire l'urgence, l'accusé (T140 à T143) et la route du jour (exception). Absent : aucun.
  signalement?: 'paiement_conteste' | 'menace' | 'montant' | 'plainte';
  // Menace qui est aussi un litige (core/route/lexiques.ts litigeLu : avocat, plainte, arnaque, tribunal) : posé avec `signalement: 'menace'` ; le litige reste à
  // l'équipe (Simon, 2026-12-01 soir, point 18), core/signalement.ts garde alors l'urgence et la route du jour exception. Absent : menace seule ou autre type.
  signalementLitige?: true;
  // MODELES-MANQUANTS-1202 (point 8) : détecteur de langue incertain, aucun mot hors liste ; langue tranchée par A et B concordants, ombre seule.
  langueOmbre?: true;
  // MODELES-MANQUANTS-1202 (point 5) : plainte de livraison lue autre_sav (montant ou plainte) relue en suivi de colis, ombre seule.
  plainteLivraisonOmbre?: true;
}

// Trace du recours, en codes (jamais de texte) : décision de l'IA, codes choisis, action proposée « à confirmer », raison du passage à l'équipe, refus.
export interface TraceRecours {
  decision: 'modele' | 'fusion' | 'action' | 'equipe' | 'cloture' | 'refus'; // cloture : recours-7, aucune réponse nécessaire
  codes: string[];
  action: string | null;
  raison: string | null;
  // Exception du routeur que la sortie du recours remplace (motif, règle), posée seulement quand le recours rend un modèle : la préparation d'un geste
  // (core/preparation.ts sortieDuRouteurSeul) la relit, pour qu'un accusé choisi n'efface jamais l'annulation « à confirmer » du routeur.
  origine?: { motif: string; regle: string };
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

// Sujets sans parcours (§3.1) : lus seuls, ils sortent en `intention_<sujet>_sans_flux`, sauf les cas étroits ouverts dans core/route.ts (T12, T13, T18, T170).
// Exporté pour dire à l'équipe, sur une demande arrêtée plus tôt, que ce sujet n'aurait de toute façon pas eu de réponse (application/lib/simulation-carte.ts) ; utilisé par core/route.ts.
export const INTENTIONS_SANS_PARCOURS: readonly Intention[] = [
  'facture', 'autre_sav', 'hors_perimetre', 'point_relais', 'suivi_retour', 'annulation', 'modification',
];

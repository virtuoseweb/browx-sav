// Lecture des pièces jointes par l'IA (consigne de Brow.X, transmise par Simon le 2026-11-15 ; docs/routage.md R2.2) : règles PURES du
// routeur, sans I/O ni client Claude. La lecture d'une pièce (core/lecture-pieces.ts) rend des codes d'une liste fermée ; ce module seul les
// traduit en motif. Seules les pièces que le flux a demandées sont lues (état du fil, contexteDesPieces). La lecture est un signal : elle ne peut
// que retenir en exception (liste b) la sortie d'avant (pieces_rattachees, fiche de validation humaine), jamais un envoi, un ticket ni une
// clôture. Le contrôle des faits (formulaire attendu selon le transporteur) est fait ici, par le code.
import type { Entree } from './types.ts';

// Interrupteur (Réglages, « Lecture des pièces jointes par l'IA ») : absente ou `oui` : ouverte ; toute autre valeur (`non`, valeur inconnue) :
// coupée. Lu une fois par passage ; sa valeur effective entre dans l'empreinte de configuration (store/modeles.ts) et dans celle de l'ombre.
export const CLE_LECTURE_PIECES = 'lecture_pieces_active';
export const lectureOuverte = (valeur: string | null | undefined): boolean => valeur === null || valeur === undefined || valeur === 'oui';

// --- Schéma fermé de la lecture d'une pièce (§5 de la spécification) : enums et booléens seulement, aucun texte libre ---
export const TYPES_PIECE = [
  'photo_produit', 'photo_colis_etiquette', 'attestation', 'piece_identite', 'capture_ecran', 'facture', 'autre', 'illisible',
] as const;
export const OUI_NON_INCERTAIN = ['oui', 'non', 'incertain'] as const;
export const ETATS_LUS = ['oui', 'non', 'illisible', 'sans_objet'] as const;
export const FORMULAIRES = [
  'non_reception_gls', 'non_reception_generique', 'non_reception_dpd', 'non_conformite', 'non_detention', 'autre', 'sans_objet',
] as const;
export type TypePiece = (typeof TYPES_PIECE)[number];
export type EtatLu = (typeof ETATS_LUS)[number];
export type Formulaire = (typeof FORMULAIRES)[number];

export interface CodesPiece {
  type_piece: TypePiece;
  produit_visible: boolean;
  instruction_detectee: boolean;
  defaut_visible: (typeof OUI_NON_INCERTAIN)[number];
  etiquette_lisible: EtatLu;
  code_barres_concorde: EtatLu;
  attestation_formulaire: Formulaire;
  attestation_remplie: EtatLu;
  attestation_signee: EtatLu;
  nom_concordant: EtatLu;
}

// Une pièce de l'unité, décrite par la lecture du fil (connectors/gmail.ts, PieceJointe) : jamais son nom (donnée de la cliente, inutile ici).
export interface DescriptionPiece {
  messageId: string;
  cle: string; // partId Gmail, stable d'une lecture à l'autre (clé du cache de l'ombre)
  type: string; // annoncé par l'expéditeur : un premier tri seulement, la signature fait foi
  taille: number | null; // octets annoncés
  attachmentId: string | null;
  emailJoint: boolean;
}

// Format constaté par la signature du contenu (jamais le type annoncé ni le nom du fichier).
export const FORMATS_PIECE = ['jpeg', 'png', 'webp', 'gif', 'pdf'] as const;
export type FormatPiece = (typeof FORMATS_PIECE)[number];

// Une pièce lue : son rang dans l'unité (ordre des messages puis des parties), son format et les codes du modèle. Ni nom, ni octets.
export interface PieceLue {
  rang: number;
  format: FormatPiece;
  codes: CodesPiece;
}

// Raisons d'une pièce non lue : sous-raison du motif pieces_non_lues (compteur `sousraison_pieces_non_lues_<raison>`).
export const RAISONS_NON_LUE = [
  'format', 'taille', 'nombre', 'plafond', 'budget', 'pdf_long', 'refus', 'echec_modele', 'lecture_gmail', 'arret', 'sans_piece',
] as const;
export type RaisonNonLue = (typeof RAISONS_NON_LUE)[number];

// Résultat de la lecture des pièces d'un fil, posé par le passage dans l'entrée du troisième routage. `nonLue` : la première raison pour
// laquelle une pièce du fil n'a pas été lue ; une seule pièce non lue suffit à laisser le fil à l'équipe sans motif de conformité.
export interface LecturePieces {
  lues: PieceLue[];
  nonLue: RaisonNonLue | null;
}

// Ce que le flux a demandé, déduit de l'état du fil (jamais des classifieurs ni du contenu d'une pièce : le type d'une pièce ne se connaît qu'après
// l'avoir lue, la règle « non demandée = non lue » ne tient donc que par l'état) : e-mail n° 1 du flux 3 (photos, JUSTIFICATIFS_DEMANDES), e-mail B du
// flux 4 (attestation, ATTESTATION_ATTENDUE). Transporteur et prénom : la commande du dossier. null : aucune pièce demandée, rien n'est lu.
export interface ContextePieces { intention: 'erreur_preparation' | 'livre_non_recu'; carrierCode: string | null; prenom: string | null }
export function contexteDesPieces(e: Entree): ContextePieces | null {
  const intention = e.fil.etat === 'JUSTIFICATIFS_DEMANDES' ? 'erreur_preparation' : e.fil.etat === 'ATTESTATION_ATTENDUE' ? 'livre_non_recu' : null;
  if (intention === null) return null;
  const cmd = e.fil.numeroDossier === null ? undefined : e.commandes[e.fil.numeroDossier];
  return { intention, carrierCode: cmd?.carrierCode ?? null, prenom: cmd?.prenom ?? null };
}

// Motifs que la lecture peut rendre (liste b de R2.2). `pieces_a_lire` est interne : jamais une décision finale (le passage lit, puis route).
// Pièces conformes : aucune exception, la sortie d'avant (pieces_rattachees, fiche de validation humaine), marquée `lues_conformes`.
export const MOTIFS_PIECES = ['pieces_a_lire', 'pieces_non_conformes', 'pieces_non_lues', 'consigne_ia'] as const;

// Attestation attendue selon le transporteur (docs/flux-livre-non-recu.md §5) ; null : aucune (Mondial Relay, code absent ou inconnu).
export function formulaireAttendu(carrierCode: string | null): Formulaire | null {
  if (carrierCode === null) return null;
  if (/^(?:GLS_|GLD_)/.test(carrierCode)) return 'non_reception_gls';
  if (/^(?:DPD_|DPC_)/.test(carrierCode)) return 'non_reception_dpd';
  if (/^(?:CPR|UPS|CHR|COL|DHL)/.test(carrierCode)) return 'non_reception_generique';
  return null;
}

export type IssuePieces =
  | { issue: 'pieces_conformes' | 'pieces_non_conformes'; sousRaison: null }
  | { issue: 'pieces_non_lues'; sousRaison: RaisonNonLue }
  | { issue: 'consigne_ia'; sousRaison: 'piece' };

// Table du §4 de la spécification : le code compare ce qui est demandé à ce qui est lu. Toute pièce non lue l'emporte (l'équipe la voit) ;
// une consigne lue dans une pièce, ensuite ; puis la conformité, pièce par pièce.
export function issueDesPieces(l: LecturePieces, intention: ContextePieces['intention'], carrierCode: string | null): IssuePieces {
  if (l.nonLue !== null) return { issue: 'pieces_non_lues', sousRaison: l.nonLue };
  if (l.lues.length === 0) return { issue: 'pieces_non_lues', sousRaison: 'sans_piece' };
  const codes = l.lues.map((p) => p.codes);
  if (codes.some((c) => c.instruction_detectee)) return { issue: 'consigne_ia', sousRaison: 'piece' };
  const conforme = ((): boolean => {
    const photo = codes.some((c) => c.type_piece === 'photo_produit' && c.produit_visible);
    if (intention === 'erreur_preparation') {
      // Photo du produit reçu, et étiquette lisible (sur cette photo ou une autre). Le code-barres attendu n'est pas transmis au modèle
      // (GetProductInfo non lu par le passage) : `code_barres_concorde` n'est donc jamais retenu comme preuve.
      const etiquette = codes.some((c) => (c.type_piece === 'photo_produit' || c.type_piece === 'photo_colis_etiquette') && c.etiquette_lisible === 'oui');
      return photo && etiquette;
    }
    // Flux 4 (e-mail B) : l'attestation du transporteur, remplie et signée, suffit. La pièce d'identité n'est demandée que si l'enquête la requiert
    // (colis perdu ou contestation, docs/flux-livre-non-recu.md:59) : aucun fait écrit ne le dit aujourd'hui, elle n'est donc jamais exigée ; jointe
    // et lue, un nom contraire au prénom de la commande rend le dossier non conforme (l'équipe regarde).
    const attendu = formulaireAttendu(carrierCode);
    const attestation = attendu !== null && codes.some((c) => c.type_piece === 'attestation' && c.attestation_formulaire === attendu
      && c.attestation_remplie === 'oui' && c.attestation_signee === 'oui');
    const nomContraire = codes.some((c) => c.type_piece === 'piece_identite' && c.nom_concordant === 'non');
    return attestation && !nomContraire;
  })();
  return { issue: conforme ? 'pieces_conformes' : 'pieces_non_conformes', sousRaison: null };
}

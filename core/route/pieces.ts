// Lecture des pièces jointes par l'IA (consigne de Brow.X, transmise par Simon le 2026-11-15 ; docs/routage.md R2.2) : règles PURES du
// routeur, sans I/O ni client Claude. La lecture d'une pièce (core/lecture-pieces.ts) rend des codes d'une liste fermée ; ce module seul les
// traduit en motif. Les pièces que le flux a demandées sont lues (état du fil, contexteDesPieces) : la lecture ne peut que retenir en exception
// (liste b) la sortie d'avant (pieces_rattachees, fiche de validation humaine), jamais un envoi, un ticket ni une clôture. Une pièce non demandée
// (G4, 2026-11-16) n'est lue que si le texte mène à un code ouvrable, et ne fait que maintenir le veto ou laisser passer la route du texte
// (vetoPieceNonDemandee). Le contrôle des faits (formulaire attendu selon le transporteur) est fait ici, par le code.
import { accompagnementSeul } from '../accompagnement.ts';
import type { CodeAction, CodeMessage, Entree, PieceIgnoreeOmbre, Route } from './types.ts';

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
  // DOCUMENTS-IA-1223 : date de l'attestation, et n° de commande ou de colis attendu écrit dessus. Absents (lecture d'avant) : rien n'est prouvé, une personne valide.
  attestation_datee?: EtatLu;
  numero_concordant?: EtatLu;
  // Une pièce d'identité dans le même fichier que l'attestation : jamais transmise à Futurlog sans une personne.
  identite_visible?: boolean;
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
  // DOCUMENTS-IA-1223 : aucun fichier du message ne s'ouvre (format ou taille). Absent avec une raison `format` ou `taille` : un autre fichier, non lu, est peut-être le bon.
  aucuneLisible?: true;
  // PIECES-RECOURS-OUVERTES (2026-11-24, ombre seule) : vrai quand la lecture demandée pour le recours (REGLE_LECTURE_RECOURS) a aussi lu les images
  // en ligne de l'unité au-dessus du seuil R12 d (capture collée, logo lourd). Absent : aucune image en ligne lue, une image en ligne lourde reste fermée.
  enLigneIncluses?: boolean;
}

// Ce que le flux a demandé, déduit de l'état du fil (jamais des classifieurs ni du contenu d'une pièce : le type d'une pièce ne se connaît qu'après
// l'avoir lue, la règle « non demandée = non lue » ne tient donc que par l'état) : e-mail n° 1 du flux 3 (photos, JUSTIFICATIFS_DEMANDES), e-mail B du
// flux 4 (attestation, ATTESTATION_ATTENDUE). Transporteur et prénom : la commande du dossier. null : aucune pièce demandée, rien n'est lu.
// `non_demandee` (décision G4 de Simon, 2026-11-16) : une pièce jointe hors attente, lue avec une consigne neutre (la décrire seulement), sans
// transporteur ni prénom ; elle ne décide jamais seule (vetoPieceNonDemandee).
// `produit_defectueux` (PRODUIT-DEFECTUEUX-SUITE, 2026-11-23) : photos demandées par T16, dernier envoi du fil, avec la commande de l'attente
// (jobs/entree.ts etatDAttente : la conversation du dossier garde T16 et sa commande ; sans elle, rien n'est demandé au sens de la lecture).
export interface ContextePieces { intention: 'erreur_preparation' | 'livre_non_recu' | 'produit_defectueux' | 'non_demandee'; carrierCode: string | null; prenom: string | null;
  // DOCUMENTS-IA-1223 : n° de commande et de colis attendus sur l'attestation ; photos déjà reçues avant la demande, donc non redemandées (flux 3).
  numeros?: string[]; dejaRecues?: PhotoRecue[] }
export const PHOTOS_RECUES = ['photo_produit', 'photo_etiquette'] as const;
export type PhotoRecue = (typeof PHOTOS_RECUES)[number];
export type ContextePiecesDemandees = ContextePieces & { intention: 'erreur_preparation' | 'livre_non_recu' | 'produit_defectueux' };
export const photosDeT16Attendues = (e: Entree): boolean => e.fil.etat === 'AUTO' && e.fil.modeleDejaEnvoye === 'T16' && e.fil.numeroDossier !== null;
export function contexteDesPieces(e: Entree): ContextePiecesDemandees | null {
  const intention = e.fil.etat === 'JUSTIFICATIFS_DEMANDES' ? 'erreur_preparation' : e.fil.etat === 'ATTESTATION_ATTENDUE' ? 'livre_non_recu'
    : photosDeT16Attendues(e) ? 'produit_defectueux' : null;
  if (intention === null) return null;
  const cmd = e.fil.numeroDossier === null ? undefined : e.commandes[e.fil.numeroDossier];
  const numeros = intention !== 'livre_non_recu' || e.fil.numeroDossier === null ? []
    : [e.fil.numeroDossier, ...(cmd?.colisSuivi ?? []).map((c) => c.numeroSuivi)].filter((n): n is string => n !== null);
  const dejaRecues = intention === 'erreur_preparation' ? e.fil.photosDejaRecues ?? [] : [];
  return {
    intention, carrierCode: cmd?.carrierCode ?? null, prenom: cmd?.prenom ?? null,
    ...(numeros.length === 0 ? {} : { numeros }), ...(dejaRecues.length === 0 ? {} : { dejaRecues }),
  };
}
// Contexte de la lecture faite par le passage : celui des pièces demandées s'il existe, sinon celui d'une pièce non demandée (pièce jointe hors
// attente). null : aucune pièce jointe à lire.
export function contexteLecture(e: Entree): ContextePieces | null {
  const demande = contexteDesPieces(e);
  if (demande !== null) return demande;
  return e.piecesJointes > 0 ? { intention: 'non_demandee', carrierCode: null, prenom: null } : null;
}

// --- Pièce non demandée lue (G4, 2026-11-16 ; docs/routage.md R2.2 3 ter) : la pièce ne choisit jamais un modèle, elle vérifie seulement qu'elle
// ne contredit pas celui que le TEXTE a choisi. Liste fermée des codes qu'une pièce neutre laisse passer. Jamais : T4 (avec photos, la demande va
// à la validation humaine), T9 (demanderait une précision que la pièce donne peut-être), T16 (redemanderait la photo jointe), T13 (hors des flux
// lus), T18 (réponse d'attente d'un partenariat, la suite est à l'équipe) ; ni T5 ou T8 (après validation humaine, jamais au premier message), ni T66
// (la pièce peut être le justificatif d'une réclamation ouverte). Décision de Simon du 2026-11-22 : les réponses d'information T15, T19 à T22 s'ouvrent
// aussi ; les vetos restent (consigne, type, défaut, contradiction : une photo du produit contredit encore tout code hors CODES_PRODUIT_EN_MAIN).
export const CODES_OUVRABLES_PIECE = ['T1', 'T2', 'T3', 'T6', 'T7', 'T10', 'T11', 'T12', 'T15', 'T19', 'T20', 'T21', 'T22'] as const;
export const estCodeOuvrablePiece = (code: string | null | undefined): boolean =>
  code !== null && code !== undefined && (CODES_OUVRABLES_PIECE as readonly string[]).includes(code);

// Seuls types neutres : ce qu'une cliente joint pour illustrer sa question (capture du compte ou de la confirmation, facture, photo du colis ou de
// l'étiquette, photo du produit sans défaut). La photo du produit n'est neutre que là où la cliente a la marchandise (CODES_PRODUIT_EN_MAIN).
const TYPES_NEUTRES: readonly TypePiece[] = ['capture_ecran', 'facture', 'photo_colis_etiquette', 'photo_produit'];
// Revue du lot 8 (2026-11-17) : une photo du produit, ou un produit visible ailleurs que sur une capture d'écran (page de la boutique ou du compte),
// prouve que la cliente l'a en main. Elle contredit tout modèle qui suppose la marchandise absente (en préparation, en route, en point relais,
// immobile, livré non reçu : T7 ferait signer une attestation de non-réception, T2 ouvrirait F1). Liste admise, refus par défaut : un code ajouté
// à CODES_OUVRABLES_PIECE est refusé tant qu'il n'est pas admis ici. Seule la rétractation (T3, retour d'un produit reçu) l'admet.
const CODES_PRODUIT_EN_MAIN: readonly string[] = ['T3'];
const produitEnMain = (c: CodesPiece): boolean => c.type_piece === 'photo_produit' || (c.produit_visible && c.type_piece !== 'capture_ecran');
// Un modèle qui redemande ce que la pièce apporte déjà est faux : T6 demande le n° de commande (une capture, une facture ou une étiquette le
// porte peut-être), T7 demande l'attestation et, au besoin, la pièce d'identité.
const REDONDANTES: Readonly<Record<string, readonly TypePiece[]>> = {
  T6: ['capture_ecran', 'facture', 'photo_colis_etiquette'],
  T7: ['attestation', 'piece_identite'],
};
// PIECES-SANS-OBJET (2026-11-23) : règle de la lecture demandée pour le recours (pièce non demandée derrière un texte en exception à faits, ombre
// seule). Le passage lit alors avec MODELE_PIECES_RECOURS (core/lecture-pieces.ts, Haiku : décision de Simon), jamais avec le modèle de G4.
export const REGLE_LECTURE_RECOURS = 'R2.2 lecture de la pièce non demandée, recours';

export const VETOS_PIECE = ['consigne', 'code', 'redondante', 'type', 'defaut', 'contradiction'] as const;
export type VetoPiece = (typeof VETOS_PIECE)[number] | `non_lue_${RaisonNonLue}`;

// Veto d'une pièce non demandée, ou null (la route du texte passe). Ordre : une pièce non lue (une seule suffit, comme pour les pièces demandées)
// ou aucune pièce lue ; une consigne lue dans une pièce ; un code hors liste ; une pièce que le modèle redemanderait (avant le type : une attestation
// jointe à un livré non reçu est d'abord redondante) ; un type non neutre (illisible, autre, attestation, pièce d'identité : une autre demande) ;
// un défaut visible ou incertain (une autre demande, peut-être un produit défectueux) ; enfin un produit en main sur un code qui le suppose absent
// (après le défaut, cause plus précise).
export function vetoPieceNonDemandee(l: LecturePieces, code: string | null): VetoPiece | null {
  if (l.nonLue !== null) return `non_lue_${l.nonLue}`;
  if (l.lues.length === 0) return 'non_lue_sans_piece';
  const codes = l.lues.map((p) => p.codes);
  if (codes.some((c) => c.instruction_detectee)) return 'consigne';
  if (!estCodeOuvrablePiece(code)) return 'code';
  if (codes.some((c) => (REDONDANTES[code!] ?? []).includes(c.type_piece))) return 'redondante';
  if (codes.some((c) => !TYPES_NEUTRES.includes(c.type_piece))) return 'type';
  if (codes.some((c) => c.defaut_visible !== 'non')) return 'defaut';
  if (!CODES_PRODUIT_EN_MAIN.includes(code!) && codes.some(produitEnMain)) return 'contradiction';
  return null;
}

// Moteur partout (2026-11-23, levée `piece_neutre`) : vetos d'une pièce non demandée qui ne dépendent pas du code, joués avant que le moteur choisisse
// (une reprise n'a pas encore de code) : non lue, consigne, type non neutre, défaut, produit en main (aucune fiche du moteur n'est T3). Les vetos du
// code (hors liste, redondante) jouent ensuite par fiche (core/moteur.ts admissibles, vetoPieceNonDemandee).
export function vetoPieceSansCode(l: LecturePieces): VetoPiece | null {
  if (l.nonLue !== null) return `non_lue_${l.nonLue}`;
  if (l.lues.length === 0) return 'non_lue_sans_piece';
  const codes = l.lues.map((p) => p.codes);
  if (codes.some((c) => c.instruction_detectee)) return 'consigne';
  if (codes.some((c) => !TYPES_NEUTRES.includes(c.type_piece))) return 'type';
  if (codes.some((c) => c.defaut_visible !== 'non')) return 'defaut';
  if (codes.some(produitEnMain)) return 'contradiction';
  return null;
}

// Motifs que la lecture peut rendre (liste b de R2.2). `pieces_a_lire` est interne : jamais une décision finale (le passage lit, puis route).
// Pièces conformes : aucune exception, la sortie d'avant (pieces_rattachees, fiche de validation humaine), marquée `lues_conformes`.
export const MOTIFS_PIECES = ['pieces_a_lire', 'pieces_non_conformes', 'pieces_non_lues', 'consigne_ia'] as const;

// Attestation attendue selon le transporteur (docs/flux-livre-non-recu.md §5) ; null : aucune (code absent ou inconnu). Mondial Relay : la générique (2026-11-30).
export function formulaireAttendu(carrierCode: string | null): Formulaire | null {
  if (carrierCode === null) return null;
  if (/^(?:GLS_|GLD_)/.test(carrierCode)) return 'non_reception_gls';
  if (/^(?:DPD_|DPC_)/.test(carrierCode)) return 'non_reception_dpd';
  if (/^(?:MRE|CPR|UPS|CHR|COL|DHL)/.test(carrierCode)) return 'non_reception_generique';
  return null;
}

export type IssuePieces =
  | { issue: 'pieces_conformes' | 'pieces_non_conformes'; sousRaison: null }
  | { issue: 'pieces_non_lues'; sousRaison: RaisonNonLue }
  | { issue: 'consigne_ia'; sousRaison: 'piece' };

// Table du §4 de la spécification : le code compare ce qui est demandé à ce qui est lu. Toute pièce non lue l'emporte (l'équipe la voit) ;
// une consigne lue dans une pièce, ensuite ; puis la conformité, pièce par pièce.
export function issueDesPieces(l: LecturePieces, intention: ContextePiecesDemandees['intention'], carrierCode: string | null, dejaRecues: readonly PhotoRecue[] = []): IssuePieces {
  if (l.nonLue !== null) return { issue: 'pieces_non_lues', sousRaison: l.nonLue };
  if (l.lues.length === 0) return { issue: 'pieces_non_lues', sousRaison: 'sans_piece' };
  const codes = l.lues.map((p) => p.codes);
  if (codes.some((c) => c.instruction_detectee)) return { issue: 'consigne_ia', sousRaison: 'piece' };
  const conforme = ((): boolean => {
    const photo = dejaRecues.includes('photo_produit') || codes.some((c) => c.type_piece === 'photo_produit' && c.produit_visible);
    // T16 (PRODUIT-DEFECTUEUX-SUITE) : une photo du produit sur laquelle le défaut est lu visible (`oui` seul : `incertain` ou `non` ne prouve rien).
    // Le produit n'est pas comparé à la commande (T16 n'en nomme aucun, aucune référence n'est transmise au modèle) : limite nommée.
    if (intention === 'produit_defectueux') return codes.some((c) => c.type_piece === 'photo_produit' && c.produit_visible && c.defaut_visible === 'oui');
    if (intention === 'erreur_preparation') {
      // Photo du produit reçu, et étiquette lisible (sur cette photo ou une autre). Le code-barres attendu n'est pas transmis au modèle
      // (GetProductInfo non lu par le passage) : `code_barres_concorde` n'est donc jamais retenu comme preuve.
      const etiquette = dejaRecues.includes('photo_etiquette') || codes.some((c) => (c.type_piece === 'photo_produit' || c.type_piece === 'photo_colis_etiquette') && c.etiquette_lisible === 'oui');
      return photo && etiquette;
    }
    // Flux 4 (e-mail B) : l'attestation du transporteur, remplie et signée, suffit. La pièce d'identité n'est demandée que si l'enquête la requiert
    // (colis perdu ou contestation, docs/flux-livre-non-recu.md:59) : aucun fait écrit ne le dit aujourd'hui, elle n'est donc jamais exigée ; jointe
    // et lue, un nom contraire au prénom de la commande rend le dossier non conforme (l'équipe regarde). DOCUMENTS-IA-1223 : de même une attestation non
    // datée, au nom d'une autre personne ou portant le n° d'un autre colis.
    return codes.some((c) => attestationComplete(c, carrierCode)) && !codes.some(pieceContraire);
  })();
  return { issue: conforme ? 'pieces_conformes' : 'pieces_non_conformes', sousRaison: null };
}

function attestationComplete(c: CodesPiece, carrierCode: string | null): boolean {
  const attendu = formulaireAttendu(carrierCode);
  return attendu !== null && c.type_piece === 'attestation' && c.attestation_formulaire === attendu && c.attestation_remplie === 'oui' && c.attestation_signee === 'oui' && c.attestation_datee !== 'non';
}
// Autre personne, ou autre commande.
export const pieceContraire = (c: CodesPiece): boolean =>
  ((c.type_piece === 'piece_identite' || c.type_piece === 'attestation') && c.nom_concordant === 'non') || (c.type_piece === 'attestation' && c.numero_concordant === 'non');

// DOCUMENTS-IA-1223 : attestations qui prouvent assez pour ouvrir la réclamation F3 sans clic, et les seules pièces transmises à Futurlog : formulaire du
// transporteur, rempli, signé, daté, au prénom de la commande ou à son n° (commande ou colis), les deux lisibles quand ils sont écrits. Vide : une personne valide.
export function attestationsSures(l: LecturePieces, carrierCode: string | null): PieceLue[] {
  if (issueDesPieces(l, 'livre_non_recu', carrierCode).issue !== 'pieces_conformes') return [];
  return l.lues.filter(({ codes: c }) => {
    const reperes = [c.nom_concordant, c.numero_concordant ?? 'sans_objet'];
    return attestationComplete(c, carrierCode) && c.attestation_datee === 'oui' && reperes.includes('oui') && !reperes.includes('illisible') && c.identite_visible === false;
  });
}
// Le message ne fait qu'accompagner le document : chaque mot est compris (core/accompagnement.ts). En attente d'attestation, aucun classifieur ne lit le message.
export const documentSeulementAccompagne = (e: Pick<Entree, 'messages' | 'expediteur' | 'fil' | 'commandes'>): boolean =>
  accompagnementSeul(e.messages.map((m) => m.texte), [e.expediteur.nomAffichage, e.commandes[e.fil.numeroDossier ?? '']?.prenom ?? null]);
// Un colis renvoyé (`#19387BIS`) ou plusieurs colis : la réclamation doit nommer le bon, une personne le choisit.
export function f3SansClic(e: Entree): boolean {
  const cmd = e.commandes[e.fil.numeroDossier ?? ''];
  if (cmd === undefined) return true; // refusé plus loin (etat_non_relu)
  return documentSeulementAccompagne(e) && cmd.renvoi !== true && cmd.etatsColis.length <= 1 && e.pieces !== undefined && attestationsSures(e.pieces, cmd.carrierCode).length > 0;
}

// PIECE-JOINTE-OMBRE-1203 : enregistrement d'ombre seule d'une décision du texte (core/route.ts pieceIgnoreeEnOmbre). Construit ici : la décision n'est jamais
// écrite comme une sortie du routeur (graphe.test.ts lit les motifs et codes littéraux de core/route.ts).
export function decisionPieceIgnoree(
  p: { route: Route; motif: string; regle: string; codeMessage?: CodeMessage | null; variante?: string | null; prenom?: string | null; actions?: CodeAction[] },
  veto: string | null,
): PieceIgnoreeOmbre {
  return {
    ombreSeule: true, route: p.route, routeAujourdhui: 'exception', motif: p.motif, regle: p.regle, code: p.codeMessage ?? null,
    variante: p.variante ?? null, prenomPresent: (p.prenom ?? null) !== null, actions: [...(p.actions ?? [])], veto,
  };
}

// PIECE-JOINTE-OMBRE-PERSISTANCE : marque lisible, dans la règle de la ligne `simulations` du rejeu complet, d'une décision d'ombre posée à la place de la
// garde des pièces (motif inchangé : piece_jointe_inattendue, que la contrainte `simulations_texte_inattendu` et la neutralisation des lectures exigent).
export const MARQUE_REGLE_PIECE_OMBRE = 'piece_jointe_ignoree_en_ombre';
export const reglePieceOmbre = (o: Pick<PieceIgnoreeOmbre, 'motif' | 'regle'>): string => `${MARQUE_REGLE_PIECE_OMBRE} : ${o.motif} : ${o.regle}`.slice(0, 200);
export const estPieceOmbre = (regle: string): boolean => regle.startsWith(`${MARQUE_REGLE_PIECE_OMBRE} : `);

// Article manquant lu par A ET B (docs/flux-erreur-produit.md §1) : intention erreur de préparation et un sous-type d'article manquant chacun, lu brut.
const SOUS_TYPES_ARTICLE_MANQUANT: readonly string[] = ['produit_manquant', 'article_manquant', 'quantite'];
const manqueLu = (x: Entree['A']): boolean => x !== null && x.intention === 'erreur_preparation' && SOUS_TYPES_ARTICLE_MANQUANT.includes(x.sousType?.trim().toLowerCase().replace(/[\s-]+/g, '_') ?? '');
// PRODUIT-MANQUANT-1228 : délai de réclamation de Brow.X, à compter de la livraison ; passé, il n'est pas écrit. Date de livraison inconnue (tous les transporteurs sauf UPS) :
// il court encore à coup sûr ou presque quand le colis est parti depuis deux semaines au plus ; au-delà, on ne sait pas, il n'est pas écrit.
export const DELAI_RECLAMATION_JOURS = 7;
const EXPEDITION_RECENTE_JOURS = 14;
interface Ages { livreeIlYaJours?: number | null; expedieeIlYaJours?: number | null }
export const delaiPasse = (c: Ages): boolean => (c.livreeIlYaJours != null ? c.livreeIlYaJours > DELAI_RECLAMATION_JOURS : (c.expedieeIlYaJours ?? Infinity) > EXPEDITION_RECENTE_JOURS);
// Variantes de T4 posées par le routeur, lues à l'envoi (jobs/actions.ts) : article manquant (T200), et phrase du délai retirée.
export const VARIANTE_MANQUANT = 'article_manquant';
export const VARIANTE_SANS_DELAI = 'sans_delai';
export const varianteT4 = (manquant: boolean, c: Ages): string | undefined =>
  [...(manquant ? [VARIANTE_MANQUANT] : []), ...(delaiPasse(c) ? [VARIANTE_SANS_DELAI] : [])].join('_') || undefined;
export const articleManquantLu = (e: Pick<Entree, 'A' | 'B'>): boolean => manqueLu(e.A) && manqueLu(e.B);
// PRODUIT-MANQUANT-1228 : le choix du texte et de l'attestation seulement (jamais une décision). Les lectures laissent souvent le sous-type vide (926 : « il y a pas tous les
// produits ») : le message le dit alors, et aucune lecture ne dit autre chose (mauvais produit, article en trop).
// Ni « il ne manque rien », ni « j'ai manqué le livreur », ni le sujet choisi dans le formulaire du site, ni un produit reçu à la place d'un autre.
const MANQUE_ECRIT = /\bmanqu\p{L}*|\bincompl[eè]te?s?\b|\bpas (?:tou[ts]|toutes?) (?:les |mes |ma |la |le )?(?:produits?|articles?|commande|contenu)/iu;
const PAS_UN_MANQUE = /produit manquant ou erreur de commande|\brien ne (?:me |nous )?manqu\p{L}*|\bne (?:me |nous )?manqu\p{L}* (?:rien|pas|plus|aucun\p{L}*)|\bmanqu\p{L}* (?:le |la |mon |votre |son |l[’'])?(?:livreur|livraison|passage|facteur|appel|rendez)/giu;
const AUTRE_PRODUIT = /\bmauvais\p{L}*|\bau lieu\b|[àa] la place\b|\bpas (?:le |la |les |du |de la )?bon\p{L}*|\berreur d[e’'] ?(?:produit|teinte|taille|article|r[ée]f)/iu;
export const articleManquant = (e: Pick<Entree, 'A' | 'B'>, texte: string): boolean => {
  if (articleManquantLu(e)) return true;
  const net = texte.replace(PAS_UN_MANQUE, ' ');
  return [e.A, e.B].every((x) => x === null || x.intention !== 'erreur_preparation' || x.sousType == null || manqueLu(x)) && MANQUE_ECRIT.test(net) && !AUTRE_PRODUIT.test(net);
};

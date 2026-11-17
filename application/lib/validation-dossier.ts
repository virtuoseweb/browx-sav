// Fiche de validation (migration 0038, store/validations.ts) : l'équipe valide une réclamation Futurlog F2 (erreur de préparation) ou F3 (livré non
// reçu) après les pièces rattachées par le routeur. Cette logique est séparée de la Server Action (app/(app)/dossiers/[id]/commandes-validation.ts)
// pour être appelée pour de vrai par lib/validation-dossier.spec.ts ; la Server Action ne branche que les dépendances réelles.
//
// Rien n'est deviné ni pris du navigateur : le code (F2, F3), la commande et le message vu viennent de la dernière décision du routeur
// (ficheDeDecision) ; le navigateur ne poste que des empreintes (fil, message, pièce) et les champs de la saisie. Ordre :
//   1. les contrôles de « Relancer le flux » (lib/relance-fil.ts, controlerRelance) : confirmation, arrêt, fil du dossier, réponse en cours ou partie ;
//   2. fil pris en main par l'équipe : refusé (le passage ignorerait la validation d'un fil humain) ;
//   3. fiche ouverte par la dernière décision ; Gmail relu : le dernier message de la cliente est toujours celui que le routeur a décidé, et celui
//      que la page montrait (sinon « elle a écrit entre-temps ») ; aucune réponse de l'équipe dans Gmail ;
//   4. saisie (validerSaisie), message cité (F2), pièces : chacune retrouvée dans le fil, TÉLÉCHARGÉE et vérifiée (signature jpeg, png ou pdf,
//      5 Mo au plus) ; une pièce refusée l'est avec sa raison, jamais en silence.
// Le passage `fil` et le module d'écriture refont tout cela avant la réclamation (jobs/passage.ts, jobs/actions.ts preparerTicketValide).
import { sansNosBrouillons } from '../../connectors/gmail-brouillons.ts';
import type { FilGmail, MessageGmail, PieceJointe } from '../../connectors/gmail.ts';
import { formatDe } from '../../core/lecture-pieces.ts';
import { analyserFil, estAdresseBrowX, nosEnvois } from '../../jobs/entree.ts';
import { PIECE_VALIDEE_MAX_OCTETS, nomGenere, validerPieces, validerSaisie } from '../../store/validations.ts';
import type { CodeValidation, FicheOuverte, IssueReservation, LigneValidation, PieceValidee } from '../../store/validations.ts';
import type { Role } from '../../store/reglages.ts';
import type { Lecture } from './lecture-directe.ts';
import { valeurEmpreinte } from './pieces-jointes.ts';
import { controlerRelance } from './relance-fil.ts';
import type { CodeRefusRelance, DepotRelance, OutilsRelance } from './relance-fil.ts';

export type CodeRefusValidation =
  | CodeRefusRelance | 'fil_pris_en_main' | 'fil_humain' | 'fiche_inconnue' | 'validation_perimee' | 'saisie_invalide' | 'message_cite_absent'
  | 'aucune_piece' | 'trop_de_pieces' | 'piece_en_double' | 'piece_introuvable' | 'piece_type_refuse' | 'piece_trop_lourde' | 'piece_illisible'
  | 'deja_validee' | 'autre_validation' | 'ticket_existant';

export interface DepotValidation extends DepotRelance {
  humain(filId: string): Promise<boolean>; // état HUMAIN en base (« Je m'en occupe »)
  fiche(dossierId: number, filId: string): Promise<FicheOuverte | null>; // ficheDeDecision(derniereDecisionDuFil)
}
export interface OutilsValidation extends OutilsRelance {
  lirePiece(messageId: string, attachmentId: string, max: number): Promise<Lecture<Uint8Array>>;
}
export interface DemandeValidation {
  role: Role;
  auteur: string;
  confirme: boolean;
  dossierId: number;
  filId: string;
  vu: string; // empreinte du message que la page montrait (valeurEmpreinte)
  champs: Record<string, string>;
  cite: string; // empreinte du message cité (F2) ; '' en F3
  pieces: string[]; // `<empreinte du message>/<partie>`, dans l'ordre choisi
  maintenant: Date;
}
export type IssuePreparation = { ok: true; ligne: LigneValidation } | { ok: false; code: CodeRefusValidation; detail: string | null };
const refus = (code: CodeRefusValidation, detail: string | null = null): IssuePreparation => ({ ok: false, code, detail });

// Types annoncés qu'on télécharge pour vérifier la signature ; tout autre (HEIC, webp, docx…) est refusé tel quel, jamais converti.
const TYPES_ADMIS = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'application/pdf', 'application/octet-stream']);
const FORMATS_ADMIS: ReadonlySet<string> = new Set(['jpeg', 'png', 'pdf']);
export type RaisonPiece = 'piece_type_refuse' | 'piece_trop_lourde' | 'piece_illisible';

// Raison qui écarte une pièce d'après ce que Gmail en dit (avant tout téléchargement), ou null : admissible sous réserve de la signature.
export function raisonPieceAnnoncee(p: { type: string; taille: number | null; telechargeable: boolean; emailJoint: boolean }): RaisonPiece | null {
  if (!p.telechargeable || p.emailJoint) return 'piece_illisible';
  if (!TYPES_ADMIS.has(p.type.split(';')[0]!.trim().toLowerCase())) return 'piece_type_refuse';
  if (p.taille !== null && p.taille > PIECE_VALIDEE_MAX_OCTETS) return 'piece_trop_lourde';
  return null;
}

// Raison qui écarte des octets téléchargés, ou leur format.
export function raisonOctets(octets: Uint8Array): { raison: RaisonPiece } | { format: PieceValidee['format'] } {
  if (octets.byteLength === 0) return { raison: 'piece_illisible' };
  if (octets.byteLength > PIECE_VALIDEE_MAX_OCTETS) return { raison: 'piece_trop_lourde' };
  const f = formatDe(octets);
  return f !== null && FORMATS_ADMIS.has(f) ? { format: f as PieceValidee['format'] } : { raison: 'piece_type_refuse' };
}

const VALEUR_PIECE = /^(e:[0-9a-f]{16})\/(r|\d{1,4}(\.\d{1,4}){0,9})$/;

export async function preparerValidation(d: DepotValidation, o: OutilsValidation | null, q: DemandeValidation): Promise<IssuePreparation> {
  const controle = await controlerRelance(d, o, { role: q.role, confirme: q.confirme, dossierId: q.dossierId, filId: q.filId });
  if (!controle.ok) return refus(controle.code, controle.detail);
  if (o === null) return refus('configuration_absente');
  if (await d.humain(q.filId)) return refus('fil_pris_en_main');
  const fiche = await d.fiche(q.dossierId, q.filId);
  if (fiche === null) return refus('fiche_inconnue');

  const lu = await o.lireFil(q.filId);
  if (lu.etat !== 'ok') return refus('gmail_indisponible', lu.raison);
  const fil: FilGmail = sansNosBrouillons(lu.valeur);
  const a = analyserFil(fil, o.boite, nosEnvois(await d.nos(q.filId)));
  if (a.type !== 'retenu') return refus('fil_ecarte', a.raison);
  if (a.fil.humain) return refus('fil_humain');
  if (a.fil.dernierMessage !== fiche.messageVu || q.vu !== valeurEmpreinte(fiche.messageVu)) return refus('validation_perimee');

  const saisie = validerSaisie(fiche.code, q.champs, q.maintenant);
  if (!saisie.ok) return refus('saisie_invalide', saisie.champ);
  const deLaCliente = fil.messages.filter((m) => !estAdresseBrowX(m.de.adresse.trim(), o.boite));
  const parEmpreinte = new Map(deLaCliente.map((m) => [valeurEmpreinte(m.id), m] as const));
  let messageCite: string | null = null;
  if (fiche.code === 'F2') {
    const m = parEmpreinte.get(q.cite);
    if (m === undefined || m.texte.trim() === '') return refus('message_cite_absent');
    messageCite = m.id;
  }

  if (q.pieces.length === 0) return refus('aucune_piece');
  if (q.pieces.length > 3) return refus('trop_de_pieces');
  if (new Set(q.pieces).size !== q.pieces.length) return refus('piece_en_double');
  const pieces: PieceValidee[] = [];
  for (const [i, valeur] of q.pieces.entries()) {
    const v = VALEUR_PIECE.exec(valeur);
    const m: MessageGmail | undefined = v === null ? undefined : parEmpreinte.get(v[1]!);
    const p: PieceJointe | undefined = m?.pieces?.find((x) => x.cle === v![2]);
    if (m === undefined || p === undefined) return refus('piece_introuvable', String(i + 1));
    const annoncee = raisonPieceAnnoncee({ type: p.type, taille: p.taille, telechargeable: p.attachmentId !== null, emailJoint: p.emailJoint });
    if (annoncee !== null) return refus(annoncee, p.nom);
    const c = await o.lirePiece(m.id, p.attachmentId!, PIECE_VALIDEE_MAX_OCTETS);
    if (c.etat !== 'ok') return refus(c.statut === 413 ? 'piece_trop_lourde' : 'piece_illisible', p.nom);
    const r = raisonOctets(c.valeur);
    if ('raison' in r) return refus(r.raison, p.nom);
    pieces.push({ message: m.id, partie: p.cle, rang: i + 1, fichier: nomGenere(i + 1, r.format), format: r.format, taille: c.valeur.byteLength });
  }
  const controlePieces = validerPieces(pieces);
  if (controlePieces !== null) return refus(controlePieces === 'piece_invalide' ? 'piece_illisible' : controlePieces);

  return {
    ok: true,
    ligne: {
      dossierId: q.dossierId, filId: q.filId, codeAction: fiche.code, commande: fiche.commande, auteur: q.auteur, messageVu: fiche.messageVu, messageCite,
      variables: saisie.variables, pieces,
    },
  };
}

// Issue d'une réservation en code de refus de la fiche (store/validations.ts reserverValidation).
export const refusReservation = (r: IssueReservation): CodeRefusValidation | null => (r.ok ? null : r.code);

// --- Ce que la fiche propose (rendu, sans téléchargement) ---

export interface PieceProposee { valeur: string; nom: string; taille: number | null; raison: RaisonPiece | null }
export interface MessageProposee { valeur: string; date: number }
export interface MessageLu {
  id: string; adresse: string; date: number; brouillon?: boolean;
  pieces?: { cle: string; nom: string; type: string; taille: number | null; telechargeable: boolean; emailJoint: boolean }[];
}

// Messages de la cliente (ni brouillon, ni Brow.X) et toutes leurs pièces, chacune avec la raison qui l'écarte (null : proposée). Rien n'est retiré
// en silence : une pièce HEIC, trop lourde ou illisible reste listée avec sa raison.
export function piecesProposees(messages: readonly MessageLu[], boite: string | null): { messages: MessageProposee[]; pieces: PieceProposee[] } {
  const siens = messages.filter((m) => !m.brouillon && (boite === null || !estAdresseBrowX(m.adresse.trim(), boite))).sort((a, b) => a.date - b.date);
  return {
    messages: siens.map((m) => ({ valeur: valeurEmpreinte(m.id), date: m.date })),
    pieces: siens.flatMap((m) => (m.pieces ?? []).map((p) => ({ valeur: `${valeurEmpreinte(m.id)}/${p.cle}`, nom: p.nom, taille: p.taille, raison: raisonPieceAnnoncee(p) }))),
  };
}

export type { CodeValidation };

// PIECES-FUTURLOG-1225 (Simon, 2026-12-25 : « je vois pas la possibilité d'envoyer une pièce jointe à futurlog […] la cliente envoie ses preuves, le service devrait être
// capable de se servir de ses preuves pour les échanger avec futurlog ») : ce que Futurlog accepte en pièce jointe, à l'ouverture d'un ticket comme dans une réponse.
// Documentation technique Futurlog relue le 2026-12-25 : `Attachments` dans CreateSupportRequest ET ReplySupportRequest, 10 fichiers au plus, 10 Mo chacun, 50 Mo en tout,
// png, jpg, pdf, csv, txt (elle disait 3 fichiers de 5 Mo le 2026-11-10). Elle ne dit pas si le total compte les octets ou leur base64 (un tiers de plus) : borne prudente.
// Module sans import : lu par le connecteur, le passage et l'application.
export const PIECES_FUTURLOG_MAX = 10;
export const PIECE_FUTURLOG_MAX_OCTETS = 10_000_000;
export const PIECES_FUTURLOG_TOTAL_OCTETS = 37_000_000;

// Preuves d'une cliente : photos et PDF. Futurlog refuse `.jpeg`, webp, HEIC et toute vidéo ; rien n'est converti.
export type FormatFuturlog = 'jpeg' | 'png' | 'pdf';
const EXTENSION: Record<FormatFuturlog, string> = { jpeg: 'jpg', png: 'png', pdf: 'pdf' };
export const estFormatFuturlog = (f: string | null): f is FormatFuturlog => f !== null && Object.hasOwn(EXTENSION, f);
// Nom généré, jamais celui de la cliente (il peut porter son nom).
export const nomPieceFuturlog = (rang: number, format: FormatFuturlog): string => `piece-${rang}.${EXTENSION[format]}`;

// Une pièce choisie : où la relire dans Gmail au moment de l'envoi. Jamais son nom ni ses octets (rien d'une pièce n'est gardé en base).
export interface PieceChoisie { filId: string; messageGmail: string; partie: string }

export type RaisonPieceFuturlog = 'format' | 'taille' | 'illisible';
const TYPES_ADMIS = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'application/pdf', 'application/octet-stream']);
// Raison qui écarte une pièce d'après ce que Gmail en dit, avant tout téléchargement ; null : admise, sous réserve de la signature du contenu, relue à l'envoi.
export function raisonPieceFuturlog(p: { type: string; taille: number | null; telechargeable: boolean; emailJoint: boolean }): RaisonPieceFuturlog | null {
  if (p.emailJoint || !TYPES_ADMIS.has(p.type.split(';')[0]!.trim().toLowerCase())) return 'format';
  if (!p.telechargeable) return 'illisible';
  return p.taille !== null && p.taille > PIECE_FUTURLOG_MAX_OCTETS ? 'taille' : null;
}

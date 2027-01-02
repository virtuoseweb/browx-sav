// Envoi des messages écrits à Futurlog par l'équipe depuis le dossier (FIL-FUTURLOG-1218) : appelé par le passage (`manuels`, lancé au clic, puis chaque
// passage planifié), jamais par l'application. Porte : celle des envois de l'équipe (interrupteur et `envoi_manuel_actif`, store/db.ts reglagesEnvoiManuel),
// relue juste avant ; fermée, les lignes restent `planifie`. Un appel par ligne, sans réessai (deux appels créent deux tickets) : refus sûr de Futurlog →
// `echec` ; tout le reste (réseau, 5xx, n° absent) → `ambigu`, jamais rejoué, à vérifier dans MyFuturLog. Le texte n'est jamais journalisé.
// PIECES-FUTURLOG-1225 : les pièces choisies sont relues dans Gmail et vérifiées AVANT l'appel ; une seule illisible, changée ou refusée → `echec`
// (`piece:<raison>`), rien n'est parti : jamais un message « ci-joint » avec une pièce en moins.
import { ErreurFuturlog } from '../connectors/futurlog.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { formatDe } from '../core/lecture-pieces.ts';
import { PIECES_FUTURLOG_TOTAL_OCTETS, PIECE_FUTURLOG_MAX_OCTETS, estFormatFuturlog, nomPieceFuturlog } from '../core/pieces-futurlog.ts';
import type { PieceChoisie } from '../core/pieces-futurlog.ts';
import { reglagesEnvoiManuel } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { issueTicketManuel, prendreTicketsManuels } from '../store/tickets-manuels.ts';

export const TICKETS_MANUELS_PAR_PASSAGE = 10;

// Forme d'une création de ticket (DemandeTicket du module d'écriture Futurlog, que seul jobs/actions.ts importe), recopiée ici.
export interface PieceDeTicket { nom: string; contenu: Uint8Array }
export interface DemandeTicketManuelle { sujet: string; message: string; commande: string; pieces: PieceDeTicket[] }
export interface OutilsTicketsManuels {
  creerTicket(d: DemandeTicketManuelle): Promise<{ ticket: string; logId: number | null }>;
  repondreTicket(ticket: string, message: string, pieces: PieceDeTicket[]): Promise<{ logId: number | null }>;
  lireFil?(filId: string): Promise<Pick<FilGmail, 'messages'>>;
  lirePiece?(messageId: string, attachmentId: string, max: number): Promise<Uint8Array>;
}

export type RaisonPiece = 'absente' | 'illisible' | 'format' | 'taille' | 'total';
// Pièces relues dans Gmail (GET seul) : l'attachmentId change à chaque lecture, jamais gardé ; le format vient de la signature du contenu, pas du type annoncé.
export async function relirePieces(choisies: readonly PieceChoisie[], outils: Pick<OutilsTicketsManuels, 'lireFil' | 'lirePiece'>): Promise<PieceDeTicket[] | { raison: RaisonPiece }> {
  const fils = new Map<string, Pick<FilGmail, 'messages'>>();
  const lues: PieceDeTicket[] = [];
  let total = 0;
  for (const [i, c] of choisies.entries()) {
    if (outils.lireFil === undefined || outils.lirePiece === undefined) return { raison: 'illisible' };
    let contenu: Uint8Array;
    try {
      const fil = fils.get(c.filId) ?? await outils.lireFil(c.filId);
      fils.set(c.filId, fil);
      const p = fil.messages.find((m) => m.id === c.messageGmail)?.pieces?.find((x) => x.cle === c.partie);
      if (p === undefined || p.attachmentId === null || p.emailJoint) return { raison: 'absente' };
      contenu = await outils.lirePiece(c.messageGmail, p.attachmentId, PIECE_FUTURLOG_MAX_OCTETS);
    } catch (e) {
      return { raison: (e as { statut?: unknown } | null)?.statut === 413 ? 'taille' : 'illisible' };
    }
    if (contenu.byteLength > PIECE_FUTURLOG_MAX_OCTETS) return { raison: 'taille' };
    const format = formatDe(contenu);
    if (!estFormatFuturlog(format)) return { raison: 'format' };
    if ((total += contenu.byteLength) > PIECES_FUTURLOG_TOTAL_OCTETS) return { raison: 'total' };
    lues.push({ nom: nomPieceFuturlog(i + 1, format), contenu });
  }
  return lues;
}

export async function envoyerTicketsManuels(db: Db, outils: OutilsTicketsManuels | null, journal: (l: string) => void = console.log,
  nonParti?: (t: { id: number; auteur: string }) => Promise<void>): Promise<Record<string, number>> { // `nonParti` : refus ou issue inconnue
  const comptes: Record<string, number> = {};
  const compter = (k: string, n = 1): void => { comptes[k] = (comptes[k] ?? 0) + n; };
  let r;
  try {
    r = await reglagesEnvoiManuel(db);
  } catch {
    compter('tickets_manuels_reglage_illisible');
    return comptes;
  }
  if (r.arret || !r.actif) return comptes;
  if (outils === null) {
    compter('tickets_manuels_sans_acces');
    return comptes;
  }
  for (const t of await prendreTicketsManuels(db, TICKETS_MANUELS_PAR_PASSAGE)) {
    const pieces = await relirePieces(t.pieces, outils);
    if (!Array.isArray(pieces)) {
      await issueTicketManuel(db, t.id, { statut: 'echec', detail: `piece:${pieces.raison}` });
      compter('tickets_manuels_piece_refusee');
      journal(`ticket manuel ${t.id} : pièce non jointe (${pieces.raison}), rien n'est parti`);
      await nonParti?.(t);
      continue;
    }
    if (pieces.length > 0) compter('tickets_manuels_pieces', pieces.length);
    try {
      if (t.ticketCible !== null) {
        const { logId } = await outils.repondreTicket(t.ticketCible, t.texte, pieces);
        await issueTicketManuel(db, t.id, { statut: 'envoye', ticketFuturlog: t.ticketCible, logId: logId === null ? null : String(logId) });
      } else {
        const cree = await outils.creerTicket({ sujet: t.sujet ?? '', message: t.texte, commande: t.commande ?? '', pieces });
        await issueTicketManuel(db, t.id, { statut: 'envoye', ticketFuturlog: cree.ticket, logId: cree.logId === null ? null : String(cree.logId) });
      }
      compter('tickets_manuels_envoyes');
    } catch (e) {
      const sur = e instanceof ErreurFuturlog && e.code !== 'ticket_ambigu';
      const code = e instanceof ErreurFuturlog ? e.code : 'interne';
      await issueTicketManuel(db, t.id, { statut: sur ? 'echec' : 'ambigu', detail: `${sur ? 'refus' : 'ambigu'}:${code}` });
      compter(sur ? 'tickets_manuels_echec' : 'tickets_manuels_ambigu');
      journal(`ticket manuel ${t.id} : ${sur ? 'refusé par Futurlog' : 'issue inconnue, jamais rejoué'} (${code})`);
      await nonParti?.(t);
    }
  }
  return comptes;
}

// Pièces de la cliente à joindre à un message pour Futurlog (PIECES-FUTURLOG-1225). La liste vient de toutes ses conversations (une cliente écrit souvent dans un second
// fil, ou envoie ses photos à part), lues en base (store/fils-gardes.ts) : aucun appel à Gmail. Le navigateur ne poste que des empreintes ; le serveur les retrouve dans
// cette même liste, refaite pour la demande. Rien n'est téléchargé ici : le passage relit chaque pièce juste avant l'envoi (jobs/tickets-manuels.ts relirePieces).
import { PIECES_FUTURLOG_MAX, PIECES_FUTURLOG_TOTAL_OCTETS, raisonPieceFuturlog } from '../../core/pieces-futurlog.ts';
import type { PieceChoisie, RaisonPieceFuturlog } from '../../core/pieces-futurlog.ts';
import { PIECE_MIN_KO } from '../../core/route.ts';
import { estAdresseBrowX } from '../../jobs/entree.ts';
import type { Db } from '../../store/db.ts';
import { lireFilsGardes } from '../../store/fils-gardes.ts';
import { filsDeLaCliente } from '../../store/tickets-manuels.ts';
import { auteurAffiche, boiteSav } from './lecture-directe.ts';
import type { FilGmail } from '../../connectors/gmail.ts';
import { hrefPiece, valeurEmpreinte } from './pieces-jointes.ts';
import { lireAvis } from '../../store/avis-pieces.ts';
import { avisDeLaPiece } from './avis-pieces.ts';
import type { AvisAffiche } from './avis-pieces.ts';

export interface PiecePourFuturlog {
  valeur: string; // « <empreinte du message>/<partie> », seule valeur postée
  choix: PieceChoisie; // jamais rendu dans la page
  nom: string; type: string; taille: number | null; le: number; href: string; raison: RaisonPieceFuturlog | null;
  avis?: AvisAffiche | null; // AVIS-PIECES-1225
  commande: string | null; // celle de la demande qui porte la conversation ; null : aucune citée
}

// Pièces des messages de la cliente, de la plus ancienne à la plus récente. Une image collée de moins de 30 Ko est un logo de signature : absente. Une pièce que Futurlog
// refuse reste listée avec sa raison. Un même fil rattaché à deux demandes, ou la même pièce lue deux fois, n'apparaît qu'une fois.
export function piecesDeLaCliente(fils: readonly { dossierId: number; commande?: string | null; fil: Pick<FilGmail, 'id' | 'messages'> }[], boite: string): PiecePourFuturlog[] {
  const vues = new Set<string>();
  return fils.flatMap(({ dossierId, commande = null, fil }) => fil.messages
    .filter((m) => !m.labelIds.includes('DRAFT') && !m.labelIds.includes('SENT') && !estAdresseBrowX(auteurAffiche(m).adresse.trim(), boite))
    .flatMap((m) => (m.pieces ?? []).filter((p) => !(p.enLigne && p.taille !== null && p.taille <= PIECE_MIN_KO * 1000)).map((p): PiecePourFuturlog => ({
      valeur: `${valeurEmpreinte(m.id)}/${p.cle}`, choix: { filId: fil.id, messageGmail: m.id, partie: p.cle }, commande, nom: p.nom, type: p.type, taille: p.taille, le: m.date,
      href: hrefPiece({ dossierId, filId: fil.id, messageId: m.id, cle: p.cle }),
      raison: raisonPieceFuturlog({ type: p.type, taille: p.taille, telechargeable: p.attachmentId !== null, emailJoint: p.emailJoint }),
    }))))
    .filter((p) => !vues.has(p.valeur) && vues.add(p.valeur) !== undefined).sort((a, b) => a.le - b.le);
}

// Ne rejette jamais : base muette, le formulaire s'affiche sans pièces et le dit (`null`).
export async function lirePiecesDeLaCliente(db: Pick<Db, 'select' | 'execute'>, dossierId: number, env: Record<string, string | undefined>): Promise<PiecePourFuturlog[] | null> {
  try {
    const boite = boiteSav(env);
    if (boite === null) return null; // sans l'adresse du SAV, nos propres pièces passeraient pour celles de la cliente
    const siens = await filsDeLaCliente(db, dossierId);
    const gardes = await lireFilsGardes(db, siens.map((f) => f.filId));
    const pieces = piecesDeLaCliente(siens.flatMap((f) => { const g = gardes.get(f.filId); return g === undefined ? [] : [{ dossierId: f.dossierId, commande: f.commande, fil: g.fil }]; }), boite);
    const lus = await lireAvis(db, pieces.map((p) => ({ messageId: p.choix.messageGmail, cle: p.choix.partie })));
    return pieces.map((p) => ({ ...p, avis: avisDeLaPiece(p.choix.messageGmail, { cle: p.choix.partie, type: p.type, taille: p.taille, emailJoint: false }, lus) }));
  } catch {
    return null;
  }
}

export type RefusPieces = 'trop_de_pieces' | 'pieces_trop_lourdes' | 'piece_introuvable';
// Valeurs postées → pièces à joindre, dans l'ordre de la liste. Une valeur inconnue ou une pièce que Futurlog refuse arrête tout : rien n'est joint à moitié.
export function choisirPieces(postees: readonly string[], liste: readonly PiecePourFuturlog[] | null): { ok: true; pieces: PieceChoisie[] } | { ok: false; code: RefusPieces } {
  const voulues = new Set(postees);
  if (voulues.size === 0) return { ok: true, pieces: [] };
  const trouvees = (liste ?? []).filter((p) => voulues.has(p.valeur) && p.raison === null);
  if (trouvees.length !== voulues.size) return { ok: false, code: 'piece_introuvable' };
  if (trouvees.length > PIECES_FUTURLOG_MAX) return { ok: false, code: 'trop_de_pieces' };
  if (trouvees.reduce((n, p) => n + (p.taille ?? 0), 0) > PIECES_FUTURLOG_TOTAL_OCTETS) return { ok: false, code: 'pieces_trop_lourdes' };
  return { ok: true, pieces: trouvees.map((p) => p.choix) };
}

// Cochées d'office quand Futurlog demande des photos : celles qu'il accepte, d'une conversation sur la commande du ticket ou sans commande citée, pas encore envoyées dans
// ce ticket, sous les bornes d'un message. Pour une attestation, rien n'est coché : une pièce d'identité peut s'y trouver, une personne choisit.
export function piecesACocher(liste: readonly PiecePourFuturlog[], envoyees: ReadonlySet<string>, commande: string | null): Set<string> {
  const cochees = new Set<string>();
  let total = 0;
  for (const p of liste) {
    if (p.raison !== null || (p.commande !== null && p.commande !== commande) || envoyees.has(cleChoix(p.choix)) || cochees.size >= PIECES_FUTURLOG_MAX || total + (p.taille ?? 0) > PIECES_FUTURLOG_TOTAL_OCTETS) continue;
    cochees.add(p.valeur);
    total += p.taille ?? 0;
  }
  return cochees;
}
export const cleChoix = (c: Pick<PieceChoisie, 'messageGmail' | 'partie'>): string => `${c.messageGmail}/${c.partie}`;

// Conversation où répondre à une demande, lue en base (conversations gardées, store/fils-gardes.ts) : la plus récente de la demande, avec les dates des derniers messages connus
// (de la cliente ; du fil), que l'envoi compare à Gmail relu (lib/envoi-manuel.ts `vu`, `vuFil`), et le texte de son dernier message. Partagée par « À confirmer » et les fiches.
import { desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { estAdresseBrowX } from '../../jobs/entree.ts';
import { lireFilsGardes } from '../../store/fils-gardes.ts';
import { dossiersFils, fils } from '../../store/schema.ts';
import type { MessageGmail } from '../../connectors/gmail.ts';
import { PIECE_MIN_KO } from '../../core/route.ts';
import { auteurAffiche } from './lecture-directe.ts';

// Pièces de la cliente, la plus récente d'abord ; une image collée de moins de 30 Ko est un logo de signature.
const PIECES_MAX = 6;
const piecesUtiles = (m: MessageGmail) => (m.pieces ?? []).filter((p) => !(p.enLigne && (p.taille === null || p.taille <= PIECE_MIN_KO * 1000)))
  .map((p) => ({ messageId: m.id, cle: p.cle, type: p.type, taille: p.taille, emailJoint: p.emailJoint }));

export interface ConversationDemande { filId: string; vu: number | null; vuFil: number | null; dernierTexte: string | null; pieces: { messageId: string; cle: string; type: string; taille: number | null; emailJoint: boolean }[] }

export async function conversationsDesDemandes(db: Db, dossierIds: readonly number[], boite: string | null): Promise<Map<number, ConversationDemande>> {
  const ids = [...new Set(dossierIds)];
  if (ids.length === 0) return new Map();
  const lignes = await db.select({ dossier: dossiersFils.dossierId, fil: dossiersFils.filId }).from(dossiersFils).innerJoin(fils, eq(fils.id, dossiersFils.filId))
    .where(inArray(dossiersFils.dossierId, ids)).orderBy(desc(sql`coalesce(${fils.dernierMessageLe}, ${fils.vuLe})`));
  const gardes = await lireFilsGardes(db, lignes.map((c) => c.fil)).catch(() => new Map());
  const max = (ms: readonly { date: number }[]): number | null => (ms.length === 0 ? null : Math.max(...ms.map((m) => m.date)));
  const par = new Map<number, ConversationDemande>();
  for (const id of ids) {
    const siens = lignes.filter((c) => c.dossier === id).map((c) => c.fil);
    if (siens[0] === undefined) continue;
    // Dernier message vu : celui de la conversation où l'on répond ; le texte de la cliente : le plus récent de toutes ses conversations.
    const messages = (f: string) => (gardes.get(f)?.fil.messages ?? []).filter((m: { labelIds: string[] }) => !m.labelIds.includes('DRAFT'));
    const delle = (f: string) => messages(f).filter((m: Parameters<typeof auteurAffiche>[0]) => !m.labelIds.includes('SENT') && (boite === null || !estAdresseBrowX(auteurAffiche(m).adresse.trim(), boite)));
    const dernier = siens.flatMap(delle).sort((a, b) => b.date - a.date)[0];
    par.set(id, { filId: siens[0], vu: max(delle(siens[0])), vuFil: max(messages(siens[0])), dernierTexte: dernier?.texte ?? null, pieces: siens.flatMap(delle).sort((a, b) => b.date - a.date).flatMap((m: MessageGmail) => piecesUtiles(m)).slice(0, PIECES_MAX) });
  }
  return par;
}

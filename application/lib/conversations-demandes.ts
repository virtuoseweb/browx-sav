// Conversation où répondre à une demande, lue en base (conversations gardées, store/fils-gardes.ts) : la plus récente de la demande, avec les dates des derniers messages connus
// (de la cliente ; du fil), que l'envoi compare à Gmail relu (lib/envoi-manuel.ts `vu`, `vuFil`), ce qu'elle a écrit en dernier (lib/carte-a-confirmer.ts messageDeLaCliente : jamais
// l'en-tête d'un formulaire, une adresse ni un téléphone) et le nombre de ses photos et vidéos. Partagée par « À confirmer » et les fiches.
import { desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { estAdresseBrowX } from '../../jobs/entree.ts';
import { lireFilsGardes } from '../../store/fils-gardes.ts';
import { dossiersFils, fils } from '../../store/schema.ts';
import { messageDeLaCliente } from './carte-a-confirmer.ts';
import { auteurAffiche } from './lecture-directe.ts';
import { piecesDeLaCliente } from './pieces-futurlog.ts';
import type { FilGmail } from '../../connectors/gmail.ts';

export interface ConversationDemande { filId: string; vu: number | null; vuFil: number | null; dernierTexte: string | null; ecritLe: number | null; photos: number }

const SANS_BOITE = 'sans-boite@boutique.invalid'; // SAV_MAILBOX absente : aucune citation n'est reconnue comme la nôtre
// Un message mal formé ne prive que de son texte : la conversation où répondre et ses gardes restent lues.
const sinon = <T>(lire: () => T, repli: T): T => { try { return lire(); } catch { return repli; } };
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
    const dernier = siens.flatMap(delle).sort((a, b) => b.date - a.date).map((m) => ({ le: m.date as number, texte: sinon(() => messageDeLaCliente(m, boite ?? SANS_BOITE), null) })).find((m) => m.texte !== null);
    const lus = siens.flatMap((f) => { const g = gardes.get(f)?.fil as FilGmail | undefined; return g === undefined ? [] : [{ dossierId: id, fil: g }]; });
    const photos = boite === null ? 0 : sinon(() => piecesDeLaCliente(lus, boite).filter((p) => /^(?:image|video)\//.test(p.type)).length, 0); // sans l'adresse du SAV, nos pièces passeraient pour les siennes
    par.set(id, { filId: siens[0], vu: max(delle(siens[0])), vuFil: max(messages(siens[0])), dernierTexte: dernier?.texte ?? null, ecritLe: dernier?.le ?? null, photos });
  }
  return par;
}

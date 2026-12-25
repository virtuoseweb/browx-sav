// Avis du service posés sur les pièces des fils lus (AVIS-PIECES-1225) : une lecture de la base pour la page entière ; base muette, les pièces s'affichent sans avis.
import type { Db } from '../../store/db.ts';
import { lireAvis } from '../../store/avis-pieces.ts';
import { avisDeLaPiece } from './avis-pieces.ts';
import type { FilsAffiches, Lecture } from './lecture-directe.ts';

export async function avecAvis(db: Pick<Db, 'select'>, l: Lecture<FilsAffiches>): Promise<Lecture<FilsAffiches>> {
  if (l.etat !== 'ok') return l;
  const messages = l.valeur.fils.flatMap((f) => f.messages).filter((m) => (m.pieces?.length ?? 0) > 0);
  if (messages.length === 0) return l;
  const lus = await lireAvis(db, messages.flatMap((m) => m.pieces!.map((p) => ({ messageId: m.id, cle: p.cle }))));
  return { ...l, valeur: { ...l.valeur, fils: l.valeur.fils.map((f) => ({ ...f, messages: f.messages.map((m) => (m.pieces === undefined ? m : { ...m, pieces: m.pieces.map((p) => ({ ...p, avis: avisDeLaPiece(m.id, p, lus) })) })) })) } };
}

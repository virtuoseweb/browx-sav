// Avis du service sur une pièce jointe (AVIS-PIECES-1225, Simon, 2026-12-25 : « il ne donne aucun avis en général sur le contenu des pièces jointes ») : ce que l'IA a relevé en codes
// fermés (core/lecture-pieces.ts SCHEMA_PIECE), ou pourquoi la pièce n'a pas été lue. Jamais le contenu, le nom du fichier, un nom ni un numéro. Une ligne par pièce dans
// `lectures_gardees` (clé : message et partie), purgée après 30 jours par la collecte. Écrit par le passage réel et la collecte ; lu par l'application seulement, jamais par le routeur.
import type { CodesPiece, RaisonNonLue } from '../core/route/pieces.ts';
import type { Db } from './db.ts';
import { garderLecture, lireLecturesGardees } from './lectures-gardees.ts';

export type AvisPiece = { codes: CodesPiece } | { nonLue: RaisonNonLue };
export interface RefPiece { messageId: string; cle: string }
export const cleAvis = (p: RefPiece): string => `pieces:avis:${p.messageId}:${p.cle.replaceAll('.', '_')}`;

export const garderAvis = (db: Pick<Db, 'insert'>, p: RefPiece, a: AvisPiece, maintenant = new Date()): Promise<boolean> => garderLecture(db, cleAvis(p), a, maintenant);

// Par clé (cleAvis). Ne lève jamais : sans base, aucun avis n'est montré.
export async function lireAvis(db: Pick<Db, 'select'>, pieces: readonly RefPiece[]): Promise<Map<string, AvisPiece>> {
  const lus = await lireLecturesGardees<AvisPiece>(db, [...new Set(pieces.map(cleAvis))]).catch(() => new Map<string, { valeur: AvisPiece }>());
  return new Map([...lus].map(([k, v]) => [k, v.valeur] as const));
}

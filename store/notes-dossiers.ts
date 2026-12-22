// Notes internes de l'équipe sur une demande (NOTES-EQUIPE-1221, réunion du 21/12) : visibles de l'équipe seule, jamais envoyées à la cliente. Aucun job,
// ni le routeur, ni l'IA ne lisent ce module.
import { and, desc, eq } from 'drizzle-orm';
import type { Db } from './db.ts';
import { notesDossiers } from './schema-reunion.ts';

export const NOTE_MAX = 1000;
export interface NoteDossier { id: number; note: string; creePar: string; creeLe: Date }

export function notesDuDossier(db: Pick<Db, 'select'>, dossierId: number): Promise<NoteDossier[]> {
  return db.select({ id: notesDossiers.id, note: notesDossiers.note, creePar: notesDossiers.creePar, creeLe: notesDossiers.creeLe })
    .from(notesDossiers).where(eq(notesDossiers.dossierId, dossierId)).orderBy(desc(notesDossiers.creeLe), desc(notesDossiers.id));
}

export async function ajouterNote(db: Pick<Db, 'insert'>, d: { dossierId: number; note: string; auteur: string }): Promise<boolean> {
  const note = d.note.replace(/\r\n?/g, '\n').trim();
  if (note === '' || [...note].length > NOTE_MAX || d.auteur.trim() === '') return false;
  await db.insert(notesDossiers).values({ dossierId: d.dossierId, note, creePar: d.auteur.slice(0, 200) });
  return true;
}

export async function retirerNote(db: Pick<Db, 'delete'>, d: { dossierId: number; id: number }): Promise<boolean> {
  return (await db.delete(notesDossiers).where(and(eq(notesDossiers.id, d.id), eq(notesDossiers.dossierId, d.dossierId))).returning({ id: notesDossiers.id })).length > 0;
}

// Lectures Shopify gardées (LECTURES-GARDEES-1215, migration 0084) : écrire et relire la dernière lecture d'une clé. Ne lève jamais à l'écriture :
// une base indisponible laisse la page lire en direct.
import { eq, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { lecturesGardees } from './schema-fils.ts';

export const CLE_LECTURE = /^[a-z]{1,20}:[a-z]{1,20}:[A-Za-z0-9_:-]{1,120}$/;

export async function lireLectureGardee<T>(db: Pick<Db, 'select'>, cle: string): Promise<{ valeur: T; luLe: Date } | null> {
  const [l] = await db.select({ valeur: lecturesGardees.valeur, luLe: lecturesGardees.luLe }).from(lecturesGardees).where(eq(lecturesGardees.cle, cle));
  return l === undefined ? null : { valeur: l.valeur as T, luLe: l.luLe };
}

export async function garderLecture(db: Pick<Db, 'insert'>, cle: string, valeur: unknown, maintenant = new Date()): Promise<boolean> {
  if (!CLE_LECTURE.test(cle)) return false;
  try {
    await db.insert(lecturesGardees).values({ cle, valeur, luLe: maintenant })
      .onConflictDoUpdate({ target: lecturesGardees.cle, set: { valeur, luLe: maintenant }, setWhere: sql`${lecturesGardees.luLe} <= excluded.lu_le` });
    return true;
  } catch {
    return false;
  }
}

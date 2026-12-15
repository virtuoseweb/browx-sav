// Lectures Shopify gardées (LECTURES-GARDEES-1215, migration 0084) : écrire et relire la dernière lecture d'une clé. Ne lève jamais à l'écriture :
// une base indisponible laisse la page lire en direct.
import { eq, inArray, like, lt, or, sql } from 'drizzle-orm';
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

export async function lireLecturesGardees<T>(db: Pick<Db, 'select'>, cles: string[]): Promise<Map<string, { valeur: T; luLe: Date }>> {
  const r = new Map<string, { valeur: T; luLe: Date }>();
  if (cles.length === 0) return r;
  const lignes = await db.select({ cle: lecturesGardees.cle, valeur: lecturesGardees.valeur, luLe: lecturesGardees.luLe }).from(lecturesGardees).where(inArray(lecturesGardees.cle, cles));
  for (const l of lignes) r.set(l.cle, { valeur: l.valeur as T, luLe: l.luLe });
  return r;
}

// « Actualiser » de Mes chiffres : oublie les chiffres et listes gardés (clés shopify:chiffres:*, shopify:liste:*) ; la page suivante relit Shopify.
export async function oublierLecturesShopifyChiffres(db: Pick<Db, 'delete'>): Promise<void> {
  await db.delete(lecturesGardees).where(or(like(lecturesGardees.cle, 'shopify:chiffres:%'), like(lecturesGardees.cle, 'shopify:liste:%')));
}

// Chaque filtre, tri ou page crée sa ligne : la collecte retire celles qui n'ont pas été relues depuis JOURS_LECTURES_GARDEES jours.
export const JOURS_LECTURES_GARDEES = 30;
export async function purgerLecturesAnciennes(db: Pick<Db, 'delete'>, maintenant = new Date()): Promise<number> {
  const avant = new Date(maintenant.getTime() - JOURS_LECTURES_GARDEES * 86_400_000);
  const r = await db.delete(lecturesGardees).where(lt(lecturesGardees.luLe, sql`${avant.toISOString()}::timestamptz`)).returning({ cle: lecturesGardees.cle });
  return r.length;
}

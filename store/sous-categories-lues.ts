// Lectures de la sous-catégorie de « Autre » pour l'application (codes seulement : aucun texte client). Fichier à part de store/sous-categories.ts :
// celui-ci est importé par le passage, donc entre dans la version du routeur ; ces lectures (qui importent store/tableau.ts) n'y entrent pas.
import { and, desc, eq, inArray, not, notLike, sql } from 'drizzle-orm';
import { sousCategorieDuMotif } from '../core/sous-categorie-codes.ts';
import type { Db } from './db.ts';
import { decisions } from './schema.ts';
import { sousCategories } from './schema-sous-categories.ts';
import { MOTIF_VERSION_REJEU, decisionDeLExecuteur } from './tableau.ts';

export interface SousCategorieLue { sousCategorie: string | null; intention: string | null }

// Lecture pour l'application, par décision. Absente : l'appelant se replie sur le motif (sousCategorieDe).
export async function lireSousCategories(db: Pick<Db, 'select'>, decisionIds: readonly number[]): Promise<Map<number, SousCategorieLue>> {
  const par = new Map<number, SousCategorieLue>();
  if (decisionIds.length === 0) return par;
  const l = await db.select({ id: sousCategories.decisionId, sousCategorie: sousCategories.sousCategorie, intention: sousCategories.intention })
    .from(sousCategories).where(inArray(sousCategories.decisionId, [...decisionIds]));
  for (const x of l) par.set(x.id, { sousCategorie: x.sousCategorie, intention: x.intention });
  return par;
}

// Sous-catégorie à montrer : la ligne en base (ombre : son intention ; IA : son code), sinon celle du motif, sinon rien.
export function sousCategorieDe(motif: string, lue: SousCategorieLue | undefined): SousCategorieLue {
  if (lue !== undefined && (lue.intention !== null || lue.sousCategorie !== null)) return lue;
  return { sousCategorie: sousCategorieDuMotif(motif), intention: null };
}

// Sous-catégorie à montrer pour chaque dossier : la ligne de sa dernière décision du routeur QUI EN PORTE UNE (hors rejeu, hors exception de
// l'exécuteur des envois) : une décision `fil_humain` plus récente n'efface pas ce qu'une lecture antérieure savait (lot « catégorie jamais
// perdue ») ; aucune ligne nulle part : le motif de la dernière décision. Une seule requête pour la page de la liste.
export async function lireSousCategoriesDeDossiers(db: Pick<Db, 'selectDistinctOn'>, dossierIds: readonly number[]): Promise<Map<number, SousCategorieLue>> {
  const par = new Map<number, SousCategorieLue>();
  if (dossierIds.length === 0) return par;
  const l = await db.selectDistinctOn([decisions.dossierId], {
    dossier: decisions.dossierId, motif: decisions.motif, sousCategorie: sousCategories.sousCategorie, intention: sousCategories.intention,
  }).from(decisions).leftJoin(sousCategories, eq(sousCategories.decisionId, decisions.id))
    .where(and(inArray(decisions.dossierId, [...dossierIds]), notLike(decisions.versionRouteur, MOTIF_VERSION_REJEU), not(decisionDeLExecuteur)))
    .orderBy(decisions.dossierId, sql`(${sousCategories.decisionId} is null)`, desc(decisions.decideLe), desc(decisions.id));
  for (const x of l) if (x.dossier !== null) par.set(x.dossier, sousCategorieDe(x.motif, { sousCategorie: x.sousCategorie, intention: x.intention }));
  return par;
}

// Lecture de la mesure par conversation entière (rejeu par fil, migration 0068, écrite par scripts/rapport-rejeu-fil.ts seul) pour « Mise en service » :
// les dernières exécutions RÉUSSIES en mode `rejeu` (le banc compte des situations, pas des conversations), puis leurs verdicts agrégés en SQL. Aucun
// identifiant de conversation ne sort de la requête (group by sur des codes) : la page ne peut montrer que des comptes. Lecture seule, base en paramètre,
// pas de `server-only` (lib/mesure-fil-base.spec.ts sur base jetable). Calcul : lib/mesure-fil.ts.
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { executionsMesure, verdictsFil } from '../../store/schema-mesure.ts';
import { mesureFil } from './mesure-fil.ts';
import type { MesureFil } from './mesure-fil.ts';

export const EXECUTIONS_LUES = 8;

export async function lireMesureFil(db: Pick<Db, 'select'>, n = EXECUTIONS_LUES): Promise<MesureFil | null> {
  const executions = await db.select({ id: executionsMesure.id, etiquette: executionsMesure.etiquette, fin: executionsMesure.fin })
    .from(executionsMesure)
    .where(and(eq(executionsMesure.mode, 'rejeu'), eq(executionsMesure.statut, 'reussi'), isNotNull(executionsMesure.fin)))
    .orderBy(desc(executionsMesure.fin), desc(executionsMesure.id))
    .limit(n);
  if (executions.length === 0) return null;
  const lignes = await db.select({
    executionId: verdictsFil.executionId, echantillon: verdictsFil.echantillon, verdict: verdictsFil.verdict, cause: verdictsFil.causeRupture,
    etapeRupture: verdictsFil.etapeRupture, flux: verdictsFil.flux, accord: verdictsFil.accordControle, n: sql<number>`count(*)::int`,
  }).from(verdictsFil)
    .where(and(inArray(verdictsFil.executionId, executions.map((e) => e.id)), isNotNull(verdictsFil.filId)))
    .groupBy(verdictsFil.executionId, verdictsFil.echantillon, verdictsFil.verdict, verdictsFil.causeRupture, verdictsFil.etapeRupture, verdictsFil.flux, verdictsFil.accordControle);
  return mesureFil(executions.map((e) => ({ id: e.id, etiquette: e.etiquette, fin: e.fin! })), lignes.map((l) => ({ ...l, n: Number(l.n) })));
}

// Table absente (base de production sans la migration 0068) : code Postgres 42P01, porté par l'erreur ou par sa cause (erreur de requête de drizzle).
export function tableAbsente(e: unknown): boolean {
  const code = (x: unknown): unknown => (typeof x === 'object' && x !== null && 'code' in x ? (x as { code: unknown }).code : undefined);
  return code(e) === '42P01' || (typeof e === 'object' && e !== null && 'cause' in e && code((e as { cause: unknown }).cause) === '42P01');
}

export type LectureMesureFil = { etat: 'lue'; mesure: MesureFil } | { etat: 'vide' } | { etat: 'indisponible' };
// Jamais de levée : table absente ou vide = « vide » ; toute autre erreur = « indisponible » (dite, jamais un tableau vide en silence).
export async function lectureMesureFil(db: Pick<Db, 'select'>): Promise<LectureMesureFil> {
  try {
    const m = await lireMesureFil(db);
    return m === null ? { etat: 'vide' } : { etat: 'lue', mesure: m };
  } catch (e) {
    return tableAbsente(e) ? { etat: 'vide' } : { etat: 'indisponible' };
  }
}

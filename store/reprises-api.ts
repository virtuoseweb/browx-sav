// Reprises des appels aux prestataires (REPRISES-API-1215, migration 0083) : une lecture ou une écriture qui échoue malgré les réessais immédiats est
// notée ici avec son nombre d'essais et l'heure du prochain ; la réussite la ferme. « Aujourd'hui » les montre (application/lib/reprises-vue.ts).
// Aucune fonction ne lève : noter une panne ne doit jamais casser la page ou le passage qui la rencontre.
import { and, asc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { reprisesApi } from './schema-fils.ts';
import type { OperationApi, SourceApi } from './schema-fils.ts';

export interface Reprise { source: SourceApi; operation: OperationApi; objet: string }
const OBJET = /^[A-Za-z0-9_:-]{1,100}$/;
const codeSur = (c: string | null | undefined): string | null => (c && /^[A-Za-z0-9_]{1,60}$/.test(c) ? c : null);

// Prochaine collecte planifiée (.github/workflows/collecte.yml : « */20 7-19 * * 1-6 », en UTC) strictement après `m`. GitHub peut la retarder de
// quelques minutes : l'écran dit « vers ».
export function prochaineCollecte(m: Date): Date {
  const t = new Date(m.getTime());
  t.setUTCSeconds(0, 0);
  t.setUTCMinutes(Math.floor(t.getUTCMinutes() / 20) * 20 + 20);
  for (let i = 0; i < 8 * 24 * 3; i++) {
    const h = t.getUTCHours();
    const j = t.getUTCDay();
    if (j >= 1 && j <= 6 && h >= 7 && h <= 19) return t;
    t.setUTCMinutes(t.getUTCMinutes() + 20);
  }
  return t;
}

export async function noterEchec(db: Pick<Db, 'insert'>, r: Reprise & { code?: string | null; prochainEssai: Date | null }, maintenant = new Date()): Promise<void> {
  if (!OBJET.test(r.objet)) return;
  try {
    await db.insert(reprisesApi).values({
      source: r.source, operation: r.operation, objet: r.objet, essais: 1, code: codeSur(r.code), premierEchecLe: maintenant, dernierEssaiLe: maintenant,
      prochainEssaiLe: r.prochainEssai,
    }).onConflictDoUpdate({
      target: [reprisesApi.source, reprisesApi.operation, reprisesApi.objet],
      targetWhere: sql`${reprisesApi.resoluLe} IS NULL`,
      set: { essais: sql`${reprisesApi.essais} + 1`, code: sql`excluded.code`, dernierEssaiLe: sql`excluded.dernier_essai_le`, prochainEssaiLe: sql`excluded.prochain_essai_le` },
    });
  } catch {
    console.error('reprises_api_ecriture_echec');
  }
}

export async function noterReussite(db: Pick<Db, 'update'>, source: SourceApi, operation: OperationApi, objets: readonly string[], maintenant = new Date()): Promise<void> {
  const ids = objets.filter((o) => OBJET.test(o));
  if (ids.length === 0) return;
  try {
    await db.update(reprisesApi).set({ resoluLe: maintenant, prochainEssaiLe: null })
      .where(and(eq(reprisesApi.source, source), eq(reprisesApi.operation, operation), inArray(reprisesApi.objet, ids), isNull(reprisesApi.resoluLe)));
  } catch {
    console.error('reprises_api_ecriture_echec');
  }
}

// Échec définitif (fil supprimé : 404) : la reprise est fermée sans nouvel essai ; « Aujourd'hui » la montre un jour (lireAbandonsRecents).
export async function noterAbandon(db: Pick<Db, 'insert' | 'update'>, r: Reprise & { code?: string | null }, maintenant = new Date()): Promise<void> {
  await noterEchec(db, { ...r, prochainEssai: null }, maintenant);
  if (!OBJET.test(r.objet)) return;
  try {
    await db.update(reprisesApi).set({ resoluLe: maintenant, abandonnee: true })
      .where(and(eq(reprisesApi.source, r.source), eq(reprisesApi.operation, r.operation), eq(reprisesApi.objet, r.objet), isNull(reprisesApi.resoluLe)));
  } catch {
    console.error('reprises_api_ecriture_echec');
  }
}
// Fils Gmail abandonnés (supprimés dans Gmail) parmi `ids` : la page ne les redemande plus à Gmail. Lecture en échec : aucun (la page relit, comme avant).
export async function filsAbandonnes(db: Pick<Db, 'select'>, ids: readonly string[]): Promise<Set<string>> {
  const sur = ids.filter((o) => OBJET.test(o));
  if (sur.length === 0) return new Set();
  try {
    const l = await db.select({ objet: reprisesApi.objet }).from(reprisesApi)
      .where(and(eq(reprisesApi.source, 'gmail'), eq(reprisesApi.operation, 'lecture'), eq(reprisesApi.abandonnee, true), inArray(reprisesApi.objet, sur)));
    return new Set(l.map((x) => x.objet));
  } catch {
    return new Set();
  }
}
// Fils Gmail abandonnés depuis `depuis` (« Aujourd'hui » les nomme avec leur dossier).
export async function lireFilsAbandonnesRecents(db: Pick<Db, 'selectDistinct'>, depuis: Date, limite = 20): Promise<string[]> {
  const l = await db.selectDistinct({ objet: reprisesApi.objet }).from(reprisesApi)
    .where(and(eq(reprisesApi.source, 'gmail'), eq(reprisesApi.operation, 'lecture'), eq(reprisesApi.abandonnee, true), gte(reprisesApi.resoluLe, depuis))).limit(limite);
  return l.map((x) => x.objet);
}
export async function compterAbandonsRecents(db: Pick<Db, 'select'>, depuis: Date): Promise<{ source: SourceApi; n: number }[]> {
  return db.select({ source: reprisesApi.source, n: sql<number>`count(*)`.mapWith(Number) }).from(reprisesApi)
    .where(and(eq(reprisesApi.abandonnee, true), gte(reprisesApi.resoluLe, depuis))).groupBy(reprisesApi.source);
}

export interface RepriseOuverte extends Reprise { essais: number; code: string | null; premierEchecLe: Date; dernierEssaiLe: Date; prochainEssaiLe: Date | null }
export async function lireReprisesOuvertes(db: Pick<Db, 'select'>, source?: SourceApi, limite = 200): Promise<RepriseOuverte[]> {
  return db.select({
    source: reprisesApi.source, operation: reprisesApi.operation, objet: reprisesApi.objet, essais: reprisesApi.essais, code: reprisesApi.code,
    premierEchecLe: reprisesApi.premierEchecLe, dernierEssaiLe: reprisesApi.dernierEssaiLe, prochainEssaiLe: reprisesApi.prochainEssaiLe,
  }).from(reprisesApi).where(and(isNull(reprisesApi.resoluLe), source === undefined ? undefined : eq(reprisesApi.source, source)))
    .orderBy(asc(reprisesApi.premierEchecLe)).limit(limite);
}

// Lectures Shopify et Futurlog du passage (REPRISES-API-1215, suite) : une LECTURE seulement est réessayée (jamais une écriture, un envoi ou un ticket :
// leur issue ambiguë revient à l'équipe, invariant H13). `essais` tentatives au plus, pause croissante ; réussie, la reprise ouverte est fermée ;
// toutes en échec, elle est notée (« Aujourd'hui » le dit) puis l'erreur remonte comme avant.
export function codeErreurApi(e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && /^[A-Za-z0-9_]{1,60}$/.test(code)) return code;
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  if (/timeout|timed out|ECONN|ETIMEDOUT|fetch failed|reseau|réseau|socket|abort/i.test(m)) return 'reseau';
  if (/429|quota|rate/i.test(m)) return 'quota';
  return 'erreur';
}
const refusDefinitif = (e: unknown): boolean => {
  const nom = e instanceof Error ? `${e.name} ${e.constructor.name}` : '';
  const code = codeErreurApi(e);
  return /Auth|Autorisation|Acces/i.test(nom) || ['invalid_grant', 'PERMISSION_DENIED', 'E_UNKNOWN_USER_OR_KEY', 'E_METHOD_NOT_ALLOWED', 'E_UNKNOWN_MERCHANT', 'unauthorized'].includes(code);
};
export async function lectureAvecReprise<T>(db: Pick<Db, 'insert' | 'update'> | undefined, r: Reprise & { operation: 'lecture' }, lire: () => Promise<T>,
  o: { essais?: number; pauseMs?: number; attendre?: (ms: number) => Promise<void> } = {}): Promise<T> {
  const essais = Math.max(1, o.essais ?? 2);
  const attendre = o.attendre ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  let derniere: unknown;
  for (let i = 1; i <= essais; i++) {
    try {
      const v = await lire();
      if (db !== undefined) await noterReussite(db, r.source, 'lecture', [r.objet]);
      return v;
    } catch (e) {
      derniere = e;
      // Un refus d'accès ne se règle pas en réessayant : noté tout de suite.
      if (refusDefinitif(e)) break;
      if (i < essais) await attendre((o.pauseMs ?? 2000) * i);
    }
  }
  if (db !== undefined) await noterEchec(db, { ...r, code: codeErreurApi(derniere), prochainEssai: null });
  throw derniere;
}

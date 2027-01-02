// Fils Gmail gardés en base (migration 0082, FILS-GARDES-1215, demande de Simon du 2026-12-15) : l'application lit les messages en base au lieu
// d'appeler Gmail à chaque page ; le passage, la collecte (jobs/collecte.ts) et les lectures de l'application les écrivent au fil de l'eau.
//
// Règles tenues ici :
// - le fil est gardé EN CLAIR (jsonb), choix de Simon du 2026-12-15 (« je préfère garder en clair pas de chiffrement on fait au plus simple ») ;
//   la base Neon reste la seule copie hors Gmail, purgeable par date ;
// - une écriture qui échoue n'interrompt jamais l'appelant (garderFils ne lève pas : le passage et la page continuent) ;
// - la purge ne touche que cette table (jamais envois, décisions, tickets, gestes, journal : « jamais deux réponses » et le doublon 7 jours les lisent).
import { inArray, sql } from 'drizzle-orm';
import type { FilGmail } from '../connectors/gmail.ts';
import type { Db } from './db.ts';
import { filsGardes } from './schema-fils.ts';
import { journalReglages } from './schema.ts';

const dernierMessage = (f: FilGmail): Date | null => {
  const dates = f.messages.map((m) => m.date).filter((d) => Number.isFinite(d) && d > 0);
  return dates.length === 0 ? null : new Date(Math.max(...dates));
};

// Écrit ou remplace les fils lus (le plus récent gagne). Ne lève jamais : rend le nombre de fils écrits, 0 en échec.
export async function garderFils(db: Pick<Db, 'insert'>, fils: readonly FilGmail[], maintenant: Date = new Date()): Promise<number> {
  if (fils.length === 0) return 0;
  try {
    const lignes = fils.filter((f) => /^[A-Za-z0-9_-]{1,100}$/.test(f.id)).map((f) => ({
      filId: f.id, fil: f, messages: f.messages.length, dernierMessageLe: dernierMessage(f), luLe: maintenant,
    }));
    if (lignes.length === 0) return 0;
    await db.insert(filsGardes).values(lignes).onConflictDoUpdate({
      target: filsGardes.filId,
      set: { fil: sql`excluded.fil`, messages: sql`excluded.messages`, dernierMessageLe: sql`excluded.dernier_message_le`, luLe: sql`excluded.lu_le` },
      // Une lecture plus ancienne (passage lent) n'écrase pas une lecture plus récente.
      setWhere: sql`${filsGardes.luLe} <= excluded.lu_le`,
    });
    return lignes.length;
  } catch {
    console.error('fils_gardes_ecriture_echec');
    return 0;
  }
}

// `depasse` (ENVOI-VISIBLE-1228) : une réponse est partie de l'application ou du service depuis cette lecture ; la copie gardée ne la montre pas.
export interface FilGarde { fil: FilGmail; luLe: Date; depasse?: true }

// Écrit en SQL nu : dans un select à une table, Drizzle ôte le nom de la table des colonnes, et la comparaison porterait sur la sous-requête.
const DEPASSE = sql<boolean>`(exists (select 1 from "envois_manuels" "m" where "m"."fil_id" = "fils_gardes"."fil_id" and "m"."envoye_le" >= "fils_gardes"."lu_le")
  or exists (select 1 from "envois" "e" where "e"."fil_id" = "fils_gardes"."fil_id" and "e"."envoye_le" >= "fils_gardes"."lu_le"))`;

// Fils gardés, par id ; un fil absent ou mal formé n'est pas dans la carte (l'appelant relit Gmail).
export async function lireFilsGardes(db: Pick<Db, 'select'>, ids: readonly string[]): Promise<Map<string, FilGarde>> {
  const r = new Map<string, FilGarde>();
  if (ids.length === 0) return r;
  const lues = await db.select({ filId: filsGardes.filId, fil: filsGardes.fil, luLe: filsGardes.luLe, depasse: DEPASSE }).from(filsGardes)
    .where(inArray(filsGardes.filId, [...new Set(ids)]));
  for (const l of lues) {
    const fil = l.fil as FilGmail | null;
    if (fil?.id === l.filId && Array.isArray(fil.messages)) r.set(l.filId, { fil, luLe: l.luLe, ...(l.depasse ? { depasse: true as const } : {}) });
  }
  return r;
}

// Purge (écran Données de l'administration) : fils dont le dernier message est antérieur à `avant`. Un fil sans date n'est retiré que s'il a été lu avant.
const anterieurs = (avant: Date) => sql`coalesce(${filsGardes.dernierMessageLe}, ${filsGardes.luLe}) < ${avant.toISOString()}::timestamptz`;
export async function compterFilsGardes(db: Pick<Db, 'select'>, avant: Date | null = null): Promise<{ fils: number; octets: number }> {
  const [l] = await db.select({ fils: sql<number>`count(*)`.mapWith(Number), octets: sql<number>`coalesce(sum(pg_column_size(${filsGardes.fil})), 0)`.mapWith(Number) })
    .from(filsGardes).where(avant === null ? undefined : anterieurs(avant));
  return { fils: l?.fils ?? 0, octets: l?.octets ?? 0 };
}
export async function purgerFilsGardes(db: Pick<Db, 'delete'>, avant: Date): Promise<number> {
  const r = await db.delete(filsGardes).where(anterieurs(avant)).returning({ filId: filsGardes.filId });
  return r.length;
}


// Purge depuis l'écran « Données » : administration seule, date au format AAAA-MM-JJ, au moins 30 jours avant aujourd'hui (un fil récent sert
// encore aux suites et à l'agent), confirmation cochée. Retrait et ligne de journal (`purge_fils`, avant = date, après = nombre) dans une transaction.
export const CLE_PURGE_FILS = 'purge_fils';
export const PURGE_JOURS_MIN = 30;
export type RefusPurge = 'reserve_admin' | 'date_invalide' | 'date_recente' | 'confirmation_requise';
export function dateDePurge(texte: string, maintenant: Date = new Date()): Date | RefusPurge {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texte)) return 'date_invalide';
  const d = new Date(`${texte}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== texte) return 'date_invalide';
  if (d.getTime() > maintenant.getTime() - PURGE_JOURS_MIN * 86_400_000) return 'date_recente';
  return d;
}
export async function purgerFilsJournalise(db: Db, p: { auteur: string; role: 'admin' | 'equipe'; date: string; confirme: boolean; maintenant?: Date }):
  Promise<{ retires: number } | { refus: RefusPurge }> {
  if (p.role !== 'admin') return { refus: 'reserve_admin' };
  const avant = dateDePurge(p.date, p.maintenant);
  if (typeof avant === 'string') return { refus: avant };
  if (!p.confirme) return { refus: 'confirmation_requise' };
  return db.transaction(async (tx) => {
    const retires = await purgerFilsGardes(tx, avant);
    await tx.insert(journalReglages).values({ auteur: p.auteur.slice(0, 200), cle: CLE_PURGE_FILS, avant: p.date, apres: String(retires), motif: 'demande' });
    return { retires };
  });
}

// Réunion du 21/12 : fils marqués lus dans Gmail par l'application (connectors/gmail-lu.ts) : l'étiquette UNREAD est retirée des messages gardés, sans
// toucher au reste du fil ni à `lu_le` (la fraîcheur du contenu reste celle de sa dernière lecture). Ne lève jamais : rend le nombre de fils mis à jour.
export const FIL_NON_LU_SQL = `jsonb_path_exists("fil", '$.messages[*].labelIds[*] ? (@ == "UNREAD")')`;
export async function marquerLusEnBase(db: Pick<Db, 'execute'>, ids: readonly string[]): Promise<number> {
  const valides = [...new Set(ids)].filter((id) => /^[A-Za-z0-9_-]{1,100}$/.test(id));
  if (valides.length === 0) return 0;
  try {
    const r = await db.execute(sql`update "fils_gardes" set "fil" = jsonb_set("fil", '{messages}', (
        select coalesce(jsonb_agg(case when jsonb_typeof("m"->'labelIds') = 'array'
          then jsonb_set("m", '{labelIds}', coalesce((select jsonb_agg("l") from jsonb_array_elements("m"->'labelIds') as "l" where "l" <> '"UNREAD"'::jsonb), '[]'::jsonb))
          else "m" end order by "o"), '[]'::jsonb)
        from jsonb_array_elements("fil"->'messages') with ordinality as "x"("m", "o")))
      where "fil_id" in (${sql.join(valides.map((v) => sql`${v}`), sql`, `)}) and jsonb_typeof("fil"->'messages') = 'array' and ${sql.raw(FIL_NON_LU_SQL)}
      returning "fil_id"`);
    return Array.isArray(r) ? r.length : ((r as { rowCount?: number }).rowCount ?? 0);
  } catch {
    console.error('fils_gardes_lu_echec');
    return 0;
  }
}

// Fils gardés qui ont encore un message non lu, parmi `ids`.
export async function filsNonLusEnBase(db: Pick<Db, 'select'>, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const r = await db.select({ filId: filsGardes.filId }).from(filsGardes).where(sql`${inArray(filsGardes.filId, [...new Set(ids)])} and ${sql.raw(FIL_NON_LU_SQL)}`);
  return r.map((l) => l.filId);
}

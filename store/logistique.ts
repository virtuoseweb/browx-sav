// Retours et stocks Futurlog gardés en base (STOCKS-RETOURS-1202, migration 0079, store/schema-logistique.ts). Écrits par le relevé du passage
// (jobs/retours-stocks.ts), lus par les écrans « Colis revenus » et « Stocks » de l'application : l'application n'appelle jamais Futurlog.
// Chaque ligne est reconstruite champ par champ depuis l'objet du connecteur (jamais une copie) : aucune donnée de cliente ne peut y entrer.
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { normaliserNumero } from '../connectors/futurlog.ts';
import type { RetourFuturlog } from '../connectors/futurlog.ts';
import type { StockFuturlog } from '../connectors/futurlog-stocks.ts';
import type { Db } from './db.ts';
import { curseurs } from './schema.ts';
import { CLE_RELEVE_RETOURS, CLE_RELEVE_STOCKS, retoursFuturlog, stocksFuturlog } from './schema-logistique.ts';
import type { LigneRetourGardee, LotGarde } from './schema-logistique.ts';

const LOT = 500;
export const LIBELLE_MAX = 80; // état et transporteur : libellés libres de Futurlog, bornés comme en base

const borne = (v: string | null): string | null => (v === null ? null : [...v].slice(0, LIBELLE_MAX).join(''));

export type LigneRetour = typeof retoursFuturlog.$inferInsert;
export type LigneStock = typeof stocksFuturlog.$inferInsert;

export function ligneRetour(r: RetourFuturlog, vuLe: Date): LigneRetour {
  const lignes: LigneRetourGardee[] = r.lignes.map((l) => ({
    codeProduit: l.codeProduit, quantiteRevenue: l.quantiteRevenue, quantiteAbimee: l.quantiteAbimee, motifCode: l.motifCode, motifLibelle: l.motifLibelle,
  }));
  return {
    commande: r.commande, annonceLe: r.annonceLe, etatCode: r.codeEtat, etat: borne(r.etat), revenuLe: r.revenuLe, transporteur: borne(r.transporteur),
    numeroSuivi: r.numeroSuivi, lignes, premiereVue: vuLe, vuLe,
  };
}

export function ligneStock(s: StockFuturlog, luLe: Date): LigneStock {
  const lots: LotGarde[] = s.lots.map((l) => ({ numero: l.numero, quantite: l.quantite, dateLimite: l.dateLimite }));
  return { code: s.code, codeBarre: s.codeBarre, disponible: s.disponible, reserve: s.reserve, lots, luLe };
}

// Un même retour lu deux fois dans une réponse (même commande, même annonce) : la dernière occurrence fait foi (un upsert refuse deux fois la même clé).
export function retoursUniques(lignes: LigneRetour[]): LigneRetour[] {
  const par = new Map<string, LigneRetour>();
  for (const l of lignes) par.set(`${l.commande}|${l.annonceLe.toISOString()}`, l);
  return [...par.values()];
}

// Upsert : tout sauf la première vue ; jamais par une lecture plus ancienne que celle gardée.
export function requeteGarderRetours(db: Pick<Db, 'insert'>, lignes: LigneRetour[]) {
  return db.insert(retoursFuturlog).values(lignes).onConflictDoUpdate({
    target: [retoursFuturlog.commande, retoursFuturlog.annonceLe],
    set: {
      etatCode: sql`excluded.etat_code`, etat: sql`excluded.etat`, revenuLe: sql`excluded.revenu_le`, transporteur: sql`excluded.transporteur`,
      numeroSuivi: sql`excluded.numero_suivi`, lignes: sql`excluded.lignes`, vuLe: sql`excluded.vu_le`,
    },
    setWhere: sql`excluded.vu_le >= ${retoursFuturlog.vuLe}`,
  });
}

// Date de la dernière lecture réussie, jamais ramenée en arrière (ISO de même longueur : l'ordre du texte est celui du temps).
const curseur = (tx: Pick<Db, 'insert'>, cle: string, le: Date) => {
  const iso = le.toISOString();
  return tx.insert(curseurs).values({ cle, valeur: iso }).onConflictDoUpdate({ target: curseurs.cle, set: { valeur: iso, majLe: sql`now()` }, setWhere: sql`excluded.valeur >= ${curseurs.valeur}` });
};

// Retours lus et date de la lecture réussie, dans une transaction : la date ne dit jamais une lecture qui n'a pas été écrite.
export async function garderRetours(db: Db, retours: RetourFuturlog[], maintenant: Date): Promise<number> {
  const lignes = retoursUniques(retours.map((r) => ligneRetour(r, maintenant)));
  await db.transaction(async (tx) => {
    for (let i = 0; i < lignes.length; i += LOT) await requeteGarderRetours(tx, lignes.slice(i, i + LOT));
    await curseur(tx, CLE_RELEVE_RETOURS, maintenant);
  });
  return lignes.length;
}

// Instantané des stocks remplacé en entier. Une liste vide ne remplace rien (une réponse vide de Futurlog n'efface jamais 843 produits) : false.
export async function remplacerStocks(db: Db, stocks: StockFuturlog[], maintenant: Date): Promise<boolean> {
  if (stocks.length === 0) return false;
  const uniques = new Map(stocks.map((s) => [s.code, ligneStock(s, maintenant)]));
  const lignes = [...uniques.values()];
  await db.transaction(async (tx) => {
    await tx.delete(stocksFuturlog);
    for (let i = 0; i < lignes.length; i += LOT) await tx.insert(stocksFuturlog).values(lignes.slice(i, i + LOT));
    await curseur(tx, CLE_RELEVE_STOCKS, maintenant);
  });
  return true;
}

// --- Lectures de l'application ---

export interface RetourLu {
  commande: string;
  annonceLe: Date;
  etatCode: number | null;
  revenuLe: Date | null;
  transporteur: string | null;
  numeroSuivi: string | null;
  lignes: LigneRetourGardee[];
  vuLe: Date;
  demande: number | null; // demande SAV la plus récente qui cite la commande (dossiers.commande)
}

export function requeteRetours(db: Pick<Db, 'select'>) {
  return db.select({
    commande: retoursFuturlog.commande, annonceLe: retoursFuturlog.annonceLe, etatCode: retoursFuturlog.etatCode, revenuLe: retoursFuturlog.revenuLe,
    transporteur: retoursFuturlog.transporteur, numeroSuivi: retoursFuturlog.numeroSuivi, lignes: retoursFuturlog.lignes, vuLe: retoursFuturlog.vuLe,
    demande: sql<number | null>`(select max("d"."id") from "dossiers" "d" where "d"."commande" = "retours_futurlog"."commande")`.mapWith((v) => (v === null ? null : Number(v))),
  }).from(retoursFuturlog).orderBy(desc(retoursFuturlog.annonceLe), asc(retoursFuturlog.commande));
}

// Retours d'une ou plusieurs commandes (fiche cliente, page commande, page demande : RETOURS-FICHE-1202). Le lien avec la cliente se fait par le seul n° de
// commande : rien d'autre n'est gardé sur elle, son identité reste lue dans Shopify à l'affichage. Les n° sont normalisés par la fonction qui écrit
// `retours_futurlog.commande` (connectors/futurlog.ts normaliserNumero : « 15400 », « #15400 » et « #15400 » (avec espaces) donnent « #15400 »), la clé du résultat est
// ce n° normalisé. Une requête, bornée ; du plus récent au plus ancien (annonce), puis par commande.
export const COMMANDES_RETOURS_MAX = 500;
export const RETOURS_PAR_LECTURE_MAX = 1000;
export type RetourDeCommande = Omit<RetourLu, 'demande'>;

export function requeteRetoursDesCommandes(db: Pick<Db, 'select'>, numeros: string[]) {
  return db.select({
    commande: retoursFuturlog.commande, annonceLe: retoursFuturlog.annonceLe, etatCode: retoursFuturlog.etatCode, revenuLe: retoursFuturlog.revenuLe,
    transporteur: retoursFuturlog.transporteur, numeroSuivi: retoursFuturlog.numeroSuivi, lignes: retoursFuturlog.lignes, vuLe: retoursFuturlog.vuLe,
  }).from(retoursFuturlog).where(inArray(retoursFuturlog.commande, numeros)).orderBy(desc(retoursFuturlog.annonceLe), asc(retoursFuturlog.commande)).limit(RETOURS_PAR_LECTURE_MAX);
}

export async function retoursDesCommandes(db: Pick<Db, 'select'>, numeros: readonly string[]): Promise<Map<string, RetourDeCommande[]>> {
  const cles = [...new Set(numeros.flatMap((n) => { const c = normaliserNumero(n); return c === null ? [] : [c]; }))].slice(0, COMMANDES_RETOURS_MAX);
  const par = new Map<string, RetourDeCommande[]>();
  if (cles.length === 0) return par;
  for (const l of await requeteRetoursDesCommandes(db, cles)) {
    const deja = par.get(l.commande);
    if (deja === undefined) par.set(l.commande, [l]); else deja.push(l);
  }
  return par;
}

export function requeteStocks(db: Pick<Db, 'select'>) {
  return db.select().from(stocksFuturlog).orderBy(asc(stocksFuturlog.code));
}

export async function derniereLecture(db: Pick<Db, 'select'>, cle: typeof CLE_RELEVE_RETOURS | typeof CLE_RELEVE_STOCKS): Promise<Date | null> {
  const [l] = await db.select({ valeur: curseurs.valeur }).from(curseurs).where(eq(curseurs.cle, cle));
  if (l === undefined) return null;
  const d = new Date(l.valeur);
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface Releve<T> { lignes: T[]; luLe: Date | null }

export async function retoursGardes(db: Pick<Db, 'select'>): Promise<Releve<RetourLu>> {
  const lignes = await requeteRetours(db);
  return { lignes, luLe: await derniereLecture(db, CLE_RELEVE_RETOURS) };
}

export async function stocksGardes(db: Pick<Db, 'select'>): Promise<Releve<typeof stocksFuturlog.$inferSelect>> {
  const lignes = await requeteStocks(db);
  return { lignes, luLe: await derniereLecture(db, CLE_RELEVE_STOCKS) };
}

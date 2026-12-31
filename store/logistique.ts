// Retours et stocks Futurlog gardés en base (STOCKS-RETOURS-1202, migration 0079, store/schema-logistique.ts). Écrits par le relevé du passage
// (jobs/retours-stocks.ts), lus par les écrans « Colis revenus » et « Stocks » de l'application : l'application n'appelle jamais Futurlog.
// Chaque ligne est reconstruite champ par champ depuis l'objet du connecteur (jamais une copie) : aucune donnée de cliente ne peut y entrer.
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { normaliserNumero } from '../connectors/futurlog.ts';
import { colisRevenuNonRemis } from '../core/colis-non-retire.ts';
import { normaliserSku } from '../core/sku.ts';
import type { VarianteShopify } from '../connectors/shopify-variantes.ts';
import type { RetourFuturlog } from '../connectors/futurlog.ts';
import type { StockFuturlog } from '../connectors/futurlog-stocks.ts';
import type { LigneStockProduit } from '../core/stock-produit.ts';
import { ecrireDecision } from './db.ts';
import type { Db, DecisionEntree } from './db.ts';
import { CLE_FICHES_CONNAISSANCE, ouvertDeValeur } from './connaissance-reglages.ts';
import { observationsSuivies, requeteEtatsFuturlog } from './etats-futurlog.ts';
import { garderLecture, lireLectureGardee } from './lectures-gardees.ts';
import { curseurs, parametres } from './schema.ts';
import { CLE_RELEVE_RETOURS, CLE_RELEVE_STOCKS, CLE_RELEVE_VARIANTES, retoursFuturlog, stocksFuturlog, variantesShopify } from './schema-logistique.ts';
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

// --- Variantes Shopify (NOMS-PRODUITS-SKU-1202, migration 0081) : le SKU d'une variante est le code d'entrepôt ---

export type LigneVariante = typeof variantesShopify.$inferInsert;
const TITRE_MAX = 300;
const coupe = (t: string): string => [...t].slice(0, TITRE_MAX).join('');

// Une ligne par SKU normalisé. Doublon : la variante d'un produit ACTIF l'emporte, sinon la première lue ; les autres sont comptées. Une variante sans SKU
// (absent, vide ou trop long pour la clé) ne se rattache à aucun code : comptée à part, jamais gardée.
export function lignesVariantes(variantes: readonly VarianteShopify[], luLe: Date): { lignes: LigneVariante[]; doublons: number; sansSku: number } {
  const par = new Map<string, VarianteShopify>();
  let doublons = 0;
  let sansSku = 0;
  for (const v of variantes) {
    const sku = normaliserSku(v.sku);
    if (sku === null) { sansSku++; continue; }
    const deja = par.get(sku);
    if (deja === undefined) { par.set(sku, v); continue; }
    doublons++;
    if (deja.statut?.toUpperCase() !== 'ACTIVE' && v.statut?.toUpperCase() === 'ACTIVE') par.set(sku, v);
  }
  const lignes = [...par].map(([sku, v]): LigneVariante => ({
    sku, varianteId: v.varianteId, produitId: v.produitId, titreProduit: coupe(v.titreProduit), titreVariante: v.titreVariante === null ? null : coupe(v.titreVariante),
    statut: v.statut === null ? null : [...v.statut].slice(0, 20).join(''), luLe,
  }));
  return { lignes, doublons, sansSku };
}

export interface BilanVariantes { gardees: number; doublons: number; sansSku: number }

// Relevé remplacé en entier dans une transaction, avec la date de lecture. Rien à garder (lecture vide, aucun SKU) : rien n'est remplacé (null), le dernier relevé reste.
export const CLE_FICHES_CATALOGUE = 'catalogue:fiches:variantes';
export interface FicheVariante { varianteId: number; fournisseur: string | null; prix: string | null; codeBarre: string | null; description: number | null; image: boolean | null }
export function ficheDesVariantes(variantes: readonly VarianteShopify[]): FicheVariante[] {
  return variantes.filter((v) => v.fournisseur !== undefined || v.prix !== undefined).map((v) => ({
    varianteId: v.varianteId, fournisseur: v.fournisseur ?? null, prix: v.prix ?? null, codeBarre: v.codeBarre ?? null, description: v.description ?? null, image: v.image ?? null,
  }));
}

export async function remplacerVariantes(db: Db, variantes: readonly VarianteShopify[], maintenant: Date): Promise<BilanVariantes | null> {
  const { lignes, doublons, sansSku } = lignesVariantes(variantes, maintenant);
  if (lignes.length === 0) return null;
  await db.transaction(async (tx) => {
    await tx.delete(variantesShopify);
    for (let i = 0; i < lignes.length; i += LOT) await tx.insert(variantesShopify).values(lignes.slice(i, i + LOT));
    await curseur(tx, CLE_RELEVE_VARIANTES, maintenant);
  });
  // Fiches (2026-12-15) : fournisseur, prix, code-barres, description, image, gardés à côté (aucune colonne nouvelle), lus par fichesGardees ;
  // après la transaction : un échec ici ne défait jamais le relevé des variantes.
  const fiches = ficheDesVariantes(variantes);
  if (fiches.length > 0) await garderLecture(db, CLE_FICHES_CATALOGUE, fiches, maintenant);
  return { gardees: lignes.length, doublons, sansSku };
}

// Réglage qui coupe déjà les lectures Shopify de fiches (`connaissance_fiches_actives`, absent = coupé, valeur inconnue = lève) : il coupe aussi celle-ci.
export async function variantesAutorisees(db: Pick<Db, 'select'>): Promise<boolean> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_FICHES_CONNAISSANCE));
  return ouvertDeValeur(l?.valeur ?? null);
}

export type VarianteLue = Pick<typeof variantesShopify.$inferSelect, 'sku' | 'produitId' | 'titreProduit' | 'titreVariante' | 'statut'>;

// Variantes relevées. « La fiche du produit existe dans Mes chiffres » ne se lit pas ici : le catalogue des ventes est isolé (jobs/ventes-isolement.test.ts), la page
// le demande à store/ventes.ts lireCatalogue.
export async function variantesGardees(db: Pick<Db, 'select'>): Promise<Releve<VarianteLue>> {
  const lignes = await db.select({
    sku: variantesShopify.sku, produitId: variantesShopify.produitId, titreProduit: variantesShopify.titreProduit, titreVariante: variantesShopify.titreVariante,
    statut: variantesShopify.statut,
  }).from(variantesShopify).orderBy(asc(variantesShopify.sku));
  return { lignes, luLe: await derniereLecture(db, CLE_RELEVE_VARIANTES) };
}

// Identifiants Shopify des variantes de ces références (RENVOI-ARTICLES-1228) : une référence inconnue du relevé n'en a pas.
export async function variantesDesReferences(db: Pick<Db, 'select'>, skus: readonly string[]): Promise<number[]> {
  const cles = [...new Set(skus.map(normaliserSku).filter((x): x is string => x !== null))];
  if (cles.length === 0) return [];
  return (await db.select({ id: variantesShopify.varianteId }).from(variantesShopify).where(inArray(variantesShopify.sku, cles))).map((l) => l.id);
}

// --- Retour du colis demandé par le service (F9-TICKET-RETOUR-1202, décision 28 de Simon du 2026-12-02) ---

// Un retour de la commande est déjà annoncé chez Futurlog (une ligne du relevé, quel que soit son état) : l'exécuteur ne demande jamais un second retour
// (jobs/actions.ts, étape `ticket_f9`, motif `retour_deja_annonce`). N° illisible : erreur, le geste attend (jamais un ticket sur une lecture douteuse).
export async function retourAnnonce(db: Pick<Db, 'select'>, numero: string): Promise<boolean> {
  const commande = normaliserNumero(numero);
  if (commande === null) throw new Error('numero_illisible');
  const r = await db.select({ commande: retoursFuturlog.commande }).from(retoursFuturlog).where(eq(retoursFuturlog.commande, commande)).limit(1);
  return r.length > 0;
}

// Colis revenu (état 215 livré à l'entrepôt ou 300 remis en stock) d'une commande dont le dossier a reçu T180 (décision du routeur, rejeux exclus) ou pour
// laquelle le service a ouvert un ticket F9 (créé, ou d'issue inconnue) : l'équipe est prévenue UNE fois par retour (« Colis revenu : remboursement à
// décider »), sur le fil de la dernière de ces décisions. Le remboursement reste son geste : rien n'est préparé ni lancé ici.
export const ETATS_COLIS_REVENU: readonly number[] = [215, 300];
export interface ColisRevenu { commande: string; annonceLe: Date; filId: string; demandeurHache: string | null }

export function requeteColisRevenusASignaler(db: Pick<Db, 'select'>) {
  const derniere = sql<string | null>`(select "d"."fil_id" from "decisions" "d" where "d"."dossier_id" is not null and (("d"."code_message" = 'T180' and "d"."numero_retenu" = "retours_futurlog"."commande") or "d"."id" in (select "t"."decision_id" from "tickets" "t" where "t"."code_action" = 'F9' and "t"."commande" = "retours_futurlog"."commande" and "t"."statut" in ('cree', 'ambigu'))) order by "d"."id" desc limit 1)`;
  const demandeur = sql<string | null>`(select "d"."demandeur_hache" from "decisions" "d" where "d"."dossier_id" is not null and (("d"."code_message" = 'T180' and "d"."numero_retenu" = "retours_futurlog"."commande") or "d"."id" in (select "t"."decision_id" from "tickets" "t" where "t"."code_action" = 'F9' and "t"."commande" = "retours_futurlog"."commande" and "t"."statut" in ('cree', 'ambigu'))) order by "d"."id" desc limit 1)`;
  return db.select({ commande: retoursFuturlog.commande, annonceLe: retoursFuturlog.annonceLe, filId: derniere, demandeurHache: demandeur })
    .from(retoursFuturlog)
    .where(and(inArray(retoursFuturlog.etatCode, [...ETATS_COLIS_REVENU]), isNull(retoursFuturlog.signaleLe), sql`${derniere} is not null`))
    .orderBy(asc(retoursFuturlog.annonceLe), asc(retoursFuturlog.commande)).limit(LOT);
}

// Une transaction par retour : `signale_le` posé seulement s'il est encore vide (jamais deux alertes, même entre deux passages concurrents), et l'exception
// écrite dans la même transaction (jamais un retour marqué « signalé » sans son alerte). Rend le nombre d'alertes écrites.
export async function signalerColisRevenus(db: Db, exception: (c: ColisRevenu) => DecisionEntree, maintenant: Date): Promise<number> {
  let n = 0;
  for (const c of await requeteColisRevenusASignaler(db)) {
    if (c.filId === null) continue;
    const colis: ColisRevenu = { commande: c.commande, annonceLe: c.annonceLe, filId: c.filId, demandeurHache: c.demandeurHache };
    const ecrite = await db.transaction(async (tx) => {
      const pris = await tx.update(retoursFuturlog).set({ signaleLe: maintenant })
        .where(and(eq(retoursFuturlog.commande, c.commande), eq(retoursFuturlog.annonceLe, c.annonceLe), isNull(retoursFuturlog.signaleLe)))
        .returning({ commande: retoursFuturlog.commande });
      if (pris.length === 0) return false;
      await ecrireDecision(tx, exception(colis));
      return true;
    });
    if (ecrite) n++;
  }
  return n;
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

// COLIS-REVENU-1231 : colis revenu à l'entrepôt sans avoir été remis (core/colis-non-retire.ts). Un renvoi (`BIS`) compte comme un second colis : rien n'est dit.
export async function colisRevenu(db: Pick<Db, 'select'>, commande: string): Promise<boolean> {
  const retours = (await retoursDesCommandes(db, [commande])).get(commande) ?? [];
  if (retours.length !== 1) return false;
  const expeditions = (await requeteEtatsFuturlog(db, [commande])).flatMap((x) => x.expeditions);
  return colisRevenuNonRemis(retours, expeditions, (await observationsSuivies(db, [commande]))[0]?.livreeVue ?? null);
}

// Titre Shopify d'une référence Futurlog, pour dire « Step 1 » et non « NOEMINNVOSTEP1 » (RETOUR-DETAIL-1228). Clé : référence normalisée ; inconnue : absente.
export async function titresDesReferences(db: Pick<Db, 'select'>): Promise<Map<string, string>> {
  const l = await db.select({ sku: variantesShopify.sku, produit: variantesShopify.titreProduit, variante: variantesShopify.titreVariante }).from(variantesShopify);
  return new Map(l.flatMap((v) => { const cle = normaliserSku(v.sku); return cle === null ? [] : [[cle, v.variante === null ? v.produit : `${v.produit} (${v.variante})`] as const]; }));
}

// COLIS-BLOQUE-RUPTURE-1202 (décision 37) : variantes Shopify d'un produit et leur stock Futurlog relié par SKU (core/sku.ts normaliserSku, même clé que
// l'écran « Stocks »), pour le fait « stock du produit » (core/stock-produit.ts etatStockProduit). Une variante sans ligne de stock : non reliée (stock null).
// Deux codes d'entrepôt de même clé : disponible illisible (null), donc fait inconnu, jamais une somme devinée. Lecture seule, tables locales.
export async function stockDuProduit(db: Pick<Db, 'select'>, produitId: number): Promise<LigneStockProduit[]> {
  const variantes = await db.select({ sku: variantesShopify.sku, titreProduit: variantesShopify.titreProduit }).from(variantesShopify)
    .where(eq(variantesShopify.produitId, produitId)).orderBy(asc(variantesShopify.sku));
  if (variantes.length === 0) return [];
  const parCle = new Map<string, { disponible: number | null; luLe: Date }>();
  const doublons = new Set<string>();
  for (const s of await db.select({ code: stocksFuturlog.code, disponible: stocksFuturlog.disponible, luLe: stocksFuturlog.luLe }).from(stocksFuturlog)) {
    const cle = normaliserSku(s.code);
    if (cle === null) continue;
    if (parCle.has(cle)) doublons.add(cle);
    parCle.set(cle, { disponible: s.disponible, luLe: s.luLe });
  }
  return variantes.map((v) => {
    const s = parCle.get(v.sku);
    return { titreProduit: v.titreProduit, stock: s === undefined ? null : doublons.has(v.sku) ? { disponible: null, luLe: s.luLe } : s };
  });
}

export function requeteStocks(db: Pick<Db, 'select'>) {
  return db.select().from(stocksFuturlog).orderBy(asc(stocksFuturlog.code));
}

export async function derniereLecture(db: Pick<Db, 'select'>, cle: typeof CLE_RELEVE_RETOURS | typeof CLE_RELEVE_STOCKS | typeof CLE_RELEVE_VARIANTES): Promise<Date | null> {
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

// Fiches gardées au dernier relevé des variantes (fournisseur, prix, code-barres, description, image) ; jamais lues : null.
export async function fichesGardees(db: Pick<Db, 'select'>): Promise<{ fiches: Map<number, FicheVariante>; luLe: Date } | null> {
  const l = await lireLectureGardee<FicheVariante[]>(db, CLE_FICHES_CATALOGUE);
  if (l === null || !Array.isArray(l.valeur)) return null;
  return { fiches: new Map(l.valeur.map((f) => [f.varianteId, f])), luLe: l.luLe };
}

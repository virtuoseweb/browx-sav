// Retours et stocks Futurlog relevés par le passage (STOCKS-RETOURS-1202, migration 0079 ; jobs/retours-stocks.ts), lus par les écrans « Colis revenus »
// et « Stocks » de l'application. AUCUNE donnée de cliente : ni nom, ni adresse, ni e-mail, ni téléphone, ni n° client, ni lien de suivi (il porte souvent
// le code postal) ; le connecteur ne lit jamais ces champs (connectors/futurlog.ts normaliserRetours).
//  - `retours_futurlog` : un retour par (commande, date d'annonce). `CreationDateUtc` naît avec le retour chez Futurlog et ne bouge plus, alors que l'état,
//    la date de retour à l'entrepôt et le n° de suivi évoluent (le n° peut manquer à l'annonce : il ne peut pas servir de clé). Upsert : l'état vu
//    remplace l'ancien, jamais par une lecture plus ancienne. Un retour sorti de la fenêtre de lecture (90 jours) reste tel qu'il a été vu en dernier.
//  - `stocks_futurlog` : l'instantané du dernier relevé réussi, remplacé en entier dans une transaction (un produit disparu de Futurlog disparaît).
//  - `variantes_shopify` (NOMS-PRODUITS-SKU-1202, migration 0081) : une ligne par SKU normalisé (core/sku.ts) de variante Shopify, pour nommer le produit d'un code
//    d'entrepôt ; remplacée en entier à chaque lecture complète et non vide. Aucune donnée de cliente, aucun prix, aucun stock.
// Dernière lecture réussie : `curseurs` (`futurlog:retours`, `futurlog:stocks`), écrite dans la même transaction que les lignes.
import { sql } from 'drizzle-orm';
import { bigint, check, integer, jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });

export interface LigneRetourGardee {
  codeProduit: string | null;
  quantiteRevenue: number | null;
  quantiteAbimee: number | null;
  motifCode: string | null;
  motifLibelle: string | null;
}

export interface LotGarde {
  numero: string | null;
  quantite: number | null;
  dateLimite: string | null;
}

export const retoursFuturlog = pgTable('retours_futurlog', {
  commande: text('commande').notNull(), // '#15400'
  annonceLe: instant('annonce_le').notNull(), // CreationDateUtc
  etatCode: integer('etat_code'), // StateCode : 200 annoncé, 215 livré à l'entrepôt, 300 remis en stock
  etat: text('etat'), // State tel que reçu (libellé Futurlog), jamais montré à l'équipe tel quel
  revenuLe: instant('revenu_le'), // DateUtc : retour à l'entrepôt
  transporteur: text('transporteur'),
  numeroSuivi: text('numero_suivi'),
  lignes: jsonb('lignes').$type<LigneRetourGardee[]>().notNull(),
  premiereVue: instant('premiere_vue').notNull(),
  vuLe: instant('vu_le').notNull(),
  // F9-TICKET-RETOUR-1202 (migration 0080) : instant où l'équipe a été prévenue que CE retour est revenu (jobs/retours-stocks.ts, store/logistique.ts
  // signalerColisRevenus) ; jamais réécrit (une seule alerte par retour), jamais touché par l'upsert du relevé.
  signaleLe: instant('signale_le'),
}, (t) => [
  primaryKey({ name: 'retours_futurlog_pk', columns: [t.commande, t.annonceLe] }),
  check('retours_futurlog_courts', sql`char_length(${t.commande}) between 2 and 40 and (${t.etat} is null or char_length(${t.etat}) <= 80) and (${t.transporteur} is null or char_length(${t.transporteur}) <= 80) and (${t.numeroSuivi} is null or char_length(${t.numeroSuivi}) <= 80)`),
  check('retours_futurlog_lignes', sql`jsonb_typeof(${t.lignes}) = 'array'`),
]);

export const stocksFuturlog = pgTable('stocks_futurlog', {
  code: text('code').primaryKey(), // Code (SKU)
  codeBarre: text('code_barre'),
  disponible: integer('disponible'), // AvailableQuantity ; null = illisible
  reserve: integer('reserve'), // ReservedQuantity
  lots: jsonb('lots').$type<LotGarde[]>().notNull(),
  luLe: instant('lu_le').notNull(),
}, (t) => [
  check('stocks_futurlog_courts', sql`char_length(${t.code}) between 1 and 80 and (${t.codeBarre} is null or char_length(${t.codeBarre}) <= 80)`),
  check('stocks_futurlog_lots', sql`jsonb_typeof(${t.lots}) = 'array'`),
]);

export const CLE_RELEVE_RETOURS = 'futurlog:retours';
export const CLE_RELEVE_STOCKS = 'futurlog:stocks';

export const CLE_RELEVE_VARIANTES = 'shopify:variantes';

export const variantesShopify = pgTable('variantes_shopify', {
  sku: text('sku').primaryKey(), // SKU normalisé (majuscules, sans espace) = code d'entrepôt normalisé
  varianteId: bigint('variante_id', { mode: 'number' }).notNull(),
  produitId: bigint('produit_id', { mode: 'number' }).notNull(), // id Shopify du produit ; clé de la fiche `p:<id>` de « Mes chiffres »
  titreProduit: text('titre_produit').notNull(),
  titreVariante: text('titre_variante'), // null : produit sans déclinaison (« Default Title » retiré)
  statut: text('statut'), // ACTIVE, ARCHIVED, DRAFT
  luLe: instant('lu_le').notNull(),
}, (t) => [
  check('variantes_shopify_courts', sql`char_length(${t.sku}) between 1 and 80 and char_length(${t.titreProduit}) between 1 and 300 and (${t.titreVariante} is null or char_length(${t.titreVariante}) <= 300) and (${t.statut} is null or char_length(${t.statut}) <= 20)`),
]);

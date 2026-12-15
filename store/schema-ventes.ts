// Agrégat quotidien des ventes (migration 0033, lot ventes-produits ; niveau commande, ligne et catalogue : migration 0035, chantier « Mes chiffres »).
// Fichier à part de store/schema.ts, comme schema-ombre.ts : ni le routeur ni un envoi ne lisent ces tables (store/schema.ts entre dans la version du routeur,
// celui-ci non). Écrit par jobs/ventes.ts, jobs/ventes-histo.ts et jobs/ventes-catalogue.ts, lu par store/ventes.ts (Mes chiffres, Aujourd'hui, agent SAV).
// Règle : AUCUNE DONNÉE PERSONNELLE EN CLAIR. Ni numéro de commande, ni nom, adresse, e-mail ou téléphone, ni identifiant client Shopify (gid). Une commande
// n'est connue que par deux clés hachées à clé (HMAC-SHA256 de SAV_CLE_HACHAGE, 64 caractères hexadécimaux, CHECK en base) :
//   - `commande_cle` : HMAC de `ventes-commande:<numéro #…>` (rattache une demande SAV à ses lignes, sans stocker le numéro) ;
//   - `client_cle` : HMAC de `ventes-client:<gid client>` (clientèle, réachat ; nulle pour un achat sans compte).
// La clé hachée reste une donnée personnelle pseudonymisée (registre RGPD, finalité « pilotage commercial »).
// Une ligne `ventes_jours` sans `calcule_le` est un jour marqué à refaire et jamais calculé : ses compteurs sont nuls (ce n'est PAS un jour à zéro).
// Toute colonne de 0035 est nullable : NULL = « non lu », jamais zéro ; un jour calculé avant 0035 garde `detail_le` nul jusqu'à son recalcul.
import { sql } from 'drizzle-orm';
import { bigint, boolean, check, date, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

const instant = (colonne: string) => timestamp(colonne, { withTimezone: true, mode: 'date' });
const centimes = (colonne: string) => bigint(colonne, { mode: 'number' });

export const ventesJours = pgTable('ventes_jours', {
  jour: date('jour', { mode: 'string' }).primaryKey(), // jour civil en Europe/Paris (AAAA-MM-JJ), minuit à minuit
  commandes: integer('commandes'), // non annulées
  annulees: integer('annulees'),
  totalCentimes: centimes('total_centimes'), // TTC avant remboursements ; nul si un montant est illisible ou si deux devises ce jour ; 0 un jour sans commande
  devise: text('devise'),
  rembourseCentimes: centimes('rembourse_centimes'), // totalRefundedSet des commandes non annulées, gardé à part (détails techniques)
  aRefaire: boolean('a_refaire').notNull().default(false),
  calculeLe: instant('calcule_le'),
  // 0035 : finances du jour (commandes non annulées) et sommes du niveau ligne
  remisesCentimes: centimes('remises_centimes'),
  portCentimes: centimes('port_centimes'),
  taxeCentimes: centimes('taxe_centimes'),
  caProduitsCentimes: centimes('ca_produits_centimes'), // somme du CA hors taxes estimé des lignes
  coutCentimes: centimes('cout_centimes'), // coût d'achat (catalogue d'aujourd'hui) des lignes au coût connu
  caSansCoutCentimes: centimes('ca_sans_cout_centimes'), // CA des lignes au coût inconnu (couverture de la marge)
  detailLe: instant('detail_le'), // niveau commande et ligne écrit à cet instant ; nul : jour calculé avant 0035
}, (t) => [
  check('ventes_jours_calcule', sql`${t.aRefaire} or ${t.calculeLe} is not null`),
  check('ventes_jours_compteurs', sql`${t.calculeLe} is null or (${t.commandes} >= 0 and ${t.annulees} >= 0)`),
  check('ventes_jours_devise', sql`${t.devise} is null or char_length(${t.devise}) between 1 and 60`),
  check('ventes_jours_finance', sql`(${t.remisesCentimes} is null or ${t.remisesCentimes} >= 0) and (${t.portCentimes} is null or ${t.portCentimes} >= 0)
    and (${t.taxeCentimes} is null or ${t.taxeCentimes} >= 0) and (${t.caProduitsCentimes} is null or ${t.caProduitsCentimes} >= 0)
    and (${t.coutCentimes} is null or ${t.coutCentimes} >= 0) and (${t.caSansCoutCentimes} is null or ${t.caSansCoutCentimes} >= 0)`),
  check('ventes_jours_detail', sql`${t.detailLe} is null or ${t.calculeLe} is not null`),
  index('ventes_jours_a_refaire').on(t.jour).where(sql`${t.aRefaire}`),
]);

export const ventesJoursProduits = pgTable('ventes_jours_produits', {
  jour: date('jour', { mode: 'string' }).notNull().references(() => ventesJours.jour, { onDelete: 'cascade' }),
  produitCle: text('produit_cle').notNull(), // `p:<identifiant numérique du produit>` ; produit supprimé : `t:<titre en minuscules, sans espaces de bord>`
  produitId: bigint('produit_id', { mode: 'number' }),
  titre: text('titre').notNull(), // titre le plus récent du jour
  quantite: integer('quantite').notNull(), // currentQuantity : unités remboursées ou retirées exclues
  caCentimes: centimes('ca_centimes'), // 0035 : CA hors taxes estimé du produit ce jour ; nul si une ligne est illisible
  coutCentimes: centimes('cout_centimes'), // 0035 : coût d'achat ; nul si une ligne a un coût inconnu
}, (t) => [
  primaryKey({ columns: [t.jour, t.produitCle] }),
  check('ventes_jours_produits_titre', sql`char_length(${t.titre}) between 1 and 300`),
  check('ventes_jours_produits_cle', sql`char_length(${t.produitCle}) between 3 and 310`),
  check('ventes_jours_produits_quantite', sql`${t.quantite} >= 0`),
  check('ventes_jours_produits_montants', sql`(${t.caCentimes} is null or ${t.caCentimes} >= 0) and (${t.coutCentimes} is null or ${t.coutCentimes} >= 0)`),
  index('ventes_jours_produits_cle_jour').on(t.produitCle, t.jour),
]);

export interface TaxeCommande { taux: number; centimes: number | null }

// Niveau commande (0035) : commandes NON annulées d'un jour calculé, remplacées avec lui. Aucune donnée personnelle en clair : deux clés hachées seulement.
export const ventesCommandes = pgTable('ventes_commandes', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  jour: date('jour', { mode: 'string' }).notNull().references(() => ventesJours.jour, { onDelete: 'cascade' }),
  creeLe: instant('cree_le').notNull(),
  cleCommande: text('commande_cle'), // HMAC hex de `ventes-commande:<numéro>` ; nul si le numéro est illisible
  cleAcheteuse: text('client_cle'), // HMAC hex de `ventes-client:<gid>` ; nul pour un achat sans compte
  totalCentimes: centimes('total_centimes'),
  remisesCentimes: centimes('remises_centimes'),
  portCentimes: centimes('port_centimes'),
  taxeCentimes: centimes('taxe_centimes'),
  rembourseCentimes: centimes('rembourse_centimes'),
  devise: text('devise'),
  taxesIncluses: boolean('taxes_incluses'),
  pays: text('pays'), // 0090 : shippingAddress.countryCodeV2 (deux lettres) ; nul : sans adresse ou commande calculée avant 0090
  taxes: jsonb('taxes').$type<TaxeCommande[]>(), // 0090 : taxLines (taux en %, montant) ; nul : commande calculée avant 0090
}, (t) => [
  check('ventes_commandes_pays', sql`"pays" is null or "pays" ~ '^[A-Z]{2}$'`),
  check('ventes_commandes_taxes', sql`"taxes" is null or jsonb_typeof("taxes") = 'array'`),
  check('ventes_commandes_commande_cle', sql`"commande_cle" is null or "commande_cle" ~ '^[0-9a-f]{64}$'`),
  check('ventes_commandes_client_cle', sql`"client_cle" is null or "client_cle" ~ '^[0-9a-f]{64}$'`),
  check('ventes_commandes_montants', sql`(${t.totalCentimes} is null or ${t.totalCentimes} >= 0) and (${t.remisesCentimes} is null or ${t.remisesCentimes} >= 0)
    and (${t.portCentimes} is null or ${t.portCentimes} >= 0) and (${t.taxeCentimes} is null or ${t.taxeCentimes} >= 0)
    and (${t.rembourseCentimes} is null or ${t.rembourseCentimes} >= 0)`),
  check('ventes_commandes_devise', sql`${t.devise} is null or char_length(${t.devise}) between 1 and 60`),
  index('ventes_commandes_jour').on(t.jour),
  index('ventes_commandes_client').on(t.cleAcheteuse, t.creeLe).where(sql`"client_cle" is not null`),
  index('ventes_commandes_cle').on(t.cleCommande).where(sql`"commande_cle" is not null`),
]);

export const ventesCommandesLignes = pgTable('ventes_commandes_lignes', {
  commandeRef: bigint('commande_ref', { mode: 'number' }).notNull(),
  ligne: integer('ligne').notNull(), // rang de la ligne dans la commande, à partir de 1
  produitCle: text('produit_cle').notNull(),
  varianteId: bigint('variante_id', { mode: 'number' }), // nul : variante supprimée
  quantite: integer('quantite').notNull(), // currentQuantity
  caCentimes: centimes('ca_centimes'), // CA hors taxes estimé de la ligne
  coutCentimes: centimes('cout_centimes'), // quantité × coût d'achat de la variante ; nul si inconnu (jamais 0)
}, (t) => [
  primaryKey({ name: 'ventes_commandes_lignes_pk', columns: [t.commandeRef, t.ligne] }),
  foreignKey({ name: 'ventes_commandes_lignes_ref_fk', columns: [t.commandeRef], foreignColumns: [ventesCommandes.id] }).onDelete('cascade'),
  check('ventes_commandes_lignes_cle', sql`char_length(${t.produitCle}) between 3 and 310`),
  check('ventes_commandes_lignes_quantite', sql`${t.quantite} > 0`),
  check('ventes_commandes_lignes_montants', sql`(${t.caCentimes} is null or ${t.caCentimes} >= 0) and (${t.coutCentimes} is null or ${t.coutCentimes} >= 0)`),
  index('ventes_commandes_lignes_produit').on(t.produitCle),
]);

// Catalogue (0035) : instantané relu au plus une fois par jour (jobs/ventes-catalogue.ts), une ligne par produit et par variante, jamais par ligne de commande.
export const catalogueProduits = pgTable('catalogue_produits', {
  produitId: bigint('produit_id', { mode: 'number' }).primaryKey(),
  titre: text('titre').notNull(),
  statut: text('statut'),
  creeLe: instant('cree_le'),
  luLe: instant('lu_le').notNull(),
}, (t) => [
  check('catalogue_produits_titre', sql`char_length(${t.titre}) between 1 and 300`),
]);

export const catalogueVariantes = pgTable('catalogue_variantes', {
  varianteId: bigint('variante_id', { mode: 'number' }).primaryKey(),
  produitId: bigint('produit_id', { mode: 'number' }).notNull(),
  coutCentimes: centimes('cout_centimes'), // unitCost d'aujourd'hui ; nul si non renseigné
  coutDevise: text('cout_devise'),
  stock: integer('stock'),
  stockSuivi: boolean('stock_suivi'),
  luLe: instant('lu_le').notNull(),
}, (t) => [
  foreignKey({ name: 'catalogue_variantes_produit_fk', columns: [t.produitId], foreignColumns: [catalogueProduits.produitId] }).onDelete('cascade'),
  check('catalogue_variantes_cout', sql`${t.coutCentimes} is null or ${t.coutCentimes} >= 0`),
  index('catalogue_variantes_produit').on(t.produitId),
]);

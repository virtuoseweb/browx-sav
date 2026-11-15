// Agrégat quotidien des ventes (migration 0033, lot ventes-produits) : une ligne par jour de Paris calculé, et les quantités vendues par produit ce jour-là.
// Fichier à part de store/schema.ts, comme schema-ombre.ts : ni le routeur ni un envoi ne lisent ces tables (store/schema.ts entre dans la version du routeur,
// celui-ci non). Écrit par jobs/ventes.ts, lu par store/ventes.ts (Mes chiffres, Aujourd'hui, agent SAV).
// Aucune donnée personnelle : ni numéro de commande, ni client, adresse, e-mail ou nom. Dates, comptes, montants en centimes, identifiants et titres de produits.
// Une ligne `ventes_jours` sans `calcule_le` est un jour marqué à refaire et jamais calculé : ses compteurs sont nuls (ce n'est PAS un jour à zéro).
import { sql } from 'drizzle-orm';
import { bigint, boolean, check, date, index, integer, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

export const ventesJours = pgTable('ventes_jours', {
  jour: date('jour', { mode: 'string' }).primaryKey(), // jour civil en Europe/Paris (AAAA-MM-JJ), minuit à minuit
  commandes: integer('commandes'), // non annulées
  annulees: integer('annulees'),
  totalCentimes: bigint('total_centimes', { mode: 'number' }), // TTC avant remboursements ; nul si un montant est illisible ou si deux devises ce jour ; 0 un jour sans commande
  devise: text('devise'),
  rembourseCentimes: bigint('rembourse_centimes', { mode: 'number' }), // totalRefundedSet des commandes non annulées, gardé à part (détails techniques)
  aRefaire: boolean('a_refaire').notNull().default(false),
  calculeLe: timestamp('calcule_le', { withTimezone: true, mode: 'date' }),
}, (t) => [
  check('ventes_jours_calcule', sql`${t.aRefaire} or ${t.calculeLe} is not null`),
  check('ventes_jours_compteurs', sql`${t.calculeLe} is null or (${t.commandes} >= 0 and ${t.annulees} >= 0)`),
  check('ventes_jours_devise', sql`${t.devise} is null or char_length(${t.devise}) between 1 and 60`),
  index('ventes_jours_a_refaire').on(t.jour).where(sql`${t.aRefaire}`),
]);

export const ventesJoursProduits = pgTable('ventes_jours_produits', {
  jour: date('jour', { mode: 'string' }).notNull().references(() => ventesJours.jour, { onDelete: 'cascade' }),
  produitCle: text('produit_cle').notNull(), // `p:<identifiant numérique du produit>` ; produit supprimé : `t:<titre en minuscules, sans espaces de bord>`
  produitId: bigint('produit_id', { mode: 'number' }),
  titre: text('titre').notNull(), // titre le plus récent du jour
  quantite: integer('quantite').notNull(), // currentQuantity : unités remboursées ou retirées exclues
}, (t) => [
  primaryKey({ columns: [t.jour, t.produitCle] }),
  check('ventes_jours_produits_titre', sql`char_length(${t.titre}) between 1 and 300`),
  check('ventes_jours_produits_cle', sql`char_length(${t.produitCle}) between 3 and 310`),
  check('ventes_jours_produits_quantite', sql`${t.quantite} >= 0`),
]);

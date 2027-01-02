// Brouillons de renvoi dans Shopify (RENVOI-ARTICLES-1228, migration 0109). Aucune donnée de la cliente : n° de commande, références, quantités, auteur de
// l'équipe, numéro du brouillon Shopify et un code court.
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import type { LigneRenvoi } from '../core/gestes.ts';
import { dossiers } from './schema.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
// `demande` : attend un passage ; `en_cours` : intention écrite, appel en cours ; `cree` ; `refuse` (Shopify a dit non, rien n'est créé) ; `ambigu` : issue
// inconnue, jamais rejouée.
export const ETATS_BROUILLON_RENVOI = ['demande', 'en_cours', 'cree', 'refuse', 'ambigu'] as const;
export type EtatBrouillonRenvoi = (typeof ETATS_BROUILLON_RENVOI)[number];

export const brouillonsRenvoi = pgTable('brouillons_renvoi', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id, { onDelete: 'cascade' }),
  commande: text('commande').notNull(), // commande d'origine, '#15400'
  lignes: jsonb('lignes').$type<LigneRenvoi[]>().notNull(),
  cle: text('cle').notNull(), // SHA-256 des articles triés : « les mêmes articles »
  etat: text('etat').$type<EtatBrouillonRenvoi>().notNull().default('demande'),
  demandePar: text('demande_par').notNull(),
  demandeLe: instant('demande_le').notNull().defaultNow(),
  tenteLe: instant('tente_le'),
  brouillonShopify: text('brouillon_shopify'), // identifiant numérique, pour le lien
  code: text('code'),
}, (t) => [
  uniqueIndex('brouillons_renvoi_en_attente').on(t.commande, t.cle).where(sql`${t.etat} in ('demande', 'en_cours')`),
  index('brouillons_renvoi_dossier').on(t.dossierId),
  check('brouillons_renvoi_commande', sql`${t.commande} ~ '^#[0-9]{4,7}$'`),
  check('brouillons_renvoi_lignes', sql`jsonb_typeof(${t.lignes}) = 'array' and jsonb_array_length(${t.lignes}) between 1 and 50`),
  check('brouillons_renvoi_cle', sql`${t.cle} ~ '^[0-9a-f]{64}$'`),
  check('brouillons_renvoi_etat', sql`${t.etat} in ('demande', 'en_cours', 'cree', 'refuse', 'ambigu')`),
  check('brouillons_renvoi_auteur', sql`char_length(${t.demandePar}) between 1 and 200`),
  check('brouillons_renvoi_cree', sql`(${t.etat} = 'cree') = (${t.brouillonShopify} is not null) and (${t.brouillonShopify} is null or ${t.brouillonShopify} ~ '^[0-9]{1,20}$')`),
  check('brouillons_renvoi_code', sql`${t.code} is null or ${t.code} ~ '^[A-Za-z0-9_]{1,60}$'`),
]);

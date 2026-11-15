// Sous-catégorie de « Autre » (migration 0024) : une ligne par décision, écrite une fois. Fichier à part de store/schema.ts, comme schema-ombre.ts :
// les tables de vue ne touchent pas au schéma des décisions. Vue seulement : jamais lue par le routeur, un envoi ni le disjoncteur (le passage
// l'écrit en fin de passage, après toutes ses décisions).
// Codes seulement : aucun texte client, aucun nom, aucune adresse.
//   source `ia`    : sous-catégorie choisie par le classifieur Haiku (core/sous-categorie.ts), avec modèle et jetons ;
//   source `ombre` : intention de la route d'ombre d'un fil repris par l'équipe (jobs/ombre-humain.ts), recopiée ici pour que l'application
//                    ne lise jamais la table de la route d'ombre.
import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { INTENTIONS } from '../core/route/types.ts';
import { SOUS_CATEGORIES_IA } from '../core/sous-categorie-codes.ts';
import { decisions } from './schema.ts';

const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

export const SOURCES_SOUS_CATEGORIE = ['ia', 'ombre'] as const;
export type SourceSousCategorie = (typeof SOURCES_SOUS_CATEGORIE)[number];

export const sousCategories = pgTable('sous_categories', {
  decisionId: integer('decision_id').primaryKey().references(() => decisions.id),
  source: text('source').$type<SourceSousCategorie>().notNull(),
  sousCategorie: text('sous_categorie'), // source ia : un code de SOUS_CATEGORIES_IA
  intention: text('intention'), // source ombre : une intention du routeur
  modele: text('modele'),
  tokensEntree: integer('tokens_entree'),
  tokensSortie: integer('tokens_sortie'),
  creeLe: timestamp('cree_le', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
}, (t) => [
  check('sous_categories_source', sql`${t.source} in (${liste(SOURCES_SOUS_CATEGORIE)})`),
  check('sous_categories_ia', sql`${t.source} <> 'ia' or (${t.sousCategorie} in (${liste(SOUS_CATEGORIES_IA)}) and ${t.intention} is null)`),
  check('sous_categories_ombre', sql`${t.source} <> 'ombre' or (${t.intention} in (${liste(INTENTIONS)}) and ${t.sousCategorie} is null)`),
  index('sous_categories_cree_le').on(t.creeLe),
]);

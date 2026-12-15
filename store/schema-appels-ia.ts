// Journal des coûts de la clé API Claude du service (migration 0028) : une ligne par appel ou par lot d'appels d'un même usage et d'un même modèle.
// Fichier à part de store/schema.ts (le routeur n'y lit rien : seul `passages` y est référencé). Aucune donnée personnelle ni aucun texte : usage,
// modèle, quatre compteurs de jetons, coût en dollars calculé à l'écriture (core/prix-claude.ts) avec la version de tarif qui l'a calculé.
// Lu seulement par store/appels-ia.ts et l'écran « Coûts IA » (Espace Simon) ; jamais par le routeur, un envoi ni le disjoncteur.
import { sql } from 'drizzle-orm';
import { check, index, integer, numeric, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { passages } from './schema.ts';

const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

// tri_A / tri_B : classifieurs du passage (Haiku, Sonnet) ; sous_categorie : détail de « Autre » ; enquete : enquête et proposition de réponse
// (même modèle, même passage) ; agent : questions de l'équipe ; juge : script de concordance ; evaluation : eval/classify-run.ts ; pieces : lecture
// des pièces jointes par l'IA (core/lecture-pieces.ts, migration 0032), une ligne par appel.
// moteur : choix d'un modèle par le moteur de conversation en ombre (core/moteur.ts, lot 3 tranche 2, migration 0041), une ligne par appel.
// connaissance : recherche web de la base de connaissance, hors passage (core/connaissance-recherche.ts, migration 0050), une ligne par requête avec
// ses recherches facturées ; reponse_base : rédaction d'une réponse tirée de la base (core/connaissance-reponse.ts), une ligne par appel.
// marketing_contenu : atelier de contenu du module Marketing (core/marketing-contenu.ts, migration 0072), une ligne par appel.
export const USAGES_IA = ['tri_A', 'tri_B', 'sous_categorie', 'enquete', 'agent', 'juge', 'evaluation', 'autre', 'pieces', 'moteur', 'connaissance', 'reponse_base', 'redaction', 'juge_redaction', 'suite', 'recours', 'marketing_contenu', 'traduction'] as const;
export type UsageIA = (typeof USAGES_IA)[number];

export const appelsIa = pgTable('appels_ia', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  le: timestamp('le', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  usage: text('usage').$type<UsageIA>().notNull(),
  modele: text('modele').notNull(),
  jetonsEntree: integer('jetons_entree').notNull().default(0), // entrée hors cache
  jetonsCacheEcriture: integer('jetons_cache_ecriture').notNull().default(0),
  jetonsCacheLecture: integer('jetons_cache_lecture').notNull().default(0),
  jetonsSortie: integer('jetons_sortie').notNull().default(0),
  coutUsd: numeric('cout_usd', { precision: 14, scale: 6 }).notNull(),
  versionTarif: text('version_tarif').notNull(),
  passageId: integer('passage_id').references(() => passages.id),
  recherchesWeb: integer('recherches_web').notNull().default(0), // recherches web facturées par requête (migration 0050), comptées dans cout_usd
}, (t) => [
  check('appels_ia_usage', sql`${t.usage} in (${liste(USAGES_IA)})`),
  check('appels_ia_jetons', sql`${t.jetonsEntree} >= 0 and ${t.jetonsCacheEcriture} >= 0 and ${t.jetonsCacheLecture} >= 0 and ${t.jetonsSortie} >= 0`),
  check('appels_ia_cout', sql`${t.coutUsd} >= 0`),
  check('appels_ia_recherches_web', sql`${t.recherchesWeb} >= 0`),
  index('appels_ia_le').on(t.le),
  index('appels_ia_passage').on(t.passageId),
]);

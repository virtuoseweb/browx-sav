// Valeurs proposées (H12 a, lot V, migration 0051 ; règles pures : core/valeurs.ts). Une ligne par nom de valeur à renseigner du catalogue H10 : état
// courant (valeur, origine, sources, vérification, relecture, péremption). L'historique est dans journal_reglages (clé valeur_<cle>). Aucune colonne de
// texte de cliente : la valeur est un fait de la boutique (produit, montant public, intitulé), contrôlée à l'écriture (core/valeurs.ts controlerValeur).
import { sql } from 'drizzle-orm';
import { check, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { CONFIANCES_VALEUR, MOTIFS_PEREMPTION, ORIGINES_VALEUR } from '../core/valeurs.ts';
import type { SourceValeur, ValeurStockee } from '../core/valeurs.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

export const valeursProposees = pgTable('valeurs_proposees', {
  cle: text('cle').primaryKey(),
  valeur: jsonb('valeur').$type<ValeurStockee>().notNull(),
  origine: text('origine').notNull(),
  confiance: text('confiance'),
  sources: jsonb('sources').$type<SourceValeur[]>().notNull().default(sql`'[]'::jsonb`),
  poseePar: text('posee_par').notNull(),
  poseeLe: instant('posee_le').notNull().defaultNow(),
  verifieePar: text('verifiee_par'),
  verifieeLe: instant('verifiee_le'),
  relueLe: instant('relue_le'),
  perimeeLe: instant('perimee_le'),
  motifPeremption: text('motif_peremption'),
  version: integer('version').notNull().default(1),
}, (t) => [
  check('valeurs_proposees_cle', sql`${t.cle} ~ '^[a-z_]{1,60}$'`),
  check('valeurs_proposees_valeur', sql`jsonb_typeof(${t.valeur}) in ('string', 'array') and octet_length(${t.valeur}::text) <= 4000`),
  check('valeurs_proposees_origine', sql`${t.origine} in (${liste(ORIGINES_VALEUR)})`),
  check('valeurs_proposees_confiance', sql`(${t.confiance} is null and ${t.origine} = 'equipe') or (${t.confiance} in (${liste(CONFIANCES_VALEUR)}) and ${t.origine} = 'delegation')`),
  check('valeurs_proposees_sources', sql`jsonb_typeof(${t.sources}) = 'array' and jsonb_array_length(${t.sources}) <= 5`),
  check('valeurs_proposees_auteur', sql`char_length(${t.poseePar}) between 1 and 200`),
  check('valeurs_proposees_verification', sql`(${t.verifieePar} is null) = (${t.verifieeLe} is null)`),
  check('valeurs_proposees_peremption', sql`(${t.perimeeLe} is null) = (${t.motifPeremption} is null) and (${t.motifPeremption} is null or ${t.motifPeremption} in (${liste(MOTIFS_PEREMPTION)}))`),
  check('valeurs_proposees_version', sql`${t.version} >= 1`),
]);

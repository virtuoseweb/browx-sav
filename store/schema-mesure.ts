// Mesure du rejeu par fil entier (lot R3, conception du rejeu, 2026-11-23, migration 0068) : deux tables et une vue, écrites par la seule phase de comparaison
// (scripts/rapport-rejeu-fil.ts, store/mesure-fil.ts), jamais par le passage, l'ombre, un envoi ni le disjoncteur (jobs/ombre-isolement.test.ts).
//  - `executions_mesure` : une exécution de mesure (mode `rejeu` ; `banc` réservé au lot B), son étiquette, ses versions, son coût, ses comptes, son statut ;
//  - `verdicts_fil` : le verdict d'un fil (ou, au lot B, d'une situation du banc : exactement l'un des deux), son échantillon (`mesure` ou `controle`), ses
//    étapes en codes (jsonb, une entrée par étape), l'étape de rupture et sa cause ; pour un fil de contrôle, le verdict du second jugement et l'accord ;
//  - vue `etapes_mesurees` : une ligne par étape, sous les noms que lit l'écran de suivi (lot S4) ; les fils de CONTRÔLE n'y figurent pas (décision 3 :
//    leur détail est caché, ils ne servent jamais à corriger ; seul l'agrégat sort, par le rapport).
// Codes, compteurs et identifiants seulement : jamais un texte de cliente ou de l'équipe.
// Fichier à part de store/schema.ts (celui-ci entre dans la version du routeur) ; les listes fermées sont recopiées de core/comparateur-etape.ts et
// core/verdict-fil.ts (égalité testée, store/migration-0068.test.ts) : l'application n'embarque pas le SDK.
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, numeric, pgTable, pgView, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { fils } from './schema.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

export const MODES_MESURE = ['rejeu', 'banc'] as const;
export const STATUTS_EXECUTION = ['en_cours', 'reussi', 'echec'] as const;
export const ECHANTILLONS = ['mesure', 'controle'] as const;
export const VERDICTS_FIL_BASE = ['vert', 'ecart', 'rouge', 'bloque', 'mis_de_cote', 'non_mesurable', 'panne', 'non_joue'] as const;
export const STATUTS_ETAPE_BASE = VERDICTS_FIL_BASE;
export const CAUSES_ETAPE_BASE = [
  'modele_different', 'action_manquante', 'action_en_trop', 'action_differente', 'silence', 'chemin_different', 'laisse', 'automatisation_manquee',
  'exclusion_dure', 'information_absente', 'fait_masque', 'juge_en_echec', 'comparateur_en_echec', 'etape_non_jugee',
] as const;
export const ETAPES_MAX = 8; // RANG_MAX des simulations (store/schema-simulations.ts), égalité testée
export const FORMAT_ETIQUETTE = '^[a-z0-9][a-z0-9-]{0,23}$'; // jobs/ombre-humain.ts ETIQUETTE

export const executionsMesure = pgTable('executions_mesure', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  mode: text('mode').notNull(),
  etiquette: text('etiquette').notNull(),
  versionOmbre: text('version_ombre'), // version des simulations rejouées (étiquette comprise) ; null au banc
  versionJuge: text('version_juge').notNull(),
  versionComparateur: text('version_comparateur').notNull(),
  statut: text('statut').notNull().default('en_cours'),
  debut: instant('debut').notNull().defaultNow(),
  fin: instant('fin'),
  coutUsd: numeric('cout_usd', { precision: 14, scale: 6 }).notNull().default('0'),
  comptes: jsonb('comptes').$type<Record<string, number>>().notNull().default(sql`'{}'::jsonb`),
}, (t) => [
  check('executions_mesure_mode', sql`${t.mode} in (${liste(MODES_MESURE)})`),
  check('executions_mesure_statut', sql`${t.statut} in (${liste(STATUTS_EXECUTION)})`),
  check('executions_mesure_etiquette', sql`${t.etiquette} ~ ${sql.raw(`'${FORMAT_ETIQUETTE}'`)}`),
  check('executions_mesure_versions', sql`char_length(${t.versionJuge}) between 1 and 200 and char_length(${t.versionComparateur}) between 1 and 60 and (${t.versionOmbre} is null or char_length(${t.versionOmbre}) between 1 and 200)`),
  check('executions_mesure_cout', sql`${t.coutUsd} >= 0`),
  check('executions_mesure_comptes', sql`jsonb_typeof(${t.comptes}) = 'object'`),
  check('executions_mesure_fin', sql`(${t.statut} = 'en_cours') = (${t.fin} is null)`),
]);

// Une étape d'un fil, en codes (core/verdict-fil.ts EtapeDuFil, plus la simulation lue). Écrite par store/mesure-fil.ts seulement.
export interface EtapeMesuree {
  rang: number;
  simulation_id: number | null;
  statut: (typeof STATUTS_ETAPE_BASE)[number];
  cause: (typeof CAUSES_ETAPE_BASE)[number] | null;
  meme_finalite: 'oui' | 'partiel' | 'non' | null;
  memes_actions: boolean | null;
  resolution_correcte: boolean | null;
  actions_service: string[];
  actions_equipe: string[];
  source_verdict: 'code' | 'ia';
  chaine_divergente: boolean;
  rouge_masque: boolean;
  masques: string[];
}

export const verdictsFil = pgTable('verdicts_fil', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  executionId: integer('execution_id').notNull().references(() => executionsMesure.id),
  filId: text('fil_id').references(() => fils.id),
  situationCle: text('situation_cle'), // lot B (banc) : clé de la situation jouée
  echantillon: text('echantillon').notNull(),
  etapes: jsonb('etapes').$type<EtapeMesuree[]>().notNull(),
  nbEtapes: integer('nb_etapes').notNull(),
  etapeRupture: integer('etape_rupture'),
  causeRupture: text('cause_rupture'),
  verdict: text('verdict').notNull(),
  verdictControle: text('verdict_controle'), // second jugement d'un fil de contrôle (fiabilité du juge) ; null hors contrôle
  accordControle: boolean('accord_controle'),
  flux: text('flux'),
  palier: text('palier'), // lot B
  caseMatrice: text('case_matrice'), // lot B
  coutUsd: numeric('cout_usd', { precision: 14, scale: 6 }).notNull().default('0'),
  creeLe: instant('cree_le').notNull().defaultNow(),
}, (t) => [
  check('verdicts_fil_cible', sql`(${t.filId} is null) <> (${t.situationCle} is null)`),
  check('verdicts_fil_echantillon', sql`${t.echantillon} in (${liste(ECHANTILLONS)})`),
  check('verdicts_fil_verdict', sql`${t.verdict} in (${liste(VERDICTS_FIL_BASE)}) and (${t.verdictControle} is null or ${t.verdictControle} in (${liste(VERDICTS_FIL_BASE)}))`),
  check('verdicts_fil_controle', sql`(${t.verdictControle} is null) = (${t.accordControle} is null) and (${t.verdictControle} is null or ${t.echantillon} = 'controle')`),
  check('verdicts_fil_cause', sql`${t.causeRupture} is null or ${t.causeRupture} in (${liste(CAUSES_ETAPE_BASE)})`),
  check('verdicts_fil_etapes', sql`jsonb_typeof(${t.etapes}) = 'array' and jsonb_array_length(${t.etapes}) = ${t.nbEtapes} and ${t.nbEtapes} between 0 and ${sql.raw(String(ETAPES_MAX))}`),
  check('verdicts_fil_rupture', sql`(${t.etapeRupture} is null) = (${t.verdict} = 'vert' or ${t.nbEtapes} = 0) and (${t.etapeRupture} is null or ${t.etapeRupture} between 1 and ${t.nbEtapes}) and (${t.nbEtapes} > 0 or ${t.verdict} = 'non_joue')`),
  check('verdicts_fil_codes', sql`(${t.flux} is null or ${t.flux} ~ '^[a-z0-9_]{1,60}$') and (${t.palier} is null or ${t.palier} ~ '^[a-z0-9_]{1,40}$') and (${t.caseMatrice} is null or ${t.caseMatrice} ~ '^[a-z0-9_:.-]{1,120}$') and (${t.situationCle} is null or ${t.situationCle} ~ '^[a-z0-9_:.-]{1,120}$')`),
  check('verdicts_fil_cout', sql`${t.coutUsd} >= 0`),
  uniqueIndex('verdicts_fil_execution_fil').on(t.executionId, t.filId).where(sql`${t.filId} is not null`),
  uniqueIndex('verdicts_fil_execution_situation').on(t.executionId, t.situationCle).where(sql`${t.situationCle} is not null`),
  index('verdicts_fil_fil').on(t.filId),
]);

// Vue écrite à la main dans la migration 0068 (drizzle ne la génère pas) ; colonnes déclarées ici pour la lecture typée.
export const etapesMesurees = pgView('etapes_mesurees', {
  executionId: integer('execution_id').notNull(),
  mode: text('mode').notNull(),
  etiquette: text('etiquette').notNull(),
  verdictFilId: integer('verdict_fil_id').notNull(),
  filId: text('fil_id'),
  situationCle: text('situation_cle'),
  flux: text('flux'),
  verdictFil: text('verdict_fil').notNull(),
  etapeRupture: integer('etape_rupture'),
  etape: integer('etape').notNull(),
  rang: integer('rang').notNull(),
  simulationId: integer('simulation_id'),
  statut: text('statut').notNull(),
  cause: text('cause'),
  memeFinalite: text('meme_finalite'),
  memesActions: boolean('memes_actions'),
  resolutionCorrecte: boolean('resolution_correcte'),
  actionsService: text('actions_service').array().notNull(),
  actionsEquipe: text('actions_equipe').array().notNull(),
  sourceVerdict: text('source_verdict').notNull(),
  chaineDivergente: boolean('chaine_divergente').notNull(),
}).existing();

// Conversation aux rangs 2 et suivants (lot 3, tranche 3c, migration 0044) : état d'une conversation par dossier et journal de ses étapes, en ajout seul.
// Listes fermées : core/conversation.ts (ETAPES, ATTENTES, TYPES_EVENEMENT). Aucune colonne de texte de cliente : codes, dates et compteurs seulement.
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';
import { ATTENTES, ETAPES } from '../core/conversation.ts';
import { dossiers } from './schema.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));
export const SOURCES_ETAPE = ['moteur', 'echeance', 'equipe', 'evenement'] as const;
export const ISSUES_ETAPE = ['prevu', 'envoye', 'annule', 'equipe', 'clos', 'gele', 'rendu'] as const;
export const LECTURES = ['piece_recue', 'precision', 'remerciement', 'cloture', 'autre'] as const;

export const conversations = pgTable('conversations', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  etape: text('etape').notNull().default('initiale'),
  attenteDe: text('attente_de').notNull().default('aucune'),
  modeleAttendu: text('modele_attendu'),
  demandeLe: instant('demande_le'),
  echeanceLe: instant('echeance_le'),
  relances: integer('relances').notNull().default(0),
  gelee: boolean('gelee').notNull().default(false),
  reclamationDepuis: instant('reclamation_depuis'), // réclamation Futurlog ouverte, tenue à part de attente_de (core/conversation.ts reclamationDepuis)
  version: integer('version').notNull().default(0), // verrou optimiste
  majLe: instant('maj_le').notNull().defaultNow(),
}, (t) => [
  unique('conversations_dossier').on(t.dossierId),
  check('conversations_etape', sql`${t.etape} in (${liste(ETAPES)})`),
  check('conversations_attente', sql`${t.attenteDe} in (${liste(ATTENTES)})`),
  check('conversations_relances', sql`${t.relances} in (0, 1)`),
  check('conversations_modele', sql`${t.modeleAttendu} is null or ${t.modeleAttendu} ~ '^[TF][1-9][0-9]{0,2}$'`),
  check('conversations_demande', sql`(${t.attenteDe} = 'aucune') = (${t.demandeLe} is null)`),
  check('conversations_futurlog', sql`${t.attenteDe} <> 'futurlog' or ${t.echeanceLe} is null`),
  check('conversations_echeance_cliente', sql`${t.echeanceLe} is null or ${t.attenteDe} = 'cliente'`),
  check('conversations_gel', sql`not ${t.gelee} or ${t.echeanceLe} is null`), // gelée : jamais d'échéance (aucune relance tant que l'équipe tient le dossier)
  check('conversations_reclamation', sql`${t.attenteDe} <> 'futurlog' or ${t.reclamationDepuis} is not null`),
  index('conversations_echeance').on(t.echeanceLe).where(sql`${t.echeanceLe} is not null`),
]);

export const etapesConversation = pgTable('etapes_conversation', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  evenement: text('evenement').notNull(), // core/conversation.ts cleEvenement : « type:référence »
  source: text('source').notNull(),
  etapeAvant: text('etape_avant').notNull(),
  etapeApres: text('etape_apres').notNull(),
  codeModele: text('code_modele'),
  lecture: text('lecture'),
  issue: text('issue').notNull(),
  versionMoteur: text('version_moteur').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
}, (t) => [
  unique('etapes_conversation_evenement_unique').on(t.dossierId, t.evenement),
  check('etapes_conversation_evenement', sql`${t.evenement} ~ '^(message|echeance|mail_futurlog|feu_vert|retour_stock|renvoi_cree|renvoi_expedie|perte_marquee|modification_confirmee|paiement_recu):[^[:space:]]{1,120}$'`),
  check('etapes_conversation_source', sql`${t.source} in (${liste(SOURCES_ETAPE)})`),
  check('etapes_conversation_issue', sql`${t.issue} in (${liste(ISSUES_ETAPE)})`),
  check('etapes_conversation_lecture', sql`${t.lecture} is null or ${t.lecture} in (${liste(LECTURES)})`),
  check('etapes_conversation_modele', sql`${t.codeModele} is null or ${t.codeModele} ~ '^[TF][1-9][0-9]{0,2}$'`),
  check('etapes_conversation_version', sql`char_length(${t.versionMoteur}) between 1 and 80`),
]);

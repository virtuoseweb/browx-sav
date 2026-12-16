// Fils Gmail gardés en base, en clair (migration 0082, store/fils-gardes.ts). Fichier à part de store/schema.ts : ni le routeur ni un envoi ne lisent
// cette table (store/schema.ts entre dans la version du routeur, celui-ci non).
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

const instant = (colonne: string) => timestamp(colonne, { withTimezone: true, mode: 'date' });

export const filsGardes = pgTable('fils_gardes', {
  filId: text('fil_id').primaryKey(),
  fil: jsonb('fil').notNull(), // FilGmail entier (connectors/gmail.ts)
  messages: integer('messages').notNull(),
  dernierMessageLe: instant('dernier_message_le'),
  luLe: instant('lu_le').notNull().defaultNow(),
}, (t) => [
  check('fils_gardes_fil', sql`${t.filId} ~ '^[A-Za-z0-9_-]{1,100}$'`),
  check('fils_gardes_messages', sql`${t.messages} >= 0`),
  index('fils_gardes_dernier').on(t.dernierMessageLe),
]);

// Reprises des appels aux prestataires (migration 0083, store/reprises-api.ts) : ce qui n'a pas pu être lu ou écrit malgré les réessais, jusqu'à sa réussite.
export const SOURCES_API = ['gmail', 'shopify', 'futurlog', 'claude'] as const;
export const OPERATIONS_API = ['lecture', 'ecriture', 'envoi'] as const;
export type SourceApi = (typeof SOURCES_API)[number];
export type OperationApi = (typeof OPERATIONS_API)[number];
export const reprisesApi = pgTable('reprises_api', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  source: text('source').$type<SourceApi>().notNull(),
  operation: text('operation').$type<OperationApi>().notNull(),
  objet: text('objet').notNull(),
  essais: integer('essais').notNull(),
  code: text('code'),
  premierEchecLe: instant('premier_echec_le').notNull().defaultNow(),
  dernierEssaiLe: instant('dernier_essai_le').notNull().defaultNow(),
  prochainEssaiLe: instant('prochain_essai_le'),
  resoluLe: instant('resolu_le'),
  abandonnee: boolean('abandonnee').notNull().default(false),
}, (t) => [
  check('reprises_api_source', sql`${t.source} in ('gmail', 'shopify', 'futurlog', 'claude')`),
  check('reprises_api_operation', sql`${t.operation} in ('lecture', 'ecriture', 'envoi')`),
  check('reprises_api_objet', sql`${t.objet} ~ '^[A-Za-z0-9_:-]{1,100}$'`),
  check('reprises_api_code', sql`${t.code} is null or ${t.code} ~ '^[A-Za-z0-9_]{1,60}$'`),
  check('reprises_api_essais', sql`${t.essais} >= 1`),
  uniqueIndex('reprises_api_ouverte').on(t.source, t.operation, t.objet).where(sql`${t.resoluLe} IS NULL`),
]);

// Lectures Shopify gardées (migration 0084, store/lectures-gardees.ts) : dernière lecture par clé, jamais d'adresse ni d'e-mail.
export const lecturesGardees = pgTable('lectures_gardees', {
  cle: text('cle').primaryKey(),
  valeur: jsonb('valeur').notNull(),
  luLe: instant('lu_le').notNull().defaultNow(),
}, (t) => [check('lectures_gardees_cle', sql`${t.cle} ~ '^[a-z]{1,20}:[a-z]{1,20}:[A-Za-z0-9_:-]{1,120}$'`)]);

// Notifications écartées par l'équipe (migration 0085, store/regler-demandes.ts).
export const notificationsEcartees = pgTable('notifications_ecartees', {
  cle: text('cle').primaryKey(),
  auteur: text('auteur').notNull(),
  le: instant('le').notNull().defaultNow(),
}, (t) => [
  check('notifications_ecartees_cle', sql`${t.cle} ~ '^[a-z_]{1,30}:[0-9]{1,10}:[0-9A-Za-z_-]{1,40}$'`),
  check('notifications_ecartees_auteur', sql`char_length(${t.auteur}) <= 200`),
]);

// Traductions (migration 0087, store/traductions.ts, core/traduction.ts) : une ligne par texte et langue cible, en clair comme les fils, purgée par date.
export const traductions = pgTable('traductions', {
  cle: text('cle').primaryKey(),
  langueSource: text('langue_source').notNull(),
  vers: text('vers').notNull(),
  traduction: text('traduction').notNull(),
  le: instant('le').notNull().defaultNow(),
}, (t) => [
  check('traductions_cle', sql`${t.cle} ~ '^message:[0-9a-f]{40}:[a-z]{2}$'`),
  check('traductions_langue_source', sql`${t.langueSource} ~ '^[a-z]{2}$'`),
  check('traductions_vers', sql`${t.vers} ~ '^[a-z]{2}$'`),
  check('traductions_longueur', sql`char_length(${t.traduction}) <= 8000`),
  index('traductions_le').on(t.le),
]);

// Réponse prête de chaque demande (migration 0092, store/reponses-pretes.ts) : gabarit relu par une personne avant tout envoi, passages à vérifier.
export interface PassageAVerifier { regle: string; extrait: string | null }
export const reponsesPretes = pgTable('reponses_pretes', {
  dossierId: integer('dossier_id').primaryKey(),
  filId: text('fil_id').notNull(),
  empreinte: text('empreinte').notNull(),
  gabarit: text('gabarit').notNull(),
  aVerifier: jsonb('a_verifier').$type<PassageAVerifier[]>().notNull().default([]),
  version: text('version').notNull(),
  passageId: integer('passage_id'),
  creeLe: instant('cree_le').notNull().defaultNow(),
}, (t) => [
  check('reponses_pretes_gabarit', sql`char_length(${t.gabarit}) between 1 and 2000`),
  check('reponses_pretes_empreinte', sql`${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  check('reponses_pretes_a_verifier', sql`jsonb_typeof(${t.aVerifier}) = 'array'`),
  index('reponses_pretes_cree').on(t.creeLe),
]);

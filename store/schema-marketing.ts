// Module Marketing (lot M1, Simon, 2026-11-24, migration 0071 ; docs/application.md §3 ter) : trois tables, AUCUNE adresse ni nom de cliente en base.
//  - `marketing_campagnes` : une campagne écrite par l'équipe (intitulé, sujet, contenu : texte de l'équipe, sans donnée de cliente, seule variable
//    `{prenom}` remplie à l'envoi), sa liste préétablie (code fermé, connectors/shopify-marketing.ts) et son statut :
//    brouillon → planifiee → en_cours → terminee, ou arretee (par l'administration, à tout moment après la planification).
//  - `marketing_destinataires` : une ligne par cliente retenue à la planification, par son identifiant Shopify seulement ; l'adresse est relue dans Shopify
//    au moment de l'envoi. `empreinte` : HMAC à clé de l'adresse en minuscules (store/db.ts hacherDemandeur, la même que dossiers.demandeur_hache) pour
//    les exclusions (opposition, dossier SAV ouvert, fréquence), jamais l'adresse. Issue : en_attente, en_cours (réservée avant l'appel Gmail),
//    envoye, simule (mode ombre, aucun appel), echec (issue inconnue ou refus : jamais rejouée seule), exclu_<raison>. Jamais deux lignes pour la même
//    cliente dans une campagne (clé unique), donc jamais deux envois.
//  - `marketing_oppositions` : une empreinte d'adresse désinscrite (lien du pied de l'e-mail, en-tête « un clic »), idempotente (clé primaire).
// Colonnes nommées pour passer la garde des noms (store/db.test.ts) : `intitule`, `sujet`, `contenu`, jamais `nom`, `objet` ni `corps`.
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

export const STATUTS_CAMPAGNE_MARKETING = ['brouillon', 'planifiee', 'en_cours', 'terminee', 'arretee'] as const;
export type StatutCampagneMarketing = (typeof STATUTS_CAMPAGNE_MARKETING)[number];
// Codes des listes préétablies : recopie de connectors/shopify-marketing.ts CODES_LISTES (égalité testée dans store/marketing.test.ts).
export const CODES_LISTES_MARKETING = ['reachat', 'une_commande', 'meilleures', 'inactives', 'nouvelles_mois'] as const;
export const ISSUES_MARKETING = ['en_attente', 'en_cours', 'envoye', 'simule', 'echec'] as const;
export type IssueMarketing = (typeof ISSUES_MARKETING)[number] | `exclu_${string}`;
export const SOURCES_OPPOSITION = ['lien', 'un_clic'] as const;
export type SourceOpposition = (typeof SOURCES_OPPOSITION)[number];
export const INTITULE_MAX = 80;
export const SUJET_MAX = 150;
export const CONTENU_MAX = 5000;

export const marketingCampagnes = pgTable('marketing_campagnes', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  intitule: text('intitule').notNull(),
  liste: text('liste').notNull(),
  sujet: text('sujet').notNull(),
  contenu: text('contenu').notNull(),
  statut: text('statut').$type<StatutCampagneMarketing>().notNull().default('brouillon'),
  auteur: text('auteur').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  planifieeLe: instant('planifiee_le'),
  planifieePar: text('planifiee_par'),
  termineeLe: instant('terminee_le'),
  arreteeLe: instant('arretee_le'),
  arreteePar: text('arretee_par'),
  // À la planification : clientes de la liste non abonnées aux e-mails marketing (compte Shopify), et lecture coupée au plafond de destinataires.
  nonAbonnees: integer('non_abonnees'),
  partiel: boolean('partiel').notNull().default(false),
}, (t) => [
  check('marketing_campagnes_statut', sql`${t.statut} in (${liste(STATUTS_CAMPAGNE_MARKETING)})`),
  check('marketing_campagnes_liste', sql`${t.liste} in (${liste(CODES_LISTES_MARKETING)})`),
  check('marketing_campagnes_longueurs', sql`char_length(${t.intitule}) between 1 and ${sql.raw(String(INTITULE_MAX))} and char_length(${t.sujet}) between 1 and ${sql.raw(String(SUJET_MAX))} and char_length(${t.contenu}) between 1 and ${sql.raw(String(CONTENU_MAX))}`),
  check('marketing_campagnes_auteurs', sql`char_length(${t.auteur}) <= 200 and (${t.planifieePar} is null or char_length(${t.planifieePar}) <= 200) and (${t.arreteePar} is null or char_length(${t.arreteePar}) <= 200)`),
  check('marketing_campagnes_planifiee', sql`(${t.statut} = 'brouillon') = (${t.planifieeLe} is null)`),
  check('marketing_campagnes_non_abonnees', sql`${t.nonAbonnees} is null or ${t.nonAbonnees} >= 0`),
  index('marketing_campagnes_statut_idx').on(t.statut),
]);

export const marketingDestinataires = pgTable('marketing_destinataires', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  campagneId: integer('campagne_id').notNull().references(() => marketingCampagnes.id),
  clientShopify: text('client_shopify').notNull(),
  empreinte: text('empreinte'),
  rang: integer('rang').notNull(),
  issue: text('issue').$type<IssueMarketing>().notNull().default('en_attente'),
  detail: text('detail'),
  reserveLe: instant('reserve_le'),
  traiteLe: instant('traite_le'),
  gmailId: text('gmail_id'),
}, (t) => [
  uniqueIndex('marketing_destinataires_une_cliente').on(t.campagneId, t.clientShopify),
  check('marketing_destinataires_client', sql`${t.clientShopify} ~ '^[1-9][0-9]{0,19}$'`),
  check('marketing_destinataires_empreinte', sql`${t.empreinte} is null or ${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  check('marketing_destinataires_rang', sql`${t.rang} >= 0`),
  check('marketing_destinataires_issue', sql`${t.issue} in (${liste(ISSUES_MARKETING)}) or ${t.issue} ~ '^exclu_[a-z_]{1,40}$'`),
  check('marketing_destinataires_detail', sql`${t.detail} is null or ${t.detail} ~ '^[a-z0-9_:]{1,80}$'`),
  check('marketing_destinataires_gmail', sql`${t.gmailId} is null or ${t.gmailId} ~ '^[0-9a-zA-Z_-]{1,64}$'`),
  // Réservée (en_cours) ou traitée en quota (envoye, simule, echec) : l'instant de réservation est posé ; en attente : jamais.
  check('marketing_destinataires_reserve', sql`(${t.issue} = 'en_attente') = (${t.reserveLe} is null) or ${t.issue} like 'exclu_%'`),
  index('marketing_destinataires_file').on(t.issue, t.campagneId, t.rang),
  index('marketing_destinataires_empreinte_idx').on(t.empreinte, t.reserveLe),
]);

export const marketingOppositions = pgTable('marketing_oppositions', {
  empreinte: text('empreinte').primaryKey(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  source: text('source').$type<SourceOpposition>().notNull(),
}, (t) => [
  check('marketing_oppositions_empreinte', sql`${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  check('marketing_oppositions_source', sql`${t.source} in (${liste(SOURCES_OPPOSITION)})`),
]);

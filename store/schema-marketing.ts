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
// Atelier de contenu (lot M2, migration 0072 ; core/marketing-contenu.ts) : trois tables, aucune donnée de cliente (textes écrits par l'administration
// ou par l'agent sur son brief, fiches produit lues au moment de l'appel et jamais gardées).
//  - `marketing_contenus` : un contenu (type, titre, brief, contenu, titre et description SEO, résultat de checklist et sa version, changements de la
//    dernière revue), statut brouillon → pret, ou archive (jamais supprimé) ; auteur et dates.
//  - `marketing_checklists` : versions de la checklist, en ajout seul (la version 0 est celle du code, CHECKLIST_DEFAUT, tant qu'aucune n'est écrite).
//  - `marketing_contenu_appels` : un appel à l'agent, réservé `en_cours` AVANT l'appel sous un verrou du jour (plafond par jour), complété après.
// Ventes attribuées et réponses (lot M3, migration 0073 ; core/marketing-attribution.ts, core/marketing-reponses.ts) : agrégats et identifiants Gmail seulement.
//  - `marketing_destinataires.fil_id` : fil Gmail rendu par l'envoi réel ; `fil_releve` : historyId du fil à la dernière lecture de ses réponses.
//  - `marketing_reponses` : un message de la cliente reçu dans le fil d'un e-mail de campagne (id Gmail, jamais son texte) et la désinscription lue.
//  - `marketing_attributions` : commandes attribuées et montant par jour de Paris, campagne et mode (`reel` ou `ombre`), remplacés à chaque relecture.
//  - `marketing_attributions_jours` : jours relus dans Shopify (instant, fenêtre appliquée) ; relu après la fin de sa fenêtre, un jour n'est plus relu.
// Colonnes nommées pour passer la garde des noms (store/db.test.ts) : `intitule`, `sujet`, `contenu`, `titre`, jamais `nom`, `objet`, `texte` ni `corps`.
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import type { Brief, Exigence, ResultatChecklist } from '../core/marketing-contenu.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

export const STATUTS_CAMPAGNE_MARKETING = ['brouillon', 'planifiee', 'en_cours', 'terminee', 'arretee'] as const;
export type StatutCampagneMarketing = (typeof STATUTS_CAMPAGNE_MARKETING)[number];
// Codes des listes préétablies : recopie de connectors/shopify-marketing.ts CODES_LISTES (égalité testée dans store/marketing.test.ts).
export const CODES_LISTES_MARKETING = ['reachat', 'une_commande', 'meilleures', 'inactives', 'nouvelles_mois'] as const;
export const ISSUES_MARKETING = ['en_attente', 'en_cours', 'envoye', 'simule', 'echec'] as const;
export type IssueMarketing = (typeof ISSUES_MARKETING)[number] | `exclu_${string}`;
// `reponse` (lot M3, migration 0073) : demande de désinscription lue dans une réponse à un e-mail de campagne (core/marketing-reponses.ts).
export const SOURCES_OPPOSITION = ['lien', 'un_clic', 'reponse'] as const;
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
  // Lot M3 (migration 0073) : fil Gmail rendu par l'envoi réel (seulement pour `envoye`), et historyId du fil à la dernière lecture de ses réponses.
  filId: text('fil_id'),
  filReleve: text('fil_releve'),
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
  check('marketing_destinataires_fil', sql`(${t.filId} is null or (${t.filId} ~ '^[0-9a-zA-Z_-]{1,64}$' and ${t.issue} = 'envoye')) and (${t.filReleve} is null or (${t.filReleve} ~ '^[0-9]{1,30}$' and ${t.filId} is not null))`),
  index('marketing_destinataires_fil_idx').on(t.filId),
]);

export const marketingOppositions = pgTable('marketing_oppositions', {
  empreinte: text('empreinte').primaryKey(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  source: text('source').$type<SourceOpposition>().notNull(),
}, (t) => [
  check('marketing_oppositions_empreinte', sql`${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  check('marketing_oppositions_source', sql`${t.source} in (${liste(SOURCES_OPPOSITION)})`),
]);

// --- Atelier de contenu (lot M2, migration 0072) ---
// Recopies de core/marketing-contenu.ts (égalité testée dans store/migration-0072.test.ts).
export const TYPES_CONTENU_MARKETING = ['article', 'fiche_produit', 'page', 'email'] as const;
export const STATUTS_CONTENU_MARKETING = ['brouillon', 'pret', 'archive'] as const;
export type StatutContenuMarketing = (typeof STATUTS_CONTENU_MARKETING)[number];
export const GESTES_CONTENU_MARKETING = ['ecrire', 'revoir', 'verifier'] as const;
export const ISSUES_APPEL_CONTENU = ['en_cours', 'ok', 'refus', 'tronque', 'vide', 'json_invalide', 'hors_schema', 'trop_long', 'api', 'interrompu'] as const;
export type IssueAppelContenu = (typeof ISSUES_APPEL_CONTENU)[number];
export const TITRE_CONTENU_MAX = 200;
export const CORPS_CONTENU_MAX = 20_000;

export const marketingContenus = pgTable('marketing_contenus', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  type: text('type').notNull(),
  titre: text('titre').notNull(),
  brief: jsonb('brief').$type<Brief>().notNull(),
  contenu: text('contenu').notNull().default(''),
  titreSeo: text('titre_seo'),
  descriptionSeo: text('description_seo'),
  resultat: jsonb('resultat').$type<ResultatChecklist>(),
  checklistVersion: integer('checklist_version'),
  changements: jsonb('changements').$type<string[]>(),
  statut: text('statut').$type<StatutContenuMarketing>().notNull().default('brouillon'),
  auteur: text('auteur').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  modifieLe: instant('modifie_le').notNull().defaultNow(),
  modifiePar: text('modifie_par').notNull(),
  pretLe: instant('pret_le'),
  pretPar: text('pret_par'),
  archiveLe: instant('archive_le'),
  archivePar: text('archive_par'),
}, (t) => [
  check('marketing_contenus_type', sql`${t.type} in (${liste(TYPES_CONTENU_MARKETING)})`),
  check('marketing_contenus_statut', sql`${t.statut} in (${liste(STATUTS_CONTENU_MARKETING)})`),
  check('marketing_contenus_longueurs', sql`char_length(${t.titre}) between 1 and ${sql.raw(String(TITRE_CONTENU_MAX))} and char_length(${t.contenu}) <= ${sql.raw(String(CORPS_CONTENU_MAX))} and (${t.titreSeo} is null or char_length(${t.titreSeo}) <= 200) and (${t.descriptionSeo} is null or char_length(${t.descriptionSeo}) <= 600)`),
  check('marketing_contenus_brief', sql`jsonb_typeof(${t.brief}) = 'object' and char_length(${t.brief}::text) <= 4000`),
  check('marketing_contenus_resultat', sql`(${t.resultat} is null) = (${t.checklistVersion} is null) and (${t.checklistVersion} is null or ${t.checklistVersion} >= 0)`),
  check('marketing_contenus_changements', sql`${t.changements} is null or (jsonb_typeof(${t.changements}) = 'array' and jsonb_array_length(${t.changements}) <= 20)`),
  check('marketing_contenus_pret', sql`(${t.statut} = 'pret') = (${t.pretLe} is not null)`),
  check('marketing_contenus_archive', sql`(${t.statut} = 'archive') = (${t.archiveLe} is not null)`),
  check('marketing_contenus_auteurs', sql`char_length(${t.auteur}) <= 200 and char_length(${t.modifiePar}) <= 200 and (${t.pretPar} is null or char_length(${t.pretPar}) <= 200) and (${t.archivePar} is null or char_length(${t.archivePar}) <= 200)`),
  index('marketing_contenus_statut_idx').on(t.statut, t.modifieLe),
]);

export const marketingChecklists = pgTable('marketing_checklists', {
  version: integer('version').primaryKey(),
  exigences: jsonb('exigences').$type<Exigence[]>().notNull(),
  auteur: text('auteur').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
}, (t) => [
  check('marketing_checklists_version', sql`${t.version} >= 1`),
  check('marketing_checklists_exigences', sql`jsonb_typeof(${t.exigences}) = 'array' and jsonb_array_length(${t.exigences}) between 1 and 40`),
  check('marketing_checklists_auteur', sql`char_length(${t.auteur}) <= 200`),
]);

export const marketingContenuAppels = pgTable('marketing_contenu_appels', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  le: instant('le').notNull().defaultNow(),
  contenuId: integer('contenu_id').notNull().references(() => marketingContenus.id),
  geste: text('geste').notNull(),
  modele: text('modele').notNull(),
  issue: text('issue').$type<IssueAppelContenu>().notNull().default('en_cours'),
  auteur: text('auteur').notNull(),
}, (t) => [
  check('marketing_contenu_appels_geste', sql`${t.geste} in (${liste(GESTES_CONTENU_MARKETING)})`),
  check('marketing_contenu_appels_issue', sql`${t.issue} in (${liste(ISSUES_APPEL_CONTENU)})`),
  check('marketing_contenu_appels_modele', sql`${t.modele} ~ '^claude-[a-z0-9-]{1,60}$'`),
  check('marketing_contenu_appels_auteur', sql`char_length(${t.auteur}) <= 200`),
  index('marketing_contenu_appels_le').on(t.le),
]);

// --- Ventes attribuées et réponses (lot M3, migration 0073) ---
// Recopie de core/marketing-attribution.ts MODES_ATTRIBUTION (égalité testée dans store/migration-0073.test.ts).
export const MODES_ATTRIBUTION_MARKETING = ['reel', 'ombre'] as const;
export type ModeAttributionMarketing = (typeof MODES_ATTRIBUTION_MARKETING)[number];

export const marketingReponses = pgTable('marketing_reponses', {
  gmailMessage: text('gmail_message').primaryKey(),
  destinataireId: integer('destinataire_id').notNull().references(() => marketingDestinataires.id),
  campagneId: integer('campagne_id').notNull().references(() => marketingCampagnes.id),
  filId: text('fil_id').notNull(),
  recuLe: instant('recu_le').notNull(),
  desinscription: boolean('desinscription').notNull().default(false),
  releveLe: instant('releve_le').notNull().defaultNow(),
}, (t) => [
  check('marketing_reponses_ids', sql`${t.gmailMessage} ~ '^[0-9a-zA-Z_-]{1,64}$' and ${t.filId} ~ '^[0-9a-zA-Z_-]{1,64}$'`),
  index('marketing_reponses_campagne').on(t.campagneId),
  index('marketing_reponses_fil').on(t.filId),
]);

export const marketingAttributions = pgTable('marketing_attributions', {
  jour: text('jour').notNull(),
  campagneId: integer('campagne_id').notNull().references(() => marketingCampagnes.id),
  mode: text('mode').$type<ModeAttributionMarketing>().notNull(),
  commandes: integer('commandes').notNull(),
  centimes: integer('centimes').notNull(),
  sansMontant: integer('sans_montant').notNull(),
  devise: text('devise'),
}, (t) => [
  primaryKey({ name: 'marketing_attributions_pk', columns: [t.jour, t.campagneId, t.mode] }),
  check('marketing_attributions_jour', sql`${t.jour} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
  check('marketing_attributions_mode', sql`${t.mode} in (${liste(MODES_ATTRIBUTION_MARKETING)})`),
  check('marketing_attributions_nombres', sql`${t.commandes} >= 1 and ${t.centimes} >= 0 and ${t.sansMontant} between 0 and ${t.commandes}`),
  check('marketing_attributions_devise', sql`${t.devise} is null or ${t.devise} ~ '^[A-Z]{3}$'`),
  index('marketing_attributions_campagne').on(t.campagneId),
]);

export const marketingAttributionsJours = pgTable('marketing_attributions_jours', {
  jour: text('jour').primaryKey(),
  luLe: instant('lu_le').notNull(),
  fenetreJours: integer('fenetre_jours').notNull(),
}, (t) => [
  check('marketing_attributions_jours_jour', sql`${t.jour} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
  check('marketing_attributions_jours_fenetre', sql`${t.fenetreJours} between 1 and 30`),
]);

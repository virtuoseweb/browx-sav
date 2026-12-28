// Fils Gmail gardés en base, en clair (migration 0082, store/fils-gardes.ts). Fichier à part de store/schema.ts : ni le routeur ni un envoi ne lisent
// cette table (store/schema.ts entre dans la version du routeur, celui-ci non).
import { sql } from 'drizzle-orm';
import { boolean, check, customType, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

const octets = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => 'bytea' });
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
// Gestes conseillés avec le brouillon (migration 0095) : copie de GESTES_CONSEILLES (core/reponse-prete.ts, que l'application n'atteint jamais) ; un test
// tient l'égalité (store/reponses-pretes.test.ts).
export const GESTES_CONSEILLES_BASE = ['ticket_transporteur', 'remboursement', 'annulation', 'modification_adresse', 'renvoi', 'geste_commercial', 'facture'] as const;
export type GesteConseilleBase = (typeof GESTES_CONSEILLES_BASE)[number];
export const reponsesPretes = pgTable('reponses_pretes', {
  dossierId: integer('dossier_id').primaryKey(),
  filId: text('fil_id').notNull(),
  empreinte: text('empreinte').notNull(),
  gabarit: text('gabarit').notNull(),
  aVerifier: jsonb('a_verifier').$type<PassageAVerifier[]>().notNull().default([]),
  version: text('version').notNull(),
  passageId: integer('passage_id'),
  creeLe: instant('cree_le').notNull().defaultNow(),
  gestes: text('gestes').array().$type<GesteConseilleBase[]>().notNull().default(sql`'{}'::text[]`),
}, (t) => [
  check('reponses_pretes_gestes', sql`cardinality(${t.gestes}) <= 7 and ${t.gestes} <@ array[${sql.raw(GESTES_CONSEILLES_BASE.map((g) => `'${g}'`).join(', '))}]::text[]`),
  check('reponses_pretes_gabarit', sql`char_length(${t.gabarit}) between 1 and 2000`),
  check('reponses_pretes_empreinte', sql`${t.empreinte} ~ '^[0-9a-f]{64}$'`),
  check('reponses_pretes_a_verifier', sql`jsonb_typeof(${t.aVerifier}) = 'array'`),
  index('reponses_pretes_cree').on(t.creeLe),
]);

// FIL-FUTURLOG-1218 (migration 0094, store/messages-portail.ts) : messages PUBLICS des tickets Futurlog, lus au portail MyFuturLog par le relevé du passage
// (jobs/portail-futurlog.ts), gardés en clair comme les fils Gmail (décision du 2026-12-15) pour reconstituer le fil dans le dossier. Texte non fiable : le
// routeur ne lit pas cette table ; le passage en tire la suite à la cliente, trié en code (SUITE-PORTAIL-1223, core/suite-portail.ts). Une ligne par message (n° de ticket, Id du message chez Futurlog).
export const AUTEURS_MESSAGE_PORTAIL = ['futurlog', 'marchand'] as const;
export const messagesPortail = pgTable('messages_portail', {
  ticketFuturlog: text('ticket_futurlog').notNull(),
  messageId: text('message_id').notNull(),
  le: instant('le').notNull(),
  auteur: text('auteur').$type<(typeof AUTEURS_MESSAGE_PORTAIL)[number]>().notNull(),
  texte: text('texte').notNull(),
  pieces: integer('pieces').notNull().default(0),
  luLe: instant('lu_le').notNull().defaultNow(),
}, (t) => [
  uniqueIndex('messages_portail_message').on(t.ticketFuturlog, t.messageId),
  check('messages_portail_ticket', sql`${t.ticketFuturlog} ~ '^[0-9]{1,12}$'`),
  check('messages_portail_message_id', sql`${t.messageId} ~ '^[0-9]{1,19}$'`),
  check('messages_portail_auteur', sql`${t.auteur} in ('futurlog', 'marchand')`),
  check('messages_portail_texte', sql`char_length(${t.texte}) <= 20000`),
  check('messages_portail_pieces', sql`${t.pieces} >= 0`),
  index('messages_portail_le').on(t.ticketFuturlog, t.le),
]);

// FIL-FUTURLOG-1218 (migration 0094, store/tickets-manuels.ts) : message écrit à Futurlog par une personne de l'équipe depuis le dossier, nouveau ticket
// (ticket_cible null : CreateSupportRequest, commande obligatoire) ou réponse à un ticket existant (ReplySupportRequest). L'application n'appelle jamais
// Futurlog : elle écrit la ligne `planifie`, le passage `manuels` l'envoie (jobs/tickets-manuels.ts) : `en_cours` réservé AVANT l'appel, puis `envoye`,
// `echec` (refus sûr de Futurlog, rien n'est créé) ou `ambigu` (issue inconnue, jamais rejouée). `annule` : retiré par l'équipe avant le passage.
export const STATUTS_TICKET_MANUEL = ['planifie', 'en_cours', 'envoye', 'echec', 'ambigu', 'annule'] as const;
export type StatutTicketManuel = (typeof STATUTS_TICKET_MANUEL)[number];
export const ticketsManuels = pgTable('tickets_manuels', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id'), // null : ticket demandé depuis la liste des commandes non expédiées (migration 0099, COMMANDES-NON-EXPEDIEES-1219)
  commande: text('commande'),
  ticketCible: text('ticket_cible'),
  sujet: text('sujet'),
  texte: text('texte').notNull(),
  auteur: text('auteur').notNull(),
  statut: text('statut').$type<StatutTicketManuel>().notNull().default('planifie'),
  ticketFuturlog: text('ticket_futurlog'),
  logId: text('log_id'),
  detail: text('detail'),
  annulePar: text('annule_par'),
  creeLe: instant('cree_le').notNull().defaultNow(),
  envoyeLe: instant('envoye_le'),
}, (t) => [
  check('tickets_manuels_statut', sql`${t.statut} in ('planifie', 'en_cours', 'envoye', 'echec', 'ambigu', 'annule')`),
  check('tickets_manuels_cible', sql`(${t.ticketCible} is null and ${t.commande} ~ '^#[0-9]{5}$' and char_length(${t.sujet}) between 1 and 200) or (${t.ticketCible} ~ '^[0-9]{1,12}$')`),
  check('tickets_manuels_texte', sql`char_length(${t.texte}) between 1 and 5000`),
  check('tickets_manuels_auteur', sql`char_length(${t.auteur}) <= 200`),
  check('tickets_manuels_detail', sql`char_length(${t.detail}) <= 200`),
  index('tickets_manuels_dossier').on(t.dossierId, t.creeLe),
  index('tickets_manuels_statut').on(t.statut),
  // Migration 0099 : jamais deux nouveaux tickets sans dossier pour la même commande (double clic, deux équipières).
  uniqueIndex('tickets_manuels_commande_sans_dossier').on(t.commande).where(sql`${t.dossierId} is null and ${t.ticketCible} is null and ${t.statut} in ('planifie', 'en_cours', 'envoye', 'ambigu')`),
]);

// REMBOURSER-ET-PREVENIR-1225 (migration 0107) : réponse de l'équipe préparée au clic « Je valide », qui attend que le remboursement de la fiche soit fait et relu.
export const envoisManuelsRemboursement = pgTable('envois_manuels_remboursement', {
  envoiManuelId: integer('envoi_manuel_id').primaryKey(),
  ficheId: integer('fiche_id').notNull(),
}, (t) => [index('envois_manuels_remboursement_fiche').on(t.ficheId)]);

// PIECES-FUTURLOG-1225 (migration 0106) : pièces à joindre à un message pour Futurlog. Où les relire dans Gmail à l'envoi, jamais leur nom ni leurs octets.
export const ticketsManuelsPieces = pgTable('tickets_manuels_pieces', {
  ticketManuelId: integer('ticket_manuel_id').notNull().references(() => ticketsManuels.id, { onDelete: 'cascade' }),
  rang: integer('rang').notNull(),
  filId: text('fil_id').notNull(),
  messageGmail: text('message_gmail').notNull(),
  partie: text('partie').notNull(),
}, (t) => [
  primaryKey({ columns: [t.ticketManuelId, t.rang] }),
  check('tickets_manuels_pieces_rang', sql`${t.rang} between 1 and 10`),
  check('tickets_manuels_pieces_fil', sql`${t.filId} ~ '^[A-Za-z0-9_-]{1,100}$'`),
  check('tickets_manuels_pieces_message', sql`${t.messageGmail} ~ '^[A-Za-z0-9_-]{1,100}$'`),
  check('tickets_manuels_pieces_partie', sql`${t.partie} ~ '^(r|[0-9]{1,4}([.][0-9]{1,4}){0,9})$'`),
]);

// Réponses types Futurlog de l'équipe (migration 0101, réunion du 21/12) : application/lib/modeles-futurlog-equipe.ts. `sujet` null : réponse dans un ticket.
export const modelesFuturlogEquipe = pgTable('modeles_futurlog_equipe', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  titre: text('titre').notNull(),
  sujet: text('sujet'),
  texte: text('contenu').notNull(), // colonne `contenu` (le garde de db.test.ts refuse une colonne « texte »)
  creePar: text('cree_par').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
}, (t) => [
  check('modeles_futurlog_equipe_titre', sql`char_length(btrim(${t.titre})) between 1 and 80`),
  check('modeles_futurlog_equipe_sujet', sql`${t.sujet} is null or char_length(btrim(${t.sujet})) between 1 and 200`),
  check('modeles_futurlog_equipe_contenu', sql`char_length(btrim(${t.texte})) between 1 and 5000`),
  check('modeles_futurlog_equipe_cree_par', sql`char_length(${t.creePar}) between 1 and 200`),
]);

// DOCUMENTS-EQUIPE-1228 (migration 0108) : documents que l'équipe joint à ses réponses (store/documents-equipe.ts).
export const documentsEquipe = pgTable('documents_equipe', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  titre: text('titre').notNull(),
  type: text('type').notNull(),
  taille: integer('taille').notNull(),
  contenu: octets('contenu').notNull(),
  ajoutePar: text('ajoute_par').notNull(),
  ajouteLe: instant('ajoute_le').notNull().defaultNow(),
}, (t) => [
  check('documents_equipe_titre', sql`char_length(btrim(${t.titre})) between 1 and 80`),
  check('documents_equipe_type', sql`${t.type} ~ '^[a-z]+/[a-z0-9.+-]{1,100}$'`),
  check('documents_equipe_taille', sql`${t.taille} between 1 and 4000000 and octet_length(${t.contenu}) = ${t.taille}`),
  check('documents_equipe_ajoute_par', sql`char_length(${t.ajoutePar}) between 1 and 200`),
]);
// Même migration : ce que l'équipe a joint à une réponse, pour que le passage n'envoie rien d'autre. Jamais le nom ni les octets d'un fichier.
export const envoisManuelsPieces = pgTable('envois_manuels_pieces', {
  envoiManuelId: integer('envoi_manuel_id').notNull(),
  sha256: text('sha256').notNull(),
  type: text('type').notNull(),
  taille: integer('taille').notNull(),
}, (t) => [
  primaryKey({ name: 'envois_manuels_pieces_pk', columns: [t.envoiManuelId, t.sha256] }),
  check('envois_manuels_pieces_sha256', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
  check('envois_manuels_pieces_type', sql`${t.type} ~ '^[a-z]+/[a-z0-9.+-]{1,100}$'`),
  check('envois_manuels_pieces_taille', sql`${t.taille} between 1 and 4000000`),
]);

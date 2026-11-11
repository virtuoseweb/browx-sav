// Schéma Postgres (Drizzle) du mode ombre. Modèle de « dossier » (docs/livrables-et-jalons.md §5), données réduites :
// aucun corps d'e-mail ni texte client, ni nom, ni adresse e-mail. Seulement des identifiants Gmail (fil, message),
// des n° de commande, des routes, des motifs (codes), des dates et des états.
import { sql } from 'drizzle-orm';
import {
  boolean, check, index, integer, jsonb, pgTable, text, timestamp, unique,
} from 'drizzle-orm/pg-core';
import type { CodeAction, CodeMessage, EtatFil, Route } from '../core/route/types.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });

// Copie de l'union EtatFil de core/route/types.ts (core n'exporte qu'un type) : le projet n'a pas de tsc,
// donc rien ne vérifie la concordance ; la contrainte SQL ci-dessous la fait tenir à l'écriture.
export const ETATS_FIL = [
  'NOUVEAU', 'AUTO', 'HUMAIN', 'CLOS', 'EN_ATTENTE_NUMERO_COMMANDE', 'JUSTIFICATIFS_DEMANDES',
  'ATTESTATION_ATTENDUE', 'EN_ATTENTE_PRECISION', 'VALIDE_HUMAIN',
] as const satisfies readonly EtatFil[];

export const STATUTS_PASSAGE = ['en_cours', 'reussi', 'echec'] as const;
export type StatutPassage = (typeof STATUTS_PASSAGE)[number];

// ombre : rien n'est créé ; brouillon : brouillons Gmail adressés à la boîte SAV seule, relus par l'équipe, jamais envoyés
// (jobs/brouillons.ts), et tickets Futurlog seulement simulés (tickets_simules) ; envoi : écritures réelles (phase 3, aucune
// branchée encore). Ordre croissant : le mode du passage est un plafond, le mode effectif d'une décision est le plus bas du
// passage et du flux (store/db.ts, modeEffectif).
export const MODES_PASSAGE = ['ombre', 'brouillon', 'envoi'] as const;
export type ModePassage = (typeof MODES_PASSAGE)[number];

const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

// Un passage = une exécution planifiée (11 h ou 16 h) ou manuelle. `erreur` : code court, jamais le message brut.
export const passages = pgTable('passages', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  debut: instant('debut').notNull().defaultNow(),
  fin: instant('fin'),
  statut: text('statut').$type<StatutPassage>().notNull().default('en_cours'),
  mode: text('mode').$type<ModePassage>().notNull().default('ombre'),
  comptes: jsonb('comptes').$type<Record<string, number>>(),
  erreur: text('erreur'),
}, (t) => [
  check('passages_statut', sql`${t.statut} in (${liste(STATUTS_PASSAGE)})`),
  check('passages_erreur_courte', sql`char_length(${t.erreur}) <= 200`),
  check('passages_mode', sql`${t.mode} in (${liste(MODES_PASSAGE)})`),
]);

// Dernier instant (ISO) lu par source (« gmail », « futurlog ») lors d'un passage réussi.
export const curseurs = pgTable('curseurs', {
  cle: text('cle').primaryKey(),
  valeur: text('valeur').notNull(),
  passageId: integer('passage_id').references(() => passages.id),
  majLe: instant('maj_le').notNull().defaultNow(),
});

export const parametres = pgTable('parametres', {
  cle: text('cle').primaryKey(),
  valeur: text('valeur').notNull(),
  majLe: instant('maj_le').notNull().defaultNow(),
});

export const fils = pgTable('fils', {
  id: text('id').primaryKey(), // identifiant de fil Gmail
  etat: text('etat').$type<EtatFil>().notNull().default('NOUVEAU'),
  dernierMessage: text('dernier_message'), // identifiant du dernier message Gmail traité
  echecs: integer('echecs').notNull().default(0), // passages de suite où le fil n'a pu être lu ou routé (remis à 0 par une décision)
  vuLe: instant('vu_le').notNull().defaultNow(),
  majLe: instant('maj_le').notNull().defaultNow(),
}, (t) => [
  check('fils_etat', sql`${t.etat} in (${liste(ETATS_FIL)})`),
]);

// Une décision du routeur par (message Gmail, version du routeur) : le rejeu du même message avec la même version
// remplace la ligne au lieu de la dupliquer. `demandeurHache` : HMAC à clé de l'adresse du demandeur
// (store/db.ts, hacherDemandeur ; la clé SAV_CLE_HACHAGE n'est jamais en base), jamais l'adresse ; `numerosExtraits` : n° lus dans le fil ('#15400'), quelle que soit l'étape de sortie (R4, R11 f).
export const decisions = pgTable('decisions', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  filId: text('fil_id').notNull().references(() => fils.id),
  messageGmail: text('message_gmail').notNull(),
  versionRouteur: text('version_routeur').notNull(),
  route: text('route').$type<Route>().notNull(),
  routeAujourdhui: text('route_aujourdhui').$type<Route>().notNull(),
  codeMessage: text('code_message').$type<CodeMessage>(),
  actions: jsonb('actions').$type<CodeAction[]>().notNull(),
  motif: text('motif').notNull(), // code du routeur, jamais du texte client
  regle: text('regle').notNull(),
  urgente: boolean('urgente').notNull(),
  numeroRetenu: text('numero_retenu'),
  numerosExtraits: text('numeros_extraits').array().notNull().default(sql`'{}'::text[]`),
  demandeurHache: text('demandeur_hache'),
  variante: text('variante'),
  modele: text('modele'),
  prenomPresent: boolean('prenom_present').notNull().default(false), // le prénom lui-même ne va jamais en base
  langue: text('langue'),
  intentionA: text('intention_a'),
  intentionB: text('intention_b'),
  tokensEntree: integer('tokens_entree'),
  tokensSortie: integer('tokens_sortie'),
  decideLe: instant('decide_le').notNull().defaultNow(),
}, (t) => [
  unique('decisions_message_version').on(t.messageGmail, t.versionRouteur),
  index('decisions_fil').on(t.filId),
  index('decisions_passage').on(t.passageId),
  index('decisions_demandeur').on(t.demandeurHache),
]);

// Une ligne par commande. `etatDepuis` : première vue de l'état courant (donne immobileJO) ;
// `coliseDepuis` : première vue de la commande colisée, null si elle ne l'est pas (donne ageColisageMinJO).
export const observationsColis = pgTable('observations_colis', {
  commande: text('commande').primaryKey(), // '#15400'
  etat: integer('etat').notNull(),
  colise: boolean('colise').notNull(),
  premiereVue: instant('premiere_vue').notNull(),
  derniereVue: instant('derniere_vue').notNull(),
  etatDepuis: instant('etat_depuis').notNull(),
  coliseDepuis: instant('colise_depuis'),
});

// Écriture avant appel (docs/architecture.md §8). Seul écrivain aujourd'hui : jobs/ticket-essai.ts (type « ticket_test_F1 »,
// une ligne par commande et type) ; le passage ne l'écrit pas (aucune action réelle en ombre ni en brouillon).
// `resultat` null après `creeLe` = intention sans résultat connu : le cas passe en exceptions, il n'est pas rejoué.
export const intentionsAction = pgTable('intentions_action', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  commande: text('commande').notNull(),
  type: text('type').notNull(),
  passageId: integer('passage_id').references(() => passages.id),
  creeLe: instant('cree_le').notNull().defaultNow(),
  resultat: text('resultat'),
  resultatLe: instant('resultat_le'),
}, (t) => [
  unique('intentions_commande_type').on(t.commande, t.type),
]);

// Tables du mode brouillon, écrites par jobs/brouillons.ts (brouillons, tickets_simules), jobs/nettoyer.ts (brouillons) et
// jobs/ticket-essai.ts (tickets_test). Aucun texte client : identifiants, codes, empreintes, dates.
// envoye : brouillon disparu de Gmail et retrouvé envoyé (jobs/nettoyer.ts) ; incident, jamais supprimé, compté jusqu'à son
// acquittement (`detail` 'acquitte', posé par `jobs/nettoyer.ts --acquitter <id>`, statut inchangé).
export const STATUTS_BROUILLON = ['cree', 'variable_manquante', 'erreur', 'supprime', 'envoye'] as const;
export type StatutBrouillon = (typeof STATUTS_BROUILLON)[number];

// Un brouillon Gmail créé (ou tenté) pour une décision. `detail` : code court, jamais de texte client ni de message d'API
// (hors_fil ; deja_absent ; envoi_possible : statut envoye sur un indice, message SENT postérieur à cree_le, retouché ou sans ligne
// de test, à vérifier à la main ; acquitte ; creation_… et creation_verifiee). jobs/nettoyer.ts ne mémorise pas l'id du message
// retenu : il exclut ceux que l'empreinte d'une autre ligne rattache, et ceux déjà retenus pendant le même nettoyage.
// `empreinte` : HMAC-SHA256 à clé du corps du brouillon normalisé (connectors/gmail-brouillons.ts, empreinteTexte ; la clé
// SAV_CLE_HACHAGE n'est jamais en base, un sha256 nu laisserait retrouver le prénom par dictionnaire), écrite avant drafts.create,
// jamais le texte ; preuve de propriété exigée avant drafts.delete. Null si rien n'a été rendu.
// `filGmailCree` : fil où Gmail a rangé le brouillon (threadId rendu par drafts.create), null si inconnu ; diffère de `filId`
// quand `detail` vaut 'hors_fil' : jobs/nettoyer.ts y cherche aussi un envoi.
export const brouillons = pgTable('brouillons', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  decisionId: integer('decision_id').notNull().references(() => decisions.id),
  filId: text('fil_id').notNull().references(() => fils.id),
  messageGmail: text('message_gmail').notNull(),
  codeMessage: text('code_message').$type<CodeMessage>().notNull(),
  modele: text('modele').notNull(),
  brouillonGmailId: text('brouillon_gmail_id').unique('brouillons_gmail_id'), // null sauf statut cree ou supprime
  statut: text('statut').$type<StatutBrouillon>().notNull(),
  detail: text('detail'),
  empreinte: text('empreinte'),
  filGmailCree: text('fil_gmail_cree'),
  creeLe: instant('cree_le').notNull().defaultNow(),
  supprimeLe: instant('supprime_le'),
}, (t) => [
  check('brouillons_statut', sql`${t.statut} in (${liste(STATUTS_BROUILLON)})`),
  check('brouillons_detail_court', sql`char_length(${t.detail}) <= 200`),
  index('brouillons_decision').on(t.decisionId),
]);

// Ticket Futurlog qu'aurait ouvert le service, écrit en mode brouillon (jobs/brouillons.ts) : rien n'est écrit chez Futurlog.
// `modele` null : rendu impossible (variable manquante) ; jobs/rapport.ts re-rend le ticket et en donne la raison.
export const ticketsSimules = pgTable('tickets_simules', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  decisionId: integer('decision_id').notNull().references(() => decisions.id),
  codeAction: text('code_action').$type<CodeAction>().notNull(),
  commande: text('commande').notNull(), // '#15400'
  modele: text('modele'),
  pieces: integer('pieces').notNull().default(0),
  creeLe: instant('cree_le').notNull().defaultNow(),
});

// Tickets Futurlog de test ouverts à la main par jobs/ticket-essai.ts, avec l'accord de Simon ticket par ticket : suivi de la
// demande de fermeture (statut_constate : fermeture_demandee ou reponse_en_echec:<code>).
export const ticketsTest = pgTable('tickets_test', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  ticketFuturlog: text('ticket_futurlog').notNull().unique('tickets_test_ticket'),
  codeAction: text('code_action').$type<CodeAction>().notNull(),
  commande: text('commande').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  reponseEnvoyeeLe: instant('reponse_envoyee_le'),
  statutConstate: text('statut_constate'), // code court
}, (t) => [
  check('tickets_test_statut_court', sql`char_length(${t.statutConstate}) <= 200`),
]);

// --- Écritures réelles (phase 1 : tables et lectures seulement ; aucun écrivain encore, docs/application.md §2) ---
// Écriture avant appel (C16, §6) : la ligne `prevu` est posée avant l'appel, puis passe à son issue. `ambigu` : appel parti sans
// réponse sûre, jamais rejoué. `echec` : refus sûr de l'API, rien n'est parti. `detail` : code court, jamais de texte client.
export const STATUTS_ENVOI = ['prevu', 'envoye', 'ambigu', 'echec'] as const;
export type StatutEnvoi = (typeof STATUTS_ENVOI)[number];

// Un envoi réel d'un modèle client dans un fil Gmail. `messageGmail` : message client auquel on répond ; `messageId` : Message-ID
// RFC choisi par nous avant l'appel (C16) ; `gmailMessageId` : id rendu par Gmail. `empreinte` : HMAC à clé du corps, comme
// brouillons. `demandeurHache` et `commande` (n° retenu, null pour T9 sans n°) : R4 et le doublon 7 jours par (demandeur, commande).
// Une intention par fil et modèle (C16) : un second T6 dans le même fil est refusé par la base.
export const envois = pgTable('envois', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  decisionId: integer('decision_id').notNull().references(() => decisions.id),
  filId: text('fil_id').notNull().references(() => fils.id),
  messageGmail: text('message_gmail').notNull(),
  codeMessage: text('code_message').$type<CodeMessage>().notNull(),
  modele: text('modele').notNull(),
  messageId: text('message_id').notNull().unique('envois_message_id'),
  statut: text('statut').$type<StatutEnvoi>().notNull().default('prevu'),
  detail: text('detail'),
  gmailMessageId: text('gmail_message_id'),
  empreinte: text('empreinte'),
  demandeurHache: text('demandeur_hache'),
  commande: text('commande'), // '#15400'
  creeLe: instant('cree_le').notNull().defaultNow(),
  envoyeLe: instant('envoye_le'),
}, (t) => [
  unique('envois_fil_code').on(t.filId, t.codeMessage),
  check('envois_statut', sql`${t.statut} in (${liste(STATUTS_ENVOI)})`),
  check('envois_detail_court', sql`char_length(${t.detail}) <= 200`),
  index('envois_demandeur').on(t.demandeurHache),
  index('envois_commande').on(t.commande),
]);

export const STATUTS_TICKET = ['prevu', 'cree', 'ambigu', 'echec'] as const;
export type StatutTicket = (typeof STATUTS_TICKET)[number];
export const CODES_TICKET = ['F1', 'F2', 'F3', 'F4', 'F5'] as const satisfies readonly CodeAction[];

// Un ticket Futurlog réel (CreateSupportRequest). Futurlog ne se relit pas : cette table est la source de vérité des tickets
// ouverts (AGENTS.md). `ticketFuturlog` et `logId` : identifiants rendus par Futurlog. Un ticket par commande et code d'action.
export const tickets = pgTable('tickets', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  passageId: integer('passage_id').notNull().references(() => passages.id),
  decisionId: integer('decision_id').notNull().references(() => decisions.id),
  commande: text('commande').notNull(), // '#15400'
  codeAction: text('code_action').$type<CodeAction>().notNull(),
  ticketFuturlog: text('ticket_futurlog'),
  logId: text('log_id'),
  statut: text('statut').$type<StatutTicket>().notNull().default('prevu'),
  detail: text('detail'),
  creeLe: instant('cree_le').notNull().defaultNow(),
  resultatLe: instant('resultat_le'),
}, (t) => [
  unique('tickets_commande_code').on(t.commande, t.codeAction),
  check('tickets_statut', sql`${t.statut} in (${liste(STATUTS_TICKET)})`),
  check('tickets_code_action', sql`${t.codeAction} in (${liste(CODES_TICKET)})`),
  check('tickets_detail_court', sql`char_length(${t.detail}) <= 200`),
]);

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

const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

// Un passage = une exécution planifiée (11 h ou 16 h) ou manuelle. `erreur` : code court, jamais le message brut.
export const passages = pgTable('passages', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  debut: instant('debut').notNull().defaultNow(),
  fin: instant('fin'),
  statut: text('statut').$type<StatutPassage>().notNull().default('en_cours'),
  mode: text('mode').notNull().default('ombre'),
  comptes: jsonb('comptes').$type<Record<string, number>>(),
  erreur: text('erreur'),
}, (t) => [
  check('passages_statut', sql`${t.statut} in (${liste(STATUTS_PASSAGE)})`),
  check('passages_erreur_courte', sql`char_length(${t.erreur}) <= 200`),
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
  vuLe: instant('vu_le').notNull().defaultNow(),
  majLe: instant('maj_le').notNull().defaultNow(),
}, (t) => [
  check('fils_etat', sql`${t.etat} in (${liste(ETATS_FIL)})`),
]);

// Une décision du routeur par (message Gmail, version du routeur) : le rejeu du même message avec la même version
// remplace la ligne au lieu de la dupliquer.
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

// Écriture avant appel (docs/architecture.md §8). Vide en ombre : aucun code ne l'écrit encore.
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

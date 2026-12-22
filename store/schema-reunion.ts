// Tables de la migration 0103 (réunion du 21/12) : factures envoyées à l'expédition (jobs/factures.ts) et notes internes de l'équipe (store/notes-dossiers.ts).
import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { dossiers } from './schema.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });

// `en_cours` : réservée avant l'appel ; `sans_objet` : rien à envoyer (commande à zéro euro, annulée, sans adresse) ; `echec` : jamais rejouée seule.
export type EtatFactureEnvoyee = 'en_cours' | 'envoyee' | 'echec' | 'sans_objet';
export const facturesEnvoyees = pgTable('factures_envoyees', {
  commande: text('commande').primaryKey(),
  etat: text('etat').$type<EtatFactureEnvoyee>().notNull(),
  detail: text('detail'),
  gmailId: text('gmail_id'),
  filId: text('fil_id'), // fil Gmail de la facture : la réponse de la cliente y arrive
  creeLe: instant('cree_le').notNull().defaultNow(),
  majLe: instant('maj_le').notNull().defaultNow(),
}, (t) => [
  check('factures_envoyees_commande', sql`${t.commande} ~ '^#[A-Z0-9-]{1,20}$'`),
  check('factures_envoyees_etat', sql`${t.etat} in ('en_cours', 'envoyee', 'echec', 'sans_objet')`),
  check('factures_envoyees_detail', sql`${t.detail} is null or char_length(${t.detail}) <= 80`),
  index('factures_envoyees_maj').on(t.etat, t.majLe),
  index('factures_envoyees_fil').on(t.filId),
]);

export const notesDossiers = pgTable('notes_dossiers', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  dossierId: integer('dossier_id').notNull().references(() => dossiers.id),
  note: text('contenu').notNull(),
  creePar: text('cree_par').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
}, (t) => [
  check('notes_dossiers_contenu', sql`char_length(btrim(${t.note})) between 1 and 1000`),
  check('notes_dossiers_cree_par', sql`char_length(${t.creePar}) between 1 and 200`),
  index('notes_dossiers_dossier').on(t.dossierId, t.creeLe),
]);

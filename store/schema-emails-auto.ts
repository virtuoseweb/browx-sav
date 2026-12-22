// Tables de la migration 0104 (EMAILS-AUTO-1222) : e-mails automatiques écrits par l'équipe et leurs envois. Aucune adresse ni aucun nom de cliente :
// l'adresse et le prénom sont relus dans Shopify au moment de l'envoi. Un e-mail n'est jamais supprimé, il est retiré (`archive_le`).
import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { EVENEMENTS } from '../core/emails-auto.ts';
import type { Evenement } from '../core/emails-auto.ts';
import { TYPES_DOCUMENT } from '../core/facture.ts';
import type { TypeDocument } from '../core/facture.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

export const emailsAuto = pgTable('emails_auto', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  intitule: text('intitule').notNull(),
  evenement: text('evenement').$type<Evenement>().notNull(),
  delaiJours: integer('delai_jours').notNull().default(0),
  sujet: text('sujet').notNull(),
  contenu: text('contenu').notNull(),
  piece: text('piece').$type<TypeDocument>(),
  actifDepuis: instant('actif_depuis'), // null : coupé ; seul un évènement postérieur déclenche l'e-mail
  archiveLe: instant('archive_le'),
  majPar: text('maj_par').notNull(),
  majLe: instant('maj_le').notNull().defaultNow(),
}, (t) => [
  check('emails_auto_evenement', sql`${t.evenement} in (${liste(EVENEMENTS)})`),
  check('emails_auto_piece', sql`${t.piece} is null or ${t.piece} in (${liste(TYPES_DOCUMENT)})`),
  check('emails_auto_delai', sql`${t.delaiJours} between 0 and 30`),
  check('emails_auto_longueurs', sql`char_length(${t.intitule}) between 1 and 80 and char_length(${t.sujet}) between 1 and 150 and char_length(${t.contenu}) between 1 and 5000 and char_length(${t.majPar}) between 1 and 200`),
  check('emails_auto_archive', sql`${t.archiveLe} is null or ${t.actifDepuis} is null`),
]);

// `en_cours` : réservée avant l'appel ; `sans_objet` : rien à envoyer ; `echec` : jamais rejouée seule (issue peut-être inconnue).
export type EtatEmailAuto = 'en_cours' | 'envoye' | 'echec' | 'sans_objet';
export const emailsAutoEnvois = pgTable('emails_auto_envois', {
  emailId: integer('email_id').notNull().references(() => emailsAuto.id),
  commande: text('commande').notNull(),
  occurrence: text('occurrence').notNull(), // `unique`, ou `r1`, `r2`… (un e-mail par remboursement)
  piece: text('piece').$type<TypeDocument>(),
  etat: text('etat').$type<EtatEmailAuto>().notNull(),
  detail: text('detail'),
  messageId: text('message_id'), // identifiant rendu par le fournisseur (Gmail aujourd'hui)
  filId: text('fil_id'), // fil Gmail : la réponse de la cliente y arrive
  creeLe: instant('cree_le').notNull().defaultNow(),
  majLe: instant('maj_le').notNull().defaultNow(),
}, (t) => [
  primaryKey({ name: 'emails_auto_envois_pk', columns: [t.emailId, t.commande, t.occurrence] }),
  check('emails_auto_envois_commande', sql`${t.commande} ~ '^#[A-Z0-9-]{1,20}$'`),
  check('emails_auto_envois_occurrence', sql`${t.occurrence} ~ '^(unique|r[0-9]{1,3})$'`),
  check('emails_auto_envois_etat', sql`${t.etat} in ('en_cours', 'envoye', 'echec', 'sans_objet')`),
  check('emails_auto_envois_detail', sql`${t.detail} is null or char_length(${t.detail}) <= 80`),
  index('emails_auto_envois_maj').on(t.etat, t.majLe),
  index('emails_auto_envois_fil').on(t.filId),
  index('emails_auto_envois_commande_idx').on(t.commande),
]);

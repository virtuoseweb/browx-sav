// Litiges Futurlog (LITIGES-FUTURLOG-1222, migration 0105 ; règles pures : core/litiges.ts). Une ligne par commande et cause : ce que Futurlog doit à
// Brow.X. Aucune donnée de la cliente (ni nom, ni adresse, ni texte libre) : n° de commande, codes, montants en centimes, n° de ticket, adresses de l'équipe.
import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { CAUSES_LITIGE, ETATS_LITIGE } from '../core/litiges.ts';
import type { CauseLitige, EtatLitige } from '../core/litiges.ts';
import { dossiers } from './schema.ts';

const instant = (nom: string) => timestamp(nom, { withTimezone: true, mode: 'date' });
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));

export const litigesFuturlog = pgTable('litiges_futurlog', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  commande: text('commande').notNull(), // '#15400'
  dossierId: integer('dossier_id').references(() => dossiers.id),
  cause: text('cause').$type<CauseLitige>().notNull(),
  montantCentimes: integer('montant_centimes'),
  etat: text('etat').$type<EtatLitige>().notNull().default('a_reclamer'),
  montantRegleCentimes: integer('montant_regle_centimes'),
  ticketFuturlog: text('ticket_futurlog'),
  creePar: text('cree_par').notNull(),
  creeLe: instant('cree_le').notNull().defaultNow(),
  majPar: text('maj_par').notNull(),
  majLe: instant('maj_le').notNull().defaultNow(),
  reclameLe: instant('reclame_le'),
  closLe: instant('clos_le'),
}, (t) => [
  uniqueIndex('litiges_futurlog_commande_cause').on(t.commande, t.cause),
  index('litiges_futurlog_dossier').on(t.dossierId),
  check('litiges_futurlog_commande', sql`${t.commande} ~ '^#[A-Z0-9-]{1,20}$'`),
  check('litiges_futurlog_cause', sql`${t.cause} in (${liste(CAUSES_LITIGE)})`),
  check('litiges_futurlog_etat', sql`${t.etat} in (${liste(ETATS_LITIGE)})`),
  check('litiges_futurlog_montant', sql`${t.montantCentimes} is null or ${t.montantCentimes} > 0`),
  check('litiges_futurlog_montant_regle', sql`${t.montantRegleCentimes} is null or (${t.montantRegleCentimes} >= 0 and ${t.etat} = 'regle')`),
  check('litiges_futurlog_ticket', sql`${t.ticketFuturlog} is null or ${t.ticketFuturlog} ~ '^[0-9]{1,12}$'`),
  check('litiges_futurlog_auteurs', sql`char_length(${t.creePar}) between 1 and 200 and char_length(${t.majPar}) between 1 and 200`),
]);

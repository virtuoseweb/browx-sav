// Fils Gmail gardés en base, en clair (migration 0082, store/fils-gardes.ts). Fichier à part de store/schema.ts : ni le routeur ni un envoi ne lisent
// cette table (store/schema.ts entre dans la version du routeur, celui-ci non).
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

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

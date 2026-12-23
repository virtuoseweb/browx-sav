// Fil Futurlog reconstitué (FIL-FUTURLOG-1218, migration 0094) : messages publics des tickets lus au portail par le relevé du passage, et lecture du fil
// d'un dossier pour l'application. Texte non fiable : le routeur ne lit pas ce module.
// Depuis SUITE-PORTAIL-1223 (Simon : « répondre quand on a une réponse »), le passage lit cette table pour écrire une suite à la cliente (store/redaction-envoi.ts ticketsASuivre,
// core/suite-portail.ts) : trié en code, jamais recopié, jugé avant l'envoi.
import { and, asc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { messagesPortail, ticketsManuels } from './schema-fils.ts';
import { ticketsPortail } from './schema.ts';

// Message public lu au portail (connectors/futurlog-portail.ts MessagePortail, recopié : seul jobs/portail-futurlog.ts importe le connecteur).
export interface MessagePortailLu { id: string; le: Date; auteur: 'futurlog' | 'marchand'; texte: string; pieces: number }

// Upsert par (ticket, message) : un message relu remplace son texte (une correction chez Futurlog), jamais un autre message. Rend le nombre écrit.
export async function garderMessagesPortail(db: Pick<Db, 'insert'>, ticket: string, echanges: readonly MessagePortailLu[]): Promise<number> {
  if (echanges.length === 0) return 0;
  await db.insert(messagesPortail).values(echanges.map((m) => ({ ticketFuturlog: ticket, messageId: m.id, le: m.le, auteur: m.auteur, texte: m.texte, pieces: m.pieces })))
    .onConflictDoUpdate({
      target: [messagesPortail.ticketFuturlog, messagesPortail.messageId],
      set: { le: sql`excluded.le`, auteur: sql`excluded.auteur`, texte: sql`excluded.texte`, pieces: sql`excluded.pieces`, luLe: sql`now()` },
    });
  return echanges.length;
}

// Tickets rattachés à un dossier qui ont un message public lu (dernier_message_le) mais aucun gardé ici : à relire en priorité (rattrapage des tickets relevés avant 0094).
export async function ticketsARattraper(db: Pick<Db, 'select'>): Promise<Set<string>> {
  const lignes = await db.select({ ticket: ticketsPortail.ticketFuturlog }).from(ticketsPortail)
    .where(and(isNotNull(ticketsPortail.dossierId), isNotNull(ticketsPortail.dernierMessageLe),
      sql`not exists (select 1 from ${messagesPortail} where ${messagesPortail.ticketFuturlog} = ${ticketsPortail.ticketFuturlog})`));
  return new Set(lignes.map((l) => l.ticket));
}

export interface TicketDuDossier {
  ticket: string;
  statut: string;
  commande: string | null;
  creeLe: Date;
  majLe: Date;
  releveLe: Date;
  messagesChezFuturlog: number;
  messages: { id: string; le: Date; auteur: 'futurlog' | 'marchand'; texte: string; pieces: number }[];
}

// Tickets Futurlog d'un dossier : rattachés par le relevé, ou portant une de ses commandes, ou visés par un message écrit depuis le dossier ; leurs messages
// du plus ancien au plus récent. Tickets du plus récent au plus ancien.
export async function ticketsDuDossier(db: Pick<Db, 'select' | 'selectDistinct'>, dossierId: number, commandes: readonly string[]): Promise<TicketDuDossier[]> {
  const cibles = await db.selectDistinct({ t: ticketsManuels.ticketFuturlog }).from(ticketsManuels)
    .where(and(eq(ticketsManuels.dossierId, dossierId), isNotNull(ticketsManuels.ticketFuturlog)));
  const numeros = cibles.map((c) => c.t!).filter((t) => /^\d{1,12}$/.test(t));
  const conditions = [eq(ticketsPortail.dossierId, dossierId)];
  if (commandes.length > 0) conditions.push(inArray(ticketsPortail.commande, [...commandes]));
  if (numeros.length > 0) conditions.push(inArray(ticketsPortail.ticketFuturlog, numeros));
  const tickets = await db.select().from(ticketsPortail).where(or(...conditions)).orderBy(sql`${ticketsPortail.creeLe} desc`).limit(20);
  if (tickets.length === 0) return [];
  const messages = await db.select().from(messagesPortail)
    .where(inArray(messagesPortail.ticketFuturlog, tickets.map((t) => t.ticketFuturlog))).orderBy(asc(messagesPortail.le), asc(messagesPortail.messageId));
  return tickets.map((t) => ({
    ticket: t.ticketFuturlog, statut: t.statut, commande: t.commande, creeLe: t.creeLe, majLe: t.majLe, releveLe: t.releveLe, messagesChezFuturlog: t.messages,
    messages: messages.filter((m) => m.ticketFuturlog === t.ticketFuturlog)
      .map((m) => ({ id: m.messageId, le: m.le, auteur: m.auteur, texte: m.texte, pieces: m.pieces })),
  }));
}

// RENVOI-FUTURLOG-1219 : messages publics de tous les tickets du portail rattachés à une commande (`#15432`), du plus ancien au plus récent. Lus par la seule
// préparation SIMULÉE d'un renvoi (jobs/ombre-humain.ts, core/renvoi-futurlog.ts) : jamais par le routeur ni par un envoi.
export async function messagesFuturlogDeLaCommande(db: Pick<Db, 'select'>, commande: string): Promise<{ le: Date; auteur: 'futurlog' | 'marchand'; texte: string }[]> {
  return db.select({ le: messagesPortail.le, auteur: messagesPortail.auteur, texte: messagesPortail.texte }).from(messagesPortail)
    .innerJoin(ticketsPortail, eq(ticketsPortail.ticketFuturlog, messagesPortail.ticketFuturlog))
    .where(eq(ticketsPortail.commande, commande)).orderBy(asc(messagesPortail.le));
}

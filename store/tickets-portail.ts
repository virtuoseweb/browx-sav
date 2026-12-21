// États des tickets Futurlog relevés au portail MyFuturLog (migration 0061, jobs/portail-futurlog.ts). Écriture idempotente par n° de ticket ;
// rattachement au dossier par le n° déjà connu dans `tickets.ticket_futurlog` (store/enquetes.ts dossierDuTicketFuturlog, la règle des e-mails
// Futurlog), sinon par la commande liée quand un seul dossier ouvert la porte. Un ticket sans dossier reste relevé, non rattaché. Aucun texte libre.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { requeteAlerteRecente, requeteEcrireAlerte } from './db.ts';
import type { Db } from './db.ts';
import { closEnSql } from './dossiers.ts';
import { dossierDuTicketFuturlog } from './enquetes.ts';
import { dossiers, tickets, ticketsPortail } from './schema.ts';
import type { AUTEURS_TICKET_PORTAIL, STATUTS_TICKET_PORTAIL } from './schema.ts';

export interface TicketReleve {
  ticket: string;
  statut: (typeof STATUTS_TICKET_PORTAIL)[number];
  statutBrut: string;
  commande: string | null;
  creeLe: Date;
  majLe: Date;
  messages: number;
}
export interface DernierMessageReleve {
  le: Date;
  auteur: (typeof AUTEURS_TICKET_PORTAIL)[number];
  empreinte: string;
}
export interface Rattachement {
  dossierId: number | null;
  ticketId: number | null;
}

// UpdatedAt du dernier détail lu, par n° : un ticket absent, jamais lu en détail, ou dont la liste porte une autre date, est à relire.
export async function detailsLus(db: Pick<Db, 'select'>, numeros: string[]): Promise<Map<string, Date | null>> {
  if (numeros.length === 0) return new Map();
  const lignes = await db.select({ ticket: ticketsPortail.ticketFuturlog, detailMajLe: ticketsPortail.detailMajLe }).from(ticketsPortail)
    .where(inArray(ticketsPortail.ticketFuturlog, numeros));
  return new Map(lignes.map((l) => [l.ticket, l.detailMajLe]));
}

// Relevé de la réunion du 21/12 (« Tout actualiser » : 13 minutes, les deux tiers chez Futurlog) : la liste du portail rend ~600 tickets à chaque
// passage, écrits un par un (rattachement relu, upsert : quatre requêtes chacun). Un ticket déjà rattaché, au détail à jour, dont la liste
// redonne la même date de mise à jour, le même statut et le même nombre de messages, n'a rien de neuf : rendu ici, il n'est que daté du relevé
// (marquerReleves, une requête pour tous). Un ticket lié au n° d'un ticket du service mais sans `ticket_id` reste écrit un par un (rattachement à faire).
export async function relevesStables(db: Pick<Db, 'select'>, numeros: string[]): Promise<Map<string, { majLe: Date; statut: string; messages: number }>> {
  if (numeros.length === 0) return new Map();
  const lignes = await db.select({ ticket: ticketsPortail.ticketFuturlog, majLe: ticketsPortail.majLe, statut: ticketsPortail.statut, messages: ticketsPortail.messages })
    .from(ticketsPortail)
    .where(and(inArray(ticketsPortail.ticketFuturlog, numeros), sql`${ticketsPortail.dossierId} is not null`, sql`${ticketsPortail.detailMajLe} = ${ticketsPortail.majLe}`,
      sql`(${ticketsPortail.ticketId} is not null or not exists (select 1 from "tickets" "ts" where "ts"."ticket_futurlog" = ${ticketsPortail.ticketFuturlog}))`));
  return new Map(lignes.map((l) => [l.ticket, { majLe: l.majLe, statut: l.statut, messages: l.messages }]));
}

export async function marquerReleves(db: Pick<Db, 'update'>, numeros: string[], releveLe: Date): Promise<void> {
  if (numeros.length === 0) return;
  await db.update(ticketsPortail).set({ releveLe }).where(inArray(ticketsPortail.ticketFuturlog, numeros));
}

export async function rattachementDuTicket(db: Pick<Db, 'select' | 'selectDistinct'>, t: Pick<TicketReleve, 'ticket' | 'commande'>, maintenant: Date): Promise<Rattachement> {
  const parTicket = await dossierDuTicketFuturlog(db, t.ticket);
  if (typeof parTicket === 'number') {
    const [l] = await db.select({ id: tickets.id }).from(tickets)
      .where(and(eq(tickets.ticketFuturlog, t.ticket), eq(tickets.dossierId, parTicket))).orderBy(desc(tickets.id)).limit(1);
    return { dossierId: parTicket, ticketId: l?.id ?? null };
  }
  // Deux dossiers pour un même n° : aucun rattachement deviné, ni par la commande.
  if (parTicket === 'ticket_ambigu' || t.commande === null) return { dossierId: null, ticketId: null };
  const ouverts = await db.select({ id: dossiers.id }).from(dossiers).where(and(eq(dossiers.commande, t.commande), sql`not ${closEnSql(maintenant)}`)).limit(2);
  return { dossierId: ouverts.length === 1 ? ouverts[0]!.id : null, ticketId: null };
}

// Upsert par n°. `dernier` absent (undefined) : seule la liste est écrite, le détail gardé reste (ticket reporté : `detail_maj_le` ancien, relu au
// passage suivant) ; présent (null compris : aucun message public) : le détail est écrit et daté de l'UpdatedAt lu. Un rattachement déjà connu n'est
// jamais effacé par un relevé qui n'en trouve pas (dossier clos depuis, par exemple).
export function requeteEcrireReleve(db: Pick<Db, 'insert'>, t: TicketReleve, dernier: DernierMessageReleve | null | undefined, r: Rattachement, releveLe: Date) {
  const liste = {
    statut: t.statut, statutBrut: t.statutBrut, commande: t.commande, creeLe: t.creeLe, majLe: t.majLe, messages: t.messages, releveLe,
  };
  const detail = dernier === undefined ? {} : {
    detailMajLe: t.majLe, dernierMessageLe: dernier?.le ?? null, dernierAuteur: dernier?.auteur ?? null, dernierMessageEmpreinte: dernier?.empreinte ?? null,
  };
  return db.insert(ticketsPortail).values({ ticketFuturlog: t.ticket, ...liste, ...detail, dossierId: r.dossierId, ticketId: r.ticketId }).onConflictDoUpdate({
    target: ticketsPortail.ticketFuturlog,
    set: {
      ...liste, ...detail,
      dossierId: sql`coalesce(excluded.dossier_id, ${ticketsPortail.dossierId})`, ticketId: sql`coalesce(excluded.ticket_id, ${ticketsPortail.ticketId})`,
    },
  });
}

// Panne du relevé : une alerte interne, au plus une par code et par jour (requeteAlerteRecente, la règle des autres alertes : un portail en panne ne
// fait pas un e-mail d'alerte à chaque passage). L'acquittement est un état de vue qu'aucun job ne lit. Détail : le code seul. Rend vrai si une ligne
// est écrite.
export async function alerterPortail(db: Db, code: string, maintenant: Date): Promise<boolean> {
  const a = { type: 'portail_futurlog_en_echec', flux: null, detail: `portail_futurlog ${code}` } as const;
  if ((await requeteAlerteRecente(db, a, new Date(maintenant.getTime() - 24 * 3600_000))).length > 0) return false;
  await requeteEcrireAlerte(db, a);
  return true;
}

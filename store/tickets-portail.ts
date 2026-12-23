// États des tickets Futurlog relevés au portail MyFuturLog (migration 0061, jobs/portail-futurlog.ts). Écriture idempotente par n° de ticket ;
// rattachement au dossier par le n° déjà connu dans `tickets.ticket_futurlog` (store/enquetes.ts dossierDuTicketFuturlog, la règle des e-mails
// Futurlog), sinon par la commande liée quand un seul dossier ouvert la porte. Un ticket sans dossier reste relevé, non rattaché. Aucun texte libre.
import { and, desc, inArray, isNotNull, sql } from 'drizzle-orm';
import { requeteAlerteRecente, requeteEcrireAlerte } from './db.ts';
import type { Db } from './db.ts';
import { closEnSql } from './dossiers.ts';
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

// ACTUALISATION-1223 : rattachement de tous les tickets d'un relevé en deux lectures, au lieu de deux ou trois par ticket. Même règle pour un ticket que pour mille
// (rattachementDuTicket passe par ici) : le dossier du n° déjà connu (deux dossiers pour un même n° : aucun rattachement deviné, ni par la commande), sinon le seul
// dossier ouvert qui porte la commande.
export async function rattachementsDesTickets(db: Pick<Db, 'select'>, lot: readonly Pick<TicketReleve, 'ticket' | 'commande'>[], maintenant: Date): Promise<Map<string, Rattachement>> {
  if (lot.length === 0) return new Map();
  const connus = new Map<string, { dossierId: number; ticketId: number }[]>();
  for (const l of await db.select({ id: tickets.id, ticket: tickets.ticketFuturlog, dossierId: tickets.dossierId }).from(tickets)
    .where(and(inArray(tickets.ticketFuturlog, lot.map((t) => t.ticket)), isNotNull(tickets.dossierId))).orderBy(desc(tickets.id))) {
    connus.set(l.ticket!, [...(connus.get(l.ticket!) ?? []), { dossierId: l.dossierId!, ticketId: l.id }]);
  }
  const commandes = [...new Set(lot.flatMap((t) => (t.commande === null || connus.has(t.ticket) ? [] : [t.commande])))];
  const ouverts = new Map<string, number[]>();
  if (commandes.length > 0) {
    for (const l of await db.select({ id: dossiers.id, commande: dossiers.commande }).from(dossiers).where(and(inArray(dossiers.commande, commandes), sql`not ${closEnSql(maintenant)}`))) {
      ouverts.set(l.commande!, [...(ouverts.get(l.commande!) ?? []), l.id]);
    }
  }
  return new Map(lot.map((t): [string, Rattachement] => {
    const c = connus.get(t.ticket);
    if (c !== undefined) return [t.ticket, new Set(c.map((x) => x.dossierId)).size === 1 ? c[0]! : { dossierId: null, ticketId: null }]; // le plus récent d'abord
    const o = t.commande === null ? [] : ouverts.get(t.commande) ?? [];
    return [t.ticket, { dossierId: o.length === 1 ? o[0]! : null, ticketId: null }];
  }));
}
export async function rattachementDuTicket(db: Pick<Db, 'select'>, t: Pick<TicketReleve, 'ticket' | 'commande'>, maintenant: Date): Promise<Rattachement> {
  return (await rattachementsDesTickets(db, [t], maintenant)).get(t.ticket)!;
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

// Liste seule de plusieurs tickets en une écriture (même effet que requeteEcrireReleve sans `dernier`) : le détail gardé et un rattachement connu restent. Un n°
// rendu deux fois par la liste (page décalée pendant la lecture) n'est écrit qu'une fois, dans sa version la plus récente : Postgres refuse deux fois la même ligne.
export async function ecrireListe(db: Pick<Db, 'insert'>, lot: readonly TicketReleve[], r: ReadonlyMap<string, Rattachement>, releveLe: Date): Promise<void> {
  const uniques = new Map<string, TicketReleve>();
  for (const t of lot) if (!((uniques.get(t.ticket)?.majLe.getTime() ?? 0) > t.majLe.getTime())) uniques.set(t.ticket, t);
  if (uniques.size === 0) return;
  await db.insert(ticketsPortail).values([...uniques.values()].map((t) => ({
    ticketFuturlog: t.ticket, statut: t.statut, statutBrut: t.statutBrut, commande: t.commande, creeLe: t.creeLe, majLe: t.majLe, messages: t.messages, releveLe,
    dossierId: r.get(t.ticket)?.dossierId ?? null, ticketId: r.get(t.ticket)?.ticketId ?? null,
  }))).onConflictDoUpdate({
    target: ticketsPortail.ticketFuturlog,
    set: {
      statut: sql`excluded.statut`, statutBrut: sql`excluded.statut_brut`, commande: sql`excluded.commande`, creeLe: sql`excluded.cree_le`, majLe: sql`excluded.maj_le`,
      messages: sql`excluded.messages`, releveLe: sql`excluded.releve_le`,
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

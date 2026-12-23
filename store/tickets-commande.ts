// COLIS-IMMOBILE-1223 (Brow.X, 2026-12-23 : « Créer automatiquement un ticket auprès de Futurlog afin de localiser le colis ») : une réclamation F1 ne s'ouvre
// que si AUCUN ticket ne porte déjà la commande, ceux que l'équipe a ouverts dans MyFuturLog ou depuis un dossier compris (production, 2026-12-23 : une seule
// ligne dans `tickets`, plus de 60 tickets en cours au portail). Lecture seule, relue par le routeur (jobs/passage.ts) puis juste avant l'appel (jobs/actions.ts).
import { and, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { TicketsCommande } from '../core/route/types.ts';
import { requeteParametre } from './db.ts';
import type { Db } from './db.ts';
import { ticketsManuels } from './schema-fils.ts';
import { ticketsPortail } from './schema.ts';

// Dernière liste du portail lue et écrite en entier (jobs/portail-futurlog.ts) : fait foi une heure (elle est lue au début du passage, qui dure moins de 30 minutes ;
// « Actualiser » la relit). Une panne de la liste ne la date pas : aucune réclamation ne s'ouvre sans savoir si l'équipe en a déjà une.
export const RELEVE_FRAIS_MS = 3600_000;
export const CLE_LISTE_PORTAIL = 'portail_futurlog_liste_le';
export async function listePortailLue(db: Pick<Db, 'select'>): Promise<Date | null> {
  const v = (await requeteParametre(db, CLE_LISTE_PORTAIL))[0]?.valeur;
  const d = v === undefined ? null : new Date(v);
  return d === null || Number.isNaN(d.getTime()) ? null : d;
}
// Un ticket résolu depuis moins de 7 jours : Futurlog vient de répondre, un second ticket sur la même commande se décide par une personne.
export const RESOLU_RECENT_MS = 7 * 24 * 3600_000;

export async function ticketsDesCommandes(db: Pick<Db, 'select' | 'execute'>, commandes: readonly string[], maintenant: Date): Promise<Record<string, TicketsCommande>> {
  const numeros = [...new Set(commandes)];
  if (numeros.length === 0) return {};
  const depuis = new Date(maintenant.getTime() - RESOLU_RECENT_MS);
  const [connus] = await db.select({ n: sql<number>`count(*)::int` }).from(ticketsPortail);
  const lue = await listePortailLue(db);
  // RENVOI-SUIVI-1223 : un ticket sur le renvoi `#19387BIS` porte la commande `#19387`.
  const base = sql<string>`regexp_replace(${ticketsPortail.commande}, 'BIS[BIS0-9]*$', '', 'i')`;
  const portail: { commande: string | null; statut: string; majLe: Date }[] = await db.select({ commande: base, statut: ticketsPortail.statut, majLe: ticketsPortail.majLe }).from(ticketsPortail)
    .where(inArray(base, numeros));
  // Nouveaux tickets écrits depuis l'application : le portail ne les montre qu'au relevé suivant. Une issue inconnue (`ambigu`) compte comme un ticket.
  const ecrits = await db.select({ commande: ticketsManuels.commande }).from(ticketsManuels)
    .where(and(inArray(ticketsManuels.commande, numeros), isNull(ticketsManuels.ticketCible), ne(ticketsManuels.statut, 'annule'), ne(ticketsManuels.statut, 'echec'),
      sql`${ticketsManuels.creeLe} > ${depuis.toISOString()}::timestamptz`));
  // Un ticket sans commande unique (titre sans numéro, deux commandes liées) : la commande citée dans ses messages compte aussi (relecture du 2026-12-23).
  const cites = await db.execute(sql`select distinct n.numero as commande, p.statut as statut, p.maj_le as "majLe" from ${ticketsPortail} p
    join messages_portail m on m.ticket_futurlog = p.ticket_futurlog join unnest(${sql.param(numeros)}::text[]) as n(numero) on m.texte ~* ('(^|[^0-9])' || ltrim(n.numero, '#') || '(bis[0-9]?)*($|[^0-9a-z])')
    where p.commande is null`) as unknown as { commande: string; statut: string; majLe: string | Date }[];
  portail.push(...cites.map((c) => ({ commande: c.commande, statut: c.statut, majLe: new Date(c.majLe) })));
  // Un ticket ouvert dont ni le titre ni les messages ne disent encore la commande (détail pas encore lu) peut porter n'importe laquelle.
  const [muets] = await db.select({ n: sql<number>`count(*)::int` }).from(ticketsPortail)
    .where(and(isNull(ticketsPortail.commande), isNull(ticketsPortail.detailMajLe), ne(ticketsPortail.statut, 'resolu')));
  // Table vide et aucune liste lue : aucun relevé n'a jamais eu lieu (installation neuve, portail non branché), rien à attendre de lui.
  const perime = lue === null ? (connus?.n ?? 0) > 0 : maintenant.getTime() - lue.getTime() > RELEVE_FRAIS_MS;
  const r: Record<string, TicketsCommande> = {};
  for (const n of numeros) {
    const siens = portail.filter((t) => t.commande === n);
    if (siens.some((t) => t.statut !== 'resolu') || ecrits.some((t) => t.commande === n)) r[n] = 'ouvert';
    else if (siens.some((t) => t.majLe.getTime() > depuis.getTime())) r[n] = 'recent';
    else r[n] = perime || (muets?.n ?? 0) > 0 ? 'inconnu' : siens.length > 0 ? 'ancien' : 'aucun';
  }
  return r;
}

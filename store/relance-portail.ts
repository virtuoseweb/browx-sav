// RELANCE-PORTAIL-1225 (core/relance-portail.ts) : lecture des tickets ouverts du relevé MyFuturLog et écriture de la relance dans `tickets_manuels` (un appel, jamais rejoué :
// jobs/tickets-manuels.ts). Sans dossier (`dossier_id` null) : une relance n'est pas une suite donnée à la cliente, elle ne doit pas sortir la demande de « À confirmer ».
import { sql } from 'drizzle-orm';
import { AUTEUR_RELANCE, texteRelancePortail } from '../core/relance-portail.ts';
import type { TicketEnAttente } from '../core/relance-portail.ts';
import type { Db } from './db.ts';
import { ticketsManuels } from './schema-fils.ts';

// `depuis` : début du passage. Une ligne non relevée à ce passage, ou dont le détail est en retard, n'est pas lue : on ne relance pas sans savoir.
export async function ticketsEnAttente(db: Pick<Db, 'execute'>, depuis: Date): Promise<TicketEnAttente[]> {
  const l = await db.execute(sql`select p.ticket_futurlog as ticket, p.commande, p.statut, p.dernier_message_le as "dernierLe", p.dernier_auteur as "dernierAuteur",
      (select m.texte from messages_portail m where m.ticket_futurlog = p.ticket_futurlog order by m.le desc, m.message_id desc limit 1) as "dernierTexte",
      (select max(coalesce(t.envoye_le, t.cree_le)) from tickets_manuels t where coalesce(t.ticket_cible, t.ticket_futurlog) = p.ticket_futurlog and t.statut <> 'annule') as "notreDernierLe",
      exists (select 1 from tickets_manuels t where t.ticket_cible = p.ticket_futurlog and t.statut in ('planifie', 'en_cours')) as "enAttente",
      (select count(*)::int from tickets_manuels t where t.ticket_cible = p.ticket_futurlog and t.auteur = ${AUTEUR_RELANCE} and t.statut in ('envoye', 'ambigu')
        and t.cree_le > coalesce((select max(m.le) from messages_portail m where m.ticket_futurlog = p.ticket_futurlog and m.auteur = 'futurlog'), '-infinity'::timestamptz)) as relances,
      exists (select 1 from tickets s where s.ticket_futurlog = p.ticket_futurlog and s.statut = 'cree') as "suiviParLeService"
    from tickets_portail p
    where p.statut in ('en_cours', 'attente_futurlog') and p.dernier_message_le is not null and p.dernier_auteur in ('futurlog', 'marchand')
      and p.releve_le >= ${depuis.toISOString()}::timestamptz and p.detail_maj_le = p.maj_le
    order by p.dernier_message_le`);
  const date = (v: unknown): Date => new Date(v as string);
  return (l as unknown as Record<string, unknown>[]).map((r) => ({
    ticket: r.ticket as string, commande: (r.commande as string | null) ?? null, statut: r.statut as string, dernierLe: date(r.dernierLe), dernierAuteur: r.dernierAuteur as 'futurlog' | 'marchand',
    dernierTexte: (r.dernierTexte as string | null) ?? null, notreDernierLe: r.notreDernierLe === null ? null : date(r.notreDernierLe), enAttente: r.enAttente === true, relances: Number(r.relances),
    suiviParLeService: r.suiviParLeService === true,
  }));
}

// Verrou par ticket : deux passages ne relancent jamais deux fois. Rend faux si un message attend déjà.
export async function demanderRelancePortail(db: Pick<Db, 'transaction'>, t: Pick<TicketEnAttente, 'ticket' | 'commande' | 'dernierLe'>): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:relance-portail:${t.ticket}`}))`);
    const deja = await tx.execute(sql`select 1 from tickets_manuels where ticket_cible = ${t.ticket} and (statut in ('planifie', 'en_cours') or (statut <> 'annule' and cree_le > now() - interval '20 hours')) limit 1`);
    if ((deja as unknown as unknown[]).length > 0) return false;
    await tx.insert(ticketsManuels).values({ dossierId: null, auteur: AUTEUR_RELANCE, ticketCible: t.ticket, commande: null, sujet: null, texte: texteRelancePortail(t) });
    return true;
  });
}

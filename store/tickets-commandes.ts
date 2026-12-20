// Ticket Futurlog demandé depuis la liste « Commandes non expédiées » (COMMANDES-NON-EXPEDIEES-1219), sans dossier : même table, même passage `manuels`, même
// porte (`envoi_manuel_actif`) que les messages écrits depuis une demande (store/tickets-manuels.ts). Cette fonction n'écrit que l'intention (`planifie`) ;
// rien ne part sans le clic d'une personne, et jamais un second ticket pour la même commande : refus si un ticket du service ou de l'équipe existe déjà
// (commandesAvecTicket), et l'index unique de la migration 0099 tient la même règle contre un double clic simultané.
import { commandesAvecTicket } from './commandes-non-expediees.ts';
import type { Db } from './db.ts';
import { controlerDemande } from './tickets-manuels.ts';
import type { RefusTicketManuel } from './tickets-manuels.ts';
import { ticketsManuels } from './schema-fils.ts';

export interface DemandeTicketCommande { auteur: string; texte: string; commande: string; sujet: string }

const violationUnique = (e: unknown): boolean => {
  for (let x: unknown = e, i = 0; x instanceof Error && i < 5; x = x.cause, i++) if ((x as { code?: unknown }).code === '23505') return true;
  return false;
};

export async function demanderTicketCommande(db: Pick<Db, 'select' | 'insert'>, d: DemandeTicketCommande): Promise<{ ok: true; id: number } | { ok: false; code: RefusTicketManuel }> {
  const c = controlerDemande({ dossierId: 0, auteur: d.auteur, texte: d.texte, commande: d.commande, sujet: d.sujet });
  if (!c.ok) return c;
  if ((await commandesAvecTicket(db, [d.commande])).has(d.commande)) return { ok: false, code: 'deja_planifie' };
  try {
    const [l] = await db.insert(ticketsManuels).values({
      dossierId: null, auteur: d.auteur.slice(0, 200), texte: c.texte, ticketCible: null, commande: d.commande, sujet: c.sujet,
    }).returning({ id: ticketsManuels.id });
    return { ok: true, id: l!.id };
  } catch (e) {
    if (violationUnique(e)) return { ok: false, code: 'deja_planifie' };
    throw e;
  }
}

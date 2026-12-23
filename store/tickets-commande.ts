// COLIS-IMMOBILE-1223 (Brow.X, 2026-12-23 : « Créer automatiquement un ticket auprès de Futurlog afin de localiser le colis ») : une réclamation F1 ne s'ouvre
// que si AUCUN ticket ne porte déjà la commande, ceux que l'équipe a ouverts dans MyFuturLog ou depuis un dossier compris (production, 2026-12-23 : une seule
// ligne dans `tickets`, plus de 60 tickets en cours au portail). Lecture seule, relue par le routeur (jobs/passage.ts) puis juste avant l'appel (jobs/actions.ts).
import { and, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { TicketsCommande } from '../core/route/types.ts';
import type { Db } from './db.ts';
import { ticketsManuels } from './schema-fils.ts';
import { ticketsPortail } from './schema.ts';

// Relevé du portail : fait foi 3 heures (un passage dure moins de 30 minutes ; « Actualiser » relève les derniers tickets avant de décider).
export const RELEVE_FRAIS_MS = 3 * 3600_000;
// Un ticket résolu depuis moins de 7 jours : Futurlog vient de répondre, un second ticket sur la même commande se décide par une personne.
export const RESOLU_RECENT_MS = 7 * 24 * 3600_000;

export async function ticketsDesCommandes(db: Pick<Db, 'select'>, commandes: readonly string[], maintenant: Date): Promise<Record<string, TicketsCommande>> {
  const numeros = [...new Set(commandes)];
  if (numeros.length === 0) return {};
  const depuis = new Date(maintenant.getTime() - RESOLU_RECENT_MS);
  const [releve] = await db.select({ dernier: sql<string | null>`max(${ticketsPortail.releveLe})` }).from(ticketsPortail);
  const portail = await db.select({ commande: ticketsPortail.commande, statut: ticketsPortail.statut, majLe: ticketsPortail.majLe }).from(ticketsPortail)
    .where(inArray(ticketsPortail.commande, numeros));
  // Nouveaux tickets écrits depuis l'application : le portail ne les montre qu'au relevé suivant. Une issue inconnue (`ambigu`) compte comme un ticket.
  const ecrits = await db.select({ commande: ticketsManuels.commande }).from(ticketsManuels)
    .where(and(inArray(ticketsManuels.commande, numeros), isNull(ticketsManuels.ticketCible), ne(ticketsManuels.statut, 'annule'), ne(ticketsManuels.statut, 'echec'),
      sql`${ticketsManuels.creeLe} > ${depuis.toISOString()}::timestamptz`));
  // Table vide : aucun relevé n'a jamais eu lieu (installation neuve, portail non branché), rien à attendre de lui.
  const dernier = releve?.dernier == null ? null : new Date(releve.dernier).getTime();
  const perime = dernier !== null && maintenant.getTime() - dernier > RELEVE_FRAIS_MS;
  const r: Record<string, TicketsCommande> = {};
  for (const n of numeros) {
    const siens = portail.filter((t) => t.commande === n);
    if (siens.some((t) => t.statut !== 'resolu') || ecrits.some((t) => t.commande === n)) r[n] = 'ouvert';
    else if (siens.some((t) => t.majLe.getTime() > depuis.getTime())) r[n] = 'recent';
    else r[n] = perime ? 'inconnu' : 'aucun';
  }
  return r;
}

// TICKET-SERVICE-1225 (core/ticket-service.ts) : le service ouvre-t-il ce ticket sans clic ? Réglages relus au moment de rédiger, aucun nouveau réglage :
//  - `colis` : comme F1, le flux 1 en envoi, disjoncteur fermé (reglagesOuverts) ;
//  - `preuve` : comme F2, le flux 3 en envoi, disjoncteur fermé ;
//  - `relais` : de même (Simon, 2026-12-25 : « il faut que tu fasses les tickets sans avoir besoin d'accord ») ; `geste_adresse` posé sur « coupé » l'arrête.
// Dans les deux cas, les messages à Futurlog doivent être ouverts (reglagesEnvoiManuel) et aucun ticket ne porte la commande.
import { CLES_GESTES } from '../core/gestes-positions.ts';
import type { TicketService } from '../core/ticket-service.ts';
import { reglagesAvantEcriture, reglagesEnvoiManuel, reglagesOuverts, requeteParametre } from './db.ts';
import type { Db } from './db.ts';
import { ticketsDesCommandes } from './tickets-commande.ts';

export async function ticketServicePermis(db: Db, t: TicketService, maintenant: Date): Promise<'permis' | 'reglage' | 'ticket_existant'> {
  const manuel = await reglagesEnvoiManuel(db);
  const flux = await reglagesAvantEcriture(db, t.motif === 'preuve' ? 'flux_3' : 'flux_1');
  if (manuel.arret || !manuel.actif || !reglagesOuverts(flux)) return 'reglage';
  if (t.motif === 'relais' && (await requeteParametre(db, CLES_GESTES.adresse))[0]?.valeur === 'coupe') return 'reglage';
  const etat = (await ticketsDesCommandes(db, [t.commande], maintenant))[t.commande];
  return etat === 'aucun' || etat === 'ancien' ? 'permis' : 'ticket_existant';
}

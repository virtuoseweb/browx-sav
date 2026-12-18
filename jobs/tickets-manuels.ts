// Envoi des messages écrits à Futurlog par l'équipe depuis le dossier (FIL-FUTURLOG-1218) : appelé par le passage (`manuels`, lancé au clic, puis chaque
// passage planifié), jamais par l'application. Porte : celle des envois de l'équipe (interrupteur et `envoi_manuel_actif`, store/db.ts reglagesEnvoiManuel),
// relue juste avant ; fermée, les lignes restent `planifie`. Un appel par ligne, sans réessai (deux appels créent deux tickets) : refus sûr de Futurlog →
// `echec` ; tout le reste (réseau, 5xx, n° absent) → `ambigu`, jamais rejoué, à vérifier dans MyFuturLog. Le texte n'est jamais journalisé.
import { ErreurFuturlog } from '../connectors/futurlog.ts';
import { reglagesEnvoiManuel } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { issueTicketManuel, prendreTicketsManuels } from '../store/tickets-manuels.ts';

export const TICKETS_MANUELS_PAR_PASSAGE = 10;

// Forme d'une création de ticket (DemandeTicket du module d'écriture Futurlog, que seul jobs/actions.ts importe), recopiée ici.
export interface DemandeTicketManuelle { sujet: string; message: string; commande: string; pieces: [] }
export interface OutilsTicketsManuels {
  creerTicket(d: DemandeTicketManuelle): Promise<{ ticket: string; logId: number | null }>;
  repondreTicket(ticket: string, message: string): Promise<{ logId: number | null }>;
}

export async function envoyerTicketsManuels(db: Db, outils: OutilsTicketsManuels | null, journal: (l: string) => void = console.log): Promise<Record<string, number>> {
  const comptes: Record<string, number> = {};
  const compter = (k: string): void => { comptes[k] = (comptes[k] ?? 0) + 1; };
  let r;
  try {
    r = await reglagesEnvoiManuel(db);
  } catch {
    compter('tickets_manuels_reglage_illisible');
    return comptes;
  }
  if (r.arret || !r.actif) return comptes;
  if (outils === null) {
    compter('tickets_manuels_sans_acces');
    return comptes;
  }
  for (const t of await prendreTicketsManuels(db, TICKETS_MANUELS_PAR_PASSAGE)) {
    try {
      if (t.ticketCible !== null) {
        const { logId } = await outils.repondreTicket(t.ticketCible, t.texte);
        await issueTicketManuel(db, t.id, { statut: 'envoye', ticketFuturlog: t.ticketCible, logId: logId === null ? null : String(logId) });
      } else {
        const cree = await outils.creerTicket({ sujet: t.sujet ?? '', message: t.texte, commande: t.commande ?? '', pieces: [] });
        await issueTicketManuel(db, t.id, { statut: 'envoye', ticketFuturlog: cree.ticket, logId: cree.logId === null ? null : String(cree.logId) });
      }
      compter('tickets_manuels_envoyes');
    } catch (e) {
      const sur = e instanceof ErreurFuturlog && e.code !== 'ticket_ambigu';
      const code = e instanceof ErreurFuturlog ? e.code : 'interne';
      await issueTicketManuel(db, t.id, { statut: sur ? 'echec' : 'ambigu', detail: `${sur ? 'refus' : 'ambigu'}:${code}` });
      compter(sur ? 'tickets_manuels_echec' : 'tickets_manuels_ambigu');
      journal(`ticket manuel ${t.id} : ${sur ? 'refusé par Futurlog' : 'issue inconnue, jamais rejoué'} (${code})`);
    }
  }
  return comptes;
}

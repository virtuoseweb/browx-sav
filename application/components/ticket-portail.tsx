// Ligne « Ticket Futurlog n° X » de la chronologie du dossier (Détails techniques) : état relevé au portail MyFuturLog par le passage
// (jobs/portail-futurlog.ts, migration 0061). Statut, date de mise à jour et auteur du dernier message seulement : aucun texte du ticket n'est en base.
// Le relevé ne décide rien ; la ligne dit seulement ce que le portail montrait au dernier relevé.
import type { ElementChronologie } from '../../store/vue-client.ts';
import { AUTEUR_TICKET_PORTAIL, STATUT_TICKET_PORTAIL } from '../lib/libelles.ts';

type TicketPortail = Extract<ElementChronologie, { genre: 'ticket_portail' }>;
const fmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const jourHeure = (d: Date): string => {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} à ${p.hour} h ${p.minute}`;
};

// « Ticket Futurlog n° 106613 : en attente de notre réponse, mis à jour le 22 novembre à 11 h 05, dernière réponse : Futurlog »
export function phraseTicketPortail(e: TicketPortail): string {
  const statut = STATUT_TICKET_PORTAIL[e.statut]?.libelle ?? STATUT_TICKET_PORTAIL.autre.libelle;
  const auteur = e.dernierAuteur === null ? 'aucune réponse lue' : `dernière réponse : ${AUTEUR_TICKET_PORTAIL[e.dernierAuteur]}`;
  return `Ticket Futurlog n°\u00a0${e.ticketFuturlog} : ${statut}, mis à jour le ${jourHeure(e.le)}, ${auteur}`;
}

// Titre : l'heure du relevé (le portail peut avoir changé depuis).
export function LigneTicketPortail({ e }: { e: TicketPortail }) {
  return <span data-ticket-portail={e.ticketFuturlog} title={`relevé sur le portail MyFuturLog le ${jourHeure(e.releveLe)}`}>{phraseTicketPortail(e)}</span>;
}

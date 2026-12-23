// Liens directs de « Ce que j'ai vérifié » (réunion du 21/12) : chaque commande de la demande dans l'administration Shopify, chaque ticket
// Futurlog du dossier dans MyFuturLog. Liens sortants seulement, ouverts dans un nouvel onglet ; aucune lecture ici.
import 'server-only';
import { adresseShopify } from '../../../../lib/business.ts';
import type { ElementChronologie } from '../../../../../store/vue-client.ts';

// Adresse publique de MyFuturLog (la même que URL_PORTAIL_DEFAUT ; le connecteur du portail n'est importé que par jobs/portail-futurlog.ts).
// Un ticket s'ouvre à sa propre adresse, `/Support/<n°>` (route `Support/:id` de l'interface du portail, lue le 2026-12-23) ; sans session ouverte, Futurlog demande
// d'abord l'identifiant.
const PORTAIL_FUTURLOG = 'https://my.futurlog.com';
export const adresseTicketFuturlog = (ticket: string): string => `${PORTAIL_FUTURLOG}/Support/${ticket}`;

export function ticketsDuDossier(chronologie: readonly ElementChronologie[]): string[] {
  const n = chronologie.flatMap((e) => (e.genre === 'ticket' && e.ticketFuturlog !== null ? [e.ticketFuturlog] : e.genre === 'ticket_portail' ? [e.ticketFuturlog] : []));
  return [...new Set(n.filter((t) => /^\d{1,12}$/.test(t)))];
}

export function LiensDirects({ commandes, chronologie }: { commandes: readonly string[]; chronologie: readonly ElementChronologie[] }) {
  const handle = process.env.SHOPIFY_STORE_HANDLE ?? '';
  const shopify = commandes.flatMap((c) => {
    const href = adresseShopify(handle, { type: 'commande_numero', numero: c });
    return href === null ? [] : [{ c, href }];
  });
  const tickets = ticketsDuDossier(chronologie);
  if (shopify.length === 0 && tickets.length === 0) return null;
  return (
    <ul className="dm-liens-directs" data-liens-directs>
      {shopify.map(({ c, href }) => (
        <li key={c}><a href={href} target="_blank" rel="noopener noreferrer" className="bouton bouton-secondaire" data-lien-shopify={c}>Commande <strong>{c}</strong> dans Shopify ↗</a></li>
      ))}
      {tickets.map((t) => (
        <li key={t}><a href={adresseTicketFuturlog(t)} target="_blank" rel="noopener noreferrer" className="bouton bouton-secondaire" data-lien-futurlog={t} title={`Ouvrir le ticket n° ${t} dans MyFuturLog`}>Ticket Futurlog n° <strong>{t}</strong> ↗</a></li>
      ))}
    </ul>
  );
}

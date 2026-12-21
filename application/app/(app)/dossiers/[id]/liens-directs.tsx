// Liens directs de « Ce que j'ai vérifié » (réunion du 21/12) : chaque commande de la demande dans l'administration Shopify, chaque ticket
// Futurlog du dossier dans MyFuturLog. Liens sortants seulement, ouverts dans un nouvel onglet ; aucune lecture ici.
import 'server-only';
import { URL_PORTAIL_DEFAUT } from '../../../../../connectors/futurlog-portail.ts';
import { adresseShopify } from '../../../../lib/business.ts';
import type { ElementChronologie } from '../../../../../store/vue-client.ts';

// Adresse du portail : celle du service (FUTURLOG_PORTAIL_URL), sinon l'adresse publique ; une valeur qui n'est pas une origine https est ignorée.
export function portailFuturlog(env: Record<string, string | undefined> = process.env): string {
  const lu = env.FUTURLOG_PORTAIL_URL?.trim().replace(/\/+$/, '') ?? '';
  return /^https:\/\/[A-Za-z0-9.-]+$/.test(lu) ? lu : URL_PORTAIL_DEFAUT;
}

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
  const portail = portailFuturlog();
  return (
    <ul className="dm-liens-directs" data-liens-directs>
      {shopify.map(({ c, href }) => (
        <li key={c}><a href={href} target="_blank" rel="noopener noreferrer" className="bouton bouton-secondaire" data-lien-shopify={c}>Commande <strong>{c}</strong> dans Shopify ↗</a></li>
      ))}
      {tickets.map((t) => (
        <li key={t}><a href={portail} target="_blank" rel="noopener noreferrer" className="bouton bouton-secondaire" data-lien-futurlog={t} title={`Ouvrir MyFuturLog, puis le ticket n° ${t} dans Support`}>Ticket Futurlog n° <strong>{t}</strong> ↗</a></li>
      ))}
    </ul>
  );
}

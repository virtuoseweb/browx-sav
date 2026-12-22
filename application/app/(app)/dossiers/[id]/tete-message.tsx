// En-tête d'un message de l'historique (réunion du 17/12 : « l'historique de la conversation, ce qui a été fait ou pas, c'est pas assez lisible à l'œil ») :
// une pastille de couleur constante dit qui a écrit (cliente, équipe, service automatique, Futurlog, autre), le nom quand il apporte quelque chose,
// puis la date en clair (« hier à 10 h 14 »), la date complète au survol. Mêmes couleurs dans la conversation et dans les échanges avec Futurlog.
import type { ReactNode } from 'react';
import { heure, quand } from '../../../../lib/demandes.ts';
import { DEMANDE } from '../../../../lib/vocabulaire-equipe.ts';

export type Qui = keyof typeof DEMANDE.qui;

const fmtJourLong = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const dateComplete = (d: Date): string => `${fmtJourLong.format(d)} à ${heure(d)}`;

// Réunion du 21/12 (« des couleurs et des icônes pour lire vite ») : une icône par auteur, dans la pastille, en plus de sa couleur.
const TRAIT = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const ICONES: Record<Qui, ReactNode> = {
  cliente: <><circle cx="12" cy="8" r="4" {...TRAIT} /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" {...TRAIT} /></>,
  equipe: <><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" {...TRAIT} /></>,
  gmail: <><rect x="3" y="5" width="18" height="14" rx="2" {...TRAIT} /><path d="m3 7 9 6 9-6" {...TRAIT} /></>,
  nous: <><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" {...TRAIT} /></>,
  service: <><path d="M13 2 3 14h9l-1 8 10-12h-9z" {...TRAIT} /></>,
  futurlog: <><path d="M1 7h13v10H1zM14 10h4l3 3v4h-7z" {...TRAIT} /><circle cx="5.5" cy="18.5" r="1.5" {...TRAIT} /><circle cx="17.5" cy="18.5" r="1.5" {...TRAIT} /></>,
  aFuturlog: <><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" {...TRAIT} /></>,
  accuse: <><circle cx="12" cy="12" r="9" {...TRAIT} /><path d="M12 7v5l3 2" {...TRAIT} /></>,
  autre: <><rect x="3" y="5" width="18" height="14" rx="2" {...TRAIT} /><path d="m3 7 9 6 9-6" {...TRAIT} /></>,
};

export function TeteMessage({ qui, nom = null, detail = null, le, maintenant }: { qui: Qui; nom?: string | null; detail?: ReactNode; le: Date; maintenant: Date }) {
  return (
    <div className="dm-message-tete">
      <span className="dm-qui" data-qui={qui}><svg className="dm-qui-icone" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">{ICONES[qui]}</svg>{DEMANDE.qui[qui]}</span>
      {nom !== null && <span className="fort">{nom}</span>}
      {detail !== null && <span className="caption secondaire">{detail}</span>}
      <time className="caption secondaire dm-message-heure" dateTime={le.toISOString()} title={dateComplete(le)}>{quand(le, maintenant)}</time>
    </div>
  );
}

// En-tête d'un message de l'historique (réunion du 17/12 : « l'historique de la conversation, ce qui a été fait ou pas, c'est pas assez lisible à l'œil ») :
// une pastille de couleur constante dit qui a écrit (cliente, équipe, service automatique, Futurlog, autre), le nom quand il apporte quelque chose,
// puis la date en clair (« hier à 10 h 14 »), la date complète au survol. Mêmes couleurs dans la conversation et dans les échanges avec Futurlog.
import type { ReactNode } from 'react';
import { heure, quand } from '../../../../lib/demandes.ts';
import { DEMANDE } from '../../../../lib/vocabulaire-equipe.ts';

export type Qui = keyof typeof DEMANDE.qui;

const fmtJourLong = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const dateComplete = (d: Date): string => `${fmtJourLong.format(d)} à ${heure(d)}`;

export function TeteMessage({ qui, nom = null, detail = null, le, maintenant }: { qui: Qui; nom?: string | null; detail?: ReactNode; le: Date; maintenant: Date }) {
  return (
    <div className="dm-message-tete">
      <span className="dm-qui" data-qui={qui}>{DEMANDE.qui[qui]}</span>
      {nom !== null && <span className="fort">{nom}</span>}
      {detail !== null && <span className="caption secondaire">{detail}</span>}
      <time className="caption secondaire dm-message-heure" dateTime={le.toISOString()} title={dateComplete(le)}>{quand(le, maintenant)}</time>
    </div>
  );
}

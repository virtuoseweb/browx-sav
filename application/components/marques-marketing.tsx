// Marques « réponse à la campagne » (lot M3, docs/application.md §3 ter) : sur la demande et la fiche cliente, la cliente a répondu à un e-mail marketing
// (reconnu par le fil Gmail de l'envoi, jobs/marketing.ts), et s'est désinscrite si sa réponse le demandait. Information seule : le traitement de la
// demande n'en dépend pas. Le lien vers la campagne est réservé à l'administration (le module Marketing l'est). Système existant : Marqueur.
import Link from 'next/link';
import { Marqueur } from '../lib/affichage.tsx';
import { marqueReponse } from '../lib/marketing-ventes.ts';
import type { MarqueReponse } from '../../store/marketing.ts';

export function MarquesMarketing({ marques, admin, quand }: { marques: MarqueReponse[]; admin: boolean; quand: (d: Date) => string }) {
  if (marques.length === 0) return null;
  return (
    <ul className="liste-comptes" aria-label="E-mails marketing" data-marques-marketing={marques.length}>
      {marques.map((m) => (
        <li key={`${m.campagneId}:${m.filId}`} className="rangee rangee-serree" data-reponse-campagne={m.campagneId} data-desinscription={m.desinscription ? '' : undefined}>
          <Marqueur famille={m.desinscription ? 'etat-attention' : 'etat-clos'}>{marqueReponse(m)}</Marqueur>
          {' '}<span className="caption secondaire">{quand(m.recuLe)}</span>
          {admin && <>{' '}<Link href={`/marketing/campagnes/${m.campagneId}`} className="caption">Voir la campagne</Link></>}
        </li>
      ))}
    </ul>
  );
}

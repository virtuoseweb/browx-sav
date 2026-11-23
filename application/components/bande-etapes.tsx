// Bande d'étapes du Suivi du service (lot S1, conception de l'écran de suivi §2.2, §8) : une case de 14 px par étape, dans l'ordre (conversation, puis
// rang). La couleur n'est jamais seule : chaque case porte un glyphe dessiné (SVG de 10 px, aucune dépendance à la couverture de la police) et un texte
// caché (« Étape 2 : pas comme votre équipe »). Composant serveur, sans script. Styles : app/(app)/dossiers/suivi.css.
import type { ReactNode } from 'react';
import type { Famille } from '../lib/affichage.tsx';
import type { EtatEtape } from '../lib/suivi.ts';
import { SUIVI } from '../lib/vocabulaire-suivi.ts';

// Famille d'un état quand il est écrit en marqueur (frise de la page d'une demande) : mêmes teintes que la case.
export const FAMILLE_ETAT: Record<EtatEtape, Famille> = {
  panne: 'etat-echec', different: 'etat-echec', bloque: 'etat-attention', attend: 'etat-brouillon', proche: 'etat-attention',
  suite_difference: 'etat-clos', pas_compare: 'etat-ombre', mis_de_cote: 'etat-clos', comme_equipe: 'etat-succes', fait: 'etat-envoi',
};

// Glyphes : coche (comme votre équipe, fait), croix (différent), « ≈ » (proche), losange (laissée), disque (à vous), trois points (après une différence),
// deux barres (mise de côté), « ! » (panne), point (pas encore comparée). Traits de 1,5 px en currentColor.
const TRACES: Record<EtatEtape, ReactNode> = {
  comme_equipe: <path d="M2 5.2 4.2 7.4 8 2.8" fill="none" />,
  fait: <path d="M2 5.2 4.2 7.4 8 2.8" fill="none" />,
  different: <path d="M2.5 2.5l5 5M7.5 2.5l-5 5" fill="none" />,
  proche: <path d="M1.5 3.8c1.2-1 2.3-1 3.5 0s2.3 1 3.5 0M1.5 7c1.2-1 2.3-1 3.5 0s2.3 1 3.5 0" fill="none" />,
  bloque: <path d="M5 1.6 8.4 5 5 8.4 1.6 5Z" fill="none" />,
  attend: <circle cx="5" cy="5" r="2.6" fill="currentColor" stroke="none" />,
  suite_difference: <g fill="currentColor" stroke="none"><circle cx="2" cy="5" r="0.9" /><circle cx="5" cy="5" r="0.9" /><circle cx="8" cy="5" r="0.9" /></g>,
  mis_de_cote: <path d="M3.6 2v6M6.4 2v6" fill="none" />,
  panne: <g><path d="M5 1.8v3.9" fill="none" /><circle cx="5" cy="7.9" r="0.85" fill="currentColor" stroke="none" /></g>,
  pas_compare: <circle cx="5" cy="5" r="1.1" fill="currentColor" stroke="none" />,
};

export function GlypheEtat({ etat }: { etat: EtatEtape }) {
  return (
    <svg className="sv-glyphe" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" focusable="false" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {TRACES[etat]}
    </svg>
  );
}

// `horsPeriode` : étapes datées avant la fenêtre (la bande n'est jamais tronquée, l'étape le dit dans son texte caché).
export function BandeEtapes({ etapes, horsPeriode = [] }: { etapes: readonly { etat: EtatEtape }[]; horsPeriode?: readonly boolean[] }) {
  if (etapes.length === 0) return <span className="sv-bande sv-bande-vide" aria-hidden="true" />;
  return (
    <ol className="sv-bande" aria-label={SUIVI.bande}>
      {etapes.map((e, i) => (
        <li key={i} className="sv-case" data-etat={e.etat} data-hors-periode={horsPeriode[i] ? '' : undefined}>
          <GlypheEtat etat={e.etat} />
          <span className="masque">{SUIVI.caseEtape(i + 1, SUIVI.etats[e.etat])}{horsPeriode[i] ? `, ${SUIVI.avantPeriode}` : ''}</span>
        </li>
      ))}
    </ol>
  );
}

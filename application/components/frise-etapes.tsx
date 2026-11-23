// Frise « Ce que le service a fait, étape par étape » (lot S1, conception de l'écran de suivi §3) : une étape par carte, sur un rail ; en tête de chaque
// étape, son verdict (glyphe et mot, même règle que la bande de la liste) ; son détail (la carte « Le service aurait… » entière, avec l'avis de l'équipe)
// replié, sauf l'étape à regarder et celle que vise le retour d'un avis. Composant serveur, sans script : un <details> natif par étape.
import type { ReactNode } from 'react';
import { FAMILLE_ETAT, GlypheEtat } from './bande-etapes.tsx';
import { Marqueur } from '../lib/affichage.tsx';
import { phraseSource } from '../lib/suivi.ts';
import type { EtatEtape, SourceEtat } from '../lib/suivi.ts';
import { SUIVI } from '../lib/vocabulaire-suivi.ts';

export function EtapeFrise({ cle, titre, quand, suivi, ouverte, children }: {
  cle: string; titre: string; quand: string; suivi: { etat: EtatEtape; source: SourceEtat } | null; ouverte: boolean; children: ReactNode;
}) {
  const etat = suivi?.etat ?? 'pas_compare';
  const source = suivi === null ? null : phraseSource(suivi.source);
  return (
    <li className="sv-frise-etape" data-etat={etat} data-etape={cle}>
      <span className="sv-frise-noeud" data-etat={etat} aria-hidden="true"><GlypheEtat etat={etat} /></span>
      <details className="sv-frise-details" open={ouverte}>
        <summary className="sv-frise-resume">
          <span className="sv-frise-titre">{titre}</span>
          <Marqueur famille={FAMILLE_ETAT[etat]}>{SUIVI.etats[etat]}</Marqueur>
          {source !== null && <span className="caption secondaire">{source}</span>}
          <span className="caption secondaire sv-frise-quand">{quand}</span>
        </summary>
        <div className="sv-frise-corps">{children}</div>
      </details>
    </li>
  );
}

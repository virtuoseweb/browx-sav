// Bandeau de fraîcheur de Mes chiffres (§K.1) : jusqu'à quel jour les chiffres sont à jour, quand a eu lieu la dernière mise à jour, ce qui manque
// (jours absents, détail non lu), puis le bouton « Actualiser » (§K.2, seul composant client).
import type { Couverture } from '../../../../store/ventes.ts';
import { phraseFraicheur, phrasesCouverture } from '../../../lib/chiffres-textes.ts';
import { BoutonActualiser } from './bouton-actualiser.tsx';

export function BandeauFraicheur({ couverture, dernierJour }: { couverture: Couverture; dernierJour: string | null }) {
  const notes = phrasesCouverture(couverture);
  return (
    <div className="cf-fraicheur" data-fraicheur>
      <div className="cf-fraicheur-texte">
        <p className="secondaire marge-nulle" data-fraicheur-phrase>{phraseFraicheur(couverture.majLe, dernierJour)}</p>
        {notes.map((n) => <p key={n} className="secondaire marge-nulle" data-couverture>{n}</p>)}
      </div>
      <BoutonActualiser />
    </div>
  );
}

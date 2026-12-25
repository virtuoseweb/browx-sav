// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page.
import { EnTete, Squelette } from '../../../lib/affichage.tsx';
import { SYNTHESE } from '../../../lib/vocabulaire-synthese.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={SYNTHESE.titre} phrase={SYNTHESE.intro} />
      <Squelette lignes={8} libelle={SYNTHESE.chargement} />
    </>
  );
}

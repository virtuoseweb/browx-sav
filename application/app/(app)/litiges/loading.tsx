// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page.
import { EnTete, SqueletteTableau } from '../../../lib/affichage.tsx';
import { LITIGES } from '../../../lib/vocabulaire-litiges.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={LITIGES.titre} phrase={LITIGES.intro} />
      <SqueletteTableau libelle={LITIGES.chargement} />
    </>
  );
}

// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page.
import { EnTete, SqueletteTableau } from '../../../lib/affichage.tsx';
import { NON_EXPEDIEES } from '../../../lib/vocabulaire-non-expediees.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={NON_EXPEDIEES.titre} phrase={NON_EXPEDIEES.intro(2)} />
      <SqueletteTableau libelle={NON_EXPEDIEES.chargement} />
    </>
  );
}

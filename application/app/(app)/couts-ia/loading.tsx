// Chargement (docs/design.md §8) : le titre et un squelette tout de suite.
import { EnTete, SqueletteTableau } from '../../../lib/affichage.tsx';
import { COUTS } from '../../../lib/vocabulaire-couts.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={COUTS.titre} />
      <SqueletteTableau />
    </>
  );
}

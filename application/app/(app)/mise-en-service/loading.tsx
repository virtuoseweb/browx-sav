// Chargement (docs/design.md §8) : le titre et un squelette tout de suite.
import { EnTete, SqueletteTableau } from '../../../lib/affichage.tsx';
import { MISE_EN_SERVICE } from '../../../lib/vocabulaire-simulations.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={MISE_EN_SERVICE.titre} />
      <SqueletteTableau />
    </>
  );
}

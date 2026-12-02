// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page (filtres, puis tableau).
import { EnTete, SqueletteTableau } from '../../../lib/affichage.tsx';
import { COLIS_REVENUS } from '../../../lib/vocabulaire-logistique.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={COLIS_REVENUS.titre} phrase={COLIS_REVENUS.intro} />
      <SqueletteTableau filtres libelle={COLIS_REVENUS.chargement} />
    </>
  );
}

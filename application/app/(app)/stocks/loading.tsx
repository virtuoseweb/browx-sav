// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page (filtres, puis tableau).
import { EnTete, SqueletteTableau } from '../../../lib/affichage.tsx';
import { STOCKS } from '../../../lib/vocabulaire-logistique.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={STOCKS.titre} phrase={STOCKS.intro} />
      <SqueletteTableau filtres libelle={STOCKS.chargement} />
    </>
  );
}

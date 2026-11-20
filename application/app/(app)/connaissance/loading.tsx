// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page (mesures, puis tableau).
import { EnTete, SqueletteCartes, SqueletteTableau } from '../../../lib/affichage.tsx';
import { CONNAISSANCE } from '../../../lib/vocabulaire-connaissance.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={CONNAISSANCE.titre} phrase={CONNAISSANCE.intro} />
      <SqueletteCartes />
      <SqueletteTableau filtres libelle={CONNAISSANCE.chargement} />
    </>
  );
}

// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page tout de suite, au clic ou au préchargement du lien.
import { EnTete, SqueletteTableau } from '../../../lib/affichage.tsx';

export default function Chargement() {
  return (
    <>
      <EnTete titre="File des e-mails" />
      <SqueletteTableau filtres />
    </>
  );
}

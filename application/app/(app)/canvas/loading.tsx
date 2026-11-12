// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page tout de suite, au clic ou au préchargement du lien.
import { EnTete, Squelette } from '../../../lib/affichage.tsx';

export default function Chargement() {
  return (
    <>
      <EnTete titre="Canvas des flux" />
      <Squelette lignes={4} hauteur={160} />
    </>
  );
}

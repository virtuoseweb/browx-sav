// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page tout de suite, au clic ou au préchargement du lien.
// Dans le groupe (liste) : posé au niveau de modeles/, il envelopperait /modeles/[code], dont le notFound() répondrait alors 200.
import { EnTete, SqueletteTableau } from '../../../../lib/affichage.tsx';

export default function Chargement() {
  return (
    <>
      <EnTete titre="Réponses types" />
      <SqueletteTableau lignes={14} />
    </>
  );
}

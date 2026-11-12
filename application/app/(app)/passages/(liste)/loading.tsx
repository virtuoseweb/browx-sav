// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page tout de suite, au clic ou au préchargement du lien.
// Le groupe (liste) borne ce chargement à la liste : posé au-dessus de [id], il mettrait la page d'un passage en flux avant notFound(),
// et un passage introuvable répondrait 200 au lieu de 404.
import { EnTete, SqueletteTableau } from '../../../../lib/affichage.tsx';

export default function Chargement() {
  return (
    <>
      <EnTete titre="Passages" />
      <SqueletteTableau />
    </>
  );
}

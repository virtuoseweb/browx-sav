// Chargement (docs/design.md §8) : le titre et un squelette tout de suite, au clic ou au préchargement du lien, avant les lectures en base.
// Le groupe (liste) borne ce chargement à la liste : posé au-dessus de [id], il mettrait la page d'un passage en flux avant notFound(),
// et un passage introuvable répondrait 200 au lieu de 404.
import { Squelette } from '../../../../lib/affichage.tsx';

export default function Chargement() {
  return (
    <>
      <header className="entete-page"><h1 className="display-md">Passages</h1></header>
      <Squelette />
    </>
  );
}

// Chargement (docs/design.md §8) : le titre et un squelette tout de suite, au clic ou au préchargement du lien, avant les lectures en base.
import { Squelette } from '../../../lib/affichage.tsx';

export default function Chargement() {
  return (
    <>
      <header className="entete-page"><h1 className="display-md">File des e-mails</h1></header>
      <Squelette />
    </>
  );
}

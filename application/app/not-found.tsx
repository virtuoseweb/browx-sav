// Adresse qui ne correspond à aucune page (lot L13) : sans ce fichier, Next répond son 404 en anglais. Hors de la coquille (l'adresse peut être
// celle d'une page protégée) : une phrase et un lien vers l'accueil, qui renvoie à la connexion si la session manque.
import Link from 'next/link';

export const metadata = { title: 'Introuvable · SAV Brow.X' };

export default function Introuvable() {
  return (
    <main className="etat-vide" style={{ margin: 'var(--e-12) auto', maxWidth: 560 }}>
      <h1 className="display-md">Page introuvable</h1>
      <p>Cette adresse ne correspond à aucune page. <Link href="/">Revenir à l&apos;accueil</Link></p>
    </main>
  );
}

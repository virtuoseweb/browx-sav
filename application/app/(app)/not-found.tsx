// Page ou fiche introuvable dans l'application (lot L13) : état vide pleine page de docs/design.md §7 (une phrase, une action), en français, dans la
// coquille (menu et barre du haut). `notFound()` des fiches (dossier, commande, passage sans page dédiée, modèle) arrive ici.
import Link from 'next/link';
import { EnTete, EtatVide } from '../../lib/affichage.tsx';

export const metadata = { title: 'Introuvable · SAV Brow.X' };

export default function Introuvable() {
  return (
    <>
      <EnTete titre="Page introuvable" />
      <EtatVide action={<Link href="/dossiers" className="bouton bouton-secondaire">Voir les dossiers</Link>}>
        Cette page n&apos;existe pas, ou ce n° ne correspond à rien. Vérifiez l&apos;adresse, ou repartez de la liste.
      </EtatVide>
    </>
  );
}

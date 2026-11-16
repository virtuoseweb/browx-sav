// Page ou fiche introuvable dans l'application (lot L13) : état vide pleine page de docs/design.md §7 (une phrase, une action), en français, dans la
// coquille (menu et barre du haut). `notFound()` des fiches (dossier, commande, passage sans page dédiée, modèle) arrive ici.
// Le rôle décide du texte (lib/coquille.ts) : l'équipe ne lit jamais « dossier ».
import Link from 'next/link';
import { EnTete, EtatVide } from '../../lib/affichage.tsx';
import { texteIntrouvable } from '../../lib/coquille.ts';
import { roleCourant } from '../../lib/role.ts';

export const metadata = { title: 'Introuvable · SAV Brow.X' };

export default async function Introuvable() {
  const t = texteIntrouvable(await roleCourant());
  return (
    <>
      <EnTete titre={t.titre} />
      <EtatVide action={<Link href={t.lien.href} className="bouton bouton-secondaire">{t.lien.libelle}</Link>}>{t.phrase}</EtatVide>
    </>
  );
}

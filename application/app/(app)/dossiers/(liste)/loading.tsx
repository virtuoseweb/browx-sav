// Squelette de la liste seule, dans le groupe (liste) : placé au niveau du segment, il envelopperait aussi les fiches enfants, dont le
// notFound() partirait alors avec un statut 200.
import { EnTete, SqueletteTableau } from '../../../../lib/affichage.tsx';

export default function Chargement() {
  return (
    <>
      <EnTete titre="Dossiers" />
      <SqueletteTableau lignes={8} filtres libelle="Chargement des dossiers" />
    </>
  );
}

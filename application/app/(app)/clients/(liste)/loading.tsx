// Squelette de la liste seule, dans le groupe (liste) : placé au niveau du segment, il envelopperait aussi les fiches enfants, dont le
// notFound() partirait alors avec un statut 200. Le rôle n'est pas lisible ici : le titre est celui de l'équipe (vocabulaire).
import { EnTete, SqueletteTableau } from '../../../../lib/affichage.tsx';
import { FICHE_CLIENTE } from '../../../../lib/vocabulaire-equipe.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={FICHE_CLIENTE.titreCarnet} />
      <SqueletteTableau lignes={8} libelle={FICHE_CLIENTE.chargementCarnet} />
    </>
  );
}

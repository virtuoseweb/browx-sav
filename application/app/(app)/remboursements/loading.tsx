// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page tout de suite, au clic sur le lien d'Aujourd'hui ou d'une demande.
import { EnTete, Squelette } from '../../../lib/affichage.tsx';
import { REMBOURSEMENT } from '../../../lib/vocabulaire-equipe.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={REMBOURSEMENT.titreListe} phrase={REMBOURSEMENT.intro} />
      <Squelette lignes={4} hauteur={120} libelle={REMBOURSEMENT.chargement} />
    </>
  );
}

import { EnTete, Squelette } from '../../../../lib/affichage.tsx';
import { CONNAISSANCE } from '../../../../lib/vocabulaire-connaissance.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={CONNAISSANCE.titre} />
      <Squelette lignes={4} hauteur={56} libelle={CONNAISSANCE.chargementFiche} />
    </>
  );
}

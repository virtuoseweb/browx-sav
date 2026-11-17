// Chargement (docs/design.md §8) : le titre et un squelette à la forme de la page tout de suite, au clic sur « Jour précédent » ou « Jour suivant ».
import { EnTete, Squelette } from '../../../lib/affichage.tsx';
import { JOURNAL, NAVIGATION } from '../../../lib/vocabulaire-equipe.ts';

export default function Chargement() {
  return (
    <>
      <EnTete titre={NAVIGATION.journal} phrase={JOURNAL.intro} />
      <Squelette lignes={8} libelle={JOURNAL.chargement} />
    </>
  );
}

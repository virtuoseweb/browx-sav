// Squelette de la liste seule, dans le groupe (liste) : placé au niveau du segment, il envelopperait aussi les fiches enfants, dont le
// notFound() partirait alors avec un statut 200.
import { Squelette } from '../../../../components/crm.tsx';

export default function Chargement() {
  return <Squelette lignes={6} libelle="Chargement des dossiers" />;
}

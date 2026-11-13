// Squelette de la liste seule, dans le groupe (liste) : placé au niveau du segment, il envelopperait aussi les pages d'une demande, dont le
// notFound() partirait alors avec un statut 200. Lot U4 : les mots de l'équipe (Demandes).
import { Squelette } from '../../../../lib/affichage.tsx';
import { DEMANDES } from '../../../../lib/vocabulaire-equipe.ts';

export default function Chargement() {
  return (
    <>
      <header className="entete-page"><h1 className="display-md">{DEMANDES.titre}</h1></header>
      <Squelette lignes={8} hauteur={48} libelle={DEMANDES.chargement} />
    </>
  );
}

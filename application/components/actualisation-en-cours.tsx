// Réunion du 21/12 (« débloquer la consultation des anciennes données pendant l'actualisation ») : « Tout actualiser » ne mène plus à un écran
// d'attente. Tant qu'un passage est en cours (lancé depuis moins d'une heure), une ligne discrète en haut de chaque page dit l'étape et la durée ;
// tout le reste de l'application reste ouvert sur les données d'avant. La ligne se relit avec la page (components/rafraichir-auto.tsx, chaque minute).
// Lecture en échec : rien (jamais une erreur sur toutes les pages).
import Link from 'next/link';
import { base } from '../lib/base.ts';
import { ETAPES_ECRAN, lireActualisation } from '../lib/progression.ts';

export async function ActualisationEnCours() {
  const maintenant = new Date();
  const a = await lireActualisation(base().db, maintenant).catch(() => null);
  if (a === null) return null;
  if (a.etat === 'demandee') {
    // Lancée mais pas encore démarrée (file d'attente de GitHub) : dit aussi, pour ne pas relancer.
    return (
      <p className="message-etat etat-envoi marge-nulle" role="status" data-actualisation-en-cours="attente">
        Actualisation demandée : elle démarre {a.file ? 'dès que le travail de fond du passage précédent est fini, dans 20 minutes au plus' : 'dans une minute ou deux'}. Vous pouvez continuer à travailler en attendant.
      </p>
    );
  }
  const etape = ETAPES_ECRAN.find((e) => e.cle === a.etape)?.libelle ?? ETAPES_ECRAN[0].libelle;
  const minutes = Math.max(0, Math.round((maintenant.getTime() - a.debut.getTime()) / 60_000));
  return (
    <p className="message-etat etat-envoi marge-nulle" role="status" data-actualisation-en-cours>
      Actualisation en cours depuis {minutes < 1 ? 'moins d’une minute' : `${minutes} min`} ({etape.charAt(0).toLocaleLowerCase('fr-FR')}{etape.slice(1)}).
      {' '}Vous pouvez continuer à travailler : les demandes affichées sont celles d’avant et se mettent à jour à la fin.
      {' '}<Link href={`/actualisation?depuis=${encodeURIComponent(a.debut.toISOString())}`}>Voir l’avancement</Link>
    </p>
  );
}

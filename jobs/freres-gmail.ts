// Jamais deux réponses dans un même dossier, côté Gmail (lot L14, principe en tête de store/relance-fil.ts) : la règle du fil (controlerFilManuel,
// executerUn : un message de l'équipe, ou étiqueté SENT, après le message de la cliente auquel on répond) appliquée à chaque fil frère, relu dans
// Gmail. Une réponse de l'équipe tapée dans Gmail n'a aucune trace en base : seule cette relecture la voit. Une fonction pure par frère
// (signeDansFrere), une boucle de lecture (relireFreres) ; appelées par le passage (jobs/actions.ts : executerUn, executerUnManuel juste avant
// l'intention) et par l'application (application/lib/envoi-manuel.ts, preparerEnvoiManuel : confort, campagnes comprises).
import { ErreurGmail } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { estAdresseBrowX } from './entree.ts';

// `reponse_deja_partie_autre_fil` : un message envoyé de l'équipe (ou SENT) après `depuis` ; `brouillon_equipe_autre_fil` : seulement un
// brouillon de l'équipe (DRAFT, pas un des nôtres : le fil est déjà filtré par sansNosBrouillons), une réponse en préparation.
export type SigneFrere = 'reponse_deja_partie_autre_fil' | 'brouillon_equipe_autre_fil';

export function signeDansFrere(fil: FilGmail, depuis: number, boite: string): SigneFrere | null {
  const equipe = fil.messages.filter((m) => m.date > depuis && (estAdresseBrowX(m.de.adresse, boite) || m.labelIds.includes('SENT')));
  if (equipe.some((m) => !m.labelIds.includes('DRAFT'))) return 'reponse_deja_partie_autre_fil';
  return equipe.length > 0 ? 'brouillon_equipe_autre_fil' : null;
}

export type RelectureFreres =
  | { issue: 'ok'; signe: SigneFrere | null; introuvables: number }
  | { issue: 'echec'; erreur: unknown; introuvables: number };

// Chaque frère relu (`lire` : fil sans nos brouillons). Un 404 (fil supprimé dans Gmail) est permanent : attendre laisserait le dossier muet pour
// toujours ; ce frère est traité comme « aucun signe dans Gmail » (les contrôles en base restent), et compté (`introuvables`). Tout autre échec
// (429, 5xx, délai, réseau, accès) : `echec`, l'appelant décide (le passage laisse la ligne en attente, ou s'arrête sur un refus d'accès ;
// l'application refuse `gmail_indisponible`). `introuvable` reconnaît le 404 dans ce que `lire` lève (par défaut une ErreurGmail du connecteur).
export const erreurIntrouvable = (e: unknown): boolean => e instanceof ErreurGmail && e.statut === 404;

export async function relireFreres(
  fils: readonly string[], depuis: number, boite: string, lire: (id: string) => Promise<FilGmail>, introuvable: (e: unknown) => boolean = erreurIntrouvable,
): Promise<RelectureFreres> {
  let introuvables = 0;
  let premier: SigneFrere | null = null;
  for (const id of fils) {
    let fil: FilGmail;
    try {
      fil = await lire(id);
    } catch (e) {
      if (introuvable(e)) {
        introuvables++;
        continue;
      }
      return { issue: 'echec', erreur: e, introuvables };
    }
    const s = signeDansFrere(fil, depuis, boite);
    if (s === 'reponse_deja_partie_autre_fil') return { issue: 'ok', signe: s, introuvables };
    premier ??= s;
  }
  return { issue: 'ok', signe: premier, introuvables };
}

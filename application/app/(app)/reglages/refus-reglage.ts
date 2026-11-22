// Texte d'un refus de /reglages et état de saisie rendu par l'action des phrases (SAISIE-PHRASES-PERDUE). Pur, sans import de base : la page, l'action
// serveur et le composant client le partagent. Aucun texte saisi ne passe jamais par l'URL : il revient dans l'état de l'action (useActionState).
import { texteSurPourEquipe } from '../../../lib/mots-equipe.ts';
import { REFUS_INCONNU, REFUS_REGLAGE, REGLAGES_EQUIPE } from '../../../lib/vocabulaire-equipe.ts';
import { CLE_SEPARATEUR, CLES_MAIL_FUTURLOG } from '../../../../core/futurlog-mail.ts';

// Phrase d'un refus, comme la rangée la rend : règle des phrases Futurlog pour `valeur_invalide`, sinon texte d'équipe du code (inconnu : refus générique).
export function texteDuRefus(refus: string, cle: string | null): string {
  if (refus === 'valeur_invalide' && cle !== null && CLES_MAIL_FUTURLOG.includes(cle)) {
    return cle === CLE_SEPARATEUR ? REGLAGES_EQUIPE.refusSeparateurFuturlog : REGLAGES_EQUIPE.refusFormulesFuturlog;
  }
  const t = Object.hasOwn(REFUS_REGLAGE, refus) ? REFUS_REGLAGE[refus as keyof typeof REFUS_REGLAGE] : REFUS_INCONNU;
  return texteSurPourEquipe(t, REFUS_INCONNU);
}

// Ce que l'action des phrases rend à son formulaire quand le magasin refuse : le texte tel qu'il a été posté (jamais réécrit), la case du panneau, le
// refus et sa phrase ; `essai` change à chaque refus pour que le message reprenne le focus. `null` : rien n'a encore été posté.
export type EtatSaisie = { essai: number; refus: string; texte: string; saisie: string; panneau: boolean } | null;

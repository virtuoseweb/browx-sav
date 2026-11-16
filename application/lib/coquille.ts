// Textes de la coquille choisis selon le rôle (lot A) : fonction pure, testable sans session. L'équipe lit les mots du vocabulaire d'équipe
// (jamais « dossier ») ; l'administration garde le texte d'origine de la page introuvable. Un rôle absent est traité comme l'équipe :
// le doute va vers les mots les plus sobres.
import type { Role } from './role.ts';
import { COQUILLE } from './vocabulaire-equipe.ts';

export interface TexteIntrouvable { titre: string; phrase: string; lien: { libelle: string; href: string } }

export function texteIntrouvable(role: Role | null): TexteIntrouvable {
  if (role === 'admin') {
    return {
      titre: COQUILLE.introuvableTitre,
      phrase: 'Cette page n’existe pas, ou ce n° ne correspond à rien. Vérifiez l’adresse, ou repartez de la liste.',
      lien: { libelle: 'Voir les dossiers', href: '/dossiers' },
    };
  }
  return { titre: COQUILLE.introuvableTitre, phrase: COQUILLE.introuvablePhrase, lien: { libelle: COQUILLE.voirDemandes, href: '/dossiers' } };
}

// Référence à montrer sous l'erreur : le digest de Next si présent, sinon rien (le message de l'erreur n'est jamais repris).
export function referenceErreur(erreur: { digest?: string }): string | null {
  const d = erreur.digest?.trim();
  return d ? `${COQUILLE.reference} : ${d}` : null;
}

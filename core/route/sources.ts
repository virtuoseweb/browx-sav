// Sources des variables du moteur de conversation (lot 3, tranche 3b ; docs/agent-ia.md « Moteur de conversation ») : chaque variable d'une fiche du
// catalogue (core/route/catalogue.ts) nomme une source de ce registre, et c'est le CODE qui en tire la valeur, sur l'entrée du routeur et les faits de
// reprise. L'IA ne fournit aucune valeur (son schéma, core/moteur.ts schemaChoix, n'a pas de champ pour cela). Une variable dont la source n'est pas ici
// rend la fiche non admissible ; une source qui ne rend rien (null) refuse le choix (moteur_variable_absente), sauf le prénom, dont l'absence donne
// « Bonjour, » (repli de core/modeles.ts).
// Sources NON construites, nommées en suite dans tasks/todo.md (aucune valeur inventée) : pays de livraison (champ countryCodeV2 non lu, tranche 7),
// titre d'un produit renseigné (produit à renseigner par l'équipe, tranche 6), phrases fixes qui dépendent d'un fait absent de l'entrée (nombre
// d'articles manquants, type du ticket ouvert, commandes citées au pluriel, objet d'un remboursement).
import { lienSuiviConforme } from './lien-suivi.ts';
import type { Entree, FaitsReprise } from './types.ts';

export const SOURCES = ['prenom_voie1', 'numero_commande_ancre', 'order_number_ancre', 'lien_suivi_conforme'] as const;
export type SourceVariable = (typeof SOURCES)[number];

// Ce que dit chaque source, en clair (documentation et rapport).
export const DESCRIPTION_SOURCE: Readonly<Record<SourceVariable, string>> = {
  prenom_voie1: 'prénom de la commande retenue, voie 1 de R13, cité dans le message ou le nom affiché (core/route.ts prenomPour)',
  numero_commande_ancre: 'n° de la commande ancrée par l\'extracteur strict (R5), identité confirmée, forme #12345',
  order_number_ancre: 'le même n°, sans « # » (tickets Futurlog)',
  lien_suivi_conforme: 'lien de suivi de la commande ancrée, validé par core/route/lien-suivi.ts (hôte de la liste fermée, un seul lien)',
};

// Commande ancrée et identité confirmée : condition commune à toute source qui révèle une donnée de la commande (règle 3 de la conception).
const ancree = (f: FaitsReprise): string | null =>
  f.identiteConfirmee === true && f.numeroFaible === false && typeof f.numeroRetenu === 'string' && /^#\d{4,7}$/.test(f.numeroRetenu) ? f.numeroRetenu : null;

// Valeur d'une source ; null : rien de sûr (jamais une valeur devinée).
export function valeurDe(source: string, e: Entree, f: FaitsReprise | undefined): string | null {
  if (f === undefined || f === null) return null;
  try {
    switch (source) {
      case 'prenom_voie1': return typeof f.prenom === 'string' && f.prenom.trim() !== '' ? f.prenom : null;
      case 'numero_commande_ancre': return ancree(f);
      case 'order_number_ancre': return ancree(f)?.slice(1) ?? null;
      case 'lien_suivi_conforme': {
        const n = ancree(f);
        if (n === null) return null;
        const l = lienSuiviConforme(e.commandes[n]?.colisSuivi);
        return l.ok ? l.lien : null;
      }
      default: return null;
    }
  } catch {
    return null;
  }
}

export const estSource = (s: string): s is SourceVariable => (SOURCES as readonly string[]).includes(s);

// Codes fermés des sous-catégories de « Autre » (lot « étiquettes exactes ») : aucune dépendance au client Claude, donc lisibles par l'application
// et par le schéma de la table (store/schema-sous-categories.ts). Le classifieur est dans core/sous-categorie.ts.
import { INTENTIONS } from './route/types.ts';
import type { Intention } from './route/types.ts';

export const CLE_INTERRUPTEUR = 'sous_categorie_active';

// Sous-catégories lues du motif, sans appel.
export const SOUS_CATEGORIES_MOTIF = [
  'notification_automatique', 'liste_diffusion', 'message_court', 'texte_illisible', 'piece_jointe_seule', 'repondu_dans_gmail',
] as const;
// Sous-catégories choisies par l'IA (liste fermée). `spam` : message indésirable ; `question_produit` : conseil d'utilisation.
export const SOUS_CATEGORIES_IA = [
  'spam', 'demarchage_commercial', 'partenariat_influence', 'candidature', 'remerciement', 'question_produit', 'revendeur_pro',
  'fournisseur_ou_prestataire', 'autre',
] as const;
export type SousCategorieMotif = (typeof SOUS_CATEGORIES_MOTIF)[number];
export type SousCategorieIa = (typeof SOUS_CATEGORIES_IA)[number];
export const SOUS_CATEGORIES: readonly string[] = [...SOUS_CATEGORIES_MOTIF, ...SOUS_CATEGORIES_IA];

// Motif du routeur -> sous-catégorie : table fermée (une entrée par motif qui dit « Autre » sans lecture de la demande).
export const SOUS_CATEGORIE_DU_MOTIF: Readonly<Record<string, SousCategorieMotif | 'spam'>> = {
  exclusion_notification: 'notification_automatique',
  exclusion_reponse_automatique: 'notification_automatique',
  exclusion_rebond_autre: 'notification_automatique',
  exclusion_no_reply: 'notification_automatique',
  exclusion_futurlog: 'notification_automatique',
  exclusion_liste_diffusion: 'liste_diffusion',
  exclusion_spam: 'spam',
  moins_de_3_mots: 'message_court',
  texte_masque: 'texte_illisible',
  ecriture_non_latine: 'texte_illisible',
  piece_jointe_inattendue: 'piece_jointe_seule',
  fil_humain: 'repondu_dans_gmail',
};
export function sousCategorieDuMotif(motif: string): string | null {
  return Object.hasOwn(SOUS_CATEGORIE_DU_MOTIF, motif) ? SOUS_CATEGORIE_DU_MOTIF[motif]! : null;
}

// Intentions dont la demande n'est pas un cas SAV et qui reçoivent la sous-catégorie IA (avec fil_humain sans intention).
export const INTENTIONS_A_DETAILLER: readonly Intention[] = ['hors_perimetre', 'autre_sav'];
export const estIntentionADetailler = (i: string | null): boolean => i !== null && (INTENTIONS_A_DETAILLER as readonly string[]).includes(i);
// Garde de table : une intention reprise de la route d'ombre doit être de la liste du routeur.
export const estIntention = (i: string | null): i is Intention => i !== null && (INTENTIONS as readonly string[]).includes(i);


// Intentions de la route d'ombre qui n'apprennent rien à l'équipe (« autre demande », « pas de demande ») : jamais recopiées, la ligne reste sans
// intention (le fil garde « Répondu dans Gmail », l'IA peut détailler). hors_perimetre se recopie, mais ne remplace pas un détail IA précis.
export const INTENTIONS_SANS_DETAIL: readonly Intention[] = ['autre_sav', 'sans_demande'];
export const estIntentionSansDetail = (i: string | null): boolean => i !== null && (INTENTIONS_SANS_DETAIL as readonly string[]).includes(i);

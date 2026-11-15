// Textes du lot « Shopify fiable » : quota de lectures, groupe de clientes illisible. Pour l'équipe : phrases courtes, aucun détail technique.

// Shopify limite le nombre de lectures par minute (raison « quota » de lib/lecture-directe.ts).
export const QUOTA_SHOPIFY_EQUIPE = (source: string): string => `${source} limite les lectures un instant. Réessayez dans une minute.`;
export const QUOTA_SHOPIFY_ADMIN = 'quota de lectures Shopify atteint, réessai possible dans une minute';

// /clients?segment=<groupe> quand Shopify ne répond pas : jamais la liste des dossiers SAV sous le titre d'un groupe.
export const GROUPE_ILLISIBLE = {
  titre: (groupe: string): string => `Je n’ai pas pu lire le groupe ${groupe} dans Shopify.`,
  reessayer: 'Réessayer',
  dossiers: 'Voir les clientes avec un dossier SAV',
} as const;

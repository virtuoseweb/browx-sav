// Textes du lot « Listes » : Mes chiffres (meilleurs clients), pages Clientes (colonnes, pagination) et fiche cliente (panier moyen).
// Une mesure ne s'écrit jamais sans son unité : « Commandes (nombre) », « Dépensé (total TTC) », « Panier moyen (TTC) ».
const fr = new Intl.NumberFormat('fr-FR');
const formaterNombre = (n: number): string => fr.format(n);

export const LISTES = {
  topCa: 'Dix meilleurs clients par chiffre d’affaires (total dépensé TTC)',
  topVolume: 'Dix meilleurs clients par volume de commandes (nombre de commandes)',
  voirToute: 'Voir toute la liste',
  colRang: 'Rang',
  colClient: 'Client',
  colCommandes: 'Commandes (nombre)',
  colDepense: 'Dépensé (total TTC)',
  colPanier: 'Panier moyen (TTC)',
  colDerniere: 'Dernière commande',
  colDepuis: 'Client depuis',
  // Étiquettes courtes des cartes empilées du téléphone : l'unité tient dans la valeur, pas dans le libellé.
  panierMoyenFiche: 'Panier moyen',
  parPage: 'Par page',
  premiere: 'Première',
  precedente: 'Précédente',
  suivante: 'Suivante',
  derniere: 'Dernière',
  sautImpossible: 'Cette page est trop loin pour s’ouvrir directement. Utilisez Première, Précédente, Suivante ou Dernière.',
  precedenteImpossible: 'La page d’avant n’est plus gardée en mémoire. Utilisez Première, ou Suivante pour avancer.',
  pageVide: 'Cette page ne contient plus de clientes : la liste a changé. Revenez à la première page.',
} as const;

export const pageSur = (page: number, pages: number): string => `Page ${formaterNombre(page)} sur ${formaterNombre(pages)}`;
export const taillePage = (n: number): string => `${formaterNombre(n)} par page`;

// « 840 clientes dans ce groupe » (équipe), « 840 clients dans ce segment » (administration).
export const totalGroupe = (n: number): string => `${formaterNombre(n)} cliente${n > 1 ? 's' : ''} dans ce groupe`;
export const totalSegment = (n: number): string => `${formaterNombre(n)} client${n > 1 ? 's' : ''} dans ce segment`;

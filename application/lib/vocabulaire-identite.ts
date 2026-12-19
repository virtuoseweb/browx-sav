// Mots de l'équipe pour l'identité de la cliente retrouvée (lot « identité de la cliente »). Tout texte nouveau de ce lot vit ici : les autres lots
// modifient lib/vocabulaire-equipe.ts en parallèle. Mots simples, sans détail technique (docs/ux-equipe.md §4).

// Catégorie du formulaire de contact (jeu fermé du routeur, core/route.ts categorieCanonique) en mots d'équipe, pour la colonne « Sujet ».
export const CATEGORIE_FORMULAIRE_EQUIPE: Readonly<Record<string, string>> = {
  'Livraison / Suivi de colis': 'Livraison et suivi',
  'Produit manquant ou erreur de commande': 'Produit manquant ou erreur',
  'Retour / Remboursement': 'Retour ou remboursement',
  'Produit défectueux': 'Produit défectueux',
  'Partenariat / Collaboration': 'Partenariat',
  'Autre demande': 'Autre demande',
  'Question sur un produit': 'Question sur un produit',
};

export const IDENTITE = {
  aConfirmer: 'à confirmer',
  fichePossible: 'Une fiche cliente a été trouvée par son nom, à confirmer :',
  ouvrirFiche: 'ouvrir la fiche Shopify',
  // « Ce que j'ai vérifié » : la commande n'est pas citée, elle a été retrouvée à partir de la cliente.
  retrouveeAdresse: (numero: string, jour: string, etat: string | null) => `Commande retrouvée par son adresse e-mail : ${numero} du ${jour}${etat === null ? '' : `, ${etat}`}`,
  // Carte « Ce que le service a décidé » : aucun n° dans le message, une seule commande retrouvée par l'adresse (decisions.retrouve_par = 'adresse').
  carteRetrouveeAdresse: (numero: string) => `Commande retrouvée par l’adresse e-mail : n° ${numero}.`,
  retrouveeNom: (numero: string, jour: string, etat: string | null) => `Commande retrouvée par son nom, à confirmer : ${numero} du ${jour}${etat === null ? '' : `, ${etat}`}`,
  // Lot « faits de la demande » : commande retrouvée par un autre lien que l'adresse (jobs/identite.ts, retrouvePar), chemin affiché dans le dossier.
  retrouveeSuivi: (numero: string, jour: string, etat: string | null) => `Commande retrouvée par le n° de suivi donné dans le message : ${numero} du ${jour}${etat === null ? '' : `, ${etat}`}`,
  retrouveeEmailCite: (numero: string, jour: string, etat: string | null) => `Commande retrouvée par l’adresse e-mail écrite dans le message, à confirmer : ${numero} du ${jour}${etat === null ? '' : `, ${etat}`}`,
  retrouveeTelephone: (numero: string, jour: string, etat: string | null) => `Commande retrouvée par le téléphone écrit dans le message, à confirmer : ${numero} du ${jour}${etat === null ? '' : `, ${etat}`}`,
  // Commande citée passée avec une autre adresse e-mail, au même nom (jobs/identite.ts, retrouvePar = 'commande') : c'est bien la sienne.
  autreAdresseMemeNom: (numero: string, jour: string, etat: string | null) => `Commande ${numero} du ${jour}${etat === null ? '' : `, ${etat}`}, passée avec une autre adresse e-mail à son nom`,
} as const;

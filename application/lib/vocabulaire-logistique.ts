// Mots de l'équipe pour « Stocks » et « Colis revenus » (STOCKS-RETOURS-1202). Les données viennent de l'entrepôt (Futurlog), relevées par le service
// deux fois par jour ; l'équipe lit, rien ne s'écrit d'ici. États du retour dans les mots de l'équipe, jamais le libellé brut de l'entrepôt.
// Gardé par lib/mots-equipe.ts (lib/logistique.spec.ts) et par scripts/verifier-mots-equipe.ts sur les pages rendues. Aucun import exécutable.

export const STOCKS = {
  titre: 'Stocks',
  ongletNavigateur: 'Stocks · SAV Brow.X',
  intro: 'Le stock de chaque produit à l’entrepôt, tel que le service l’a lu. Disponible : ce qui peut partir ; réservé : déjà promis à des commandes.',
  chargement: 'Chargement des stocks',
  filtres: { recherche: 'Chercher', rechercheAide: 'Nom, code ou code-barres du produit', ruptures: 'Ruptures seulement', tri: 'Trier par', appliquer: 'Filtrer', effacer: 'Tout afficher' },
  tris: { disponible: 'Disponible, du plus bas', code: 'Code produit', reserve: 'Réservé, du plus haut' },
  colonnes: { produit: 'Produit', disponible: 'Disponible', reserve: 'Réservé', etat: 'État', lots: 'Lots' },
  rupture: 'Rupture',
  bas: 'Bas',
  inconnu: 'Inconnu',
  lots: (n: number): string => (n === 1 ? '1 lot' : `${n} lots`),
  lot: { numero: 'Lot', quantite: 'Quantité', dateLimite: 'À vendre avant' },
  sansLot: 'Aucun lot',
  sansNumero: 'sans numéro',
  nombre: (n: number): string => (n === 1 ? '1 produit' : `${n.toLocaleString('fr-FR')} produits`),
  ruptures: (n: number): string => (n === 1 ? 'dont 1 en rupture' : `dont ${n.toLocaleString('fr-FR')} en rupture`),
  vide: 'Le service n’a pas encore lu les stocks de l’entrepôt. Ils apparaîtront après la prochaine tournée.',
  videFiltre: 'Aucun produit ne correspond à ces filtres.',
  indisponible: 'Les stocks n’ont pas pu être lus. Rechargez la page dans un instant.',
  nomsAbsents: 'Les noms de la boutique n’ont pas encore été lus : les produits sont nommés par leur code d’entrepôt.',
  nomsLusLe: (date: string): string => `Noms lus à la boutique ${date}.`,
  nonRelie: 'non relié à la boutique',
  voirFiche: 'Voir la fiche du produit',
} as const;

export const COLIS_REVENUS = {
  titre: 'Colis revenus',
  ongletNavigateur: 'Colis revenus · SAV Brow.X',
  intro: 'Les retours des clientes, de l’annonce jusqu’à la remise en stock à l’entrepôt. Le service les relit à chaque tournée sur 90 jours.',
  chargement: 'Chargement des colis revenus',
  filtres: { etat: 'État', tous: 'Tous', recherche: 'Chercher', rechercheAide: 'N° de commande', appliquer: 'Filtrer', effacer: 'Tout afficher' },
  colonnes: { commande: 'Commande', etat: 'État', annonce: 'Annoncé le', revenu: 'Revenu le', transporteur: 'Transporteur', suivi: 'N° de suivi', articles: 'Articles', demande: 'Demande' },
  pasEncore: 'pas encore',
  // RETOUR-DETAIL-1228 : compté à l'entrepôt une fois le colis arrivé, annoncé par la cliente avant.
  articles: (revenus: number | null, abimes: number | null): string => {
    if (revenus === null) return 'inconnu';
    const r = revenus === 1 ? '1 article reçu' : `${revenus} articles reçus`;
    return abimes === null || abimes === 0 ? r : `${r}, dont ${abimes} abîmé${abimes > 1 ? 's' : ''}`;
  },
  annonces: (n: number): string => (n === 1 ? '1 article annoncé' : `${n} articles annoncés`),
  aVerifier: (n: number): string => (n === 1 ? '1 à vérifier' : `${n} à vérifier`),
  detail: {
    recu: (n: number): string => (n === 1 ? 'reçu' : `${n} reçus`),
    abime: (n: number): string => (n === 1 ? '1 abîmé' : `${n} abîmés`),
    annonce: 'annoncé, pas encore arrivé',
    pasCompte: 'dans la liste de l’entrepôt, mais pas compté comme reçu',
    inconnu: 'quantité non précisée',
    sansReference: 'Article sans référence',
    futurlog: 'Ouvrir MyFuturLog',
    futurlogAide: (suivi: string): string => `Cherchez le n° ${suivi} dans MyFuturLog.`,
  },
  voirDemande: 'Voir la demande',
  aucuneDemande: 'aucune',
  transporteurInconnu: 'non précisé',
  nombre: (n: number): string => (n === 1 ? '1 retour' : `${n.toLocaleString('fr-FR')} retours`),
  vide: 'Le service n’a pas encore lu les retours de l’entrepôt. Ils apparaîtront après la prochaine tournée.',
  videFiltre: 'Aucun retour ne correspond à ces filtres.',
  indisponible: 'Les colis revenus n’ont pas pu être lus. Rechargez la page dans un instant.',
} as const;

// États du retour (StateCode de l'entrepôt) : 200 annoncé, 210 en cours de livraison (relevé le 2026-12-28), 215 livré à l'entrepôt, 300 remis en stock ; tout autre code : « Autre état », jamais le
// libellé brut. L'ordre est celui du parcours d'un retour.
export const ETATS_RETOUR = ['annonce', 'en_route', 'livre', 'en_stock', 'autre'] as const;
export type EtatRetour = (typeof ETATS_RETOUR)[number];
export const ETAT_RETOUR: Readonly<Record<EtatRetour, string>> = {
  annonce: 'Retour annoncé',
  en_route: 'Retour en cours de livraison',
  livre: 'Retour livré à l’entrepôt',
  en_stock: 'Remis en stock',
  autre: 'Autre état',
};
// Clés d'adresse (filtre ?etat=) : en mots simples, sans tiret bas.
export const CLE_ETAT_RETOUR: Readonly<Record<EtatRetour, string>> = { annonce: 'annonce', en_route: 'en-route', livre: 'livre', en_stock: 'en-stock', autre: 'autre' };

// Dernière lecture réussie du service, ou jamais.
export const LECTURE = {
  le: (date: string): string => `Lu à l’entrepôt ${date}.`,
  jamais: 'Pas encore lu à l’entrepôt.',
  ancienne: 'La dernière lecture date de plus de 40 heures : la lecture suivante a pu échouer.',
} as const;

// Retours montrés sur la fiche cliente, la page d'une commande et celle d'une demande (RETOURS-FICHE-1202) : même état en pastille que « Colis revenus ».
export const RETOUR_FICHE = {
  colonne: 'Retour',
  titre: 'Retour',
  enCours: (n: number): string => (n === 1 ? '1 retour en cours' : `${n} retours en cours`),
  revenuLe: (date: string): string => `revenu le ${date}`,
  pasEncoreRevenu: 'pas encore revenu',
  voir: 'Voir dans Colis revenus',
  champs: { annonce: 'Annoncé le', revenu: 'Revenu le', etat: 'État', transporteur: 'Transporteur', suivi: 'N° de suivi', articles: 'Articles', lecture: 'Dernière lecture' },
} as const;

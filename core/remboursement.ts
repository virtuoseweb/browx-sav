// Fiche de feu vert du remboursement (H9, tranche 5 du plan de construction ; registre docs/decisions-delegation.md, « Principes communs, feu vert,
// version 1 » et « Série 4 · Règles d'argent, e-mail 19 »). Fonctions PURES : liste fermée des règles de montant, calcul du montant proposé en
// centimes, conclusion « un remboursement est dû » sur des faits en codes, contrôle du motif de refus. Le service ne rembourse jamais : il prépare la
// fiche, une personne rembourse dans Shopify. Aucun appel d'écriture vers Shopify n'existe dans ce module ni ailleurs pour la fiche.
// Isolement : ce module n'est importé ni par core/route.ts ni par core/moteur.ts (il n'entre pas dans la version du routeur, jobs/passage.ts
// fichiersDeVersion) ; il lit seulement le lexique (core/route/lexiques.ts lire) pour la demande de remboursement.
import { lire } from './route/lexiques.ts';
import { plier } from './route/texte.ts';
import { STATUTS_PAYES } from './route/statuts-financiers.ts';

// Règles de montant du registre (liste fermée, e-mail 19) ; `sans_regle` : demande lue, aucune règle applicable (« Un colis bloqué sans motif lu donne
// une fiche sans règle », modèle REMBOURSEMENT_DEMANDE_TRANSMISE).
export const REGLES_REMBOURSEMENT = [
  'annulation_avant_expedition', 'perte_choix', 'point_relais_trop_tard', 'non_retire_revenu', 'retractation_refus', 'erreur_produit_gardee',
  'produit_endommage', 'express_retard', 'sans_regle',
] as const;
export type RegleRemboursement = (typeof REGLES_REMBOURSEMENT)[number];

// États d'une fiche. `a_valider` : attend le feu vert ; `a_faire_shopify` : feu vert donné, la personne rembourse elle-même dans Shopify ; `faite` : la
// personne dit l'avoir fait ; `refusee` : refusée avec un motif ; `sans_objet` (migration 0047, lot C) : close parce qu'elle n'a plus lieu d'être, rien
// n'est remboursé. Une fiche simulée (ombre) reste `a_valider` (CHECK de la migration 0046) : aucun geste.
export const ETATS_FICHE = ['a_valider', 'a_faire_shopify', 'faite', 'refusee', 'sans_objet'] as const;
export type EtatFiche = (typeof ETATS_FICHE)[number];
export const ETATS_OUVERTS: readonly EtatFiche[] = ['a_valider', 'a_faire_shopify'];

// Montants lus (centimes). Absent ou null : non lu ; le montant proposé est alors null et le manque est écrit sur la fiche. Lot D (REMBOURSEMENT-MONTANTS-LUS) :
// total payé, produits, port et déjà remboursé viennent de la lecture dédiée d'une commande (connectors/shopify.ts montantsDeCommande, montantsPourFiche
// ci-dessous) ; prix de ligne, différence de prix, ligne d'expédition et frais de retour du pays restent non lus (leurs règles ne sont jamais conclues).
export interface MontantsLus {
  totalPaye?: number | null; // totalPriceSet
  portInitial?: number | null; // shippingLines, port payé à la commande
  produits?: number | null; // somme des lignes de produits payées
  fraisRetourPays?: number | null; // frais de retour du pays (réglage à renseigner)
  prixLigne?: number | null; // prix payé de la ligne en cause
  differencePrix?: number | null; // différence de prix entre le produit commandé et le produit gardé
  ligneExpedition?: number | null; // ligne d'expédition express
  dejaRembourse?: number | null; // totalRefundedSet au moment de la fiche
  // Lot D : lecture faite mais montants qui ne tiennent pas ensemble (montants_incoherents) ou commande non payée (commande_non_payee) : aucun montant
  // ferme, la personne le fixe elle-même dans Shopify, le manque dit pourquoi.
  // devise_paiement : la cliente a payé dans une autre devise que l'euro (Order.presentmentCurrencyCode) ; shopMoney reste en euros et Shopify rembourse
  // dans la devise payée : aucun montant ferme en euros.
  incoherence?: 'montants_incoherents' | 'commande_non_payee' | 'devise_paiement' | null;
}
// `deja_rembourse_partiel` : une somme a déjà été remboursée sur la commande ; aucun montant ferme n'est proposé (registre, « Feu vert, version 1 » : on
// garde le déjà remboursé et on confirme la différence, revue argent P5). `total_paye` sur une règle qui ne lit pas le total : le plafond « reste à
// rembourser » n'a pas pu être vérifié (revue argent P4).
export const MANQUES = ['total_paye', 'port_initial', 'produits', 'frais_retour_pays', 'prix_ligne', 'difference_prix', 'ligne_expedition', 'deja_rembourse', 'depasse_le_reste', 'montant_negatif', 'deja_rembourse_partiel',
  'montants_incoherents', 'commande_non_payee', 'devise_paiement'] as const;
export type Manque = (typeof MANQUES)[number];

// Formule de chaque règle (registre, tableau « Montant proposé ») : les montants qu'elle lit, et leur combinaison.
export const FORMULES: Readonly<Record<RegleRemboursement, { lit: readonly Exclude<Manque, 'deja_rembourse' | 'depasse_le_reste' | 'montant_negatif' | 'deja_rembourse_partiel' | 'montants_incoherents' | 'commande_non_payee' | 'devise_paiement'>[]; calcul: (m: Required<MontantsLus>) => number | null }>> = {
  annulation_avant_expedition: { lit: ['total_paye'], calcul: (m) => m.totalPaye },
  perte_choix: { lit: ['total_paye'], calcul: (m) => m.totalPaye },
  point_relais_trop_tard: { lit: ['total_paye'], calcul: (m) => m.totalPaye },
  non_retire_revenu: { lit: ['total_paye', 'port_initial'], calcul: (m) => m.totalPaye! - m.portInitial! },
  retractation_refus: { lit: ['produits', 'frais_retour_pays'], calcul: (m) => m.produits! - m.fraisRetourPays! },
  erreur_produit_gardee: { lit: ['difference_prix'], calcul: (m) => m.differencePrix },
  produit_endommage: { lit: ['prix_ligne'], calcul: (m) => m.prixLigne },
  express_retard: { lit: ['ligne_expedition'], calcul: (m) => m.ligneExpedition },
  sans_regle: { lit: [], calcul: () => null },
};

const CHAMP: Readonly<Record<string, Exclude<keyof MontantsLus, 'incoherence'>>> = {
  total_paye: 'totalPaye', port_initial: 'portInitial', produits: 'produits', frais_retour_pays: 'fraisRetourPays', prix_ligne: 'prixLigne',
  difference_prix: 'differencePrix', ligne_expedition: 'ligneExpedition',
};
const lu = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isSafeInteger(v);

// Montant proposé : null tant qu'un montant lu par la formule manque (chaque manque nommé), négatif, ou au-delà de ce qui reste à rembourser (total payé
// moins déjà remboursé, quand les deux sont lus). `sans_regle` : jamais de montant, la personne le fixe elle-même dans Shopify.
export function montantPropose(regle: RegleRemboursement, m: MontantsLus): { centimes: number | null; manques: Manque[] } {
  const f = FORMULES[regle];
  const manques: Manque[] = f.lit.filter((k) => !lu(m[CHAMP[k]!]));
  if (!lu(m.dejaRembourse)) manques.push('deja_rembourse');
  if (regle !== 'sans_regle' && !f.lit.includes('total_paye') && !lu(m.totalPaye)) manques.push('total_paye');
  // Lecture faite mais inutilisable : la raison seule (les montants ont été lus, ils ne sont pas « non lus »), plus le déjà remboursé s'il manque.
  if (m.incoherence === 'montants_incoherents' || m.incoherence === 'commande_non_payee' || m.incoherence === 'devise_paiement') return { centimes: null, manques: [...(lu(m.dejaRembourse) ? [] : ['deja_rembourse' as const]), m.incoherence] };
  if (lu(m.dejaRembourse) && m.dejaRembourse > 0) return { centimes: null, manques: [...manques, 'deja_rembourse_partiel'] };
  if (f.lit.some((k) => !lu(m[CHAMP[k]!]))) return { centimes: null, manques };
  const plein = { totalPaye: null, portInitial: null, produits: null, fraisRetourPays: null, prixLigne: null, differencePrix: null, ligneExpedition: null, dejaRembourse: null, incoherence: null, ...m };
  const c = f.calcul(plein);
  if (c === null) return { centimes: null, manques };
  if (c < 0) return { centimes: null, manques: [...manques, 'montant_negatif'] };
  if (lu(m.totalPaye) && lu(m.dejaRembourse) && c > m.totalPaye - m.dejaRembourse) return { centimes: null, manques: [...manques, 'depasse_le_reste'] };
  return { centimes: c, manques };
}

// Faits d'une conclusion, en codes : jamais un texte de la cliente gardé (le texte n'est lu que par le lexique, ici).
export interface FaitsRemboursement {
  texte: string; // unité de messages de la cliente (lue par le lexique, jamais gardée)
  numero: string | null; // n° retenu par le routeur ('#15400')
  voie1: boolean; // même adresse que la commande, expéditeur authentifié, sans Reply-To différent (registre : toute promesse d'argent exige la voie 1)
  commande: { annulee: boolean; remboursement: boolean; articleRembourse: boolean; etat: number; colise: boolean; fulfillment: string } | null;
}
export interface Conclusion { regle: RegleRemboursement; commande: string }

// « Un remboursement est dû » (ombre seulement aujourd'hui) : une demande de remboursement lue, ni question de suivi ni refus explicite, une commande
// ancrée, la voie 1, rien déjà remboursé (une seconde demande sur une commande remboursée va à l'équipe). Règles lisibles sur les faits du service :
//  - commande annulée, rien d'expédié dans Shopify (UNFULFILLED) et aucun colis chez Futurlog (états 1, 25, ou 6 sans colis) : annulation avant
//    expédition (registre, e-mail 25 : « État 1 : annulation chez Futurlog puis dans Shopify, puis fiche ») ;
//  - sinon : fiche « sans règle ».
// Jamais « colis non retiré, revenu » sur l'état Futurlog 70 : 70 veut dire « Disponible au point de retrait » (docs/capacites-sav.md), pas « revenu » ;
// la règle exige la preuve du retour (GetReturns) et le choix de la cliente, jamais après un « trop tard » envoyé (registre, e-mail 26), faits non lus
// ici (revue argent P1). Les autres règles (perte, point relais trop tard, non retiré revenu, rétractation, erreur gardée, produit endommagé, express)
// demandent un choix de la cliente, des photos ou une lecture absente : jamais conclues ici (suite REMBOURSEMENT-REGLES-CONVERSATION).
const ETATS_AVANT_COLISAGE: readonly number[] = [1, 25, 6];
// Question de suivi (« Où en est mon remboursement », règle T44 et T45 du registre) et refus explicite : aucune fiche. Lus sur le texte replié
// (core/route/texte.ts plier : apostrophes retirées, ponctuation et espaces fines en espaces, lettres doublées réduites).
const STATUT: readonly RegExp[] = [
  /\bou en (est|sont)\b(?: \S+){0,3}? rembours/,
  /\bquand\b(?: \S+){0,4}? rembours/,
  /\b(toujours|encore|jamais) (pas |rien )?(ete |eu |recu )?(de |d |mon |le |du |votre )?rembours/,
  /\b(efectuee?s?|faits?|procedee?s?|lancee?s?|validee?s?) (le |au |mon |du |a mon )?rembours/, // participes passés seuls : « procéder au », « faites le remboursement » sont des demandes
  /\b(statut|suivi|nouvele)s? (de |du |d )?(mon |le )?rembours/,
];
const REFUS: readonly RegExp[] = [
  /\b(veux|veut|voulons|voudrais|souhaite|souhaitons|souhaiterais|demande|desire)\w* (pas|plus|surtout pas|aucunement) (a |d |de |etre |detre |me |faire |un |dun |du )*rembours/,
  /\bsurtout pas (de |d |un |me |etre |detre )*rembours/,
  /\bpas (besoin|la peine) (de |d |me |etre |detre |un |dun )*rembours/,
  /\bsans rembours/,
];
export function conclureRemboursement(f: FaitsRemboursement): Conclusion | null {
  if (f.numero === null || f.commande === null || !f.voie1) return null;
  if (!lire(f.texte).remboursement) return null;
  const replie = plier(f.texte);
  if (STATUT.some((r) => r.test(replie)) || REFUS.some((r) => r.test(replie))) return null;
  const c = f.commande;
  if (c.remboursement || c.articleRembourse) return null;
  if (c.annulee && c.fulfillment === 'UNFULFILLED' && !c.colise && ETATS_AVANT_COLISAGE.includes(c.etat)) return { regle: 'annulation_avant_expedition', commande: f.numero };
  return { regle: 'sans_regle', commande: f.numero };
}

// Motif d'un refus : obligatoire, 3 à 500 caractères après nettoyage des espaces. Il reste dans la fiche, jamais dans un journal ni dans le rapport.
export const MOTIF_REFUS_MIN = 3;
export const MOTIF_REFUS_MAX = 500;
export function motifRefus(brut: string): string | null {
  const m = brut.replace(/\s+/g, ' ').trim();
  return m.length >= MOTIF_REFUS_MIN && m.length <= MOTIF_REFUS_MAX ? m : null;
}

// Montant en euros pour l'écran (« 12,50 € »), depuis des centimes.
export function euros(centimes: number): string {
  const s = Math.abs(centimes);
  return `${centimes < 0 ? '-' : ''}${Math.floor(s / 100)},${String(s % 100).padStart(2, '0')} €`;
}

// --- Lot D : montants lus dans Shopify (REMBOURSEMENT-MONTANTS-LUS) et relecture (REMBOURSEMENT-RELECTURE) ---

// Lecture des montants d'une commande, forme rendue par connectors/shopify.ts (MontantsShopify) ; aucune dépendance du cœur vers le connecteur.
export interface LectureMontants {
  devise: string | null; // Order.currencyCode : devise de la boutique, celle de chaque shopMoney
  devisePaiement: string | null; // Order.presentmentCurrencyCode : devise payée par la cliente
  devisesLues: readonly string[];
  taxesIncluses: boolean | null;
  statutFinancier: string | null;
  totalPaye: number | null;
  sousTotal: number | null;
  remises: number | null;
  taxes: number | null;
  dejaRembourse: number | null;
  port: number | null;
  remboursements: readonly { montant: number | null }[] | null;
  lignes: readonly { total: number | null }[] | null;
}

// Statuts financiers où un paiement a été encaissé (core/route/statuts-financiers.ts) ; les autres : aucun montant ferme.
export { STATUTS_PAYES };
export const DEVISE_BOUTIQUE = 'EUR'; // docs/capacites-sav.md §1 : boutique en euros

const entierLu = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

// Pourquoi une lecture ne donne pas de montant ferme ; null : tout est lu et tient ensemble. Règles, toutes en centimes :
//  0. devise payée par la cliente (presentmentCurrencyCode) = EUR, sinon devise_paiement (shopMoney est toujours en devise de boutique : contrôler la
//     seule devise de shopMoney ne dirait rien d'un paiement en francs suisses) ;
//  1. devise de la commande et de chaque montant lu = EUR ;
//  2. total payé, produits (sous-total après remises), remises, déjà remboursé et port lus (port : lignes d'expédition toutes lues) ; taxes lues si
//     elles ne sont pas comprises dans les prix ;
//  3. produits + port (+ taxes hors prix) = total payé, au centime ;
//  4. lignes toutes lues : leur somme (remises de ligne et de code comprises) est au moins le sous-total, et l'écart (remises de commande) ne dépasse
//     pas les remises lues ;
//  5. déjà remboursé au plus le total payé ; s'il y a moins de 5 remboursements, leur somme est le déjà remboursé ;
//  6. statut financier payé (STATUTS_PAYES), sinon commande_non_payee.
export function incoherenceDe(l: LectureMontants): 'montants_incoherents' | 'commande_non_payee' | 'devise_paiement' | null {
  if (l.devisePaiement !== DEVISE_BOUTIQUE) return 'devise_paiement';
  if (l.devise !== DEVISE_BOUTIQUE || l.devisesLues.some((d) => d !== DEVISE_BOUTIQUE)) return 'montants_incoherents';
  const { totalPaye, sousTotal, remises, dejaRembourse, port } = l;
  if (!entierLu(totalPaye) || !entierLu(sousTotal) || !entierLu(remises) || !entierLu(dejaRembourse) || !entierLu(port) || l.taxesIncluses === null) return 'montants_incoherents';
  if (!l.taxesIncluses && !entierLu(l.taxes)) return 'montants_incoherents';
  if (sousTotal + port + (l.taxesIncluses ? 0 : l.taxes!) !== totalPaye) return 'montants_incoherents';
  if (l.lignes === null || !l.lignes.every((x) => entierLu(x.total))) return 'montants_incoherents';
  const lignes = l.lignes.reduce((a, x) => a + x.total!, 0);
  if (lignes < sousTotal || lignes - sousTotal > remises) return 'montants_incoherents';
  if (dejaRembourse > totalPaye) return 'montants_incoherents';
  if (l.remboursements !== null) {
    if (!l.remboursements.every((r) => entierLu(r.montant))) return 'montants_incoherents';
    if (l.remboursements.reduce((a, r) => a + r.montant!, 0) !== dejaRembourse) return 'montants_incoherents';
  }
  if (l.statutFinancier === null || !STATUTS_PAYES.includes(l.statutFinancier)) return 'commande_non_payee';
  return null;
}

// Montants d'une fiche depuis une lecture. Lecture absente (indisponible, hors budget, commande introuvable) : seul le déjà remboursé connu du routeur
// (`dejaConnu`, 0 quand la commande n'a aucun remboursement) est gardé, chaque autre montant est un manque. Lecture incohérente : aucun montant ferme,
// le déjà remboursé lu reste gardé (référence de la relecture), l'incohérence est nommée.
export function montantsPourFiche(l: LectureMontants | null, dejaConnu: number | null): MontantsLus {
  if (l === null) return { dejaRembourse: dejaConnu };
  const raison = incoherenceDe(l);
  const deja = entierLu(l.dejaRembourse) ? l.dejaRembourse : dejaConnu;
  if (raison !== null) return { dejaRembourse: deja, incoherence: raison };
  return { totalPaye: l.totalPaye, produits: l.sousTotal, portInitial: l.port, dejaRembourse: deja };
}

// Relecture du déjà remboursé (registre, « Feu vert, version 1 » : « Le service relit la somme remboursée et confirme la différence, jamais le total »).
//  - « Je valide » : une somme relue différente de celle gardée à la création veut dire que la fiche est périmée (quelqu'un a remboursé depuis) :
//    validation refusée, la personne relit la commande dans Shopify.
//  - « Je l'ai fait dans Shopify » : la différence relue moins gardée est ce qui vient d'être remboursé ; nulle ou négative, rien n'a été remboursé
//    depuis la fiche : le geste est refusé.
//  - Lecture indisponible (relu null) ou somme gardée inconnue : `non_relu`, le geste passe et l'écran le dit (aucune vérification faite).
export type ConstatRelecture = { constat: 'non_relu' } | { constat: 'inchange' } | { constat: 'perimee'; relu: number } | { constat: 'difference'; centimes: number } | { constat: 'rien_rembourse' };
export function constatRelecture(geste: 'valider' | 'faite', garde: number | null, relu: number | null): ConstatRelecture {
  if (!entierLu(garde) || !entierLu(relu)) return { constat: 'non_relu' };
  if (geste === 'valider') return relu === garde ? { constat: 'inchange' } : { constat: 'perimee', relu };
  return relu > garde ? { constat: 'difference', centimes: relu - garde } : { constat: 'rien_rembourse' };
}

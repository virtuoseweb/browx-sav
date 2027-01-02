// Fiche de feu vert du remboursement (H9, tranche 5 du plan de construction ; registre docs/decisions-delegation.md, « Principes communs, feu vert,
// version 1 » et « Série 4 · Règles d'argent, e-mail 19 »). Fonctions PURES : liste fermée des règles de montant, calcul du montant proposé en
// centimes, conclusion « un remboursement est dû » sur des faits en codes, contrôle du motif de refus. H13 (2026-11-20) : le remboursement a sa propre
// position (`geste_remboursement`, core/gestes-positions.ts ; absente = validation par une personne, comportement d'avant) ; le service ne rembourse
// lui-même que si `remboursementPermis` (ci-dessous) l'accepte : preuve du premier appel posée (ou « Je valide » cliqué : premier clic vaut preuve), version d'API, relecture juste avant, plafonds, et une
// fiche dans le périmètre réglé (`remboursement_perimetre`, défaut : née d'une annulation faite par le service). Aucun appel d'écriture dans ce module.
// Isolement : ce module n'est importé ni par core/route.ts ni par core/moteur.ts (il n'entre pas dans la version du routeur, jobs/passage.ts
// fichiersDeVersion) ; il lit seulement le lexique (core/route/lexiques.ts lire) pour la demande de remboursement.
import { lire } from './route/lexiques.ts';
import { plier } from './route/texte.ts';
import { STATUTS_PAYES } from './route/statuts-financiers.ts';
import { porteReponseGeste } from './gestes.ts';
import type { MotifPorte, ReglagesPorte } from './gestes.ts';
import { SANS_PLAFOND } from './gestes-positions.ts';
import type { PerimetreRemboursement, PlafondRemboursement, PositionGeste } from './gestes-positions.ts';

// Règles de montant du registre (liste fermée, e-mail 19) ; `sans_regle` : demande lue, aucune règle applicable (« Un colis bloqué sans motif lu donne
// une fiche sans règle », modèle REMBOURSEMENT_DEMANDE_TRANSMISE).
export const REGLES_REMBOURSEMENT = [
  'annulation_avant_expedition', 'perte_choix', 'point_relais_trop_tard', 'non_retire_revenu', 'retractation_refus', 'erreur_produit_gardee',
  'produit_endommage', 'express_retard', 'sans_regle', 'demande_equipe',
] as const;
export type RegleRemboursement = (typeof REGLES_REMBOURSEMENT)[number];

// États d'une fiche. `a_valider` : attend le feu vert ; `a_faire_shopify` : feu vert donné, la personne rembourse elle-même dans Shopify ; `faite` : la
// personne dit l'avoir fait ; `refusee` : refusée avec un motif ; `sans_objet` (migration 0047, lot C) : close parce qu'elle n'a plus lieu d'être, rien
// n'est remboursé. Une fiche simulée (ombre) reste `a_valider` (CHECK de la migration 0046) : aucun geste.
// H13 : `rembourse_en_cours` (intention écrite, un seul appel refundCreate réservé ; jamais repris par un second passage) et `ambigu` (issue inconnue,
// jamais rejouée, close par une personne ou par la relecture de totalRefundedSet).
export const ETATS_FICHE = ['a_valider', 'a_faire_shopify', 'faite', 'refusee', 'sans_objet', 'rembourse_en_cours', 'ambigu'] as const;
export type EtatFiche = (typeof ETATS_FICHE)[number];
export const ETATS_OUVERTS: readonly EtatFiche[] = ['a_valider', 'a_faire_shopify'];
// États qui tiennent la place de la commande (index unique fiches_remboursement_ouverte, migration 0053) : ouverts, plus les deux états du service.
export const ETATS_TENANT_LA_COMMANDE: readonly EtatFiche[] = ['a_valider', 'a_faire_shopify', 'rembourse_en_cours', 'ambigu'];
// Règles que le service peut rembourser lui-même (H13, « plus aucune fermeture en dur », PD-REMBOURSEMENT-AUTO du 2026-11-23) : celles dont un chemin du
// code fait naître la fiche sur des faits relus ET dont le montant se calcule en entier par le code depuis Shopify, relu juste avant l'appel :
//  - annulation avant expédition : total payé d'une commande annulée non expédiée (né d'une annulation, jobs/actions.ts, ou d'une demande lue) ;
//  - produit endommagé : prix payé de la ligne en cause (né des photos lues conformes, core/preparation.ts ficheDeDecision), seulement quand la ligne
//    se déduit des faits Shopify (une seule ligne de produit, quantité 1, taxes comprises : prixLigneUnique ci-dessous) ; sinon le prix de la ligne
//    reste un manque, la fiche n'a pas de montant et attend une personne.
// Restées à confirmer, et pourquoi (docs/decisions-delegation.md, « Remboursement exécutable par règle ») : perte_choix, point_relais_trop_tard,
// non_retire_revenu, retractation_refus (aucun chemin ne fait naître leur fiche : choix de la cliente ou retour non relus ; frais de retour du pays non
// renseignés), erreur_produit_gardee (le produit reçu n'est pas dans Shopify : différence de prix non calculable), express_retard (ligne d'expédition
// et date de livraison non lues), sans_regle (aucun montant par définition). « Article manquant » n'est pas une règle de remboursement du registre :
// un manque prouvé mène au renvoi. Être exécutable ne fait rien à soi seul : position, périmètre, preuve du premier appel, plafonds et relecture jugent.
export const REGLES_EXECUTABLES: readonly RegleRemboursement[] = ['annulation_avant_expedition', 'produit_endommage'];
// Remboursement à l'initiative d'une personne de l'équipe (bouton « Rembourser » de la page d'une demande, demande de Brow.X du 2026-12-19) : le
// montant est saisi par la personne (remboursement partiel permis), jamais calculé par une règle ; motif et auteur gardés sur la fiche. Exécutable par
// le service AU CLIC seulement (position « à confirmer », « Je valide » cliqué) : jamais en automatique, quel que soit le réglage ; dans le périmètre
// quel que soit `remboursement_perimetre` (elle vient d'une personne). Aucune confirmation à la cliente (pas de modèle écrit par Brow.X) : la personne
// lui écrit. Hors de REGLES_EXECUTABLES : elle n'entre ni dans le périmètre décrit aux Réglages ni dans la planification de T53 ou T63.
export const REGLE_EQUIPE = 'demande_equipe' as const satisfies RegleRemboursement;
// Règles que le service relit et peut rembourser (store/remboursements.ts fichesARembourser, remboursementPermis, lib/gestes-ecran.ts modeRemboursement).
export const REGLES_DU_SERVICE: readonly RegleRemboursement[] = [...REGLES_EXECUTABLES, REGLE_EQUIPE];
// Statuts financiers où la personne peut encore rembourser une partie : payée, ou déjà remboursée en partie.
export const STATUTS_REMBOURSABLES_EQUIPE: readonly string[] = ['PAID', 'PARTIALLY_REFUNDED'];
// Confirmation à la cliente de chaque règle exécutable (jamais d'argent rendu par le service sans pouvoir le dire, et jamais un texte faux : T53 dit
// « annulée et remboursée », T63 « remboursement du produit »). Une seule par fil (index des envois).
export const CONFIRMATION_DE_REGLE: Readonly<Partial<Record<RegleRemboursement, 'T53' | 'T63'>>> = { annulation_avant_expedition: 'T53', produit_endommage: 'T63' };
export const CODES_CONFIRMATION: readonly ('T53' | 'T63')[] = ['T53', 'T63'];
// Flux de chaque règle (core/flux.ts FLUX, interrupteur `marche_<flux>`) : coupé, le service ne rembourse pas la fiche. L'annulation n'en a pas : elle suit
// le geste d'annulation, déjà fait par le service.
export const FLUX_DE_REGLE: Readonly<Partial<Record<RegleRemboursement, string>>> = { produit_endommage: 'produit_defectueux' };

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
  demande_equipe: { lit: [], calcul: () => null }, // montant saisi par la personne (montantDemandeEquipe), jamais calculé ici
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
  lignes: readonly { total: number | null; quantite?: number | null }[] | null;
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
  const ligne = prixLigneUnique(l);
  return { totalPaye: l.totalPaye, produits: l.sousTotal, portInitial: l.port, dejaRembourse: deja, ...(ligne === null ? {} : { prixLigne: ligne }) };
}

// Prix payé de LA ligne en cause (règle produit_endommage, registre : « Prix payé de la ligne »), calculé par le code sur une lecture cohérente
// (incoherenceDe null) : seulement quand la ligne se déduit des faits Shopify, sans rien lire du message de la cliente. Une seule ligne de produit de
// quantité 1, taxes comprises dans les prix : le prix payé est le sous-total (subtotalPriceSet : lignes après TOUTES les remises, de ligne, de code et
// de commande ; sans le port). Plusieurs lignes, quantité supérieure à 1 (quelle unité ?), quantité illisible, taxes hors prix : null (manque
// `prix_ligne`), la fiche attend une personne qui fixe le montant dans Shopify.
export function prixLigneUnique(l: LectureMontants): number | null {
  if (incoherenceDe(l) !== null || l.taxesIncluses !== true || l.lignes === null || l.lignes.length !== 1) return null;
  if (l.lignes[0]!.quantite !== 1 || !entierLu(l.sousTotal) || l.sousTotal <= 0) return null;
  return l.sousTotal;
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

// --- H13 : remboursement par le service (h13-fonctionnel.md §5 et corrections 1, 3, 4, 7, 13) ---

// Montant envoyé à refundCreate : `OrderTransactionInput.amount` est un `Money!`, chaîne décimale sans devise (« 12.50 »), jamais un objet (correction 1).
export function montantShopify(centimes: number): string {
  if (!Number.isSafeInteger(centimes) || centimes <= 0) throw new Error('montant : centimes invalides');
  return `${Math.floor(centimes / 100)}.${String(centimes % 100).padStart(2, '0')}`;
}

// Version de l'API Shopify écrite par le passage (correction 7) : `@idempotent` existe à partir de 2026-01 ; inférieure ou illisible : aucun appel.
export function versionApiPermise(version: string | null): boolean {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(version ?? '');
  return m !== null && Number(m[1]) * 100 + Number(m[2]) >= 202601;
}

// Statut financier relu après orderCancel (correction 3) : un paiement seulement autorisé est LIBÉRÉ par l'annulation (VOIDED), il n'y a rien à
// rembourser et aucune fiche ne naît ; payé : fiche de remboursement ; tout autre statut : l'équipe.
export function apresAnnulation(statutFinancier: string | null): 'fiche' | 'paiement_libere' | 'equipe' {
  if (statutFinancier === 'VOIDED') return 'paiement_libere';
  if (statutFinancier === 'PAID') return 'fiche';
  return 'equipe';
}

export interface EntreeRemboursement {
  position: 'coupe' | 'confirme' | 'auto';
  perimetre: PerimetreRemboursement; // remboursement_perimetre (core/gestes-positions.ts) ; illisible : le défaut étroit
  preuve: boolean; // preuve_refundcreate posée
  versionApi: string | null; // version utilisée par le passage
  clicDonne: boolean; // confirmé : « Rembourser maintenant » cliqué sur une fiche qui montrait T53
  fiche: {
    regle: RegleRemboursement;
    etat: EtatFiche;
    montantProposeCentimes: number | null;
    manques: readonly string[];
    dejaRembourseCentimes: number | null; // totalRefundedSet gardé
    gesteId: number | null; // lien vers l'annulation du service (correction 4)
    gesteFait: boolean; // ce geste est à l'état `fait` (orderCancel relu)
  };
  relu: {
    annulee: boolean;
    statutFinancier: string | null;
    remboursable: boolean; // Order.refundable
    devisePaiement: string | null; // presentmentCurrencyCode
    dejaRembourseCentimes: number | null; // totalRefundedSet relu
    suggereCentimes: number | null; // suggestedRefund.amountSet
    transactions: readonly { gateway: string | null; parentId: string | null; maxCentimes: number | null }[]; // suggestedTransactions remboursables
    // Règle de ligne (produit_endommage) : montant recalculé par le code sur les montants relus juste avant l'appel (montantsPourFiche puis
    // montantPropose, la même règle qu'à la création de la fiche) ; absent ou différent du montant de la fiche : la commande a changé, rien.
    montantRecalculeCentimes?: number | null;
  };
  plafonds: { parRemboursementCentimes: PlafondRemboursement; parJourCentimes: PlafondRemboursement };
  sommeDuJourCentimes: number; // faites par le service + en cours + ambiguës (correction 13)
}
export type RefusRemboursement =
  | 'position_coupee' | 'sans_preuve' | 'version_api' | 'etat_fiche' | 'regle_non_executable' | 'montant_absent' | 'hors_annulation_du_service'
  | 'clic_manquant' | 'non_annulee' | 'non_payee' | 'non_remboursable' | 'devise' | 'deja_rembourse' | 'montant_change' | 'plusieurs_paiements'
  | 'plafond_vide' | 'plafond_depasse' | 'plafond_atteint' | 'commande_annulee' | 'depasse_le_reste';
export type PermissionRemboursement = { permis: true; centimes: number; gateway: string; parentId: string } | { permis: false; code: RefusRemboursement };

// Relecture juste avant refundCreate (§5.3) : tout écart arrête, la fiche reste à une personne avec le code. Ordre : réglages, fiche, faits relus,
// plafonds (automatique seulement). Premier clic vaut preuve (Simon, 2026-11-23) : en position « confirmé », « Je valide » cliqué fait l'appel même sans preuve
// posée (le premier remboursement réussi, hausse relue égale au montant, la pose : jobs/actions.ts) ; sans clic, ou en automatique, la preuve reste exigée.
export function remboursementPermis(e: EntreeRemboursement): PermissionRemboursement {
  const non = (code: RefusRemboursement): PermissionRemboursement => ({ permis: false, code });
  if (e.position === 'coupe') return non('position_coupee');
  // Demande de l'équipe : jamais sans le clic « Je valide » en position « à confirmer », même en automatique (aucun plafond ne la juge).
  const equipe = e.fiche.regle === REGLE_EQUIPE;
  if (equipe && (e.position !== 'confirme' || !e.clicDonne)) return non('clic_manquant');
  if (!e.preuve && !(e.position === 'confirme' && e.clicDonne)) return non('sans_preuve');
  if (!versionApiPermise(e.versionApi)) return non('version_api');
  const f = e.fiche;
  if (f.etat !== 'a_valider' && f.etat !== 'a_faire_shopify') return non('etat_fiche');
  if (!REGLES_DU_SERVICE.includes(f.regle)) return non('regle_non_executable');
  const montant = f.montantProposeCentimes;
  if (montant === null || !Number.isSafeInteger(montant) || montant <= 0 || f.manques.length > 0) return non('montant_absent');
  // Périmètre réglé, sur les deux chemins (correction 4 devenue réglage, H13) : par défaut, seulement une fiche née d'une annulation faite par le
  // service ; les autres attendent une personne. En automatique, une annulation du service liée doit en plus être relue `fait` (quel que soit le
  // périmètre : l'annulation est encore en cours).
  if (!ficheDansLePerimetre(e.perimetre, f)) return non('hors_annulation_du_service');
  if (e.position === 'auto' && f.gesteId !== null && !f.gesteFait) return non('hors_annulation_du_service');
  if (e.position === 'confirme' && !e.clicDonne) return non('clic_manquant');
  const r = e.relu;
  if (equipe) return permisEquipe(r, f.dejaRembourseCentimes, montant);
  if (f.regle === 'annulation_avant_expedition') {
    // Annulation : la commande est annulée, le montant est le remboursement complet que Shopify suggère (total payé, port compris).
    if (!r.annulee) return non('non_annulee');
  } else if (r.annulee) return non('commande_annulee'); // ligne : une commande annulée depuis la fiche n'est plus « une ligne à rembourser »
  if (r.statutFinancier !== 'PAID') return non('non_payee');
  if (!r.remboursable) return non('non_remboursable');
  if (r.devisePaiement !== DEVISE_BOUTIQUE) return non('devise');
  if (f.dejaRembourseCentimes === null || r.dejaRembourseCentimes !== f.dejaRembourseCentimes) return non('deja_rembourse');
  if (f.regle === 'annulation_avant_expedition') {
    if (r.suggereCentimes !== montant) return non('montant_change');
  } else if (r.montantRecalculeCentimes !== montant || r.suggereCentimes === null || r.suggereCentimes < montant) return non('montant_change');
  if (r.transactions.length !== 1) return non('plusieurs_paiements');
  const t = r.transactions[0]!;
  if (t.gateway === null || t.parentId === null || t.maxCentimes === null || montant > t.maxCentimes) return non('plusieurs_paiements');
  if (e.position === 'auto') {
    const refus = plafondRemboursement(montant, e.plafonds, e.sommeDuJourCentimes);
    if (refus !== null) return non(refus);
  }
  return { permis: true, centimes: montant, gateway: t.gateway, parentId: t.parentId };
}

// Demande de l'équipe, relecture juste avant refundCreate : commande payée (ou déjà remboursée en partie) et remboursable, payée en euros, rien
// remboursé depuis la fiche, un seul paiement lisible ; le montant saisi rembourse exactement cette somme sur cette transaction, borné par ce qui reste
// à rembourser (suggestedRefund complet) et par le maximum remboursable de la transaction : au-delà, `depasse_le_reste`, la fiche revient à une
// personne. Une commande annulée depuis n'arrête pas : la personne a décidé, et ce qui reste à rembourser est relu.
function permisEquipe(r: EntreeRemboursement['relu'], garde: number | null, montant: number): PermissionRemboursement {
  const non = (code: RefusRemboursement): PermissionRemboursement => ({ permis: false, code });
  if (r.statutFinancier === null || !STATUTS_REMBOURSABLES_EQUIPE.includes(r.statutFinancier)) return non('non_payee');
  if (!r.remboursable) return non('non_remboursable');
  if (r.devisePaiement !== DEVISE_BOUTIQUE) return non('devise');
  if (garde === null || r.dejaRembourseCentimes !== garde) return non('deja_rembourse');
  if (r.transactions.length !== 1) return non('plusieurs_paiements');
  const t = r.transactions[0]!;
  if (t.gateway === null || t.parentId === null || t.maxCentimes === null) return non('plusieurs_paiements');
  if (r.suggereCentimes === null || montant > r.suggereCentimes || montant > t.maxCentimes) return non('depasse_le_reste');
  return { permis: true, centimes: montant, gateway: t.gateway, parentId: t.parentId };
}

// REMBOURSER-ET-PREVENIR-1225 (Simon, 2026-12-25 : « valider la demande de remboursement comme c'est le cas sur Shopify, et le faire devrait entraîner un e-mail automatique »).
// La réponse que la personne a vue au clic « Je valide » ne part qu'APRÈS le remboursement, relu dans Shopify et égal au montant qu'elle annonce : jamais une promesse
// avant l'argent. Fiche annulée, refusée ou close, somme non relue ou différente : elle ne part pas, l'équipe relit.
export type SuiteReponse = 'envoyer' | 'attendre' | 'remboursement_abandonne' | 'remboursement_non_relu' | 'remboursement_different';
export function suiteReponse(f: { etat: string; montant: number | null; difference: number | null }): SuiteReponse {
  if (f.etat === 'faite') {
    if (f.difference === null) return 'remboursement_non_relu';
    return f.montant !== null && f.difference === f.montant ? 'envoyer' : 'remboursement_different';
  }
  return f.etat === 'a_faire_shopify' || f.etat === 'rembourse_en_cours' || f.etat === 'ambigu' ? 'attendre' : 'remboursement_abandonne';
}

// La somme écrite dans l'e-mail doit être celle du remboursement : un texte qui cite une ou plusieurs sommes sans la citer la contredit (montant changé après une retouche).
export function sommeContredite(texte: string, centimes: number): boolean {
  const sommes = [...texte.matchAll(/(\d{1,3}(?:[ \u00a0\u202f.]\d{3})+|\d{1,6})(?:[.,](\d{1,2}))?[ \u00a0\u202f]?(?:€|euros?\b)/gi)]
    .map((m) => Number(m[1]!.replace(/\D/g, '')) * 100 + Number((m[2] ?? '0').padEnd(2, '0')));
  return sommes.length > 0 && !sommes.includes(centimes);
}

// Montant saisi par une personne pour une demande de l'équipe (« 12,50 », « 12.50 » ou « 12 », en euros) : centimes entiers, strictement positif, au
// plus ce qui reste à rembourser relu dans Shopify (`restant`, centimes). Restant inconnu : refus (aucune fiche sans borne relue).
export type MontantEquipe = { ok: true; centimes: number } | { ok: false; code: 'montant_invalide' | 'depasse_le_reste' | 'restant_inconnu' };
export function montantSaisi(saisi: string): number | null {
  const m = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(saisi.replace(/[\s\u00a0\u202f€]/g, ''));
  if (m === null) return null;
  const centimes = Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
  return Number.isSafeInteger(centimes) && centimes > 0 ? centimes : null;
}
export function montantDemandeEquipe(saisi: string, restant: number | null): MontantEquipe {
  const centimes = montantSaisi(saisi);
  if (centimes === null) return { ok: false, code: 'montant_invalide' };
  if (restant === null || !Number.isSafeInteger(restant) || restant < 0) return { ok: false, code: 'restant_inconnu' };
  return centimes > restant ? { ok: false, code: 'depasse_le_reste' } : { ok: true, centimes };
}

// Ce qui reste à rembourser d'une commande, depuis la lecture des montants (lib/lecture-directe.ts lireMontantsShopify) : total payé moins déjà
// remboursé, seulement pour une commande payée (ou remboursée en partie) en euros ; sinon null, avec la raison.
export type RestantEquipe = { restant: number; dejaRembourse: number; totalPaye: number } | { restant: null; raison: 'devise' | 'non_payee' | 'non_lu' };
export function restantDemandeEquipe(l: Pick<LectureMontants, 'devise' | 'devisePaiement' | 'statutFinancier' | 'totalPaye' | 'dejaRembourse'>): RestantEquipe {
  if (l.devisePaiement !== DEVISE_BOUTIQUE || l.devise !== DEVISE_BOUTIQUE) return { restant: null, raison: 'devise' };
  if (l.statutFinancier === null || !STATUTS_REMBOURSABLES_EQUIPE.includes(l.statutFinancier)) return { restant: null, raison: 'non_payee' };
  if (!entierLu(l.totalPaye) || !entierLu(l.dejaRembourse) || l.dejaRembourse > l.totalPaye) return { restant: null, raison: 'non_lu' };
  return { restant: l.totalPaye - l.dejaRembourse, dejaRembourse: l.dejaRembourse, totalPaye: l.totalPaye };
}

// Motif d'une demande de l'équipe : obligatoire, court (3 à 200 caractères après nettoyage des espaces). Gardé sur la fiche, jamais dans un journal.
export const MOTIF_DEMANDE_MIN = 3;
export const MOTIF_DEMANDE_MAX = 200;
export function motifDemande(brut: string): string | null {
  const m = brut.replace(/\s+/g, ' ').trim();
  return m.length >= MOTIF_DEMANDE_MIN && m.length <= MOTIF_DEMANDE_MAX ? m : null;
}

// Périmètre du remboursement par le service (H13), UNE règle pour l'exécuteur (remboursementPermis, jobs/actions.ts rembourserUne) et la fiche
// (lib/gestes-ecran.ts modeRemboursement). `annulations_du_service` : fiche liée à une annulation du service (comportement d'avant le réglage) ;
// `fiches_a_montant` : toute fiche, les autres conditions (règle exécutable, montant ferme, relecture, plafonds, fil de la cliente) restant celles de
// l'exécuteur.
export function ficheDansLePerimetre(p: PerimetreRemboursement, f: { gesteId: number | null; regle?: string }): boolean {
  if (p === 'fiches_a_montant' || f.regle === REGLE_EQUIPE) return true; // demande de l'équipe : toujours, elle vient d'une personne
  return f.gesteId !== null;
}

// Plafonds du remboursement automatique (vérification de H13, constat 1). `plafond_vide` : un plafond absent n'est jamais l'infini ; `plafond_depasse` :
// le montant seul dépasse le plafond par remboursement ou celui du jour, la fiche ne passera JAMAIS seule ; `plafond_atteint` : seule la somme du jour
// déborde, passager (demain, elle repart de zéro). Lu par l'exécuteur (jobs/actions.ts rembourserUne) et par la fiche (lib/gestes-ecran.ts).
export type RefusPlafond = 'plafond_vide' | 'plafond_depasse' | 'plafond_atteint';
export const REFUS_PLAFOND_DURABLES: ReadonlySet<RefusRemboursement> = new Set<RefusRemboursement>(['plafond_vide', 'plafond_depasse']);
// `sans_plafond` (décision de Simon du 2026-12-01, points 15 et 23 ; valeur posée par l'administration seule) : ce côté ne limite rien ; l'autre côté, vide
// ou nombre, garde son sens. Un côté vide reste `plafond_vide`, même quand l'autre est sans plafond.
export function plafondRemboursement(
  montant: number, p: { parRemboursementCentimes: PlafondRemboursement; parJourCentimes: PlafondRemboursement }, sommeDuJourCentimes: number,
): RefusPlafond | null {
  if (p.parRemboursementCentimes === null || p.parJourCentimes === null) return 'plafond_vide';
  if ((p.parRemboursementCentimes !== SANS_PLAFOND && montant > p.parRemboursementCentimes) || (p.parJourCentimes !== SANS_PLAFOND && montant > p.parJourCentimes)) return 'plafond_depasse';
  if (p.parJourCentimes !== SANS_PLAFOND && sommeDuJourCentimes + montant > p.parJourCentimes) return 'plafond_atteint';
  return null;
}

// Chemin d'un remboursement (vérification de H13, constat 2), UNE règle pour l'exécuteur et la fiche. `confirme` : après « Je valide » (porte « à
// confirmer » : envois depuis l'application ouverts, sans plafond, la personne a décidé). `auto` : le service seul, sous ses plafonds. En automatique,
// une fiche cliquée prend « à confirmer » si cette porte est ouverte, sinon garde la porte automatique : le clic ne referme jamais une porte ouverte.
export type CheminRemboursement = { ouverte: true; position: 'confirme' | 'auto' } | { ouverte: false; motif: MotifPorte };
export function cheminRemboursement(position: PositionGeste | null, vu: boolean, r: ReglagesPorte): CheminRemboursement {
  if (position === null || position === 'coupe') return { ouverte: false, motif: 'position_coupee' };
  if (position === 'auto' && vu && porteReponseGeste('confirme', r, true).ouverte) return { ouverte: true, position: 'confirme' };
  const p = porteReponseGeste(position, r, vu);
  return p.ouverte ? { ouverte: true, position } : p;
}

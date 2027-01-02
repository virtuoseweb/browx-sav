// Écritures de H12 b (annulation, modification d'adresse, renvoi) : règles PURES. Conception `h12/ecritures.md` §5, §8, §10 ; décisions D1 à D10
// tranchées par délégation (docs/decisions-delegation.md, « H12 b »).
// - conclureGeste : une demande donne-t-elle un geste, lequel et par quelle voie (sinon un motif court : la demande reste à l'équipe) ;
// - gestePermis : relecture juste avant CHAQUE appel (faits Futurlog et Shopify, fil, porte de la réponse) ; tout écart arrête ; une étape Shopify
//   dont la preuve du premier appel manque est faite par une personne (`sans_preuve`, H13), jamais fermée, sauf après le clic d'une personne : premier
//   clic vaut preuve (Simon, 2026-11-23), le premier appel réussi et relu conforme pose la preuve ;
// - etapeSuivante : déroulé d'un geste, issue par issue ; une issue inconnue rend `ambigu` et n'a jamais d'étape suivante (jamais rejouée) ;
// - plafondsPermis : plafonds de la position automatique (vides = automatique refusé ; à confirmer permis, D5) ;
// - porteReponseGeste : une seule porte pour la réponse d'un geste ; fermée, le geste lui-même n'est pas exécuté (gestePermis, `porte_fermee`) ;
// - effetReel : phrase de l'effet réel d'un réglage, calculée par la MÊME porte que l'exécuteur (H13 §3.3), lue par la page Réglages.
// H13 (2026-11-20) : plus aucun verrou en dur (MESURES_LEVEES, PREUVES_ACQUISES, voie CancelOrder, constat fermé `reponse_non_montree` retirés) ; ce
// que le service ne sait pas faire seul devient un réglage visible (core/gestes-positions.ts) ou une étape faite par une personne.
// Aucun appel, aucune base, aucune écriture : l'exécuteur (jobs/actions.ts, lot D) les appelle. Isolé du routeur comme core/remboursement.ts : il lit
// seulement les lexiques (core/route/lexiques.ts), jamais core/route.ts. Le lexique d'adresse du routeur (ADRESSE_OU_RELAIS, LIEU_ADRESSE_CONTACT, non
// exportés) n'est PAS recopié : son constat arrive en entrée (`lexiqueAdresse`), calculé par l'exécuteur sur la liste exportée du routeur (lot D).
import { plier } from './route/texte.ts';
import { langueDetectee, lire, plusieursCommandesEvoquees, sansRaisonT13, VOCABULAIRE_T13, VOCABULAIRE_T13_EN, vocabulaireFerme } from './route/lexiques.ts';
import { chiffres } from './route/numero.ts';
import { normaliserSku } from './sku.ts';
import { DEFAUT_BASE_PAR_JOUR, DEFAUT_BASE_PAR_PASSAGE, SANS_PLAFOND } from './gestes-positions.ts';
import type { PerimetreRemboursement, PlafondRemboursement, PositionGeste, PreuvePremierAppel, Preuves, TypeGeste } from './gestes-positions.ts';

export { AUCUNE_PREUVE, CLES_GESTES, CLES_PREUVES, POSITIONS_GESTE, TYPES_GESTE, positionDeValeur } from './gestes-positions.ts';
export type { PositionGeste, PreuvePremierAppel, Preuves, TypeGeste } from './gestes-positions.ts';

// ---------- listes fermées (relues par store/schema-gestes.ts pour les CHECK de la migration 0052) ----------
// Voie `cancelorder` retirée (H13, §7) : la forme de CancelOrder chez Futurlog n'est pas documentée (suite H13-CANCELORDER-DIRECT) ; l'état 1 passe par
// la demande F6, comme 25 et 30.
// `ticket_f9` (F9-TICKET-RETOUR-1202, décision 28) : demande de retour du colis à Futurlog, pour une annulation trop tardive.
export const VOIES_GESTE = ['ticket_f6', 'ticket_f7', 'ordercreate', 'orderupdate', 'ticket_f9'] as const;
export type VoieGeste = (typeof VOIES_GESTE)[number];
// `a_confirmer` : préparé, attend le clic ; `confirme` : clic donné (ou position automatique), en cours ; `attente_futurlog` : demande envoyée à
// Futurlog, la suite est un constat d'une personne ; `fait`, `trop_tard`, `refuse` (par une personne, motif), `sans_objet` (écart relu, ou « Je reprends
// la main »), `echec` (refus sûr d'un appel), `ambigu` (issue inconnue, jamais rejouée : une personne vérifie).
export const ETATS_GESTE = ['a_confirmer', 'confirme', 'attente_futurlog', 'fait', 'trop_tard', 'refuse', 'sans_objet', 'echec', 'ambigu'] as const;
export type EtatGeste = (typeof ETATS_GESTE)[number];
export const ETATS_OUVERTS_GESTE: readonly EtatGeste[] = ['a_confirmer', 'confirme', 'attente_futurlog', 'ambigu'];
// Position de la fiche au moment de sa préparation : `ombre` (simulée, aucun effet), `confirme`, `auto`.
export const POSITIONS_FICHE = ['ombre', 'confirme', 'auto'] as const;
export type PositionFiche = (typeof POSITIONS_FICHE)[number];
// `renvoi_cree_main` (migration 0054) : n° de la commande de renvoi créée dans Shopify par une personne (preuve d'orderCreate absente), relu par le
// passage ; posé par store/gestes.ts noterRenvoiMain seul, jamais par un clic de constat (CONSTATS_CLIC).
export const CONSTATS_GESTE = ['futurlog_fait', 'futurlog_trop_tard', 'repris', 'renvoi_cree_main'] as const;
export type ConstatGeste = (typeof CONSTATS_GESTE)[number];
// Constats qu'une personne pose d'un clic sur la réponse de Futurlog (store/gestes.ts constaterGeste, action serveur constaterAction).
export const CONSTATS_CLIC = ['futurlog_fait', 'futurlog_trop_tard', 'repris'] as const satisfies readonly ConstatGeste[];
export type ConstatClic = (typeof CONSTATS_CLIC)[number];
export const MESURES_GESTE = ['accord', 'desaccord', 'inconnu'] as const;
// Migration 0053 (H13) : réponses qu'une fiche montre en entier avant un clic (C6), et motifs d'attente d'une fiche automatique.
export const REPONSES_VUES = ['T32', 'T47', 'T48', 'T53', 'T54', 'T58'] as const;
// `valeur_inconnue` (migration 0054) : renvoi automatique dont la valeur relue n'est pas lisible en euros (plafondsPermis).
export const MOTIFS_ATTENTE = ['plafond_vide', 'plafond_atteint', 'envoi_coupe', 'valeur_inconnue'] as const;
// Étapes faites par une personne (H13, V3) quand la preuve du premier appel manque et que personne n'a cliqué (premier clic vaut preuve) : `annulation_shopify_main` (« Annulez dans Shopify, sans
// rembourser », le passage relit cancelledAt), `renvoi_shopify_main` (la personne crée la commande de renvoi et donne son n°) ; attentes relues par le
// passage : `attente_transporteur` (T58 dès qu'un colis porte un transporteur connu), `attente_expedition_renvoi` (T48 dès que le renvoi est expédié).
export const ETAPES_GESTE = [
  'ticket_f6', 'attente_constat_f6', 'ordercancel_apres_f6', 'ordercancel_job', 'annulation_shopify_main',
  'ticket_f7', 'attente_constat_f7', 'attente_transporteur',
  'ordercreate', 'renvoi_shopify_main', 'attente_expedition_renvoi',
  'orderupdate',
  'ticket_f9',
] as const;
export type EtapeGeste = (typeof ETAPES_GESTE)[number];
const ETAPES_DU_TYPE: Readonly<Record<TypeGeste, readonly EtapeGeste[]>> = {
  annulation: ['ticket_f6', 'attente_constat_f6', 'ordercancel_apres_f6', 'ordercancel_job', 'annulation_shopify_main'],
  adresse: ['ticket_f7', 'attente_constat_f7', 'attente_transporteur'],
  renvoi: ['ordercreate', 'renvoi_shopify_main', 'attente_expedition_renvoi'],
  tva: ['orderupdate'],
  retour: ['ticket_f9'],
};
// Étapes qui font le premier appel externe d'un geste : le fil y est relu (§8.2).
const PREMIERS_APPELS: readonly EtapeGeste[] = ['ticket_f6', 'ticket_f7', 'ordercreate', 'orderupdate', 'ticket_f9'];

// ---------- preuves du premier appel (H13 V3 : réglages, plus jamais une liste en dur) ----------
// Étape Shopify et la preuve qui permet au SERVICE de la faire ; sans elle, `sans_preuve` : l'étape passe à une personne (etapeSuivante).
export const PREUVE_DE_L_ETAPE: Readonly<Partial<Record<EtapeGeste, PreuvePremierAppel>>> = {
  ordercancel_apres_f6: 'ordercancel',
  ordercreate: 'ordercreate',
  orderupdate: 'orderupdate',
};
// Premier clic vaut preuve (Simon, 2026-11-23, « c bon le test clic suffit ») : une fiche confirmée par le clic d'une personne (`confirmePar`) fait l'appel même
// sans preuve posée ; le premier appel réussi et relu conforme POSE la preuve (jobs/actions.ts, store/reglages.ts poserPreuveDuPremierClic). Sans clic (position
// automatique), la preuve reste exigée : l'étape passe à une personne.
export function etapeParUnePersonne(etape: EtapeGeste, preuves: Preuves, clicHumain = false): boolean {
  const p = PREUVE_DE_L_ETAPE[etape];
  return p !== undefined && !preuves[p] && !clicHumain;
}
// Preuve que posera l'appel de cette étape s'il réussit et que sa relecture est conforme : seulement un appel décidé par un clic, preuve absente.
export function preuveAPoser(etape: EtapeGeste, preuves: Preuves, clicHumain: boolean): PreuvePremierAppel | null {
  const p = PREUVE_DE_L_ETAPE[etape];
  return p !== undefined && !preuves[p] && clicHumain ? p : null;
}

// ---------- conclusion (§5) ----------
export interface FaitsShopifyGeste {
  annulee: boolean; // cancelledAt non nul
  expedition: string | null; // displayFulfillmentStatus
  financier: string | null; // displayFinancialStatus
  rembourse: boolean; // totalRefundedSet > 0 ou ligne remboursée
  retour: boolean; // un retour existe (tout statut hors CANCELED, DECLINED)
}
export interface FaitsFuturlogGeste {
  etat: number | null; // état GetShipments de la commande ; null : absente du relevé ou illisible
  colis: boolean; // au moins un colis (colisé ou au-delà)
}
interface EntreeRouteur {
  motifRouteur: string; // motif de la sortie `exception` du routeur
  voieIdentite: 1 | 2 | 3 | null;
  intentionA: string | null;
  intentionB: string | null;
  texte: string; // texte lu par le routeur (texteLu)
  numero: string; // n° retenu par le routeur, '#15432'
  noms: readonly (string | null)[]; // noms admis en signature (nom d'affichage, prénom Shopify)
  commandesAncrees: number;
  lexiqueAdresse: boolean; // ADRESSE_OU_RELAIS ou LIEU_ADRESSE_CONTACT du routeur lu dans le texte (exécuteur, lot D)
  futurlog: FaitsFuturlogGeste;
  shopify: FaitsShopifyGeste;
}
export interface LigneRenvoi { sku: string; quantite: number }
export type EntreeConclusion =
  | ({ demande: 'annulation' } & EntreeRouteur)
  | ({ demande: 'modification' } & EntreeRouteur);
export type MotifAucunGeste =
  | 'sortie_routeur' | 'identite_voie' | 'intentions_divergentes' | 'plusieurs_commandes' | 'adresse_ou_relais' | 'sans_lexique_adresse'
  | 'remboursement_mele' | 'hors_vocabulaire' | 'deja_annulee' | 'deja_traitee' | 'shopify_expediee' | 'paiement_non_encaisse' | 'etat_futurlog';
export type Conclusion = { type: TypeGeste; voie: VoieGeste; lignes?: LigneRenvoi[] } | { aucun: MotifAucunGeste };

const SORTIES: Readonly<Record<'annulation' | 'modification', string>> = {
  annulation: 'intention_annulation_sans_flux',
  modification: 'intention_modification_sans_flux',
};

function communRouteur(e: EntreeRouteur, demande: 'annulation' | 'modification'): MotifAucunGeste | null {
  if (e.motifRouteur !== SORTIES[demande]) return 'sortie_routeur';
  if (e.voieIdentite !== 1) return 'identite_voie';
  if (e.intentionA !== demande || e.intentionB !== demande) return 'intentions_divergentes';
  if (e.commandesAncrees !== 1 || plusieursCommandesEvoquees(e.texte)) return 'plusieurs_commandes';
  return null;
}

// Remboursement conséquence d'une annulation (décisions de Simon du 2026-12-01, points 15 et 23) : après le verbe d'annulation, une formulation fermée
// (« et être remboursée », « et remboursez-moi », « et me rembourser », « merci de me rembourser », « avec remboursement », « et le remboursement »).
// Rend le texte SANS ces formulations (`reste`, relu par le lexique de l'argent et par le vocabulaire fermé de T13) et si l'une d'elles a été retirée.
// Une formulation écrite avant le verbe (« remboursez-moi, annulez ma commande »), niée (« et ne me remboursez pas ») ou plus large reste dans le reste.
const CONSEQUENCES: readonly RegExp[] = [
  /(?:\b(?:et|puis|et aussi|et donc)\s+|\bmerci de\s+|\bveuillez\s+|\bpouvez[- ]vous\s+|\bje vous prie de\s+)(?:de\s+)?(?:me\s+|m['’]\s*)?(?:la\s+|le\s+|un\s+)?(?:[eéê]tre\s+)?rembours[\p{L}]*(?:[- ]moi)?/giu,
  /\bavec\s+(?:un\s+)?remboursement\b/giu,
];
// Précisions d'argent qui ne sont pas la conséquence de l'annulation : le reste de la demande va à l'équipe.
const ARGENT_PRECISE = /\b(?:partiel\w*|moitie|difference|montant|euros?|frais|port|avoir|bon|geste|dedommag\w*|compensation|supplement\w*|\d+ ?e|\d+ ?eur\w*)\b|€/;
export function remboursementConsequence(texte: string): { reste: string; consequence: boolean } {
  const t = texte.normalize('NFKC');
  const verbe = /\bannul\w*/iu.exec(t);
  if (verbe === null) return { reste: t, consequence: false };
  const avant = t.slice(0, verbe.index + verbe[0].length);
  let apres = t.slice(verbe.index + verbe[0].length);
  let consequence = false;
  for (const m of CONSEQUENCES) {
    apres = apres.replace(m, () => {
      consequence = true;
      return ' ';
    });
  }
  return { reste: `${avant}${apres}`, consequence };
}

export function conclureGeste(e: EntreeConclusion): Conclusion {
  const commun = communRouteur(e, e.demande);
  if (commun !== null) return { aucun: commun };
  if (e.demande === 'modification') {
    if (!e.lexiqueAdresse) return { aucun: 'sans_lexique_adresse' };
    if (lire(e.texte).remboursement) return { aucun: 'remboursement_mele' };
    if (e.shopify.annulee) return { aucun: 'deja_annulee' };
    if (e.shopify.rembourse || e.shopify.retour) return { aucun: 'deja_traitee' };
    if (e.shopify.expedition !== 'UNFULFILLED') return { aucun: 'shopify_expediee' };
    // Brow.X, 2026-12-16 (« dès que le colis est préparé par Futurlog, colisé, c'est trop tard ») : comme l'annulation, états 1, 25 et 30 sans colis.
    if (!e.futurlog.colis && (e.futurlog.etat === 1 || e.futurlog.etat === 25 || e.futurlog.etat === 30)) return { type: 'adresse', voie: 'ticket_f7' };
    return { aucun: 'etat_futurlog' };
  }
  // Annulation : gardes de T13 rejouées (le routeur sort avant elles), comme l'exigent F6 et T54 (core/catalogue-modeles.ts).
  if (e.lexiqueAdresse) return { aucun: 'adresse_ou_relais' };
  // « Annulez et remboursez-moi » (décisions de Simon du 2026-12-01, points 15 et 23) : le remboursement est la CONSÉQUENCE de l'annulation, pas une seconde
  // demande. Seules des formulations fermées, écrites après le verbe d'annulation, comptent ; tout autre mot d'argent (partiel, frais, dédommagement, geste,
  // avoir, montant, autre commande) garde `remboursement_mele`. L'annulation ne rembourse jamais : la fiche de remboursement est rattachée après elle (jobs/actions.ts).
  const argent = remboursementConsequence(e.texte);
  if (lire(argent.reste).remboursement || (argent.consequence && (ARGENT_PRECISE.test(plier(argent.reste)) || /[€$£]/.test(argent.reste)))) return { aucun: 'remboursement_mele' };
  // Pas encore colisée : états 1 et 25 de Futurlog sans colis ; l'état 30 (colisage engagé) laisse la demande d'argent à l'équipe.
  if (argent.consequence && (e.futurlog.colis || (e.futurlog.etat !== 1 && e.futurlog.etat !== 25))) return { aucun: 'remboursement_mele' };
  const langue = langueDetectee(argent.reste);
  const liste = langue === 'fr' || langue === 'indetermine' ? VOCABULAIRE_T13 : langue === 'en' ? VOCABULAIRE_T13_EN : null;
  if (liste === null || !vocabulaireFerme(sansRaisonT13(argent.reste), liste, e.noms, new Set([chiffres(e.numero)]))) return { aucun: 'hors_vocabulaire' };
  if (e.shopify.annulee) return { aucun: 'deja_annulee' };
  if (e.shopify.rembourse || e.shopify.retour) return { aucun: 'deja_traitee' };
  if (e.shopify.expedition !== 'UNFULFILLED') return { aucun: 'shopify_expediee' };
  if (e.shopify.financier !== 'PAID') return { aucun: 'paiement_non_encaisse' };
  if (e.futurlog.colis) return { aucun: 'etat_futurlog' };
  if (e.futurlog.etat === 1 || e.futurlog.etat === 25 || e.futurlog.etat === 30) return { type: 'annulation', voie: 'ticket_f6' };
  return { aucun: 'etat_futurlog' };
}

// ---------- renvoi (H13, fin §2.3 ; S-R1 : le constat d'une personne suffit, le ticket F2 est lié s'il existe) ----------
// Entrée : le constat d'une personne qui a lu la réponse de Futurlog (texte libre, core/futurlog-mail.ts FORMULES vide ; une perte n'existe que
// confirmée par Futurlog). `perte_confirmee` n'est permis que si le réglage visible `renvoi_apres_perte` vaut `oui` (D8). Lignes : saisies par la
// personne, au plus RENVOI_LIGNES_MAX, chaque SKU une fois ; relues ensuite contre la commande d'origine par le passage (lignesDuRenvoi).
// `decision_equipe` (RENVOI-ARTICLES-1228) : l'équipe décide de renvoyer (colis perdu, geste), sans attendre Futurlog ; jamais automatique (store/gestes.ts
// preparerRenvoiReel : la fiche attend toujours « Créer le renvoi », même en position automatique).
export const CONSTATS_RENVOI = ['decision_equipe', 'futurlog_reconnait_erreur', 'perte_confirmee'] as const;
export type ConstatRenvoi = (typeof CONSTATS_RENVOI)[number] | 'choix_cliente'; // `choix_cliente` : CHOIX-CLIENTE-1225, posé par le service seul, jamais par un clic
export const RENVOI_LIGNES_MAX = 20; // RENVOI-ARTICLES-1228 : une commande entière se renvoie (5 avant)
export const RENVOI_QUANTITE_MAX = 20; // borne du connecteur d’écriture Shopify (creerRenvoi)
export type MotifRenvoiRefuse = 'perte_non_reglee' | 'sans_lignes' | 'lignes_invalides';
export function conclureRenvoi(e: { constat: ConstatRenvoi; renvoiApresPerte: boolean; lignes: readonly LigneRenvoi[] }):
  { type: 'renvoi'; voie: 'ordercreate'; lignes: LigneRenvoi[] } | { aucun: MotifRenvoiRefuse } {
  if (e.constat === 'perte_confirmee' && !e.renvoiApresPerte) return { aucun: 'perte_non_reglee' };
  if (e.lignes.length === 0) return { aucun: 'sans_lignes' };
  const lignes = e.lignes.map((l) => ({ sku: normaliserSku(l.sku) ?? '', quantite: l.quantite }));
  const valide = lignes.length <= RENVOI_LIGNES_MAX && new Set(lignes.map((l) => l.sku)).size === lignes.length && lignes.every(ligneRenvoiValide);
  if (!valide) return { aucun: 'lignes_invalides' };
  return { type: 'renvoi', voie: 'ordercreate', lignes };
}

// RENVOI-ARTICLES-1228 : la référence est gardée nettoyée (core/sku.ts : majuscules, sans espace) et se compare toujours ainsi, des deux côtés. Tout signe
// d'une référence de la boutique est admis (« + », « é », parenthèses) ; jamais un guillemet, un chevron ni une arobase.
export const ligneRenvoiValide = (l: LigneRenvoi): boolean =>
  /^[^\s"'`\\<>@{}\p{C}]{1,80}$/u.test(l.sku) && Number.isSafeInteger(l.quantite) && l.quantite >= 1 && l.quantite <= RENVOI_QUANTITE_MAX;
export const memeSku = (a: string | null, b: string | null): boolean => { const x = normaliserSku(a); return x !== null && x === normaliserSku(b); };

// Ligne de la commande d'origine relue dans Shopify (CommandeGeste.lignes du connecteur d’écriture), sans import du connecteur.
export interface LigneOrigine {
  sku: string | null;
  variante: string | null; // gid de la variante
  quantite: number; // quantity
  restante: number; // currentQuantity
  remboursable: number | null; // refundableQuantity ; null : illisible
  stock: number | null; // inventoryQuantity ; null : illisible
  prixCentimes: number | null; // originalUnitPriceSet (prix d'origine, avant remise : S-R2) ; null : illisible
  devise: string | null;
}
// Article que la commande d'origine ne porte pas, relu dans Shopify par sa variante (RENVOI-ARTICLES-1228).
export type ArticleHorsCommande = Pick<LigneOrigine, 'variante' | 'stock' | 'prixCentimes' | 'devise'> & { sku: string };
// Références demandées que l'origine ne porte pas ; origine illisible : aucune (lignesDuRenvoi refuse).
export const horsCommande = (demande: readonly LigneRenvoi[], origine: readonly LigneOrigine[] | null): string[] =>
  origine === null ? [] : demande.filter((l) => !origine.some((o) => memeSku(o.sku, l.sku))).map((l) => l.sku);
export type LignesRelues =
  | { ok: true; lignes: { variante: string; quantite: number }[]; lignesRemboursees: boolean; stockSuffisant: boolean; valeurCentimes: number | null }
  | { ok: false };
// Relecture des lignes demandées contre l'origine, juste avant orderCreate : chaque SKU trouvé UNE fois parmi les lignes de l'origine, avec une variante,
// et une quantité au plus égale à currentQuantity ; sinon refus (`lignes_hors_commande`). Une ligne déjà remboursée en partie (refundableQuantity sous
// quantity, ou illisible) rend `lignesRemboursees` ; un stock illisible ou court rend `stockSuffisant` faux. Valeur : somme quantité × prix d'origine,
// en centimes, EUR seulement ; sinon null (un renvoi automatique attend alors un clic, `valeur_inconnue`).
// RENVOI-ARTICLES-1228 : la même variante sur plusieurs lignes de l'origine compte pour une (quantités ajoutées) ; `ajouts` : articles hors de l'origine
// qu'une personne a choisis puis confirmés, relus dans Shopify (jamais donnés pour une fiche sans clic).
export function lignesDuRenvoi(demande: readonly LigneRenvoi[], origine: readonly LigneOrigine[] | null, ajouts: readonly ArticleHorsCommande[] = []): LignesRelues {
  if (origine === null || demande.length === 0) return { ok: false };
  const lues: { variante: string; quantite: number; o: LigneOrigine }[] = [];
  for (const l of demande) {
    const trouvees = origine.filter((o) => memeSku(o.sku, l.sku));
    const ajout = trouvees.length === 0 ? ajouts.find((a) => memeSku(a.sku, l.sku)) : undefined;
    const o = ajout !== undefined ? { ...ajout, quantite: l.quantite, restante: l.quantite, remboursable: l.quantite } : fusionnerLignes(trouvees);
    if (o === null || o.variante === null || l.quantite > o.restante) return { ok: false };
    lues.push({ variante: o.variante, quantite: l.quantite, o });
  }
  const lignesRemboursees = lues.some((x) => x.o.remboursable === null || x.o.remboursable < x.o.quantite);
  const stockSuffisant = lues.every((x) => x.o.stock !== null && x.o.stock >= x.quantite);
  const lisible = lues.every((x) => x.o.prixCentimes !== null && x.o.devise === 'EUR');
  const valeurCentimes = lisible ? lues.reduce((s, x) => s + x.quantite * x.o.prixCentimes!, 0) : null;
  return { ok: true, lignes: lues.map((x) => ({ variante: x.variante, quantite: x.quantite })), lignesRemboursees, stockSuffisant, valeurCentimes };
}

// Une variante sur plusieurs lignes de la commande : une seule ligne, quantités ajoutées ; variantes différentes sous la même référence : null (ambigu).
// Le prix le plus haut est gardé : la valeur du renvoi n'est jamais sous-estimée face aux plafonds.
function fusionnerLignes(l: readonly LigneOrigine[]): LigneOrigine | null {
  const [o, ...autres] = l;
  if (o === undefined || autres.some((x) => x.variante !== o.variante || x.devise !== o.devise)) return null;
  const somme = (f: (x: LigneOrigine) => number) => l.reduce((s, x) => s + f(x), 0);
  return {
    ...o, quantite: somme((x) => x.quantite), restante: somme((x) => x.restante),
    remboursable: l.some((x) => x.remboursable === null) ? null : somme((x) => x.remboursable!),
    prixCentimes: l.some((x) => x.prixCentimes === null) ? null : Math.max(...l.map((x) => x.prixCentimes!)),
  };
}

// Variantes d'un brouillon Shopify (RENVOI-ARTICLES-1228) : rien n'est expédié ni réservé, l'équipe relit le brouillon ; ni stock ni quantité commandée ne
// l'arrêtent. Une référence introuvable ou ambiguë : null (le brouillon n'est jamais créé à moitié).
export function variantesDuBrouillon(demande: readonly LigneRenvoi[], origine: readonly LigneOrigine[] | null, ajouts: readonly ArticleHorsCommande[]): { variante: string; quantite: number }[] | null {
  const lues: { variante: string; quantite: number }[] = [];
  for (const l of demande) {
    const trouvees = (origine ?? []).filter((o) => memeSku(o.sku, l.sku));
    const variante = (trouvees.length > 0 ? fusionnerLignes(trouvees)?.variante : ajouts.find((a) => memeSku(a.sku, l.sku))?.variante) ?? null;
    if (variante === null) return null;
    lues.push({ variante, quantite: l.quantite });
  }
  return lues.length === 0 ? null : lues;
}

// Commande de renvoi créée par une personne dans Shopify (preuve d'orderCreate absente), relue par le passage : elle existe, n'est pas annulée, son total
// vaut 0,00 €, elle est au même client que l'origine (gid relu des deux côtés ; une origine sans client, achat invité, n'est jamais conforme : la fiche le
// dit) et porte chaque SKU demandé. Rend le motif court du premier écart, ou null.
export type EcartRenvoiMain = 'introuvable' | 'meme_commande' | 'annulee' | 'montant' | 'sans_client' | 'client' | 'articles';
export function renvoiMainConforme(
  origine: { numero: string; client: string | null },
  renvoi: { numero: string; annulee: boolean; totalPaye: string | null; client: string | null; skus: readonly (string | null)[] } | null,
  demande: readonly LigneRenvoi[],
): EcartRenvoiMain | null {
  if (renvoi === null) return 'introuvable';
  if (renvoi.numero === origine.numero) return 'meme_commande';
  if (renvoi.annulee) return 'annulee';
  if (renvoi.totalPaye === null || !/^0(?:\.0{1,2})?$/.test(renvoi.totalPaye)) return 'montant';
  if (origine.client === null) return 'sans_client';
  if (renvoi.client !== origine.client) return 'client';
  if (!demande.every((l) => renvoi.skus.some((x) => memeSku(x, l.sku)))) return 'articles';
  return null;
}

// `{articles_renvoyes}` de T47 : phrase fixe selon le nombre d'unités (gabarit templates/client-renvoi-commande-creee.fr.md), jamais un nom de produit.
// « votre produit », plus « le produit commandé » : l'équipe peut ajouter un article que la cliente n'avait pas commandé (RENVOI-ARTICLES-1228).
export function articlesRenvoyes(lignes: readonly LigneRenvoi[]): string {
  return lignes.reduce((s, l) => s + l.quantite, 0) > 1 ? 'vos produits' : 'votre produit';
}

// Lot V2 (D-V2, T64) : un renvoi préparé par le service SEUL, sur un manque prouvé par les lignes de la commande, sans que personne ait lu Futurlog. La marque
// est `prepare_par = service` : seule colonne que ni l'étape, ni l'issue, ni l'ambiguïté ne réécrivent (le constat est refusé à la création par gestes_traces,
// et `detail` est remplacé par `ordercreate_ambigu`). Sa réponse est T64 ; le renvoi d'une personne répond par T47.
export const PREPARE_PAR_SERVICE = 'service';
// Renvoi préparé par le service sur un constat lu dans un e-mail de Futurlog (lot V3a) : distinct de `service`, sinon reponseDuRenvoi rendrait T64 (le manque prouvé
// par les lignes) au lieu de T47 (Futurlog a reconnu l'erreur).
export const PREPARE_PAR_CONSTAT_LU = 'service_constat_futurlog';
export const reponseDuRenvoi = (g: { preparePar: string | null }): 'T47' | 'T64' => (g.preparePar === PREPARE_PAR_SERVICE ? 'T64' : 'T47');
// `{articles_manquants}` de T64 : phrase fixe selon le nombre d'unités (gabarit templates/client-article-manquant-renvoi.fr.md), jamais un nom de produit.
export function articlesManquants(lignes: readonly LigneRenvoi[]): string {
  return lignes.reduce((s, l) => s + l.quantite, 0) > 1 ? 'les articles manquants' : 'l’article manquant';
}

// ---------- porte de la réponse (§8.8) ----------
export type ModePassageGeste = 'ombre' | 'brouillon' | 'envoi' | 'manuels';
export interface ReglagesPorte {
  arret: boolean; // interrupteur_arret
  envoiManuelActif: boolean; // envoi_manuel_actif
  envoiActif: boolean; // envoi_actif
  modePassage: ModePassageGeste; // mode du passage en cours (`mode_cron` pour le planifié et le passage lancé depuis l'application ; `manuels` au clic)
  disjoncteurOuvert: boolean; // disjoncteur_gestes (core/gestes-positions.ts), réglage visible ; jamais tenu ouvert en dur
}
export type MotifPorte =
  | 'ombre' | 'position_coupee' | 'arret' | 'envoi_manuel_coupe' | 'texte_non_vu' | 'envoi_coupe' | 'disjoncteur_ouvert' | 'mode_passage';
export type PorteReponse = { ouverte: true } | { ouverte: false; motif: MotifPorte };

// Porte unique (H13 §3.2, correction 10). `vu` : une personne a cliqué après avoir vu le texte rendu sur la fiche. Aucun paramètre caché : la position
// automatique s'ouvre avec l'arrêt levé, l'envoi réel ouvert, le passage en mode envoi et le disjoncteur des actions fermé, rien d'autre.
export function porteReponseGeste(position: PositionGeste | 'ombre', r: ReglagesPorte, vu: boolean): PorteReponse {
  if (position === 'ombre') return { ouverte: false, motif: 'ombre' };
  if (position === 'coupe') return { ouverte: false, motif: 'position_coupee' };
  if (r.arret) return { ouverte: false, motif: 'arret' };
  if (position === 'confirme') {
    if (!r.envoiManuelActif) return { ouverte: false, motif: 'envoi_manuel_coupe' };
    if (!vu) return { ouverte: false, motif: 'texte_non_vu' };
    return { ouverte: true };
  }
  if (!r.envoiActif) return { ouverte: false, motif: 'envoi_coupe' };
  if (r.modePassage !== 'envoi') return { ouverte: false, motif: 'mode_passage' };
  if (r.disjoncteurOuvert) return { ouverte: false, motif: 'disjoncteur_ouvert' };
  return { ouverte: true };
}

// ---------- relecture juste avant l'appel (§8.2) ----------
export interface FilRelu {
  messageClienteApres: boolean; // message de la cliente reçu après celui auquel le geste répond
  reponseEquipeApres: boolean; // réponse de l'équipe depuis la préparation
  humain: boolean; // fil HUMAIN
  gele: boolean; // conversation gelée
}
export interface RelectureGeste {
  type: TypeGeste;
  etape: EtapeGeste;
  porte: PorteReponse; // porteReponseGeste de la réponse que ce geste fera partir (pour l'annulation à l'état 1 : T53)
  fil: FilRelu;
  futurlog: FaitsFuturlogGeste;
  shopify: FaitsShopifyGeste;
  adresse?: { empreinteGardee: string | null; empreinteRelue: string | null; paysGarde: string | null; paysRelu: string | null };
  renvoi?: { stockSuffisant: boolean; renvoiTrouve: boolean; rechercheSure: boolean; lignesRemboursees: boolean; dejaRenvoyee?: boolean };
  // FACTURE-1201 : attribut `vat_number` de la commande relu (`absente`, `identique` à la valeur relue du message, `differente`), et message relu : la valeur est re-extraite
  // du message du geste par core/tva.ts (`unique` : un seul candidat valide, sinon `autre`). Jamais la valeur elle-même.
  tva?: { attribut: 'absente' | 'identique' | 'differente'; message: 'unique' | 'autre' };
  // F9-TICKET-RETOUR-1202 : un retour de cette commande est déjà annoncé chez Futurlog (`retours_futurlog`, relevé du passage) : aucune demande de retour. Absent : non relu.
  retourAnnonce?: boolean;
  preuves: Preuves; // réglages `preuve_*` relus à l'instant (core/gestes-positions.ts), jamais une constante
  clicHumain?: boolean; // fiche confirmée par le clic d'une personne (`confirmePar`) : la preuve absente ne retient pas l'appel (premier clic vaut preuve)
}
export type MotifRelecture =
  | 'porte_fermee' | 'etape_hors_geste' | 'sans_preuve' | 'nouveau_message' | 'reponse_equipe' | 'fil_humain' | 'conversation_gelee'
  | 'etat_change' | 'deja_fait' | 'absente_du_releve' | 'adresse_inchangee' | 'adresse_illisible' | 'pays_change' | 'renvoi_non_relu'
  | 'recherche_incertaine' | 'stock' | 'tva_deja_identique' | 'tva_differente' | 'tva_illisible' | 'tva_relue_differente' | 'retour_non_relu' | 'retour_deja_annonce' | 'deja_renvoyee';
export type Permission = { permis: true } | { permis: false; motif: MotifRelecture };
// Codes `detail` qu'écrit le service quand il clôt un geste `sans_objet` (relecture, ou chemin fermé de l'exécuteur) ; `repris` : « Je reprends la main » ;
// `ambigu_verifie` : une personne a vérifié une issue inconnue puis clos la fiche. L'écran a une phrase pour chacun (vocabulaire GESTE.plusPossibleDe).
// `executeur_non_construit` : code d'avant H13, gardé pour relire une ancienne ligne ; le lot X ne l'écrit plus. `colis_parti` : T58 n'a plus lieu d'être.
export type DetailClos = Exclude<MotifRelecture, 'porte_fermee' | 'sans_preuve'> | 'commande_introuvable' | 'ticket_rendu_impossible' | 'ticket_deja_ligne'
  | 'executeur_non_construit' | 'colis_parti' | 'lignes_hors_commande';
// Codes `detail` d'un geste `echec` (TABLE ci-dessous : refus sûr d'un appel, job en échec).
export type DetailEchec = 'annulee_futurlog_pas_shopify' | 'ordercancel_refuse' | 'ordercancel_echec' | 'ticket_f6_refuse' | 'ticket_f7_refuse' | 'ordercreate_refuse' | 'orderupdate_refuse' | 'ticket_f9_refuse';
const non = (motif: MotifRelecture): Permission => ({ permis: false, motif });

// États Futurlog où une demande de retour a un sens (F9) : colisée (30) ou en route (40, 55, 60), recopie de core/route.ts ETATS_COLIS_TROP_TARD (ce module
// n'importe pas le routeur ; égalité testée par core/gestes.test.ts). Livrée, annulée ou absente : la demande va à l'équipe.
export const ETATS_RETOUR_DEMANDABLE: readonly number[] = [30, 40, 55, 60];

function shopifyAnnulable(s: FaitsShopifyGeste): Permission | null {
  if (s.annulee || s.rembourse || s.retour) return non('deja_fait');
  if (s.expedition !== 'UNFULFILLED' || s.financier !== 'PAID') return non('etat_change');
  return null;
}

export function gestePermis(r: RelectureGeste): Permission {
  if (!r.porte.ouverte) return non('porte_fermee');
  if (!ETAPES_DU_TYPE[r.type].includes(r.etape)) return non('etape_hors_geste');
  // Preuve absente sans clic d'une personne : le service ne fait pas l'appel, l'étape passe à une personne (etapeSuivante, issue `sans_preuve`).
  if (etapeParUnePersonne(r.etape, r.preuves, r.clicHumain === true)) return non('sans_preuve');
  if (PREMIERS_APPELS.includes(r.etape)) {
    if (r.fil.messageClienteApres) return non('nouveau_message');
    if (r.fil.reponseEquipeApres) return non('reponse_equipe');
    if (r.fil.humain) return non('fil_humain');
    if (r.fil.gele) return non('conversation_gelee');
  }
  const f = r.futurlog;
  switch (r.etape) {
    case 'ticket_f6':
      if ((f.etat !== 1 && f.etat !== 25 && f.etat !== 30) || f.colis) return non('etat_change');
      return shopifyAnnulable(r.shopify) ?? { permis: true };
    case 'ordercancel_apres_f6':
      // Une commande absente du relevé récent n'est pas une annulation (aucune méthode ne prouve une absence chez Futurlog).
      if (f.etat === null) return non('absente_du_releve');
      if (f.etat !== 6) return non('etat_change');
      return shopifyAnnulable(r.shopify) ?? { permis: true };
    case 'ticket_f7': {
      if ((f.etat !== 1 && f.etat !== 25 && f.etat !== 30) || f.colis) return non('etat_change');
      // Annulée, remboursée (ou montant illisible) ou retour ouvert depuis la préparation : la demande est déjà traitée (§5, revue du lot D, S6).
      if (r.shopify.annulee || r.shopify.rembourse || r.shopify.retour) return non('deja_fait');
      if (r.shopify.expedition !== 'UNFULFILLED') return non('etat_change');
      const a = r.adresse;
      if (a === undefined || a.empreinteGardee === null || a.empreinteRelue === null || a.paysGarde === null || a.paysRelu === null) return non('adresse_illisible');
      if (a.empreinteRelue === a.empreinteGardee) return non('adresse_inchangee');
      if (a.paysRelu !== a.paysGarde) return non('pays_change');
      return { permis: true };
    }
    case 'ordercreate': {
      const v = r.renvoi;
      if (v === undefined) return non('renvoi_non_relu');
      if (r.shopify.annulee || r.shopify.rembourse || v.lignesRemboursees || v.renvoiTrouve) return non('deja_fait');
      // RENVOI-ARTICLES-1228 : renvoi déjà ouvert chez Futurlog (`#19387BIS`, core/renvoi.ts), fait hors du service : jamais un second colis.
      if (v.dejaRenvoyee === true) return non('deja_renvoyee');
      if (!v.rechercheSure) return non('recherche_incertaine');
      if (!v.stockSuffisant) return non('stock');
      return { permis: true };
    }
    case 'orderupdate': {
      const t = r.tva;
      if (t === undefined || t.message !== 'unique') return non('tva_illisible');
      if (r.shopify.annulee) return non('etat_change');
      if (t.attribut === 'identique') return non('tva_deja_identique');
      if (t.attribut === 'differente') return non('tva_differente');
      return { permis: true };
    }
    case 'ticket_f9': {
      // F9-TICKET-RETOUR-1202 (décision 28) : le colis est parti (colisé ou en route, comme T13 et T180) ; jamais deux demandes de retour : un retour déjà annoncé chez
      // Futurlog, déjà ouvert ou fait dans Shopify, ou une commande annulée ou remboursée : rien n'est demandé (un seul ticket F9 par commande : tickets_commande_code).
      if (f.etat === null) return non('absente_du_releve');
      if (!ETATS_RETOUR_DEMANDABLE.includes(f.etat)) return non('etat_change');
      if (r.retourAnnonce === undefined) return non('retour_non_relu');
      if (r.retourAnnonce) return non('retour_deja_annonce');
      if (r.shopify.annulee || r.shopify.rembourse || r.shopify.retour) return non('deja_fait');
      return { permis: true };
    }
    case 'attente_constat_f6':
    case 'attente_constat_f7':
    case 'ordercancel_job':
    case 'annulation_shopify_main':
    case 'attente_transporteur':
    case 'renvoi_shopify_main':
    case 'attente_expedition_renvoi':
      return { permis: true }; // aucun appel neuf : relecture (job, suivi, Shopify) ou attente d'une personne
  }
}

// ---------- T58 : transporteur et constat (revue du lot D) ----------
// `{transporteur}` de T58 : CarrierCode Futurlog du colis (`MRE_24R` : transporteur `MRE`, service `24R`) traduit par une table FIXE. Seuls les codes
// attestés dans le dépôt (relevé GetCarriers, docs/capacites-sav.md §3 ; codes observés, docs/flux-livre-non-recu.md §5), et seulement ceux qu'admet
// aussi CARRIER_CONNU du routeur (core/route.ts) ; tout autre code (CPS, CEX, ENL…) ou un code sans séparateur : null, l'envoi est bloqué, jamais le code
// brut ni un nom deviné.
const NOMS_TRANSPORTEUR: Readonly<Record<string, string>> = {
  MRE: 'Mondial Relay', CPR: 'Colis Privé', CHR: 'Chronopost', COL: 'Colissimo', UPS: 'UPS', DHL: 'DHL', GLS: 'GLS', GLD: 'GLS', DPD: 'DPD', DPC: 'DPD',
};
export function nomTransporteur(code: string | null): string | null {
  const m = /^([A-Z0-9]{3})_[A-Z0-9]+$/.exec(code ?? '');
  return m === null ? null : (NOMS_TRANSPORTEUR[m[1]!] ?? null);
}

// Constat lu dans le suivi (correction 6 de H13) : en attente de Futurlog après une demande F6, le passage relit GetShipments ; l'état 6 (« Annulée »,
// docs/capacites-sav.md) vaut « Futurlog a annulé », un colis ou un état de colisage (35 ou plus) vaut « trop tard ». Sinon null : on attend ; un refus
// écrit en texte libre reste un constat d'une personne (« Futurlog dit que c'est trop tard », « Je reprends la main »).
export function constatDuSuivi(f: FaitsFuturlogGeste): 'futurlog_fait' | 'futurlog_trop_tard' | null {
  if (f.etat === 6 && !f.colis) return 'futurlog_fait';
  if (f.colis || (f.etat !== null && f.etat >= 35)) return 'futurlog_trop_tard';
  return null;
}

// ---------- déroulé (§5, §8.1, §8.4) ----------
// `sans_preuve` : preuve du premier appel absente et aucun clic, l'étape Shopify passe à une personne ; `shopify_annule` : cancelledAt relu après l'annulation faite
// par une personne ; `renvoi_cree` : n° de la commande de renvoi donné par une personne puis relu ; `transporteur_connu`, `colis_parti`,
// `renvoi_expedie` : faits relus par le passage.
export type IssueEtape =
  | 'accepte' | 'refuse_sur' | 'ambigu' | 'job_en_cours' | 'job_fini' | 'job_echec' | 'futurlog_fait' | 'futurlog_trop_tard' | 'repris'
  | 'sans_preuve' | 'shopify_annule' | 'renvoi_cree' | 'transporteur_connu' | 'colis_parti' | 'renvoi_expedie' | 'deja_pose';
// Revue H13 (M8) : ce qui suit une annulation faite ; absent = fiche de remboursement ouverte par le service.
export type DetailFait = 'rembourse_par_annulation' | 'paiement_libere' | 'statut_financier_inattendu' | 'remboursement_a_faire';
// `renvoi_non_transmis` (H13, fin) : renvoi créé, aucun envoi chez Futurlog deux jours ouvrés après ; la fiche attend toujours, l'équipe est prévenue une fois.
// `saisie_adresse_attendue` (lot V5) : changement d'adresse automatique, nouvelle adresse pas encore saisie dans Shopify ; marqueur écrit une fois, avec une seule exception.
export interface Suite { etape: EtapeGeste | null; etat: EtatGeste; detail?: DetailEchec | DetailClos | DetailFait | 'repris' | 'renvoi_non_transmis' | 'saisie_adresse_attendue' | `${EtapeGeste}_ambigu` }

export function etapeInitiale(type: TypeGeste, voie: VoieGeste): EtapeGeste {
  if (type === 'annulation' && voie === 'ticket_f6') return 'ticket_f6';
  if (type === 'adresse' && voie === 'ticket_f7') return 'ticket_f7';
  if (type === 'renvoi' && voie === 'ordercreate') return 'ordercreate';
  if (type === 'tva' && voie === 'orderupdate') return 'orderupdate';
  if (type === 'retour' && voie === 'ticket_f9') return 'ticket_f9';
  throw new Error('geste : voie hors geste');
}

const APPELS: readonly EtapeGeste[] = ['ordercancel_apres_f6', 'ticket_f6', 'ticket_f7', 'ordercreate', 'orderupdate', 'ticket_f9'];
// Revue H13 (M10) : étapes `confirme` où une personne peut dire « Je reprends la main » (TABLE `repris`). Jamais une étape d'appel ni orderCancel
// lancé (`ordercancel_job`) : une annulation demandée à Shopify ne se reprend pas, son issue est relue.
export const ETAPES_REPRENABLES = ['annulation_shopify_main', 'attente_transporteur', 'renvoi_shopify_main', 'attente_expedition_renvoi'] as const satisfies readonly EtapeGeste[];
// Levée du ticket F6 ou F7 d'un geste conclu (corrections de la vague 6, décision par délégation, à vérifier par Simon ; docs/decisions-delegation.md), règle unique
// lue par l'issue du passage (jobs/actions.ts depot.issue) et par « Je reprends la main » conclu tout de suite (store/gestes.ts constaterGeste). `fait` et `trop_tard`
// lèvent toujours (Futurlog a répondu). `sans_objet` lève seulement depuis une étape qui suit la réponse « fait » de Futurlog (ETAPES_APRES_FUTURLOG) : avant cette
// réponse, Futurlog a reçu la demande et peut encore agir ; le ticket reste ouvert et se règle par le clic « Réclamation réglée » (F6 et F7 réglables une fois le geste
// conclu). Un geste d'annulation ne lève que son F6, un geste d'adresse que son F7, un renvoi rien.
export const ETAPES_APRES_FUTURLOG: Readonly<Record<'annulation' | 'adresse', readonly EtapeGeste[]>> = {
  annulation: ['ordercancel_apres_f6', 'ordercancel_job', 'annulation_shopify_main'],
  adresse: ['attente_transporteur'],
};
export type LeveeDuGeste =
  | { code: 'F6'; detail: 'annulation_faite' | 'annulation_trop_tard' | 'annulation_sans_objet' }
  | { code: 'F7'; detail: 'adresse_faite' | 'adresse_trop_tard' | 'adresse_sans_objet' };
export function leveeDuGesteConclu(type: TypeGeste, etat: EtatGeste, etapeAvant: EtapeGeste | null): LeveeDuGeste | null {
  if (type !== 'annulation' && type !== 'adresse') return null;
  const issue = etat === 'fait' ? 'faite' : etat === 'trop_tard' ? 'trop_tard'
    : etat === 'sans_objet' && etapeAvant !== null && ETAPES_APRES_FUTURLOG[type].includes(etapeAvant) ? 'sans_objet' : null;
  if (issue === null) return null;
  return type === 'annulation' ? { code: 'F6', detail: `annulation_${issue}` } : { code: 'F7', detail: issue === 'faite' ? 'adresse_faite' : `adresse_${issue}` };
}
const TABLE: Partial<Record<EtapeGeste, Partial<Record<IssueEtape, Suite>>>> = {
  ordercancel_apres_f6: {
    accepte: { etape: 'ordercancel_job', etat: 'confirme' },
    refuse_sur: { etape: null, etat: 'echec', detail: 'ordercancel_refuse' },
    sans_preuve: { etape: 'annulation_shopify_main', etat: 'confirme' }, // une personne annule dans Shopify, sans rembourser
  },
  annulation_shopify_main: {
    shopify_annule: { etape: null, etat: 'fait' }, // cancelledAt relu par le passage
    repris: { etape: null, etat: 'sans_objet', detail: 'repris' },
  },
  ordercancel_job: {
    job_en_cours: { etape: 'ordercancel_job', etat: 'confirme' }, // relu au passage suivant, jamais un second orderCancel
    job_fini: { etape: null, etat: 'fait' },
    job_echec: { etape: null, etat: 'echec', detail: 'ordercancel_echec' },
  },
  ticket_f6: {
    accepte: { etape: 'attente_constat_f6', etat: 'attente_futurlog' },
    refuse_sur: { etape: null, etat: 'echec', detail: 'ticket_f6_refuse' },
  },
  attente_constat_f6: {
    futurlog_fait: { etape: 'ordercancel_apres_f6', etat: 'confirme' },
    futurlog_trop_tard: { etape: null, etat: 'trop_tard' },
    repris: { etape: null, etat: 'sans_objet', detail: 'repris' },
  },
  ticket_f7: {
    accepte: { etape: 'attente_constat_f7', etat: 'attente_futurlog' },
    refuse_sur: { etape: null, etat: 'echec', detail: 'ticket_f7_refuse' },
  },
  attente_constat_f7: {
    futurlog_fait: { etape: 'attente_transporteur', etat: 'confirme' }, // T58 attend un transporteur connu (V8)
    futurlog_trop_tard: { etape: null, etat: 'trop_tard' },
    repris: { etape: null, etat: 'sans_objet', detail: 'repris' },
  },
  attente_transporteur: {
    transporteur_connu: { etape: null, etat: 'fait' }, // T58 planifiée avec le transporteur relu
    colis_parti: { etape: null, etat: 'sans_objet', detail: 'colis_parti' }, // colis remis (40 ou plus) avant T58 : l'équipe, le suivi répondra
    repris: { etape: null, etat: 'sans_objet', detail: 'repris' },
  },
  ordercreate: {
    accepte: { etape: 'attente_expedition_renvoi', etat: 'confirme' }, // T47 planifiée ; T48 à l'expédition
    refuse_sur: { etape: null, etat: 'echec', detail: 'ordercreate_refuse' },
    sans_preuve: { etape: 'renvoi_shopify_main', etat: 'confirme' }, // une personne crée la commande de renvoi à 0 € et donne son n°
  },
  renvoi_shopify_main: {
    renvoi_cree: { etape: 'attente_expedition_renvoi', etat: 'confirme' },
    repris: { etape: null, etat: 'sans_objet', detail: 'repris' },
  },
  attente_expedition_renvoi: {
    renvoi_expedie: { etape: null, etat: 'fait' }, // T48 planifiée
    repris: { etape: null, etat: 'sans_objet', detail: 'repris' },
  },
  // FACTURE-1201 : un seul appel, orderUpdate du `vat_number`. `deja_pose` : l'attribut relu porte déjà ce n° (aucune écriture, la réponse part). Sans preuve du
  // premier appel et sans clic, la fiche attend (jobs/actions.ts) : aucune étape faite à la main pour la TVA.
  orderupdate: {
    accepte: { etape: null, etat: 'fait' },
    deja_pose: { etape: null, etat: 'fait' },
    refuse_sur: { etape: null, etat: 'echec', detail: 'orderupdate_refuse' },
  },
  // F9-TICKET-RETOUR-1202 : un seul appel, la demande de retour ; créée, la fiche est faite et T180 part (jobs/actions.ts). Le retour du colis se lit ensuite au relevé
  // des retours (jobs/retours-stocks.ts) qui prévient l'équipe une fois ; le remboursement reste son geste (décision 28).
  ticket_f9: {
    accepte: { etape: null, etat: 'fait' },
    refuse_sur: { etape: null, etat: 'echec', detail: 'ticket_f9_refuse' },
  },
};

export function etapeSuivante(etape: EtapeGeste, issue: IssueEtape): Suite {
  // Issue inconnue d'un appel (coupure, 5xx, réponse illisible) : `ambigu`, aucune étape suivante ; la relecture du passage suivant tranche.
  if (issue === 'ambigu' && APPELS.includes(etape)) return { etape: null, etat: 'ambigu', detail: `${etape}_ambigu` as const };
  const s = TABLE[etape]?.[issue];
  if (s === undefined) throw new Error(`geste : issue sans sens pour l'étape (${etape}, ${issue})`);
  return { ...s };
}

// ---------- plafonds (§8.5, D5) ----------
export interface PlafondsGeste {
  parJour: number | null; // renvois_max_par_jour, ou gestes_max_par_jour pour l'annulation et l'adresse
  valeurParJourCentimes: number | null; // renvois_valeur_max_jour_centimes (renvoi seulement)
  parDemandeur90Jours: number | null; // renvois_max_par_demandeur_90_jours (renvoi seulement)
}
export interface ComptesGeste { aujourdhui: number; valeurAujourdhuiCentimes: number; demandeur90Jours: number }
export type PermissionPlafond =
  | { permis: true; avertissement: 'aucun_plafond' | 'plafond_atteint' | null }
  | { permis: false; motif: 'position_coupee' | 'plafond_vide' | 'plafond_atteint' | 'valeur_inconnue' };

export function plafondsPermis(
  type: TypeGeste, position: PositionGeste | 'ombre', p: PlafondsGeste, c: ComptesGeste, valeurCentimes: number | null,
): PermissionPlafond {
  if (position === 'coupe' || position === 'ombre') return { permis: false, motif: 'position_coupee' };
  const renvoi = type === 'renvoi';
  const poses = renvoi ? [p.parJour, p.valeurParJourCentimes, p.parDemandeur90Jours] : [p.parJour];
  const vide = poses.some((x) => x === null);
  if (position === 'auto') {
    if (vide) return { permis: false, motif: 'plafond_vide' }; // un plafond vide n'est jamais l'infini
    if (renvoi && valeurCentimes === null) return { permis: false, motif: 'valeur_inconnue' };
  }
  const atteint = (p.parJour !== null && c.aujourdhui >= p.parJour)
    || (renvoi && p.valeurParJourCentimes !== null && (valeurCentimes === null || c.valeurAujourdhuiCentimes + valeurCentimes > p.valeurParJourCentimes))
    || (renvoi && p.parDemandeur90Jours !== null && c.demandeur90Jours >= p.parDemandeur90Jours);
  if (position === 'auto') return atteint ? { permis: false, motif: 'plafond_atteint' } : { permis: true, avertissement: null };
  // À confirmer (D5) : une personne décide ; la fiche dit « Aucun plafond fixé » ou « plafond atteint ».
  return { permis: true, avertissement: atteint ? 'plafond_atteint' : vide ? 'aucun_plafond' : null };
}

// ---------- effet réel d'un réglage (H13 §3.3, corrections 5, 10, 15) ----------
// Phrase affichée par la page Réglages pour une action, calculée par la MÊME porte que l'exécuteur (porteReponseGeste), jamais recopiée. Les conditions
// qu'elle cite sont toutes des réglages visibles : arrêt, envoi réel, envoi depuis l'application, mode du passage planifié, disjoncteur des actions,
// position, plafond, preuve du premier appel.
// Réponse tirée de la base : `modeCron` reçoit le mode EFFECTIF du flux « Question produit » et `disjoncteurOuvert` son disjoncteur (sa porte est celle
// d'un envoi automatique du flux).
export type ActionReglee = TypeGeste | 'remboursement' | 'reponse_base';
export interface EtatReglages {
  position: PositionGeste;
  arret: boolean;
  envoiActif: boolean;
  envoiManuelActif: boolean;
  modeCron: 'ombre' | 'brouillon' | 'envoi';
  disjoncteurOuvert: boolean;
  plafondJour: PlafondRemboursement; // gestes_max_par_jour, renvois_max_par_jour, remboursement_auto_max_jour_centimes ou reponse_base_auto_max_jour ; `sans_plafond` : remboursement seulement
  plafondUnite?: PlafondRemboursement; // remboursement_auto_max_centimes (remboursement seulement)
  preuve?: boolean; // preuve du premier appel de l'action (remboursement : refundcreate)
  versionApiPermise?: boolean; // remboursement : version de l'API écrite par le dernier passage permise (core/remboursement.ts versionApiPermise)
  perimetre?: PerimetreRemboursement; // remboursement : `remboursement_perimetre` (absent : défaut étroit, annulations du service)
  plafondsRenvoiComplets?: boolean; // renvoi : les trois plafonds posés (nombre et valeur du jour, cliente sur 90 jours) ; absent : faux
  plafondsRenvoiManquants?: readonly LimiteRenvoi[]; // renvoi : ceux qui manquent, nommés par la carte (revue de H13, fin)
  // Réponse tirée de la base (H13, fin) : plafonds réglables par passage et par jour (absents : DEFAUT_BASE_*), et état du plafond mensuel de dépense
  // IA (store/appels-ia.ts etatPlafond) ; hors de `ok` et `quatre_vingts` (aucun plafond fixé, atteint, illisible) rien ne part seul.
  plafondsBase?: { parPassage: number; parJour: number };
  plafondIa?: 'aucun' | 'ok' | 'quatre_vingts' | 'atteint' | null;
  // Réponse tirée de la base (revue de H13, fin) : appels de rédaction du jour, tout chemin (ombre, « Proposer une réponse », passage), comptés par la
  // porte de l'exécuteur contre `plafondsBase.parJour` (store/connaissance.ts appelsReponseBaseDuJour, core/connaissance-reponse.ts compteurBase).
  appelsBaseJour?: number;
  // Renvoi et adresse (lot V3a) : `constat_lu_futurlog` ouvert (réglage `oui` ET passage planifié en `envoi`, store/constats-lus.ts constatLuOuvert) ; absent : faux.
  constatLu?: boolean;
  aujourdhui: number; // déjà fait aujourd'hui (nombre, ou centimes pour le remboursement)
}
// Les trois limites du renvoi (revue de H13, fin) : nommées telles quelles quand l'une manque, jamais « aucun plafond » si une est posée.
export type LimiteRenvoi = 'jour' | 'valeur' | 'cliente';
export const NOMS_LIMITES_RENVOI: Readonly<Record<LimiteRenvoi, string>> = {
  jour: 'le nombre de renvois par jour', valeur: 'la valeur des renvois par jour', cliente: 'le nombre de renvois de la même cliente sur 90 jours',
};
export function limitesRenvoiManquantes(m: readonly LimiteRenvoi[] | undefined): string {
  if (m === undefined || m.length === 0) return 'il faut les trois limites du renvoi (nombre et valeur des renvois par jour, renvois de la même cliente sur 90 jours)';
  const noms = m.map((x) => NOMS_LIMITES_RENVOI[x]);
  return `il manque ${noms.length === 1 ? noms[0] : `${noms.slice(0, -1).join(', ')} et ${noms.at(-1)}`}`;
}
export type CodeEffet =
  | 'arret' | 'coupe' | 'ombre' | 'clic_impossible' | 'apres_clic' | 'a_vous_dans_shopify' | 'auto_envoi_coupe' | 'auto_mode' | 'auto_disjoncteur'
  | 'auto_sans_preuve' | 'auto_version_api' | 'auto_sans_plafond_ia' | 'auto_sans_plafond' | 'auto_plafond_atteint' | 'auto';
const centimesEnEuros = (c: number): string => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')} €`;

// Lot V3a : quand le constat lu est ouvert, la phrase du renvoi et celle de l'adresse le disent (même condition que le service : store/constats-lus.ts constatLuOuvert) ; une phrase
// d'arrêt, de coupure, d'ombre ou de clic impossible n'est jamais complétée (rien ne se fait alors).
export const PHRASE_CONSTAT_LU: Readonly<Record<'renvoi' | 'adresse', string>> = {
  renvoi: 'Le service fait aussi ce constat seul quand Futurlog écrit, dans un e-mail de son outil de tickets, qu’il reconnaît l’erreur.',
  adresse: 'Le service fait aussi ce constat seul quand Futurlog écrit, dans un e-mail de son outil de tickets, que l’adresse est modifiée.',
};
export function effetReel(action: ActionReglee, e: EtatReglages): { code: CodeEffet; phrase: string } {
  const r = effetDeBase(action, e);
  if (e.constatLu === true && (action === 'renvoi' || action === 'adresse') && ['apres_clic', 'a_vous_dans_shopify', 'auto'].includes(r.code)) {
    return { code: r.code, phrase: `${r.phrase} ${PHRASE_CONSTAT_LU[action]}` };
  }
  return r;
}
function effetDeBase(action: ActionReglee, e: EtatReglages): { code: CodeEffet; phrase: string } {
  const r = (code: CodeEffet, phrase: string) => ({ code, phrase });
  const remb = action === 'remboursement';
  const base = action === 'reponse_base';
  const renvoi = action === 'renvoi';
  if (e.arret) return r('arret', 'Arrêt demandé : rien ne part, les fiches attendent.');
  if (e.position === 'coupe') return r('coupe', 'Coupé : le service ne prépare rien.');
  const porte = porteReponseGeste(e.position, {
    arret: e.arret, envoiManuelActif: e.envoiManuelActif, envoiActif: e.envoiActif, modePassage: e.modeCron, disjoncteurOuvert: e.disjoncteurOuvert,
  }, true);
  if (e.position === 'confirme') {
    // Correction 5 : en ombre, aucune fiche réelle n'est préparée (la réponse tirée de la base est proposée dans la demande, flux à part). Revue de H13 :
    // une fiche réelle déjà préparée (née quand le planifié était en brouillon ou en envoi) part encore au clic : le passage lancé par le clic est
    // `manuels`, la porte « à confirmer » ne lit pas le mode du planifié (même porte que l'exécuteur ; testé des deux côtés).
    // Renvoi (H13, fin) : la fiche naît du constat d'une personne, jamais d'un passage ; le mode du planifié ne la retient pas.
    if (e.modeCron === 'ombre' && !base && !renvoi) {
      return r('ombre', porte.ouverte || remb
        ? 'En ombre, le service ne prépare plus de nouvelle fiche ; une fiche déjà préparée agit encore au clic d’une personne.'
        : 'En ombre, le service ne prépare plus de nouvelle fiche ; une fiche déjà préparée n’agit pas tant que les envois depuis l’application sont coupés.');
    }
    // Remboursement : avec une version d'API non permise, le service ne rembourse jamais (remboursementPermis) ; porte « à confirmer » fermée (envois depuis
    // l'application coupés) : « Je valide » reste possible, la personne rembourse elle-même (revue de H13). Premier clic vaut preuve (Simon, 2026-11-23) : sans
    // preuve posée, le clic d'une personne fait le premier appel, qui pose la preuve s'il réussit et que la relecture est conforme.
    if (remb && (e.versionApiPermise !== true || !porte.ouverte)) {
      return r('a_vous_dans_shopify', 'Préparé ; après votre validation, vous remboursez vous-même dans Shopify.');
    }
    if (!porte.ouverte) return r('clic_impossible', 'Préparé ; le clic est impossible tant que les envois depuis l’application sont coupés.');
    const premier = (remb || renvoi) && e.preuve !== true ? ' Le premier appel, réussi et relu conforme, vaut preuve du premier appel.' : '';
    if (renvoi) return r('apres_clic', `Préparé quand vous dites que Futurlog reconnaît l’erreur ; le service crée le renvoi dans les minutes qui suivent votre clic, puis prévient la cliente.${premier}`);
    if (remb && e.perimetre === 'fiches_a_montant') {
      return r('apres_clic', `Préparé ; après votre validation, le service rembourse à la tournée suivante, une seule fois, toute fiche dont le montant est ferme et relu dans Shopify, même hors de ses annulations.${premier}`);
    }
    if (remb) return r('apres_clic', `Préparé ; après votre validation, le service rembourse à la tournée suivante, une seule fois.${premier}`);
    return r('apres_clic', 'Préparé ; le service agit dans les minutes qui suivent votre clic.');
  }
  if (!porte.ouverte) {
    if (porte.motif === 'envoi_coupe') {
      return r('auto_envoi_coupe', base
        ? 'Automatique demandé, mais l’envoi réel est coupé : rien ne part seul, ni la réponse tirée de la base ni la réponse d’attente.'
        : 'Automatique demandé, mais l’envoi réel est coupé : rien ne part seul. Les fiches attendent un clic.');
    }
    if (porte.motif === 'mode_passage') {
      return r('auto_mode', e.modeCron === 'ombre'
        ? 'Automatique demandé, mais le passage planifié est en ombre : rien ne part seul.'
        : 'Automatique demandé, mais le passage planifié n’est pas en envoi : rien ne part seul.');
    }
    return r('auto_disjoncteur', base
      ? 'Automatique demandé, mais le disjoncteur « Question produit » est ouvert : rien ne part seul.'
      : 'Automatique demandé, mais le disjoncteur des actions est ouvert : rien ne part seul.');
  }
  if (remb && e.preuve !== true) {
    return r('auto_sans_preuve', 'Automatique demandé, mais le premier remboursement par le service n’est pas prouvé : les fiches attendent votre validation, puis vous remboursez dans Shopify.');
  }
  if (remb && e.versionApiPermise !== true) {
    return r('auto_version_api', 'Automatique demandé, mais la version de l’API Shopify du dernier passage ne permet pas au service de rembourser : les fiches attendent votre validation, puis vous remboursez dans Shopify.');
  }
  if (renvoi && e.preuve !== true) {
    return r('auto_sans_preuve', 'Automatique : dès que vous dites que Futurlog reconnaît l’erreur, la fiche est prête ; tant que le premier essai n’est pas prouvé, vous créez la commande de renvoi dans Shopify et donnez son numéro, puis le service prévient la cliente.');
  }
  // Même ordre que l'exécuteur (jobs/actions.ts tenterBase) : plafond mensuel de dépense IA, puis plafond propre à l'automatique, puis comptes du jour.
  if (base && e.plafondIa !== 'ok' && e.plafondIa !== 'quatre_vingts') {
    return r('auto_sans_plafond_ia', 'Automatique demandé, mais aucun plafond mensuel de dépense IA n’est fixé (ou il est atteint) : aucune réponse tirée de la base ne part seule, la réponse d’attente part comme avant.');
  }
  if (e.plafondJour === null || (remb && (e.plafondUnite ?? null) === null) || (renvoi && e.plafondsRenvoiComplets !== true)) {
    if (remb) return r('auto_sans_plafond', 'Aucun remboursement ne part seul : plafond non fixé. Les fiches attendent votre validation.');
    if (base) {
      return r('auto_sans_plafond', 'Automatique demandé, mais aucun plafond propre à l’automatique n’est fixé : aucune réponse tirée de la base ne part seule, la réponse d’attente part comme avant.');
    }
    if (renvoi) return r('auto_sans_plafond', `Automatique demandé, mais ${limitesRenvoiManquantes(e.plafondsRenvoiManquants)} : les fiches attendent un clic.`);
    return r('auto_sans_plafond', 'Automatique demandé, mais aucun plafond n’est fixé : les fiches attendent un clic.');
  }
  // ANNULATION-AUTO-1228 : la première annulation passe par un clic, qui prouve le trajet complet (jobs/actions.ts positionAnnulation).
  if (action === 'annulation' && e.preuve !== true) {
    return r('auto_sans_preuve', 'Automatique dès qu’une première annulation aura réussi avec un clic, jusque dans Shopify. D’ici là, chaque annulation attend votre clic.');
  }
  const pb = e.plafondsBase ?? { parPassage: DEFAUT_BASE_PAR_PASSAGE, parJour: DEFAUT_BASE_PAR_JOUR };
  // `sans_plafond` (remboursement seulement, décision du 2026-12-01) : la limite du jour ne retient rien ; le calcul local n'écrit nulle part ce nombre.
  const plafondJour = e.plafondJour === SANS_PLAFOND ? Number.POSITIVE_INFINITY : e.plafondJour;
  const plafondEffectif = base ? Math.min(plafondJour, pb.parJour) : plafondJour;
  if (e.aujourdhui >= plafondEffectif) {
    return r('auto_plafond_atteint', base
      ? 'Plafond du jour atteint : les questions suivantes reçoivent la réponse d’attente jusqu’à demain.'
      : 'Plafond du jour atteint : les suivantes attendent un clic jusqu’à demain.');
  }
  // Même porte que l'exécuteur : toutes les rédactions du jour (ombre comprise) contre la limite du jour réglée ; atteinte, aucune réponse ne part seule.
  if (base && (e.appelsBaseJour ?? 0) >= pb.parJour) {
    return r('auto_plafond_atteint', `Plafond du jour des rédactions atteint (${e.appelsBaseJour} rédactions sur ${pb.parJour}, celles de l’ombre et de « Proposer une réponse » comprises) : les questions suivantes reçoivent la réponse d’attente jusqu’à demain.`);
  }
  if (remb) {
    const quoi = e.perimetre === 'fiches_a_montant' ? 'toute fiche dont le montant est ferme et relu dans Shopify, même hors de ses annulations' : 'les annulations qu’il a faites';
    const sansUnite = e.plafondUnite === SANS_PLAFOND;
    const sansJour = e.plafondJour === SANS_PLAFOND;
    const limites = sansUnite && sansJour ? 'sans aucune limite de montant, ni par remboursement ni par jour'
      : `${sansUnite ? 'sans limite par remboursement' : `${centimesEnEuros(e.plafondUnite as number)} par remboursement`} et ${sansJour ? 'sans limite par jour' : `${centimesEnEuros(e.plafondJour as number)} par jour au plus`}`;
    return r('auto', `Le service rembourse seul ${quoi}, ${limites} (aujourd’hui : ${centimesEnEuros(e.aujourdhui)}) ; les autres fiches attendent votre validation.`);
  }
  if (base) {
    return r('auto', `Le service répond seul aux questions sur un produit, ${plafondEffectif} par jour au plus et ${pb.parPassage} par tournée au plus (aujourd’hui : ${e.aujourdhui}) ; sinon, la réponse d’attente part comme avant.`);
  }
  if (renvoi) {
    return r('auto', `Dès que vous dites que Futurlog reconnaît l’erreur, le service crée seul le renvoi au prochain passage planifié et prévient la cliente, ${e.plafondJour} par jour au plus (aujourd’hui : ${e.aujourdhui}) ; au-delà d’un plafond, la fiche attend un clic.`);
  }
  if (action === 'adresse') {
    return r('auto', `Vous saisissez la nouvelle adresse dans Shopify ; le service voit la saisie et prévient Futurlog, ${e.plafondJour} par jour au plus (aujourd’hui : ${e.aujourdhui}). La cliente est prévenue dès que vous dites, ou que Futurlog écrit, que l’adresse est changée ; tant qu’elle n’est pas saisie, la fiche attend.`);
  }
  // Revue de la vague 4 : en automatique, un « trop tard » de Futurlog fait partir seule T13 (jobs/actions.ts reponseTropTard) ; la carte le nomme.
  if (action === 'annulation') {
    return r('auto', `Quand la commande n’est pas encore préparée, le service demande l’annulation à Futurlog, puis l’annule dans Shopify une fois confirmée, ${e.plafondJour} par jour au plus (aujourd’hui : ${e.aujourdhui}). Au moindre doute sur la demande, la fiche attend un clic. Le remboursement garde son propre réglage. Si Futurlog dit que c’est trop tard, la cliente reçoit seule la réponse « commande trop avancée » selon où en est la commande chez Futurlog ; sinon, la demande vous revient.`);
  }
  return r('auto', `Le service agit seul, ${e.plafondJour} par jour au plus (aujourd’hui : ${e.aujourdhui}).`);
}

// Préparation réelle (correction 5) : jamais en ombre ; le passage planifié en ombre ne prépare que des fiches simulées.
export const preparationReelle = (modeCron: 'ombre' | 'brouillon' | 'envoi'): boolean => modeCron !== 'ombre';

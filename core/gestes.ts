// Écritures de H12 b (annulation, modification d'adresse, renvoi) : règles PURES. Conception `h12/ecritures.md` §5, §8, §10 ; décisions D1 à D10
// tranchées par délégation (docs/decisions-delegation.md, « H12 b »).
// - conclureGeste : une demande donne-t-elle un geste, lequel et par quelle voie (sinon un motif court : la demande reste à l'équipe) ;
// - gestePermis : relecture juste avant CHAQUE appel (faits Futurlog et Shopify, fil, porte de la réponse, preuves du lot 0) ; tout écart arrête ;
// - etapeSuivante : déroulé d'un geste, issue par issue ; une issue inconnue rend `ambigu` et n'a jamais d'étape suivante (jamais rejouée) ;
// - plafondsPermis : plafonds de la position automatique (vides = automatique refusé ; à confirmer permis, D5) ;
// - porteReponseGeste : une seule porte pour la réponse d'un geste ; fermée, le geste lui-même n'est pas exécuté (gestePermis, `porte_fermee`).
// Aucun appel, aucune base, aucune écriture : l'exécuteur (jobs/actions.ts, lot D) les appelle. Isolé du routeur comme core/remboursement.ts : il lit
// seulement les lexiques (core/route/lexiques.ts), jamais core/route.ts. Le lexique d'adresse du routeur (ADRESSE_OU_RELAIS, LIEU_ADRESSE_CONTACT, non
// exportés) n'est PAS recopié : son constat arrive en entrée (`lexiqueAdresse`), calculé par l'exécuteur sur la liste exportée du routeur (lot D).
import { langueDetectee, lire, plusieursCommandesEvoquees, sansRaisonT13, VOCABULAIRE_T13, VOCABULAIRE_T13_EN, vocabulaireFerme } from './route/lexiques.ts';
import { chiffres } from './route/numero.ts';
import { MESURES_LEVEES } from './gestes-positions.ts';
import type { PositionGeste, TypeGeste } from './gestes-positions.ts';

export { CLES_GESTES, MESURES_LEVEES, POSITIONS_GESTE, TYPES_GESTE, positionDeValeur } from './gestes-positions.ts';
export type { PositionGeste, TypeGeste } from './gestes-positions.ts';

// ---------- listes fermées (relues par store/schema-gestes.ts pour les CHECK de la migration 0052) ----------
export const VOIES_GESTE = ['cancelorder', 'ticket_f6', 'ticket_f7', 'ordercreate'] as const;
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
export const CONSTATS_GESTE = ['futurlog_fait', 'futurlog_trop_tard', 'repris'] as const;
export type ConstatGeste = (typeof CONSTATS_GESTE)[number];
export const MESURES_GESTE = ['accord', 'desaccord', 'inconnu'] as const;
export const ETAPES_GESTE = [
  'cancelorder', 'ordercancel_apres_cancelorder', 'ticket_f6', 'attente_constat_f6', 'ordercancel_apres_f6', 'ordercancel_job',
  'ticket_f7', 'attente_constat_f7', 'ordercreate',
] as const;
export type EtapeGeste = (typeof ETAPES_GESTE)[number];
const ETAPES_DU_TYPE: Readonly<Record<TypeGeste, readonly EtapeGeste[]>> = {
  annulation: ['cancelorder', 'ordercancel_apres_cancelorder', 'ticket_f6', 'attente_constat_f6', 'ordercancel_apres_f6', 'ordercancel_job'],
  adresse: ['ticket_f7', 'attente_constat_f7'],
  renvoi: ['ordercreate'],
};
// Étapes qui font le premier appel externe d'un geste : le fil y est relu (§8.2), car CancelOrder et orderCancel sont irréversibles.
const PREMIERS_APPELS: readonly EtapeGeste[] = ['cancelorder', 'ticket_f6', 'ticket_f7', 'ordercreate'];

// ---------- inconnues du lot 0 (§12) : chemins fermés par le code ----------
// `cancelorder_forme` : route, corps et réponses de CancelOrder absents du dépôt (aucune doc Futurlog lue ici) ; `ordercancel_sans_remboursement` :
// la page orderCancel 2026-10 ne dit pas ce que fait un appel sans refundMethod ; `ordercreate_jeton` : orderCreate exige un jeton hors ligne, le
// dépôt utilise client_credentials. Une preuve entre dans PREUVES_ACQUISES seulement avec sa mesure écrite (docs/capacites-sav.md) et l'accord de
// Simon pour le premier appel réel (D3) ; d'ici là, toute étape qui en dépend est refusée (`preuve_manquante`). Suites : tasks/todo.md H12-LOT0-*.
export const PREUVES_LOT_0 = ['cancelorder_forme', 'ordercancel_sans_remboursement', 'ordercreate_jeton'] as const;
export type PreuveLot0 = (typeof PREUVES_LOT_0)[number];
export const PREUVES_ACQUISES: readonly PreuveLot0[] = [];
// Toute étape d'une annulation dépend de orderCancel : une demande F6 ne part pas tant qu'on ne sait pas finir le geste sans rembourser.
const PREUVES_DE: Readonly<Record<EtapeGeste, readonly PreuveLot0[]>> = {
  cancelorder: ['cancelorder_forme', 'ordercancel_sans_remboursement'],
  ordercancel_apres_cancelorder: ['ordercancel_sans_remboursement'],
  ticket_f6: ['ordercancel_sans_remboursement'],
  attente_constat_f6: ['ordercancel_sans_remboursement'],
  ordercancel_apres_f6: ['ordercancel_sans_remboursement'],
  ordercancel_job: ['ordercancel_sans_remboursement'],
  ticket_f7: [],
  attente_constat_f7: [],
  ordercreate: ['ordercreate_jeton'],
};
export function preuvesManquantes(etape: EtapeGeste, acquises: readonly PreuveLot0[] = PREUVES_ACQUISES): PreuveLot0[] {
  return PREUVES_DE[etape].filter((p) => !acquises.includes(p));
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
  | ({ demande: 'modification' } & EntreeRouteur)
  | {
    demande: 'renvoi';
    constat: 'futurlog_reconnait_erreur' | 'perte_confirmee'; // clic d'une personne qui a lu la réponse de Futurlog
    ticketF2Cree: boolean; // ticket F2 `cree` sur le dossier
    ticketPerteCree: boolean; // ticket F1 ou F3 `cree` sur le dossier
    renvoiApresPerteRenseigne: boolean; // valeur `renvoi_apres_perte` (D8)
    lignes: readonly LigneRenvoi[]; // validation F2 (store/validations.ts) : SKU et quantités
    shopify: FaitsShopifyGeste; // commande d'origine
  };
export type MotifAucunGeste =
  | 'sortie_routeur' | 'identite_voie' | 'intentions_divergentes' | 'plusieurs_commandes' | 'adresse_ou_relais' | 'sans_lexique_adresse'
  | 'remboursement_mele' | 'hors_vocabulaire' | 'deja_annulee' | 'deja_traitee' | 'shopify_expediee' | 'paiement_non_encaisse' | 'etat_futurlog'
  | 'sans_ticket' | 'sans_lignes' | 'renvoi_apres_perte_vide';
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

export function conclureGeste(e: EntreeConclusion): Conclusion {
  if (e.demande === 'renvoi') {
    if (e.constat === 'futurlog_reconnait_erreur' && !e.ticketF2Cree) return { aucun: 'sans_ticket' };
    if (e.constat === 'perte_confirmee' && !e.ticketPerteCree) return { aucun: 'sans_ticket' };
    if (e.constat === 'perte_confirmee' && !e.renvoiApresPerteRenseigne) return { aucun: 'renvoi_apres_perte_vide' };
    if (e.lignes.length === 0 || !e.lignes.every((l) => l.sku.trim() !== '' && Number.isSafeInteger(l.quantite) && l.quantite > 0)) return { aucun: 'sans_lignes' };
    if (e.shopify.annulee) return { aucun: 'deja_annulee' };
    if (e.shopify.rembourse || e.shopify.retour) return { aucun: 'deja_traitee' };
    return { type: 'renvoi', voie: 'ordercreate', lignes: e.lignes.map((l) => ({ ...l })) };
  }
  const commun = communRouteur(e, e.demande);
  if (commun !== null) return { aucun: commun };
  if (e.demande === 'modification') {
    if (!e.lexiqueAdresse) return { aucun: 'sans_lexique_adresse' };
    if (lire(e.texte).remboursement) return { aucun: 'remboursement_mele' };
    if (e.shopify.annulee) return { aucun: 'deja_annulee' };
    if (e.shopify.rembourse || e.shopify.retour) return { aucun: 'deja_traitee' };
    if (e.shopify.expedition !== 'UNFULFILLED') return { aucun: 'shopify_expediee' };
    if (e.futurlog.etat === 1 && !e.futurlog.colis) return { type: 'adresse', voie: 'ticket_f7' };
    return { aucun: 'etat_futurlog' };
  }
  // Annulation : gardes de T13 rejouées (le routeur sort avant elles), comme l'exigent F6 et T54 (core/catalogue-modeles.ts).
  if (e.lexiqueAdresse) return { aucun: 'adresse_ou_relais' };
  if (lire(e.texte).remboursement) return { aucun: 'remboursement_mele' };
  const langue = langueDetectee(e.texte);
  const liste = langue === 'fr' || langue === 'indetermine' ? VOCABULAIRE_T13 : langue === 'en' ? VOCABULAIRE_T13_EN : null;
  if (liste === null || !vocabulaireFerme(sansRaisonT13(e.texte), liste, e.noms, new Set([chiffres(e.numero)]))) return { aucun: 'hors_vocabulaire' };
  if (e.shopify.annulee) return { aucun: 'deja_annulee' };
  if (e.shopify.rembourse || e.shopify.retour) return { aucun: 'deja_traitee' };
  if (e.shopify.expedition !== 'UNFULFILLED') return { aucun: 'shopify_expediee' };
  if (e.shopify.financier !== 'PAID') return { aucun: 'paiement_non_encaisse' };
  if (e.futurlog.colis) return { aucun: 'etat_futurlog' };
  if (e.futurlog.etat === 1) return { type: 'annulation', voie: 'cancelorder' };
  if (e.futurlog.etat === 25 || e.futurlog.etat === 30) return { type: 'annulation', voie: 'ticket_f6' };
  return { aucun: 'etat_futurlog' };
}

// ---------- porte de la réponse (§8.8) ----------
export type ModePassageGeste = 'ombre' | 'brouillon' | 'envoi' | 'manuels';
export interface ReglagesPorte {
  arret: boolean; // interrupteur_arret
  envoiManuelActif: boolean; // envoi_manuel_actif
  envoiActif: boolean; // envoi_actif
  modePassage: ModePassageGeste; // mode du passage en cours
  disjoncteurOuvert: boolean; // disjoncteur du flux de la réponse
}
export type MotifPorte =
  | 'ombre' | 'position_coupee' | 'arret' | 'envoi_manuel_coupe' | 'texte_non_vu' | 'auto_non_mesure' | 'envoi_coupe' | 'disjoncteur_ouvert' | 'mode_passage';
export type PorteReponse = { ouverte: true } | { ouverte: false; motif: MotifPorte };

// `vu` : une personne a cliqué après avoir vu le texte rendu sur la fiche (clic du geste, « Je l'ai fait dans Shopify », constat, « Envoyer le suivi »).
// `mesures` : levées par la mesure (MESURES_LEVEES) ; un paramètre pour le test, jamais pour l'exécuteur.
export function porteReponseGeste(
  type: TypeGeste, position: PositionGeste | 'ombre', r: ReglagesPorte, vu: boolean, mesures: Readonly<Record<TypeGeste, boolean>> = MESURES_LEVEES,
): PorteReponse {
  if (position === 'ombre') return { ouverte: false, motif: 'ombre' };
  if (position === 'coupe') return { ouverte: false, motif: 'position_coupee' };
  if (r.arret) return { ouverte: false, motif: 'arret' };
  if (position === 'confirme') {
    if (!r.envoiManuelActif) return { ouverte: false, motif: 'envoi_manuel_coupe' };
    if (!vu) return { ouverte: false, motif: 'texte_non_vu' };
    return { ouverte: true };
  }
  if (!mesures[type]) return { ouverte: false, motif: 'auto_non_mesure' };
  if (!r.envoiActif) return { ouverte: false, motif: 'envoi_coupe' };
  if (r.disjoncteurOuvert) return { ouverte: false, motif: 'disjoncteur_ouvert' };
  if (r.modePassage !== 'envoi') return { ouverte: false, motif: 'mode_passage' };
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
  renvoi?: { stockSuffisant: boolean; renvoiTrouve: boolean; rechercheSure: boolean; lignesRemboursees: boolean };
  preuves?: readonly PreuveLot0[]; // absent : PREUVES_ACQUISES (seul l'exécuteur réel l'omet ; les tests le posent)
}
export type MotifRelecture =
  | 'porte_fermee' | 'etape_hors_geste' | 'preuve_manquante' | 'nouveau_message' | 'reponse_equipe' | 'fil_humain' | 'conversation_gelee'
  | 'etat_change' | 'deja_fait' | 'absente_du_releve' | 'adresse_inchangee' | 'adresse_illisible' | 'pays_change' | 'renvoi_non_relu'
  | 'recherche_incertaine' | 'stock';
export type Permission = { permis: true } | { permis: false; motif: MotifRelecture; preuves?: PreuveLot0[] };
// Codes `detail` qu'écrit le service quand il clôt un geste `sans_objet` (relecture, ou chemin fermé de l'exécuteur) ; `repris` : « Je reprends la main » ;
// `ambigu_verifie` : une personne a vérifié une issue inconnue puis clos la fiche. L'écran a une phrase pour chacun (vocabulaire GESTE.plusPossibleDe).
export type DetailClos = Exclude<MotifRelecture, 'porte_fermee'> | 'commande_introuvable' | 'ticket_rendu_impossible' | 'ticket_deja_ligne' | 'executeur_non_construit';
// Codes `detail` d'un geste `echec` (TABLE ci-dessous : refus sûr d'un appel, job en échec).
export type DetailEchec = 'annulee_futurlog_pas_shopify' | 'ordercancel_refuse' | 'ordercancel_echec' | 'ticket_f6_refuse' | 'ticket_f7_refuse' | 'ordercreate_refuse';
const non = (motif: MotifRelecture): Permission => ({ permis: false, motif });

function shopifyAnnulable(s: FaitsShopifyGeste): Permission | null {
  if (s.annulee || s.rembourse || s.retour) return non('deja_fait');
  if (s.expedition !== 'UNFULFILLED' || s.financier !== 'PAID') return non('etat_change');
  return null;
}

export function gestePermis(r: RelectureGeste): Permission {
  if (!r.porte.ouverte) return non('porte_fermee');
  if (!ETAPES_DU_TYPE[r.type].includes(r.etape)) return non('etape_hors_geste');
  const manquantes = preuvesManquantes(r.etape, r.preuves ?? PREUVES_ACQUISES);
  if (manquantes.length > 0) return { permis: false, motif: 'preuve_manquante', preuves: manquantes };
  if (PREMIERS_APPELS.includes(r.etape)) {
    if (r.fil.messageClienteApres) return non('nouveau_message');
    if (r.fil.reponseEquipeApres) return non('reponse_equipe');
    if (r.fil.humain) return non('fil_humain');
    if (r.fil.gele) return non('conversation_gelee');
  }
  const f = r.futurlog;
  switch (r.etape) {
    case 'cancelorder':
      if (f.etat !== 1 || f.colis) return non('etat_change');
      return shopifyAnnulable(r.shopify) ?? { permis: true };
    case 'ordercancel_apres_cancelorder':
      if ((f.etat !== 1 && f.etat !== 6) || f.colis) return non('etat_change');
      return shopifyAnnulable(r.shopify) ?? { permis: true };
    case 'ticket_f6':
      if ((f.etat !== 1 && f.etat !== 25 && f.etat !== 30) || f.colis) return non('etat_change');
      return shopifyAnnulable(r.shopify) ?? { permis: true };
    case 'ordercancel_apres_f6':
      // Une commande absente du relevé récent n'est pas une annulation (aucune méthode ne prouve une absence chez Futurlog).
      if (f.etat === null) return non('absente_du_releve');
      if (f.etat !== 6) return non('etat_change');
      return shopifyAnnulable(r.shopify) ?? { permis: true };
    case 'ticket_f7': {
      if (f.etat !== 1 || f.colis) return non('etat_change');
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
      if (!v.rechercheSure) return non('recherche_incertaine');
      if (!v.stockSuffisant) return non('stock');
      return { permis: true };
    }
    case 'attente_constat_f6':
    case 'attente_constat_f7':
    case 'ordercancel_job':
      return { permis: true }; // aucun appel neuf : relecture du job ou attente d'un constat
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

// Constats fermés par le code (motif nommé). « Futurlog a fait le changement » d'une adresse vaut « texte de T58 vu » : or l'écran ne peut pas montrer T58
// en entier (le transporteur n'est connu qu'à la remise du colis, lot 0 (a bis)). Fermé tant que H12-T58-TRANSPORTEUR n'est pas tranchée : la personne
// reprend la main et répond depuis la demande. Relu par le magasin (store/gestes.ts constaterGeste) et par l'écran (application/lib/gestes-ecran.ts).
export type MotifConstatFerme = 'reponse_non_montree';
const CONSTATS_FERMES: Partial<Record<EtapeGeste, Partial<Record<ConstatGeste, MotifConstatFerme>>>> = {
  attente_constat_f7: { futurlog_fait: 'reponse_non_montree' },
};
export function constatFerme(etape: EtapeGeste | null, constat: ConstatGeste): MotifConstatFerme | null {
  return etape === null ? null : (CONSTATS_FERMES[etape]?.[constat] ?? null);
}
export const ETAPES_CONSTAT_FERME = (constat: ConstatGeste): EtapeGeste[] => ETAPES_GESTE.filter((e) => constatFerme(e, constat) !== null);

// ---------- déroulé (§5, §8.1, §8.4) ----------
export type IssueEtape =
  | 'accepte' | 'refuse_sur' | 'ambigu' | 'job_en_cours' | 'job_fini' | 'job_echec' | 'futurlog_fait' | 'futurlog_trop_tard' | 'repris';
export interface Suite { etape: EtapeGeste | null; etat: EtatGeste; detail?: DetailEchec | DetailClos | 'repris' | `${EtapeGeste}_ambigu` }

export function etapeInitiale(type: TypeGeste, voie: VoieGeste): EtapeGeste {
  if (type === 'annulation' && (voie === 'cancelorder' || voie === 'ticket_f6')) return voie;
  if (type === 'adresse' && voie === 'ticket_f7') return 'ticket_f7';
  if (type === 'renvoi' && voie === 'ordercreate') return 'ordercreate';
  throw new Error('geste : voie hors geste');
}

const APPELS: readonly EtapeGeste[] = ['cancelorder', 'ordercancel_apres_cancelorder', 'ordercancel_apres_f6', 'ticket_f6', 'ticket_f7', 'ordercreate'];
const TABLE: Partial<Record<EtapeGeste, Partial<Record<IssueEtape, Suite>>>> = {
  cancelorder: {
    accepte: { etape: 'ordercancel_apres_cancelorder', etat: 'confirme' },
    refuse_sur: { etape: 'ticket_f6', etat: 'confirme' }, // entrepôt MPO/MPM : seule Futurlog annule une commande transmise
  },
  ordercancel_apres_cancelorder: {
    accepte: { etape: 'ordercancel_job', etat: 'confirme' },
    refuse_sur: { etape: null, etat: 'echec', detail: 'annulee_futurlog_pas_shopify' }, // annuler dans Shopify à la main, sans rembourser
  },
  ordercancel_apres_f6: {
    accepte: { etape: 'ordercancel_job', etat: 'confirme' },
    refuse_sur: { etape: null, etat: 'echec', detail: 'ordercancel_refuse' },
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
    futurlog_fait: { etape: null, etat: 'fait' },
    futurlog_trop_tard: { etape: null, etat: 'trop_tard' },
    repris: { etape: null, etat: 'sans_objet', detail: 'repris' },
  },
  ordercreate: {
    accepte: { etape: null, etat: 'fait' },
    refuse_sur: { etape: null, etat: 'echec', detail: 'ordercreate_refuse' },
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
  valeurParJourCentimes: number | null; // valeur_renvois_max_par_jour_eur, en centimes (renvoi seulement)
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

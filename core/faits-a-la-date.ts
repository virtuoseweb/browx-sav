// Faits « à la date » du message rejoué (lot R1 du rejeu par fil entier, conception du rejeu, 2026-11-23). Module pur : ni base ni réseau.
// Le rejeu lit Shopify et Futurlog AUJOURD'HUI : une annulation, un remboursement, un retour ou un état Futurlog posés par l'équipe APRÈS le message
// rejoué fuiraient dans la décision (Simon : « ni état de la base postérieur à la date du message »). Règle :
//  - un fait DATÉ postérieur à `t` disparaît (il n'existait pas encore) : commande créée après t, annulation, remboursement, livraison, événement du
//    transporteur (SUIVI-COLIS-1202 : un jour Colis Privé égal à celui du message est retiré aussi) ;
//  - un fait NON DATÉ qui a pu naître après `t` est MASQUÉ : neutralisé (retours, remboursement sans date, statut financier remboursé) et son code noté ;
//  - un fait non daté qu'aucune valeur neutre ne remplace sans deviner (statut d'expédition Shopify que Fulfillment.createdAt ne date pas, état Futurlog que
//    ni les observations ni les faits ne datent) est gardé tel quel et son code noté : la décision qui le lit n'est jamais « rouge », seulement non mesurable.
// Futurlog : le dernier changement vers l'état courant a eu lieu dans ]etatAvantVuLe, etatDepuis] (observations_colis, migration 0060). État vu depuis
// t ou avant : gardé. Ancien état encore vu à t ou après (etatAvantVuLe ≥ t), ou état courant différent de l'observé alors que l'observé a été vu à t
// ou après (derniereVue ≥ t, ou inconnue) : né après le message, retiré (futurlog_posterieur). État courant différent de l'observé, vu pour la dernière
// fois avant t : changé dans ]derniereVue, maintenant], non daté par rapport à t. Changement non daté par rapport à t (première vue après t sans état précédent vu, ou t dans l'intervalle du changement) et
// état jamais observé : gardé tel quel et noté (futurlog_non_date). La première vue d'un état est presque toujours POSTÉRIEURE au message (le passage
// qui le traite observe après lui) : la retirer ferait dire « état non relu » à presque chaque rejeu (régression mesurée sur base le 2026-11-23).
// Les codes sont fermés (CODES_MASQUE) : jamais un numéro de commande ni un texte.
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { instantParis } from './route/calendrier.ts';
import { evenementsALaDate } from './suivi-transporteur.ts';

export const CODES_MASQUE = [
  'commande_posterieure', 'remboursement_non_date', 'article_rembourse_non_date', 'statut_financier_non_date', 'retours_non_dates',
  'expedition_non_datee', 'futurlog_non_date', 'futurlog_posterieur',
] as const;
export type CodeMasque = (typeof CODES_MASQUE)[number];

const avantOuA = (iso: string | null | undefined, t: Date): boolean => iso != null && !Number.isNaN(Date.parse(iso)) && Date.parse(iso) <= t.getTime();
const REMBOURSE = new Set(['REFUNDED', 'PARTIALLY_REFUNDED']);

export function commandeALaDate(c: CommandeShopify, t: Date): { commande: CommandeShopify | null; masques: CodeMasque[] } {
  if (!avantOuA(c.creeeLe, t)) return { commande: null, masques: ['commande_posterieure'] };
  const masques: CodeMasque[] = [];
  const x: CommandeShopify = { ...c, annuleeLe: avantOuA(c.annuleeLe, t) ? c.annuleeLe : null };
  if (c.livraisonLe !== undefined) x.livraisonLe = avantOuA(c.livraisonLe, t) ? c.livraisonLe : null;
  // SUIVI-COLIS-1202 : événements du transporteur datés un par un (core/suivi-transporteur.ts evenementsALaDate) ; un événement postérieur au message
  // disparaît, le fait est recalculé sur ceux qui restent (aucun code de masque : rien n'est non daté).
  if (c.suiviShopify != null) x.suiviShopify = evenementsALaDate(c.suiviShopify, t);
  // Remboursements : datés un par un (Refund.createdAt) ; liste absente ou tronquée avec un remboursement : masqué.
  let rembourseAvant: boolean | null = null; // null : inconnu
  if (Array.isArray(c.remboursementsLe)) {
    const gardes = c.remboursementsLe.filter((d) => avantOuA(d, t));
    x.remboursementsLe = gardes;
    rembourseAvant = gardes.length > 0;
    x.remboursement = c.remboursement && rembourseAvant;
  } else if (c.remboursement) {
    x.remboursement = false;
    masques.push('remboursement_non_date');
  }
  // REMB-DETAIL-1218 : la somme remboursée lue aujourd'hui ne vaut à t que si tous les remboursements datés le précèdent.
  if (c.montantRembourse !== undefined && c.montantRembourse !== null) {
    const tous = Array.isArray(c.remboursementsLe) && c.remboursementsLe.length > 0 && c.remboursementsLe.every((d) => avantOuA(d, t));
    if (!tous) x.montantRembourse = null;
  }
  // Article remboursé ou retiré : sans date propre. Gardé seulement si un remboursement daté le précède (tous ses remboursements sont ≤ t).
  if (c.articleRembourse) {
    const tousAvant = Array.isArray(c.remboursementsLe) && c.remboursementsLe.length > 0 && c.remboursementsLe.every((d) => avantOuA(d, t));
    if (!tousAvant) {
      x.articleRembourse = false;
      if (rembourseAvant !== false) masques.push('article_rembourse_non_date');
    }
  }
  // Statut financier remboursé : vrai à t seulement si un remboursement daté le précède ; sinon l'état d'avant est inconnu.
  if (c.statutFinancier != null && REMBOURSE.has(c.statutFinancier) && rembourseAvant !== true) {
    x.statutFinancier = null;
    masques.push('statut_financier_non_date');
  }
  if (c.statutsRetours.length > 0) {
    x.statutsRetours = [];
    masques.push('retours_non_dates');
  }
  if (c.statutExpedition !== 'UNFULFILLED') {
    const s = statutExpeditionALaDate(c, t);
    if (s === null) masques.push('expedition_non_datee');
    else x.statutExpedition = s;
  }
  return { commande: x, masques };
}

// REJEU-FAITS-DATES-1126 : statut d'expédition Shopify à t, reconstruit par Fulfillment.createdAt (connectors/shopify.ts expeditionsCreeesLe) ; null : non
// daté (masque). Le routage ne lit que UNFULFILLED, FULFILLED et le reste (PARTIALLY_FULFILLED, jobs/entree.ts commandeLue), et C9 compare à UNFULFILLED.
// Seuls FULFILLED et PARTIALLY_FULFILLED naissent des expéditions : un autre statut (ON_HOLD, IN_PROGRESS…) ne se reconstruit pas. Aucune expédition créée à t
// ou avant : pas encore expédiée, UNFULFILLED (colisées observées UNFULFILLED, 53 sur 53, docs/flux-ou-est-mon-colis.md) ; toutes créées à t ou avant, aucune
// annulée, aucun article retiré (une modification de commande change le statut sans expédition) : statut gardé. Expédition annulée créée à t ou avant (date
// d'annulation non lue), cas partiel, liste absente, illisible ou tronquée (5 lues) : non daté.
const STATUTS_DES_EXPEDITIONS: ReadonlySet<string> = new Set(['FULFILLED', 'PARTIALLY_FULFILLED']);
function statutExpeditionALaDate(c: CommandeShopify, t: Date): string | null {
  const liste = c.expeditionsCreeesLe;
  if (!STATUTS_DES_EXPEDITIONS.has(c.statutExpedition) || !Array.isArray(liste) || liste.length === 0) return null;
  const avant = liste.filter((f) => avantOuA(f.creeeLe, t));
  if (avant.length === 0) return 'UNFULFILLED';
  if (avant.length === liste.length && !avant.some((f) => f.annulee) && !c.articleRembourse) return c.statutExpedition;
  return null;
}

// État Futurlog à la date (règle ci-dessus). Les observations datent d'abord ; un état qu'elles ne datent pas (futurlog_non_date) se date ensuite par les
// faits (REJEU-FAITS-DATES-1126) : ShippingDate des colis (jour de Paris) et livraison Shopify (Fulfillment.deliveredAt, `livraisonLe`).
export interface ObservationDatee { etat: number; etatDepuis: Date; derniereVue?: Date; etatAvantVuLe?: Date | null }
export function expeditionALaDate(
  e: ExpeditionFuturlog, obs: ObservationDatee | null, t: Date, livraisonLe?: string | null,
): { expedition: ExpeditionFuturlog | null; masque: CodeMasque | null } {
  const r = parObservation(e, obs, t);
  if (r.masque !== 'futurlog_non_date') return r;
  return datePar(e, t, livraisonLe) ? { expedition: e, masque: null } : r;
}

function parObservation(e: ExpeditionFuturlog, obs: ObservationDatee | null, t: Date): { expedition: ExpeditionFuturlog | null; masque: CodeMasque | null } {
  if (obs === null) return { expedition: e, masque: 'futurlog_non_date' };
  if (obs.etat !== e.codeEtat) {
    return obs.derniereVue === undefined || obs.derniereVue.getTime() >= t.getTime()
      ? { expedition: null, masque: 'futurlog_posterieur' } : { expedition: e, masque: 'futurlog_non_date' };
  }
  if (obs.etatDepuis.getTime() <= t.getTime()) return { expedition: e, masque: null };
  if (obs.etatAvantVuLe != null && obs.etatAvantVuLe.getTime() >= t.getTime()) return { expedition: null, masque: 'futurlog_posterieur' };
  return { expedition: e, masque: 'futurlog_non_date' };
}

// Fin du jour de Paris d'une ShippingDate (yyyy-MM-dd) : minuit de Paris du lendemain ; null si illisible.
function finDuJourParis(jour: string | null): number | null {
  const m = jour === null ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(jour);
  if (m === null) return null;
  const fin = instantParis(Number(m[1]), Number(m[2]), Number(m[3]) + 1, 0, 0).getTime();
  return Number.isNaN(fin) ? null : fin;
}

// État courant valable à t, prouvé par les faits (un état de colis ne recule pas). Ce que le routage tranche (core/route.ts §3.1) :
//  - avant le jour d'enlèvement, l'état était sous 40, mais le routage distingue 1 et 25 (T10), 30 colisée (T1, âge du colisage) et 30 non colisée : non daté ;
//  - après la fin du jour d'expédition, l'état est entre 40 (« Expédiée », qui peut durer des jours : T11 et ligne C lisent 40 depuis la ShippingDate) et
//    l'état courant. Le routage ne traite pas 40 comme 55 et 60 (ni changement daté ni preuve du transporteur pour 40) : seul un état courant 40 sur chaque
//    colis est exact à t ; un colis à 50, 55 ou 60 laisse l'intervalle ouvert sur 40, non daté. Le jour même de l'expédition (35 ou 40) : non daté ;
//  - état 90 et livraison Shopify datée à t ou avant : livrée à t. Livraison après t : en route ou au point de retrait (40 à 70), non daté.
function datePar(e: ExpeditionFuturlog, t: Date, livraisonLe: string | null | undefined): boolean {
  if (e.colis.length === 0) return false;
  const tous = (code: number) => e.codeEtat === code && e.colis.every((c) => c.codeEtat === code);
  if (tous(90)) return livraisonLe != null && avantOuA(livraisonLe, t);
  if (tous(40)) {
    const fins = e.colis.map((c) => finDuJourParis(c.dateExpedition));
    return fins.every((f): f is number => f !== null && t.getTime() >= f);
  }
  return false;
}

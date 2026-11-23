// Faits « à la date » du message rejoué (lot R1 du rejeu par fil entier, conception du rejeu, 2026-11-23). Module pur : ni base ni réseau.
// Le rejeu lit Shopify et Futurlog AUJOURD'HUI : une annulation, un remboursement, un retour ou un état Futurlog posés par l'équipe APRÈS le message
// rejoué fuiraient dans la décision (Simon : « ni état de la base postérieur à la date du message »). Règle :
//  - un fait DATÉ postérieur à `t` disparaît (il n'existait pas encore) : commande créée après t, annulation, remboursement, livraison ;
//  - un fait NON DATÉ qui a pu naître après `t` est MASQUÉ : neutralisé (retours, remboursement sans date, statut financier remboursé) et son code noté ;
//  - un fait non daté qu'aucune valeur neutre ne remplace sans deviner (statut d'expédition Shopify, faute de `createdAt` des expéditions dans la requête
//    du connecteur) est gardé tel quel et son code noté : la décision qui le lit n'est jamais « rouge », seulement non mesurable.
// Futurlog : le dernier changement vers l'état courant a eu lieu dans ]etatAvantVuLe, etatDepuis] (observations_colis, migration 0060). État vu depuis
// t ou avant : gardé. Ancien état encore vu à t ou après (etatAvantVuLe ≥ t), ou état courant différent de l'observé alors que l'observé a été vu à t
// ou après (derniereVue ≥ t, ou inconnue) : né après le message, retiré (futurlog_posterieur). État courant différent de l'observé, vu pour la dernière
// fois avant t : changé dans ]derniereVue, maintenant], non daté par rapport à t. Changement non daté par rapport à t (première vue après t sans état précédent vu, ou t dans l'intervalle du changement) et
// état jamais observé : gardé tel quel et noté (futurlog_non_date). La première vue d'un état est presque toujours POSTÉRIEURE au message (le passage
// qui le traite observe après lui) : la retirer ferait dire « état non relu » à presque chaque rejeu (régression mesurée sur base le 2026-11-23).
// Les codes sont fermés (CODES_MASQUE) : jamais un numéro de commande ni un texte.
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';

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
  if (c.statutExpedition !== 'UNFULFILLED') masques.push('expedition_non_datee');
  return { commande: x, masques };
}

// État Futurlog à la date (règle ci-dessus).
export interface ObservationDatee { etat: number; etatDepuis: Date; derniereVue?: Date; etatAvantVuLe?: Date | null }
export function expeditionALaDate(e: ExpeditionFuturlog, obs: ObservationDatee | null, t: Date): { expedition: ExpeditionFuturlog | null; masque: CodeMasque | null } {
  if (obs === null) return { expedition: e, masque: 'futurlog_non_date' };
  if (obs.etat !== e.codeEtat) {
    return obs.derniereVue === undefined || obs.derniereVue.getTime() >= t.getTime()
      ? { expedition: null, masque: 'futurlog_posterieur' } : { expedition: e, masque: 'futurlog_non_date' };
  }
  if (obs.etatDepuis.getTime() <= t.getTime()) return { expedition: e, masque: null };
  if (obs.etatAvantVuLe != null && obs.etatAvantVuLe.getTime() >= t.getTime()) return { expedition: null, masque: 'futurlog_posterieur' };
  return { expedition: e, masque: 'futurlog_non_date' };
}

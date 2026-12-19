// RENVOI-FUTURLOG-1219 : renvoi proposé sur l'ISSUE lue chez Futurlog (messages publics du ticket au portail MyFuturLog, migration 0094), pour la moitié des
// renvois de l'équipe qui suit un colis perdu, bloqué ou revenu (mesure du 2026-12-19 : 11 conversations sur 22 en 8 jours). Règles PURES, lues par la seule
// préparation SIMULÉE de l'ombre (jobs/ombre-humain.ts) : aucune fiche réelle, aucun effet dehors.
// Le texte de Futurlog est une donnée non fiable : seules des formulations fermées, repliées, comptent, et seulement dans un message écrit par Futurlog
// (auteur `futurlog` du portail), daté avant le message de la cliente jugé. Aucune valeur n'en est extraite.
//  - `renvoi_conseille` : Futurlog propose ou conseille la commande de renvoi (« faire une commande de renvoi », « souhaitez-vous réaliser une commande
//    de renvoi », « nous vous conseillons d'envoyer une commande de renvoi », « je vous laisse faire une commande de renvoi ») ;
//  - `perte_validee` : le litige de perte est validé par le transporteur (« le litige a été validé ») ; compté à part (le renvoi après perte est un
//    réglage de Brow.X, `renvoi_apres_perte`, D8).
// Une négation proche (« pas de commande de renvoi », « inutile de faire une commande de renvoi ») n'en fait jamais une issue.
import { plier } from './route/texte.ts';
import { renvoiContredit } from './route.ts';
import type { CommandeLue, Entree } from './route/types.ts';

export const ISSUES_FUTURLOG_RENVOI = ['renvoi_conseille', 'perte_validee'] as const;
export type IssueFuturlogRenvoi = (typeof ISSUES_FUTURLOG_RENVOI)[number];

// Formulations écrites en clair, repliées par le même plier() que le texte (il réduit aussi les lettres doubles : « comande », et colle l'élision :
// « denvoyer »).
const P = (t: string): string => plier(t).replace(/[’']/g, ' ').replace(/\s+/g, ' ');
const CDR = P('commande de renvoi');
const RENVOI = new RegExp(`\\b${CDR}\\b`);
const NEGATION = new RegExp(`\\b(?:${['pas', 'plus', 'aucune', 'inutile', 'sans', 'ne'].map(P).join('|')})\\b(?:\\s+\\S+){0,4}\\s+${CDR}\\b`);
const VERBE_RENVOI = new RegExp(`\\b(?:d|l)?(?:${['faire', 'réaliser', 'envoyer', 'passer', 'créer', 'effectuer'].map(P).join('|')})\\b(?:\\s+\\S+){0,3}\\s+${CDR}\\b`);
const PERTE_VALIDEE = new RegExp(`\\b${P('litige a été validé')}\\b`);

// Issue d'UN message de Futurlog ; null : rien de fermé.
export function issueDuMessage(texte: string): IssueFuturlogRenvoi | null {
  const t = P(texte.normalize('NFKC'));
  if (RENVOI.test(t) && !NEGATION.test(t) && VERBE_RENVOI.test(t)) return 'renvoi_conseille';
  if (PERTE_VALIDEE.test(t)) return 'perte_validee';
  return null;
}

export interface MessageFuturlog { le: Date; auteur: 'futurlog' | 'marchand'; texte: string }
// Issue du ticket telle qu'elle était à `avant` : le DERNIER message de Futurlog daté avant cet instant qui porte une issue fermée. Un message du marchand ne
// compte jamais (il recopie souvent le texte de la cliente).
export function issueAvant(messages: readonly MessageFuturlog[], avant: Date): IssueFuturlogRenvoi | null {
  const lus = messages.filter((m) => m.auteur === 'futurlog' && m.le.getTime() < avant.getTime()).sort((a, b) => b.le.getTime() - a.le.getTime());
  for (const m of lus) {
    const i = issueDuMessage(m.texte);
    if (i !== null) return i;
  }
  return null;
}

// Lignes du renvoi après une issue de Futurlog : le manque prouvé s'il existe, sinon toute la commande (le colis entier est perdu ou revenu), chaque
// ligne avec son SKU et sa quantité commandée. Commande en voie 1, expédiée, ni annulée, ni remboursée, ni retournée ; la cliente ne demande pas l'argent
// et ne refuse pas le renvoi. Rend la raison de l'absence de fiche sinon (code court, compté par l'ombre).
export function conclureRenvoiFuturlog(
  entree: Entree, numero: string, c: CommandeLue, issue: IssueFuturlogRenvoi,
): { commande: string; lignes: { sku: string; quantite: number }[]; motif: `futurlog_${IssueFuturlogRenvoi}` } | { aucun: string } {
  if (!(c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent)) return { aucun: 'identite_voie' };
  if (c.annulee || c.remboursement || c.articleRembourse || c.retourExistant) return { aucun: 'deja_traitee' };
  if (c.fulfillment === 'UNFULFILLED') return { aucun: 'non_expediee' };
  if (renvoiContredit(entree.messages.map((m) => m.texte).join('\n'))) return { aucun: 'argent_ou_refus' };
  const motif = `futurlog_${issue}` as const;
  if (c.manque != null && c.manque.length > 0) return { commande: numero, lignes: c.manque.map((l) => ({ sku: l.sku, quantite: l.quantite })), motif };
  const lignes = c.lignesSku;
  if (lignes == null || lignes.length === 0) return { aucun: 'lignes_non_lues' };
  if (lignes.length > 50 || lignes.some((l) => l.sku === null || l.sku.trim() === '' || !Number.isSafeInteger(l.quantite) || l.quantite < 1)) return { aucun: 'sku_vide' };
  const parSku = new Map<string, number>();
  for (const l of lignes) parSku.set(l.sku!.trim(), (parSku.get(l.sku!.trim()) ?? 0) + l.quantite);
  return { commande: numero, lignes: [...parSku].map(([sku, quantite]) => ({ sku, quantite })), motif };
}

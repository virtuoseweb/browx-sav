// Préparation d'une fiche depuis une décision (H13, lot X, `h12/h13-fonctionnel.md` §4.1) : conclusion PURE, partagée par l'ombre (jobs/ombre-humain.ts,
// fiche SIMULÉE) et le réel (jobs/actions.ts apresDecision, fiche RÉELLE), pour que les deux ne divergent jamais. Aucun appel, aucune base.
//  - gesteDeDecision : sur l'entrée que le routeur a vue et sa sortie SEULE (sortieDuRouteurSeul : un choix du moteur ne fait jamais naître un geste),
//    une annulation ou une modification d'adresse (core/gestes.ts conclureGeste). Le renvoi naît d'un constat d'une personne, jamais d'un message.
//  - ficheDeDecision : un remboursement conclu dû (core/remboursement.ts conclureRemboursement), voie 1 seule, jamais sur le flux 2.
// Identité : voie 1 seule (même adresse que la commande, expéditeur authentifié, sans Reply-To différent, n° fort). Commande lue par le routeur.
import { argentConditionnelSeul } from './exclusions-dures.ts';
import { conclureGeste, ETATS_RETOUR_DEMANDABLE } from './gestes.ts';
import type { TypeGeste, VoieGeste } from './gestes.ts';
import { conclureRemboursement } from './remboursement.ts';
import type { MontantsLus, RegleRemboursement } from './remboursement.ts';
import { lexiqueAdresse, manqueRenvoyable, renvoiContredit } from './route.ts';
import { extraireTva } from './tva.ts';
import type { Entree, Sortie } from './route/types.ts';

// MOTEUR-ROUTES-OMBRE : sortie d'un rang sans le choix du moteur. Une étape moteur_* dont la route n'est plus l'exception (choix, valeur à renseigner)
// redevient l'exception d'origine de la reprise (motif, règle §3.1, aucun code) : celle que le routeur rendait seul.
// Recours (2026-11-23) : un modèle choisi en dernier recours (étape recours_modele) redevient de même l'exception qu'il remplaçait (trace.origine) : l'accusé
// T112 d'une annulation avant expédition laisse naître l'annulation « à confirmer », comme sur la sortie du routeur seul. Recours-7 : la clôture
// (étape recours_cloture, route aucune_action) aussi : la ligne de rang 1 de l'ombre ne compte jamais une clôture choisie par l'IA.
export function sortieDuRouteurSeul(s: Sortie): Sortie {
  const o = s.diagnostic.recours?.origine;
  if ((s.diagnostic.etape === 'recours_modele' || s.diagnostic.etape === 'recours_cloture') && s.route !== 'exception' && o !== undefined) {
    return { ...s, route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null, motif: o.motif, regle: o.regle, prenom: null, actions: [] };
  }
  const r = s.diagnostic.reprise;
  if (!s.diagnostic.etape.startsWith('moteur_') || s.route === 'exception' || r === undefined) return s;
  return { ...s, route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null, motif: r.exceptionOrigine, regle: '§3.1', prenom: null, actions: [] };
}

export function gesteDeDecision(
  entree: Entree | null | undefined, s: Sortie, intentionA: string | null, intentionB: string | null,
): { commande: string; type: TypeGeste; voie: VoieGeste } | null {
  if (entree === null || entree === undefined) return null;
  const r = sortieDuRouteurSeul(s);
  // FACTURE-1201 : la fiche « tva » naît du modèle T170 du routeur SEUL (jamais d'un choix du moteur : sortieDuRouteurSeul), les faits relus sur l'entrée
  // (commande ancrée, voie 1, ni annulée ni remboursée, un seul n° de TVA valide dans le message). Aucune valeur n'en sort : elle est relue du message à l'écriture.
  if (r.codeMessage === 'T170' && r.motif === 'facture_tva_a_ajouter') {
    const nT = s.diagnostic.numeroRetenu;
    const cT = nT === null ? undefined : entree.commandes[nT];
    if (nT === null || cT === undefined || s.diagnostic.numeroFaible) return null;
    if (!(cT.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent)) return null;
    if (cT.annulee || cT.remboursement || cT.articleRembourse || cT.retourExistant) return null;
    if (!extraireTva(entree.messages.map((m) => m.texte).join('\n')).ok) return null;
    return { commande: nT, type: 'tva', voie: 'orderupdate' };
  }
  // F9-TICKET-RETOUR-1202 (décision 28) : la fiche « retour » naît du modèle T180 du routeur SEUL (annulation trop tardive, gardes de T13 et identité par la voie
  // 1, 2 ou 3 jouées par le routeur), sur les faits de l'entrée : commande lue, colisée ou en route, ni annulée, ni remboursée, ni en retour. Le ticket F9 ne
  // porte que le n° de commande (comme F6) ; T180 part après lui (jobs/actions.ts). Coupée dans Réglages, le routeur rend T13 et rien ne naît ici.
  if (r.codeMessage === 'T180' && r.motif === 'annulation_trop_tard_retour') {
    const nR = s.diagnostic.numeroRetenu;
    const cR = nR === null ? undefined : entree.commandes[nR];
    if (nR === null || cR === undefined || !cR.etatRelu || !ETATS_RETOUR_DEMANDABLE.includes(cR.etat)) return null;
    if (cR.annulee || cR.remboursement || cR.articleRembourse || cR.retourExistant) return null;
    return { commande: nR, type: 'retour', voie: 'ticket_f9' };
  }
  const demande = r.route !== 'exception' ? null : r.motif === 'intention_annulation_sans_flux' ? 'annulation' : r.motif === 'intention_modification_sans_flux' ? 'modification' : null;
  const numero = s.diagnostic.numeroRetenu;
  const c = numero === null ? undefined : entree.commandes[numero];
  if (demande === null || numero === null || c === undefined) return null;
  const texte = entree.messages.map((m) => m.texte).join('\n');
  const voie1 = c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent && !s.diagnostic.numeroFaible;
  const conclusion = conclureGeste({
    demande, motifRouteur: r.motif, voieIdentite: voie1 ? 1 : null, intentionA, intentionB, texte, numero,
    noms: [entree.expediteur.nomAffichage, c.prenom], commandesAncrees: new Set(s.diagnostic.numerosStricts).size, lexiqueAdresse: lexiqueAdresse(texte),
    futurlog: { etat: c.etatRelu ? c.etat : null, colis: c.colise || c.etatsColis.length > 0 },
    shopify: { annulee: c.annulee, expedition: c.fulfillment, financier: c.statutFinancier ?? null, rembourse: c.remboursement || c.articleRembourse, retour: c.retourExistant },
  });
  return 'aucun' in conclusion ? null : { commande: numero, type: conclusion.type, voie: conclusion.voie };
}

// Renvoi sur manque prouvé (lot V2, D-V2) : la sortie du routeur seule (motif `article_manquant_renvoi`, route flux_3) et la commande qu'elle a retenue. Les
// conditions de fait et la voie 1 sont RELUES sur l'entrée (manqueRenvoyable, la même fonction que le routeur) : jamais un renvoi sur la foi du seul motif.
// Rend le n° de la commande et les lignes manquantes (SKU, quantité) à renvoyer ; null sinon. Le constat est `manque_prouve_lignes`, posé par l'exécuteur.
export function renvoiDeDecision(entree: Entree | null | undefined, s: Sortie): { commande: string; lignes: { sku: string; quantite: number }[] } | null {
  if (entree === null || entree === undefined) return null;
  const r = sortieDuRouteurSeul(s);
  const numero = s.diagnostic.numeroRetenu;
  if (r.route !== 'flux_3' || r.motif !== 'article_manquant_renvoi' || numero === null || s.diagnostic.numeroFaible) return null;
  const c = entree.commandes[numero];
  if (c === undefined || !(c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent)) return null;
  if (!manqueRenvoyable(c, entree.messages[0]?.recuLe ?? null) || c.manque == null) return null;
  if (renvoiContredit(entree.messages.map((m) => m.texte).join('\n'))) return null; // demande d'argent ou refus du renvoi : jamais renvoyer contre la demande écrite
  return { commande: numero, lignes: c.manque.map((l) => ({ sku: l.sku, quantite: l.quantite })) };
}

// Montants : le « déjà remboursé » connu du routeur (la conclusion exige une commande sans remboursement, donc 0) ; les autres montants sont lus ensuite
// par l'appelant (lecture Shopify des montants, sous budget en ombre).
// Flux 2 (rétractation avec retour, D-F7 de h12/auto-futurlog.md) : aucune fiche. Le remboursement ne vient qu'après réception et contrôle du colis,
// à la main (docs/flux-retractation.md §4 bis), et une fiche ouverte bloquerait la clôture du dossier (store/dossiers.ts).
// PRODUIT-DEFECTUEUX-SUITE (2026-11-23) : photos lues conformes après T16 (motif `photos_defaut_visibles`, route du jour aucune_action : un flux coupé ou
// une sortie retenue n'en fait jamais naître) : fiche `produit_endommage` (registre, série 4 : « Photos, puis fiche de la ligne et clic »), sans
// demande d'argent écrite. Faits RELUS sur l'entrée, comme renvoiDeDecision : commande ancrée, voie 1, ni annulée, ni remboursée, ni retournée.
export const MOTIF_PHOTOS_DEFAUT_VISIBLES = 'photos_defaut_visibles';
export function ficheDeDecision(entree: Entree | null | undefined, s: Sortie): { commande: string; regle: RegleRemboursement; montants: MontantsLus } | null {
  if (s.route === 'flux_2') return null;
  if (entree === null || entree === undefined) return null;
  const numero = s.diagnostic.numeroRetenu;
  const c = numero === null ? undefined : entree.commandes[numero];
  if (s.motif === MOTIF_PHOTOS_DEFAUT_VISIBLES) {
    if (s.routeAujourdhui !== 'aucune_action' || numero === null || c === undefined || s.diagnostic.numeroFaible) return null;
    if (!(c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent)) return null;
    if (c.annulee || c.remboursement || c.articleRembourse || c.retourExistant) return null;
    return { commande: numero, regle: 'produit_endommage', montants: { dejaRembourse: 0 } };
  }
  // Ouvarg (2026-11-23) : un mot d'argent seulement au conditionnel (« sinon je demanderai un remboursement », core/exclusions-dures.ts) n'est pas une
  // demande : aucune fiche (le suivi reçoit T10 à T12 en ombre, jamais une fiche de remboursement à côté).
  const texte = entree.messages.map((m) => m.texte).join('\n');
  if (argentConditionnelSeul(entree, texte)) return null;
  const conclusion = conclureRemboursement({
    texte, numero,
    voie1: c !== undefined && c.emailIdentique && entree.expediteur.authentifie && !entree.expediteur.replyToDifferent,
    commande: c === undefined ? null : { annulee: c.annulee, remboursement: c.remboursement, articleRembourse: c.articleRembourse, etat: c.etat, colise: c.colise, fulfillment: c.fulfillment },
  });
  return conclusion === null ? null : { ...conclusion, montants: { dejaRembourse: 0 } };
}

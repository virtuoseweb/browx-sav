// Conditions du catalogue du moteur (lot 3, tranche 2) : prédicats purs sur l'entrée du routeur et les faits de reprise (codes seulement, jamais le
// texte de la cliente). Une condition non évaluable (faits absents, valeur inattendue) vaut FAUX : la fiche n'est pas admissible. Seule exception,
// `historique_lu` : un historique absent vaut lu, comme dans le routeur (core/route.ts, clienteACommandeAvantLeMessage) ; le passage le pose toujours.
import type { CodeCondition } from './catalogue.ts';
import type { Entree, FaitsReprise } from './types.ts';
import { STATUTS_PAYES } from './statuts-financiers.ts';

type Predicat = (e: Entree, f: FaitsReprise) => boolean;

export const PREDICATS: Readonly<Record<CodeCondition, Predicat>> = {
  aucun_numero: (_e, f) => f.numeroRetenu === null && !f.numeroFaible && f.numerosStricts === 0 && f.numerosNonAncres === 0,
  aucune_famille: (_e, f) => Array.isArray(f.familles) && f.familles.length === 0,
  aucun_signal: (_e, f) => Array.isArray(f.signaux) && f.signaux.length === 0,
  sans_sous_type: (_e, f) => f.sousType === null,
  expediteur_authentifie: (e) => e.expediteur.authentifie === true,
  sans_reply_to_different: (e) => e.expediteur.replyToDifferent === false,
  sans_citation: (_e, f) => f.citationPresente === false,
  premier_message: (e, f) =>
    e.fil.etat === 'NOUVEAU' && e.fil.messagesSortants === 0 && e.fil.modeleDejaEnvoye === null && f.objetDeReponse === false,
  aucune_commande_avant_message: (_e, f) => f.commandeAvantMessage === false,
  historique_lu: (e) => e.historiqueLu !== false,
  aucun_remboursement: (_e, f) => f.remboursement === false,
  identite_confirmee: (_e, f) => f.identiteConfirmee === true,
  // Commande ancrée (R5) : un n° fort retenu, lu par l'extracteur strict, jamais faible ni de la base.
  commande_ancree: (_e, f) => typeof f.numeroRetenu === 'string' && f.numeroFaible === false,
  aucun_veto_texte: (_e, f) => Array.isArray(f.vetosTexte) && f.vetosTexte.length === 0,
  pays_tiers_liste: (_e, f) => f.paysTiersListe === true,
  // Lot D : la commande ancrée a un paiement encaissé (displayFinancialStatus PAID, PARTIALLY_REFUNDED ou REFUNDED ; core/route/statuts-financiers.ts).
  // Non lu (absent, null) : faux.
  commande_payee: (e, f) => {
    const s = typeof f.numeroRetenu === 'string' && f.numeroFaible === false && f.identiteConfirmee === true ? e.commandes[f.numeroRetenu]?.statutFinancier : null;
    return typeof s === 'string' && STATUTS_PAYES.includes(s);
  },
};

// Faits de forme attendue (posés par le routeur) : sinon, aucune condition n'est évaluable.
const faitsLisibles = (f: FaitsReprise | undefined): f is FaitsReprise =>
  f !== undefined && f !== null && typeof f.exceptionOrigine === 'string' && typeof f.intention === 'string' && Array.isArray(f.familles) &&
  Array.isArray(f.signaux) && typeof f.numerosStricts === 'number' && typeof f.numerosNonAncres === 'number' && Array.isArray(f.vetosTexte);

export function conditionVraie(c: CodeCondition, e: Entree, f: FaitsReprise | undefined): boolean {
  const p = PREDICATS[c];
  if (p === undefined || !faitsLisibles(f) || e === undefined || e === null) return false;
  try {
    return p(e, f) === true;
  } catch {
    return false;
  }
}

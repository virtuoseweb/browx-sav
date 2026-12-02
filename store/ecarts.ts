// Nature de l'écart entre ce que l'équipe a fait (selon le juge aveugle, core/juge-concordance.ts) et ce que le service aurait fait (une simulation ou
// une décision réelle), calculée EN CODE : le juge ne voit jamais la route simulée. Module pur, lu par scripts/juge-concordance.ts seul (il importe
// core/juge-concordance.ts, donc le SDK Anthropic : l'application ne le lit pas, elle lit l'écart déjà écrit dans `concordances`).
//
// `comparer` (core/juge-concordance.ts, gelé pour ce lot) ne sait pas lire un ticket ni T10 à T12 : il rend `non_comparable_route`. Ce module comble ce
// trou sans modifier core/ : pour ces routes, l'écart se tire du processus du juge. « Ticket manquant » et « ticket en trop » sont des INFÉRENCES :
// l'API Futurlog ne lit pas les tickets, le juge lit le texte de l'équipe, et un ticket est supposé ouvert quand le processus est `enquete_transporteur`
// (jamais vu dans Futurlog). À confirmer par Brow.X.
import { FLUX_DU_PROCESSUS } from '../core/juge-concordance.ts';
import type { ProcessusEquipe, Verdict } from '../core/juge-concordance.ts';
import type { Ecart, TexteInattendu } from './schema-simulations.ts';

export interface ActionSimulee {
  route: string;
  codeMessage: string | null;
  actions: readonly string[]; // gestes du routeur : tickets F1 à F5, rattachement, fiche de validation
}
export interface ProcessusLu {
  processus: ProcessusEquipe;
  intentionTraitee: string;
}

const TICKETS = new Set(['F1', 'F2', 'F3']);
export const ticketPrevu = (a: ActionSimulee): boolean => a.actions.some((x) => TICKETS.has(x));
// Le service aurait ouvert ou relancé un ticket Futurlog.
const ticketOuRelance = (a: ActionSimulee): boolean => a.actions.some((x) => /^F[1-5]$/.test(x));

// Messages d'information de suivi (T10 commande en préparation, T11 colis en acheminement, T12 colis au point relais) : l'équipe qui donne le suivi
// fait la même chose ; l'équipe qui ouvre une enquête auprès du transporteur fait plus.
const INFORMATION_DE_SUIVI = new Set(['T10', 'T11', 'T12', 'T19', 'T150', 'T184', 'T185', 'T186', 'T187']); // T19 (lot 12) : délai de livraison, mêmes faits que T11 ; T150 : colis indiqué livré ; T184 à T187 (SUIVI-SANS-LIEN-1202) : mêmes réponses sans lien ou sans mouvement

export function ecartDe(sim: ActionSimulee, verdict: Verdict, juge: ProcessusLu | null): Ecart {
  if (verdict === 'non_comparable_sans_classifieur' || verdict === 'non_comparable_intention' || verdict === 'non_comparable_juge' || juge === null) return 'non_comparable';
  const equipeEnquete = juge.processus === 'enquete_transporteur';
  if (sim.route === 'aucune_action') return 'rien_mais_equipe_a_repondu';
  if (sim.route === 'exception') {
    if (verdict === 'intention_differente') return 'autre_reponse';
    // Le service la laissait à l'équipe ; l'équipe a exécuté un processus d'un flux existant (automatisation manquée ou garde à revoir).
    return FLUX_DU_PROCESSUS[juge.processus] === juge.intentionTraitee ? 'laisse_mais_automatisable' : 'concordant';
  }
  if (verdict === 'meme_processus') return 'concordant';
  if (verdict === 'processus_different') {
    // Un modèle de T1 à T9 aurait été envoyé et l'équipe a fait autre chose. Une enquête de l'équipe là où le service n'ouvrait aucun ticket : ticket manquant.
    return equipeEnquete && !ticketOuRelance(sim) ? 'ticket_manquant' : 'autre_reponse';
  }
  // non_comparable_route : un ticket sans modèle (colis immobile, F1), T10 à T12, ou T16 et T18 (lot 6).
  // T16 (demande de photos d'un produit défectueux) : l'équipe qui demande des photos ou justificatifs fait la même chose.
  if (sim.codeMessage === 'T16') return juge.processus === 'justificatifs_produit' ? 'concordant' : 'autre_reponse';
  // T18 (réponse d'attente d'un partenariat, puis l'équipe répond) : concordant quand l'équipe a traité une demande hors du SAV, quel que soit le processus.
  if (sim.codeMessage === 'T18') return juge.intentionTraitee === 'hors_perimetre' ? 'concordant' : 'autre_reponse';
  // T20 à T22 (lot 12 : douane, boutique physique, orientation) : réponses de FAQ sans commande ; concordant quand l'équipe a traité une demande autre_sav.
  if (sim.codeMessage === 'T20' || sim.codeMessage === 'T21' || sim.codeMessage === 'T22') return juge.intentionTraitee === 'autre_sav' ? 'concordant' : 'autre_reponse';
  if (sim.codeMessage !== null && INFORMATION_DE_SUIVI.has(sim.codeMessage)) {
    if (juge.processus === 'suivi_info') return 'concordant';
    return equipeEnquete ? 'ticket_manquant' : 'autre_reponse';
  }
  if (ticketPrevu(sim)) return equipeEnquete ? 'concordant' : 'ticket_en_trop';
  return 'autre_reponse';
}

// Pièce jointe non demandée (R2.2) : la décision reste l'exception `piece_jointe_inattendue` (ecartDe la juge comme une exception), mais le TEXTE aurait
// donné la route `texte.route` (colonne `simulations.texte_inattendu`, migration 0034). Cette comparaison-ci pose cette route contre ce que l'équipe a fait
// selon le juge ; elle ne remplace pas l'écart de la ligne, que ce module n'a jamais changé pour les autres fils. Le code du modèle du texte n'est pas
// gardé : une route de flux ou de modèle se juge à l'intention seule (LIMITE : ni processus_different ni enquête transporteur ne sont lus, règle plus souple que ecartDe ; le rapport nomme cet écart `intention_concordante`, son taux ne se compare pas au « concordant » des lignes) (celle que lisent A et B, égales) que l'équipe a traitée, pas à un ticket ni à un modèle.
export type VerdictTexte = 'non_comparable_texte_non_lu' | 'non_comparable_intention' | 'non_comparable_juge' | 'non_comparable_route' | 'meme_intention' | 'intention_differente';
export interface ComparaisonTexte { verdict: VerdictTexte; ecart: Ecart }
export function ecartTexteDe(texte: TexteInattendu, intentionA: string | null, intentionB: string | null, juge: ProcessusLu | null): ComparaisonTexte {
  const non = (verdict: VerdictTexte): ComparaisonTexte => ({ verdict, ecart: 'non_comparable' });
  if (!texte.lu) return non('non_comparable_texte_non_lu');
  if (intentionA === null || intentionB === null || intentionA !== intentionB) return non('non_comparable_intention');
  if (juge === null || juge.processus === 'indeterminable' || juge.intentionTraitee === 'indeterminable') return non('non_comparable_juge');
  if (texte.route === 'aucune_action') return { verdict: 'non_comparable_route', ecart: 'rien_mais_equipe_a_repondu' };
  const verdict: VerdictTexte = juge.intentionTraitee === intentionA ? 'meme_intention' : 'intention_differente';
  if (texte.route === 'exception') return { verdict, ecart: ecartDe({ route: 'exception', codeMessage: null, actions: [] }, verdict === 'meme_intention' ? 'meme_intention' : 'intention_differente', juge) };
  return { verdict, ecart: verdict === 'meme_intention' ? 'concordant' : 'autre_reponse' };
}

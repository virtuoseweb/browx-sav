// Rangs d'un fil pour les simulations (docs/architecture.md « Simulations, avis et concordance ») : une simulation se place juste avant CHAQUE réponse
// de l'équipe, pas seulement la première. Module pur (ni base ni réseau), lu par jobs/ombre-humain.ts.
//
// Rang 1 : le fil coupé avant la première réponse de l'équipe, exactement `couperAvantReponse` (jobs/entree.ts).
// Rang k > 1 : le routeur ne simule pas un fil déjà repris par l'équipe (tout message de l'équipe pose HUMAIN, jobs/entree.ts analyserFil). Le fil lu
// est donc celui d'avant la k-ième réponse, SANS les messages de l'équipe : le routeur voit tous les messages de la cliente jusqu'à cette réponse
// (un n° de commande donné plus tôt reste lu), mais jamais ce que l'équipe a écrit avant. Chaque simulation le dit (`contexteEquipeRetire`) et la
// carte l'annonce : « simulé sans vos réponses précédentes ».
// Une réponse de l'équipe ne fait un rang que si la cliente a écrit (un message qui compte comme demande) depuis la réponse précédente : deux
// réponses de suite donnent la même simulation, une seule est faite. Au-delà de RANG_MAX, les réponses sont comptées, jamais simulées.
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { estRebond, estReponseAutomatique } from '../eval/extract.ts';
import { RANG_MAX } from '../store/schema-simulations.ts';
import { couperAvantReponse, estAdresseBrowX } from './entree.ts';

export interface RangFil {
  rang: number;
  reponseId: string | null; // identifiant Gmail de la réponse de l'équipe (null s'il dépasse 100 caractères)
  reponseLe: Date | null;
  contexteEquipeRetire: boolean;
  ouvert?: true; // la cliente a écrit après la dernière réponse de l'équipe : aucune réponse associée (pas encore)
  fil: FilGmail; // le fil que le routeur lit pour ce rang
}
export interface RangsDuFil {
  rangs: RangFil[];
  horsRang: number; // réponses de l'équipe au-delà de RANG_MAX, comptées et jamais simulées
}

// Même définition que jobs/entree.ts (deLEquipe, non exportée) : adresse Brow.X ou message envoyé depuis la boîte ; un brouillon de l'équipe
// coupe comme un message de l'équipe (couperAvantReponse).
export const deNotreCote = (m: MessageGmail, boite: string): boolean => estAdresseBrowX(m.de.adresse, boite) || m.labelIds.includes('SENT');

const identifiant = (id: string): string | null => (id.length <= 100 ? id : null);

export function rangsDuFil(lu: FilGmail, boite: string): RangsDuFil {
  const coupe = couperAvantReponse(lu, boite);
  const ms = lu.messages;
  // Aucune réponse de l'équipe après la demande : le fil est celui d'une conversation ouverte par l'équipe (R11 a). Rang 1 quand même, sans réponse :
  // le routeur dit fil_humain, la ligne est écrite une fois et la cible n'est plus retentée.
  if (coupe.messages.length === ms.length) return { rangs: [{ rang: 1, reponseId: null, reponseLe: null, contexteEquipeRetire: false, fil: coupe }], horsRang: 0 };
  const premiere = ms[coupe.messages.length]!;
  const rangs: RangFil[] = [{ rang: 1, reponseId: identifiant(premiere.id), reponseLe: new Date(premiere.date), contexteEquipeRetire: false, fil: coupe }];
  let horsRang = 0;
  let demandeDepuis = false; // la cliente a écrit depuis la réponse précédente
  for (let i = coupe.messages.length + 1; i < ms.length; i++) {
    const m = ms[i]!;
    if (!deNotreCote(m, boite)) {
      if (!estRebond(m) && !estReponseAutomatique(m)) demandeDepuis = true;
      continue;
    }
    if (!demandeDepuis) continue;
    demandeDepuis = false;
    if (rangs.length >= RANG_MAX) { horsRang += 1; continue; }
    rangs.push({
      rang: rangs.length + 1, reponseId: identifiant(m.id), reponseLe: new Date(m.date), contexteEquipeRetire: true,
      fil: { ...lu, messages: ms.slice(0, i).filter((x) => !deNotreCote(x, boite)) },
    });
  }
  // Rang ouvert : la cliente a écrit après la dernière réponse de l'équipe. Le fil lu est celui sans les messages de l'équipe, jusqu'à ce dernier message ;
  // aucune réponse associée (rang ≥ 2 puisqu'une réponse précède : `simulations_contexte`). Au-delà de RANG_MAX il est compté comme les réponses.
  if (demandeDepuis) {
    if (rangs.length >= RANG_MAX) horsRang += 1;
    else rangs.push({ rang: rangs.length + 1, reponseId: null, reponseLe: null, contexteEquipeRetire: true, ouvert: true, fil: { ...lu, messages: ms.filter((x) => !deNotreCote(x, boite)) } });
  }
  return { rangs, horsRang };
}

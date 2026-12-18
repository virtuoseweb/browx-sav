// Rangs d'un fil pour les simulations (docs/architecture.md « Simulations, avis et concordance ») : une simulation se place juste avant CHAQUE réponse
// de l'équipe, pas seulement la première. Module pur (ni base ni réseau), lu par jobs/ombre-humain.ts.
//
// Rang 1 : le fil coupé avant la première réponse de l'équipe, exactement `couperAvantReponse` (jobs/entree.ts).
// Rang k > 1 : le routeur ne simule pas un fil déjà repris par l'équipe (tout message de l'équipe pose HUMAIN, jobs/entree.ts analyserFil). Le fil lu
// est donc celui d'avant la k-ième réponse, SANS les messages de l'équipe, et réduit à la SUITE : les messages de la cliente écrits après la réponse
// précédente (S0, lot suites, 2026-11-23 : avant, tous ses messages depuis le début étaient lus, et l'unité recollait le premier message à la suite ;
// un vrai passage ne lit que les messages après notre dernier message, R1). Les messages d'avant (`anterieurs`) ne sont plus lus comme texte : l'ombre
// n'en tire que les n° cités, rendus comme n° connus de la cliente (R4), ce qu'un vrai passage lit en base. Chaque simulation le dit
// (`contexteEquipeRetire`) et la carte l'annonce : « simulé sans vos réponses précédentes ».
// Une réponse de l'équipe ne fait un rang que si la cliente a écrit (un message qui compte comme demande) depuis la réponse précédente : deux
// réponses de suite donnent la même simulation, une seule est faite. Au-delà de RANG_MAX, les réponses sont comptées, jamais simulées.
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { estRebond, estReponseAutomatique } from '../eval/extract.ts';
import { stripQuoted } from '../core/anonymize.ts';
import { RANG_MAX } from '../store/schema-simulations.ts';
import { ACCUSES_PAR_DEFAUT, couperAvantReponse, deLEquipe, estAdresseBrowX } from './entree.ts';

export interface RangFil {
  rang: number;
  reponseId: string | null; // identifiant Gmail de la réponse de l'équipe (null s'il dépasse 100 caractères)
  reponseLe: Date | null;
  contexteEquipeRetire: boolean;
  ouvert?: true; // la cliente a écrit après la dernière réponse de l'équipe : aucune réponse associée (pas encore)
  fil: FilGmail; // le fil que le routeur lit pour ce rang
  anterieurs?: MessageGmail[]; // rang > 1 : messages de la cliente d'avant la réponse précédente (n° connus seulement, jamais lus comme texte)
  // REPRISE-EQUIPE-1218 (demande de Brow.X du 2026-12-18) : rang > 1, texte de la réponse de l'équipe qui précède la suite (citations retirées, borné),
  // lu par le recours en ombre seulement, pour qu'il reprenne la conversation en sachant ce que l'équipe a déjà dit. Absent : aucune réponse lisible.
  reponseEquipe?: string;
}
export interface RangsDuFil {
  rangs: RangFil[];
  horsRang: number; // réponses de l'équipe au-delà de RANG_MAX, comptées et jamais simulées
}

// Notre côté (jobs/entree.ts deNotreCoteBrut) : adresse Brow.X ou message envoyé depuis la boîte. Jamais lu par le service dans un rang (ni réponse de
// l'équipe, ni accusé). Les BORNES des rangs sont les réponses de l'équipe (deLEquipe) : un accusé de réception automatique de la boutique n'en est pas
// une (directive de Simon, 2026-11-23) ; il ne fait ni rang ni demande, et la comparaison se fait contre la vraie réponse de l'équipe. Un brouillon de
// l'équipe coupe comme un message de l'équipe (couperAvantReponse).
export const deNotreCote = (m: MessageGmail, boite: string): boolean => estAdresseBrowX(m.de.adresse, boite) || m.labelIds.includes('SENT');

const identifiant = (id: string): string | null => (id.length <= 100 ? id : null);
export const REPONSE_EQUIPE_MAX = 1500;
// Dernière réponse de l'équipe avant `fin` (exclu) : texte sans l'historique cité, espaces resserrés, borné. Rien de lisible : undefined.
export function derniereReponseEquipe(ms: readonly MessageGmail[], fin: number, boite: string, accuses: readonly string[] = ACCUSES_PAR_DEFAUT): string | undefined {
  for (let i = fin - 1; i >= 0; i--) {
    const m = ms[i]!;
    if (!deLEquipe(m, boite, accuses)) continue;
    const t = stripQuoted(m.texte).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    return t === '' ? undefined : t.slice(0, REPONSE_EQUIPE_MAX);
  }
  return undefined;
}

export function rangsDuFil(lu: FilGmail, boite: string, accuses: readonly string[] = ACCUSES_PAR_DEFAUT): RangsDuFil {
  const coupe = couperAvantReponse(lu, boite, accuses);
  const ms = lu.messages;
  // Aucune réponse de l'équipe après la demande : le fil est celui d'une conversation ouverte par l'équipe (R11 a). Rang 1 quand même, sans réponse :
  // le routeur dit fil_humain, la ligne est écrite une fois et la cible n'est plus retentée.
  if (coupe.messages.length === ms.length) return { rangs: [{ rang: 1, reponseId: null, reponseLe: null, contexteEquipeRetire: false, fil: coupe }], horsRang: 0 };
  const premiere = ms[coupe.messages.length]!;
  const rangs: RangFil[] = [{ rang: 1, reponseId: identifiant(premiere.id), reponseLe: new Date(premiere.date), contexteEquipeRetire: false, fil: coupe }];
  let horsRang = 0;
  let demandeDepuis = false; // la cliente a écrit depuis la réponse précédente
  let debut = coupe.messages.length + 1; // premier message après la réponse précédente
  const suite = (fin: number) => {
    const equipe = derniereReponseEquipe(ms, debut, boite, accuses);
    return {
      fil: { ...lu, messages: ms.slice(debut, fin).filter((x) => !deNotreCote(x, boite)) },
      anterieurs: ms.slice(0, debut).filter((x) => !deNotreCote(x, boite)),
      ...(equipe === undefined ? {} : { reponseEquipe: equipe }),
    };
  };
  for (let i = coupe.messages.length + 1; i < ms.length; i++) {
    const m = ms[i]!;
    if (!deNotreCote(m, boite)) {
      if (!estRebond(m) && !estReponseAutomatique(m)) demandeDepuis = true;
      continue;
    }
    if (!deLEquipe(m, boite, accuses)) continue; // accusé automatique : ni rang ni demande
    if (!demandeDepuis) continue;
    demandeDepuis = false;
    if (rangs.length >= RANG_MAX) { horsRang += 1; continue; }
    rangs.push({ rang: rangs.length + 1, reponseId: identifiant(m.id), reponseLe: new Date(m.date), contexteEquipeRetire: true, ...suite(i) });
    debut = i + 1;
  }
  // Rang ouvert : la cliente a écrit après la dernière réponse de l'équipe. Le fil lu est celui sans les messages de l'équipe, jusqu'à ce dernier message ;
  // aucune réponse associée (rang ≥ 2 puisqu'une réponse précède : `simulations_contexte`). Au-delà de RANG_MAX il est compté comme les réponses.
  if (demandeDepuis) {
    if (rangs.length >= RANG_MAX) horsRang += 1;
    else rangs.push({ rang: rangs.length + 1, reponseId: null, reponseLe: null, contexteEquipeRetire: true, ouvert: true, ...suite(ms.length) });
  }
  return { rangs, horsRang };
}

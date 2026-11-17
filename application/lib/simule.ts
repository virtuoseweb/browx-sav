// Onglet « Simulé » de Demandes (lot L3, docs/ux-equipe.md « Simulé ») : fonctions pures, sans base ni réseau, testées par lib/simule.spec.ts. La lecture est dans
// lib/simule-base.ts (la décision simulée de chaque demande) ; les mots viennent de lib/vocabulaire-equipe.ts (SIMULE) et lib/vocabulaire-categories.ts
// (RAISONS_SIMULEES). Le service n'agit pas : tout est au conditionnel, et ce qu'on ne peut pas simuler honnêtement n'est jamais inventé.
import { phraseAurait } from './traitement-service.ts';
import { ORDRE_RAISONS_SIMULEES, RAISONS_SIMULEES, raisonSimulee } from './vocabulaire-categories.ts';
import type { RaisonSimulee } from './vocabulaire-categories.ts';
import { MESSAGES_ATTENTE } from '../../core/route/types.ts';
import { SIMULE } from './vocabulaire-equipe.ts';

// La décision simulée d'une demande : la simulation du rang le plus récent (table `simulations`) ; à défaut, la dernière décision du routeur qui a vraiment lu
// le message (ni `fil_humain`, ni `lecture_impossible`). Codes seulement. `null` : ni l'une ni l'autre, « pas encore simulée ».
export interface DecisionSimulee {
  source: 'simulation' | 'decision';
  route: string; // route prévue par le routage
  aujourdhui: string; // route permise aujourd'hui
  motif: string;
  code: string | null; // réponse type choisie (T1…)
  actions: readonly string[];
}

// `attente` (lot 5, 2026-11-16) : réponse d'attente (MESSAGES_ATTENTE, T15, T18 depuis le lot 6) : le service aurait fait patienter la cliente, puis laissé la demande à
// l'équipe. Jamais comptée « aurait répondu seul » ni parmi les demandes que le service aurait traitées seul.
export type GenreSimule = 'repond' | 'attente' | 'reclamation' | 'laisse' | 'rien' | 'pasSimulee';
export const GENRES_SIMULES: readonly GenreSimule[] = ['repond', 'attente', 'reclamation', 'laisse', 'rien', 'pasSimulee'];
const RECLAMATIONS = ['F1', 'F2', 'F3', 'F4', 'F5'];

// Ce que le service aurait fait AUJOURD'HUI : la route permise (`aujourdhui`) décide ; une réponse prévue mais pas encore ouverte est « laissée ».
export function genreSimule(d: DecisionSimulee | null): GenreSimule {
  if (d === null) return 'pasSimulee';
  if (d.aujourdhui === 'exception') return 'laisse';
  if (d.aujourdhui === 'aucune_action') return 'rien';
  // Avant « répond » : une réponse d'attente permise aujourd'hui (route d'envoi, code de MESSAGES_ATTENTE).
  if (d.code !== null && (MESSAGES_ATTENTE as readonly string[]).includes(d.code)) return 'attente';
  return d.actions.some((a) => RECLAMATIONS.includes(a)) ? 'reclamation' : 'repond';
}

// Raison en clair d'une demande laissée à l'équipe ; null pour toute autre.
export const raisonDeLaDecision = (d: DecisionSimulee | null): RaisonSimulee | null =>
  d !== null && genreSimule(d) === 'laisse' ? raisonSimulee(d.motif, d.route, d.aujourdhui) : null;

// La phrase de la ligne : « Le service aurait envoyé la réponse type « … » », « … ouvert une réclamation Futurlog (…) », « Il vous l'aurait laissée : … ».
export function phraseSimulee(d: DecisionSimulee | null): string {
  const g = genreSimule(d);
  if (d === null || g === 'pasSimulee') return SIMULE.ligne.pasSimulee;
  if (g === 'rien') return SIMULE.ligne.rien;
  if (g === 'attente') return SIMULE.ligne.attente;
  if (g === 'laisse') return SIMULE.ligne.laisse(RAISONS_SIMULEES[raisonDeLaDecision(d)!]);
  return phraseAurait(d.aujourdhui, d.code, d.actions) ?? SIMULE.ligne.rien;
}

export interface BilanSimule {
  total: number;
  comptes: Record<GenreSimule, number>;
  raisons: Record<RaisonSimulee, number>; // répartition des demandes laissées
}
const vide = <K extends string>(cles: readonly K[]): Record<K, number> => Object.fromEntries(cles.map((c) => [c, 0])) as Record<K, number>;

// Comptes d'un ensemble de décisions simulées, groupées (la même décision pour `n` demandes).
export function bilanSimule(groupes: readonly { d: DecisionSimulee | null; n: number }[]): BilanSimule {
  const bilan: BilanSimule = { total: 0, comptes: vide(GENRES_SIMULES), raisons: vide(ORDRE_RAISONS_SIMULEES) };
  for (const { d, n } of groupes) {
    bilan.total += n;
    bilan.comptes[genreSimule(d)] += n;
    const r = raisonDeLaDecision(d);
    if (r !== null) bilan.raisons[r] += n;
  }
  return bilan;
}

// Lue en base (jsonb) : tolère une chaîne JSON ; une forme inattendue vaut « pas encore simulée », jamais une décision devinée.
export function decisionSimuleeLue(brut: unknown): DecisionSimulee | null {
  let v = brut;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if ((o.source !== 'simulation' && o.source !== 'decision') || typeof o.route !== 'string' || typeof o.aujourdhui !== 'string' || typeof o.motif !== 'string') return null;
  return {
    source: o.source, route: o.route, aujourdhui: o.aujourdhui, motif: o.motif, code: typeof o.code === 'string' ? o.code : null,
    actions: Array.isArray(o.actions) ? o.actions.filter((a): a is string => typeof a === 'string') : [],
  };
}

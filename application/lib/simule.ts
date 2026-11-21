// Onglet « Simulé » de Demandes (lot L3, puis lot 0 du plan d'autonomie) : fonctions pures, sans base ni réseau, testées par lib/simule.spec.ts. La lecture est dans
// lib/simule-base.ts (le parcours de chaque demande : TOUS ses rangs simulés, repli par conversation) ; les mots viennent de lib/vocabulaire-equipe.ts (SIMULE) et lib/vocabulaire-categories.ts
// (RAISONS_SIMULEES). Le service n'agit pas : tout est au conditionnel, et ce qu'on ne peut pas simuler honnêtement n'est jamais inventé.
import { phraseAurait } from './traitement-service.ts';
import { ORDRE_RAISONS_SIMULEES, RAISONS_SIMULEES, raisonSimulee } from './vocabulaire-categories.ts';
import type { RaisonSimulee } from './vocabulaire-categories.ts';
import { MESSAGES_ATTENTE } from '../../core/route/types.ts';
import { SIMULE } from './vocabulaire-equipe.ts';
import { RANG_MAX } from '../../store/schema-simulations.ts';

// Une étape simulée : la simulation d'un rang (table `simulations`) ; à défaut, pour une conversation sans simulation visible, la dernière décision du routeur
// qui a vraiment lu le message (ni `fil_humain`, ni `lecture_impossible`), prise comme étape 1. Codes seulement. `null` : « pas encore simulée ».
// Rejeu chaîné (lot 3, tranche 1) : trois faits de mesure, lus en base et jamais devinés. Un champ absent se lit toujours du côté prudent (jamais « seul »).
//  - `chaine` : le rang a été calculé dans l'état laissé par le rang précédent (colonne `etat_simule` posée). Faux ou absent à un rang > 1 : calculé comme une demande neuve.
//  - `faitsNonDates` : la décision a lu un fait modifiable (commande, état Futurlog) qu'aucune relève datée ne soutient. Absent : non daté.
//  - `jugement` : écart du dernier jugement de la réponse de l'équipe contre ce rang (concordances). `nonJuge` : aucun jugement. Absent : non jugé.
export type JugementEtape = 'concordant' | 'divergent' | 'nonComparable' | 'nonJuge';
export interface DecisionSimulee {
  source: 'simulation' | 'decision';
  route: string; // route prévue par le routage
  aujourdhui: string; // route permise aujourd'hui
  motif: string;
  code: string | null; // réponse type choisie (T1…)
  actions: readonly string[];
  chaine?: boolean;
  faitsNonDates?: boolean;
  jugement?: JugementEtape;
  // Tranche 3c, MOTEUR-SIMULE : étape du moteur de conversation (simulations.etape `moteur_*`), posée seulement pour un choix du moteur qui laisse la main
  // aujourd'hui. `valeur` : modèle prêt, valeur à renseigner (H10) ; `nonValide` : réponse type choisie qui ne part pas encore seule (non validée, porte H8, ou brouillon de la marque fermé (brouillonFerme) : la simulation ne garde pas les codes validés).
  moteur?: 'valeur' | 'nonValide';
  regle?: string; // règle du routeur (H12 e, lot J3 : site d'une sortie d'exception, clé [motif, règle])
}

// `attente` (lot 5, 2026-11-16) : réponse d'attente (MESSAGES_ATTENTE, T15, T18 depuis le lot 6) : le service aurait fait patienter la cliente, puis laissé la demande à
// l'équipe. Jamais comptée « aurait répondu seul » ni parmi les demandes que le service aurait traitées seul.
export type GenreSimule = 'repond' | 'attente' | 'reclamation' | 'laisse' | 'rien' | 'pasSimulee';
const RECLAMATIONS = ['F1', 'F2', 'F3', 'F4', 'F5'];
const FICHE_VALIDATION = 'fiche_validation_humaine';
const MOTIF_T1_REPORTE = 't1_report_jour_non_ouvre';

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
  if (g === 'laisse' && d.moteur !== undefined) return SIMULE.ligne.laisse(SIMULE.causes[d.moteur === 'valeur' ? 'valeurARenseigner' : 'moteurNonValide']);
  if (g === 'laisse') return SIMULE.ligne.laisse(RAISONS_SIMULEES[raisonDeLaDecision(d)!]);
  return phraseAurait(d.aujourdhui, d.code, d.actions) ?? SIMULE.ligne.rien;
}

// --- Lot 0 : « traité seul de bout en bout » ---
// Une demande se lit sur TOUS ses rangs simulés. `fil` est un ordre (1..n, ordre de la première décision), jamais un identifiant. Aucune décision du service ne
// change : seul ce que l'onglet compte et montre change. Le nombre d'étapes qu'une demande aura n'est pas connu d'avance : l'indicateur porte sur les rangs observés.
export interface EtapeSimulee { fil: number; rang: number; decision: DecisionSimulee }
export interface FilSimule { fil: number; rangs: number; suite: boolean } // rangs : rangs vus au calcul (plafonnés à RANG_MAX) ; suite : le fil a repris après la dernière simulation
export interface ParcoursSimule { etapes: readonly EtapeSimulee[]; fils: readonly FilSimule[] }
// `reclamationOuverte` (arbitrage 7, docs/plan-autonomie-90.md) : tout a été fait seul jusqu'à une réclamation Futurlog dont l'issue n'est pas observée ; la demande n'est pas close,
// elle ne compte PAS « seul » et s'affiche à part.
export const ISSUES_PARCOURS = ['seul', 'reclamationOuverte', 'arrete', 'diverge', 'nonMesurable', 'pasSimulee'] as const;
export type IssueParcours = (typeof ISSUES_PARCOURS)[number];
// `validation` : l'étape ouvre une fiche de validation humaine (le clic de l'équipe manque) ; `plafond` : RANG_MAX atteint, rien n'est simulé au-delà.
// Tranche 1 : `sansEtat` (rang calculé sans l'état du précédent), `divergence` (le service aurait fait autre chose que l'équipe : la chaîne s'arrête là),
// `faitsNonDates` (décidé sur un fait modifiable non daté), `nonComparable` (jugement sans comparaison possible), `nonJugee` (pas encore comparée à la réponse de l'équipe).
// Tranche 3c : `valeurARenseigner` (le moteur aurait choisi un modèle prêt dont une valeur reste à renseigner), `moteurNonValide` (réponse type choisie, pas encore validée).
export type CauseArret = RaisonSimulee | 'attente' | 'validation' | 'valeurARenseigner' | 'moteurNonValide' | 'nonSimulee' | 'plafond' | 'sansEtat' | 'divergence' | 'faitsNonDates' | 'nonComparable' | 'nonJugee';
export const CAUSES_ARRET: readonly CauseArret[] = [...ORDRE_RAISONS_SIMULEES, 'attente', 'validation', 'valeurARenseigner', 'moteurNonValide', 'nonSimulee', 'plafond', 'divergence', 'sansEtat', 'faitsNonDates', 'nonComparable', 'nonJugee'];
export interface LectureParcours {
  issue: IssueParcours;
  etapes: number; // étapes lues avant l'arrêt ou le défaut
  etape: number | null; // étape d'arrêt (arrete) ou première étape non simulée (nonMesurable)
  cause: CauseArret | null;
  sansReponse: boolean; // seul, et toutes les étapes sont « rien » : aucune réponse à envoyer
  derniere: DecisionSimulee | null;
}

// Marche « premier défaut » : étapes dans l'ordre (conversation par conversation, rang par rang) ; la première qui n'est pas lisible ou qui laisse la main
// décide. Un rang manquant AVANT une étape laissée rend le parcours non mesurable : l'arrêt n'est jamais affiché si les données ne le prouvent pas.
export function lireParcours(p: ParcoursSimule): LectureParcours {
  if (p.etapes.length === 0) return { issue: 'pasSimulee', etapes: 0, etape: null, cause: null, sansReponse: false, derniere: null };
  let n = 0;
  let derniere: DecisionSimulee | null = null;
  let reclamation = false;
  let toutRien = true;
  // `surCetteEtape` : l'étape qu'on vient de lire est elle-même le défaut (état, date, jugement) ; sinon le défaut est la première étape non simulée (n + 1).
  const nonMesurable = (cause: CauseArret = 'nonSimulee', surCetteEtape = false): LectureParcours =>
    ({ issue: 'nonMesurable', etapes: surCetteEtape ? n - 1 : n, etape: surCetteEtape ? n : n + 1, cause, sansReponse: false, derniere });
  // Une étape sur une conversation non listée, ou une conversation listée deux fois : les données ne se recoupent pas, jamais « seul ».
  const listes = new Set(p.fils.map((f) => f.fil));
  if (listes.size !== p.fils.length || p.etapes.some((e) => !listes.has(e.fil))) return nonMesurable();
  for (const [indexFil, f] of p.fils.entries()) {
    const etapes = p.etapes.filter((e) => e.fil === f.fil).sort((a, b) => a.rang - b.rang);
    let attendu = 1;
    for (const e of etapes) {
      if (e.rang !== attendu) return nonMesurable();
      n += 1;
      derniere = e.decision;
      const g = genreSimule(e.decision);
      // Mesure honnête (lot 3, tranche 1, arbitrage 8) : une étape qu'on ne peut pas prouver n'est jamais « seule », et la chaîne s'arrête là (les suivantes ne comptent pas).
      // Gardes AVANT tout arrêt affiché : un arrêt n'est montré que si l'étape a été calculée dans le bon état. Un rang > 1 se lit dans l'état du rang précédent ; la
      // première étape d'une conversation qui en suit une autre du même dossier n'est pas encore chaînée (l'ombre ne lui transmet pas les envois de la première :
      // en production elle les lirait, R4 relance_apres_envoi). Dans les deux cas, calculée comme une demande neuve : non mesurable.
      if ((e.rang > 1 && e.decision.chaine !== true) || (indexFil > 0 && e.rang === 1)) return nonMesurable('sansEtat', true);
      if (g === 'laisse' || g === 'attente') {
        const cause: CauseArret = g === 'attente' ? 'attente' : e.decision.moteur === 'valeur' ? 'valeurARenseigner' : e.decision.moteur === 'nonValide' ? 'moteurNonValide' : raisonDeLaDecision(e.decision)!;
        return { issue: 'arrete', etapes: n, etape: n, cause, sansReponse: false, derniere };
      }
      // Une fiche de validation humaine attend le clic de l'équipe : l'étape n'est pas faite seule.
      if (e.decision.actions.includes(FICHE_VALIDATION)) {
        return { issue: 'arrete', etapes: n, etape: n, cause: 'validation', sansReponse: false, derniere };
      }
      // Première divergence avec l'équipe : le service aurait fait autre chose, la chaîne s'arrête (avant même le fait non daté : le constat est plus fort).
      if (e.decision.jugement === 'divergent') return { issue: 'diverge', etapes: n, etape: n, cause: 'divergence', sansReponse: false, derniere };
      // Fait modifiable non daté : le calcul a lu un état de commande que rien ne date. Un champ absent vaut non daté.
      if (e.decision.faitsNonDates !== false) return nonMesurable('faitsNonDates', true);
      if (e.decision.jugement === 'nonComparable') return nonMesurable('nonComparable', true);
      if (e.decision.jugement !== 'concordant') return nonMesurable('nonJugee', true);
      if (g === 'reclamation') reclamation = true;
      // Un T1 reporté (jour non ouvré) ne dit pas « aucune réponse » : il partirait au jour ouvré suivant.
      if (g !== 'rien' || e.decision.motif === MOTIF_T1_REPORTE) toutRien = false;
      attendu += 1;
    }
    // Rang non simulé (rangs vus au calcul), fil repris depuis, ou plafond RANG_MAX (un fil de 8 rangs ne se distingue pas d'un fil qui en a davantage).
    if (attendu <= f.rangs || f.suite) return nonMesurable();
    if (f.rangs >= RANG_MAX) return nonMesurable('plafond');
  }
  // Réclamation Futurlog ouverte dont l'issue n'est pas observée (la réponse de Futurlog n'est jamais simulée) : la demande n'est pas close, elle ne compte pas « seul ».
  if (reclamation) return { issue: 'reclamationOuverte', etapes: n, etape: null, cause: null, sansReponse: false, derniere };
  return { issue: 'seul', etapes: n, etape: null, cause: null, sansReponse: toutRien, derniere };
}

export interface BilanParcours {
  total: number;
  issues: Record<IssueParcours, number>;
  sansReponse: number; // parmi « seul »
  arrets: { etape: number; cause: CauseArret; n: number }[]; // arrêtés et non mesurables, par étape puis cause
}

// Comptes d'un ensemble de parcours, groupés (le même parcours pour `n` demandes) : le dénominateur est TOUJOURS le total, non simulées comprises.
export function bilanParcours(groupes: readonly { p: LectureParcours; n: number }[]): BilanParcours {
  const bilan: BilanParcours = { total: 0, issues: { seul: 0, reclamationOuverte: 0, arrete: 0, diverge: 0, nonMesurable: 0, pasSimulee: 0 }, sansReponse: 0, arrets: [] };
  for (const { p, n } of groupes) {
    bilan.total += n;
    bilan.issues[p.issue] += n;
    if (p.issue === 'seul' && p.sansReponse) bilan.sansReponse += n;
    // `diverge` a son propre compte : il ne figure pas parmi les arrêts (le service n'aurait pas laissé la demande, il aurait agi autrement que l'équipe).
    if ((p.issue === 'arrete' || p.issue === 'nonMesurable') && p.etape !== null && p.cause !== null) {
      const { etape, cause } = p;
      const deja = bilan.arrets.find((a) => a.etape === etape && a.cause === cause);
      if (deja) deja.n += n; else bilan.arrets.push({ etape, cause, n });
    }
  }
  bilan.arrets.sort((a, b) => a.etape - b.etape || CAUSES_ARRET.indexOf(a.cause) - CAUSES_ARRET.indexOf(b.cause));
  return bilan;
}

export const libelleCause = (c: CauseArret): string =>
  c === 'attente' ? SIMULE.causes.attente : c === 'validation' ? SIMULE.causes.validation : c === 'valeurARenseigner' || c === 'moteurNonValide' ? SIMULE.causes[c] : c === 'nonSimulee' ? SIMULE.causes.nonSimulee : c === 'plafond' ? SIMULE.causes.plafond(RANG_MAX)
    : c === 'sansEtat' || c === 'divergence' || c === 'faitsNonDates' || c === 'nonComparable' || c === 'nonJugee' ? SIMULE.causes[c] : RAISONS_SIMULEES[c];

export function phraseParcours(l: LectureParcours): string {
  if (l.issue === 'pasSimulee') return SIMULE.ligne.pasSimulee;
  if (l.issue === 'seul') return l.sansReponse ? SIMULE.ligne.seulRien : SIMULE.ligne.seul(l.etapes);
  if (l.issue === 'reclamationOuverte') return SIMULE.ligne.reclamationOuverte(l.etapes);
  if (l.issue === 'diverge') return SIMULE.ligne.diverge(l.etape ?? l.etapes);
  if (l.issue === 'arrete') return SIMULE.ligne.arrete(l.etape ?? l.etapes, libelleCause(l.cause ?? 'nonSimulee'));
  if (l.cause === 'plafond') return SIMULE.ligne.plafond(l.etapes);
  if (l.cause === 'sansEtat' || l.cause === 'faitsNonDates' || l.cause === 'nonComparable' || l.cause === 'nonJugee') return SIMULE.ligne.nonMesurableA(l.etape ?? l.etapes, libelleCause(l.cause));
  return SIMULE.ligne.nonMesurable(l.etapes);
}

// Lu en base (jsonb) : tolère une chaîne JSON ; une forme inattendue vaut « pas encore simulée ». Une décision illisible retire l'étape (un trou : non mesurable).
export function parcoursLu(brut: unknown): ParcoursSimule {
  const vide: ParcoursSimule = { etapes: [], fils: [] };
  let v = brut;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return vide; } }
  if (typeof v !== 'object' || v === null) return vide;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.etapes) || !Array.isArray(o.fils)) return vide;
  const fils: FilSimule[] = [];
  for (const x of o.fils) {
    if (typeof x !== 'object' || x === null) return vide;
    const f = x as Record<string, unknown>;
    if (typeof f.fil !== 'number' || !Number.isInteger(f.fil)) return vide;
    fils.push({ fil: f.fil, rangs: typeof f.rangs === 'number' && Number.isInteger(f.rangs) && f.rangs >= 1 ? f.rangs : 1, suite: f.suite === true });
  }
  const etapes: EtapeSimulee[] = [];
  for (const x of o.etapes) {
    if (typeof x !== 'object' || x === null) return vide;
    const e = x as Record<string, unknown>;
    if (typeof e.fil !== 'number' || !fils.some((f) => f.fil === e.fil)) return vide;
    const decision = decisionSimuleeLue(e.decision);
    if (decision === null || typeof e.rang !== 'number' || !Number.isInteger(e.rang) || e.rang < 1) continue;
    etapes.push({ fil: e.fil, rang: e.rang, decision });
  }
  return { etapes, fils };
}

// Lue en base (jsonb) : tolère une chaîne JSON ; une forme inattendue vaut « pas encore simulée », jamais une décision devinée.
export function decisionSimuleeLue(brut: unknown): DecisionSimulee | null {
  let v = brut;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if ((o.source !== 'simulation' && o.source !== 'decision') || typeof o.route !== 'string' || typeof o.aujourdhui !== 'string' || typeof o.motif !== 'string') return null;
  const jugement = jugementLu(o.ecart);
  return {
    source: o.source, route: o.route, aujourdhui: o.aujourdhui, motif: o.motif, code: typeof o.code === 'string' ? o.code : null,
    actions: Array.isArray(o.actions) ? o.actions.filter((a): a is string => typeof a === 'string') : [],
    // Champs de mesure : posés seulement s'ils sont de la bonne forme ; absents, ils se lisent du côté prudent (lireParcours).
    ...(typeof o.chaine === 'boolean' ? { chaine: o.chaine } : {}), ...(typeof o.faitsNonDates === 'boolean' ? { faitsNonDates: o.faitsNonDates } : {}), jugement,
    ...moteurLu(o.etape, o.aujourdhui), ...(typeof o.regle === 'string' ? { regle: o.regle } : {}),
  };
}

// Étape du moteur (simulations.etape) : seulement quand le choix laisse la main aujourd'hui ; toute autre étape, ou une étape absente, ne pose rien.
function moteurLu(etape: unknown, aujourdhui: string): { moteur?: 'valeur' | 'nonValide' } {
  if (aujourdhui !== 'exception') return {};
  if (etape === 'moteur_valeur_a_renseigner') return { moteur: 'valeur' };
  if (etape === 'moteur_choix') return { moteur: 'nonValide' };
  return {};
}

// Écart du dernier jugement (`concordances.ecart`, store/ecarts.ts) lu en jugement d'étape : aucun jugement ou valeur inconnue = non jugé ; `concordant` seul rend l'étape
// comparable ET égale à l'équipe ; `non_comparable` n'est pas un accord ; tout autre écart connu est une divergence.
const ECARTS_DIVERGENTS = ['autre_reponse', 'ticket_manquant', 'ticket_en_trop', 'laisse_mais_automatisable', 'rien_mais_equipe_a_repondu'];
export function jugementLu(ecart: unknown): JugementEtape {
  if (ecart === 'concordant') return 'concordant';
  if (ecart === 'non_comparable') return 'nonComparable';
  return typeof ecart === 'string' && ECARTS_DIVERGENTS.includes(ecart) ? 'divergent' : 'nonJuge';
}

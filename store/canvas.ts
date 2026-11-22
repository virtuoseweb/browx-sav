// Compteurs du canvas des flux (docs/application.md §3 bis) : décisions hors rejeu d'une période, groupées par clé de sortie (route,
// code_message, motif, regle), rapportées aux nœuds de core/route/graphe.ts. Base seule, lecture seule, aucun texte client.
//
// Une décision dont la clé n'est dans aucun nœud reste visible, « hors du graphe » : exceptions écrites par le passage
// (formulaire_non_conforme, lecture_impossible, doublon_non_authentifie) et décisions d'une version antérieure du routeur. Les
// exceptions de jobs/actions.ts y vont toutes, même quand leur clé est celle d'une sortie du routeur (ticket F1 ambigu, envoi Gmail
// ambigu) : leur préfixe de clé les distingue (decisionDeLExecuteur). Les nœuds et ce reste font le total de la période. Une re-décision
// (relance du flux, lot L7a) remplace la décision d'origine du même message : seule la plus récente compte (decisionLaPlusRecente).
import { and, gte, inArray, not, like, sql } from 'drizzle-orm';
import { CLES_MARCHE, cleMarche, marcheDeValeur } from '../core/flux.ts';
import type { PositionMarche } from '../core/flux.ts';
import { NOEUDS, cleDeSortie } from '../core/route/graphe.ts';
import type { Branche, Noeud } from '../core/route/graphe.ts';
import type { CodeMessage, Route } from '../core/route/types.ts';
import { FLUX, decisionLaPlusRecente, fluxDeDecision } from './db.ts';
import type { Db } from './db.ts';
import { decisions, parametres } from './schema.ts';
import { MOTIF_VERSION_REJEU, decisionDeLExecuteur } from './tableau.ts';

type Lecture = Pick<Db, 'select'>;

export interface CompteSortie {
  route: Route;
  codeMessage: CodeMessage | null;
  motif: string;
  regle: string;
  executeur: boolean; // exception de l'exécuteur des envois : jamais dans un nœud
  n: number;
}

// Décisions hors rejeu depuis `depuis` (null : depuis toujours), par clé de sortie ; une re-décision (lot L7a) remplace celle d'origine du même message.
export function requeteComptesParSortie(db: Lecture, depuis: Date | null) {
  return db.select({
    route: decisions.route, codeMessage: decisions.codeMessage, motif: decisions.motif, regle: decisions.regle,
    executeur: decisionDeLExecuteur.mapWith(Boolean), n: sql<number>`count(*)`.mapWith(Number),
  }).from(decisions)
    .where(and(not(like(decisions.versionRouteur, MOTIF_VERSION_REJEU)), decisionLaPlusRecente, depuis === null ? undefined : gte(decisions.decideLe, depuis)))
    .groupBy(decisions.route, decisions.codeMessage, decisions.motif, decisions.regle, decisionDeLExecuteur);
}

export interface Compteurs {
  parSortie: ReadonlyMap<string, number>; // clé de sortie → décisions
  parNoeud: ReadonlyMap<string, number>; // id de nœud → décisions
  horsGraphe: CompteSortie[]; // les plus nombreuses d'abord
  total: number;
}

const SORTIE_NOEUD = new Map(NOEUDS.flatMap((n) => n.sorties.map((s) => [cleDeSortie(s), n.id] as const)));

export function compteursDeLignes(lignes: readonly CompteSortie[]): Compteurs {
  const parSortie = new Map<string, number>();
  const parNoeud = new Map<string, number>(NOEUDS.map((n) => [n.id, 0]));
  const horsGraphe: CompteSortie[] = [];
  let total = 0;
  for (const l of lignes) {
    total += l.n;
    const cle = cleDeSortie(l);
    const noeud = l.executeur ? undefined : SORTIE_NOEUD.get(cle);
    if (noeud === undefined) { horsGraphe.push(l); continue; }
    parSortie.set(cle, (parSortie.get(cle) ?? 0) + l.n);
    parNoeud.set(noeud, parNoeud.get(noeud)! + l.n);
  }
  horsGraphe.sort((a, b) => b.n - a.n || a.motif.localeCompare(b.motif));
  return { parSortie, parNoeud, horsGraphe, total };
}

export async function compteurs(db: Lecture, depuis: Date | null): Promise<Compteurs> {
  return compteursDeLignes(await requeteComptesParSortie(db, depuis));
}

// --- Vue par flux ---
// Flux d'un nœud : ceux de ses sorties (fluxDeDecision, la règle du moteur), et ceux de sa branche. Le flux d'une branche est celui des
// sorties d'envoi de ses nœuds : une exception de la branche suivi_colis appartient au flux 1 parce que les envois de cette branche
// (T1, T2) sont du flux 1. Aucune table écrite à la main.
function fluxDesSorties(n: Noeud): string[] {
  return n.sorties.map((s) => fluxDeDecision({ route: s.route, codeMessage: s.code })).filter((f): f is string => f !== null);
}

export const FLUX_DE_BRANCHE: ReadonlyMap<Branche, readonly string[]> = (() => {
  const m = new Map<Branche, Set<string>>();
  for (const n of NOEUDS) if (n.branche !== undefined) for (const f of fluxDesSorties(n)) (m.get(n.branche) ?? m.set(n.branche, new Set()).get(n.branche)!).add(f);
  return new Map([...m].map(([b, s]) => [b, [...s]]));
})();

export function fluxDuNoeud(n: Noeud): string[] {
  return [...new Set([...fluxDesSorties(n), ...(n.branche === undefined ? [] : FLUX_DE_BRANCHE.get(n.branche) ?? [])])];
}

export const VUES = ['ensemble', ...FLUX] as const;

// --- Marche ou arrêt de chaque flux (Simon, 2026-11-22, interrupteur de l'écran des flux) ---
// Une lecture des clés `marche_<flux>` (core/flux.ts) ; valeur illisible : null (l'écran l'écrit « illisible », jamais une position supposée).
export async function lireMarcheDesFlux(db: Lecture): Promise<Record<string, PositionMarche | null>> {
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [...CLES_MARCHE]));
  const par = new Map(lignes.map((l) => [l.cle, l.valeur]));
  return Object.fromEntries(FLUX.map((f) => {
    try {
      return [f, marcheDeValeur(cleMarche(f), par.get(cleMarche(f)) ?? null)];
    } catch {
      return [f, null];
    }
  }));
}

// Canvas des flux (docs/application.md §3 bis) : vue d'ensemble ou par flux, lien d'un nœud vers la file filtrée. Fonctions pures sur le
// graphe du routeur (core/route/graphe.ts) et les flux du moteur (store/canvas.ts), testées par `npm test` (lib/canvas.spec.ts).
import { GRAPHE, NOEUDS } from '../../core/route/graphe.ts';
import type { Etape, Noeud, SortieGraphe } from '../../core/route/graphe.ts';
import type { Route } from '../../core/route/types.ts';
import { VUES, fluxDuNoeud } from '../../store/canvas.ts';
import type { Periode } from '../../store/tableau.ts';

export type Vue = (typeof VUES)[number];
export const PERIODES_CANVAS = ['jour', '7j', '30j'] as const satisfies readonly Periode[];
export type PeriodeCanvas = (typeof PERIODES_CANVAS)[number];

// Une règle n'appartient qu'à un nœud quand aucun autre nœud ne l'émet : elle désigne alors ce nœud seul dans la file.
const NOEUDS_DE_REGLE = new Map<string, Set<string>>();
for (const n of NOEUDS) for (const s of n.sorties) (NOEUDS_DE_REGLE.get(s.regle) ?? NOEUDS_DE_REGLE.set(s.regle, new Set()).get(s.regle)!).add(n.id);
const MOTIFS_DE_NOEUD = new Map<string, Set<string>>();
for (const n of NOEUDS) for (const s of n.sorties) (MOTIFS_DE_NOEUD.get(s.motif) ?? MOTIFS_DE_NOEUD.set(s.motif, new Set()).get(s.motif)!).add(n.id);

export interface FiltreNoeud { motif?: string; regle?: string; route?: Route }

// Paramètres de la file pour un nœud entier : son motif s'il n'en a qu'un (avec sa règle si elle est seule aussi, ou si le motif est
// émis par un autre nœud), sinon sa règle si elle lui est propre ; sinon null (ses sorties gardent chacune leur lien). La route s'y
// ajoute quand le nœud n'en a qu'une : une décision de même motif et règle sur une autre route (version antérieure, hors du graphe)
// n'est pas comptée dans le nœud, elle n'est donc pas listée non plus.
export function filtreDuNoeud(n: Noeud): FiltreNoeud | null {
  const f = filtreMotifRegle(n);
  const routes = [...new Set(n.sorties.map((s) => s.route))];
  return f !== null && routes.length === 1 ? { ...f, route: routes[0]! } : f;
}

function filtreMotifRegle(n: Noeud): FiltreNoeud | null {
  const motifs = [...new Set(n.sorties.map((s) => s.motif))];
  const regles = [...new Set(n.sorties.map((s) => s.regle))];
  if (motifs.length === 1) {
    const partage = MOTIFS_DE_NOEUD.get(motifs[0]!)!.size > 1;
    if (regles.length === 1 && (n.sorties.length === 1 || partage)) return { motif: motifs[0]!, regle: regles[0]! };
    if (!partage) return { motif: motifs[0]! };
    return null;
  }
  if (regles.length === 1 && NOEUDS_DE_REGLE.get(regles[0]!)!.size === 1) return { regle: regles[0]! };
  return null;
}

// Lien vers la file : toujours origine=routeur, comme les compteurs (sans les exceptions de l'exécuteur des envois).
export function lienFile(f: FiltreNoeud, periode: PeriodeCanvas): string {
  const q = new URLSearchParams({ periode });
  if (f.motif !== undefined) q.set('motif', f.motif);
  if (f.regle !== undefined) q.set('regle', f.regle);
  if (f.route !== undefined) q.set('route', f.route);
  q.set('origine', 'routeur');
  return `/file?${q.toString()}`;
}

// Libellé d'une sortie dans son nœud : le motif (nœud à plusieurs motifs) ou la règle, suivi de la route quand ce libellé seul ne
// distingue pas deux sorties du nœud (pièces rattachées : R2.2 vers flux_3 et vers flux_4).
export function libelleSortie(n: Noeud, s: SortieGraphe, parMotif: boolean): string {
  const base = (x: SortieGraphe) => (parMotif ? x.motif : x.regle);
  return n.sorties.filter((x) => base(x) === base(s)).length > 1 ? `${base(s)} · ${s.route}` : base(s);
}

// Étapes d'une vue. Ensemble : tout le graphe. Flux : les nœuds de ce flux en entier, les contrôles communs (sans flux) regroupés, les
// nœuds d'un autre flux retirés ; une étape sans rien à montrer disparaît.
export interface EtapeVue {
  etape: Etape;
  rang: number; // rang dans le graphe complet, stable d'une vue à l'autre
  noeuds: readonly Noeud[];
  communs: readonly Noeud[];
}

export function etapesDeLaVue(vue: Vue): EtapeVue[] {
  return GRAPHE.map((etape, i) => {
    if (vue === 'ensemble') return { etape, rang: i + 1, noeuds: etape.noeuds, communs: [] };
    const flux = etape.noeuds.map((n) => ({ n, f: fluxDuNoeud(n) }));
    return { etape, rang: i + 1, noeuds: flux.filter((x) => x.f.includes(vue)).map((x) => x.n), communs: flux.filter((x) => x.f.length === 0).map((x) => x.n) };
  }).filter((e) => e.noeuds.length + e.communs.length > 0);
}

// Édition d'un texte depuis la vue d'un flux (Simon, 2026-11-29) : où le lien d'un modèle mène, et où revenir après l'enregistrement. L'origine vient
// d'un champ caché du formulaire : elle n'est jamais suivie telle quelle, seulement relue contre les listes fermées (vues, périodes, forme du code).
export const lienTexteCanvas = (vue: Vue, periode: PeriodeCanvas, code: string): string => (vue === 'ensemble' ? `/modeles/${code}` : `/canvas?vue=${vue}&periode=${periode}&texte=${code}#texte-${code}`);
export const origineCanvas = (vue: Vue, periode: PeriodeCanvas): string => `canvas:${vue}:${periode}`;

export function retourCanvas(origine: string, code: string, issue: 'enregistre' | 'identique'): string | null {
  const [lieu, vue, periode, ...reste] = origine.split(':');
  if (lieu !== 'canvas' || reste.length > 0 || vue === 'ensemble' || !(VUES as readonly string[]).includes(vue ?? '') || !(PERIODES_CANVAS as readonly string[]).includes(periode ?? '')) return null;
  if (!/^[TF]\d{1,3}$/.test(code)) return null;
  return `/canvas?vue=${vue}&periode=${periode}&texte=${code}&${issue}=1#texte-${code}`;
}

// Tickets et relances Futurlog de chaque flux (docs/routage.md §5.3 : F1 colis immobile et sa relance F8, F2 et sa relance F4 erreur de préparation, F3 et sa relance F5
// livré non reçu). Le graphe ne porte que les messages aux clientes : cette table fermée ajoute les textes envoyés au prestataire, dans la vue du flux.
export const TICKETS_DU_FLUX: Readonly<Record<string, readonly string[]>> = { flux_1: ['F1', 'F8'], flux_3: ['F2', 'F4'], flux_4: ['F3', 'F5'] };

// Type d'un texte du flux (Simon, 2026-11-30 : « différencier facilement les types de modèles »), dans l'ordre d'affichage : à qui il part.
export const TYPES_DE_TEXTE = [
  { cle: 'reponse', titre: 'Réponses aux clientes', marqueur: 'réponse cliente', famille: 'etat-envoi' },
  { cle: 'ticket', titre: 'Tickets Futurlog', marqueur: 'ticket Futurlog', famille: 'etat-attention' },
  { cle: 'relance', titre: 'Relances Futurlog', marqueur: 'relance Futurlog', famille: 'etat-brouillon' },
] as const;
export type TypeDeTexte = (typeof TYPES_DE_TEXTE)[number]['cle'];
// F4, F5 et F8 répondent à un ticket ouvert (ReplySupportRequest, relance tous les 4 jours, core/relance-futurlog.ts) ; F1 à F3 (et tout autre F) en
// ouvrent un ; tout le reste part à une cliente.
export const typeDeTexte = (code: string): TypeDeTexte => (code === 'F4' || code === 'F5' || code === 'F8' ? 'relance' : code.startsWith('F') ? 'ticket' : 'reponse');

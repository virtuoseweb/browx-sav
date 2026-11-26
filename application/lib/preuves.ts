// Écran « Preuves » (docs/demo-client.md §3.2) : mise en forme du fichier suivi docs/preuves/rejeu-ref20.json, mesure figée du rejeu, non rejouée.
// Des comptes seulement (aucun texte ni identifiant de cliente). Fonctions pures : le fichier est importé par la page (le bundle l'embarque), pas lu
// ici ; lib/preuves.spec.ts les éprouve sur le vrai fichier. Aucun appel, aucune base.
import { MESURE_FIL } from './vocabulaire-simulations.ts';
import { libelleFlux } from './libelles.ts';
import type { Famille } from './libelles.ts';
import { FLUX_EQUIPE } from './vocabulaire-equipe.ts';

export interface RejeuFige {
  etiquette: string;
  execution: number;
  figee_le: string;
  note: string;
  population: { echantillon: string; n: number }[];
  verdicts: { verdict: string; n: number }[];
  par_flux: { flux: string; verdict: string; n: number }[];
  causes: { verdict: string; cause: string; n: number }[];
  cout_mois_usd: number;
}

// Verdicts en mots, dans l'ordre d'affichage (du meilleur au moins joué) ; la famille donne la couleur, jamais seule : le mot est toujours écrit.
export const VERDICTS_PREUVES: readonly { cle: string; mot: string; famille: Famille }[] = [
  { cle: 'vert', mot: 'répond comme l’équipe', famille: 'etat-succes' },
  { cle: 'ecart', mot: 'répond en partie, à personnaliser', famille: 'etat-attention' },
  { cle: 'rouge', mot: 'répond autrement', famille: 'etat-echec' },
  { cle: 'bloque', mot: 'laissé à l’équipe', famille: 'etat-ombre' },
  { cle: 'mis_de_cote', mot: 'fermé exprès', famille: 'etat-clos' },
  { cle: 'non_mesurable', mot: 'non mesurable', famille: 'etat-clos' },
  { cle: 'non_joue', mot: 'non joué', famille: 'etat-clos' },
];

export const PHRASE_PORTEE = 'Cette mesure porte surtout sur les demandes hors des quatre flux du cadrage.';

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// « 2026-11-26 » devient « 26 novembre 2026 » (1er pour le premier) ; une date illisible reste telle quelle plutôt qu'inventée.
export function dateFigee(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m === null || Number(m[2]) < 1 || Number(m[2]) > 12) return iso;
  const jour = Number(m[3]);
  return `${jour === 1 ? '1er' : jour} ${MOIS[Number(m[2]) - 1]} ${m[1]}`;
}

export const mentionFigee = (r: RejeuFige): string => `Mesure figée du ${dateFigee(r.figee_le)}, non rejouée.`;

export function motDuVerdict(cle: string): string {
  return VERDICTS_PREUVES.find((v) => v.cle === cle)?.mot ?? cle;
}

export function compteDe(r: RejeuFige, echantillon: 'mesure' | 'controle'): number {
  return r.population.find((p) => p.echantillon === echantillon)?.n ?? 0;
}

export const compteVerdict = (r: RejeuFige, cle: string): number => r.verdicts.find((v) => v.verdict === cle)?.n ?? 0;

// Tableau par flux : une ligne par flux, un compte par verdict. Un flux hors des quatre du cadrage garde son code ; l'ordre : les plus nombreux d'abord.
export interface LigneFlux { flux: string; total: number; parVerdict: Record<string, number> }
export function tableauParFlux(r: RejeuFige): LigneFlux[] {
  const par = new Map<string, LigneFlux>();
  for (const l of r.par_flux) {
    const ligne = par.get(l.flux) ?? { flux: l.flux, total: 0, parVerdict: {} };
    ligne.total += l.n;
    ligne.parVerdict[l.verdict] = (ligne.parVerdict[l.verdict] ?? 0) + l.n;
    par.set(l.flux, ligne);
  }
  return [...par.values()].sort((a, b) => b.total - a.total || a.flux.localeCompare(b.flux));
}

// Causes en mots (vocabulaire de Mise en service) : un code inconnu devient « Cause non relevée », jamais un libellé deviné.
export function motDeCause(cause: string): string {
  const c: Record<string, string> = MESURE_FIL.causes;
  return Object.hasOwn(c, cause) ? c[cause]! : MESURE_FIL.causeInconnue;
}

// Flux en mots : les quatre du cadrage ont leur nom d'équipe (vocabulaire-equipe.ts), les autres leur libellé de lib/libelles.ts.
export function motDuFlux(flux: string): string {
  if (flux === 'sans_flux') return 'Sans flux';
  return /^flux_[1-4]$/.test(flux) ? FLUX_EQUIPE[flux]! : libelleFlux(flux);
}

export const familleDuVerdict = (cle: string): Famille => VERDICTS_PREUVES.find((v) => v.cle === cle)?.famille ?? 'etat-clos';

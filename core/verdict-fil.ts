// Verdict d'un fil entier rejoué (lot R2, conception du rejeu, 2026-11-23). Pur : ni base, ni réseau, ni IA.
// Simon : « vert si le système aurait pris les mêmes décisions et fait les mêmes actions », à CHAQUE étape, jusqu'à la même finalité ; « rouge mais pas rouge
// par défaut ». Règle :
//  - aucune étape : `non_joue` ;
//  - toutes vertes : `vert` ;
//  - sinon, l'étape de rupture est la première qui n'est pas verte ; le verdict du fil est son statut (rouge, écart, bloqué, mis de côté, non mesurable,
//    panne) et sa cause est celle de l'étape. Une étape non jugée après la première rend le fil `non_mesurable` (jamais rouge) ;
//  - les étapes après la rupture sont une « chaîne divergente » : le message k de la cliente répond à la vraie réponse de l'équipe, pas à celle du service
//    (limite dite dans le rapport) ; elles restent indicatives, jamais comptées dans le verdict.
// Échantillon de contrôle : 20 % des fils, tirés par une empreinte à clé du fil (sel `controle-v1`), stable quand de nouveaux fils arrivent ; il est rejugé
// une seconde fois pour mesurer la fiabilité du juge et ne sert jamais à corriger (son détail n'est montré qu'en agrégat).
import { hmac } from './hachage.ts';
import type { CauseEtape, EtapeComparee, StatutEtape } from './comparateur-etape.ts';

export const VERDICTS_FIL = ['vert', 'ecart', 'rouge', 'bloque', 'mis_de_cote', 'non_mesurable', 'panne', 'non_joue'] as const;
export type VerdictFil = (typeof VERDICTS_FIL)[number];

export interface EtapeDuFil extends EtapeComparee {
  rang: number;
  chaineDivergente: boolean;
}
export interface ResultatFil {
  verdict: VerdictFil;
  etapeRupture: number | null; // position (1, 2, ...) de la première étape non verte
  cause: CauseEtape | null;
  etapes: EtapeDuFil[];
}

const VERDICT_DU_STATUT: Readonly<Record<StatutEtape, VerdictFil>> = {
  vert: 'vert', ecart: 'ecart', rouge: 'rouge', bloque: 'bloque', mis_de_cote: 'mis_de_cote', non_mesurable: 'non_mesurable', panne: 'panne', non_joue: 'non_mesurable',
};

export function verdictFil(etapes: readonly (EtapeComparee & { rang: number })[]): ResultatFil {
  const ordonnees = [...etapes].sort((a, b) => a.rang - b.rang);
  if (ordonnees.length === 0) return { verdict: 'non_joue', etapeRupture: null, cause: null, etapes: [] };
  const i = ordonnees.findIndex((e) => e.statut !== 'vert');
  const avec = ordonnees.map((e, k) => ({ ...e, chaineDivergente: i >= 0 && k > i }));
  if (i < 0) return { verdict: 'vert', etapeRupture: null, cause: null, etapes: avec };
  const rupture = ordonnees[i]!;
  const verdict: VerdictFil = rupture.statut === 'non_joue' && i === 0 ? 'non_joue' : VERDICT_DU_STATUT[rupture.statut];
  return { verdict, etapeRupture: i + 1, cause: rupture.statut === 'non_joue' ? 'etape_non_jugee' : rupture.cause, etapes: avec };
}

export const SEL_CONTROLE = 'controle-v1';
export const PART_CONTROLE = 0.2;
// Tirage stable : l'empreinte à clé du fil seul (jamais l'ordre ni le nombre des fils) ; SAV_CLE_HACHAGE requise (core/hachage.ts).
export function dansControle(filId: string, part: number = PART_CONTROLE): boolean {
  const n = Number.parseInt(hmac(`${SEL_CONTROLE}:${filId}`).slice(0, 8), 16);
  return n / 0x1_0000_0000 < part;
}

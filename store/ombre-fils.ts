// Réglage « conversations rejouées par passage » de la mesure d'ombre (jobs/ombre-humain.ts, mode chaîne). Réglable depuis la page Réglages (administration
// seule) : le job n'a aucun nombre à lui, il lit toujours ce réglage. La valeur de départ, tant que personne ne l'a changée, vit ICI et nulle part ailleurs ;
// la page l'affiche comme valeur en vigueur. Absente = valeur de départ ; illisible = erreur (l'exécution s'arrête, jamais un nombre supposé).
// Le plafond de simulations se déduit du réglage (deux par conversation), sans constante séparée.
import { requeteParametre } from './db.ts';
import type { Db } from './db.ts';

export const CLE_FILS_REJOUES = 'ombre_fils_par_passage';
export const OMBRE_FILS_DEPART = 6; // valeur de départ du réglage (ex-constante du job)
export const OMBRE_FILS_MIN = 1;
export const OMBRE_FILS_MAX = 100;
export const SIMULATIONS_PAR_FIL = 2; // chaque conversation coûte au plus ≈ 2 appels d'IA ; le plafond de simulations suit

export function ombreFilsDeValeur(brute: string | null): number {
  if (brute === null) return OMBRE_FILS_DEPART;
  if (!/^[1-9]\d{0,2}$/.test(brute) || Number(brute) < OMBRE_FILS_MIN || Number(brute) > OMBRE_FILS_MAX) throw new Error(`${CLE_FILS_REJOUES} : valeur invalide`);
  return Number(brute);
}

export const simulationsDeFils = (fils: number): number => fils * SIMULATIONS_PAR_FIL;

export async function lireOmbreFils(db: Pick<Db, 'select'>): Promise<number> {
  const [ligne] = await requeteParametre(db, CLE_FILS_REJOUES);
  return ombreFilsDeValeur(ligne?.valeur ?? null);
}

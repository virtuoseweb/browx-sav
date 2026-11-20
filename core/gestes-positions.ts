// Écritures de H12 b (annulation, modification d'adresse, renvoi) : clés de réglage, positions et mesure, SANS IMPORT, pour que store/reglages.ts
// (lu par l'application) ne charge ni le routeur ni les lexiques. Conception `h12/ecritures.md` §10 ; règles pures dans core/gestes.ts.
// Positions : contrat partagé avec la refonte des Réglages et le geste « réponse tirée de la base » (store/connaissance-reglages.ts POSITIONS_GESTE,
// égalité vérifiée par core/gestes.test.ts) : `coupe`, `confirme` (préparé puis confirmé par une personne), `auto`. Absente = coupé.
// Le remboursement n'est PAS un geste de cette liste : il n'a jamais de position automatique (H9), une personne rembourse dans Shopify.
export const TYPES_GESTE = ['annulation', 'adresse', 'renvoi'] as const;
export type TypeGeste = (typeof TYPES_GESTE)[number];

export const CLES_GESTES: Readonly<Record<TypeGeste, string>> = {
  annulation: 'geste_annulation',
  adresse: 'geste_adresse',
  renvoi: 'geste_renvoi',
};
export const CLES_GESTES_LISTE: readonly string[] = TYPES_GESTE.map((t) => CLES_GESTES[t]);

export const POSITIONS_GESTE = ['coupe', 'confirme', 'auto'] as const;
export type PositionGeste = (typeof POSITIONS_GESTE)[number];

// Lecture d'une valeur en base : absente = coupé ; toute valeur hors liste lève (une valeur illisible arrête le geste, jamais ne l'ouvre).
export function positionDeValeur(brute: string | null): PositionGeste {
  if (brute === null) return 'coupe';
  if ((POSITIONS_GESTE as readonly string[]).includes(brute)) return brute as PositionGeste;
  throw new Error('geste : position inconnue');
}

// Mesure de l'ombre levée, par geste (H12 e : chaque levée est une ligne de docs/decisions-delegation.md avec ses chiffres, puis ce tableau change dans
// le même commit). Aucune n'existe au 2026-11-20 : le juge `scripts/mesure-gestes.ts` (lot E) n'est pas écrit. Tant qu'un geste n'est pas levé, sa
// position automatique est refusée par le magasin des réglages et fermée à l'exécution (core/gestes.ts porteReponseGeste, motif `auto_non_mesure`).
// L'adresse n'a pas d'automatique tant qu'aucune extraction d'adresse n'est mesurée (§10).
export const MESURES_LEVEES: Readonly<Record<TypeGeste, boolean>> = { annulation: false, adresse: false, renvoi: false };

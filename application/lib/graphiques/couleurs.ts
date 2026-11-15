// Teintes des graphiques (lot G). Jetons de la charte (application/app/globals.css) : le test `couleurs.spec.ts` lit la feuille, résout chaque jeton
// et exige les rapports de contraste WCAG ; rien n'est recopié sans test. Deux séries : bleu de la charte (courante) et gris (référence), la
// référence portant en plus une hachure : l'identité ne repose jamais sur la couleur seule.
export const TEINTES = {
  courante: 'var(--link)',
  reference: 'var(--mute)',
  neutre: 'var(--hairline-strong)',
  texte: 'var(--ink)',
  texteSecondaire: 'var(--body)',
  grille: 'var(--mute)',
  alerte: 'var(--error-deep)',
} as const;

// Un seul bleu en cinq paliers, du clair au foncé (teinte quasi constante, validateur ordinal de la skill dataviz : monotone, écarts de clarté ≥ 0,06,
// palier clair à 2,11:1 contre le blanc). Texte encre sur les trois premiers (4,66:1 au pire), blanc sur les deux derniers (5,73:1 au pire).
export const RAMPE_CHALEUR: readonly string[] = ['#85b5f6', '#5c9cf0', '#3b82e0', '#1a64c4', '#0b3f86'];

// Cellule d'une ligne trop petite pour être lue : gris neutre de la charte, texte `body` (jamais la rampe : une petite cohorte ne dit pas grand-chose).
export const FOND_PETITE = 'var(--canvas-soft-2)';
export const TEXTE_PETITE = 'var(--body)';

export type TexteChaleur = 'var(--ink)' | 'var(--on-ink)';

// Palier de la rampe pour une part de `max` (max : plus grande valeur des lignes lisibles). Part absente : `null` (cellule hachurée, jamais un palier).
// Palier = partie entière de 5 × part / max, plafonné à 4 ; part nulle ou négative : palier 0 ; max nul : palier 0.
export function teinteChaleur(part: number | null, max: number): { fond: string; texte: TexteChaleur; palier: number } | null {
  if (part === null || !Number.isFinite(part)) return null;
  const n = RAMPE_CHALEUR.length;
  const palier = max > 0 && part > 0 ? Math.min(n - 1, Math.floor((part / max) * n)) : 0;
  return { fond: RAMPE_CHALEUR[palier]!, texte: palier <= 2 ? 'var(--ink)' : 'var(--on-ink)', palier };
}

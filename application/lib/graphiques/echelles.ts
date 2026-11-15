// Échelles des graphiques (lot G) : fonctions pures, sans dépendance.

// Échelle linéaire d'un domaine vers une plage. Domaine nul (deux bornes égales) : le milieu de la plage, jamais une division par zéro.
export function echelleLineaire(domaine: [number, number], plage: [number, number]): (v: number) => number {
  const [d0, d1] = domaine;
  const [p0, p1] = plage;
  if (d0 === d1) return () => (p0 + p1) / 2;
  return (v) => p0 + ((v - d0) / (d1 - d0)) * (p1 - p0);
}

const MULTIPLES = [1, 2, 5] as const;
const MAX_GRADUATIONS = 6;
const propre = (x: number): number => Number(x.toPrecision(12));

// Pas « propres » 1, 2, 5 × 10^k, du plus petit au plus grand, à partir du plus petit utile.
function* pas(depuis: number): Generator<number> {
  let k = Math.floor(Math.log10(depuis)) - 1;
  for (;;) {
    for (const m of MULTIPLES) yield propre(m * 10 ** k);
    k += 1;
  }
}

// Graduations de 0 à un maximum propre : pas 1, 2 ou 5 × 10^k, 0 toujours inclus, le maximum rendu n'est jamais inférieur à `max`, et au plus six
// valeurs (donc au plus cinq intervalles ; `cible` plafonne le nombre d'intervalles, 4 par défaut). Maximum nul, négatif ou non fini : 0 et 1.
export function graduations(max: number, cible = 4): { valeurs: number[]; max: number } {
  if (!Number.isFinite(max) || max <= 0) return { valeurs: [0, 1], max: 1 };
  const intervalles = Math.max(1, Math.min(MAX_GRADUATIONS - 1, Math.floor(cible)));
  for (const p of pas(max / intervalles)) {
    const n = Math.ceil(max / p);
    if (n * p < max) continue;
    if (n > intervalles) continue;
    const valeurs: number[] = [];
    for (let i = 0; i <= n; i += 1) valeurs.push(propre(i * p));
    return { valeurs, max: valeurs[n]! };
  }
  /* c'est inatteignable : le générateur est infini et finit toujours par un pas assez grand */
  return { valeurs: [0, propre(max)], max: propre(max) };
}

// Domaine symétrique pour des écarts (valeurs négatives et positives) : de −max à +max, ligne de zéro au milieu, au plus cinq valeurs.
export function graduationsSymetriques(maxAbsolu: number): { valeurs: number[]; max: number } {
  if (!Number.isFinite(maxAbsolu) || maxAbsolu <= 0) return { valeurs: [-1, 0, 1], max: 1 };
  for (const p of pas(maxAbsolu / 2)) {
    const n = Math.ceil(maxAbsolu / p);
    if (n * p < maxAbsolu || n > 2) continue;
    const valeurs: number[] = [];
    for (let i = -n; i <= n; i += 1) valeurs.push(propre(i * p));
    return { valeurs, max: propre(n * p) };
  }
  return { valeurs: [-propre(maxAbsolu), 0, propre(maxAbsolu)], max: propre(maxAbsolu) };
}

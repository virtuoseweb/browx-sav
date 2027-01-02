// Taille lisible en français : « 850 o », « 12 Ko », « 1,4 Mo » (espace insécable, virgule décimale).
export function tailleLisible(octets: number | null): string | null {
  if (octets === null || !Number.isFinite(octets) || octets < 0) return null;
  const NBSP = ' ';
  if (octets < 1000) return `${octets}${NBSP}o`;
  const arrondi = (v: number) => (v < 10 ? Math.round(v * 10) / 10 : Math.round(v));
  const unites: [number, string][] = [[1e9, 'Go'], [1e6, 'Mo'], [1e3, 'Ko']];
  for (const [seuil, nom] of unites) {
    if (octets >= seuil) return `${String(arrondi(octets / seuil)).replace('.', ',')}${NBSP}${nom}`;
  }
  return `${octets}${NBSP}o`;
}

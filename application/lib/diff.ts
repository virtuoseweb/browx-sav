// Diff simple ligne à ligne entre deux versions d'un modèle (page /modeles) : plus longue sous-suite commune, lignes gardées, retirées ou
// ajoutées. Fonction pure, testée par lib/diff.spec.ts. Les modèles font quelques dizaines de lignes (20 000 caractères au plus).
export type LigneDiff = { sorte: 'egale' | 'retiree' | 'ajoutee'; texte: string };

export function diffLignes(avant: string, apres: string): LigneDiff[] {
  const a = avant.split('\n');
  const b = apres.split('\n');
  // l[i][j] : longueur de la plus longue sous-suite commune de a[i..] et b[j..].
  const l = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) l[i]![j] = a[i] === b[j] ? l[i + 1]![j + 1]! + 1 : Math.max(l[i + 1]![j]!, l[i]![j + 1]!);
  const r: LigneDiff[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      r.push({ sorte: 'egale', texte: a[i]! });
      i++;
      j++;
    } else if (l[i + 1]![j]! >= l[i]![j + 1]!) r.push({ sorte: 'retiree', texte: a[i++]! });
    else r.push({ sorte: 'ajoutee', texte: b[j++]! });
  }
  while (i < a.length) r.push({ sorte: 'retiree', texte: a[i++]! });
  while (j < b.length) r.push({ sorte: 'ajoutee', texte: b[j++]! });
  return r;
}

// Seulement les changements, avec `contexte` lignes égales autour ; « … » pour les lignes égales omises.
export function diffResume(lignes: LigneDiff[], contexte = 1): (LigneDiff | { sorte: 'coupure' })[] {
  const garde = lignes.map((_, k) => lignes.slice(Math.max(0, k - contexte), k + contexte + 1).some((x) => x.sorte !== 'egale'));
  const r: (LigneDiff | { sorte: 'coupure' })[] = [];
  lignes.forEach((x, k) => {
    if (garde[k]) r.push(x);
    else if (r.at(-1)?.sorte !== 'coupure') r.push({ sorte: 'coupure' });
  });
  return r;
}

// Repli du texte (spec §2.1) et petit langage de motifs pour les lexiques.
// Texte replié : minuscules, accents et cédilles retirés, apostrophes unifiées (supprimées : « j'ai » et « jai »
// donnent « jai »), ponctuation et espaces insécables en espaces, lettres répétées réduites (les chiffres restent).

export function plier(s: string): string {
  // « ß », « ı » (turc) et « ł » (polonais) n'ont pas de décomposition : sans cela, ils disparaîtraient.
  let t = s.replace(/ß/g, 'ss').replace(/ı/g, 'i').replace(/[łŁ]/g, 'l').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  t = t.replace(/[º°]/g, 'o'); // « nº » et « n° » se lisent « no »
  t = t.replace(/['’‘ʼ`´]/g, ''); // apostrophes unifiées
  t = t.replace(/œ/g, 'oe').replace(/æ/g, 'ae');
  t = t.replace(/[^a-z0-9# ]+/g, ' ');
  t = t.replace(/([a-z])\1+/g, '$1'); // lettres répétées réduites
  return t.replace(/ +/g, ' ').trim();
}

export function jetons(texteReplie: string): string[] {
  return texteReplie === '' ? [] : texteReplie.split(' ');
}

export function compterMots(s: string): number {
  return jetons(plier(s)).filter((j) => /[a-z0-9]/.test(j)).length;
}

// Motif : jetons séparés par des espaces ; un jeton peut porter des alternatives « a|b » et finir par « * »
// (préfixe : lemme, accords, pluriels, formes conjuguées). Tout est replié par plier().
const ELISION_LEMME_MIN = 6;

function jetonVersRegex(jeton: string, elisionMin: number): string {
  const alternatives = jeton.split('|').map((alt) => {
    const joker = alt.endsWith('*');
    const base = plier(joker ? alt.slice(0, -1) : alt).replace(/ /g, '');
    // Élision : « l'échanger » se replie en « lechanger » ; un lemme long accepte l, d, j, n, s, m, t collé devant.
    return joker ? `${base.length >= elisionMin ? '[ldjnsmt]?' : ''}${base}[a-z0-9]*` : base;
  });
  return `(?:${alternatives.join('|')})`;
}

// `elisionMin` : longueur de lemme à partir de laquelle l'élision est acceptée ; 0 pour les familles de veto
// (« l'annuler » se replie en « lanuler », lemme « anul » de 4 lettres : il doit déclencher le veto).
export function motif(source: string, elisionMin: number = ELISION_LEMME_MIN): RegExp {
  const corps = source
    .split(' ')
    .filter((j) => j !== '')
    .map((j) => jetonVersRegex(j, elisionMin))
    .join(' ');
  return new RegExp(`(?:^| )${corps}(?= |$)`, 'g');
}

// Indices de jeton où le motif commence dans le texte replié.
export function positions(texteReplie: string, re: RegExp): number[] {
  const trouvees: number[] = [];
  const copie = new RegExp(re.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = copie.exec(texteReplie)) !== null) {
    const debut = m.index + (texteReplie[m.index] === ' ' ? 1 : 0);
    trouvees.push(texteReplie.slice(0, debut).split(' ').length - 1);
    if (m.index === copie.lastIndex) copie.lastIndex++;
  }
  return trouvees;
}

// Plages de jetons [debut, fin] (fin comprise) où le motif est trouvé : les mots exacts qui ont déclenché une famille ou un signal (lexiques.ts temoinsDeLecture).
export interface Plage { debut: number; fin: number }
export function plages(texteReplie: string, re: RegExp): Plage[] {
  const trouvees: Plage[] = [];
  const copie = new RegExp(re.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = copie.exec(texteReplie)) !== null) {
    const debut = m.index + (texteReplie[m.index] === ' ' ? 1 : 0);
    const i = texteReplie.slice(0, debut).split(' ').length - 1;
    const longueur = texteReplie.slice(debut, m.index + m[0].length).trim().split(' ').filter((j) => j !== '').length;
    trouvees.push({ debut: i, fin: i + Math.max(0, longueur - 1) });
    if (m.index === copie.lastIndex) copie.lastIndex++;
  }
  return trouvees;
}

export function contient(texteReplie: string, re: RegExp): boolean {
  return new RegExp(re.source).test(texteReplie);
}

export const NEGATIONS = ['non', 'pas', 'jamais', 'sans', 'ni'];

// Une négation dans les trois mots qui précèdent annule le marqueur (§2.1, règle 1).
export function nie(jetonsTexte: string[], index: number): boolean {
  for (let i = Math.max(0, index - 3); i < index; i++) {
    if (NEGATIONS.includes(jetonsTexte[i]!)) return true;
  }
  return false;
}

export function distanceEdition1(a: string, b: string): boolean {
  if (a === b) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  return b.slice(i + 1) === a.slice(i);
}

// Faute à une lettre près : jetons de six lettres ou plus qui ne sont pas des mots réels (§2.1).
// Le dictionnaire français de référence n'est pas choisi (§10 question 20) : liste nommée de mots réels
// qui ne doivent jamais être ramenés au lexique.
export const MOTS_REELS = new Set([
  'echanger', 'echange', 'changer', 'renvoyer', 'envoyer', 'ouvert', 'ouverte', 'ouverts', 'ouvertes',
  'retourne', 'retourner', 'recevoir', 'receptionne', 'commence', 'comment', 'comprend', 'enleve', 'enlever',
  'arrive', 'arrivee', 'arriver', 'livrer', 'livre', 'livree', 'remboursement', 'rembourser',
].map(plier)); // comparés à des jetons repliés : « commence » devient « comence »

export function corrigerFautes(jetonsTexte: string[], vocabulaire: Iterable<string>): string[] {
  const vocab = [...vocabulaire].filter((v) => v.length >= 6);
  const lexique = new Set(vocab);
  return jetonsTexte.map((j) => {
    if (j.length < 6 || lexique.has(j) || MOTS_REELS.has(j) || /\d/.test(j)) return j;
    const proches = vocab.filter((v) => distanceEdition1(j, v));
    return proches.length === 1 ? proches[0]! : j;
  });
}

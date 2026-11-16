// Barrière de fuite : détecteurs volontairement plus larges que ceux d'anonymize.ts, et plusieurs
// indépendants de la liste de noms (paires de mots capitalisés, lignes nominales, lignes après la
// dernière phrase, arobase masquée, nombre près d'une voie). Ils bloquent au moindre doute.
// Après anonymisation, tous les compteurs doivent valoir 0 (sinon l'extraction sort en code 2).
import { nomsDesFormules, normaliserEspaces, regexNoms, ressembleAUneDate } from './anonymize.ts';
import { estOrdinaire } from './mots-ordinaires.ts';

export const CATEGORIES = [
  'email', 'tel', 'iban', 'cp', 'adresse', 'suivi', 'commande', 'nom_connu', 'nom_probable', 'fin_de_message',
] as const;
export type Categorie = (typeof CATEGORIES)[number];
export type Compteurs = Record<Categorie, number>;

export const compteursVides = (): Compteurs => ({
  email: 0, tel: 0, iban: 0, cp: 0, adresse: 0, suivi: 0, commande: 0, nom_connu: 0, nom_probable: 0, fin_de_message: 0,
});

const TYPES_VOIE =
  'rue|avenue|av|bd|boulevard|chemin|all[ée]e|impasse|place|route|quai|square|passage|r[ée]sidence|lotissement|villa|esplanade|street|road|calle|avenida|plaza|via|viale|corso|piazza|paseo|carrer|rua|strada|cours|c/|avda|pza|p\\.zza|pzza|straat|laan';
// Types de voie sans ambiguïté avec un mot courant (« place », « route », « cours » exclus).
const TYPES_VOIE_SURS =
  'rue|avenue|boulevard|chemin|all[ée]e|impasse|quai|street|calle|avenida|plaza|via|viale|corso|piazza|paseo|carrer|rua|strada|c/|avda|pza|p\\.zza|pzza|straat|laan';

export type Detecte = Exclude<Categorie, 'nom_connu' | 'nom_probable' | 'fin_de_message'>;
export const DETECTES: readonly Detecte[] = ['email', 'tel', 'iban', 'cp', 'adresse', 'suivi', 'commande'];
const DETECTEURS: Record<Detecte, RegExp> = {
  email: new RegExp(
    [
      '[\\p{L}\\p{N}._%+\\-]+@[\\p{L}\\p{N}\\-]+',
      '@',
      '[([][ \\t]*(?:at|arobase)[ \\t]*[)\\]]',
      '(?<![\\p{L}])arobase(?![\\p{L}])',
      '(?<![\\p{L}])(?:chez|at|arobase)[ \\t]+[\\p{L}\\p{N}\\-]+[ \\t]+(?:point|dot)[ \\t]+(?:com|fr|net|org|eu|be|ch|de|es|it|uk|ca|info|io)(?![\\p{L}])',
    ].join('|'),
    'giu',
  ),
  tel: /(?<![\p{L}\p{N}])\+?\d(?:[\s.\-()/]{0,4}\d){8,14}(?!\d)/gu,
  iban: /(?<![\p{L}\p{N}])[A-Za-z]{2}\d{2}[  ]?(?:[A-Za-z0-9][  ]?){11,30}/gu,
  cp: /(?<!\d)\d{5}(?!\d)|(?<![\d,.])\d{4}(?![\d.,])[ \t]+\p{Lu}\p{Ll}/gu,
  adresse: new RegExp(
    `(?<![\\p{L}\\p{N}])\\d{1,4}[a-c]?[ \\t]*,?[ \\t]*(?:bis|ter)?[ \\t]*,?[ \\t]*(?:${TYPES_VOIE})(?![\\p{L}])` +
      `|(?<![\\p{L}\\p{N}])(?:via|viale|corso|piazza|calle|avenida|plaza|paseo|carrer|rua|strada)(?![\\p{L}])\\.?[ \\t]+[^\\n,]{1,40}?[ \\t,]+\\d{1,4}(?![\\p{N}])` +
      `|[\\p{L}-]{2,}(?:stra(?:ß|ss)e|str\\.|gasse|weg|platz|allee)[ \\t]*\\d{1,4}` +
      `|(?<![\\p{L}\\p{N}])(?:${TYPES_VOIE_SURS})(?![\\p{L}])\\.?[^\\n.!?]{1,45}?[ \\t,]+(?:n[°º.]?[ \\t]*)?\\d{1,4}(?![\\p{N}])` +
      `|(?<![\\p{L}\\p{N}])(?:lieu[ -]?dit|hameau)(?![\\p{L}])` +
      `|(?<![\\p{L}\\p{N}])(?:${TYPES_VOIE})(?![\\p{L}])\\.?[^\\n.!?]{0,30}?\\d{4,}(?!\\d)` +
      `|(?<!\\d)\\d{4,}(?!\\d)[^\\n.!?]{0,30}?(?<![\\p{L}\\p{N}])(?:${TYPES_VOIE})(?![\\p{L}])`,
    'giu',
  ),
  suivi: /(?<![\p{L}\p{N}[])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{8,}(?![\p{L}\p{N}\]])/gu,
  // Singulier ou pluriel, n° contigu ou avec une espace de milliers, et tout n° qui suit un n° déjà masqué dans une liste
  // (« [COMMANDE] et 12 346 ») : sans cela, « mes commandes 12 345 et 12 346 » passait le contrôle (2026-11-16).
  commande:
    /#[ \t]?\d{4,}|(?<![\p{L}\p{N}])(?:commandes?|orders?|ordin[ei]|pedidos?|bestellung(?:en)?|cmd|num[ée]ros?|numbers?|n[°º])[\s:#.\-]{0,6}(?:(?:de commande|n[°º]|no\.?|num[ée]ro)[\s:#.\-]{0,6})*(?:\d{4,6}(?!\d)|\d{2,3}[   ]\d{3}(?![   ]?\d))|\[COMMANDE\][ \t]*(?:,|;|\/|&|et|ou|and|or|y|o|e|und|oder)[ \t]*(?:n[°º][ \t]?)?#?[ \t]?(?:\d{4,6}(?!\d)|\d{2,3}[   ]\d{3}(?![   ]?\d))/giu,
};

function trouver(texte: string, regex: RegExp, filtre?: (m: string) => boolean): string[] {
  const sortie: string[] = [];
  for (const m of texte.matchAll(regex)) if (!filtre || filtre(m[0])) sortie.push(m[0]);
  return sortie;
}

function compter(texte: string, regex: RegExp, filtre?: (m: string) => boolean): number {
  return trouver(texte, regex, filtre).length;
}

// Correspondances brutes des détecteurs d'identifiants (pour le diagnostic agrégé : jamais écrites telles quelles).
export function correspondances(brut: string): Record<Detecte, string[]> {
  const texte = normaliserEspaces(brut);
  return {
    email: trouver(texte, DETECTEURS.email),
    tel: trouver(texte, DETECTEURS.tel, (m) => !ressembleAUneDate(m)),
    iban: trouver(texte, DETECTEURS.iban, (m) => (m.match(/\d/g) ?? []).length >= 8),
    cp: trouver(texte, DETECTEURS.cp),
    adresse: trouver(texte, DETECTEURS.adresse),
    suivi: trouver(texte, DETECTEURS.suivi),
    commande: trouver(texte, DETECTEURS.commande),
  };
}

const TOKEN_CAPITALE = /^\p{Lu}[\p{Ll}'’\-]*$/u;
const ordinaire = estOrdinaire;
const sansMarqueurs = (s: string): string =>
  s.replace(/\[(?:NOM|EMAIL|TEL|IBAN|CP|ADRESSE|SUIVI|COMMANDE|URL(?::[a-z0-9.\-]+)?)\]/g, ' ');

export interface DetailNomProbable {
  type: 'paire' | 'ligne';
  ligne: string;          // ligne sans marqueurs (en mémoire seulement, jamais écrite)
  precedente: string;     // ligne non vide précédente (idem)
  indiceMot: number;      // rang du premier mot de la paire dans la ligne (0 pour une ligne nominale)
  nbMots: number;         // nombre de mots de la ligne
  rangDepuisLaFin: number; // nombre de lignes non vides après celle-ci
}

// Deux mots capitalisés de suite hors liste blanche, ou une ligne courte de mots capitalisés.
export function detailsNomsProbables(texte: string): DetailNomProbable[] {
  const sortie: DetailNomProbable[] = [];
  const lignes = sansMarqueurs(texte).split('\n');
  const nonVides = lignes.map((l, i) => (l.trim() !== '' ? i : -1)).filter((i) => i >= 0);
  lignes.forEach((ligne, indice) => {
    const rang = nonVides.indexOf(indice);
    const base = { ligne, precedente: rang > 0 ? lignes[nonVides[rang - 1]] : '', rangDepuisLaFin: rang < 0 ? 0 : nonVides.length - 1 - rang };
    const mots = ligne.split(/[ \t/]+/).filter(Boolean); // une barre oblique sépare deux mots (« Clients/Dupont »)
    const nus = mots.map((m) => m.replace(/^["«(]+|[,;:!?"»).]+$/g, ''));
    for (let i = 0; i + 1 < mots.length; i++) {
      if (/^\p{Lu}[\p{Ll}'’\-]+$/u.test(mots[i]) && /^\p{Lu}[\p{Ll}'’\-]+[.,;:!?)]*$/u.test(mots[i + 1])
        && !ordinaire(nus[i]) && !ordinaire(nus[i + 1])) sortie.push({ type: 'paire', ...base, indiceMot: i, nbMots: mots.length });
    }
    if (nus.length >= 1 && nus.length <= 4 && nus.every((m) => TOKEN_CAPITALE.test(m)) && nus.some((m) => !ordinaire(m))) {
      sortie.push({ type: 'ligne', ...base, indiceMot: 0, nbMots: nus.length });
    }
  });
  return sortie;
}

export interface DetailFinDeMessage {
  ligne: string;
  nbMots: number;
  rangDepuisLaFin: number;
}

// Lignes courtes après la dernière ligne terminée par une ponctuation de fin de phrase.
export function detailsFinDeMessage(texte: string): DetailFinDeMessage[] {
  const lignes = sansMarqueurs(texte).split('\n').map((l) => l.trim()).filter((l) => l !== '');
  let dernier = -1;
  lignes.forEach((l, i) => { if (/[.!?…:;»")]$/.test(l)) dernier = i; });
  if (dernier < 0) return [];
  const sortie: DetailFinDeMessage[] = [];
  lignes.forEach((l, i) => {
    if (i <= dernier || /^[-*•\d]/.test(l)) return;
    const mots = l.split(/[ \t]+/);
    if (mots.length > 4) return;
    const capitale = mots.some((m) => /^\p{Lu}/u.test(m) && !ordinaire(m));
    if (capitale || mots.length <= 2) sortie.push({ ligne: l, nbMots: mots.length, rangDepuisLaFin: lignes.length - 1 - i });
  });
  return sortie;
}

// libre = true : texte libre ; 'court' : objet, libellés, catégorie (noms probables, pas de fin de message) ; false : identifiants seulement.
export function scan(brut: string, nomsConnus: string[] = [], libre: boolean | 'court' = true): Compteurs {
  const texte = normaliserEspaces(brut);
  const c = compteursVides();
  const trouves = correspondances(texte);
  for (const k of DETECTES) c[k] = trouves[k].length;
  const noms = regexNoms(nomsConnus);
  c.nom_connu = (noms ? compter(texte, noms) : 0) + nomsDesFormules(texte).length;
  if (libre) {
    c.nom_probable = detailsNomsProbables(texte).length;
    if (libre === true) c.fin_de_message = detailsFinDeMessage(texte).length;
  }
  return c;
}

export function ajouter(total: Compteurs, autre: Compteurs): void {
  for (const k of CATEGORIES) total[k] += autre[k];
}

export const somme = (c: Compteurs): number => CATEGORIES.reduce((s, k) => s + c[k], 0);

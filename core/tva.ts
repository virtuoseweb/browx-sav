// FACTURE-1201 (décision n° 20 de Simon, 2026-12-01) : extraction PURE du n° de TVA intracommunautaire écrit par une cliente, sans import, sans base, sans appel.
// La valeur n'est jamais gardée : cette fonction la rend en mémoire à l'appelant (préparation : un booléen et le code pays seulement ; exécuteur : relue du message
// à l'instant de l'écriture, jamais lue d'une colonne). Un seul candidat, en forme stricte :
//  - préfixe de pays de l'Union (EL pour la Grèce) suivi d'un corps dont la forme dépend du pays (longueur et classes de caractères, table de VIES) ;
//  - France : `FR` + clé de deux CHIFFRES + SIREN de 9 chiffres, clé = (12 + 3 × (SIREN mod 97)) mod 97 ; une clé alphanumérique n'est pas contrôlable, refusée ;
//  - le corps commence par un chiffre (hors AT, ES, IE, CY, NL ci-dessous) et compte au moins 6 chiffres : « de la facture » ne devient jamais un candidat ;
//  - la même valeur écrite deux fois (espaces, points, tirets différents) est UN candidat ; deux valeurs distinctes, ou un second identifiant de la forme d'un
//    SIREN (9 chiffres) ou d'un SIRET (14 chiffres), rendent `plusieurs` : l'équipe lit ;
//  - un SIRET ou un SIREN seul rend `siret_seul`, jamais une valeur.
// Ce module ne lit ni lexique ni routeur : le vocabulaire fermé (« TVA seule ») est jugé par core/route.ts et core/preparation.ts.

export const CODES_PAYS_TVA = [
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'ES', 'FI', 'FR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
] as const;
export type PaysTva = (typeof CODES_PAYS_TVA)[number];

// Forme du corps (sans le préfixe), après retrait des séparateurs. `max` : plus long corps possible (stoppe la lecture groupe par groupe).
const FORMES: Readonly<Record<PaysTva, { corps: RegExp; max: number }>> = {
  AT: { corps: /^U\d{8}$/, max: 9 },
  BE: { corps: /^[01]\d{9}$/, max: 10 },
  BG: { corps: /^\d{9,10}$/, max: 10 },
  CY: { corps: /^\d{8}[A-Z]$/, max: 9 },
  CZ: { corps: /^\d{8,10}$/, max: 10 },
  DE: { corps: /^\d{9}$/, max: 9 },
  DK: { corps: /^\d{8}$/, max: 8 },
  EE: { corps: /^\d{9}$/, max: 9 },
  EL: { corps: /^\d{9}$/, max: 9 },
  ES: { corps: /^[A-Z0-9]\d{7}[A-Z0-9]$/, max: 9 },
  FI: { corps: /^\d{8}$/, max: 8 },
  FR: { corps: /^\d{11}$/, max: 11 },
  HR: { corps: /^\d{11}$/, max: 11 },
  HU: { corps: /^\d{8}$/, max: 8 },
  IE: { corps: /^(?:\d{7}[A-Z]{1,2}|\d[A-Z+*]\d{5}[A-Z])$/, max: 9 },
  IT: { corps: /^\d{11}$/, max: 11 },
  LT: { corps: /^(?:\d{9}|\d{12})$/, max: 12 },
  LU: { corps: /^\d{8}$/, max: 8 },
  LV: { corps: /^\d{11}$/, max: 11 },
  MT: { corps: /^\d{8}$/, max: 8 },
  NL: { corps: /^\d{9}B\d{2}$/, max: 12 },
  PL: { corps: /^\d{10}$/, max: 10 },
  PT: { corps: /^\d{9}$/, max: 9 },
  RO: { corps: /^\d{2,10}$/, max: 10 },
  SE: { corps: /^\d{12}$/, max: 12 },
  SI: { corps: /^\d{8}$/, max: 8 },
  SK: { corps: /^\d{10}$/, max: 10 },
};
// Pays dont le corps peut commencer par une lettre (AT : U ; ES : lettre ou chiffre ; IE n'en a pas au premier caractère).
const DEBUT_LETTRE: readonly PaysTva[] = ['AT', 'ES'];

export type MotifSansTva = 'aucune' | 'siret_seul' | 'plusieurs' | 'invalide';
export type ExtractionTva = { ok: true; pays: PaysTva; valeur: string } | { ok: false; motif: MotifSansTva };

// Clé de contrôle française : (12 + 3 × (SIREN mod 97)) mod 97, écrite sur deux chiffres.
export function cleFrancaiseValide(corps: string): boolean {
  if (!/^\d{11}$/.test(corps)) return false;
  const siren = Number(corps.slice(2));
  const cle = (12 + 3 * (siren % 97)) % 97;
  return Number(corps.slice(0, 2)) === cle;
}

// Corps conforme à la forme de son pays (et clé française vérifiée).
export function corpsTvaValide(pays: PaysTva, corps: string): boolean {
  if (!FORMES[pays].corps.test(corps)) return false;
  return pays === 'FR' ? cleFrancaiseValide(corps) : true;
}

const SEPARATEURS = /[ .\-]/;
const PAYS_ALTERNATIVES = CODES_PAYS_TVA.join('|');
// Préfixe de pays en mot entier ; ce qui suit est lu groupe par groupe (séparés par une seule espace, un point ou un tiret).
const PREFIXE = new RegExp(`(?<![A-Z0-9])(${PAYS_ALTERNATIVES})(?=[ .\\-]?[0-9A-Z])`, 'g');

interface Lu { pays: PaysTva; corps: string; debut: number; fin: number }

// Lit le corps après le préfixe : groupes de [0-9A-Z] séparés par un seul séparateur, tant que le corps ne dépasse pas la longueur maximale du pays. Un groupe
// qui ferait dépasser le maximum n'est pas lu (« FR 40 303265045 20073 » : le n° de commande reste dehors).
function lireCorps(t: string, pays: PaysTva, depuis: number): Lu | null {
  const { max } = FORMES[pays];
  let i = depuis;
  if (i < t.length && SEPARATEURS.test(t[i]!)) i += 1;
  let corps = '';
  let fin = i;
  while (i < t.length) {
    let j = i;
    while (j < t.length && /[0-9A-Z+*]/.test(t[j]!)) j += 1;
    const groupe = t.slice(i, j);
    if (groupe === '' || corps.length + groupe.length > max) break;
    corps += groupe;
    fin = j;
    if (j < t.length && SEPARATEURS.test(t[j]!) && j + 1 < t.length && /[0-9A-Z+*]/.test(t[j + 1]!)) i = j + 1;
    else break;
  }
  if (corps === '') return null;
  return { pays, corps, debut: depuis, fin };
}

const chiffresDe = (s: string): number => (s.match(/\d/g) ?? []).length;

// Identifiants de la forme d'un SIREN (9 chiffres) ou d'un SIRET (14 chiffres) : suites de chiffres éventuellement groupés par une espace ou un point, hors
// les zones déjà lues comme n° de TVA. Un n° de commande (#20073) ou un téléphone (10 chiffres) n'en est pas un.
function identifiantsSiren(t: string, exclus: readonly [number, number][]): number {
  const masque = [...t];
  for (const [d, f] of exclus) for (let k = d; k < f; k += 1) masque[k] = '#';
  let n = 0;
  for (const m of masque.join('').matchAll(/\d(?:[ .]?\d)*/g)) {
    const c = m[0].replace(/\D/g, '').length;
    if (c === 9 || c === 14) n += 1;
  }
  return n;
}

function scanner(texte: string): { t: string; lus: Lu[] } {
  const t = texte.normalize('NFKC').toUpperCase().replace(/[\u00A0\u202F\u2009\u2007]/g, ' ');
  const lus: Lu[] = [];
  let reste = 0;
  for (const m of t.matchAll(PREFIXE)) {
    if (m.index < reste) continue;
    const pays = m[1] as PaysTva;
    const l = lireCorps(t, pays, m.index + 2);
    if (l === null) continue;
    // Un corps sans assez de chiffres ou qui commence par une lettre (hors AT, ES) n'est pas un candidat : « de la facture ».
    const debutOk = /^\d/.test(l.corps) || (DEBUT_LETTRE.includes(pays) && /^[A-Z0-9]/.test(l.corps));
    if (!debutOk || chiffresDe(l.corps) < 6) continue;
    lus.push({ ...l, debut: m.index });
    reste = l.fin;
  }
  return { t, lus };
}

export function extraireTva(texte: string): ExtractionTva {
  const { t, lus } = scanner(texte);
  const sirens = identifiantsSiren(t, lus.map((l): [number, number] => [l.debut, l.fin]));
  if (lus.length === 0) return { ok: false, motif: sirens > 0 ? 'siret_seul' : 'aucune' };
  if (sirens > 0) return { ok: false, motif: 'plusieurs' };
  const distincts = new Set(lus.map((l) => `${l.pays}${l.corps}`));
  if (distincts.size > 1) return { ok: false, motif: 'plusieurs' };
  const un = lus[0]!;
  if (!corpsTvaValide(un.pays, un.corps)) return { ok: false, motif: 'invalide' };
  return { ok: true, pays: un.pays, valeur: `${un.pays}${un.corps}` };
}

// Le texte (repassé en majuscules, NFKC) SANS les n° de TVA lus : sert au vocabulaire fermé d'un message « TVA seule » (core/route.ts, T170), qui ne doit pas
// voir la valeur comme des mots ou des nombres inconnus. La valeur n'en sort pas.
export function sansNumeroTva(texte: string): string {
  const { t, lus } = scanner(texte);
  let r = '';
  let i = 0;
  for (const l of lus) {
    r += `${t.slice(i, l.debut)} `;
    i = l.fin;
  }
  return r + t.slice(i);
}

// Valeur d'un attribut `vat_number` déjà présent dans Shopify, ramenée à la forme canonique pour la comparer à la valeur écrite (espaces, points, tirets, casse).
export function tvaCanonique(brute: string): string {
  return brute.normalize('NFKC').toUpperCase().replace(/[\s.\-]/g, '');
}

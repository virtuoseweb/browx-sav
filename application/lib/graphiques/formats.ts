// Formats des graphiques « Mes chiffres » (lot G) : toujours en français, jamais d'espace ordinaire entre un nombre et son unité ni avant « % ».
// Séparateur de milliers et espace avant l'unité : espace fine insécable (U+202F). Signe moins : U+2212. Une valeur absente (`null`) s'écrit « – »
// (tiret demi-cadratin), jamais 0 : un zéro dit « rien vendu », un tiret dit « non lu ».
export const FINE = ' ';
export const INSECABLE = ' ';
export const MOINS = '−';
export const ABSENT = '–';

const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'] as const;
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'] as const;

// Arrondi au plus proche, demi vers l'infini positif en valeur absolue (12,5 donne 13 ; −12,5 donne −13), sans erreur de binaire sur les décimales.
function arrondir(x: number, decimales: number): number {
  const f = 10 ** decimales;
  const r = Math.round(Math.abs(x) * f + 1e-9) / f;
  return x < 0 ? -r : r;
}

function groupes(entier: string): string {
  return entier.replace(/\B(?=(\d{3})+(?!\d))/g, FINE);
}

// Nombre brut (sans unité), décimales fixes, virgule française, milliers groupés, signe moins U+2212 ; « −0 » n'existe pas.
function nombreBrut(x: number, decimales: number): string {
  const r = arrondir(x, decimales);
  const [e, d] = Math.abs(r).toFixed(decimales).split('.');
  const corps = groupes(e!) + (d ? `,${d}` : '');
  return r < 0 ? MOINS + corps : corps;
}

const fini = (n: number | null): n is number => n !== null && Number.isFinite(n);

export function formatNombre(n: number | null, o: { decimales?: number } = {}): string {
  if (!fini(n)) return ABSENT;
  return nombreBrut(n, o.decimales ?? 0);
}

// Montant en centimes. Défaut : à l'euro près (« 12 345 € ») ; `decimales: 2` : « 12 345,67 € » ; `compact` : « 12,3 k€ » dès 1 000 €, « 1,2 M€ » dès un million.
export function formatEuros(centimes: number | null, o: { decimales?: 0 | 2; compact?: boolean } = {}): string {
  if (!fini(centimes)) return ABSENT;
  const euros = centimes / 100;
  if (o.compact) {
    const a = Math.abs(euros);
    if (a >= 1_000_000) return `${nombreBrut(euros / 1_000_000, 1).replace(/,0$/, '')}${FINE}M€`;
    if (a >= 1_000) {
      // 999 950 € arrondit à 1 000,0 k€ : on passe alors en M€ plutôt que d'écrire « 1 000 k€ ».
      const k = arrondir(euros / 1_000, 1);
      if (Math.abs(k) >= 1_000) return `${nombreBrut(euros / 1_000_000, 1).replace(/,0$/, '')}${FINE}M€`;
      return `${nombreBrut(k, 1).replace(/,0$/, '')}${FINE}k€`;
    }
  }
  return `${nombreBrut(euros, o.decimales ?? 0)}${FINE}€`;
}

// Part (0,125 = 12,5 %). `signe` : « + » devant un positif, « − » (U+2212) devant un négatif, rien devant zéro.
export function formatPourcent(part: number | null, o: { signe?: boolean; decimales?: 0 | 1 } = {}): string {
  if (!fini(part)) return ABSENT;
  const d = o.decimales ?? 0;
  const r = arrondir(part * 100, d);
  const corps = nombreBrut(Math.abs(r), d);
  const signe = r < 0 ? MOINS : o.signe && r > 0 ? '+' : '';
  return `${signe}${corps}${FINE}%`;
}

// Durée en minutes : « 4 min », « 2 h 15 », « 3 j 4 h ». Moins d'une minute : « 0 min ». Négatif : refus (« – »).
export function formatDuree(minutes: number | null): string {
  if (!fini(minutes) || minutes < 0) return ABSENT;
  const m = Math.round(minutes);
  if (m < 60) return `${m}${FINE}min`;
  if (m < 1440) {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r === 0 ? `${h}${FINE}h` : `${h}${FINE}h${INSECABLE}${String(r).padStart(2, '0')}`;
  }
  const j = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return h === 0 ? `${j}${FINE}j` : `${j}${FINE}j${INSECABLE}${h}${FINE}h`;
}

// '2026-03' → « mars 2026 » ; court : « mars » (sans année). Une clé mal formée est rendue telle quelle : jamais un mois inventé.
export function libelleMois(cle: string, o: { court?: boolean } = {}): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(cle);
  if (!m) return cle;
  const i = Number(m[2]) - 1;
  return o.court ? MOIS_COURTS[i]! : `${MOIS_LONGS[i]}${INSECABLE}${m[1]}`;
}

export type UniteGraphique = 'euros' | 'nombre' | 'pourcent' | 'minutes';

// Valeur d'une unité de graphique : euros (centimes), nombre, part, minutes. `compact` sert aux graduations, jamais aux étiquettes de valeur.
export function formatUnite(unite: UniteGraphique, v: number | null, compact = false): string {
  switch (unite) {
    case 'euros': return formatEuros(v, { compact });
    case 'nombre': return formatNombre(v);
    case 'pourcent': return formatPourcent(v, { decimales: 0 });
    case 'minutes': return formatDuree(v);
  }
}

// Relecture des sources publiques des valeurs proposées (H12 a, lot V, conception §7) : règle pure. Une valeur du service est relue chaque jour ouvré
// (jobs/valeurs-relecture.ts) ; source changée ou absente, elle est suspendue (plus utilisable, alerte). Une lecture douteuse (réseau, délai, code autre
// que 200 et 404, page sans lang="fr", bloc de politique absent) ne suspend rien et n'avance pas la relecture : la valeur cesse seule d'être utilisable
// au bout de 7 jours (core/valeurs.ts FRAICHEUR_VALEUR_MS). Aucun prix n'est comparé : les montants de l'API Ajax suivent la devise de la visiteuse.
import type { LigneValeur, MotifPeremption, ProduitValeur } from './valeurs.ts';

export const DOMAINE_BOUTIQUE = 'https://browxprofessionnel.com';
export const CHEMIN_POLITIQUE = '/policies/shipping-policy';

// Même normalisation des deux côtés : script et style retirés, balises retirées, entités décodées, casse repliée, espaces réduits.
const ENTITES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ecirc: 'ê' };
export function normaliser(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITES[n.toLowerCase()] ?? m)
    .toLocaleLowerCase('fr-FR')
    .replace(/[\s  ]+/g, ' ')
    .trim();
}

// Bloc de la politique : le seul élément `shopify-policy__body`, jusqu'au pied de page ; null si la page n'est pas en français ou si le bloc manque.
export function blocPolitique(html: string): string | null {
  if (!/<html[^>]*\blang="fr/i.test(html)) return null;
  const i = html.search(/class="[^"]*shopify-policy__body[^"]*"/);
  if (i < 0) return null;
  const debut = html.indexOf('>', i) + 1;
  const fin = html.slice(debut).search(/<\/(?:main|footer)\b|class="[^"]*footer/i);
  return normaliser(fin < 0 ? html.slice(debut) : html.slice(debut, debut + fin));
}

export type Lecture =
  | { sorte: 'produit'; statut: 200; handle: string; texte: string } // texte : title + description, normalisés
  | { sorte: 'politique'; statut: 200; bloc: string | null }
  | { sorte: 'absente'; statut: 404 }
  | { sorte: 'illisible' }; // réseau, délai, budget, autre code, autre domaine
export type Issue = { issue: 'inchangee' } | { issue: 'perimee'; motif: MotifPeremption } | { issue: 'illisible' };

export const handleDeUrl = (url: string): string | null => /^https:\/\/browxprofessionnel\.com\/products\/([a-z0-9-]{1,255})\/?$/.exec(url)?.[1] ?? null;
export const estPolitique = (url: string): boolean => url === `${DOMAINE_BOUTIQUE}${CHEMIN_POLITIQUE}`;
// Clé d'une lecture : `p:<handle>` (fiche produit) ou `politique`.
export type CleLecture = string;
export function lecturesDe(l: Pick<LigneValeur, 'valeur' | 'sources' | 'origine'>): CleLecture[] {
  if (l.origine !== 'delegation') return [];
  const out = new Set<CleLecture>();
  for (const s of l.sources) {
    if (s.type === 'equipe' || s.url === null) continue;
    const h = handleDeUrl(s.url);
    if (h !== null) out.add(`p:${h}`);
    else if (estPolitique(s.url)) out.add('politique');
    else out.add(`inconnue:${s.url}`);
  }
  if (Array.isArray(l.valeur)) for (const p of l.valeur) if (typeof p === 'object') out.add(`p:${(p as ProduitValeur).handle}`);
  return [...out];
}

// Jugement d'une valeur sur ses lectures : toute lecture illisible rend la valeur illisible (rien n'est suspendu) ; puis une fiche absente
// (source_absente), un handle rendu différent ou un extrait introuvable (source_changee) ; sinon inchangée.
export function juger(l: Pick<LigneValeur, 'valeur' | 'sources' | 'origine'>, lectures: ReadonlyMap<CleLecture, Lecture>): Issue {
  const cles = lecturesDe(l);
  if (cles.length === 0) return { issue: 'illisible' };
  const lues = cles.map((c) => [c, lectures.get(c) ?? { sorte: 'illisible' as const }] as const);
  if (lues.some(([c, x]) => c.startsWith('inconnue:') || x.sorte === 'illisible' || (x.sorte === 'politique' && x.bloc === null))) return { issue: 'illisible' };
  if (lues.some(([, x]) => x.sorte === 'absente')) return { issue: 'perimee', motif: 'source_absente' };
  if (lues.some(([c, x]) => x.sorte === 'produit' && x.handle !== c.slice(2))) return { issue: 'perimee', motif: 'source_changee' };
  for (const s of l.sources) {
    if (s.type === 'equipe' || s.url === null || s.extrait === null) continue;
    const h = handleDeUrl(s.url);
    const x = lectures.get(h !== null ? `p:${h}` : 'politique');
    const lieu = x?.sorte === 'produit' ? x.texte : x?.sorte === 'politique' ? x.bloc ?? '' : '';
    if (!lieu.includes(normaliser(s.extrait))) return { issue: 'perimee', motif: 'source_changee' };
  }
  return { issue: 'inchangee' };
}

// Garde de masse : plus de la moitié des valeurs relues jugées périmées dans une même exécution = exécution illisible (une machine hors de France peut
// recevoir une autre langue ou une page de contrôle), rien n'est suspendu.
export const masseIllisible = (perimees: number, relues: number): boolean => relues > 0 && perimees * 2 > relues;

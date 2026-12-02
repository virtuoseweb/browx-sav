// Suivi Colis Privé par sa page publique (SUIVI-COLIS-1202, décision 46 de Simon du 2026-12-02) : la page que la cliente ouvre en cliquant le lien de
// suivi donné par Futurlog, `detailColis.aspx?numColis=<n°>` (réponse 200, HTML, sondée le 2026-12-02 sur 60 colis). Lecture seule, sans jeton ni cookie,
// une seule tentative, délai maximal, agent utilisateur ordinaire. Aucune protection n'est contournée : une réponse autre que 200 (ou une redirection
// hors du domaine) est une panne comptée, jamais réessayée. Rien n'est gardé hors de l'étape et de la date de chaque ligne (ni phrase, ni ville, ni
// nom de signataire). `fetchImpl` est injectable : aucun test n'appelle le réseau.
import { etapeColisPrive } from '../core/suivi-transporteur.ts';
import type { EvenementSuivi } from '../core/suivi-transporteur.ts';

export const ORIGINE_COLIS_PRIVE = 'https://colisprive.com';
export const CHEMIN_DETAIL_COLIS = '/moncolis/pages/detailColis.aspx';
export const DELAI_COLIS_PRIVE_MS = 8_000;
const TAILLE_MAX = 2_000_000; // une page plus grosse n'est pas lue (illisible)
// Agent utilisateur ordinaire : celui d'un navigateur, comme le clic de la cliente.
const ENTETES = {
  'Accept-Language': 'fr-FR,fr;q=0.9',
  Accept: 'text/html,application/xhtml+xml',
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
};

// N° de suivi Colis Privé : lettres et chiffres seulement (forme stricte avant toute URL).
export const NUMERO_COLIS_PRIVE = /^[A-Za-z0-9]{8,30}$/;

export type IssueColisPrive = 'numero_invalide' | 'delai' | 'reseau' | 'http' | 'illisible' | 'sans_ligne';
export type LectureColisPrive = { issue: 'lu'; evenements: EvenementSuivi[] } | { issue: IssueColisPrive };

// lien : lien de suivi donné par Futurlog pour ce colis. Mesuré le 2026-12-02 : son paramètre numColis porte le n° suivi de chiffres en plus, et la page
// ne répond qu'avec cette valeur entière (le n° seul renvoie à l'accueil). Il sert le temps de la requête, il n'est ni gardé ni journalisé.
export interface OptionsColisPrive { lien?: string | null; fetchImpl?: typeof fetch; delaiMs?: number; signal?: AbortSignal; origine?: string }

export function urlDetailColis(numero: string, origine = ORIGINE_COLIS_PRIVE): string | null {
  return NUMERO_COLIS_PRIVE.test(numero) ? `${origine}${CHEMIN_DETAIL_COLIS}?numColis=${encodeURIComponent(numero)}` : null;
}

const ENTITES: Readonly<Record<string, string>> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', acirc: 'â',
  ccedil: 'ç', icirc: 'î', iuml: 'ï', ocirc: 'ô', ugrave: 'ù', ucirc: 'û', rsquo: '’', lsquo: '‘', Eacute: 'É',
};
function texteDeCellule(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
      }
      return ENTITES[e] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

// Tableau `tableHistoriqueColis` : lignes `bandeauText`, cellule `th-date` (JJ/MM/AAAA) puis `th-statut` (phrase), la plus récente en premier. Ordre de
// la page gardé tel quel. Aucun tableau : illisible (forme changée). Tableau sans ligne : sans_ligne (6 pages sur 60 au relevé). Une ligne sans date
// lisible rend toute la page illisible (jamais une étape mal datée).
export function lireHistoriqueColisPrive(html: string): LectureColisPrive {
  const debut = html.search(/<table[^>]*class="[^"]*\btableHistoriqueColis\b[^"]*"/i);
  if (debut < 0) return { issue: 'illisible' };
  const fin = html.indexOf('</table>', debut);
  if (fin < 0) return { issue: 'illisible' };
  const table = html.slice(debut, fin);
  const evenements: EvenementSuivi[] = [];
  for (const ligne of table.matchAll(/<tr[^>]*class="[^"]*\bbandeauText\b[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const corps = ligne[1]!;
    const date = /<td[^>]*headers="th-date"[^>]*>([\s\S]*?)<\/td>/i.exec(corps);
    const statut = /<td[^>]*headers="th-statut"[^>]*>([\s\S]*?)<\/td>/i.exec(corps);
    const m = date === null ? null : /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texteDeCellule(date[1]!));
    if (m === null || statut === null) return { issue: 'illisible' };
    const [j, mo, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const d = new Date(Date.UTC(a, mo - 1, j));
    if (d.getUTCFullYear() !== a || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== j) return { issue: 'illisible' };
    evenements.push({ etape: etapeColisPrive(texteDeCellule(statut[1]!)), le: `${m[3]}-${m[2]}-${m[1]}` });
  }
  return evenements.length === 0 ? { issue: 'sans_ligne' } : { issue: 'lu', evenements };
}

// Une lecture : une seule tentative, bornée par le délai (et le signal de l'appelant). Toute erreur devient une issue, jamais une exception.
// Lien de suivi accepté : https, colisprive.com (avec ou sans www), le chemin de la page, le seul paramètre numColis, qui commence par le n° du colis.
// L'adresse appelée est reconstruite depuis ces morceaux validés : rien d'autre du lien ne part.
export function urlDepuisLien(numero: string, lien: string | null | undefined, origine = ORIGINE_COLIS_PRIVE): string | null {
  if (lien == null || !NUMERO_COLIS_PRIVE.test(numero)) return null;
  let u: URL;
  try { u = new URL(lien.trim()); } catch { return null; }
  const cles = [...u.searchParams.keys()];
  const valeur = u.searchParams.get('numColis') ?? '';
  if (u.protocol !== 'https:' || u.hostname.replace(/^www\./, '') !== 'colisprive.com' || u.pathname !== CHEMIN_DETAIL_COLIS) return null;
  if (cles.length !== 1 || cles[0] !== 'numColis' || !/^[A-Za-z0-9]{8,40}$/.test(valeur) || !valeur.startsWith(numero)) return null;
  return `${origine}${CHEMIN_DETAIL_COLIS}?numColis=${valeur}`;
}

const sansWww = (h: string): string => h.replace(/^www\./, '');
const memeSite = (a: URL, b: URL): boolean => a.protocol === b.protocol && a.port === b.port && sansWww(a.hostname) === sansWww(b.hostname);

export async function lireSuiviColisPrive(numero: string, o: OptionsColisPrive = {}): Promise<LectureColisPrive> {
  const origine = o.origine ?? ORIGINE_COLIS_PRIVE;
  const url = urlDepuisLien(numero, o.lien, origine) ?? urlDetailColis(numero, origine);
  if (url === null) return { issue: 'numero_invalide' };
  const delai = AbortSignal.timeout(o.delaiMs ?? DELAI_COLIS_PRIVE_MS);
  const signal = o.signal ? AbortSignal.any([delai, o.signal]) : delai;
  let reponse: Response;
  try {
    reponse = await (o.fetchImpl ?? fetch)(url, { method: 'GET', headers: ENTETES, redirect: 'follow', signal });
  } catch {
    return { issue: signal.aborted ? 'delai' : 'reseau' };
  }
  try {
    // La page redirige de colisprive.com vers www.colisprive.com (mesuré le 2026-12-02) : les deux hôtes sont le même site, tout autre hôte est refusé.
    if (reponse.url !== '' && !memeSite(new URL(reponse.url), new URL(origine))) return { issue: 'http' };
    if (reponse.status !== 200) return { issue: 'http' };
    const html = await reponse.text();
    if (html.length > TAILLE_MAX) return { issue: 'illisible' };
    return lireHistoriqueColisPrive(html);
  } catch {
    return { issue: signal.aborted ? 'delai' : 'reseau' };
  }
}

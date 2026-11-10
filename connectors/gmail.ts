// Connecteur Gmail en lecture seule : aucune méthode d'écriture, aucune dépendance.
// Les pièces jointes sont détectées dans l'arbre MIME mais jamais téléchargées.

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export const reessais = { max: 6, attenteBaseMs: 500 };

export class ErreurGmail extends Error {
  statut: number;
  code: string; // code court sûr (/^[A-Za-z_]{1,40}$/), jamais de texte libre de Google
  constructor(statut: number, message: string, code = 'inconnue') {
    super(message);
    this.statut = statut;
    this.code = code;
  }
}

export interface AdresseMail {
  nom: string;
  adresse: string; // en minuscules
}

export interface MessageGmail {
  id: string;
  labelIds: string[];
  date: number; // internalDate en millisecondes
  entetes: Record<string, string>; // clés en minuscules, liste blanche
  de: AdresseMail;
  repondreA: AdresseMail | null;
  a: AdresseMail[];
  objet: string;
  texte: string; // corps brut en mémoire seulement (text/plain, sinon text/html converti, blocs masqués retirés)
  // Texte des blocs masqués du HTML quand il n'y a pas de text/plain (separerMasque) ; '' sinon. Optionnel : les fixtures
  // antérieures n'en ont pas.
  texteMasque?: string;
  piecesJointes: boolean;
}

export interface FilGmail {
  id: string;
  messages: MessageGmail[];
}

const ENTETES_UTILES = new Set([
  'from', 'to', 'cc', 'reply-to', 'subject', 'date', 'message-id', 'auto-submitted', 'x-autoreply', 'x-autorespond',
  'precedence', 'list-unsubscribe', 'return-path', 'bcc',
]);

const attendre = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const CODE_SUR = /^[A-Za-z_]{1,40}$/;
const LIMITE_DE_DEBIT = /rate.?limit|RESOURCE_EXHAUSTED|concurrent/i;

// Raisons annoncées par Google, quel que soit l'endroit : error.errors[].reason, error.status, error.details[].reason.
function raisonsErreur(corps: unknown): string[] {
  const e = (corps as { error?: unknown } | null)?.error;
  if (typeof e === 'string') return [e];
  const err = e as { errors?: unknown; status?: unknown; details?: unknown } | undefined | null;
  const raisons: unknown[] = [];
  if (Array.isArray(err?.errors)) for (const x of err.errors) raisons.push((x as { reason?: unknown } | null)?.reason);
  raisons.push(err?.status);
  if (Array.isArray(err?.details)) for (const x of err.details) raisons.push((x as { reason?: unknown } | null)?.reason);
  return raisons.filter((r): r is string => typeof r === 'string');
}

const estLimiteDeDebit = (corps: unknown): boolean => raisonsErreur(corps).some((r) => LIMITE_DE_DEBIT.test(r));

// Code court sûr : la raison de limite de débit si elle existe, sinon la première raison sûre.
export function codeErreur(corps: unknown): string {
  const sures = raisonsErreur(corps).filter((r) => CODE_SUR.test(r));
  return sures.find((r) => LIMITE_DE_DEBIT.test(r)) ?? sures[0] ?? 'inconnue';
}

export const ATTENTE_MAX_MS = 60_000;

// Retry-After : secondes ou date HTTP, borné à 60 s ; null si absent ou illisible (temporisation exponentielle).
export function delaiRetryAfter(valeur: string | null, maintenant: number = Date.now()): number | null {
  if (valeur === null || valeur.trim() === '') return null;
  const secondes = Number(valeur);
  let ms: number;
  if (Number.isFinite(secondes)) ms = secondes * 1000;
  else {
    const date = Date.parse(valeur);
    if (Number.isNaN(date)) return null;
    ms = date - maintenant;
  }
  return ms > 0 ? Math.min(ms, ATTENTE_MAX_MS) : null;
}

// GET seulement, avec attente et réessais sur 429, 5xx et limites de débit 403.
async function lire(url: string, token: string): Promise<unknown> {
  for (let tentative = 0; ; tentative++) {
    let res: Response | null = null;
    try {
      res = await fetch(url, { method: 'GET', headers: { authorization: `Bearer ${token}` } });
    } catch {
      if (tentative >= reessais.max) throw new ErreurGmail(0, 'réseau indisponible', 'reseau');
    }
    if (res) {
      if (res.ok) return res.json();
      let retenter = res.status === 429 || res.status >= 500;
      if (res.status === 403) retenter = estLimiteDeDebit(await res.clone().json().catch(() => null));
      if (!retenter || tentative >= reessais.max) {
        const code = codeErreur(await res.json().catch(() => null));
        throw new ErreurGmail(res.status, `Gmail HTTP ${res.status} (${code})`, code);
      }
      const apres = delaiRetryAfter(res.headers.get('retry-after'));
      if (apres !== null) {
        await attendre(apres);
        continue;
      }
    }
    await attendre(reessais.attenteBaseMs * 2 ** tentative + Math.floor(Math.random() * 100));
  }
}

export async function accessToken(refreshToken: string, clientId: string, clientSecret: string): Promise<string> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token',
    }),
  });
  const corps = (await res.json().catch(() => null)) as { access_token?: unknown } | null;
  if (!res.ok || typeof corps?.access_token !== 'string') {
    const code = codeErreur(corps);
    throw new ErreurGmail(res.status, `Échange du jeton refusé (HTTP ${res.status}, ${code})`, code);
  }
  return corps.access_token;
}

export async function listThreadIds(token: string, query: string): Promise<string[]> {
  const ids: string[] = [];
  let page: string | undefined;
  do {
    const params = new URLSearchParams({ q: query, maxResults: '500' });
    if (page) params.set('pageToken', page);
    const corps = (await lire(`${API}/threads?${params}`, token)) as {
      threads?: Array<{ id: string }>;
      nextPageToken?: string;
    };
    for (const t of corps.threads ?? []) ids.push(t.id);
    page = corps.nextPageToken;
  } while (page);
  return ids;
}

// Libellés utilisateur seulement : id vers nom.
export async function listLabels(token: string): Promise<Map<string, string>> {
  const corps = (await lire(`${API}/labels`, token)) as { labels?: Array<{ id: string; name: string; type?: string }> };
  return new Map((corps.labels ?? []).filter((l) => l.type === 'user').map((l) => [l.id, l.name]));
}

export async function getThread(token: string, id: string): Promise<FilGmail> {
  const brut = await lire(`${API}/threads/${encodeURIComponent(id)}?format=full`, token);
  return decoderFil(brut as BrutFil);
}

// ---------- décodage ----------

interface BrutPartie {
  mimeType?: string;
  filename?: string;
  headers?: Array<{ name: string; value: string }>;
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: BrutPartie[];
}
interface BrutMessage {
  id: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: BrutPartie;
}
interface BrutFil {
  id: string;
  messages?: BrutMessage[];
}

function enteteDePartie(p: BrutPartie, nom: string): string {
  return p.headers?.find((h) => h.name.toLowerCase() === nom)?.value ?? '';
}

function decoderOctets(donnees: string, contentType: string): string {
  const octets = Buffer.from(donnees, 'base64url');
  const charset = /charset="?([\w:.\-]+)"?/i.exec(contentType)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(octets);
  } catch {
    return octets.toString('utf8');
  }
}

const ENTITES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', euro: '€' };

export function htmlVersTexte(html: string): string {
  let t = html.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ');
  let avant: string;
  do {
    avant = t;
    t = t.replace(/<blockquote[\s\S]*?<\/blockquote>/gi, '\n');
  } while (t !== avant);
  t = t
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h[1-6]|table|ul|ol)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, '\t')
    .replace(/<\/(span|a|b|i|u|em|strong|font|small|label|code|sub|sup)>/gi, ' ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITES[n.toLowerCase()] ?? m);
  return t
    .replace(/ /g, ' ')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// R2.1 : blocs que le destinataire ne voit pas. Commentaires (hors commentaires conditionnels Outlook, qu'Outlook affiche ;
// fin « --> » ou « --!> », à défaut la fin du texte) et éléments masqués, contenu imbriqué compris jusqu'à leur balise
// fermante (à défaut, jusqu'à la fin ; les balises sont comptées hors commentaires et hors valeurs d'attribut, « /> »
// ne ferme que les éléments vides). Les attributs sont lus un par un, comme un navigateur (nom exact, premier doublon
// gagnant, valeurs entre guillemets jamais fouillées) : un « style= » dans la valeur d'un autre attribut n'est pas un
// style. Une balise jamais terminée (guillemet ouvert) avale le reste du texte : il va au masque. La valeur style est
// lue après décodage des entités HTML, retrait des commentaires CSS et décodage des échappements CSS. Masque complet :
// display:none, color:transparent, opacity nulle, height, max-height, width ou max-width nulle avec overflow:hidden,
// attribut hidden, éléments template et title. Masque séparable : taille de police nulle (font-size ou raccourci font,
// mise en page hybride des e-mails) et visibility:hidden ou collapse ; les descendants qui rétablissent tout (taille
// absolue non nulle : px, pt, rem ou mot-clé ; visibility:visible) et ont du texte restent visibles, le reste du texte
// est masqué (une taille relative, em ou %, reste nulle). Un bloc <style> dont une règle masque (mêmes tests, règle par
// règle) masque un texte qu'on ne sait pas attribuer : un marqueur entre dans le masque (lecture prudente, texte_masque).
// script, style et head sont ensuite retirés. Un bloc sans texte une fois converti (aperçu vide, espacement) ne compte
// pas. Non lus : couleur du fond ou proche de celle du fond, position hors écran, transform, clip, taille de 1px.
const ZERO = String.raw`0*\.?0+`;
const FIN_DECL = String.raw`\s*(?:!important\s*)?(?:[;}]|$)`;
const CACHE = /display\s*:\s*none/i;
const INVISIBLE = /visibility\s*:\s*(?:hidden|collapse)/i;
// font-size nulle, ou taille nulle dans le raccourci font (« font:0/0 a », « font:bold 0px Arial »).
const TAILLE_NULLE = new RegExp(
  String.raw`font-size\s*:\s*${ZERO}[a-z%]*${FIN_DECL}|(?:^|[;\s{])font\s*:[^;}]*?(?<![\w.\/#%-])${ZERO}[a-z%]*(?=\s*\/|\s)`, 'i');
const TAILLE_RENDUE = /font-size\s*:\s*(?:(?=[\d.]*[1-9])(?:\d+\.?\d*|\.\d+)(?:px|pt|rem)\b|(?:x{1,2}-)?small\b|medium\b|(?:x{1,3}-)?large\b)/i;
const VISIBLE_RENDU = /visibility\s*:\s*visible/i;
// Noms de propriété ancrés : ni background-color ni line-height, min-height, min-width ou border-width.
const TRANSPARENT = /(?:^|[;\s{])color\s*:\s*transparent\b/i;
const OPACITE_NULLE = new RegExp(String.raw`(?:^|[;\s{])opacity\s*:\s*${ZERO}%?${FIN_DECL}`, 'i');
const DIMENSION_NULLE = new RegExp(String.raw`(?:^|[;\s{])(?:max-)?(?:height|width)\s*:\s*${ZERO}[a-z%]*${FIN_DECL}`, 'i');
const DEBORDE_CACHE = /(?:^|[;\s{])overflow(?:-[xy])?\s*:\s*(?:hidden|clip)\b/i;
const BLOC_STYLE = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
const MARQUEUR_STYLE = 'règle de style masquante';
const VIDES = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'wbr', 'col', 'area', 'source', 'base', 'embed', 'param', 'track']);
const MASQUES_PAR_NATURE = new Set(['template', 'title']);
// Masques séparables : ce qui les déclenche, ce qui les lève chez un descendant.
const SEPARABLES = [{ detecte: TAILLE_NULLE, retablit: TAILLE_RENDUE }, { detecte: INVISIBLE, retablit: VISIBLE_RENDU }];
type Separable = (typeof SEPARABLES)[number];

// Entités qu'un navigateur décode dans une valeur d'attribut et qui forment de l'ASCII utile au CSS (noms sensibles à la casse).
const ENTITES_ATTRIBUT: Record<string, string> = {
  colon: ':', semi: ';', excl: '!', num: '#', percnt: '%', lpar: '(', rpar: ')', ast: '*', midast: '*', plus: '+', comma: ',',
  period: '.', sol: '/', bsol: '\\', equals: '=', quest: '?', commat: '@', lowbar: '_', UnderBar: '_', Tab: '\t', NewLine: '\n',
  quot: '"', QUOT: '"', apos: "'", amp: '&', AMP: '&', lt: '<', LT: '<', gt: '>', GT: '>', lsqb: '[', lbrack: '[', rsqb: ']',
  rbrack: ']', lcub: '{', lbrace: '{', rcub: '}', rbrace: '}', verbar: '|', vert: '|', VerticalLine: '|', grave: '`', Hat: '^',
  dollar: '$',
};
const point = (n: number): string => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
const decoderEntitesAttribut = (v: string): string =>
  v
    .replace(/&#x([0-9a-f]+);?/gi, (_m, h: string) => point(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_m, d: string) => point(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITES_ATTRIBUT[n] ?? m);
// Commentaires CSS retirés (séparateurs de jetons ; non fermé : jusqu'à la fin), puis échappements CSS décodés.
const normaliserCss = (css: string): string =>
  css
    .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, ' ')
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_m, h: string) => point(parseInt(h, 16)))
    .replace(/\\([^\n0-9a-f])/gi, '$1');
const masqueParStyle = (s: string): boolean =>
  CACHE.test(s) || TRANSPARENT.test(s) || OPACITE_NULLE.test(s) || (DIMENSION_NULLE.test(s) && DEBORDE_CACHE.test(s));

interface Ouvrante {
  nom: string;
  index: number;
  balise: string; // balise ouvrante entière (non terminée : tout le reste du texte)
  attributs: Map<string, string>; // noms en minuscules ; attribut booléen = ''
  nonTerminee: boolean; // court jusqu'à la fin du texte (guillemet ouvert) : un navigateur avale tout le reste
}

const NOM_BALISE = /<([a-z][a-z0-9]*)\b/iy;
const FERMANTE = /<\/([a-z][a-z0-9]*)\b[^>]*>?/iy;
const BLANCS = /[\s/]*/y;
const ATTRIBUT = /([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"?|'([^']*)'?|([^\s>]*)))?/y;
const FIN_COMMENTAIRE = /--!?>/g;

// Balise ouvrante de nom n en t[debut], lue attribut par attribut.
function lireOuvrante(t: string, debut: number, n: RegExpExecArray): Ouvrante {
  const attributs = new Map<string, string>();
  const nom = n[1]!.toLowerCase();
  let i = debut + n[0].length;
  for (;;) {
    BLANCS.lastIndex = i;
    i += BLANCS.exec(t)![0].length;
    if (i >= t.length) return { nom, index: debut, balise: t.slice(debut), attributs, nonTerminee: true };
    if (t[i] === '>') return { nom, index: debut, balise: t.slice(debut, i + 1), attributs, nonTerminee: false };
    ATTRIBUT.lastIndex = i;
    const a = ATTRIBUT.exec(t)!;
    const cle = a[1]!.toLowerCase();
    if (!attributs.has(cle)) attributs.set(cle, a[2] ?? a[3] ?? a[4] ?? '');
    i += a[0].length;
  }
}

// Fin d'un commentaire ouvert en t[i] (« <!-- ») : « <!--> », « <!---> », « --> » ou « --!> » ; à défaut, la fin du texte.
function finCommentaire(t: string, i: number): number {
  if (t.startsWith('<!-->', i)) return i + 5;
  if (t.startsWith('<!--->', i)) return i + 6;
  FIN_COMMENTAIRE.lastIndex = i + 4;
  const f = FIN_COMMENTAIRE.exec(t);
  return f ? f.index + f[0].length : t.length;
}

// Prochaine balise ouvrante à partir de depuis, balise par balise (jamais dans une valeur d'attribut).
function prochaine(t: string, depuis: number): Ouvrante | null {
  for (let i = t.indexOf('<', depuis); i !== -1; i = t.indexOf('<', i + 1)) {
    NOM_BALISE.lastIndex = i;
    const n = NOM_BALISE.exec(t);
    if (n) return lireOuvrante(t, i, n);
  }
  return null;
}

const styleDe = (o: Ouvrante): string => normaliserCss(decoderEntitesAttribut(o.attributs.get('style') ?? ''));
function masqueComplet(o: Ouvrante): boolean {
  return o.attributs.has('hidden') || MASQUES_PAR_NATURE.has(o.nom) || masqueParStyle(styleDe(o));
}
const separables = (o: Ouvrante): Separable[] => SEPARABLES.filter((m) => m.detecte.test(styleDe(o)));

// Contenu d'un élément ouvert par o jusqu'à sa balise fermante de même nom ; à défaut, jusqu'à la fin. Lecture balise par
// balise : commentaires sautés, balises lues attribut par attribut (une fermante dans une valeur ne compte pas).
function etendue(t: string, o: Ouvrante): { apres: number; fin: number; finBalise: number } {
  const apres = o.index + o.balise.length;
  if (VIDES.has(o.nom)) return { apres, fin: apres, finBalise: apres };
  let profondeur = 1;
  for (let i = t.indexOf('<', apres); i !== -1; ) {
    if (t.startsWith('<!--', i)) {
      i = t.indexOf('<', finCommentaire(t, i));
      continue;
    }
    FERMANTE.lastIndex = i;
    const f = FERMANTE.exec(t);
    if (f) {
      if (f[1]!.toLowerCase() === o.nom && --profondeur === 0) return { apres, fin: i, finBalise: i + f[0].length };
      i = t.indexOf('<', i + f[0].length);
      continue;
    }
    NOM_BALISE.lastIndex = i;
    const n = NOM_BALISE.exec(t);
    if (!n) {
      i = t.indexOf('<', i + 1);
      continue;
    }
    const b = lireOuvrante(t, i, n);
    if (b.nonTerminee) break;
    if (b.nom === o.nom) profondeur++;
    i = t.indexOf('<', i + b.balise.length);
  }
  return { apres, fin: t.length, finBalise: t.length };
}

// Conteneur à masque séparable (actifs) : descendants gardés tels quels, ceux qui lèvent tous les actifs et ont du texte
// (visibles), ceux à masque complet, et ceux à masque séparable propre qui lèvent tous les actifs (traités ensuite par la
// boucle) ; un descendant à masque séparable qui n'en lève qu'une partie reste masqué en entier (lecture prudente). Le
// reste est le texte direct, masqué (une balise non terminée y verse tout le reste).
function separer(contenu: string, actifs: Separable[]): { direct: string; gardes: string[] } {
  const gardes: string[] = [];
  let direct = '';
  let curseur = 0;
  for (let o = prochaine(contenu, 0); o && !o.nonTerminee; o = prochaine(contenu, curseur)) {
    const apres = o.index + o.balise.length;
    const style = styleDe(o);
    const complet = masqueComplet(o);
    const leve = actifs.every((m) => m.retablit.test(style));
    const propres = separables(o).length > 0;
    // etendue seulement quand il le faut : elle parcourt jusqu'à la fermante (quadratique sur des balises non fermées).
    const e = complet || propres || leve ? etendue(contenu, o) : null;
    const garde = complet || (e !== null && leve && (propres || htmlVersTexte(contenu.slice(e.apres, e.fin)) !== ''));
    if (e === null || (!garde && !propres)) {
      direct += contenu.slice(curseur, apres);
      curseur = apres;
      continue;
    }
    direct += `${contenu.slice(curseur, o.index)} `;
    if (garde) gardes.push(contenu.slice(o.index, e.finBalise));
    else direct += `${contenu.slice(o.index, e.finBalise)} `;
    curseur = e.finBalise;
  }
  return { direct: direct + contenu.slice(curseur), gardes };
}

// Règle de style masquante dans une feuille : chaque segment entre accolades (corps de règle, @media compris) est lu seul.
const feuilleMasquante = (css: string): boolean =>
  normaliserCss(css).split(/[{}]/).some((r) => masqueParStyle(r) || SEPARABLES.some((m) => m.detecte.test(r)));

export function separerMasque(html: string): { visible: string; masque: string } {
  const masques: string[] = [];
  for (const b of html.matchAll(BLOC_STYLE)) {
    if (feuilleMasquante(b[1]!)) {
      masques.push(MARQUEUR_STYLE);
      break;
    }
  }
  let t = html.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ');
  t = t.replace(/<!--(?!\[if|>|->|<!\[endif)([\s\S]*?)(?:--!?>|$)/g, (_m, c: string) => (masques.push(c), ' '));
  for (let o = prochaine(t, 0); o; ) {
    const debut = o.index;
    if (o.nonTerminee) {
      masques.push(t.slice(debut));
      t = t.slice(0, debut);
      break;
    }
    const actifs = separables(o);
    if (!masqueComplet(o) && actifs.length === 0) {
      o = prochaine(t, debut + o.balise.length);
      continue;
    }
    const { apres, fin, finBalise } = etendue(t, o);
    if (masqueComplet(o)) {
      masques.push(t.slice(apres, fin));
      t = `${t.slice(0, debut)} ${t.slice(finBalise)}`;
      o = prochaine(t, debut);
      continue;
    }
    const { direct, gardes } = separer(t.slice(apres, fin), actifs);
    if (htmlVersTexte(direct) === '') {
      o = prochaine(t, apres); // rien de masqué en propre (mise en page hybride) : les descendants restent cherchés
      continue;
    }
    masques.push(direct);
    t = `${t.slice(0, debut)} ${gardes.join(' ')} ${t.slice(finBalise)}`;
    o = prochaine(t, debut);
  }
  return { visible: htmlVersTexte(t), masque: masques.map(htmlVersTexte).filter((x) => x !== '').join('\n') };
}

interface Collecte {
  plain: string[];
  html: string[];
  pieces: boolean;
}

function parcourir(p: BrutPartie, c: Collecte): void {
  const mime = (p.mimeType ?? '').toLowerCase();
  // E-mail joint ou pièce déclarée en attachment : jamais lu, même sans nom de fichier.
  if (mime === 'message/rfc822' || /^\s*attachment/i.test(enteteDePartie(p, 'content-disposition'))) {
    c.pieces = true;
    return;
  }
  if (p.filename) {
    const enLigne = /inline/i.test(enteteDePartie(p, 'content-disposition')) && mime.startsWith('image/');
    if (!enLigne) c.pieces = true;
    return;
  }
  if (p.parts?.length) {
    for (const sous of p.parts) parcourir(sous, c);
    return;
  }
  const type = enteteDePartie(p, 'content-type') || mime;
  if (mime === 'text/plain' && p.body?.data) c.plain.push(decoderOctets(p.body.data, type));
  else if (mime === 'text/html' && p.body?.data) c.html.push(decoderOctets(p.body.data, type));
  else if (p.body?.attachmentId && !mime.startsWith('text/')) c.pieces = true;
}

export function decoderMotsEncodes(valeur: string): string {
  return valeur
    .replace(/(\?=)\s+(=\?)/g, '$1$2')
    .replace(/=\?([^?\s]+)\?([bBqQ])\?([^?]*)\?=/g, (m, charset: string, enc: string, texte: string) => {
      try {
        const octets =
          enc.toLowerCase() === 'b'
            ? Buffer.from(texte, 'base64')
            : Buffer.from(texte.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (_x, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1');
        return new TextDecoder(charset).decode(octets);
      } catch {
        return m;
      }
    });
}

function decouperAdresses(valeur: string): string[] {
  const morceaux: string[] = [];
  let courant = '';
  let guillemets = false;
  let chevrons = false;
  for (const c of valeur) {
    if (c === '"') guillemets = !guillemets;
    else if (!guillemets && c === '<') chevrons = true;
    else if (!guillemets && c === '>') chevrons = false;
    if (c === ',' && !guillemets && !chevrons) {
      morceaux.push(courant);
      courant = '';
    } else courant += c;
  }
  morceaux.push(courant);
  return morceaux.map((m) => m.trim()).filter(Boolean);
}

export function analyserAdresse(valeur: string): AdresseMail {
  const v = decoderMotsEncodes(valeur).trim();
  const chevrons = /^(.*)<([^<>]+)>\s*$/.exec(v);
  if (chevrons) {
    return { nom: chevrons[1].trim().replace(/^"|"$/g, '').replace(/\\"/g, '"').trim(), adresse: chevrons[2].trim().toLowerCase() };
  }
  return { nom: '', adresse: v.replace(/^"|"$/g, '').toLowerCase() };
}

export const analyserAdresses = (valeur: string): AdresseMail[] => decouperAdresses(valeur).map(analyserAdresse);

export function decoderMessage(brut: BrutMessage): MessageGmail {
  const payload = brut.payload ?? {};
  const entetes: Record<string, string> = {};
  for (const h of payload.headers ?? []) {
    const cle = h.name.toLowerCase();
    if (ENTETES_UTILES.has(cle) && !(cle in entetes)) entetes[cle] = h.value;
  }
  const c: Collecte = { plain: [], html: [], pieces: false };
  parcourir(payload, c);
  const plain = c.plain.join('\n').trim();
  const html = plain ? null : separerMasque(c.html.join('\n'));
  return {
    id: brut.id,
    labelIds: brut.labelIds ?? [],
    date: Number(brut.internalDate ?? 0),
    entetes,
    de: analyserAdresse(entetes.from ?? ''),
    repondreA: entetes['reply-to'] ? analyserAdresse(entetes['reply-to']) : null,
    a: entetes.to ? analyserAdresses(entetes.to) : [],
    objet: decoderMotsEncodes(entetes.subject ?? ''),
    texte: html === null ? plain : html.visible,
    texteMasque: html === null ? '' : html.masque,
    piecesJointes: c.pieces,
  };
}

export function decoderFil(brut: BrutFil): FilGmail {
  const messages = (brut.messages ?? []).map(decoderMessage).sort((a, b) => a.date - b.date);
  return { id: brut.id, messages };
}

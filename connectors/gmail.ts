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
  'precedence', 'list-unsubscribe', 'return-path',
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

// R2.1 : blocs que le destinataire ne voit pas. Commentaires (hors commentaires conditionnels Outlook, qu'Outlook affiche)
// et éléments au style display:none, visibility:hidden ou font-size:0, contenu imbriqué compris jusqu'à leur balise fermante
// (à défaut, jusqu'à la fin). script, style et head sont retirés d'abord (CSS commentée). Un bloc sans texte une fois
// converti (aperçu vide, espacement) ne compte pas. Un conteneur à font-size:0 dont un descendant remet une taille (mise en
// page hybride des e-mails), ou à visibility:hidden dont un descendant redevient visible, n'est pas masqué.
// Non lus : opacity, couleur du fond, hauteur nulle, attribut hidden.
const CACHE = /display\s*:\s*none/i;
const INVISIBLE = /visibility\s*:\s*hidden/i;
const TAILLE_NULLE = /font-size\s*:\s*0+(?:\.0*)?[a-z%]*\s*(?:!important\s*)?(?:;|$)/i;
const TAILLE_RENDUE = /font-size\s*:\s*0*(?:[1-9]|\.0*[1-9])/i;
const VISIBLE_RENDU = /visibility\s*:\s*visible/i;
const STYLE_MASQUE = new RegExp([CACHE, INVISIBLE, TAILLE_NULLE].map((r) => r.source).join('|'), 'i');
const OUVRANTE_MASQUEE = /<([a-z][a-z0-9]*)\b[^>]*?\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi;
const VIDES = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'wbr', 'col', 'area', 'source']);

export function separerMasque(html: string): { visible: string; masque: string } {
  const masques: string[] = [];
  let t = html.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ');
  t = t.replace(/<!--(?!\[if|>|<!\[endif)([\s\S]*?)-->/g, (_m, c: string) => (masques.push(c), ' '));
  for (let depuis = 0; ; ) {
    const o = [...t.matchAll(OUVRANTE_MASQUEE)].find((x) => x.index! >= depuis && STYLE_MASQUE.test(x[2] ?? x[3] ?? ''));
    if (!o) break;
    const nom = o[1]!.toLowerCase();
    const debut = o.index!;
    const apres = debut + o[0].length;
    let fin = apres;
    let finBalise = apres;
    if (!VIDES.has(nom) && !o[0].endsWith('/>')) {
      const balises = new RegExp(`<(/?)${nom}\\b[^>]*>`, 'gi');
      balises.lastIndex = apres;
      let profondeur = 1;
      fin = t.length;
      finBalise = t.length;
      for (let b = balises.exec(t); b; b = balises.exec(t)) {
        profondeur += b[1] ? -1 : b[0].endsWith('/>') ? 0 : 1;
        if (profondeur === 0) {
          fin = b.index;
          finBalise = b.index + b[0].length;
          break;
        }
      }
    }
    const style = o[2] ?? o[3] ?? '';
    const contenu = t.slice(apres, fin);
    const rendu = !CACHE.test(style) && (INVISIBLE.test(style) ? VISIBLE_RENDU.test(contenu) : TAILLE_RENDUE.test(contenu));
    if (rendu) {
      depuis = apres; // conteneur rendu : ses descendants masqués restent cherchés
      continue;
    }
    masques.push(contenu);
    t = `${t.slice(0, debut)} ${t.slice(finBalise)}`;
    depuis = debut;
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

// Connecteur Gmail en lecture seule : aucune méthode d'écriture ; seule dépendance, parse5 (arbre HTML WHATWG).
import { ENTETE_SIGNATURE, cleDuProcessus, signatureValide } from './formulaire-signature.ts';
import { parse, parseFragment } from 'parse5';
import type { DefaultTreeAdapterTypes } from 'parse5';
// Les pièces jointes sont décrites depuis l'arbre MIME (nom, type, taille, partId, attachmentId) sans être téléchargées ; leur contenu ne se lit
// que par getAttachment (users.messages.attachments.get, GET), appelé par la route de lecture de l'application et, pour les pièces demandées
// par le flux, par la lecture des pièces du passage (core/lecture-pieces.ts, en mémoire seulement).

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

// attenteQuotaMs : un refus de quota (« Units per minute per user ») se lève à la minute suivante ; le repli exponentiel seul
// (≈ 31 s en tout) ne la couvre pas (passage réel du 2026-11-10).
export const reessais = { max: 6, attenteBaseMs: 500, attenteQuotaMs: 61_000 };

export class ErreurGmail extends Error {
  statut: number;
  code: string; // code court sûr (/^[A-Za-z_]{1,40}$/), jamais de texte libre de Google
  attenteMs: number | null = null; // Retry-After brut de la réponse (jamais borné : au-delà de l'attente de quota, c'est une reprise à l'heure), lu à l'envoi seulement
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
  // Les mêmes masques, un par bloc, situés dans le texte visible (MasqueSitue) : jobs/entree.ts ne lève le veto R2.1 que pour un bloc situé
  // dans l'original cité de la boutique. Optionnel : les fixtures antérieures n'en ont pas (leur texteMasque garde le veto entier).
  masques?: MasqueSitue[];
  piecesJointes: boolean;
  // Description des pièces (jamais leur contenu) : voir PieceJointe. Optionnel : les fixtures antérieures n'en ont pas.
  pieces?: PieceJointe[];
  // Noms de fichier des pièces du message (bruts et assainis), en mémoire seulement : retirés du texte transmis aux modèles (retirerNomsDePieces).
  nomsPieces?: string[];
  // Invitation d'agenda PURE (docs/routage.md R11 g ; revue finale du 2026-11-17, condition positive) : une partie text/calendar en corps (sans
  // nom de fichier, hors attachment) ENFANT DIRECT d'un multipart/alternative (formes Google et Outlook), toutes les pièces en .ics ou
  // text/calendar (estPieceAgenda), un objet sans préfixe de réponse ni de transfert, et un texte sans « ? » (hors liens) ni marque de transfert
  // (sans question propre). Le texte ne sert qu'à refuser l'exclusion, jamais à la donner. Présent seulement à true ; exclusionDuMessage en fait
  // une notification. Tout le reste suit le chemin normal (la partie calendrier y est une pièce : piece_jointe_inattendue).
  invitationAgenda?: true;
  // Message du formulaire de contact avec photos, déposé par l'application dans la boîte (connectors/gmail-formulaire.ts) et signé : vaut, pour la
  // reconnaissance du formulaire et l'authentification (eval/extract.ts estFormulaire, jobs/entree.ts R13 a), l'e-mail de Shopify. Présent seulement à true.
  formulaireSigne?: true;
}

// Une pièce décrite par l'arbre MIME. `cle` : partId de Gmail ('r' pour la racine, dont le partId est vide), stable d'une lecture à l'autre ;
// l'attachmentId, lui, peut changer à chaque lecture : la route le relit à chaque appel et ne le prend jamais d'un client.
// `nom` : nom de fichier écrit par l'expéditeur, assaini (assainirNomPiece), donnée non fiable. `taille` : octets annoncés par Gmail, null si absente.
export interface PieceJointe {
  cle: string;
  nom: string;
  type: string; // type MIME annoncé par l'expéditeur, en minuscules, sans paramètres ('' si absent)
  taille: number | null;
  attachmentId: string | null; // null : le contenu est dans le corps de la partie, non lisible par attachments.get
  enLigne: boolean; // image intégrée au corps (Content-Disposition: inline)
  emailJoint: boolean; // message/rfc822 : listé, jamais lu ni interprété
}

// Un masque du HTML et sa place : `rang` = nombre de caractères visibles (hors blancs et caractères de format) écrits avant lui dans `texte`,
// invariant aux normalisations d'espaces qui suivent ; null pour un masque sans place (règle de style, HTML trop long, caractères invisibles,
// fin avalée) : celui-là garde toujours le veto.
// `enTeteDeLigne` : sur sa ligne, aucun caractère compté avant lui et au moins un après (il ouvre une ligne écrite). Un bloc collé à la fin d'une
// phrase (« Camille Exemple<span hidden>…</span> ») ou seul sur une ligne vide ne l'est pas : à rang égal, seul ce drapeau distingue le début
// de l'original de la fin du texte de la cliente (jobs/entree.ts, P2). Absent : faux.
export interface MasqueSitue {
  texte: string;
  rang: number | null;
  enTeteDeLigne?: boolean;
  // Caractères invisibles retirés du texte (retirerInvisibles) : situés par le premier (rang) et le dernier (rangDernier) d'entre eux. Gardé (hors
  // de l'original de la boutique), ce masque compte comme un masque sans place : le texte visible n'est pas transmis à la vue (P5, R12 c (4)).
  invisibles?: true;
  rangDernier?: number | null;
}

export interface FilGmail {
  id: string;
  messages: MessageGmail[];
  historyId?: string | null; // historyId que rend la lecture complète, cohérent avec les messages lus (nombre, null s'il manque)
}

// Un historyId de Gmail est une chaîne de chiffres ; tout autre forme (nombre JSON, vide, « 12abc », « 12 34 ») n'est jamais comparable.
function historyIdValide(v: unknown): string | null {
  return typeof v === 'string' && /^\d+$/.test(v) ? v : null;
}

const ENTETES_UTILES = new Set([
  'from', 'to', 'cc', 'reply-to', 'subject', 'date', 'message-id', 'auto-submitted', 'x-autoreply', 'x-autorespond',
  'precedence', 'list-unsubscribe', 'return-path', 'bcc',
  // R13 a : seule la première occurrence est gardée, celle que Gmail place en tête (jobs/entree.ts, authentifieParGoogle).
  'authentication-results',
  // Formulaire avec photos déposé par l'application (connectors/gmail-formulaire.ts) : signature vérifiée au décodage, jamais crue telle quelle.
  ENTETE_SIGNATURE,
  // SPAM-REMONTE-1223 (jobs/spam.ts) : « répond à l'un de nos messages ».
  'in-reply-to', 'references',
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

// Limite d'envoi quotidienne de Gmail (dailyLimitExceeded, dailyLimitExceededUnreg, quotaExceeded) : attendre une minute n'y change rien.
const QUOTA_JOURNALIER = /daily|quotaExceeded/i;
export const estQuotaJournalier = (e: unknown): boolean => e instanceof ErreurGmail && QUOTA_JOURNALIER.test(e.code);
// Limite de débit d'un refus certain (429, ou 403 qui porte une raison de débit) : la minute suivante la lève. Jamais le quota journalier.
export const estLimiteDeDebitEnvoi = (e: unknown): boolean =>
  e instanceof ErreurGmail && !estQuotaJournalier(e) && (e.statut === 429 || (e.statut === 403 && LIMITE_DE_DEBIT.test(e.code)));

// Code court sûr : la raison de quota journalier, sinon de limite de débit si elle existe, sinon la première raison sûre.
export function codeErreur(corps: unknown): string {
  const sures = raisonsErreur(corps).filter((r) => CODE_SUR.test(r));
  // La limite quotidienne d'abord : un corps RESOURCE_EXHAUSTED qui porte aussi dailyLimitExceeded est une limite quotidienne.
  return sures.find((r) => QUOTA_JOURNALIER.test(r)) ?? sures.find((r) => LIMITE_DE_DEBIT.test(r)) ?? sures[0] ?? 'inconnue';
}

export const ATTENTE_MAX_MS = 60_000;

// Retry-After brut : secondes ou date HTTP, sans borne ; null si absent, illisible ou déjà passé.
export function retryAfterBrutMs(valeur: string | null, maintenant: number = Date.now()): number | null {
  if (valeur === null || valeur.trim() === '') return null;
  const secondes = Number(valeur);
  let ms: number;
  if (Number.isFinite(secondes)) ms = secondes * 1000;
  else {
    const date = Date.parse(valeur);
    if (Number.isNaN(date)) return null;
    ms = date - maintenant;
  }
  return ms > 0 ? ms : null;
}

// Retry-After des lectures : borné à 60 s ; null si absent ou illisible (temporisation exponentielle).
export function delaiRetryAfter(valeur: string | null, maintenant: number = Date.now()): number | null {
  const ms = retryAfterBrutMs(valeur, maintenant);
  return ms === null ? null : Math.min(ms, ATTENTE_MAX_MS);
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
      const corps = res.status === 403 || res.status === 429 ? await res.clone().json().catch(() => null) : null;
      const quota = (res.status === 403 || res.status === 429) && estLimiteDeDebit(corps);
      const retenter = res.status === 429 || res.status >= 500 || quota;
      if (!retenter || tentative >= reessais.max) {
        const code = codeErreur(await res.json().catch(() => null));
        throw new ErreurGmail(res.status, `Gmail HTTP ${res.status} (${code})`, code);
      }
      const apres = delaiRetryAfter(res.headers.get('retry-after'));
      if (apres !== null || quota) {
        await attendre(Math.max(apres ?? 0, quota ? reessais.attenteQuotaMs : 0));
        continue;
      }
    }
    await attendre(reessais.attenteBaseMs * 2 ** tentative + Math.floor(Math.random() * 100));
  }
}

export interface JetonGmail {
  jeton: string;
  expiresIn: number | null; // secondes annoncées par Google (3600 en général) ; null si absent ou illisible : le cache de l'application s'en passe
}

export async function echangerJeton(refreshToken: string, clientId: string, clientSecret: string): Promise<JetonGmail> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token',
    }),
  });
  const corps = (await res.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null;
  if (!res.ok || typeof corps?.access_token !== 'string') {
    const code = codeErreur(corps);
    throw new ErreurGmail(res.status, `Échange du jeton refusé (HTTP ${res.status}, ${code})`, code);
  }
  const duree = typeof corps.expires_in === 'number' && corps.expires_in > 0 ? corps.expires_in : null;
  return { jeton: corps.access_token, expiresIn: duree };
}

export async function accessToken(refreshToken: string, clientId: string, clientSecret: string): Promise<string> {
  return (await echangerJeton(refreshToken, clientId, clientSecret)).jeton;
}

// Un fil de la liste : son id et le historyId que Gmail rend avec lui (un nombre, null s'il manque). Un historyId identique à celui
// vu à la dernière lecture complète prouve que le fil n'a pas changé (jobs/passage.ts : lecture incrémentale).
export interface FilListe {
  id: string;
  historyId: string | null;
}

export async function listThreads(token: string, query: string): Promise<FilListe[]> {
  const liste: FilListe[] = [];
  let page: string | undefined;
  do {
    const params = new URLSearchParams({ q: query, maxResults: '500' });
    if (page) params.set('pageToken', page);
    const corps = (await lire(`${API}/threads?${params}`, token)) as {
      threads?: Array<{ id: string; historyId?: unknown }>;
      nextPageToken?: string;
    };
    for (const t of corps.threads ?? []) liste.push({ id: t.id, historyId: historyIdValide(t.historyId) });
    page = corps.nextPageToken;
  } while (page);
  return liste;
}

export async function listThreadIds(token: string, query: string): Promise<string[]> {
  return (await listThreads(token, query)).map((t) => t.id);
}

// Libellés utilisateur seulement : id vers nom.
export async function listLabels(token: string): Promise<Map<string, string>> {
  const corps = (await lire(`${API}/labels`, token)) as { labels?: Array<{ id: string; name: string; type?: string }> };
  return new Map((corps.labels ?? []).filter((l) => l.type === 'user').map((l) => [l.id, l.name]));
}

// Un message classé dans le Spam n'est jamais montré à l'équipe ni gardé (SPAM-REMONTE-1223) : écarté de toute lecture ordinaire d'un fil. La seule
// lecture qui le voit est getThreadAvecSpam (jobs/spam.ts, en mémoire seulement).
export async function getThread(token: string, id: string): Promise<FilGmail> {
  const fil = await getThreadAvecSpam(token, id);
  return { ...fil, messages: fil.messages.filter((m) => !m.labelIds.includes('SPAM')) };
}

export async function getThreadAvecSpam(token: string, id: string): Promise<FilGmail> {
  const brut = await lire(`${API}/threads/${encodeURIComponent(id)}?format=full`, token);
  return decoderFil(brut as BrutFil);
}

// Messages (identifiants seulement) d'une recherche, Spam et Corbeille compris, au plus `pages` pages de `parPage` : users.messages.list, 5 unités
// de quota par page. `tronque` : Gmail en annonçait d'autres.
export async function listerMessages(token: string, requete: string, pages: number, parPage: number): Promise<{ messages: { id: string; filId: string }[]; tronque: boolean }> {
  const messages: { id: string; filId: string }[] = [];
  let page: string | undefined;
  for (let i = 0; i < pages; i++) {
    const params = new URLSearchParams({ q: requete, maxResults: String(parPage), includeSpamTrash: 'true' });
    if (page) params.set('pageToken', page);
    const corps = (await lire(`${API}/messages?${params}`, token)) as { messages?: Array<{ id: string; threadId: string }>; nextPageToken?: string };
    for (const m of corps.messages ?? []) messages.push({ id: m.id, filId: m.threadId });
    page = corps.nextPageToken;
    if (!page) break;
  }
  return { messages, tronque: page !== undefined };
}

// Un message seul (users.messages.get, GET seul : aucune écriture, aucune étiquette), Spam et Corbeille compris.
export async function getMessage(token: string, id: string): Promise<MessageGmail> {
  if (!ID_GMAIL.test(id)) throw new ErreurGmail(400, 'identifiant de message invalide', 'invalide');
  return decoderMessage((await lire(`${API}/messages/${encodeURIComponent(id)}?format=full`, token)) as BrutMessage);
}

// Contenu d'une pièce (users.messages.attachments.get, GET seul : aucune écriture, aucune étiquette). Les identifiants viennent d'une lecture
// du fil par le serveur, jamais d'un client. `max` : octets décodés au plus ; au-delà (annoncé par Gmail ou constaté), ErreurGmail 413 'trop_grande',
// sans décoder. Le contenu est une donnée non fiable : jamais journalisé ; transmis à l'IA seulement par core/lecture-pieces.ts (pièces demandées par
// le flux, sortie bornée par un schéma fermé, aucun outil).
export const ID_GMAIL = /^[A-Za-z0-9_-]{1,100}$/;
export const ID_PIECE_GMAIL = /^[A-Za-z0-9_-]{1,2000}$/;

export async function getAttachment(token: string, messageId: string, attachmentId: string, max: number): Promise<Uint8Array> {
  if (!ID_GMAIL.test(messageId) || !ID_PIECE_GMAIL.test(attachmentId)) throw new ErreurGmail(400, 'identifiant de pièce invalide', 'invalide');
  const corps = (await lire(`${API}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`, token)) as { size?: unknown; data?: unknown };
  const tropGrande = () => new ErreurGmail(413, 'pièce trop grande', 'trop_grande');
  if (typeof corps.size === 'number' && corps.size > max) throw tropGrande();
  if (typeof corps.data !== 'string') throw new ErreurGmail(502, 'pièce illisible', 'illisible');
  // base64url : 4 caractères pour 3 octets ; mesuré avant de décoder.
  if (Math.floor((corps.data.length * 3) / 4) > max + 3) throw tropGrande();
  const octets = Buffer.from(corps.data, 'base64url');
  if (octets.byteLength > max) throw tropGrande();
  return new Uint8Array(octets.buffer, octets.byteOffset, octets.byteLength);
}

// ---------- décodage ----------

interface BrutPartie {
  partId?: string;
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
  historyId?: unknown;
  messages?: BrutMessage[];
}

function enteteDePartie(p: BrutPartie, nom: string): string {
  return p.headers?.find((h) => h.name.toLowerCase() === nom)?.value ?? '';
}

// Étiquette latine sur des octets UTF-8 : le formulaire de contact Shopify annonce iso-8859-1 et écrit en UTF-8 (passage réel du
// 2026-11-10 : « NumÃ©ro », tous les formulaires non conformes). Des octets UTF-8 valides sont presque toujours de l'UTF-8 :
// on les lit ainsi, et l'étiquette ne sert qu'à défaut.
const LATIN = /^(?:iso-?8859-1|latin-?1|l1|windows-1252|cp1252|us-ascii|ascii)$/i;

function decoderSelonEtiquette(octets: Uint8Array, charset: string): string {
  if (LATIN.test(charset)) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(octets);
    } catch {
      // vrai latin-1 : suite à l'étiquette
    }
  }
  return new TextDecoder(charset).decode(octets);
}

function decoderOctets(donnees: string, contentType: string): string {
  const octets = Buffer.from(donnees, 'base64url');
  const charset = /charset="?([\w:.\-]+)"?/i.exec(contentType)?.[1] ?? 'utf-8';
  try {
    return decoderSelonEtiquette(octets, charset);
  } catch {
    return octets.toString('utf8');
  }
}

// ---------- texte rendu et texte masqué (R2.1), sur l'arbre WHATWG de parse5 ----------
// parse5 suit le standard comme le navigateur : fermantes tolérées (« </style > »), attributs contenant « < » ou « > »,
// guillemet non fermé, contenu déplacé hors d'un <table>, textarea, xmp et title en texte brut, commentaires factices,
// « /> » sur un élément non vide. Les scripts sont réputés désactivés (client de messagerie) : <noscript> est rendu.

type Noeud = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;
const OPTIONS = { scriptingEnabled: false };

const normaliser = (t: string): string =>
  t
    .replace(/ /g, ' ')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

// Texte d'un fragment non rendu (commentaire, contenu brut d'iframe, fin avalée) : balises retirées, entités décodées.
function texteBrut(s: string): string {
  const sans = s.replace(/<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ').replace(/<[^>]*>?/g, ' ');
  return normaliser(parseFragment(sans, OPTIONS).childNodes.map((n) => ('value' in n ? n.value : '')).join(''));
}

// ----- valeurs CSS -----
const point = (n: number): string => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
// Un caractère échappé hors lettre, chiffre, « - », « _ » et non-ASCII ne joue jamais un rôle de syntaxe : U+FFFD rend la
// valeur invalide (« 12px\9 » est invalide dans Chrome, « \6e one » vaut « none »).
const echappe = (c: string): string => (/^[\w-]$|^[^\x00-\x7f]$/.test(c) ? c : '�');
// Commentaires CSS retirés (non fermé : jusqu'à la fin), échappements décodés, minuscules.
const normaliserCss = (css: string): string =>
  css
    .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, ' ')
    .replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|[ \t\n\r\f])?|([^\n0-9a-f]))/gi, (_m, h: string | undefined, c: string | undefined) =>
      echappe(h ? point(parseInt(h, 16)) : c!))
    .toLowerCase();

// Découpe sur « ; » hors chaînes et parenthèses.
function decouper(css: string): string[] {
  const parts: string[] = [];
  let debut = 0;
  let profondeur = 0;
  let guillemet = '';
  for (let i = 0; i < css.length; i++) {
    const c = css[i]!;
    if (guillemet) {
      if (c === guillemet) guillemet = '';
    } else if (c === '"' || c === "'") guillemet = c;
    else if (c === '(') profondeur++;
    else if (c === ')') profondeur = Math.max(0, profondeur - 1);
    else if (c === ';' && profondeur === 0) {
      parts.push(css.slice(debut, i));
      debut = i + 1;
    }
  }
  parts.push(css.slice(debut));
  return parts;
}

const GLOBAL = /^(?:inherit|initial|unset|revert|revert-layer)$/;
const HERITE = /^(?:inherit|unset|revert|revert-layer)$/;
// calc, min, max, clamp, env, attr, var non résolue : valeur numérique non calculée ici, lue comme masquante (lecture prudente).
const PRUDENT = /\b(?:calc|min|max|clamp|var|env|attr)\(/;
const NOMBRE = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/;
const lireNombre = (v: string): { n: number; unite: string } | null => {
  const m = NOMBRE.exec(v);
  return m ? { n: Number(m[1]), unite: m[2]! } : null;
};
const ABSOLUES = new Set(['px', 'pt', 'pc', 'in', 'cm', 'mm', 'q', 'rem', 'rex', 'rch', 'rcap', 'ric', 'rlh', 'vw', 'vh', 'vmin', 'vmax',
  'vi', 'vb', 'svw', 'svh', 'lvw', 'lvh', 'dvw', 'dvh', 'cqw', 'cqh', 'cqi', 'cqb', 'cqmin', 'cqmax']);
const RELATIVES = new Set(['em', 'ex', 'ch', 'cap', 'ic', 'lh', '%']);
const unite = (u: string): boolean => ABSOLUES.has(u) || RELATIVES.has(u);

// Taille de police : nulle, absolue non nulle (rétablit le texte sous un ancêtre nul), ou héritée (relative : nulle sous nul).
type Taille = 'nulle' | 'absolue' | 'heritee';
function lireTaille(v: string): Taille | undefined {
  if (PRUDENT.test(v)) return 'nulle';
  if (/^(?:xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|initial)$/.test(v)) return 'absolue';
  if (/^(?:smaller|larger)$/.test(v) || HERITE.test(v)) return 'heritee';
  const x = lireNombre(v);
  if (!x || x.n < 0) return undefined;
  if (x.n === 0) return x.unite === '' || unite(x.unite) ? 'nulle' : undefined;
  return ABSOLUES.has(x.unite) ? 'absolue' : RELATIVES.has(x.unite) ? 'heritee' : undefined;
}
// Raccourci font : la taille est le premier jeton lisible comme taille (style, variante, graisse avant), puis la famille.
function tailleDuRaccourci(v: string): Taille | undefined {
  if (PRUDENT.test(v)) return 'nulle';
  if (/^(?:caption|icon|menu|message-box|small-caption|status-bar)$/.test(v)) return 'absolue';
  if (GLOBAL.test(v)) return lireTaille(v);
  const jetons = v.split(/\s+/);
  for (let i = 0; i < jetons.length; i++) {
    const t = jetons[i]!.split('/')[0]!;
    if (t === '' || GLOBAL.test(t)) continue;
    const taille = lireTaille(t);
    if (taille !== undefined) return i < jetons.length - 1 || taille === 'nulle' ? taille : undefined;
  }
  return undefined;
}

function lireAlpha(v: string): number | 'heritee' | undefined {
  if (PRUDENT.test(v)) return 0;
  if (v === 'inherit') return 'heritee';
  if (GLOBAL.test(v)) return 1;
  const x = lireNombre(v);
  if (!x || (x.unite !== '' && x.unite !== '%')) return undefined;
  return Math.min(1, Math.max(0, x.unite === '%' ? x.n / 100 : x.n));
}
function lireFiltre(v: string): number | undefined {
  if (v === 'none' || GLOBAL.test(v)) return 1;
  let produit = 1;
  for (const m of v.matchAll(/(?:^|[^\w-])opacity\(([^)]*)\)/g)) {
    const a = m[1]!.trim();
    const x = a === '' ? 1 : lireAlpha(a);
    if (typeof x === 'number') produit *= x;
  }
  return PRUDENT.test(v) && /opacity\(/.test(v) ? 0 : produit;
}

const DISPLAY = new Set(('none block inline inline-block flex inline-flex grid inline-grid flow-root flow contents list-item table ' +
  'inline-table table-row table-cell table-column table-column-group table-row-group table-header-group table-footer-group ' +
  'table-caption ruby ruby-base ruby-text ruby-base-container ruby-text-container run-in math -webkit-box -webkit-inline-box ' +
  '-webkit-flex -webkit-inline-flex -ms-flexbox -ms-inline-flexbox').split(' '));
function lireDisplay(v: string): boolean | undefined {
  if (GLOBAL.test(v)) return false;
  const mots = v.split(/\s+/);
  if (mots.length > 3 || !mots.every((m) => DISPLAY.has(m)) || (mots.length > 1 && mots.includes('none'))) return undefined;
  return v === 'none';
}
const lireVisibilite = (v: string): 'visible' | 'cachee' | 'heritee' | undefined =>
  v === 'visible' || v === 'initial' ? 'visible' : v === 'hidden' || v === 'collapse' ? 'cachee'
    : HERITE.test(v) ? 'heritee' : undefined;

const COULEURS = new Set(('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood ' +
  'cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey ' +
  'darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey ' +
  'darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ' +
  'ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen ' +
  'lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen ' +
  'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue ' +
  'mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream ' +
  'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise ' +
  'palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon ' +
  'sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato ' +
  'turquoise violet wheat white whitesmoke yellow yellowgreen canvas canvastext linktext visitedtext activetext buttonface buttontext ' +
  'buttonborder field fieldtext highlight highlighttext selecteditem selecteditemtext mark marktext graytext accentcolor accentcolortext ' +
  'activeborder activecaption appworkspace background buttonhighlight buttonshadow captiontext inactiveborder inactivecaption ' +
  'inactivecaptiontext infobackground infotext menu menutext scrollbar threeddarkshadow threedface threedhighlight threedlightshadow ' +
  'threedshadow window windowframe windowtext').split(' '));
// Couleur du texte : transparente (alpha ≤ 0,05 compris), visible, ou héritée ; un nom inconnu est invalide.
function lireCouleur(v: string): 'transparente' | 'visible' | 'heritee' | undefined {
  if (v === 'transparent') return 'transparente';
  if (v === 'currentcolor' || HERITE.test(v)) return 'heritee';
  if (v === 'initial' || COULEURS.has(v)) return 'visible';
  const hex = /^#([0-9a-f]+)$/.exec(v)?.[1];
  if (hex !== undefined) {
    if (hex.length === 3 || hex.length === 6) return 'visible';
    if (hex.length === 4 || hex.length === 8) return parseInt(hex.slice(hex.length === 4 ? 3 : 6), 16) <= (hex.length === 4 ? 0 : 12) ? 'transparente' : 'visible';
    return undefined;
  }
  const f = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((.*)\)$/.exec(v)?.[1];
  if (f === undefined) return undefined;
  const virgules = f.split(',');
  const alpha = f.includes('/') ? f.slice(f.lastIndexOf('/') + 1) : virgules.length === 4 ? virgules[3]! : null;
  if (alpha === null) return 'visible';
  const a = lireAlpha(alpha.trim());
  return typeof a === 'number' && a <= 0.05 ? 'transparente' : 'visible';
}

function lireDimensionNulle(v: string): boolean | undefined {
  if (PRUDENT.test(v)) return true;
  if (GLOBAL.test(v) || /^(?:auto|none|min-content|max-content|fit-content|stretch|-webkit-fill-available|-moz-available)$/.test(v)) return false;
  const x = lireNombre(v);
  if (!x || x.n < 0 || (x.unite !== '' && !unite(x.unite))) return undefined;
  return x.n === 0;
}
const DEBORDS = /^(?:visible|hidden|clip|scroll|auto|overlay|-moz-hidden-unscrollable|inherit|initial|unset|revert|revert-layer)$/;
function lireDebordCache(v: string): boolean | undefined {
  const mots = v.split(/\s+/);
  if (mots.length > 2 || !mots.every((m) => DEBORDS.test(m))) return undefined;
  return mots.some((m) => /^(?:hidden|clip|scroll|auto|overlay|-moz-hidden-unscrollable)$/.test(m));
}
const PX: Record<string, number> = { px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 9.6 / 2.54, q: 2.4 / 2.54, em: 16, rem: 16, ex: 8, ch: 8, vw: 10, vh: 10 };
function lireRetrait(v: string): number | undefined {
  if (PRUDENT.test(v)) return v.includes('-') ? -Infinity : 0;
  if (GLOBAL.test(v)) return 0;
  const x = lireNombre(v.split(/\s+/)[0]!);
  if (!x) return undefined;
  if (x.n === 0) return 0;
  if (x.unite === '%') return x.n <= -100 ? -Infinity : 0;
  const f = PX[x.unite];
  return f === undefined ? undefined : x.n * f;
}

// Propriété lue, valeur interprétée (undefined : déclaration invalide, ignorée). « font » alimente font-size.
const LECTEURS: Record<string, [string, (v: string) => unknown]> = {
  display: ['display', lireDisplay],
  visibility: ['visibility', lireVisibilite],
  'content-visibility': ['content-visibility', (v) => (v === 'hidden' ? true : /^(?:visible|auto)$/.test(v) || GLOBAL.test(v) ? false : undefined)],
  opacity: ['opacity', lireAlpha],
  filter: ['filter', lireFiltre],
  'font-size': ['font-size', lireTaille],
  font: ['font-size', tailleDuRaccourci],
  color: ['color', lireCouleur],
  height: ['height', lireDimensionNulle],
  'max-height': ['max-height', lireDimensionNulle],
  width: ['width', lireDimensionNulle],
  'max-width': ['max-width', lireDimensionNulle],
  overflow: ['overflow', lireDebordCache],
  'overflow-x': ['overflow-x', lireDebordCache],
  'overflow-y': ['overflow-y', lireDebordCache],
  'clip-path': ['clip-path', (v) => !/^(?:none|initial|unset|inherit|revert|revert-layer)$/.test(v)],
  'text-indent': ['text-indent', lireRetrait],
};

interface Declaration { valeur: unknown; important: boolean; rang: number }
// Déclarations d'un style : nom ancré (ni préfixe « - » ni propriété « -- »), dernière déclaration valide gagnante, une
// déclaration !important n'étant remplacée que par une autre !important.
function declarations(css: string): Map<string, Declaration> {
  const d = new Map<string, Declaration>();
  let rang = 0;
  for (const brute of decouper(css)) {
    const i = brute.indexOf(':');
    if (i < 0) continue;
    const lecteur = LECTEURS[brute.slice(0, i).trim()];
    if (!lecteur) continue;
    let valeur = brute.slice(i + 1).trim();
    const important = /!\s*important$/.exec(valeur);
    if (important) valeur = valeur.slice(0, important.index).trim();
    const lu = valeur === '' ? undefined : lecteur[1](valeur.replace(/\s+/g, ' '));
    if (lu === undefined || (d.get(lecteur[0])?.important && !important)) continue;
    d.set(lecteur[0], { valeur: lu, important: important !== null, rang: rang++ });
  }
  return d;
}

// ----- état hérité le long de l'arbre -----
interface Etat {
  cache: boolean; // masque que nul descendant ne lève : display:none, hidden, nature, opacité, dimension nulle, clip-path, retrait
  tailleNulle: boolean; // séparable : une taille absolue non nulle le lève
  invisible: boolean; // séparable : visibility:visible le lève
  transparent: boolean; // séparable : une couleur visible le lève
  opacite: number; // produit des opacités (et filtres) des ancêtres
  opacitePropre: number;
  citation: boolean; // dans un blockquote : ni visible ni masque
  variables: ReadonlyMap<string, string> | null; // propriétés personnalisées (--x), héritées
}
const RACINE: Etat = {
  cache: false, tailleNulle: false, invisible: false, transparent: false, opacite: 1, opacitePropre: 1, citation: false, variables: null,
};
const estMasque = (e: Etat): boolean => e.cache || e.tailleNulle || e.invisible || e.transparent;

function appliquer(d: Map<string, Declaration>, p: Etat): Etat {
  const v = (nom: string): unknown => d.get(nom)?.valeur;
  const alpha = v('opacity');
  const propre = alpha === 'heritee' ? p.opacitePropre : typeof alpha === 'number' ? alpha : 1;
  const opacite = p.opacite * propre * ((v('filter') as number | undefined) ?? 1);
  let debordX = false;
  let debordY = false;
  for (const [nom, decl] of ['overflow', 'overflow-x', 'overflow-y'].map((n) => [n, d.get(n)] as const).sort((a, b) => (a[1]?.rang ?? -1) - (b[1]?.rang ?? -1))) {
    if (!decl) continue;
    if (nom !== 'overflow-y') debordX = decl.valeur as boolean;
    if (nom !== 'overflow-x') debordY = decl.valeur as boolean;
  }
  const dimensionNulle = ['height', 'max-height', 'width', 'max-width'].some((n) => v(n) === true);
  const retrait = v('text-indent') as number | undefined;
  const taille = v('font-size') as Taille | undefined;
  const visibilite = v('visibility');
  const couleur = v('color');
  return {
    cache: p.cache || v('display') === true || v('content-visibility') === true || opacite <= 0.05 || (dimensionNulle && (debordX || debordY)) ||
      v('clip-path') === true || (retrait !== undefined && retrait <= -999),
    tailleNulle: taille === 'nulle' ? true : taille === 'absolue' ? false : p.tailleNulle,
    invisible: visibilite === 'cachee' ? true : visibilite === 'visible' ? false : p.invisible,
    transparent: couleur === 'transparente' ? true : couleur === 'visible' ? false : p.transparent,
    opacite,
    opacitePropre: propre,
    citation: p.citation,
    variables: p.variables,
  };
}

// var() résolue comme Chrome : propriétés personnalisées du style et des ancêtres ; sans valeur ni repli, « unset » (hérité
// pour color, visibility et font-size, valeur initiale sinon). Une var() imbriquée trop profond reste : lecture prudente.
const VAR = /var\(\s*(--[\w-]+)\s*(?:,([^()]*))?\)/g;
const remplacerVariables = (css: string, vars: ReadonlyMap<string, string> | null): string => {
  for (let i = 0; i < 4 && css.includes('var('); i++) css = css.replace(VAR, (_m, nom: string, repli?: string) => vars?.get(nom) ?? repli?.trim() ?? 'unset');
  return css;
};
function variablesDe(css: string, parent: ReadonlyMap<string, string> | null): ReadonlyMap<string, string> | null {
  let vars: Map<string, string> | null = null;
  for (const brute of decouper(css)) {
    const m = /^\s*(--[\w-]+)\s*:([\s\S]*)$/.exec(brute);
    if (!m) continue;
    vars ??= new Map(parent ?? []);
    vars.set(m[1]!, m[2]!.replace(/!\s*important\s*$/, '').trim());
  }
  return vars ?? parent;
}

// Règle de style masquante dans une feuille : chaque segment entre accolades (corps de règle, @media compris) est lu seul.
const feuilleMasquante = (css: string): boolean =>
  normaliserCss(css).replace(/<!--|-->/g, ' ').split(/[{}]/).some((r) => estMasque(appliquer(declarations(r), RACINE)));

const attribut = (el: Element, nom: string): string | undefined => el.attrs.find((a) => a.name === nom)?.value;
const SVG = 'http://www.w3.org/2000/svg';
// Jamais rendus : leur texte va au masque (title hors head ; audio et video : le contenu de repli n'est pas affiché).
const PAR_NATURE = new Set(['template', 'title', 'datalist', 'iframe', 'noembed', 'noframes', 'rp', 'audio', 'video']);
const BRUTS = new Set(['iframe', 'noembed', 'noframes']); // contenu en texte brut : balises à retirer
const cacheParNature = (el: Element): boolean =>
  PAR_NATURE.has(el.tagName) || el.attrs.some((a) => a.name === 'hidden') || (el.tagName === 'dialog' && attribut(el, 'open') === undefined) ||
  (el.namespaceURI === SVG && (el.tagName === 'desc' || el.tagName === 'metadata'));

function etatDe(el: Element, p: Etat): Etat {
  const style = attribut(el, 'style');
  let e = p;
  if (style !== undefined) {
    const css = normaliserCss(style);
    const variables = variablesDe(css, p.variables);
    e = { ...appliquer(declarations(remplacerVariables(css, variables)), p), variables };
  }
  return cacheParNature(el) ? { ...e, cache: true } : e;
}

const enfantsElements = (el: Element): Element[] => el.childNodes.filter((n): n is Element => 'tagName' in n);
// Enfants d'un select en liste déroulante ou d'un details fermé qui ne sont pas affichés.
function nonAffiches(el: Element): Set<Noeud> | null {
  if (el.tagName === 'details' && attribut(el, 'open') === undefined) {
    const resume = enfantsElements(el).find((e) => e.tagName === 'summary');
    return new Set(el.childNodes.filter((n) => n !== resume));
  }
  if (el.tagName !== 'select' || attribut(el, 'multiple') !== undefined || Number(attribut(el, 'size') ?? 1) > 1) return null;
  const options = enfantsElements(el).flatMap((e) => (e.tagName === 'optgroup' ? enfantsElements(e) : [e])).filter((e) => e.tagName === 'option');
  const choisie = options.filter((o) => attribut(o, 'selected') !== undefined).at(-1) ?? options.find((o) => attribut(o, 'disabled') === undefined) ?? options[0];
  const caches = new Set<Noeud>();
  for (const n of el.childNodes) {
    if ('tagName' in n && n.tagName === 'optgroup') for (const o of n.childNodes) if (o !== choisie) caches.add(o);
    if (n !== choisie && !('tagName' in n && n.tagName === 'optgroup')) caches.add(n);
  }
  return caches;
}

// ----- commentaires -----
// mso et vml : conditionnels d'Outlook bureau (une signature avec image porte « [if gte vml 1] »), conditions composées de MJML
// comprises (« mso | IE », « (gte mso 9)|(IE) »). Une négation (« !mso ») n'est affichée nulle part : jamais exemptée.
const CONDITIONNEL = /^\[if ([^\]!]*)\]>([\s\S]*)<!\[endif\]$/i;
const JETON_OUTLOOK = /^(?:gte|gt|lte|lt|mso|vml|ie|\d+(?:\.\d+)?)$/i;
function interieurOutlook(d: string): string | null {
  const m = CONDITIONNEL.exec(d);
  if (!m) return null;
  // « & » exclu : « mso & IE » n'est vrai dans aucun client (Outlook n'est pas IE), son texte n'est affiché nulle part.
  if (m[1]!.includes('&')) return null;
  const jetons = m[1]!.split(/[\s()|]+/).filter(Boolean);
  return jetons.every((j) => JETON_OUTLOOK.test(j)) && jetons.some((j) => /^(?:mso|vml)$/i.test(j)) ? m[2]! : null;
}
// Commentaires révélés (« <!--[if !mso]><!--> », « <!--<![endif]--> ») et conditionnels Word (« <![if !supportLists]> »).
const REVELE = /^(?:\[if [^\]]*\](?:><!)?|<!\[endif\]|\[endif\])$/i;
const MARQUEURS_LOGICIEL = new Set(['startfragment', 'endfragment', 'originating message', 'converted from text/rtf format']);
const mots = (t: string): number => t.split(/\s+/).filter((m) => /\p{L}/u.test(m)).length;
// Texte d'un commentaire qui va au masque ('' sinon) : exemptés, sauf phrase de plus de 4 mots, les conditionnels Outlook, les
// commentaires révélés, les marqueurs de logiciel connus et les commentaires sans lettre.
function texteCommentaire(donnee: string): string {
  const d = donnee.trim();
  const mso = interieurOutlook(d);
  const texte = texteBrut(mso ?? d);
  const exempte = mso !== null || REVELE.test(d) || MARQUEURS_LOGICIEL.has(d.toLowerCase()) || !/\p{L}/u.test(texte);
  return !exempte || mots(texte) > 4 ? texte : '';
}

// ----- rendu -----
const FIN_LIGNE = new Set(['p', 'div', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'ul', 'ol', 'hr', 'pre', 'center', 'section',
  'article', 'header', 'footer', 'dl', 'dt', 'dd', 'address', 'figure', 'form', 'main', 'nav', 'aside', 'caption', 'fieldset', 'details', 'summary']);
const FIN_ESPACE = new Set(['span', 'a', 'b', 'i', 'u', 'em', 'strong', 'font', 'small', 'label', 'code', 'sub', 'sup', 'option', 'rt']);
const apres = (tag: string): string => (FIN_LIGNE.has(tag) ? '\n' : tag === 'td' || tag === 'th' ? '\t' : FIN_ESPACE.has(tag) ? ' ' : '');

// Puits : -2 rien (head, citation), -1 texte visible, n ≥ 0 bloc masqué n.
interface Tache { noeud: Noeud; etat: Etat; puits: number; force: boolean }
interface Sortie { puits: number; texte: string }

// Sentinelles de place (zone d'usage privé) : posées dans le texte visible là où commence un bloc masqué ou un commentaire, puis retirées
// (situer). Toute occurrence venue du HTML est effacée à l'écriture : l'expéditeur ne peut pas en fabriquer une.
const PLACE_BLOC = '\uE000';
const PLACE_COMMENTAIRE = '\uE001';
const SENTINELLES = /[\uE000\uE001]/g;
// Caractère compté dans un rang : ni blanc ni caractère de format (ceux que retirerInvisibles et normaliserEspaces effacent ensuite).
const COMPTE = /[^\s\p{Cf}]/u;

// Retire les sentinelles du texte visible normalisé et rend, dans l'ordre de chaque sorte, le rang de chacune.
interface Place { rang: number; enTeteDeLigne: boolean }
function situer(v: string): { visible: string; blocs: Place[]; commentaires: Place[] } {
  const blocs: Place[] = [];
  const commentaires: Place[] = [];
  const cs = [...v];
  let rang = 0;
  let ecritSurLaLigne = false;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i]!;
    if (c === PLACE_BLOC || c === PLACE_COMMENTAIRE) {
      let suivi = false;
      for (let j = i + 1; j < cs.length && cs[j] !== '\n'; j++) {
        if (cs[j] !== PLACE_BLOC && cs[j] !== PLACE_COMMENTAIRE && COMPTE.test(cs[j]!)) {
          suivi = true;
          break;
        }
      }
      (c === PLACE_BLOC ? blocs : commentaires).push({ rang, enTeteDeLigne: !ecritSurLaLigne && suivi });
    } else if (c === '\n') ecritSurLaLigne = false;
    else if (COMPTE.test(c)) {
      rang++;
      ecritSurLaLigne = true;
    }
  }
  return { visible: normaliser(v.replace(SENTINELLES, '')), blocs, commentaires };
}

function analyser(html: string): { visible: string; masque: string; masques: MasqueSitue[] } {
  let queue = false;
  const doc = parse(html, { ...OPTIONS, onParseError: (e) => void (e.code === 'eof-in-tag' && (queue = true)) });
  const visible: string[] = [];
  const blocs: string[][] = [];
  const commentaires: string[] = [];
  let marqueur = false;
  const ecrire = (puits: number, brut: string): void => {
    const t = brut.replace(SENTINELLES, '');
    if (t === '') return;
    if (puits === -1) visible.push(t);
    else if (puits >= 0) blocs[puits]!.push(t);
  };
  const nouveauBloc = (): number => {
    visible.push(PLACE_BLOC);
    return blocs.push([]) - 1;
  };
  const pile: (Tache | Sortie)[] = [{ noeud: doc, etat: RACINE, puits: -1, force: false }];
  const empiler = (enfants: Noeud[], etat: Etat, puits: number, forces: Set<Noeud> | null): void => {
    for (let i = enfants.length - 1; i >= 0; i--) pile.push({ noeud: enfants[i]!, etat, puits, force: forces?.has(enfants[i]!) ?? false });
  };
  for (let t = pile.pop(); t; t = pile.pop()) {
    if ('texte' in t) {
      ecrire(t.puits, t.texte);
      continue;
    }
    let { etat, puits } = t;
    const n = t.noeud;
    if (t.force && !etat.cache) {
      if (puits === -1) {
        ecrire(-1, ' ');
        puits = nouveauBloc();
      }
      etat = { ...etat, cache: true };
    }
    if (n.nodeName === '#text') {
      const parent = 'parentNode' in n && n.parentNode && 'tagName' in n.parentNode ? n.parentNode.tagName : '';
      ecrire(puits, BRUTS.has(parent) ? texteBrut((n as DefaultTreeAdapterTypes.TextNode).value) : (n as DefaultTreeAdapterTypes.TextNode).value);
      continue;
    }
    if (n.nodeName === '#comment') {
      if (puits !== -2) {
        const c = texteCommentaire((n as DefaultTreeAdapterTypes.CommentNode).data);
        if (c !== '') {
          commentaires.push(c);
          visible.push(PLACE_COMMENTAIRE);
        }
      }
      continue;
    }
    if (!('tagName' in n)) {
      if ('childNodes' in n) empiler(n.childNodes, etat, puits, null);
      continue;
    }
    const tag = n.tagName;
    if (tag === 'script') {
      ecrire(puits, ' ');
      continue;
    }
    if (tag === 'style') {
      // Une feuille s'applique où qu'elle soit (head, bloc masqué), sauf dans une citation.
      if (!marqueur && !etat.citation && feuilleMasquante(n.childNodes.map((c) => ('value' in c ? c.value : '')).join(''))) marqueur = true;
      ecrire(puits, ' ');
      continue;
    }
    if (tag === 'head') {
      empiler(n.childNodes, etat, -2, null);
      continue;
    }
    if (tag === 'blockquote') {
      ecrire(puits, '\n');
      empiler(n.childNodes, { ...etat, citation: true }, -2, null);
      continue;
    }
    const e = etatDe(n, etat);
    let p = puits;
    if (puits !== -2) {
      if (!estMasque(etat) && estMasque(e) && puits === -1) {
        ecrire(-1, ' ');
        p = nouveauBloc();
      } else if (estMasque(etat) && !estMasque(e)) {
        p = -1;
        pile.push({ puits, texte: ' ' });
      }
    }
    if (tag === 'br') ecrire(p, '\n');
    else if (tag === 'li') ecrire(p, '\n- ');
    pile.push({ puits: p, texte: apres(tag) });
    const enfants = tag === 'template' ? (n as DefaultTreeAdapterTypes.Template).content.childNodes : n.childNodes;
    empiler(enfants, e, p, nonAffiches(n));
  }
  const places = situer(normaliser(visible.join('')));
  const masques: MasqueSitue[] = [
    { texte: marqueur ? MARQUEUR_STYLE : '', rang: null },
    ...commentaires.map((texte, i) => ({ texte, rang: places.commentaires[i]?.rang ?? null, enTeteDeLigne: places.commentaires[i]?.enTeteDeLigne ?? false })),
    ...blocs.map((b, i) => ({ texte: normaliser(b.join('')), rang: places.blocs[i]?.rang ?? null, enTeteDeLigne: places.blocs[i]?.enTeteDeLigne ?? false })),
  ];
  if (queue) masques.push({ texte: texteBrut(html.slice(finDuDernierJeton(html))), rang: null });
  const nonVides = masques.filter((m) => m.texte !== '');
  return { visible: places.visible, masque: nonVides.map((m) => m.texte).join('\n'), masques: nonVides };
}

// Balise ouvrante jamais terminée (guillemet ouvert jusqu'à la fin) : le navigateur l'avale avec tout le reste. Ce reste
// commence après le dernier jeton dont l'arbre garde la position ; il va au masque.
function finDuDernierJeton(html: string): number {
  const doc = parse(html, { ...OPTIONS, sourceCodeLocationInfo: true });
  let fin = 0;
  const pile: Noeud[] = [doc];
  for (let n = pile.pop(); n; n = pile.pop()) {
    const loc = 'sourceCodeLocation' in n ? n.sourceCodeLocation : undefined;
    if (loc) {
      if ('tagName' in n) {
        const l = loc as DefaultTreeAdapterTypes.Element['sourceCodeLocation'];
        fin = Math.max(fin, l?.startTag?.endOffset ?? 0, l?.endTag?.endOffset ?? 0);
      } else fin = Math.max(fin, loc.endOffset);
    }
    if ('content' in n && n.content) pile.push(n.content);
    if ('childNodes' in n) for (const c of n.childNodes) pile.push(c);
  }
  return fin;
}

const MARQUEUR_STYLE = 'règle de style masquante';

// Texte rendu : citations (blockquote) retirées, éléments non rendus et blocs masqués absents.
export const htmlVersTexte = (html: string): string => analyser(html).visible;

// R2.1 : texte que le destinataire ne voit pas, hors citation. Masque complet (aucun descendant ne le lève) : display:none,
// attribut hidden, éléments jamais rendus (template, title hors head, datalist, dialog fermé, audio, video, iframe, noembed,
// noframes, rp, svg desc et metadata, options non choisies d'un select, contenu d'un details fermé), opacité cumulée ≤ 0,05
// (opacity, filter:opacity), height, max-height, width ou max-width nulle avec overflow non visible, clip-path,
// text-indent ≤ -999px, content-visibility:hidden. Masques séparables, levés par un descendant : taille de police nulle
// (une taille absolue non nulle la lève, une taille relative reste nulle), visibility:hidden ou collapse (visibility:visible),
// color:transparent (une couleur visible). Commentaires porteurs de texte (texteCommentaire). Une feuille <style> dont une règle
// masque verse un marqueur (classe non résolue, lecture prudente) ; script, style et head ne vont jamais au masque.
// Défense en profondeur seulement (A et B rendent un schéma fermé, le routeur décide, seuls les modèles Brow.X partent) : imiter
// le rendu d'un navigateur n'a pas de fin. Limites connues, non lues (revues rv8 et rv9, 2026-11-10) : couleur proche du fond,
// position hors écran, transform, clip, taille de 1px, sélecteurs des feuilles, mso-hide, var() à plusieurs niveaux, chaîne CSS
// coupée par un saut de ligne ou url() mal formé, feuille placée dans une citation, popover, label d'option, shadow DOM, repli de
// meter, progress et object, attributs SVG, -webkit-text-fill-color, light-dark() et color-mix(), rem sous html nul, unités de
// conteneur, propriétés logiques (block-size…), contain, mask, line-clamp, <link> et @import de feuilles. Au-delà de HTML_MAX,
// rien n'est analysé : lecture prudente (decoderMessage).
export const separerMasque = (html: string): { visible: string; masque: string; masques: MasqueSitue[] } => analyser(html);

interface Collecte {
  plain: string[];
  html: string[];
  pieces: boolean;
  liste: PieceJointe[];
  noms: string[]; // noms de fichier bruts de toutes les parties (jamais transmis : sert à les retirer du texte lu par les modèles)
  calendrier: boolean; // une partie text/calendar en corps (sans nom, hors attachment), enfant direct d'un multipart/alternative (R11 g)
  ics: string[]; // contenu décodé de ces parties calendrier (lu seulement pour prouver une invitation pure)
}

// Invitation pure, côté texte (revue finale, 2026-11-17) : l'objet n'a ni préfixe de réponse ni de transfert (« Re: », « TR: », « Fwd: »,
// « AW: », « WG: », « R: », « I: », « RV: », « SV: »), et le texte n'a ni « ? » (liens retirés : un lien d'agenda en porte) ni marque de
// transfert (« Original Appointment », « Message d'origine », « Forwarded message »…). Ne sert qu'à REFUSER l'exclusion (échec fermé).
const PREFIXE_REPONSE_OU_TRANSFERT = /^\s*(?:re|tr|fw|fwd|aw|wg|rv|r|i|sv|vs|ref|réf|antw|enc)\s*(?:\[\d+\])?\s*:/i;
const MARQUE_TRANSFERT = /original appointment|original message|forwarded message|message d.origine|message transf[ée]r[ée]|rendez-vous d.origine|mensaje (?:original|reenviado)|messaggio (?:originale|inoltrato)|urspr[üu]ngliche|weitergeleitete/i;
function sansQuestionPropre(objet: string, texte: string): boolean {
  const sansLiens = texte.replace(/(?:https?:\/\/|www\.)\S+/gi, ' ');
  // Revue adverse, tour 3 : le « ? » est aussi cherché dans l'objet (sous Outlook, l'objet est le SUMMARY écrit par l'expéditrice).
  // Tour 4 : « ？ » pleine chasse et autres formes de compatibilité repliées (NFKC) avant la recherche.
  return !PREFIXE_REPONSE_OU_TRANSFERT.test(objet) && !/[?¿]/.test(`${objet}\n${sansLiens}`.normalize('NFKC')) && !MARQUE_TRANSFERT.test(texte);
}

// Revue adverse (2026-11-17) : « sans question propre » était approché par l'absence de « ? » (liste de refus, échec ouvert : « merci de me rappeler
// à ce créneau au sujet de ma commande », « ? » avalé par un lien). Condition POSITIVE, exigée EN PLUS : la partie calendrier est lue, son SUMMARY
// est écrit et sa DESCRIPTION vide (aucun texte libre de l'organisatrice), et chaque mot de l'objet et du texte visible (liens et adresses retirés)
// appartient au gabarit fermé d'une invitation (jours, mois, heures, « Invitation », « Rejoindre », « Participants »…) ou au SUMMARY. Un seul autre
// mot : la demande va à l'équipe (piece_jointe_inattendue), jamais ignorée en silence.
const GABARIT_AGENDA = new Set(`invitation invitations mise a jour updated invite invited nouvel nouvelle evenement event rejoindre join la le les de du
  au visioconference reunion meeting video google meet microsoft teams zoom participants participant organisateur organisatrice organizer invites guests
  quand when ou where lieu location calendrier calendar agenda annule annulee canceled cancelled utc gmt heure heures h am pm paris europe
  lundi mardi mercredi jeudi vendredi samedi dimanche lun mar mer jeu ven sam dim monday tuesday wednesday thursday friday saturday sunday mon tue wed
  thu fri sat sun janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre janv fevr avr juil sept oct nov dec january
  february march april may june july august september october november december jan feb apr jun jul aug sep`.split(/\s+/).filter(Boolean));
const motsPlies = (t: string): string[] =>
  t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// Revue adverse, tour 3 (2026-11-17) : les mots du SUMMARY élargissaient le gabarit admis ; or le SUMMARY est un texte libre de l'expéditrice
// (sous Outlook l'objet lui est égal, sous Google le corps le reprend) : « Colis 15432 jamais reçu, merci de me rappeler » était exclu en silence.
// Le gabarit reste FERMÉ : SUMMARY, LOCATION et COMMENT de chaque VEVENT, l'objet et le texte n'admettent que ses mots et des nombres de quatre
// chiffres au plus (heures, jours, années ; jamais un n° de commande) ; chaque DESCRIPTION est vide. Une invitation titrée « Appel SAV » va donc à
// l'équipe (piece_jointe_inattendue), jamais ignorée.
const motAgenda = (m: string): boolean => /^\d{1,4}$/.test(m) || GABARIT_AGENDA.has(m);
// Revue adverse, tour 4 (2026-11-17) : seuls SUMMARY, LOCATION, COMMENT et DESCRIPTION étaient lus ; une demande écrite dans une autre propriété
// (X-ALT-DESC, CONTACT, X-MICROSOFT-LOCATIONDISPLAYNAME, paramètre CN d'un participant) laissait l'invitation « pure », la demande ignorée en
// silence. Condition POSITIVE : chaque ligne de chaque partie calendrier est lue ; seules les propriétés ADMISES ci-dessous laissent l'invitation
// pure, chacune sous une forme fermée. Une ligne illisible, un composant autre que VCALENDAR, VEVENT, VTIMEZONE, STANDARD, DAYLIGHT ou VALARM
// (VTODO, VJOURNAL…), une propriété ou un paramètre inconnus : l'invitation n'est pas pure, la demande va à l'équipe.
const COMPOSANTS_ADMIS = new Set(['VCALENDAR', 'VEVENT', 'VTIMEZONE', 'STANDARD', 'DAYLIGHT', 'VALARM']);
// Propriétés techniques : valeur d'un seul jeton (date, durée, règle, identifiant, statut, URL), sans espace.
const TECHNIQUES = new Set(`VERSION CALSCALE METHOD UID DTSTART DTEND DTSTAMP DURATION CREATED LAST-MODIFIED SEQUENCE STATUS TRANSP CLASS PRIORITY
  RRULE EXDATE RDATE RECURRENCE-ID TZOFFSETFROM TZOFFSETTO TZURL TRIGGER ACTION REPEAT URL X-WR-TIMEZONE X-GOOGLE-CONFERENCE
  X-MICROSOFT-CDO-BUSYSTATUS X-MICROSOFT-CDO-IMPORTANCE X-MICROSOFT-CDO-INTENDEDSTATUS X-MICROSOFT-CDO-ALLDAYEVENT X-MICROSOFT-CDO-OWNERAPPTID
  X-MICROSOFT-CDO-APPT-SEQUENCE X-MICROSOFT-CDO-INSTTYPE X-MICROSOFT-CDO-ATTENDEE-CRITICAL-CHANGE X-MICROSOFT-CDO-OWNER-CRITICAL-CHANGE
  X-MICROSOFT-DISALLOW-COUNTER X-MICROSOFT-DONOTFORWARDMEETING X-MICROSOFT-REQUESTEDATTENDANCEMODE X-MICROSOFT-ISRESPONSEREQUESTED`.split(/\s+/).filter(Boolean));
// Identifiants de produit et de fuseau (jamais saisis par l'expéditrice) : quelques mots, sans « ? » ni nombre de plus de quatre chiffres
// hors version (« Google Calendar 70.9054 », « Romance Standard Time »).
const IDENTIFIANTS = new Set(['PRODID', 'TZID', 'TZNAME', 'X-LIC-LOCATION']);
// Texte libre lu par le gabarit fermé (SUMMARY, LOCATION, COMMENT) ; DESCRIPTION et X-ALT-DESC doivent être vides (balises et liens retirés).
const LIBRES = new Set(['SUMMARY', 'LOCATION', 'COMMENT']);
const VIDES = new Set(['DESCRIPTION', 'X-ALT-DESC']);
// Personnes : valeur « mailto: » d'une adresse ; paramètre CN fait d'une adresse, des mots du gabarit ou du nom d'affichage de l'expéditrice.
const PERSONNES = new Set(['ORGANIZER', 'ATTENDEE']);
// Paramètres admis (valeur d'un seul jeton, TZID excepté) ; CN est lu à part. Tout autre (X-RESPONSE-COMMENT, ALTREP…) : pas pure.
const PARAMETRES_ADMIS = new Set(['TZID', 'VALUE', 'LANGUAGE', 'CUTYPE', 'ROLE', 'PARTSTAT', 'RSVP', 'X-NUM-GUESTS', 'SENT-BY', 'FMTTYPE', 'RELATED', 'EMAIL']);
interface LigneIcs { nom: string; parametres: [string, string][]; valeur: string }
// Une ligne de contenu (RFC 5545 §3.1) : nom, paramètres (valeur entre guillemets possible, « : » compris), « : », valeur. null : illisible.
function lireLigneIcs(ligne: string): LigneIcs | null {
  const nom = /^[A-Za-z0-9-]+/.exec(ligne)?.[0];
  if (nom === undefined) return null;
  let i = nom.length;
  const parametres: [string, string][] = [];
  while (ligne[i] === ';') {
    const p = /^;([A-Za-z0-9-]+)=((?:"[^"]*"|[^";:,]*)(?:,(?:"[^"]*"|[^";:,]*))*)/.exec(ligne.slice(i));
    if (p === null) return null;
    parametres.push([p[1]!.toUpperCase(), p[2]!.replace(/"/g, '')]);
    i += p[0].length;
  }
  if (ligne[i] !== ':') return null;
  return { nom: nom.toUpperCase(), parametres, valeur: ligne.slice(i + 1) };
}
const sansLiensNiAdresses = (t: string): string => t.replace(/(?:https?:\/\/|www\.)\S+/gi, ' ').replace(/(?:mailto:)?[^\s<>()"]+@[^\s<>()"]+/gi, ' ');
const SYMBOLE = /[\p{Extended_Pictographic}\p{So}]/u;
// « ? » refusé partout (HTML lu à côté du text/plain, SUMMARY, LOCATION, COMMENT) : sansQuestionPropre ne lit que le texte retenu.
const texteAgenda = (t: string): boolean => {
  const net = sansLiensNiAdresses(t.normalize('NFKC'));
  return !SYMBOLE.test(net) && !/[?¿]/.test(net) && motsPlies(net).every(motAgenda);
};
const echapperIcs = (v: string): string => v.replace(/\\[nN]/g, '\n').replace(/\\([,;\\])/g, '$1').trim();
function partieIcsPure(ics: string, nomExpediteur: string): boolean {
  const nomAdmis = new Set(motsPlies(nomExpediteur));
  const cnAdmis = (cn: string): boolean =>
    !SYMBOLE.test(cn) && (/^[^\s@]+@[^\s@]+$/.test(cn.trim()) || motsPlies(cn).every((m) => motAgenda(m) || nomAdmis.has(m)));
  let resumes = 0;
  for (const brute of ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (brute.trim() === '') continue;
    const l = lireLigneIcs(brute);
    if (l === null) return false;
    for (const [p, v] of l.parametres) {
      if (p === 'CN') {
        if (!PERSONNES.has(l.nom) || !cnAdmis(v)) return false;
      } else if (!PARAMETRES_ADMIS.has(p) || (p !== 'TZID' && /\s/.test(v.trim()))) return false;
    }
    const v = l.valeur;
    if (l.nom === 'BEGIN' || l.nom === 'END') {
      if (!COMPOSANTS_ADMIS.has(v.trim().toUpperCase())) return false;
    } else if (TECHNIQUES.has(l.nom)) {
      if (/\s/.test(v.trim())) return false;
    } else if (IDENTIFIANTS.has(l.nom)) {
      if (/[?¿]/.test(v.normalize('NFKC')) || /\d{5,}/.test(v.replace(/\d+\.\d+/g, ''))) return false;
    } else if (PERSONNES.has(l.nom)) {
      if (!/^mailto:[^\s@]+@[^\s@]+$/i.test(v.trim())) return false;
    } else if (VIDES.has(l.nom)) {
      const texte = echapperIcs(v).replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|#160|#xa0);/gi, ' ');
      if (sansLiensNiAdresses(texte).trim() !== '') return false;
    } else if (LIBRES.has(l.nom)) {
      const texte = echapperIcs(v);
      if (l.nom === 'SUMMARY') {
        if (texte === '') return false;
        resumes++;
      }
      if (!texteAgenda(texte.normalize('NFKC'))) return false;
    } else return false;
  }
  return resumes > 0;
}
// `textes` : texte visible retenu ET, s'il y a un text/plain, texte visible de toute partie HTML (sinon jamais lue : revue adverse, tour 4).
function invitationPure(objet: string, textes: readonly string[], ics: readonly string[], nomExpediteur: string): boolean {
  if (ics.length === 0) return false;
  if (!ics.every((c) => partieIcsPure(c, nomExpediteur))) return false;
  return [objet, ...textes].every((t) => texteAgenda(t.normalize('NFKC')));
}

// Pièce d'une invitation d'agenda (R11 g) : type text/calendar ou application/ics, ou nom en .ics. Une autre pièce (photo, PDF) garde le chemin normal.
const estPieceAgenda = (p: PieceJointe): boolean => p.type === 'text/calendar' || p.type === 'application/ics' || /\.ics$/i.test(p.nom);

export const NOM_PIECE_MAX = 150;
// Nom de fichier assaini : mots encodés décodés, caractères de contrôle, de format (marques de direction : « fdp.exe » écrit à l'envers) et
// séparateurs de chemin retirés, espaces repliés, longueur bornée en gardant l'extension. Vide si rien ne reste.
export function assainirNomPiece(brut: string): string {
  const net = decoderMotsEncodes(brut)
    .toWellFormed()
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/[\\/]+/g, '_')
    .trim()
    .replace(/^\.+/, '');
  if (net.length <= NOM_PIECE_MAX) return net;
  const point = net.lastIndexOf('.');
  const ext = point > 0 && net.length - point <= 12 ? net.slice(point) : '';
  return `${Array.from(net).slice(0, NOM_PIECE_MAX - ext.length).join('')}${ext}`;
}

function decrire(p: BrutPartie, mime: string, enLigne: boolean): PieceJointe {
  const taille = p.body?.size;
  return {
    cle: p.partId ? p.partId : 'r',
    nom: assainirNomPiece(p.filename ?? ''),
    type: mime.split(';')[0]!.trim(),
    taille: typeof taille === 'number' && Number.isFinite(taille) && taille >= 0 ? taille : null,
    attachmentId: typeof p.body?.attachmentId === 'string' && p.body.attachmentId !== '' ? p.body.attachmentId : null,
    enLigne,
    emailJoint: mime === 'message/rfc822',
  };
}

function parcourir(p: BrutPartie, c: Collecte, parent = ''): void {
  const mime = (p.mimeType ?? '').toLowerCase();
  if (p.filename) c.noms.push(p.filename);
  // Avant tout retour : seule une partie text/calendar sans nom de fichier ni disposition attachment, ENFANT DIRECT d'un multipart/alternative
  // (corps d'une invitation Google ou Outlook) marque une invitation ; un .ics joint par une cliente (text/calendar en pièce, nommé en ligne ou
  // sans disposition) ou une partie calendrier posée dans un multipart/mixed à côté de sa question n'en est pas une (revue finale, 2026-11-17).
  if (mime === 'text/calendar' && !p.filename && !/^\s*attachment/i.test(enteteDePartie(p, 'content-disposition')) && parent === 'multipart/alternative') {
    c.calendrier = true;
    if (p.body?.data) c.ics.push(decoderOctets(p.body.data, enteteDePartie(p, 'content-type') || mime));
  }
  // E-mail joint ou pièce déclarée en attachment : jamais lu, même sans nom de fichier ; décrit sans descendre dans ses parties.
  if (mime === 'message/rfc822' || /^\s*attachment/i.test(enteteDePartie(p, 'content-disposition'))) {
    c.pieces = true;
    c.liste.push(decrire(p, mime, false));
    return;
  }
  if (p.filename) {
    const enLigne = /inline/i.test(enteteDePartie(p, 'content-disposition')) && mime.startsWith('image/');
    if (!enLigne) c.pieces = true;
    c.liste.push(decrire(p, mime, enLigne));
    return;
  }
  // Image du corps sans nom de fichier (logo, capture collée), contenu à part (attachmentId), citée par le corps (Content-ID) ou déclarée en ligne :
  // listée en ligne pour sa taille (R12 d, lot conversation L2). Sans Content-ID ni disposition inline, elle reste une pièce jointe (dernière
  // branche), comme avant L2 : une photo envoyée sans nom par un téléphone n'est jamais lue comme une image du corps.
  if (mime.startsWith('image/') && typeof p.body?.attachmentId === 'string' && p.body.attachmentId !== '' &&
    (enteteDePartie(p, 'content-id').trim() !== '' || /^\s*inline/i.test(enteteDePartie(p, 'content-disposition')))) {
    c.liste.push(decrire(p, mime, true));
    return;
  }
  if (p.parts?.length) {
    for (const sous of p.parts) parcourir(sous, c, mime);
    return;
  }
  const type = enteteDePartie(p, 'content-type') || mime;
  if (mime === 'text/plain' && p.body?.data) c.plain.push(decoderOctets(p.body.data, type));
  else if (mime === 'text/html' && p.body?.data) c.html.push(decoderOctets(p.body.data, type));
  else if (p.body?.attachmentId && !mime.startsWith('text/')) {
    c.pieces = true;
    c.liste.push(decrire(p, mime, false));
  } else if (mime === 'text/calendar') {
    // Revue finale (2026-11-17) : une partie calendrier sans nom n'est jamais ignorée en silence ; hors invitation pure, elle est une pièce et la
    // demande reste à l'équipe (piece_jointe_inattendue). Dans une invitation pure, estPieceAgenda la compte comme pièce d'agenda.
    c.pieces = true;
    c.liste.push(decrire(p, mime, false));
  }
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
        return decoderSelonEtiquette(octets, charset);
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

export const HTML_MAX = 200_000;

// Caractères qu'aucun client n'affiche mais qu'un modèle de langue lit : étiquettes Unicode (U+E0000 à U+E007F, le vecteur
// d'injection invisible) et caractères de format (\p{Cf}), hors ZWJ et ZWNJ (émojis composés, écritures). Tous sont retirés ;
// seuls les étiquettes, ou plus de CF_MAX autres caractères de format, sont signalés : les webmails glissent couramment
// U+200B, U+00AD ou des marques de direction dans un message ordinaire.
const ETIQUETTES = /[\u{E0000}-\u{E007F}]/gu;
const FORMAT = /(?![\u200C\u200D])\p{Cf}/gu;
const CF_MAX = 10;

// Place des caractères invisibles retirés (2026-11-15, fils réels à veto `texte_masque`) : rang du PREMIER et du DERNIER d'entre eux (étiquette, ou
// format hors U+FEFF de tête), même définition que le rang d'un bloc masqué (situer) ; le rang ne compte ni blancs ni caractères de format, il vaut
// donc dans le texte d'où ils sont retirés. Les rembourrages de pré-en-tête des notifications (Shopify) dépassent CF_MAX : tous situés dans
// l'original cité de la boutique (premier ET dernier, les rangs croissent), ils n'y donnent rien à lire (jobs/entree.ts, P2). Un seul invisible
// hors de l'original (texte de la cliente, en-tête, signature lue sous la citation) garde le veto, même si le premier est dans l'original.
const INVISIBLE = /[\u{E0000}-\u{E007F}]|(?![\u200C\u200D])\p{Cf}/u;
interface PlaceInvisibles extends Place { rangDernier: number | null }
function placeDesInvisibles(texte: string): PlaceInvisibles {
  const cs = [...texte];
  let rang = 0;
  let ecritSurLaLigne = false;
  let premier: Place | null = null;
  let dernier = 0;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i]!;
    if (INVISIBLE.test(c) && !(i === 0 && c === '\uFEFF')) {
      if (premier === null) {
        let suivi = false;
        for (let j = i + 1; j < cs.length && cs[j] !== '\n'; j++) if (COMPTE.test(cs[j]!)) { suivi = true; break; }
        premier = { rang, enTeteDeLigne: !ecritSurLaLigne && suivi };
      }
      dernier = rang;
      continue;
    }
    if (c === '\n') ecritSurLaLigne = false;
    else if (COMPTE.test(c)) {
      rang++;
      ecritSurLaLigne = true;
    }
  }
  return premier === null ? { rang, enTeteDeLigne: false, rangDernier: rang } : { ...premier, rangDernier: dernier };
}

function retirerInvisibles(texte: string): { texte: string; invisibles: boolean; place: PlaceInvisibles } {
  const etiquettes = texte.match(ETIQUETTES)?.length ?? 0;
  const sansEtiquettes = texte.replace(ETIQUETTES, '');
  const format = sansEtiquettes.replace(/^\uFEFF/, '').match(FORMAT)?.length ?? 0;
  const invisibles = etiquettes > 0 || format > CF_MAX;
  return { texte: sansEtiquettes.replace(FORMAT, ''), invisibles, place: invisibles ? placeDesInvisibles(texte) : { rang: 0, enTeteDeLigne: false, rangDernier: 0 } };
}

// Textes lus pour une invitation pure : le texte retenu et, quand un text/plain a écarté le HTML, le texte visible de ce HTML (une partie
// HTML hors de l'alternative n'était jamais lue). Un HTML trop long ou qui masque du texte : refus (échec fermé, liste vide impossible).
function textesAgenda(plain: string, brutHtml: string, retenu: string): string[] {
  if (!plain || brutHtml.trim() === '') return [retenu];
  if (brutHtml.length > HTML_MAX) return [retenu, '?'];
  const h = separerMasque(brutHtml);
  return [retenu, retirerInvisibles(h.visible).texte, ...(h.masque.trim() === '' ? [] : ['?'])];
}

export function decoderMessage(brut: BrutMessage): MessageGmail {
  const payload = brut.payload ?? {};
  const entetes: Record<string, string> = {};
  for (const h of payload.headers ?? []) {
    const cle = h.name.toLowerCase();
    if (ENTETES_UTILES.has(cle) && !(cle in entetes)) entetes[cle] = h.value;
  }
  const c: Collecte = { plain: [], html: [], pieces: false, liste: [], noms: [], calendrier: false, ics: [] };
  parcourir(payload, c);
  const { texte: plain, invisibles: invisiblesPlain, place: placePlain } = retirerInvisibles(c.plain.join('\n').trim());
  const brutHtml = c.html.join('\n');
  // Au-delà de HTML_MAX, parse5 peut coûter des dizaines de secondes (balises jamais fermées) : lecture prudente, sans analyse.
  const html = plain ? null : brutHtml.length > HTML_MAX
    ? { visible: '', masque: 'html trop long pour être lu', masques: [{ texte: 'html trop long pour être lu', rang: null }] }
    : separerMasque(brutHtml);
  const visibleHtml = html === null ? null : retirerInvisibles(html.visible);
  const invisibles = invisiblesPlain || (visibleHtml?.invisibles ?? false);
  // Invisibles d'un text/plain vide remplacé par le HTML : leur place n'est pas dans le texte rendu, masque sans place.
  const placeInvisibles = html === null ? placePlain : invisiblesPlain ? { rang: null, enTeteDeLigne: false, rangDernier: null } : visibleHtml!.place;
  return {
    id: brut.id,
    labelIds: brut.labelIds ?? [],
    date: Number(brut.internalDate ?? 0),
    entetes,
    de: analyserAdresse(entetes.from ?? ''),
    repondreA: entetes['reply-to'] ? analyserAdresse(entetes['reply-to']) : null,
    a: entetes.to ? analyserAdresses(entetes.to) : [],
    objet: decoderMotsEncodes(entetes.subject ?? ''),
    texte: visibleHtml === null ? plain : visibleHtml.texte,
    // Un caractère invisible (étiquette Unicode, format) est retiré du texte et signalé : c'est un masque, en text/plain aussi.
    texteMasque: [html?.masque ?? '', invisibles ? 'caractères invisibles retirés' : ''].filter(Boolean).join('\n'),
    // Masque des invisibles : situé (places du premier et du dernier), marqué `invisibles` (sans place pour la vue s'il garde le veto, P5).
    masques: [...(html?.masques ?? []), ...(invisibles ? [{ texte: 'caractères invisibles retirés', ...placeInvisibles, invisibles: true as const }] : [])],
    piecesJointes: c.pieces,
    pieces: c.liste,
    nomsPieces: [...new Set(c.noms.flatMap((n) => [n, assainirNomPiece(n)]).filter((n) => n !== ''))],
    ...(signatureValide(cleDuProcessus(), entetes[ENTETE_SIGNATURE], entetes['message-id'], entetes['reply-to'] ? analyserAdresse(entetes['reply-to']).adresse : undefined,
      decoderMotsEncodes(entetes.subject ?? ''))
      ? { formulaireSigne: true as const }
      : {}),
    ...(c.calendrier && c.liste.every(estPieceAgenda) && sansQuestionPropre(decoderMotsEncodes(entetes.subject ?? ''), visibleHtml === null ? plain : visibleHtml.texte) &&
      invitationPure(decoderMotsEncodes(entetes.subject ?? ''), textesAgenda(plain, brutHtml, visibleHtml === null ? plain : visibleHtml.texte), c.ics, analyserAdresse(entetes.from ?? '').nom)
      ? { invitationAgenda: true as const }
      : {}),
  };
}

export function decoderFil(brut: BrutFil): FilGmail {
  const messages = (brut.messages ?? []).map(decoderMessage).sort((a, b) => a.date - b.date);
  return { id: brut.id, messages, historyId: historyIdValide(brut.historyId) };
}

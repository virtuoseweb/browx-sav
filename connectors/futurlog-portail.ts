// Lecture des tickets du support Futurlog par le portail MyFuturLog (lecture seule). L'API officielle n'a aucune lecture de ticket (huit chemins
// candidats en v1 et v2 répondent 404, vérifié le 2026-11-22) ; le portail, lui, a une interface de données NON DOCUMENTÉE, relevée le 2026-11-22
// dans une session connectée (formes seulement, aucune valeur). Quatre chemins seulement : connexion, liste, détail, messages plus anciens (le contrôle de session
// IsAuthenticated existe mais n'est pas utilisé : une session refusée en cours de route se lit sur la réponse). Aucun réessai sur la connexion (un mot de passe refusé ne se rejoue pas), aucune écriture (ni réponse, ni ticket nouveau :
// un message écrit par l'équipe part par l'API officielle, jobs/tickets-manuels.ts).
// FIL-FUTURLOG-1218 (Brow.X, 2026-12-18 : « on doit pouvoir voir le fil reconstitué de futurlog comme gmail ») : le corps (`Body`) des messages PUBLICS est
// lu et rendu (echanges), comme les fils Gmail gardés en clair (décision du 2026-12-15) ; il va en base (store/messages-portail.ts), jamais au journal ni au
// routeur. L'objet et la description du ticket ne sont toujours pas gardés ; de `User`, seuls trois booléens sont lus (CHAMPS_AUTEUR_FUTURLOG). Le cookie de session reste dans
// l'objet Session : jamais dans un message d'erreur ni un journal ; le mot de passe n'entre jamais dans une URL.
import { createHash } from 'node:crypto';
import { normaliserNumero, numerosDuTitre } from './futurlog.ts';

const DELAI_MAX_APPEL_MS = 15_000;
export const URL_PORTAIL_DEFAUT = 'https://my.futurlog.com';
export const LIMITE_PAGE_PORTAIL = 10; // corps de liste relevé le 2026-11-22 (Limit: 10)

export interface ConfigPortail {
  baseUrl: string; // https://my.futurlog.com
  login: string;
  motDePasse: string;
  // Identifiant numérique du marchand (en-tête MerchantId). null : découvert après la connexion (decouvrirMarchand, GET /api/Merchant/GetAll).
  marchandId: string | null;
  codeMarchand?: string | null; // FUTURLOG_MERCHANT_CODE : choisit le marchand découvert par son code, s'il y en a un
  fetch?: typeof fetch; // injectable pour les tests ; sinon le fetch global
  pause?: (ms: number) => Promise<void>; // attente entre deux essais d'une lecture (lireDonnees) ; injectable pour les tests
}

// Codes courts seulement : `connexion_refusee` (pas de cookie de session, ou `Error` dans la réponse), `session_expiree` (401, 403 ou redirection en
// cours de route), `reseau`, `delai`, `forme_inattendue`, `refus` (`Error` non nul sur une lecture), `HTTP_<n>`, `config_invalide`,
// `marchand_introuvable` (découverte du marchand sans réponse sûre).
// `lieu` (forme inattendue, HTTP en échec) : où la lecture a échoué et, pour une forme, ce qui a été reçu, sans aucune valeur (voir `apercu`). Va au journal, jamais en base.
export class ErreurPortail extends Error {
  code: string;
  lieu: string | null;
  constructor(code: string, lieu: string | null = null) {
    super(`portail Futurlog : ${code}`);
    this.name = 'ErreurPortail';
    this.code = code;
    this.lieu = lieu;
  }
}

// Description d'une valeur reçue sans son contenu : type ; pour un objet, ses clés (noms de champs de l'interface, au plus 30) ; pour un tableau, sa
// taille et l'aperçu du premier élément ; pour un texte, sa longueur et sa silhouette (chiffres en 9, lettres en a, 30 caractères au plus).
export function apercu(v: unknown, profondeur = 0): string {
  if (v === null) return 'null';
  if (v === undefined) return 'absent';
  if (Array.isArray(v)) return `tableau(${v.length})${v.length > 0 && profondeur < 1 ? `[${apercu(v[0], profondeur + 1)}]` : ''}`;
  if (typeof v === 'object') return `objet{${Object.keys(v).filter((k) => /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(k)).slice(0, 30).join(',')}}`;
  if (typeof v === 'string') return `texte(${v.length}):${v.slice(0, 30).replace(/\d/g, '9').replace(/\p{L}/gu, 'a')}`;
  if (typeof v === 'number') return Number.isInteger(v) ? 'entier' : 'nombre';
  return typeof v;
}

// Statut normalisé : `open` en cours chez Futurlog, `pending` en attente de notre réponse, `hold` en attente côté Futurlog (tiers), `solved` et
// `closed` résolu ; toute autre valeur : `autre`, jamais une exception.
export const STATUTS_PORTAIL = ['en_cours', 'attente_nous', 'attente_futurlog', 'resolu', 'autre'] as const;
export type StatutPortail = (typeof STATUTS_PORTAIL)[number];
const STATUT_DE: Readonly<Record<string, StatutPortail>> = { open: 'en_cours', pending: 'attente_nous', hold: 'attente_futurlog', solved: 'resolu', closed: 'resolu' };

export interface TicketPortail {
  ticket: string; // Id du ticket Futurlog, en chiffres
  statut: StatutPortail;
  statutBrut: string; // valeur reçue bornée à un code sûr (/^[a-z_]{1,20}$/), sinon `illisible`
  commande: string | null; // n° de commande lié ('#15400'), seulement s'il est unique parmi les références de type `order` ; à défaut, celui du titre (commandeDuTitre)
  // Lot du 2026-11-23 (98 tickets réels sur 444 sans référence liée, n° dans le titre) : 'titre' : aucune référence `order`, le n° vient du titre (un seul) ;
  // 'ecart' : la référence liée et le titre se contredisent (la référence l'emporte). Absent : aucun des deux cas.
  commandeDuTitre?: 'titre' | 'ecart';
  creeLe: Date;
  majLe: Date; // UpdatedAt : un changement fait relire le détail
  messages: number; // TotalRequestMessages
}

export interface DernierMessagePortail {
  le: Date;
  auteur: 'futurlog' | 'marchand'; // auteurDuMessage : un des CHAMPS_AUTEUR_FUTURLOG à true
  empreinte: string; // sha256 de l'Id et de la date du message, jamais du corps
}

// Message public d'un ticket (FIL-FUTURLOG-1218) : texte tel que le portail l'affiche (borné à TEXTE_MESSAGE_MAX), nombre de pièces jointes (jamais leur contenu).
export const TEXTE_MESSAGE_MAX = 20_000;
export interface MessagePortail {
  id: string;
  le: Date;
  auteur: 'futurlog' | 'marchand';
  texte: string;
  pieces: number;
}

export interface DetailPortail extends TicketPortail {
  dernierMessage: DernierMessagePortail | null; // dernier message public ; null : aucun
  echanges: MessagePortail[]; // messages publics lus, du plus ancien au plus récent (les plus anciens arrivent par lireTicket, GetOlderMessages)
  curseurAnciens: string | null; // OlderMessagesCursor : des messages plus anciens restent à lire
  // ALERTES-1219 : messages publics écartés faute d'auteur lisible (`User` nul et `AuthorId` inconnu des autres messages du ticket) ; `dernierInconnu` :
  // le plus récent des messages publics en fait partie (le « dernier message » gardé est alors celui d'avant).
  auteursInconnus: number;
  dernierInconnu: boolean;
}

export interface Session {
  cookie: string; // « nom=valeur; nom2=valeur2 », jamais journalisé
}

// Corps de la connexion : `{ Email, Password, Remember }`, lu le 2026-11-23 dans le code public du portail (formulaire de connexion, onSubmit) après un
// premier essai réel refusé avec `{ Login, Password }`. `Remember` faux : la session ne sert qu'à ce passage.
export function corpsConnexion(login: string, motDePasse: string): Record<string, string | boolean> {
  return { Email: login, Password: motDePasse, Remember: false };
}

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const forme = (lieu: string, v?: unknown): ErreurPortail => new ErreurPortail('forme_inattendue', `${lieu}=${apercu(v)}`);

function base(config: ConfigPortail): string {
  const b = config.baseUrl.replace(/\/+$/, '');
  if (!/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(b) || (config.marchandId !== null && !/^\d{1,12}$/.test(config.marchandId))) throw new ErreurPortail('config_invalide');
  return b;
}

// Date reçue : ISO 8601 avec ou sans fuseau. Sans fuseau, lue en UTC (confirmé le 2026-12-23 : 20 de nos messages, une seconde d'écart au plus
// entre leur envoi et leur date au portail). Illisible : forme inattendue, jamais une date inventée.
const DATE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,7})?(Z|[+-]\d{2}:?\d{2})?$/;
export function datePortail(v: unknown, lieu = 'date'): Date {
  if (typeof v !== 'string' || !DATE_ISO.test(v)) throw forme(lieu, v);
  const avecFuseau = /(Z|[+-]\d{2}:?\d{2})$/.test(v) ? v : `${v}Z`;
  // Plus de trois décimales (format .NET) : tronquées à la milliseconde.
  const d = new Date(avecFuseau.replace(/(\.\d{3})\d+/, '$1'));
  if (Number.isNaN(d.getTime())) throw forme(lieu, v);
  return d;
}

function entierPositif(v: unknown, lieu: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw forme(lieu, v);
  return v;
}

function statutDe(v: unknown): { statut: StatutPortail; statutBrut: string } {
  const brut = typeof v === 'string' && /^[a-z_]{1,20}$/.test(v.trim().toLowerCase()) ? v.trim().toLowerCase() : 'illisible';
  return { statut: Object.hasOwn(STATUT_DE, brut) ? STATUT_DE[brut]! : 'autre', statutBrut: brut };
}

function commandeDe(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (!Array.isArray(v)) throw forme('ticket.LinkedReferences', v);
  const numeros = new Set<string>();
  for (const r of v) {
    if (!estObjet(r)) throw forme('ticket.LinkedReferences[]', r);
    if (r.Type !== 'order' || typeof r.Label !== 'string') continue;
    const n = normaliserNumero(r.Label);
    if (n !== null && /^#[A-Z0-9-]{1,20}$/.test(n)) numeros.add(n); // libellé hors forme : ignoré (jamais gardé en base)
  }
  return numeros.size === 1 ? [...numeros][0]! : null; // deux commandes liées : aucune retenue (jamais un rattachement deviné)
}

// Une référence de type `order` est liée (même illisible, ou deux) : le titre ne la remplace jamais.
const aUneReferenceOrder = (v: unknown): boolean => Array.isArray(v) && v.some((r) => estObjet(r) && r.Type === 'order');

// Un élément de la liste ou du détail, champ par champ : Description et tout texte libre ne sont jamais lus ; Subject n'est lu QUE pour en extraire les n° de
// commande (numerosDuTitre, formes sûres), jamais gardé, journalisé ni stocké. Sans référence `order` liée : un seul n° au titre est retenu, plusieurs aucun.
// Référence liée et titre en désaccord : la référence l'emporte, l'écart est marqué (compté par jobs/portail-futurlog.ts).
export function ticketDe(brut: unknown): TicketPortail {
  if (!estObjet(brut)) throw forme('ticket', brut);
  const id = entierPositif(brut.Id, 'ticket.Id');
  if (id === 0) throw forme('ticket.Id', 0);
  const msgs = brut.SupportRequestMessages;
  if (!estObjet(msgs)) throw forme(`ticket.SupportRequestMessages(ticket=${apercu(brut)})`, msgs);
  const liee = commandeDe(brut.LinkedReferences);
  const titre = typeof brut.Subject === 'string' ? numerosDuTitre(brut.Subject) : [];
  const duTitre = liee === null && !aUneReferenceOrder(brut.LinkedReferences) && titre.length === 1 ? titre[0]! : null;
  const ecart = liee !== null && titre.length > 0 && !titre.includes(liee);
  return {
    ticket: String(id), ...statutDe(brut.Status), commande: liee ?? duTitre,
    ...(duTitre !== null ? { commandeDuTitre: 'titre' as const } : ecart ? { commandeDuTitre: 'ecart' as const } : {}),
    creeLe: datePortail(brut.CreatedAt, 'ticket.CreatedAt'), majLe: datePortail(brut.UpdatedAt, 'ticket.UpdatedAt'),
    messages: entierPositif(msgs.TotalRequestMessages, `ticket.TotalRequestMessages(messages=${apercu(msgs)})`),
  };
}

// Auteur d'un message (mesure du 2026-11-23 sur 2 353 messages réels : `IsLogisticProvider` vaut false pour TOUS les auteurs, agents Futurlog compris ;
// les agents Futurlog portent `IsSuperAdmin` et `IsExtendedOperationsUser` à true, les comptes de la boutique les deux à false ; `IsAdmin` vaut true des deux
// côtés, jamais lu). `futurlog` si l'un des trois champs vaut true, sinon `marchand`. Un champ présent non booléen, ou aucun des trois présent : forme
// inattendue (jamais un auteur deviné). Ni e-mail, ni nom, ni autre champ de `User` n'est lu.
export const CHAMPS_AUTEUR_FUTURLOG = ['IsLogisticProvider', 'IsExtendedOperationsUser', 'IsSuperAdmin'] as const;
export function auteurDuMessage(m: Record<string, unknown>): 'futurlog' | 'marchand' {
  const u = m.User;
  if (!estObjet(u)) throw forme(`detail.message.User(message=${apercu(m)})`, u);
  let present = false;
  let futurlog = false;
  for (const c of CHAMPS_AUTEUR_FUTURLOG) {
    if (u[c] === undefined) continue;
    if (typeof u[c] !== 'boolean') throw forme(`detail.message.User.${c}`, u[c]);
    present = true;
    futurlog ||= u[c] === true;
  }
  if (!present) throw forme(`detail.message.User(champs_auteur_absents)`);
  return futurlog ? 'futurlog' : 'marchand';
}

// Messages publics d'une page (détail ou GetOlderMessages). Du message : Id, CreatedAt, Public, Body (texte, borné), le nombre d'Attachments et les
// champs d'auteur de `User` (auteurDuMessage) ; le reste de `User` jamais. Une note interne (Public faux) n'est jamais lue, son auteur non plus.
// ALERTES-1219 (production, 17 et 18 décembre 2026 : un message à `User` nul arrêtait TOUT le relevé, `forme_inattendue`) : `User` nul ou absent
// n'est plus une forme inattendue. L'auteur est alors celui d'un autre message de la même page qui porte le même `AuthorId` (même compte, même côté) ;
// sans cela le message est écarté et compté (`inconnus`), jamais attribué au hasard. Un `User` présent mais illisible reste une forme inattendue.
type Auteur = 'futurlog' | 'marchand';
interface MessageSansAuteur extends Omit<MessagePortail, 'auteur'> { cle: string | null } // `cle` : AuthorId, pour une attribution par une autre page du même ticket
interface PageMessages { lus: MessagePortail[]; inconnus: MessageSansAuteur[]; auteurs: Map<string, Auteur> }
const cleAuteur = (m: Record<string, unknown>): string | null =>
  ((typeof m.AuthorId === 'number' && Number.isSafeInteger(m.AuthorId)) || (typeof m.AuthorId === 'string' && /^[A-Za-z0-9-]{1,60}$/.test(m.AuthorId)) ? String(m.AuthorId) : null);
function pageDeMessages(liste: unknown, lieu: string, connus: ReadonlyMap<string, Auteur> = new Map()): PageMessages {
  const page: PageMessages = { lus: [], inconnus: [], auteurs: new Map(connus) };
  if (liste === null || liste === undefined) return page;
  if (!Array.isArray(liste)) throw forme(lieu, liste);
  const publics: Record<string, unknown>[] = [];
  for (const m of liste) {
    if (!estObjet(m)) throw forme(`${lieu}[]`, m);
    if (m.Public === false) continue;
    publics.push(m);
    if (m.User === null || m.User === undefined) continue;
    const cle = cleAuteur(m);
    if (cle !== null) page.auteurs.set(cle, auteurDuMessage(m));
  }
  for (const m of publics) {
    const id = String(entierPositif(m.Id, `${lieu}.Id`));
    const le = datePortail(m.CreatedAt, `${lieu}.CreatedAt`);
    const cle = cleAuteur(m);
    const auteur = m.User === null || m.User === undefined ? (cle === null ? undefined : page.auteurs.get(cle)) : auteurDuMessage(m);
    const texte = typeof m.Body === 'string' ? m.Body.replace(/\r\n?/g, '\n').slice(0, TEXTE_MESSAGE_MAX) : '';
    const pieces = Array.isArray(m.Attachments) ? m.Attachments.length : 0;
    if (auteur === undefined) page.inconnus.push({ id, le, texte, pieces, cle });
    else page.lus.push({ id, le, auteur, texte, pieces });
  }
  return page;
}
// Messages sans auteur dont le compte (`AuthorId`) est maintenant connu par une autre page du ticket : attribués ; les autres restent écartés.
function attribuer(inconnus: readonly MessageSansAuteur[], auteurs: ReadonlyMap<string, Auteur>): { lus: MessagePortail[]; restants: MessageSansAuteur[] } {
  const lus: MessagePortail[] = [];
  const restants: MessageSansAuteur[] = [];
  for (const { cle, ...m } of inconnus) {
    const auteur = cle === null ? undefined : auteurs.get(cle);
    if (auteur === undefined) restants.push({ ...m, cle });
    else lus.push({ ...m, auteur });
  }
  return { lus, restants };
}
const curseurDe = (v: unknown): string | null => (typeof v === 'string' && /^[A-Za-z0-9+/=_.:-]{1,200}$/.test(v) ? v : null);
const chronologique = (a: MessagePortail, b: MessagePortail): number => a.le.getTime() - b.le.getTime() || Number(a.id) - Number(b.id);

// Détail : le ticket, ses messages publics et son dernier message public (date la plus récente, puis Id).
export function detailDe(brut: unknown): DetailPortail {
  return detailEtAuteurs(brut).detail;
}
function detailEtAuteurs(brut: unknown): { detail: DetailPortail; page: PageMessages } {
  const t = ticketDe(brut);
  const conteneur = (brut as { SupportRequestMessages: Record<string, unknown> }).SupportRequestMessages;
  const page = pageDeMessages(conteneur.SupportRequestMessages, 'detail.message');
  const echanges = page.lus.sort(chronologique);
  return { detail: { ...t, ...dernierDe(t.ticket, echanges, page.inconnus), echanges, curseurAnciens: curseurDe(conteneur.OlderMessagesCursor) }, page };
}
// Dernier message public lu, et ce que les messages sans auteur lisible en disent : leur nombre, et si le plus récent des messages publics en est un.
function dernierDe(ticket: string, echanges: readonly MessagePortail[], inconnus: readonly Pick<MessagePortail, 'id' | 'le'>[]): Pick<DetailPortail, 'dernierMessage' | 'auteursInconnus' | 'dernierInconnu'> {
  const dernier = echanges.at(-1) ?? null;
  const dernierInconnu = inconnus.some((i) => dernier === null || i.le.getTime() > dernier.le.getTime() || (i.le.getTime() === dernier.le.getTime() && Number(i.id) > Number(dernier.id)));
  return {
    dernierMessage: dernier === null ? null : {
      le: dernier.le, auteur: dernier.auteur, empreinte: createHash('sha256').update(`${ticket}:${dernier.id}:${dernier.le.toISOString()}`).digest('hex'),
    },
    auteursInconnus: inconnus.length, dernierInconnu,
  };
}

async function appeler(config: ConfigPortail, url: string, init: RequestInit): Promise<Response> {
  const f = config.fetch ?? globalThis.fetch;
  try {
    return await f(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(DELAI_MAX_APPEL_MS) });
  } catch (e) {
    throw new ErreurPortail(e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'delai' : 'reseau');
  }
}

async function json(res: Response, lieu: string): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    throw new ErreurPortail('forme_inattendue', `${lieu}=pas_du_json(${(res.headers.get('content-type') ?? 'sans_type').split(';')[0]!.slice(0, 40)})`);
  }
}

// Connexion : une seule tentative. Cookie de session lu sur Set-Cookie (nom=valeur seuls) ; sans cookie, ou `Error` non nul : connexion refusée.
export async function ouvrirSession(config: ConfigPortail): Promise<Session> {
  const url = `${base(config)}/api/User/LogIn`;
  const res = await appeler(config, url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(corpsConnexion(config.login, config.motDePasse)),
  });
  if (res.status === 401 || res.status === 403) throw new ErreurPortail('connexion_refusee');
  if (!res.ok) throw new ErreurPortail(`HTTP_${res.status}`);
  const corps = await res.json().catch(() => null);
  if (estObjet(corps) && corps.Error !== undefined && corps.Error !== null) throw new ErreurPortail('connexion_refusee');
  const paires = res.headers.getSetCookie().map((c) => c.split(';')[0]!.trim()).filter((c) => /^[^=\s]+=[^\s]+$/.test(c));
  if (paires.length === 0) throw new ErreurPortail('connexion_refusee');
  return { cookie: paires.join('; ') };
}

function entetes(config: ConfigPortail, s: Session, avecCorps: boolean): Record<string, string> {
  if (config.marchandId === null) throw new ErreurPortail('marchand_introuvable'); // jamais une lecture sans marchand : decouvrirMarchand d'abord
  return { ...(avecCorps ? { 'Content-Type': 'application/json' } : {}), Accept: 'application/json', MerchantId: config.marchandId, IsTest: 'false', Cookie: s.cookie };
}

// Marchand du compte, quand FUTURLOG_PORTAIL_MARCHAND_ID est absent (Simon, 2026-11-23) : `GET /api/Merchant/GetAll?isTest=false` après la connexion.
// Choix : le marchand dont le code (`Code`) égale FUTURLOG_MERCHANT_CODE si un
// code est donné et que les marchands en portent un ; sinon l'unique marchand ; sinon `marchand_introuvable` (jamais un marchand deviné). Rend l'Id.
export async function decouvrirMarchand(config: ConfigPortail, s: Session): Promise<string> {
  const res = await appeler(config, `${base(config)}/api/Merchant/GetAll?isTest=false`, { method: 'GET', headers: { Accept: 'application/json', IsTest: 'false', Cookie: s.cookie } });
  if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) throw new ErreurPortail('session_expiree');
  if (!res.ok) throw new ErreurPortail(`HTTP_${res.status}`);
  const corps = await json(res, 'marchands');
  // Forme relevée le 2026-11-23 (premier relevé réel) : un tableau nu `[{ Id, Code, ... }]`. L'enveloppe `{ Data, Error }` reste acceptée.
  let liste: unknown = corps;
  if (estObjet(corps)) {
    if (corps.Error !== undefined && corps.Error !== null) throw new ErreurPortail('refus');
    liste = corps.Data;
  }
  if (!Array.isArray(liste)) throw forme('marchands', corps);
  const marchands = liste.filter(estObjet);
  const code = config.codeMarchand?.trim() || null;
  const avecCode = marchands.filter((m) => typeof m.Code === 'string');
  const retenus = code !== null && avecCode.length > 0 ? avecCode.filter((m) => m.Code === code) : marchands;
  if (retenus.length !== 1) throw new ErreurPortail('marchand_introuvable');
  const id = String(retenus[0]!.Id ?? '');
  if (!/^\d{1,12}$/.test(id)) throw new ErreurPortail('marchand_introuvable');
  return id;
}

// Lecture de données : 401, 403 ou redirection (page de connexion) : session expirée ; `Error` non nul : refus ; sinon `Data`.
// ALERTES-1219 (production, 16 au 18 décembre 2026 : un seul HTTP 500 sur les 60 pages de la liste perdait tout le relevé, 4 passages) : une lecture
// en panne passagère (HTTP 5xx, réseau, délai) est rejouée, ESSAIS_LECTURE fois au plus, après PAUSES_LECTURE_MS. Lectures seules (liste, détail,
// messages anciens) : les rejouer ne change rien chez Futurlog. La connexion reste à une seule tentative.
export const PAUSES_LECTURE_MS = [1_000, 4_000] as const;
export const ESSAIS_LECTURE = PAUSES_LECTURE_MS.length + 1;
const passagere = (e: unknown): boolean => e instanceof ErreurPortail && (/^HTTP_5\d\d$/.test(e.code) || e.code === 'reseau' || e.code === 'delai');
async function lireDonnees(config: ConfigPortail, url: string, init: RequestInit, lieu: string): Promise<unknown> {
  for (let essai = 1; ; essai++) {
    try {
      return await lireUneFois(config, url, init, lieu);
    } catch (e) {
      if (!passagere(e) || essai >= ESSAIS_LECTURE) throw e;
      await (config.pause ?? ((ms: number) => new Promise<void>((r) => { setTimeout(r, ms); })))(PAUSES_LECTURE_MS[essai - 1]!);
    }
  }
}
async function lireUneFois(config: ConfigPortail, url: string, init: RequestInit, lieu: string): Promise<unknown> {
  const res = await appeler(config, url, init);
  if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) throw new ErreurPortail('session_expiree');
  if (!res.ok) throw new ErreurPortail(`HTTP_${res.status}`, lieu); // le lieu (liste et sa page, détail, messages anciens) va au journal, jamais en base
  const corps = await json(res, lieu);
  if (!estObjet(corps)) throw forme(lieu, corps);
  if (corps.Error !== undefined && corps.Error !== null) throw new ErreurPortail('refus');
  if (!estObjet(corps.Data)) throw forme(`${lieu}.Data(racine=${apercu(corps)})`, corps.Data);
  return corps.Data;
}

// Liste paginée, au plus `pagesMax` pages de LIMITE_PAGE_PORTAIL tickets, dans l'ordre rendu par le portail : création décroissante, mesurée le
// 2026-12-23 sur 450 tickets lus (n° 101087 et plus lus, 101075 et moins non lus ; les dates de mise à jour se chevauchent), jamais documentée. Arrêt sur une page courte ou vide, ou à `pagesMax`, JAMAIS sur le total : `TotalRequests`
// annonçait 49 quand le portail rendait au moins 500 tickets (mesure du 2026-11-23), il est lu (forme) mais ne borne rien. `suiteInconnue` : arrêt à
// `pagesMax` sur une page pleine, le nombre de pages restantes est inconnu.
// PORTAIL-PAGE-EN-PANNE-1223 (production, 23 décembre 2026 : la page 53 en HTTP 500 trois fois de suite perdait les 52 lues) : une panne passagère qui dure sur une
// page arrête la lecture là et garde les pages d'avant (`pageEnPanne`). Première page, session expirée, refus ou forme inattendue : arrêt, comme avant.
export const PAGES_ENSEMBLE = 4;
export async function listerTickets(config: ConfigPortail, s: Session, pagesMax: number): Promise<{ tickets: TicketPortail[]; total: number; suiteInconnue: boolean; pageEnPanne: number | null }> {
  const url = `${base(config)}/api/SupportRequest/GetAllSupportRequests`;
  const tickets: TicketPortail[] = [];
  let total = 0;
  let pageEnPanne: number | null = null;
  const lirePage = async (page: number): Promise<unknown[]> => {
    const data = await lireDonnees(config, url, {
      method: 'POST', headers: entetes(config, s, true),
      body: JSON.stringify({ Keywords: null, Limit: LIMITE_PAGE_PORTAIL, Page: page, Reference: null, SortOrder: null, Status: 'all', Subject: null }),
    }, `liste(page ${page})`) as Record<string, unknown>;
    if (!Array.isArray(data.SupportRequests)) throw forme(`liste.SupportRequests(data=${apercu(data)})`, data.SupportRequests);
    total = entierPositif(data.TotalRequests, `liste.TotalRequests(data=${apercu(data)})`);
    return data.SupportRequests;
  };
  // Réunion du 21/12 (« la lecture de Futurlog est trop longue ») : la première page seule, puis PAGES_ENSEMBLE pages à la fois. Lectures seules ; l'ordre
  // des tickets reste celui des pages, et l'arrêt reste la première page courte.
  let finie = false;
  for (let page = 1; page <= pagesMax && !finie && pageEnPanne === null;) {
    const lot = Array.from({ length: page === 1 ? 1 : Math.min(PAGES_ENSEMBLE, pagesMax - page + 1) }, (_, i) => page + i);
    for (const [i, lue] of (await Promise.allSettled(lot.map(lirePage))).entries()) {
      if (finie) break;
      if (lue.status === 'rejected') {
        if (lot[i] === 1 || !passagere(lue.reason)) throw lue.reason;
        pageEnPanne = lot[i]!;
        break;
      }
      const brutes = lue.value;
      for (const t of brutes) tickets.push(ticketDe(t));
      finie = brutes.length < LIMITE_PAGE_PORTAIL;
    }
    page += lot.length;
  }
  const uniques = [...new Map(tickets.map((t) => [t.ticket, t])).values()]; // une page décalée entre deux lectures peut répéter un ticket
  return { tickets: uniques, total, suiteInconnue: !finie, pageEnPanne };
}

// Pages de messages plus anciens lues au plus (FIL-FUTURLOG-1218) : au-delà, le fil garde ce qui est lu et `curseurAnciens` reste posé.
export const PAGES_ANCIENNES_MAX = 10;

export async function lireTicket(config: ConfigPortail, s: Session, ticket: string): Promise<DetailPortail> {
  if (!/^\d{1,12}$/.test(ticket)) throw new ErreurPortail('config_invalide');
  const data = await lireDonnees(config, `${base(config)}/api/SupportRequest/GetById?supportRequestId=${ticket}`, { method: 'GET', headers: entetes(config, s, false) }, 'detail');
  const { detail: d, page } = detailEtAuteurs(data);
  if (d.ticket !== ticket) throw forme('detail.Id_different');
  let { auteurs, inconnus } = page;
  // Messages plus anciens (OlderMessagesCursor), comme le portail quand on remonte le fil : GET GetOlderMessages?supportRequestId&cursor, relevé dans le code
  // public du portail le 2026-12-18 (réponse `Data.SupportRequestMessages` et `Data.OlderMessagesCursor`).
  const vus = new Set([...d.echanges, ...inconnus].map((m) => m.id));
  for (let n = 0; d.curseurAnciens !== null && n < PAGES_ANCIENNES_MAX; n++) {
    const url = `${base(config)}/api/SupportRequest/GetOlderMessages?supportRequestId=${ticket}&cursor=${encodeURIComponent(d.curseurAnciens)}`;
    const anciens = await lireDonnees(config, url, { method: 'GET', headers: entetes(config, s, false) }, 'anciens') as Record<string, unknown>;
    const p = pageDeMessages(anciens.SupportRequestMessages, 'anciens.message', auteurs);
    auteurs = p.auteurs;
    const lus = p.lus.filter((m) => !vus.has(m.id));
    const sansAuteur = p.inconnus.filter((m) => !vus.has(m.id));
    for (const m of [...lus, ...sansAuteur]) vus.add(m.id);
    d.echanges = [...lus, ...d.echanges];
    inconnus = [...inconnus, ...sansAuteur];
    const suivant = curseurDe(anciens.OlderMessagesCursor);
    d.curseurAnciens = suivant === d.curseurAnciens || lus.length + sansAuteur.length === 0 ? null : suivant;
  }
  // Un compte sans `User` sur une page peut être nommé par une autre page du même ticket : attribution finale, puis le dernier message est relu.
  const a = attribuer(inconnus, auteurs);
  d.echanges = [...d.echanges, ...a.lus].sort(chronologique);
  Object.assign(d, dernierDe(d.ticket, d.echanges, a.restants));
  return d;
}

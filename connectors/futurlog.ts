// Connecteur Futurlog en lecture seule : GetShipments, GetOrderErrors et GetReturns (méthode GET seule), aucune dépendance. GetStocks, qui se lit
// par une autre méthode HTTP sans effet, vit à part (connectors/futurlog-stocks.ts) pour que ce fichier reste « GET seul » par construction.
// Authentification par en-têtes (mode 2) ; ni le login ni la clé n'entrent jamais dans l'URL ni dans un message d'erreur.
// Les noms de champs viennent de la documentation technique Futurlog (lue le 2026-11-10), pas encore d'un appel réel
// sur les listes de lignes : tout champ absent se normalise en null, jamais en valeur inventée.
import { delaiRetryAfter } from './gmail.ts';

export const reessaisFuturlog = { max: 4, attenteBaseMs: 500 };
// 120 s : GetShipments sur 60 jours a répondu en 47 s le 2026-11-30 (3 748 lignes après le Black Friday) ; à 30 s, tout passage échouait en `reseau`.
const DELAI_MAX_APPEL_MS = 120_000;

export class ErreurFuturlog extends Error {
  statut: number;
  code: string; // code court sûr (/^[A-Za-z0-9_]{1,60}$/), jamais le « Message » libre de Futurlog
  logId: number | null; // identifiant de journal Futurlog, à donner au support
  constructor(statut: number, message: string, code = 'inconnue', logId: number | null = null) {
    super(message);
    this.statut = statut;
    this.code = code;
    this.logId = logId;
  }
}

// Identifiants ou droits refusés : le système Futurlog s'arrête, aucun réessai (E_UNKNOWN_USER_OR_KEY, E_METHOD_NOT_ALLOWED,
// E_UNKNOWN_MERCHANT, HTTP 401 ou 403).
export class ErreurAuthFuturlog extends ErreurFuturlog {}

const CODES_AUTH = new Set(['E_UNKNOWN_USER_OR_KEY', 'E_METHOD_NOT_ALLOWED', 'E_UNKNOWN_MERCHANT']);
const CODE_SUR = /^[A-Za-z0-9_]{1,60}$/;

export interface ConfigFuturlog {
  baseUrl: string; // https://jws.futurlog.com
  merchantCode: string;
  login: string;
  apiKey: string;
  fetch?: typeof fetch; // injectable pour les tests ; sinon le fetch global
}

export interface LigneFuturlog {
  codeProduit: string | null;
  quantite: number | null; // unité Futurlog : le lot (1 × LL1274980 = un lot de 50)
}

export interface ColisFuturlog {
  transporteur: string | null; // CarrierCode, ex. MRE_24R
  numeroSuivi: string | null;
  urlSuivi: string | null;
  dateExpedition: string | null; // ShippingDate telle que reçue (yyyy-MM-dd), vide jusqu'à l'enlèvement
  etat: string | null;
  codeEtat: number | null;
  lignes: LigneFuturlog[] | null; // ParcelLines de ce colis ; null = non lues
}

export interface ExpeditionFuturlog {
  numero: string; // '#15400' (voir normaliserNumero)
  etat: string | null;
  codeEtat: number | null; // 1, 25, 30, 40, 55, 60, 70, 90 ; 6 = annulée
  colis: ColisFuturlog[];
  lignesCommande: LigneFuturlog[] | null; // OrderLines ; null = non lues
}

export const forme = (statut: number, logId: number | null = null): ErreurFuturlog =>
  new ErreurFuturlog(statut, 'Futurlog : réponse illisible (forme inattendue)', 'forme_inattendue', logId);

export const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

export function entier(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) ? v : null;
  if (typeof v === 'string' && /^-?\d{1,9}$/.test(v.trim())) return Number(v);
  return null;
}

// '15400', '#15400' et ' #15400 ' donnent '#15400' ; les lettres sont gardées (« #15400BIS » reste distinct de « #15400 »).
export function normaliserNumero(brut: string): string | null {
  const sans = brut.trim().replace(/^#/, '').trim();
  return sans === '' || /\s/.test(sans) ? null : `#${sans.toUpperCase()}`;
}

// N° de commande d'un titre de ticket (Simon, 2026-11-23 : « on a dans le titre des tickets existant lorsque sa concerne une commande le numéro de commande
// dans le titre ») : formes sûres seulement, 4 à 7 chiffres délimités, après « commande », « order », « cmd » (avec ou sans « n° »), après « # », ou en
// tête de titre suivis d'un tiret (« 15400 - Où est le colis ? », templates/futurlog-ticket-reclamation.md). Un nombre nu ailleurs (SKU, quantité) n'est
// jamais lu. Rend les n° normalisés ('#15400'), sans doublon ; le titre n'est jamais gardé.
const NUMERO_TITRE = /(?:\b(?:commande|order|cmd)\s*(?:n\s*[°º.o]?\s*|#\s*)?|#\s*|^\s*)(\d{4,7})(?!\d)/giu;
export function numerosDuTitre(titre: string): string[] {
  const vus = new Set<string>();
  for (const m of titre.matchAll(NUMERO_TITRE)) {
    const debut = m.index!;
    const enTete = titre.slice(0, debut).trim() === '' && !/^\s*#/.test(m[0]) && !/[a-z]/i.test(m[0]);
    // En tête sans marqueur : seulement « 15400 - … » (le tiret est exigé).
    if (enTete && !/^\s*[-–—:]/.test(titre.slice(debut + m[0].length))) continue;
    const n = normaliserNumero(m[1]!);
    if (n !== null) vus.add(n);
  }
  return [...vus];
}

function lignes(brut: unknown, champQuantite: string, logId: number | null): LigneFuturlog[] | null {
  if (brut === undefined || brut === null) return null;
  if (!Array.isArray(brut)) throw forme(200, logId);
  return brut.map((l) => {
    if (!estObjet(l)) throw forme(200, logId);
    return { codeProduit: texte(l.ProductCode), quantite: entier(l[champQuantite]) };
  });
}

function colis(brut: unknown, logId: number | null): ColisFuturlog[] {
  if (brut === undefined || brut === null) return [];
  if (!Array.isArray(brut)) throw forme(200, logId);
  return brut.map((c) => {
    if (!estObjet(c)) throw forme(200, logId);
    return {
      transporteur: texte(c.CarrierCode),
      numeroSuivi: texte(c.TrackingNumber),
      urlSuivi: texte(c.TrackingUrl),
      dateExpedition: texte(c.ShippingDate),
      etat: texte(c.State),
      codeEtat: entier(c.StateCode),
      lignes: lignes(c.ParcelLines, 'Quantity', logId),
    };
  });
}

function expedition(brut: unknown, logId: number | null): ExpeditionFuturlog {
  if (!estObjet(brut)) throw forme(200, logId);
  const numero = normaliserNumero(typeof brut.OrderNumber === 'string' ? brut.OrderNumber : '');
  // Une commande sans numéro lisible ne s'indexe pas : lecture incomplète, jamais ignorée en silence.
  if (numero === null) throw forme(200, logId);
  return {
    numero,
    etat: texte(brut.State),
    codeEtat: entier(brut.StateCode),
    colis: colis(brut.Parcels, logId),
    lignesCommande: lignes(brut.OrderLines, 'InitialQuantity', logId),
  };
}

// Erreur métier de Futurlog (HTTP 200, { Error: { Code }, LogId }) : levée avec un code sûr, jamais le « Message » libre. Partagée avec GetStocks.
export function leverRefusMetier(corps: Record<string, unknown>, logId: number | null): void {
  if (corps.Error === undefined || corps.Error === null) return;
  const brutCode = estObjet(corps.Error) ? corps.Error.Code : undefined;
  const code = typeof brutCode === 'string' && CODE_SUR.test(brutCode) ? brutCode : 'inconnue';
  const classe = CODES_AUTH.has(code) ? ErreurAuthFuturlog : ErreurFuturlog;
  throw new classe(200, `Futurlog a refusé la lecture (${code})`, code, logId);
}

// Corps déjà décodé : tableau nu, ou { Data, LogId }, ou { Error, LogId } (les erreurs métier arrivent en HTTP 200).
// Une liste omise (propriété nulle non sérialisée) vaut « aucune commande modifiée ».
export function normaliserReponse(corps: unknown): ExpeditionFuturlog[] {
  if (Array.isArray(corps)) return corps.map((e) => expedition(e, null));
  if (!estObjet(corps)) throw forme(200);
  const logId = typeof corps.LogId === 'number' ? corps.LogId : null;
  leverRefusMetier(corps, logId);
  const data = corps.Data;
  if (data === undefined || data === null) return [];
  if (!Array.isArray(data)) throw forme(200, logId);
  return data.map((e) => expedition(e, logId));
}

const attendre = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// Bornes d'un appel : délai et nombre de réessais. Défaut : celles du passage (GetShipments, décisif). Les relevés de l'écran (retours, stocks) ont
// les leurs, plus courtes : un relevé lent ne doit jamais allonger le passage jusqu'à son délai (.github/workflows/passage.yml).
export interface BornesAppel { delaiMs: number; essais: number }
export const BORNES_RELEVE: BornesAppel = { delaiMs: 60_000, essais: 1 };

// GET seulement, avec réessais sur erreur réseau, 429 et 5xx (Retry-After respecté, borné à 60 s).
async function lire(config: ConfigFuturlog, url: string, bornes?: BornesAppel): Promise<unknown> {
  const appeler = config.fetch ?? globalThis.fetch;
  const entetes = { 'X-FuturLog-Login': config.login, 'X-FuturLog-Key': config.apiKey, accept: 'application/json' };
  const delai = bornes?.delaiMs ?? DELAI_MAX_APPEL_MS;
  const essais = bornes?.essais ?? reessaisFuturlog.max;
  for (let tentative = 0; ; tentative++) {
    let res: Response | null = null;
    try {
      res = await appeler(url, { method: 'GET', headers: entetes, signal: AbortSignal.timeout(delai) });
    } catch {
      if (tentative >= essais) throw new ErreurFuturlog(0, 'Futurlog : réseau indisponible', 'reseau');
    }
    if (res) {
      if (res.ok) return res.json().catch(() => {
        throw forme(res.status);
      });
      const code = `HTTP_${res.status}`;
      if (res.status === 401 || res.status === 403) throw new ErreurAuthFuturlog(res.status, `Futurlog HTTP ${res.status}`, code);
      if ((res.status !== 429 && res.status < 500) || tentative >= essais) {
        throw new ErreurFuturlog(res.status, `Futurlog HTTP ${res.status}`, code);
      }
      const apres = delaiRetryAfter(res.headers.get('retry-after'));
      if (apres !== null) {
        await attendre(apres);
        continue;
      }
    }
    await attendre(reessaisFuturlog.attenteBaseMs * 2 ** tentative + Math.floor(Math.random() * 100));
  }
}

// Commandes modifiées depuis `depuisUtc` (le service filtre ensuite sur OrderNumber : l'API ne lit pas une commande seule).
export async function lireExpeditions(config: ConfigFuturlog, depuisUtc: Date): Promise<ExpeditionFuturlog[]> {
  if (Number.isNaN(depuisUtc.getTime())) throw new ErreurFuturlog(0, 'Futurlog : date de départ invalide', 'date_invalide');
  // Formats acceptés par Futurlog : yyyy-MM-dd ou yyyy-MM-ddTHH:mm:ss, en UTC, sans millisecondes ni fuseau.
  const depuis = depuisUtc.toISOString().slice(0, 19);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(depuis)) throw new ErreurFuturlog(0, 'Futurlog : date de départ invalide', 'date_invalide');
  const base = config.baseUrl.replace(/\/+$/, '');
  const url = `${base}/v2/Order/GetShipments/${encodeURIComponent(config.merchantCode)}/${depuis}`;
  return normaliserReponse(await lire(config, url));
}

// GetOrderErrors (lecture seule). Forme réelle mesurée le 2026-11-22 : { Data: [ { OrderNumber: "NNNNN", Brand: "", ErrorCode: "E_…", ErrorLabel: "…" } ], LogId }.
// Quand l'élément est un objet qui porte `OrderNumber` (texte ou entier), seul ce champ est lu : ErrorLabel ou ErrorCode ne font plus entrer de faux numéros.
// Un OrderNumber présent mais illisible (ni texte ni entier, ou sans suite de 4 à 7 chiffres) rend `null` (forme inconnue). Pour toute autre forme
// d'élément, le repli garde la sur-inclusion : on lit toutes les valeurs texte ou entières et on retient TOUTES les suites de 4 à 7 chiffres délimitées
// par des non-chiffres, normalisées en `#NNNN` (« BX-15432 » donne #15432). La sur-inclusion est le sens prudent : une commande de trop est tenue pour
// incomplète, jamais l'inverse. Un élément du repli sans candidate rend `null`. `[]` rend un ensemble vide : aucune erreur.
const SUITE_DE_CHIFFRES = /(?<!\d)\d{4,7}(?!\d)/g;
function suitesDe(v: unknown): string[] {
  const brut = typeof v === 'string' ? v : typeof v === 'number' && Number.isInteger(v) ? String(v) : null;
  return brut?.match(SUITE_DE_CHIFFRES) ?? [];
}
export function erreursDeReponse(corps: unknown): ReadonlySet<string> | null {
  if (!Array.isArray(corps)) return null;
  const numeros = new Set<string>();
  for (const element of corps) {
    if (estObjet(element) && 'OrderNumber' in element) {
      const suites = suitesDe(element.OrderNumber);
      if (suites.length === 0) return null;
      for (const suite of suites) numeros.add(`#${suite}`);
      continue;
    }
    const valeurs: unknown[] = estObjet(element) ? Object.values(element) : [element];
    let trouve = false;
    for (const v of valeurs) {
      for (const suite of suitesDe(v)) {
        numeros.add(`#${suite}`);
        trouve = true;
      }
    }
    if (!trouve) return null;
  }
  return numeros;
}

// Commandes en erreur selon Futurlog. Même transport que lireExpeditions. Toute erreur (réseau, HTTP, forme, refus métier) rend `null`,
// sauf un refus d'accès (ErreurAuthFuturlog), relancé comme pour les expéditions. Chemin de la méthode : même schéma que GetShipments, sans
// date ; confirmé par un appel réel le 2026-11-22 (HTTP 200). Un chemin faux donnerait une erreur HTTP, donc `null`, donc l'exception prudente.
export async function lireErreursCommandes(config: ConfigFuturlog): Promise<ReadonlySet<string> | null> {
  const base = config.baseUrl.replace(/\/+$/, '');
  try {
    const corps = await lire(config, `${base}/v2/Order/GetOrderErrors/${encodeURIComponent(config.merchantCode)}`);
    if (estObjet(corps)) {
      if (corps.Error !== undefined && corps.Error !== null) {
        const brutCode = estObjet(corps.Error) ? corps.Error.Code : undefined;
        if (typeof brutCode === 'string' && CODES_AUTH.has(brutCode)) throw new ErreurAuthFuturlog(200, `Futurlog a refusé la lecture (${brutCode})`, brutCode);
        return null;
      }
      // Seul { Data: tableau } est lu : un objet sans Data (ou Data nulle) est une forme inconnue, jamais « aucune erreur » (D-R10a).
      return erreursDeReponse(corps.Data);
    }
    return erreursDeReponse(corps);
  } catch (e) {
    if (e instanceof ErreurAuthFuturlog) throw e;
    return null;
  }
}

// Index par numéro '#15400'. Un numéro peut revenir plusieurs fois (recouvrement des interrogations, reliquat) :
// toutes les entrées sont gardées, dans l'ordre reçu, jamais écrasées.
export function indexerParNumero(expeditions: ExpeditionFuturlog[]): Map<string, ExpeditionFuturlog[]> {
  const index = new Map<string, ExpeditionFuturlog[]>();
  for (const e of expeditions) {
    const deja = index.get(e.numero);
    if (deja) deja.push(e);
    else index.set(e.numero, [e]);
  }
  return index;
}

// --- Retours (GetReturns, lecture seule) ---
// Forme mesurée le 2026-12-02 (95 retours sur 60 jours) : { Data: [ { OrderNumber, CustomerNumber, Brand, Language, MerchantCarrierCode,
// MerchantCarrierLabel, State, StateCode, CreationDateUtc, DateUtc, TrackingNumber, TrackingUrl, OrderLines, ReturnLines, Address, Billing } ], LogId }.
// États vus : 200 « Retour annoncé », 215 « Retour : Livré », 300 « Retournée au stock » (DateUtc posée). INVARIANT : chaque retour est reconstruit champ
// par champ, jamais une copie de l'élément ; `Address`, `Billing` et `CustomerNumber` (nom, adresse, e-mail, téléphone de la cliente) ne sont jamais lus.
// `TrackingUrl` n'est pas lu non plus : il porte souvent le code postal (même règle que store/etats-futurlog.ts) ; le n° de suivi suffit à l'équipe.
export interface LigneRetourFuturlog {
  codeProduit: string | null;
  quantiteRevenue: number | null; // QuantityReturned
  quantiteAbimee: number | null; // QuantityReturnedDamaged
  motifCode: string | null; // ReturnReasonCode
  motifLibelle: string | null; // ReturnReasonLabel, borné à MOTIF_MAX caractères
}

export interface RetourFuturlog {
  commande: string; // '#15400'
  etat: string | null;
  codeEtat: number | null;
  annonceLe: Date; // CreationDateUtc : naissance du retour chez Futurlog, fixe ensuite (clé de l'écriture idempotente avec la commande)
  revenuLe: Date | null; // DateUtc : retour à l'entrepôt ; null tant que le colis n'est pas revenu
  transporteur: string | null; // MerchantCarrierLabel, sinon MerchantCarrierCode
  numeroSuivi: string | null;
  lignes: LigneRetourFuturlog[]; // ReturnLines ; absentes : []
}

export const MOTIF_MAX = 120;
export const JOURS_RETOURS = 90;

// Date « UTC » de Futurlog : yyyy-MM-dd[THH:mm[:ss[.fff]]] avec ou sans fuseau ; sans fuseau, lue en UTC. Absente ou vide : null. Présente mais
// illisible : forme inattendue (jamais une date inventée ni une date omise en silence).
export function dateUtc(v: unknown, logId: number | null): Date | null {
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) return null;
  if (typeof v !== 'string') throw forme(200, logId);
  const t = v.trim();
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,7})?)?))?(Z|[+-]\d{2}:?\d{2})?$/.exec(t);
  if (m === null) throw forme(200, logId);
  const heure = m[2] ?? '00:00:00';
  const fuseau = m[3] === undefined ? 'Z' : m[3].length === 5 ? `${m[3].slice(0, 3)}:${m[3].slice(3)}` : m[3];
  const d = new Date(`${m[1]}T${heure.replace(/(\.\d{3})\d+$/, '$1')}${fuseau}`);
  if (Number.isNaN(d.getTime())) throw forme(200, logId);
  return d;
}

const borne = (v: string | null, max: number): string | null => (v === null ? null : [...v].slice(0, max).join(''));

function retour(brut: unknown, logId: number | null): RetourFuturlog {
  if (!estObjet(brut)) throw forme(200, logId);
  const numero = normaliserNumero(typeof brut.OrderNumber === 'string' ? brut.OrderNumber : typeof brut.OrderNumber === 'number' ? String(brut.OrderNumber) : '');
  const annonceLe = dateUtc(brut.CreationDateUtc, logId);
  // Sans n° ni date d'annonce, un retour ne s'identifie pas : lecture incomplète, jamais un retour ignoré en silence.
  if (numero === null || annonceLe === null) throw forme(200, logId);
  const brutes = brut.ReturnLines;
  if (brutes !== undefined && brutes !== null && !Array.isArray(brutes)) throw forme(200, logId);
  const lignes = (brutes ?? []).map((l: unknown): LigneRetourFuturlog => {
    if (!estObjet(l)) throw forme(200, logId);
    return {
      codeProduit: texte(l.ProductCode), quantiteRevenue: entier(l.QuantityReturned), quantiteAbimee: entier(l.QuantityReturnedDamaged),
      motifCode: texte(typeof l.ReturnReasonCode === 'number' ? String(l.ReturnReasonCode) : l.ReturnReasonCode), motifLibelle: borne(texte(l.ReturnReasonLabel), MOTIF_MAX),
    };
  });
  return {
    commande: numero, etat: texte(brut.State), codeEtat: entier(brut.StateCode), annonceLe, revenuLe: dateUtc(brut.DateUtc, logId),
    transporteur: texte(brut.MerchantCarrierLabel) ?? texte(brut.MerchantCarrierCode), numeroSuivi: texte(brut.TrackingNumber), lignes,
  };
}

// Corps déjà décodé : { Data, LogId } ou tableau nu ; { Error } levée comme pour les expéditions. Data absente ou nulle : aucun retour.
export function normaliserRetours(corps: unknown): RetourFuturlog[] {
  if (Array.isArray(corps)) return corps.map((r) => retour(r, null));
  if (!estObjet(corps)) throw forme(200);
  const logId = typeof corps.LogId === 'number' ? corps.LogId : null;
  leverRefusMetier(corps, logId);
  if (corps.Data === undefined || corps.Data === null) return [];
  if (!Array.isArray(corps.Data)) throw forme(200, logId);
  return corps.Data.map((r) => retour(r, logId));
}

// Retours rendus par GetReturns pour la date de départ `depuisUtc` (filtre exact de Futurlog non documenté ; relevé de l'écran « Colis revenus », jobs/retours-stocks.ts). Bornes du relevé : un appel lent
// ne retarde jamais le passage au-delà d'une minute et d'un réessai.
export async function lireRetours(config: ConfigFuturlog, depuisUtc: Date, bornes: BornesAppel = BORNES_RELEVE): Promise<RetourFuturlog[]> {
  if (Number.isNaN(depuisUtc.getTime())) throw new ErreurFuturlog(0, 'Futurlog : date de départ invalide', 'date_invalide');
  const depuis = depuisUtc.toISOString().slice(0, 19);
  const base = config.baseUrl.replace(/\/+$/, '');
  const url = `${base}/v2/Order/GetReturns/${encodeURIComponent(config.merchantCode)}/${depuis}`;
  return normaliserRetours(await lire(config, url, bornes));
}

// Connecteur Futurlog en lecture seule : une seule méthode d'API (GetShipments), aucune dépendance.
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

const forme = (statut: number, logId: number | null = null): ErreurFuturlog =>
  new ErreurFuturlog(statut, 'Futurlog : réponse illisible (forme inattendue)', 'forme_inattendue', logId);

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

function entier(v: unknown): number | null {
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

// Corps déjà décodé : tableau nu, ou { Data, LogId }, ou { Error, LogId } (les erreurs métier arrivent en HTTP 200).
// Une liste omise (propriété nulle non sérialisée) vaut « aucune commande modifiée ».
export function normaliserReponse(corps: unknown): ExpeditionFuturlog[] {
  if (Array.isArray(corps)) return corps.map((e) => expedition(e, null));
  if (!estObjet(corps)) throw forme(200);
  const logId = typeof corps.LogId === 'number' ? corps.LogId : null;
  if (corps.Error !== undefined && corps.Error !== null) {
    const brutCode = estObjet(corps.Error) ? corps.Error.Code : undefined;
    const code = typeof brutCode === 'string' && CODE_SUR.test(brutCode) ? brutCode : 'inconnue';
    const classe = CODES_AUTH.has(code) ? ErreurAuthFuturlog : ErreurFuturlog;
    throw new classe(200, `Futurlog a refusé la lecture (${code})`, code, logId);
  }
  const data = corps.Data;
  if (data === undefined || data === null) return [];
  if (!Array.isArray(data)) throw forme(200, logId);
  return data.map((e) => expedition(e, logId));
}

const attendre = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// GET seulement, avec réessais sur erreur réseau, 429 et 5xx (Retry-After respecté, borné à 60 s).
async function lire(config: ConfigFuturlog, url: string): Promise<unknown> {
  const appeler = config.fetch ?? globalThis.fetch;
  const entetes = { 'X-FuturLog-Login': config.login, 'X-FuturLog-Key': config.apiKey, accept: 'application/json' };
  for (let tentative = 0; ; tentative++) {
    let res: Response | null = null;
    try {
      res = await appeler(url, { method: 'GET', headers: entetes, signal: AbortSignal.timeout(DELAI_MAX_APPEL_MS) });
    } catch {
      if (tentative >= reessaisFuturlog.max) throw new ErreurFuturlog(0, 'Futurlog : réseau indisponible', 'reseau');
    }
    if (res) {
      if (res.ok) return res.json().catch(() => {
        throw forme(res.status);
      });
      const code = `HTTP_${res.status}`;
      if (res.status === 401 || res.status === 403) throw new ErreurAuthFuturlog(res.status, `Futurlog HTTP ${res.status}`, code);
      if ((res.status !== 429 && res.status < 500) || tentative >= reessaisFuturlog.max) {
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

// Connecteur Shopify en lecture seule, aucune dépendance. Deux appels réseau seulement :
// l'échange du jeton Admin API (client_credentials, 24 h) et des requêtes GraphQL de lecture (document « query »).
// Noms de champs vérifiés dans la documentation Admin GraphQL (lue le 2026-11-10), pas encore par un appel réel.
import { delaiRetryAfter } from './gmail.ts';
import { normaliserNumero } from './futurlog.ts';
import { enCentimes } from '../core/montant.ts';
import { etapeShopify } from '../core/suivi-transporteur.ts';
import type { EvenementSuivi } from '../core/suivi-transporteur.ts';
import { AsyncLocalStorage } from 'node:async_hooks';

export const reessaisShopify = { max: 4, attenteBaseMs: 500 };
const DELAI_MAX_APPEL_MS = 30_000;
export const FENETRE_JOURS = 60; // autres commandes d'un même client (routage R6, R9) ; read_all_orders inutile

// Horodatage d'un filtre de recherche (created_at, updated_at) : ENTRE APOSTROPHES. Sans elles, Shopify ignore l'heure et élargit la fenêtre au jour
// entier, voire à la veille (sonde du 2026-11-15 : « created_at:>=2026-11-09T23:00:00Z created_at:<2026-11-10T23:00:00Z » rendait 142 commandes
// du 8 au 10 novembre, contre 76 dans la journée de Paris avec les apostrophes) : chaque jour de l'agrégat des ventes était compté presque deux fois.
export const horodatageRecherche = (d: Date): string => `'${d.toISOString().slice(0, 19)}Z'`;
const PAGES_MAX = 10;

export class ErreurShopify extends Error {
  statut: number;
  code: string; // code court sûr (/^[A-Za-z0-9_]{1,60}$/), jamais de texte libre de Shopify
  constructor(statut: number, message: string, code = 'inconnue') {
    super(message);
    this.statut = statut;
    this.code = code;
  }
}

// Jeton ou portée refusés (secret révoqué, app désinstallée, ACCESS_DENIED, HTTP 401 ou 403) : le système Shopify s'arrête.
export class ErreurAuthShopify extends ErreurShopify {}

const CODE_SUR = /^[A-Za-z0-9_]{1,60}$/;

export interface ConfigShopify {
  handle: string; // SHOPIFY_STORE_HANDLE, sans « .myshopify.com »
  clientId: string;
  clientSecret: string;
  version: string; // SHOPIFY_API_VERSION, ex. 2026-07
  fetch?: typeof fetch; // injectable pour les tests ; sinon le fetch global
}

export interface JetonShopify {
  jeton: string;
  expireLe: number; // millisecondes depuis l'époque : à renouveler avant, la mise en cache revient à l'appelant
  portees: string[];
}

export interface CommandeShopify {
  numero: string; // '#15400'
  email: string | null; // en minuscules
  creeeLe: string; // ISO 8601
  annuleeLe: string | null;
  statutExpedition: string; // displayFulfillmentStatus brut (11 valeurs possibles) : c'est l'appelant qui le projette
  remboursement: boolean; // montant remboursé > 0
  articleRembourse: boolean; // au moins une ligne dont des unités sont remboursées ou retirées (currentQuantity < quantity)
  statutsRetours: string[]; // OPEN, REQUESTED, CLOSED, CANCELED, DECLINED
  codePostal: string | null; // adresse de livraison
  raisonSociale: string | null; // company de l'adresse de livraison
  prenom: string | null; // prénom du client
  lignes: string[] | null; // libellés (produit puis variante) ; null = non lues (plus de 50 lignes)
  // Lot D (tranche 7, lectures ajoutées, documentation Admin GraphQL 2026-01 lue le 2026-11-19). Optionnels : absents (décor de test, commande construite
  // à la main), la valeur n'est pas lue ; null : lue et vide, ou illisible. Jamais une valeur devinée.
  statutFinancier?: string | null; // Order.displayFinancialStatus (OrderDisplayFinancialStatus, nullable) : PAID, PARTIALLY_REFUNDED, REFUNDED, PENDING…
  pays?: string | null; // shippingAddress.countryCodeV2 (CountryCode, nullable), deux lettres majuscules
  titresLignes?: string[] | null; // LineItem.title (« titre du produit au moment de la commande ») ; null = plus de 50 lignes
  // RENVOI-PROPOSE-1219 : LineItem.sku (nullable) et quantité commandée, dans l'ordre de titresLignes ; null = plus de 50 lignes ou titre illisible.
  lignesSku?: { titre: string; sku: string | null; quantite: number }[] | null;
  titresLivraison?: string[] | null; // ShippingLine.title des lignes non retirées ; null = plus de 5 lignes
  livraisonLe?: string | null; // Fulfillment.deliveredAt (lot R10b) : la plus tardive, seulement si toutes les expéditions non annulées (5 au plus lues) sont livrées ; null sinon, sans expédition active ou illisible
  remboursementsLe?: string[] | null; // Refund.createdAt (nullable) ; null = 5 remboursements lus ou plus (liste peut-être tronquée) ou date illisible
  // REMB-DETAIL-1218 : Order.totalRefundedSet.shopMoney.amount (déjà lu pour `remboursement`), décimal « 12.90 » ; null : illisible ou nul.
  montantRembourse?: string | null;
  // REJEU-FAITS-DATES-1126 : Fulfillment.createdAt (non nul) de chaque expédition, annulées comprises (annulee : status CANCELLED ou displayStatus CANCELED) ;
  // lu pour dater le statut d'expédition au rejeu (core/faits-a-la-date.ts), jamais par le routeur. null = 5 lues ou plus (peut-être tronquée), absente ou illisible.
  expeditionsCreeesLe?: { creeeLe: string; annulee: boolean }[] | null;
  // SUIVI-COLIS-1202 : événements de l'unique expédition active (étape et date, la plus récente en premier ; connectors/shopify.ts suiviDesExpeditions),
  // lus par commandeParNom seule. Absent : non demandé (historique du client) ; null : aucune expédition active unique, aucun événement (transporteurs
  // autres qu'UPS mesurés le 2026-12-02) ou forme illisible.
  suiviShopify?: EvenementSuivi[] | null;
}

const forme = (statut = 200): ErreurShopify => new ErreurShopify(statut, 'Shopify : réponse illisible (forme inattendue)', 'forme_inattendue');

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

// Nom d'une personne tel que Shopify le donne : jamais une adresse (Shopify rend l'e-mail comme displayName d'une fiche sans prénom ni nom), au moins
// une lettre, 80 caractères au plus.
const nomDePersonne = (v: unknown): string | null => {
  const n = texte(v)?.replace(/\s+/g, ' ') ?? null;
  return n === null || n.includes('@') || n.length > 80 || !/\p{L}/u.test(n) ? null : n;
};
const champ = (o: unknown, cle: string): unknown => (estObjet(o) ? o[cle] : undefined);

// Nom de la cliente, en cascade (Simon, 2026-11-15 : chercher par chaque source jusqu'à trouver, jamais s'arrêter à la première absente) :
//   1. fiche client : displayName ; 2. prénom et nom de la fiche ; 3. nom de son adresse par défaut ;
//   4. commande lue : nom de l'adresse de facturation (la personne qui a payé) ; 5. nom de l'adresse de livraison (peut être un tiers : un cadeau).
// Le message (champ « Nom » du formulaire, nom de l'expéditeur) vient après, côté application (lib/nom-affiche.ts). null : aucune source n'a de nom.
// Champs de la documentation Admin GraphQL (Customer.firstName, lastName, defaultAddress.name ; Order.shippingAddress.name, billingAddress.name),
// lus par un appel réel le 2026-11-15 (sonde en lecture seule, présence seulement).
export function nomShopify(client: unknown, commande: unknown = null): string | null {
  const prenomNom = [nomDePersonne(champ(client, 'firstName')), nomDePersonne(champ(client, 'lastName'))].filter((x) => x !== null).join(' ');
  return nomDePersonne(champ(client, 'displayName')) ?? nomDePersonne(prenomNom) ?? nomDePersonne(champ(champ(client, 'defaultAddress'), 'name'))
    ?? nomDePersonne(champ(champ(commande, 'billingAddress'), 'name')) ?? nomDePersonne(champ(champ(commande, 'shippingAddress'), 'name'));
}
// Champs GraphQL de la cascade (à ajouter au client et à la commande lus).
const NOMS_CLIENT = 'displayName firstName lastName defaultAddress { name }';
const NOMS_COMMANDE = 'billingAddress { name } shippingAddress { name }';

const codeSur = (v: unknown, repli: string): string => (typeof v === 'string' && CODE_SUR.test(v) ? v : repli);

// Attente annulable : le signal coupe le minuteur, l'appelant voit alors l'attente rendue tout de suite (la boucle de réessai s'arrête au test du signal).
const attendre = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((r) => {
    if (signal?.aborted) return r();
    const fin = (): void => {
      clearTimeout(t);
      signal?.removeEventListener('abort', fin);
      r();
    };
    const t = setTimeout(fin, ms);
    signal?.addEventListener('abort', fin, { once: true });
  });

// Portée d'une lecture bornée de l'application (lecture-directe.ts, borner) : son signal (annulé au délai, les requêtes et attentes de réessai
// s'arrêtent pour de bon) et son échéance (ms epoch, pour refuser une attente de quota qui dépasserait le temps restant). Lue par graphql ;
// sans portée (jobs), comportement inchangé.
export interface PorteeLecture { signal: AbortSignal; echeance: number }
export const porteeLecture = new AsyncLocalStorage<PorteeLecture>();

// Réserve de points laissée aux lectures interactives : une lecture paginée coûteuse ralentit sa page suivante sous ce seuil.
export const RESERVE_POINTS = 400;
export const ATTENTE_QUOTA_MAX_MS = 10_000; // borne d'une attente calculée sur THROTTLED
export const ATTENTE_RESERVE_MAX_MS = 3_000; // borne du ralentissement d'une page suivante

// Quota Shopify (THROTTLED) : l'attente nécessaire dépasse le temps restant, ou les réessais sont épuisés. Code court conservé : THROTTLED.
export class ErreurQuotaShopify extends ErreurShopify {
  constructor(statut = 200) {
    super(statut, 'Shopify : quota de lectures atteint', 'THROTTLED');
  }
}

// Attente avant de rejouer une requête refusée THROTTLED : points manquants / vitesse de restauration (extensions.cost), plus une marge.
// Sans ces chiffres, l'ancien doublement (1, 2, 4, 8 s). Toujours bornée.
export function attenteQuota(extensions: unknown, tentative: number): number {
  const c = decoderCout(extensions);
  if (c.demande !== null && c.disponible !== null && c.restauration !== null && c.restauration > 0) {
    const manque = Math.max(0, c.demande - c.disponible);
    return Math.min(ATTENTE_QUOTA_MAX_MS, Math.ceil((manque / c.restauration) * 1000) + 100);
  }
  return Math.min(ATTENTE_QUOTA_MAX_MS, reessaisShopify.attenteBaseMs * 2 ** (tentative + 1));
}

// Marge gardée sous l'échéance de la portée : le temps de lire la page qui suit l'attente de réserve.
export const MARGE_RESERVE_MS = 1_500;

// Ralentissement d'une lecture paginée coûteuse : sous la réserve, attend que le seau remonte (bornée). Rend false (la lecture se dit partielle)
// si l'attente dépasse la borne, si elle ne laisse pas la marge avant l'échéance de la portée, si la lecture est annulée, ou si le budget de
// l'appelant (`continuer`) est épuisé à la fin de l'attente.
export async function respecterReserve(dernier: CoutRequete | null, portee?: PorteeLecture, continuer: () => boolean = () => true, attenteMaxMs: number = ATTENTE_RESERVE_MAX_MS): Promise<boolean> {
  if (dernier === null || dernier.disponible === null || dernier.restauration === null || dernier.restauration <= 0) return true;
  if (dernier.disponible >= RESERVE_POINTS) return true;
  const ms = Math.ceil(((RESERVE_POINTS - dernier.disponible) / dernier.restauration) * 1000);
  if (ms > attenteMaxMs) return false;
  if (portee !== undefined && Date.now() + ms + MARGE_RESERVE_MS > portee.echeance) return false;
  await attendre(ms, portee?.signal);
  return !(portee?.signal.aborted ?? false) && continuer();
}

function urlBoutique(config: ConfigShopify, chemin: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/i.test(config.handle)) throw new ErreurShopify(0, 'Shopify : identifiant de boutique invalide', 'config_invalide');
  return `https://${config.handle}.myshopify.com${chemin}`;
}

// Options d'une lecture bornée (lot IA-2, enquête) : `essais` (1 = aucun réessai, ni réseau, ni 429/5xx, ni THROTTLED) et `signal` de
// l'appelant, combiné au délai propre de chaque requête. Absentes : comportement inchangé (réessais de reessaisShopify).
export interface LectureBornee {
  essais?: number;
  signal?: AbortSignal;
  cout?: (c: CoutRequete) => void; // reçoit le coût de chaque requête réussie (extensions.cost), pour le mesurer contre le plafond
  capacite?: (maximum: number | null) => void; // capacité du seau (throttleStatus.maximumAvailable) de chaque requête réussie : décodeur à part (decoderCapacite), CoutRequete reste inchangé
}

// Coût d'une requête GraphQL (extensions.cost de la réponse) : points demandés, points réellement consommés, seau restant. Un champ
// absent ou illisible reste null, jamais 0. Plafond Shopify : 1 000 points demandés par requête (au-delà : MAX_COST_EXCEEDED).
export const PLAFOND_COUT = 1000;
export interface CoutRequete { demande: number | null; reel: number | null; disponible: number | null; restauration: number | null }
const nombreFini = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
export function decoderCout(extensions: unknown): CoutRequete {
  const c = estObjet(extensions) && estObjet(extensions.cost) ? extensions.cost : {};
  const t = estObjet(c.throttleStatus) ? c.throttleStatus : {};
  return { demande: nombreFini(c.requestedQueryCost), reel: nombreFini(c.actualQueryCost), disponible: nombreFini(t.currentlyAvailable), restauration: nombreFini(t.restoreRate) };
}
// Capacité totale du seau de points (throttleStatus.maximumAvailable) ; absente ou illisible : null. Décodeur à part : CoutRequete garde ses quatre champs.
export function decoderCapacite(extensions: unknown): number | null {
  const c = estObjet(extensions) && estObjet(extensions.cost) ? extensions.cost : {};
  return nombreFini(estObjet(c.throttleStatus) ? c.throttleStatus.maximumAvailable : undefined);
}
const reessaisMax = (o: LectureBornee): number => (o.essais === undefined ? reessaisShopify.max : Math.max(0, o.essais - 1));

// Envoi avec réessais sur erreur réseau, 429 et 5xx (Retry-After respecté, borné à 60 s) ; le reste est rendu à l'appelant.
async function envoyer(config: ConfigShopify, url: string, init: RequestInit, o1: LectureBornee = {}): Promise<{ statut: number; corps: unknown }> {
  // Le signal de la portée (job borné en temps, lecture de l'application) coupe aussi l'échange du jeton, qui ne passe pas par graphql.
  const portee = porteeLecture.getStore();
  const o: LectureBornee = portee === undefined ? o1 : { ...o1, signal: o1.signal ? AbortSignal.any([o1.signal, portee.signal]) : portee.signal };
  const appeler = config.fetch ?? globalThis.fetch;
  const max = reessaisMax(o);
  for (let tentative = 0; ; tentative++) {
    let res: Response | null = null;
    try {
      const delai = AbortSignal.timeout(DELAI_MAX_APPEL_MS);
      res = await appeler(url, { ...init, signal: o.signal ? AbortSignal.any([delai, o.signal]) : delai });
    } catch {
      if (tentative >= max || o.signal?.aborted) throw new ErreurShopify(0, 'Shopify : réseau indisponible', 'reseau');
    }
    if (res) {
      if (res.status !== 429 && res.status < 500) return { statut: res.status, corps: await res.json().catch(() => null) };
      if (tentative >= max) throw new ErreurShopify(res.status, `Shopify HTTP ${res.status}`, `HTTP_${res.status}`);
      const apres = delaiRetryAfter(res.headers.get('retry-after'));
      if (apres !== null) {
        await attendre(apres, o.signal);
        if (o.signal?.aborted) throw new ErreurShopify(0, 'Shopify : réseau indisponible', 'reseau');
        continue;
      }
    }
    await attendre(reessaisShopify.attenteBaseMs * 2 ** tentative + Math.floor(Math.random() * 100), o.signal);
    if (o.signal?.aborted) throw new ErreurShopify(0, 'Shopify : réseau indisponible', 'reseau');
  }
}

// Échange client_credentials : seul appel d'écriture HTTP du module, sans effet sur la boutique. Aucun paramètre « scope » :
// Shopify l'ignore et le jeton porte toutes les portées accordées.
export async function obtenirJeton(config: ConfigShopify, maintenant: number = Date.now()): Promise<JetonShopify> {
  const { statut, corps } = await envoyer(config, urlBoutique(config, '/admin/oauth/access_token'), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: config.clientId, client_secret: config.clientSecret }),
  });
  const c = estObjet(corps) ? corps : {};
  if (statut < 200 || statut >= 300 || typeof c.access_token !== 'string' || c.access_token === '') {
    const code = codeSur(c.error, `HTTP_${statut}`);
    const classe = statut === 400 || statut === 401 || statut === 403 ? ErreurAuthShopify : ErreurShopify;
    throw new classe(statut, `Shopify : échange du jeton refusé (HTTP ${statut}, ${code})`, code);
  }
  // Durée annoncée : 86399 s. Absente ou illisible : une heure, par prudence.
  const secondes = typeof c.expires_in === 'number' && c.expires_in > 0 ? c.expires_in : 3600;
  const portees = typeof c.scope === 'string' ? c.scope.split(',').map((s) => s.trim()).filter(Boolean) : [];
  return { jeton: c.access_token, expireLe: maintenant + secondes * 1000, portees };
}

// ---------- requêtes (documents « query » uniquement) ----------

const CHAMPS = `
fragment ChampsCommande on Order {
  name
  email
  createdAt
  cancelledAt
  displayFulfillmentStatus
  displayFinancialStatus
  totalRefundedSet { shopMoney { amount } }
  customer { firstName }
  shippingAddress { zip company countryCodeV2 }
  returns(first: 10) { nodes { status } }
  refunds(first: 5) { createdAt }
  fulfillments(first: 5) { status displayStatus deliveredAt createdAt }
  shippingLines(first: 5) { nodes { title } pageInfo { hasNextPage } }
  lineItems(first: 50) { nodes { name title quantity currentQuantity sku } pageInfo { hasNextPage } }
}`;

// Trois commandes au plus par recherche de nom, cinq par page pour un client : le coût demandé reste sous les 1000 points d'une requête.
// SUIVI-COLIS-1202 : événements d'expédition (statut et date seulement, jamais message, ville ni adresse ; jamais estimatedDeliveryAt), lus par la seule
// recherche par n° : le fragment partagé reste celui de l'historique du client (cinq commandes par page, chaque nœud imbriqué coûte). Même champ et mêmes
// arguments que dans ChampsCommande : GraphQL fusionne les deux sélections. `reverse` : les dix événements les plus récents.
const SUIVI_EXPEDITIONS = `
fragment SuiviExpeditions on Order {
  fulfillments(first: 5) { status displayStatus events(first: 10, reverse: true) { nodes { status happenedAt } } }
}`;

const REQUETE_PAR_NOM = `query CommandeParNom($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes { ...ChampsCommande ...SuiviExpeditions } }
}${CHAMPS}${SUIVI_EXPEDITIONS}`;

const REQUETE_DU_CLIENT = `query CommandesDuClient($recherche: String!, $apres: String) {
  orders(first: 5, after: $apres, query: $recherche, sortKey: CREATED_AT, reverse: true) {
    nodes { ...ChampsCommande }
    pageInfo { hasNextPage endCursor }
  }
}${CHAMPS}`;

export async function graphql(config: ConfigShopify, jeton: string, requete: string, variables: Record<string, unknown>, o0: LectureBornee = {}): Promise<Record<string, unknown>> {
  const portee = porteeLecture.getStore();
  const o: LectureBornee = portee === undefined ? o0 : { ...o0, signal: o0.signal ? AbortSignal.any([o0.signal, portee.signal]) : portee.signal };
  if (!/^\d{4}-\d{2}$/.test(config.version)) throw new ErreurShopify(0, 'Shopify : version d\'API invalide', 'config_invalide');
  const url = urlBoutique(config, `/admin/api/${config.version}/graphql.json`);
  for (let tentative = 0; ; tentative++) {
    const { statut, corps } = await envoyer(config, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'x-shopify-access-token': jeton },
      body: JSON.stringify({ query: requete, variables }),
    }, o);
    if (statut === 401 || statut === 403) throw new ErreurAuthShopify(statut, `Shopify HTTP ${statut}`, `HTTP_${statut}`);
    if (statut < 200 || statut >= 300) throw new ErreurShopify(statut, `Shopify HTTP ${statut}`, `HTTP_${statut}`);
    if (!estObjet(corps)) throw forme(statut);
    // Les erreurs GraphQL arrivent en HTTP 200, parfois avec des données partielles : toute entrée « errors » fait échouer la lecture.
    if (corps.errors !== undefined && corps.errors !== null) {
      const codes = (Array.isArray(corps.errors) ? corps.errors : []).map((e) => (estObjet(e) && estObjet(e.extensions) ? codeSur(e.extensions.code, '') : ''));
      if (codes.includes('THROTTLED')) {
        const ms = attenteQuota(corps.extensions, tentative);
        // Pas de réessai possible, attente plus longue que le temps restant, ou lecture déjà annulée : échec tout de suite, raison « quota ».
        if (tentative >= reessaisMax(o) || o.signal?.aborted || (portee !== undefined && Date.now() + ms > portee.echeance)) throw new ErreurQuotaShopify(statut);
        await attendre(ms, o.signal);
        if (o.signal?.aborted) throw new ErreurQuotaShopify(statut); // annulée pendant l'attente : aucune requête de plus
        continue;
      }
      const code = codes.find((c) => c !== '') ?? 'erreur_graphql';
      const classe = codes.includes('ACCESS_DENIED') ? ErreurAuthShopify : ErreurShopify;
      throw new classe(statut, `Shopify : requête refusée (${code})`, code);
    }
    if (!estObjet(corps.data)) throw forme(statut);
    o.cout?.(decoderCout(corps.extensions));
    o.capacite?.(decoderCapacite(corps.extensions));
    return corps.data;
  }
}

// ---------- décodage ----------

export function noeuds(connexion: unknown): unknown[] {
  if (!estObjet(connexion) || !Array.isArray(connexion.nodes)) throw forme();
  return connexion.nodes;
}

export function decoderCommande(brut: unknown): CommandeShopify {
  if (!estObjet(brut)) throw forme();
  const numero = normaliserNumero(typeof brut.name === 'string' ? brut.name : '');
  const montant = estObjet(brut.totalRefundedSet) && estObjet(brut.totalRefundedSet.shopMoney) ? brut.totalRefundedSet.shopMoney.amount : undefined;
  const creeeLe = texte(brut.createdAt);
  const statut = texte(brut.displayFulfillmentStatus);
  // Champs non nuls du schéma : s'ils manquent, la réponse est incomplète et la lecture échoue.
  if (numero === null || creeeLe === null || statut === null || typeof montant !== 'string' || !estObjet(brut.lineItems)) throw forme();
  const lignes = noeuds(brut.lineItems).map((l) => {
    if (!estObjet(l) || typeof l.name !== 'string' || typeof l.quantity !== 'number' || typeof l.currentQuantity !== 'number') throw forme();
    return { nom: l.name, quantite: l.quantity, restante: l.currentQuantity };
  });
  const tronquees = estObjet(brut.lineItems.pageInfo) && brut.lineItems.pageInfo.hasNextPage === true;
  const adresse = estObjet(brut.shippingAddress) ? brut.shippingAddress : null;
  const client = estObjet(brut.customer) ? brut.customer : null;
  return {
    numero,
    email: texte(brut.email)?.toLowerCase() ?? null,
    creeeLe,
    annuleeLe: texte(brut.cancelledAt),
    statutExpedition: statut,
    remboursement: Number(montant) > 0,
    articleRembourse: lignes.some((l) => l.restante < l.quantite),
    statutsRetours: noeuds(brut.returns).map((r) => {
      const s = estObjet(r) ? texte(r.status) : null;
      if (s === null) throw forme();
      return s;
    }),
    codePostal: texte(adresse?.zip),
    raisonSociale: texte(adresse?.company),
    prenom: texte(client?.firstName),
    lignes: tronquees ? null : lignes.map((l) => l.nom),
    ...lecturesAjoutees(brut, adresse, tronquees),
    ...suiviDesExpeditions(brut),
  };
}

// SUIVI-COLIS-1202 : rien n'est posé si aucune expédition ne porte `events` (requête sans le fragment SuiviExpeditions). Une seule expédition active
// (non annulée) avec au moins un événement, chacun au statut et à la date lisibles ; sinon null. Plusieurs expéditions actives : null (jamais mêlées).
function suiviDesExpeditions(brut: Record<string, unknown>): Pick<CommandeShopify, 'suiviShopify'> {
  if (!Array.isArray(brut.fulfillments) || !brut.fulfillments.some((f) => estObjet(f) && 'events' in f)) return {};
  const actives = brut.fulfillments.filter((f) => !(estObjet(f) && (f.status === 'CANCELLED' || f.displayStatus === 'CANCELED')));
  const f = actives.length === 1 ? actives[0] : null;
  if (!estObjet(f) || !estObjet(f.events) || !Array.isArray(f.events.nodes) || f.events.nodes.length === 0) return { suiviShopify: null };
  const lus = f.events.nodes.map((n) => {
    const statut = estObjet(n) ? texte(n.status) : null;
    const le = estObjet(n) ? texte(n.happenedAt) : null;
    return statut === null || le === null || Number.isNaN(Date.parse(le)) ? null : { etape: etapeShopify(statut), le };
  });
  if (lus.some((x) => x === null)) return { suiviShopify: null };
  return { suiviShopify: (lus as EvenementSuivi[]).sort((a, b) => Date.parse(b.le) - Date.parse(a.le)) };
}

// Lot D : champs ajoutés au fragment (scalaires, et deux petites listes bornées). Tolérants : un champ absent ou illisible vaut null (« non lu »), il ne
// fait jamais échouer la lecture de la commande, que le routeur lit depuis toujours sans eux.
const STATUTS_FINANCIERS = ['AUTHORIZED', 'EXPIRED', 'PAID', 'PARTIALLY_PAID', 'PARTIALLY_REFUNDED', 'PENDING', 'REFUNDED', 'VOIDED'] as const;
export const REMBOURSEMENTS_LUS_MAX = 5;
function lecturesAjoutees(brut: Record<string, unknown>, adresse: Record<string, unknown> | null, lignesTronquees: boolean): Pick<CommandeShopify, 'statutFinancier' | 'pays' | 'titresLignes' | 'lignesSku' | 'titresLivraison' | 'remboursementsLe' | 'montantRembourse' | 'livraisonLe' | 'expeditionsCreeesLe'> {
  const statut = texte(brut.displayFinancialStatus);
  const pays = texte(adresse?.countryCodeV2);
  const titres = (connexion: unknown, max: number): string[] | null => {
    if (!estObjet(connexion) || !Array.isArray(connexion.nodes)) return null;
    if (estObjet(connexion.pageInfo) && connexion.pageInfo.hasNextPage === true) return null;
    if (connexion.nodes.length > max) return null;
    const t = connexion.nodes.map((n) => (estObjet(n) ? texte(n.title) : null));
    return t.every((x): x is string => x !== null) ? t : null;
  };
  let le: string[] | null = null;
  if (Array.isArray(brut.refunds) && brut.refunds.length < REMBOURSEMENTS_LUS_MAX) {
    const d = brut.refunds.map((r) => (estObjet(r) ? texte(r.createdAt) : null));
    le = d.every((x): x is string => x !== null && !Number.isNaN(Date.parse(x))) ? d : null;
  }
  const m = estObjet(brut.totalRefundedSet) && estObjet(brut.totalRefundedSet.shopMoney) ? brut.totalRefundedSet.shopMoney.amount : null;
  const montantLu = typeof m === 'string' && /^\d{1,7}(\.\d{1,2})?$/.test(m) && Number(m) > 0 ? m : null;
  let livraisonLe: string | null = null;
  if (Array.isArray(brut.fulfillments) && brut.fulfillments.length > 0 && brut.fulfillments.length < 5) {
    // Expéditions annulées (FulfillmentStatus CANCELLED, FulfillmentDisplayStatus CANCELED : deux orthographes de la documentation Admin GraphQL) :
    // sans date, elles rendaient null à tort (7 commandes sur 45 mesurées le 2026-11-22). Un statut absent ou inconnu ne l'ignore pas (prudent).
    const actives = brut.fulfillments.filter((f) => !(estObjet(f) && (f.status === 'CANCELLED' || f.displayStatus === 'CANCELED')));
    const d = actives.map((f) => (estObjet(f) ? texte(f.deliveredAt) : null));
    if (d.length > 0 && d.every((x): x is string => x !== null && !Number.isNaN(Date.parse(x)))) livraisonLe = d.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b));
  }
  let expeditionsCreeesLe: { creeeLe: string; annulee: boolean }[] | null = null;
  if (Array.isArray(brut.fulfillments) && brut.fulfillments.length < 5) {
    const l = brut.fulfillments.map((f) => {
      const d = estObjet(f) ? texte(f.createdAt) : null;
      return d === null || Number.isNaN(Date.parse(d)) ? null : { creeeLe: d, annulee: estObjet(f) && (f.status === 'CANCELLED' || f.displayStatus === 'CANCELED') };
    });
    expeditionsCreeesLe = l.every((x) => x !== null) ? l : null;
  }
  const titresLus = lignesTronquees ? null : titres(brut.lineItems, 50);
  let lignesSku: { titre: string; sku: string | null; quantite: number }[] | null = null;
  if (titresLus !== null && estObjet(brut.lineItems) && Array.isArray(brut.lineItems.nodes)) {
    const l = brut.lineItems.nodes.map((n, i) => (estObjet(n) && typeof n.quantity === 'number' ? { titre: titresLus[i]!, sku: texte(n.sku), quantite: n.quantity } : null));
    lignesSku = l.every((x) => x !== null) ? l : null;
  }
  return {
    statutFinancier: statut !== null && (STATUTS_FINANCIERS as readonly string[]).includes(statut) ? statut : null,
    pays: pays !== null && /^[A-Z]{2}$/.test(pays) ? pays : null,
    titresLignes: titresLus,
    lignesSku,
    titresLivraison: titres(brut.shippingLines, 5),
    remboursementsLe: le,
    montantRembourse: montantLu,
    livraisonLe,
    expeditionsCreeesLe,
  };
}

// ---------- lectures ----------

// Une commande par nom ('#15400' ou '15400'). La recherche Shopify n'est pas une égalité stricte : le nom est revérifié ici.
// Rend null quand aucune commande ne porte exactement ce nom.
export async function commandeParNom(config: ConfigShopify, jeton: string, nom: string): Promise<CommandeShopify | null> {
  const numero = normaliserNumero(nom);
  // Le nom peut venir d'un e-mail client : forme stricte avant toute recherche.
  if (numero === null || !/^#[A-Z0-9-]{1,20}$/.test(numero)) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_PAR_NOM, { recherche: `name:${numero}` });
  const trouvees = noeuds(estObjet(data) ? data.orders : null).map(decoderCommande);
  return trouvees.find((c) => c.numero === numero) ?? null;
}

// Identifiant numérique d'une commande, pour ouvrir sa page dans l'administration ; même garde et même revérification du nom que commandeParNom.
export async function idDeCommande(config: ConfigShopify, jeton: string, nom: string): Promise<string | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#[A-Z0-9-]{1,20}$/.test(numero)) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
  const data = await graphql(config, jeton, 'query IdDeCommande($recherche: String!) { orders(first: 3, query: $recherche) { nodes { name legacyResourceId } } }', { recherche: `name:${numero}` });
  const n = noeuds(estObjet(data) ? data.orders : null).find((x) => estObjet(x) && normaliserNumero(typeof x.name === 'string' ? x.name : '') === numero);
  const id = estObjet(n) ? String(n.legacyResourceId ?? '') : '';
  return /^[1-9]\d{0,19}$/.test(id) ? id : null;
}

// Commandes d'un même e-mail créées dans les FENETRE_JOURS derniers jours avant `maintenant`, de la plus récente à la plus ancienne.
export async function commandesDuClient(config: ConfigShopify, jeton: string, email: string, maintenant: Date): Promise<CommandeShopify[]> {
  const adresse = email.trim().toLowerCase();
  // L'adresse vient d'un e-mail client : liste blanche de caractères, aucune syntaxe de recherche (espace, guillemet, deux-points, étoile).
  if (!/^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,255}$/.test(adresse) || Number.isNaN(maintenant.getTime())) {
    throw new ErreurShopify(0, 'Shopify : adresse e-mail invalide', 'argument_invalide');
  }
  const recherche = `email:${adresse} created_at:>=${horodatageRecherche(new Date(maintenant.getTime() - FENETRE_JOURS * 86_400_000))}`;
  const commandes: CommandeShopify[] = [];
  let apres: string | null = null;
  for (let page = 0; ; page++) {
    const data = await graphql(config, jeton, REQUETE_DU_CLIENT, { recherche, apres });
    const orders = estObjet(data) ? data.orders : null;
    commandes.push(...noeuds(orders).map(decoderCommande));
    const info: Record<string, unknown> = estObjet(orders) && estObjet(orders.pageInfo) ? orders.pageInfo : {};
    if (info.hasNextPage !== true) break;
    // Lecture partielle : mieux vaut échouer que rendre un historique tronqué.
    if (page + 1 >= PAGES_MAX || typeof info.endCursor !== 'string') throw new ErreurShopify(0, 'Shopify : historique client trop long', 'lecture_partielle');
    apres = info.endCursor;
  }
  return commandes.filter((c) => c.email === adresse);
}

// ---------- montants d'une commande (fiche de feu vert du remboursement, lot D) ----------

// Montants d'UNE commande ancrée, pour la fiche de feu vert (core/remboursement.ts montantsPourFiche) et sa relecture (« Je valide », « Je l'ai fait dans
// Shopify »). Requête dédiée, jamais dans le fragment ChampsCommande : ses MoneyBag et ses listes coûtent, et le fragment est lu pour chaque commande de
// chaque demande. Appelée seulement quand une fiche naît ou se relit. Champs de la documentation Admin GraphQL 2026-01 (lue le 2026-11-19) :
// Order.currencyCode, presentmentCurrencyCode (« devise utilisée par la cliente », non nul ; scalaire, coût 0), taxesIncluded, displayFinancialStatus, totalPriceSet (« avant retours »), subtotalPriceSet (« somme des lignes après remises,
// avant retours »), totalDiscountsSet, totalTaxSet, totalRefundedSet, shippingLines (connexion ; ShippingLine.title, discountedPriceSet « après
// remises »), refunds(first) (liste ; Refund.createdAt, totalRefundedSet), lineItems (LineItem.title, quantity, discountedTotalSet avec
// withCodeDiscounts: true : remises de ligne et de code ; les remises de commande n'y sont pas). Portée : read_orders (comprise dans write_orders,
// accordée) ; read_all_orders pour une commande de plus de 60 jours (accordée). Aucune portée nouvelle. Pas encore vérifiés par un appel réel.
// Coût demandé (règle de Shopify : 1 par objet ; convention du dépôt : connexion = 2 + first × nœud) : 2 + 3 × (1 + 5 MoneyBag × 2 + shippingLines
// 2 + 5 × 3 + refunds 5 × 3 + lineItems 2 + 50 × 3) = 587 points, sous les 1000 d'une requête (connectors/shopify-montants.test.ts le recalcule).
export const REQUETE_MONTANTS = `query MontantsCommande($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes {
    name currencyCode presentmentCurrencyCode taxesIncluded displayFinancialStatus
    totalPriceSet { shopMoney { amount currencyCode } }
    subtotalPriceSet { shopMoney { amount currencyCode } }
    totalDiscountsSet { shopMoney { amount currencyCode } }
    totalTaxSet { shopMoney { amount currencyCode } }
    totalRefundedSet { shopMoney { amount currencyCode } }
    shippingLines(first: 5) { nodes { title discountedPriceSet { shopMoney { amount currencyCode } } } pageInfo { hasNextPage } }
    refunds(first: 5) { createdAt totalRefundedSet { shopMoney { amount currencyCode } } }
    lineItems(first: 50) { nodes { title quantity discountedTotalSet(withCodeDiscounts: true) { shopMoney { amount currencyCode } } } pageInfo { hasNextPage } }
  } }
}`;

// Montants lus, en centimes (core/montant.ts enCentimes, jamais un flottant) ; null : absent ou illisible. Listes à null : tronquées ou illisibles.
// Forme attendue par core/remboursement.ts (LectureMontants), sans dépendance du cœur vers ce connecteur.
export interface MontantsShopify {
  numero: string;
  devise: string | null; // Order.currencyCode (devise de la boutique à la commande)
  devisePaiement: string | null; // Order.presentmentCurrencyCode (devise payée par la cliente ; shopMoney reste en devise de boutique)
  devisesLues: string[]; // devise de chaque shopMoney lu : toutes doivent être celle de la commande
  taxesIncluses: boolean | null;
  statutFinancier: string | null;
  totalPaye: number | null; // totalPriceSet
  sousTotal: number | null; // subtotalPriceSet
  remises: number | null; // totalDiscountsSet (nullable dans le schéma)
  taxes: number | null; // totalTaxSet
  dejaRembourse: number | null; // totalRefundedSet
  port: number | null; // somme des discountedPriceSet des lignes d'expédition non retirées ; null si plus de 5 lignes ou une illisible
  titresLivraison: string[] | null;
  remboursements: { le: string | null; montant: number | null }[] | null; // null : 5 lus ou plus (peut-être tronquée)
  lignes: { titre: string | null; quantite: number | null; total: number | null }[] | null; // null : plus de 50 lignes
}

function argent(sac: unknown, devises: string[]): number | null {
  if (!estObjet(sac) || !estObjet(sac.shopMoney)) return null;
  const devise = texte(sac.shopMoney.currencyCode);
  if (devise !== null) devises.push(devise);
  return typeof sac.shopMoney.amount === 'string' ? enCentimes(sac.shopMoney.amount) : null;
}

export function decoderMontants(brut: unknown): MontantsShopify {
  if (!estObjet(brut)) throw forme();
  const numero = normaliserNumero(typeof brut.name === 'string' ? brut.name : '');
  if (numero === null) throw forme();
  const devises: string[] = [];
  const somme = (v: (number | null)[]): number | null => (v.every((x): x is number => x !== null) ? v.reduce((a, b) => a + b, 0) : null);
  let port: number | null = null;
  let titresLivraison: string[] | null = null;
  const sl = brut.shippingLines;
  if (estObjet(sl) && Array.isArray(sl.nodes) && !(estObjet(sl.pageInfo) && sl.pageInfo.hasNextPage === true)) {
    port = somme(sl.nodes.map((n) => (estObjet(n) ? argent(n.discountedPriceSet, devises) : null)));
    const t = sl.nodes.map((n) => (estObjet(n) ? texte(n.title) : null));
    titresLivraison = t.every((x): x is string => x !== null) ? t : null;
  }
  let remboursements: MontantsShopify['remboursements'] = null;
  if (Array.isArray(brut.refunds) && brut.refunds.length < REMBOURSEMENTS_LUS_MAX) {
    remboursements = brut.refunds.map((r) => (estObjet(r) ? { le: texte(r.createdAt), montant: argent(r.totalRefundedSet, devises) } : { le: null, montant: null }));
  }
  let lignes: MontantsShopify['lignes'] = null;
  const li = brut.lineItems;
  if (estObjet(li) && Array.isArray(li.nodes) && !(estObjet(li.pageInfo) && li.pageInfo.hasNextPage === true)) {
    lignes = li.nodes.map((n) => (estObjet(n)
      ? { titre: texte(n.title), quantite: typeof n.quantity === 'number' && Number.isInteger(n.quantity) ? n.quantity : null, total: argent(n.discountedTotalSet, devises) }
      : { titre: null, quantite: null, total: null }));
  }
  const statut = texte(brut.displayFinancialStatus);
  return {
    numero,
    devise: texte(brut.currencyCode),
    devisePaiement: texte(brut.presentmentCurrencyCode),
    taxesIncluses: typeof brut.taxesIncluded === 'boolean' ? brut.taxesIncluded : null,
    statutFinancier: statut !== null && (STATUTS_FINANCIERS as readonly string[]).includes(statut) ? statut : null,
    totalPaye: argent(brut.totalPriceSet, devises),
    sousTotal: argent(brut.subtotalPriceSet, devises),
    remises: argent(brut.totalDiscountsSet, devises),
    taxes: argent(brut.totalTaxSet, devises),
    dejaRembourse: argent(brut.totalRefundedSet, devises),
    port,
    titresLivraison,
    remboursements,
    lignes,
    devisesLues: devises,
  };
}

// Une requête, même garde et même revérification du nom que commandeParNom ; null quand aucune commande ne porte exactement ce nom.
export async function montantsDeCommande(config: ConfigShopify, jeton: string, nom: string, o: LectureBornee = {}): Promise<MontantsShopify | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#[A-Z0-9-]{1,20}$/.test(numero)) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_MONTANTS, { recherche: `name:${numero}` }, o);
  return noeuds(estObjet(data) ? data.orders : null).map(decoderMontants).find((m) => m.numero === numero) ?? null;
}

// ---------- fiche de l'application (lecture seule) ----------

// Fiche lue par l'application au moment de l'affichage (docs/application.md §3) : la commande, ses tags et le client Shopify qui la porte
// (nom affiché, tags, nombre de commandes). Portées read_orders et read_customers, déjà accordées. Rien n'est gardé en base.
// Noms de champs de la documentation Admin GraphQL (Order.tags, Customer.displayName, Customer.tags, Customer.numberOfOrders),
// pas encore vérifiés par un appel réel.
export interface FicheCommandeShopify {
  commande: CommandeShopify;
  tags: string[]; // tags de la commande
  client: { id: string | null; nom: string | null; tags: string[]; commandes: number | null } | null; // id : identifiant numérique Shopify du client (fiche /clients/shopify/<id>)
}

const REQUETE_FICHE = `query FicheCommande($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes { ...ChampsCommande tags ${NOMS_COMMANDE} customer { id ${NOMS_CLIENT} tags numberOfOrders } } }
}${CHAMPS}`;

// « gid://shopify/Customer/123 » → '123' ; autre forme : null (jamais une valeur inventée).
export const idClient = (v: unknown): string | null => {
  const m = typeof v === 'string' ? /^gid:\/\/shopify\/Customer\/(\d{1,20})$/.exec(v) : null;
  return m ? m[1]! : null;
};

const tagsDe = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap((t) => (typeof t === 'string' && t.trim() !== '' ? [t.trim()] : [])) : []);

export function decoderFiche(brut: unknown): FicheCommandeShopify {
  const commande = decoderCommande(brut);
  const b = brut as Record<string, unknown>;
  const c = estObjet(b.customer) ? b.customer : null;
  // numberOfOrders est un UnsignedInt64, sérialisé en chaîne.
  const n = c === null ? null : typeof c.numberOfOrders === 'string' && /^\d{1,9}$/.test(c.numberOfOrders) ? Number(c.numberOfOrders) : null;
  return { commande, tags: tagsDe(b.tags), client: c === null ? null : { id: idClient(c.id), nom: nomShopify(c, b), tags: tagsDe(c.tags), commandes: n } };
}

// Même garde et même revérification du nom que commandeParNom ; null quand aucune commande ne porte exactement ce nom.
export async function ficheDeCommande(config: ConfigShopify, jeton: string, nom: string): Promise<FicheCommandeShopify | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#[A-Z0-9-]{1,20}$/.test(numero)) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_FICHE, { recherche: `name:${numero}` });
  return noeuds(estObjet(data) ? data.orders : null).map(decoderFiche).find((f) => f.commande.numero === numero) ?? null;
}

// ---------- suivi d'expédition de l'enquête (lot IA-2, docs/agent-ia.md brique 1) ----------

// Statut d'expédition et suivis transporteur d'une commande, pour les faits de l'enquête (core/enquete.ts). Seuls le nom du transporteur
// (`company`) et le n° (`number`) de chaque suivi sont demandés : jamais le lien de suivi, qui porte souvent le code postal. Le n° reste en
// mémoire, réduit à « présent » par l'enquête ; rien n'est gardé en base. Noms de champs de la documentation Admin GraphQL (Order.fulfillments,
// Fulfillment.status, Fulfillment.trackingInfo, FulfillmentTrackingInfo.company et .number), pas encore vérifiés par un appel réel.
export interface SuiviShopify {
  numero: string; // '#15400'
  statutExpedition: string; // displayFulfillmentStatus brut
  annulee: boolean;
  expeditions: { statut: string | null; suivis: { transporteur: string | null; numero: string | null }[] }[];
  // ENQUETE-COMMANDE-EMAIL-1219 : Order.createdAt et Order.displayFinancialStatus (champs déjà lus par ChampsCommande) ; null : illisible.
  creeeLe?: string | null;
  statutFinancier?: string | null;
}

const REQUETE_SUIVI = `query SuiviDeCommande($recherche: String!) {
  orders(first: 3, query: $recherche) {
    nodes { name createdAt displayFulfillmentStatus displayFinancialStatus cancelledAt fulfillments(first: 10) { status trackingInfo(first: 5) { company number } } }
  }
}`;

export function decoderSuivi(brut: unknown): SuiviShopify {
  if (!estObjet(brut)) throw forme();
  const numero = normaliserNumero(typeof brut.name === 'string' ? brut.name : '');
  const statut = texte(brut.displayFulfillmentStatus);
  if (numero === null || statut === null || !Array.isArray(brut.fulfillments)) throw forme();
  return {
    numero,
    statutExpedition: statut,
    annulee: texte(brut.cancelledAt) !== null,
    creeeLe: ((c) => (c !== null && !Number.isNaN(Date.parse(c)) ? c : null))(texte(brut.createdAt)),
    statutFinancier: texte(brut.displayFinancialStatus),
    expeditions: brut.fulfillments.map((f) => {
      if (!estObjet(f) || !Array.isArray(f.trackingInfo)) throw forme();
      return {
        statut: texte(f.status),
        suivis: f.trackingInfo.map((t) => (estObjet(t) ? { transporteur: texte(t.company), numero: texte(t.number) } : { transporteur: null, numero: null })),
      };
    }),
  };
}

// Même garde et même revérification du nom que commandeParNom ; null quand aucune commande ne porte exactement ce nom. L'enquête l'appelle
// avec un seul essai et son signal (jobs/passage.ts, sourcesReelles).
export async function suiviDeCommande(config: ConfigShopify, jeton: string, nom: string, o: LectureBornee = {}): Promise<SuiviShopify | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#[A-Z0-9-]{1,20}$/.test(numero)) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_SUIVI, { recherche: `name:${numero}` }, o);
  return noeuds(estObjet(data) ? data.orders : null).map(decoderSuivi).find((s) => s.numero === numero) ?? null;
}

// ---------- livraison et suivi de la fiche commande (lecture seule, rendu seul) ----------

// Adresse de livraison, adresse de facturation, mode de livraison, point relais et suivi des expéditions d'une commande, lus au moment de
// l'affichage (portée read_orders, déjà accordée). Rien n'est gardé en base : noms, adresses et téléphones ne vivent que le temps du rendu.
// Champs de la documentation Admin GraphQL 2026-01 (lue le 2026-11-15) : Order.email, phone, shippingAddress, billingAddress (MailingAddress :
// name, company, address1, address2, zip, city, country, phone), shippingLines (title, code, source), customAttributes (key, value),
// fulfillments (status, displayStatus, createdAt, deliveredAt, trackingInfo : company, number, url). Pas encore vérifiés par un appel réel.
export interface AdresseShopify {
  destinataire: string | null;
  societe: string | null;
  ligne1: string | null;
  ligne2: string | null;
  codePostal: string | null;
  ville: string | null;
  pays: string | null;
  telephone: string | null;
}
export interface ModeLivraisonShopify { titre: string | null; code: string | null; source: string | null }
export interface PointRelaisShopify {
  nom: string | null; // société de l'adresse de livraison quand elle existe
  adresse: AdresseShopify;
  indice: 'titre' | 'code' | 'attribut'; // ce qui a fait reconnaître le point relais (jamais la société seule)
}
export interface SuiviExpeditionShopify { transporteur: string | null; numero: string | null; url: string | null }
export interface ExpeditionShopify {
  statut: string | null; // Fulfillment.status brut
  etat: string | null; // Fulfillment.displayStatus brut
  creeeLe: string | null;
  livreeLe: string | null;
  suivis: SuiviExpeditionShopify[];
}
export interface LivraisonShopify {
  numero: string;
  email: string | null;
  telephone: string | null;
  adresse: AdresseShopify | null;
  facturation: AdresseShopify | null; // null quand elle est absente ou identique à l'adresse de livraison
  modes: ModeLivraisonShopify[];
  pointRelais: PointRelaisShopify | null;
  expeditions: ExpeditionShopify[];
}

const MOT_RELAIS = /relais|relay|pudo|parcel\s?shop|point\s+(?:de\s+)?(?:retrait|livraison)|locker|access\s?point|chrono\s?pick-?up/i;
const CLE_RELAIS = /relais|relay|pudo|parcel|pickup|point/i;

const adresseDe = (v: unknown): AdresseShopify | null => {
  if (!estObjet(v)) return null;
  const a: AdresseShopify = {
    destinataire: texte(v.name), societe: texte(v.company), ligne1: texte(v.address1), ligne2: texte(v.address2),
    codePostal: texte(v.zip), ville: texte(v.city), pays: texte(v.country), telephone: texte(v.phone),
  };
  return Object.values(a).every((x) => x === null) ? null : a;
};
// Seuls les champs postaux et le destinataire comptent : un téléphone différent ne fait pas une autre adresse de facturation.
const CHAMPS_POSTAUX: readonly (keyof AdresseShopify)[] = ['destinataire', 'societe', 'ligne1', 'ligne2', 'codePostal', 'ville', 'pays'];
const memeAdresse = (a: AdresseShopify, b: AdresseShopify): boolean => CHAMPS_POSTAUX.every((k) => (a[k] ?? '').toLowerCase() === (b[k] ?? '').toLowerCase());

// Point relais : reconnu au titre ou au code du mode de livraison, ou à un attribut de commande (clé de relais avec une valeur, ou clé de point
// avec une valeur de relais). La société de l'adresse seule ne décide jamais (un salon peut s'appeler « Relais Beauté »), ni une consigne de livraison.
// Le nom est la société de l'adresse, jamais un texte deviné. Sans indice : null.
export function detecterPointRelais(modes: readonly ModeLivraisonShopify[], adresse: AdresseShopify | null, attributs: readonly { cle: string; valeur: string }[]): PointRelaisShopify | null {
  if (adresse === null) return null;
  const indice: PointRelaisShopify['indice'] | null = modes.some((m) => m.titre !== null && MOT_RELAIS.test(m.titre)) ? 'titre'
    : modes.some((m) => m.code !== null && MOT_RELAIS.test(m.code)) ? 'code'
    : attributs.some((a) => (MOT_RELAIS.test(a.cle) && a.valeur.trim() !== '') || (CLE_RELAIS.test(a.cle) && MOT_RELAIS.test(a.valeur))) ? 'attribut' : null;
  return indice === null ? null : { nom: adresse.societe, adresse, indice };
}

export function decoderLivraison(brut: unknown): LivraisonShopify {
  if (!estObjet(brut)) throw forme();
  const numero = normaliserNumero(typeof brut.name === 'string' ? brut.name : '');
  if (numero === null || !Array.isArray(brut.fulfillments)) throw forme();
  const adresse = adresseDe(brut.shippingAddress);
  const fact = adresseDe(brut.billingAddress);
  const modes = noeuds(brut.shippingLines).map((m) => (estObjet(m) ? { titre: texte(m.title), code: texte(m.code), source: texte(m.source) } : { titre: null, code: null, source: null }));
  const attributs = (Array.isArray(brut.customAttributes) ? brut.customAttributes : []).flatMap((a) => (estObjet(a) && texte(a.key) !== null ? [{ cle: texte(a.key)!, valeur: texte(a.value) ?? '' }] : []));
  return {
    numero,
    email: texte(brut.email)?.toLowerCase() ?? null,
    telephone: texte(brut.phone) ?? adresse?.telephone ?? null,
    adresse,
    facturation: fact === null || (adresse !== null && memeAdresse(adresse, fact)) ? null : fact,
    modes,
    pointRelais: detecterPointRelais(modes, adresse, attributs),
    expeditions: brut.fulfillments.map((f) => {
      if (!estObjet(f)) throw forme();
      return {
        statut: texte(f.status), etat: texte(f.displayStatus), creeeLe: texte(f.createdAt), livreeLe: texte(f.deliveredAt),
        suivis: (Array.isArray(f.trackingInfo) ? f.trackingInfo : []).map((t) => (estObjet(t) ? { transporteur: texte(t.company), numero: texte(t.number), url: texte(t.url) } : { transporteur: null, numero: null, url: null })),
      };
    }),
  };
}

const REQUETE_LIVRAISON = `query LivraisonDeCommande($recherche: String!) {
  orders(first: 3, query: $recherche) {
    nodes {
      name email phone
      shippingAddress { name company address1 address2 zip city country phone }
      billingAddress { name company address1 address2 zip city country phone }
      shippingLines(first: 5) { nodes { title code source } }
      customAttributes { key value }
      fulfillments(first: 10) { status displayStatus createdAt deliveredAt trackingInfo(first: 5) { company number url } }
    }
  }
}`;

// Même garde et même revérification du nom que commandeParNom ; null quand aucune commande ne porte exactement ce nom.
export async function livraisonDeCommande(config: ConfigShopify, jeton: string, nom: string): Promise<LivraisonShopify | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#[A-Z0-9-]{1,20}$/.test(numero)) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_LIVRAISON, { recherche: `name:${numero}` });
  return noeuds(estObjet(data) ? data.orders : null).map(decoderLivraison).find((l) => l.numero === numero) ?? null;
}

// ---------- clients (CRM de l'application, lot L7b) : liste, fiche, recherche ----------
// Lectures « query » seules, portées read_customers et read_orders. Noms de champs de la documentation Admin GraphQL (2026-01, lue le
// 2026-11-12 : Customer.displayName, defaultEmailAddress, defaultPhoneNumber, numberOfOrders, amountSpent, lastOrder, tags,
// Customer.orders), pas encore vérifiés par un appel réel. Nom, adresse e-mail et téléphone ne servent qu'au rendu : l'appelant ne les garde pas.

export interface ClientShopify {
  id: string; // identifiant numérique (le seul morceau permis dans une URL)
  nom: string | null;
  email: string | null; // en minuscules
  telephone: string | null;
  commandes: number | null;
  depense: { montant: string; devise: string } | null;
  tags: string[];
  creeLe: string | null;
  majLe: string | null;
  derniereCommande: { numero: string; creeeLe: string } | null;
}

export interface PageClients {
  clients: ClientShopify[];
  suivant: string | null; // curseur de la page suivante, null en fin de liste
}

export interface FicheClientShopify {
  client: ClientShopify;
  emails: string[]; // adresse du client puis celles de ses commandes (un client, plusieurs adresses), minuscules, sans doublon
  commandes: CommandeShopify[]; // de la plus récente à la plus ancienne
  commandesNonLues: boolean; // plus anciennes que les pages lues
}

export interface ClientDeCommande {
  numero: string;
  email: string | null;
  clientId: string | null;
  nom: string | null;
}

// Le téléphone (protected customer data) n'est demandé que par la fiche : un champ refusé ne casse pas la liste ni la recherche.
const CHAMPS_CLIENT = `
fragment ChampsClient on Customer {
  id
  ${NOMS_CLIENT}
  defaultEmailAddress { emailAddress }
  numberOfOrders
  amountSpent { amount currencyCode }
  tags
  createdAt
  updatedAt
  lastOrder { name createdAt }
}`;

export const TAILLE_PAGE_CLIENTS = 25;
const COMMANDES_PAR_PAGE = 5; // coût demandé sous les 1000 points : 5 commandes de ChampsCommande (50 lignes, 10 retours)
const PAGES_COMMANDES_CLIENT = 4;
export const COMMANDES_CLIENT_MAX = COMMANDES_PAR_PAGE * PAGES_COMMANDES_CLIENT;
export const NUMEROS_MAX = 40;

const REQUETE_CLIENTS = `query ClientsDeLaBoutique($apres: String, $recherche: String, $tri: CustomerSortKeys!, $inverse: Boolean!) {
  customers(first: ${TAILLE_PAGE_CLIENTS}, after: $apres, query: $recherche, sortKey: $tri, reverse: $inverse) {
    nodes { ...ChampsClient }
    pageInfo { hasNextPage endCursor }
  }
}${CHAMPS_CLIENT}`;

const REQUETE_FICHE_CLIENT = `query FicheClient($id: ID!, $apres: String) {
  customer(id: $id) {
    ...ChampsClient
    defaultPhoneNumber { phoneNumber }
    orders(first: ${COMMANDES_PAR_PAGE}, after: $apres, sortKey: CREATED_AT, reverse: true) {
      nodes { ...ChampsCommande }
      pageInfo { hasNextPage endCursor }
    }
  }
}${CHAMPS_CLIENT}${CHAMPS}`;

const REQUETE_CLIENTS_DES_COMMANDES = `query ClientsDesCommandes($recherche: String!) {
  orders(first: ${NUMEROS_MAX}, query: $recherche) { nodes { name email ${NOMS_COMMANDE} customer { id ${NOMS_CLIENT} } } }
}`;

export function decoderClient(brut: unknown): ClientShopify {
  if (!estObjet(brut)) throw forme();
  const id = idClient(brut.id);
  if (id === null) throw forme();
  const email = estObjet(brut.defaultEmailAddress) ? texte(brut.defaultEmailAddress.emailAddress) : null;
  const tel = estObjet(brut.defaultPhoneNumber) ? texte(brut.defaultPhoneNumber.phoneNumber) : null;
  // numberOfOrders est un UnsignedInt64 sérialisé en chaîne ; une valeur illisible reste inconnue.
  const n = typeof brut.numberOfOrders === 'string' && /^\d{1,9}$/.test(brut.numberOfOrders) ? Number(brut.numberOfOrders) : typeof brut.numberOfOrders === 'number' ? brut.numberOfOrders : null;
  const montant = estObjet(brut.amountSpent) && typeof brut.amountSpent.amount === 'string' && /^\d+(\.\d+)?$/.test(brut.amountSpent.amount) ? brut.amountSpent : null;
  const devise = montant === null ? null : codeSur(montant.currencyCode, '');
  const derniere = estObjet(brut.lastOrder) ? brut.lastOrder : null;
  const numero = derniere === null ? null : normaliserNumero(typeof derniere.name === 'string' ? derniere.name : '');
  const creeeLe = derniere === null ? null : texte(derniere.createdAt);
  return {
    id,
    nom: nomShopify(brut),
    email: email?.toLowerCase() ?? null,
    telephone: tel,
    commandes: n,
    depense: montant === null || devise === '' ? null : { montant: montant.amount as string, devise: devise as string },
    tags: tagsDe(brut.tags),
    creeLe: texte(brut.createdAt),
    majLe: texte(brut.updatedAt),
    derniereCommande: numero !== null && creeeLe !== null ? { numero, creeeLe } : null,
  };
}

export const infoPage = (connexion: unknown): { suite: boolean; curseur: string | null } => {
  const info: Record<string, unknown> = estObjet(connexion) && estObjet(connexion.pageInfo) ? connexion.pageInfo : {};
  return { suite: info.hasNextPage === true, curseur: typeof info.endCursor === 'string' && info.endCursor !== '' ? info.endCursor : null };
};

// Curseur rendu par Shopify, rejoué tel quel : forme base64 seulement (il part dans une variable GraphQL, jamais dans la requête).
const CURSEUR = /^[A-Za-z0-9+/=_-]{1,600}$/;

// Texte saisi pour la recherche : lettres, chiffres, @ . + - _ et espaces seulement (aucune syntaxe de recherche Shopify : deux-points,
// guillemet, étoile, parenthèse), 80 caractères au plus. Les opérateurs booléens sont retirés aussi : « - » en tête de jeton (négation),
// OR, AND et NOT nus ; un trait d'union au milieu d'un nom reste. Une adresse ou un téléphone devient une recherche sur son champ.
export function rechercheClients(saisie: string): string | null {
  const net = saisie.normalize('NFKC').replace(/[^\p{L}\p{N}@.+_\- ]/gu, ' ').split(/\s+/)
    .map((j) => j.replace(/^-+/, '')).filter((j) => j !== '' && !/^(?:OR|AND|NOT)$/.test(j)).join(' ').slice(0, 80).trim();
  if (net === '') return null;
  if (/^[^\s@]+@[^\s@]+$/.test(net)) return `email:"${net.toLowerCase()}"`;
  if (/^\+?[\d ]{6,20}$/.test(net) && /\d{6}/.test(net.replace(/ /g, ''))) return `phone:"${net.replace(/ /g, '')}"`;
  return net;
}

// Une page de clients, la plus récemment modifiée d'abord ; avec une recherche, par pertinence. Sans curseur : première page.
export async function listerClients(config: ConfigShopify, jeton: string, o: { apres?: string | null; recherche?: string | null } = {}): Promise<PageClients> {
  const apres = o.apres ?? null;
  if (apres !== null && !CURSEUR.test(apres)) throw new ErreurShopify(0, 'Shopify : curseur invalide', 'argument_invalide');
  const recherche = o.recherche ?? null;
  const data = await graphql(config, jeton, REQUETE_CLIENTS, {
    apres, recherche, tri: recherche === null ? 'UPDATED_AT' : 'RELEVANCE', inverse: recherche === null,
  });
  const clients = estObjet(data.customers) ? data.customers : null;
  const { suite, curseur } = infoPage(clients);
  return { clients: noeuds(clients).map(decoderClient), suivant: suite ? curseur : null };
}

// Fiche d'un client par son identifiant numérique : ses commandes (de la plus récente, COMMANDES_CLIENT_MAX au plus), ses adresses
// e-mail (la sienne et celles de ses commandes). null : aucun client de cet identifiant.
export async function clientParId(config: ConfigShopify, jeton: string, id: string): Promise<FicheClientShopify | null> {
  if (!/^[1-9]\d{0,19}$/.test(id)) throw new ErreurShopify(0, 'Shopify : identifiant client invalide', 'argument_invalide');
  let client: ClientShopify | null = null;
  const commandes: CommandeShopify[] = [];
  let apres: string | null = null;
  let suite = false;
  for (let page = 0; page < PAGES_COMMANDES_CLIENT; page++) {
    const data = await graphql(config, jeton, REQUETE_FICHE_CLIENT, { id: `gid://shopify/Customer/${id}`, apres });
    if (data.customer === null) return null;
    if (!estObjet(data.customer)) throw forme();
    client ??= decoderClient(data.customer);
    if (client.id !== id) throw forme();
    commandes.push(...noeuds(data.customer.orders).map(decoderCommande));
    const info = infoPage(data.customer.orders);
    suite = info.suite;
    if (!suite) break;
    if (info.curseur === null) throw forme();
    apres = info.curseur;
  }
  if (client === null) return null;
  const emails = [...new Set([client.email, ...commandes.map((c) => c.email)].filter((e): e is string => e !== null))];
  return { client, emails, commandes, commandesNonLues: suite };
}

// Client Shopify qui porte chacune des commandes citées (nom affiché, adresse de la commande, identifiant) : une requête pour la page.
// La recherche Shopify n'est pas une égalité stricte : chaque nom est revérifié contre la liste demandée.
// Numéro de commande utilisable dans une recherche Shopify (normalisé), sinon null : « # » seul, un n° d'un autre système.
export function numeroCommandeValide(n: string): string | null {
  const num = normaliserNumero(n);
  return num !== null && /^#[A-Z0-9-]{1,20}$/.test(num) ? num : null;
}

export async function clientsDesCommandes(config: ConfigShopify, jeton: string, numeros: string[]): Promise<ClientDeCommande[]> {
  const voulus = new Set<string>();
  for (const n of numeros) {
    const num = numeroCommandeValide(n);
    if (num === null) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
    voulus.add(num);
  }
  if (voulus.size === 0) return [];
  if (voulus.size > NUMEROS_MAX) throw new ErreurShopify(0, 'Shopify : trop de numéros de commande', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_CLIENTS_DES_COMMANDES, { recherche: [...voulus].map((n) => `name:${n}`).join(' OR ') });
  return noeuds(data.orders).flatMap((o): ClientDeCommande[] => {
    if (!estObjet(o)) throw forme();
    const numero = normaliserNumero(typeof o.name === 'string' ? o.name : '');
    if (numero === null) throw forme();
    if (!voulus.has(numero)) return [];
    const c = estObjet(o.customer) ? o.customer : null;
    return [{ numero, email: texte(o.email)?.toLowerCase() ?? null, clientId: c === null ? null : idClient(c.id), nom: nomShopify(c, o) }];
  });
}

// ---------- client retrouvé par son nom (lot « identité de la cliente ») ----------

const plierNom = (n: string): string => n.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const COMMANDES_RETROUVEES_MAX = 5;

// Recherche de secours quand l'adresse du demandeur ne donne aucune commande : le nom complet lu dans le message est cherché parmi les clients.
// Retenu seulement si UN SEUL client porte exactement ce nom (casse, accents et ponctuation repliés) et que le nom a au moins deux mots ;
// sinon null (aucun, plusieurs, ou plus d'une page de résultats : rien n'est deviné). Une page de clients, puis les commandes de ce client (clientParId, au plus
// PAGES_COMMANDES_CLIENT requêtes). Le nom ne sert que de variable de recherche : jamais gardé, jamais journalisé.
export async function clientParNomExact(config: ConfigShopify, jeton: string, nom: string): Promise<{ id: string; numeros: string[] } | null> {
  const voulu = plierNom(nom);
  if (voulu.split(' ').length < 2 || voulu.length > 80) return null;
  const recherche = rechercheClients(nom);
  if (recherche === null) return null;
  const page = await listerClients(config, jeton, { recherche });
  // Une page suivante existe : un homonyme exact peut s'y cacher, l'unicité ne se prouve plus ; rien n'est deviné.
  if (page.suivant !== null) return null;
  const trouves = page.clients.filter((c) => c.nom !== null && plierNom(c.nom) === voulu);
  if (trouves.length !== 1) return null;
  const fiche = await clientParId(config, jeton, trouves[0]!.id);
  return fiche === null ? null : { id: fiche.client.id, numeros: fiche.commandes.slice(0, COMMANDES_RETROUVEES_MAX).map((c) => c.numero) };
}

// ---------- client retrouvé par son téléphone (lot « faits de la demande », 2026-11-23) ----------

const chiffresTel = (t: string): string => t.replace(/\D/g, '');
// Même téléphone : mêmes chiffres, ou mêmes 9 derniers chiffres (indicatif écrit d'un côté, 0 national de l'autre). Au moins 9 chiffres.
export function memeTelephone(a: string | null, b: string | null): boolean {
  const x = chiffresTel(a ?? '');
  const y = chiffresTel(b ?? '');
  return x.length >= 9 && y.length >= 9 && (x === y || x.slice(-9) === y.slice(-9));
}

// Le téléphone écrit par la cliente est cherché parmi les clients (recherche « phone: », rechercheClients). Retenu seulement si la page ne porte qu'UN
// client et que sa fiche (seule lecture qui rend le téléphone, donnée protégée) porte ce même numéro ; sinon null (rien n'est deviné). Le téléphone ne
// sert que de variable de recherche : jamais gardé, jamais journalisé.
export async function clientParTelephone(config: ConfigShopify, jeton: string, telephone: string): Promise<{ id: string; numeros: string[] } | null> {
  const recherche = rechercheClients(telephone);
  if (recherche === null || !recherche.startsWith('phone:')) return null;
  const page = await listerClients(config, jeton, { recherche });
  if (page.suivant !== null || page.clients.length !== 1) return null;
  const fiche = await clientParId(config, jeton, page.clients[0]!.id);
  if (fiche === null || !memeTelephone(fiche.client.telephone, telephone)) return null;
  return { id: fiche.client.id, numeros: fiche.commandes.slice(0, COMMANDES_RETROUVEES_MAX).map((c) => c.numero) };
}

// ---------- segments de clients et ventes (CRM business, lot L17) ----------
// Sonde en lecture du 2026-11-13 (API 2026-10) : customerSegmentMembers(first, sortKey, reverse, query en ShopifyQL de segment) rend un
// totalCount exact ; l'id d'un membre est gid://shopify/CustomerSegmentMember/N où N est l'id du Customer ; champs lus : numberOfOrders,
// amountSpent, lastOrderId. Nom, adresse et date de dernière commande viennent d'une seconde requête nodes(ids:) sur les Customer.
// Le ShopifyQL n'est jamais écrit par l'appelant : requeteSegment le compose à partir de listes fermées (segment, nombres bornés,
// périodes énumérées). Aucun texte libre n'y entre.

export const SEGMENTS = ['acheteurs', 'fideles', 'grands_comptes', 'a_risque', 'nouveaux', 'pros'] as const;
export type Segment = (typeof SEGMENTS)[number];

// Seuils réglables en code. Grand compte : montant dépensé total, dans la devise de la boutique.
export const SEUIL_GRAND_COMPTE = 1000;
// Étiquette Shopify posée par l'équipe sur les clients professionnels (nom à confirmer par Simon).
export const ETIQUETTE_PRO = 'pro';
if (!/^[A-Za-z0-9 _-]{1,40}$/.test(ETIQUETTE_PRO)) throw new Error('ETIQUETTE_PRO : caractères hors liste');

// Conditions de chaque segment, jointes par AND seulement. « Fidèles » est la condition sondée : 3 commandes ou plus au total, dont
// la dernière dans les 12 derniers mois (ShopifyQL ne compte pas les commandes d'une période).
const CONDITIONS: Record<Segment, readonly string[]> = {
  acheteurs: ['number_of_orders >= 1'],
  fideles: ['number_of_orders >= 3', 'last_order_date >= -365d'],
  grands_comptes: [`amount_spent >= ${SEUIL_GRAND_COMPTE}`],
  a_risque: ['number_of_orders >= 2', 'last_order_date < -180d'],
  nouveaux: ['first_order_date >= -90d'],
  pros: [`customer_tags CONTAINS '${ETIQUETTE_PRO}'`],
};

// Période de la dernière commande (filtre) : liste fermée.
export const PERIODES_DERNIERE = {
  moins_30j: 'last_order_date >= -30d',
  moins_90j: 'last_order_date >= -90d',
  moins_365j: 'last_order_date >= -365d',
  plus_90j: 'last_order_date < -90d',
  plus_180j: 'last_order_date < -180d',
  plus_365j: 'last_order_date < -365d',
  // Fenêtres fermées des deux côtés (chantier « Mes chiffres », §D.7) : deux conditions jointes par AND comme a_risque. Opérateurs et décalages documentés
  // (shopify.dev, lu le 2026-11-15) ; une sonde de comptage (compterSegment) valide chaque clé avant mise en service.
  entre_60j_180j: 'last_order_date >= -180d AND last_order_date < -60d',
  entre_90j_365j: 'last_order_date >= -365d AND last_order_date < -90d',
} as const;
export type PeriodeDerniere = keyof typeof PERIODES_DERNIERE;
// Période de la PREMIÈRE commande (filtre, lot M2 : « Nouvelles clientes du mois » = première commande dans les 30 jours) : même attribut que le segment
// `nouveaux` (`first_order_date`), liste fermée.
export const PERIODES_PREMIERE = { moins_30j: 'first_order_date >= -30d' } as const;
export type PeriodePremiere = keyof typeof PERIODES_PREMIERE;

export interface FiltresSegment {
  commandesMin?: number; // entier de 1 à 100 000
  commandesExactes?: number; // entier de 1 à 100 000 : number_of_orders = N (opérateur = documenté, entiers seulement ; lot U6)
  depenseMin?: number; // entier de 1 à 10 000 000
  derniere?: PeriodeDerniere;
  premiere?: PeriodePremiere;
  abonneesEmail?: true; // seulement les clientes abonnées aux e-mails marketing (email_subscription_status = 'SUBSCRIBED', valeur documentée)
  // A acheté ce produit entre il y a `depuisJours` et il y a `jusquaJours` jours (entiers ; id de 1 à 999 999 999 999 999, jours de 1 à 1 095,
  // depuisJours >= jusquaJours) : products_purchased MATCHES (id = …, date BETWEEN -Nd AND -Md), forme documentée.
  produit?: { id: number; depuisJours: number; jusquaJours: number };
}
export const BORNES_FILTRES = { commandesMin: [1, 100_000], commandesExactes: [1, 100_000], depenseMin: [1, 10_000_000] } as const;
export const BORNES_FILTRE_PRODUIT = { id: [1, 999_999_999_999_999], jours: [1, 1_095] } as const;

// Tri par en-tête : clé de l'application → sortKey de customerSegmentMembers.
export const TRIS = { commandes: 'number_of_orders', depense: 'amount_spent', derniere: 'last_order_date', anciennete: 'created_at' } as const;
export type Tri = keyof typeof TRIS;

const invalide = (quoi: string): ErreurShopify => new ErreurShopify(0, `Shopify : ${quoi} hors liste`, 'argument_invalide');

// ShopifyQL du segment et des filtres. Toute entrée hors liste lève (segment inconnu, clé de filtre inconnue, nombre non entier ou hors
// bornes, période inconnue) : jamais une requête « au mieux ».
export function requeteSegment(segment: Segment, filtres: FiltresSegment = {}): string {
  if (typeof segment !== 'string' || !Object.hasOwn(CONDITIONS, segment)) throw invalide('segment');
  if (typeof filtres !== 'object' || filtres === null) throw invalide('filtre');
  const conditions = [...CONDITIONS[segment]];
  for (const [cle, v] of Object.entries(filtres)) {
    if (v === undefined) continue;
    if (cle === 'commandesMin' || cle === 'commandesExactes' || cle === 'depenseMin') {
      const [min, max] = BORNES_FILTRES[cle];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw invalide('nombre');
      conditions.push(cle === 'commandesExactes' ? `number_of_orders = ${v}` : `${cle === 'commandesMin' ? 'number_of_orders' : 'amount_spent'} >= ${v}`);
    } else if (cle === 'derniere') {
      if (typeof v !== 'string' || !Object.hasOwn(PERIODES_DERNIERE, v)) throw invalide('période');
      conditions.push(PERIODES_DERNIERE[v as PeriodeDerniere]);
    } else if (cle === 'premiere') {
      if (typeof v !== 'string' || !Object.hasOwn(PERIODES_PREMIERE, v)) throw invalide('période');
      conditions.push(PERIODES_PREMIERE[v as PeriodePremiere]);
    } else if (cle === 'abonneesEmail') {
      if (v !== true) throw invalide('filtre');
      conditions.push("email_subscription_status = 'SUBSCRIBED'");
    } else if (cle === 'produit') {
      if (typeof v !== 'object' || v === null) throw invalide('nombre');
      const { id, depuisJours, jusquaJours } = v as Record<string, unknown>;
      const entier = (x: unknown, [min, max]: readonly [number, number]): x is number => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max;
      if (Object.keys(v).some((k) => !['id', 'depuisJours', 'jusquaJours'].includes(k))) throw invalide('filtre');
      if (!entier(id, BORNES_FILTRE_PRODUIT.id) || !entier(depuisJours, BORNES_FILTRE_PRODUIT.jours) || !entier(jusquaJours, BORNES_FILTRE_PRODUIT.jours) || depuisJours < jusquaJours) throw invalide('nombre');
      conditions.push(`products_purchased MATCHES (id = ${id}, date BETWEEN -${depuisJours}d AND -${jusquaJours}d)`);
    } else {
      throw invalide('filtre');
    }
  }
  return conditions.join(' AND ');
}

export interface MembreSegment {
  id: string; // identifiant numérique du Customer
  commandes: number | null;
  depense: { montant: string; devise: string } | null;
  derniereCommandeId: string | null; // identifiant numérique de la commande
}
export interface PageSegment { total: number; membres: MembreSegment[]; suivant: string | null }

const entierShopify = (v: unknown): number | null =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : typeof v === 'string' && /^\d{1,12}$/.test(v) ? Number(v) : null;

const montantShopify = (v: unknown): { montant: string; devise: string } | null => {
  if (!estObjet(v) || typeof v.amount !== 'string' || !/^-?\d+(\.\d+)?$/.test(v.amount)) return null;
  const devise = codeSur(v.currencyCode, '');
  return devise === '' ? null : { montant: v.amount, devise };
};

// Membre d'un segment : l'id doit avoir la forme sondée (CustomerSegmentMember) ; toute autre forme fait échouer la lecture.
export function decoderMembre(brut: unknown): MembreSegment {
  if (!estObjet(brut)) throw forme();
  const m = typeof brut.id === 'string' ? /^gid:\/\/shopify\/CustomerSegmentMember\/(\d{1,20})$/.exec(brut.id) : null;
  if (m === null) throw forme();
  const derniere = typeof brut.lastOrderId === 'string' ? /^gid:\/\/shopify\/Order\/(\d{1,20})$/.exec(brut.lastOrderId) : null;
  return { id: m[1]!, commandes: entierShopify(brut.numberOfOrders), depense: montantShopify(brut.amountSpent), derniereCommandeId: derniere ? derniere[1]! : null };
}

export const decoderTotal = (v: unknown): number => {
  const n = entierShopify(v);
  if (n === null) throw forme();
  return n;
};

const REQUETE_SEGMENT = `query MembresDuSegment($requete: String!, $tri: String!, $inverse: Boolean!, $apres: String, $taille: Int!) {
  customerSegmentMembers(first: $taille, after: $apres, query: $requete, sortKey: $tri, reverse: $inverse) {
    totalCount
    edges { node { id numberOfOrders amountSpent { amount currencyCode } lastOrderId } }
    pageInfo { hasNextPage endCursor }
  }
}`;

const REQUETE_COMPTE_SEGMENT = `query CompteDuSegment($requete: String!) {
  customerSegmentMembers(first: 1, query: $requete) { totalCount }
}`;

// Taille maximale d'une page de segment. Coût demandé (règle Shopify : un objet 1, une connexion 2 + first × nœud), une requête à la fois :
// MembresDuSegment = 3 + N × 2 (nœud, amountSpent) ; ClientsParIdentifiant (nodes(ids:), ChampsClient) = N × 4 (client, defaultEmailAddress,
// amountSpent, lastOrder). À 250 la seconde vaut 1 000 : sur le plafond sans marge, donc 250 n'est pas proposé ; à 100 elle vaut 400.
// Le coût réel (extensions.cost) n'est pas sondé : à relever en vrai (LectureBornee.cout).
export const TAILLE_SEGMENT_MAX = 100;
export const COUT_DEMANDE_MEMBRES = (n: number): number => 3 + n * 2;
export const COUT_DEMANDE_CLIENTS_PAR_ID = (n: number): number => n * 4;
if (Math.max(COUT_DEMANDE_MEMBRES(TAILLE_SEGMENT_MAX), COUT_DEMANDE_CLIENTS_PAR_ID(TAILLE_SEGMENT_MAX)) * 2 > PLAFOND_COUT) throw new Error('page de segment : coût demandé trop près du plafond');

export interface DemandeSegment { segment: Segment; filtres?: FiltresSegment; tri: Tri; inverse: boolean; apres?: string | null; taille?: number }

// Une page de membres d'un segment, triée par l'une des clés de TRIS, avec le total exact du segment filtré.
export async function membresDuSegment(config: ConfigShopify, jeton: string, d: DemandeSegment): Promise<PageSegment> {
  const requete = requeteSegment(d.segment, d.filtres);
  if (!Object.hasOwn(TRIS, d.tri)) throw invalide('tri');
  const taille = d.taille ?? TAILLE_PAGE_CLIENTS;
  if (!Number.isInteger(taille) || taille < 1 || taille > TAILLE_SEGMENT_MAX) throw invalide('taille');
  const apres = d.apres ?? null;
  if (apres !== null && !CURSEUR.test(apres)) throw new ErreurShopify(0, 'Shopify : curseur invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_SEGMENT, { requete, tri: TRIS[d.tri], inverse: d.inverse === true, apres, taille });
  const c = estObjet(data.customerSegmentMembers) ? data.customerSegmentMembers : null;
  if (c === null || !Array.isArray(c.edges)) throw forme();
  const membres = c.edges.map((e) => decoderMembre(estObjet(e) ? e.node : null));
  const { suite, curseur } = infoPage(c);
  return { total: decoderTotal(c.totalCount), membres, suivant: suite ? curseur : null };
}

// Nombre exact de clients d'un segment (une requête par segment : une condition refusée ne fait pas tomber les autres compteurs).
export async function compterSegment(config: ConfigShopify, jeton: string, segment: Segment, filtres: FiltresSegment = {}): Promise<number> {
  const data = await graphql(config, jeton, REQUETE_COMPTE_SEGMENT, { requete: requeteSegment(segment, filtres) });
  const c = estObjet(data.customerSegmentMembers) ? data.customerSegmentMembers : null;
  if (c === null) throw forme();
  return decoderTotal(c.totalCount);
}

const REQUETE_CLIENTS_PAR_ID = `query ClientsParIdentifiant($ids: [ID!]!) {
  nodes(ids: $ids) { ... on Customer { ...ChampsClient } }
}${CHAMPS_CLIENT}`;

// Clients Shopify par identifiant numérique (nom, adresse, dernière commande : lus au rendu, jamais gardés). Un identifiant sans client
// (supprimé) est absent du résultat.
export async function clientsParIds(config: ConfigShopify, jeton: string, ids: string[]): Promise<Map<string, ClientShopify>> {
  const uniques = [...new Set(ids)];
  if (uniques.some((id) => !/^[1-9]\d{0,19}$/.test(id))) throw new ErreurShopify(0, 'Shopify : identifiant client invalide', 'argument_invalide');
  if (uniques.length > TAILLE_SEGMENT_MAX) throw invalide('taille');
  const lus = new Map<string, ClientShopify>();
  if (uniques.length === 0) return lus;
  const data = await graphql(config, jeton, REQUETE_CLIENTS_PAR_ID, { ids: uniques.map((id) => `gid://shopify/Customer/${id}`) });
  if (!Array.isArray(data.nodes)) throw forme();
  for (const n of data.nodes) {
    if (n === null || (estObjet(n) && Object.keys(n).length === 0)) continue;
    const c = decoderClient(n);
    if (uniques.includes(c.id)) lus.set(c.id, c);
  }
  return lus;
}

// ---------- commandes légères (fiche enrichie, ventes de 30 jours) ----------

export interface CommandeLegere {
  numero: string;
  creeeLe: string; // ISO 8601
  annuleeLe: string | null;
  total: { montant: string; devise: string } | null; // totalPriceSet (montant d'origine, devise de la boutique)
}

const CHAMPS_LEGERS = `
fragment ChampsLegers on Order {
  name
  createdAt
  cancelledAt
  totalPriceSet { shopMoney { amount currencyCode } }
}`;

export function decoderCommandeLegere(brut: unknown): CommandeLegere {
  if (!estObjet(brut)) throw forme();
  const numero = normaliserNumero(typeof brut.name === 'string' ? brut.name : '');
  const creeeLe = texte(brut.createdAt);
  if (numero === null || creeeLe === null || Number.isNaN(Date.parse(creeeLe))) throw forme();
  return { numero, creeeLe, annuleeLe: texte(brut.cancelledAt), total: estObjet(brut.totalPriceSet) ? montantShopify(brut.totalPriceSet.shopMoney) : null };
}

export const COMMANDES_LEGERES_MAX = 250;

const REQUETE_HISTORIQUE = `query HistoriqueClient($id: ID!) {
  customer(id: $id) {
    id
    statistics { rfmGroup predictedSpendTier }
    orders(first: ${COMMANDES_LEGERES_MAX}, sortKey: CREATED_AT, reverse: true) {
      nodes { ...ChampsLegers }
      pageInfo { hasNextPage }
    }
  }
}${CHAMPS_LEGERS}`;

export interface HistoriqueClient {
  rfm: string | null; // statistics.rfmGroup (code de l'énumération Shopify)
  palier: string | null; // statistics.predictedSpendTier
  commandes: CommandeLegere[]; // de la plus récente à la plus ancienne
  partiel: boolean; // plus de COMMANDES_LEGERES_MAX commandes : seules les plus récentes sont lues
}

// Commandes d'un client (une requête légère, quatre champs par commande) et son segment RFM Shopify. null : aucun client de cet identifiant.
export async function historiqueClient(config: ConfigShopify, jeton: string, id: string): Promise<HistoriqueClient | null> {
  if (!/^[1-9]\d{0,19}$/.test(id)) throw new ErreurShopify(0, 'Shopify : identifiant client invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_HISTORIQUE, { id: `gid://shopify/Customer/${id}` });
  if (data.customer === null) return null;
  if (!estObjet(data.customer) || idClient(data.customer.id) !== id) throw forme();
  const s = estObjet(data.customer.statistics) ? data.customer.statistics : {};
  return {
    rfm: codeSur(s.rfmGroup, '') || null,
    palier: codeSur(s.predictedSpendTier, '') || null,
    commandes: noeuds(data.customer.orders).map(decoderCommandeLegere),
    partiel: infoPage(data.customer.orders).suite,
  };
}

// Période créée depuis `depuis` (inclus) et, si donnée, avant `jusqua` (exclu) : deux périodes qui se suivent ne se recouvrent jamais.
// Dates ISO à la seconde, jamais un texte libre.
function rechercheDepuis(depuis: Date, jusqua?: Date): string {
  if (Number.isNaN(depuis.getTime()) || (jusqua !== undefined && (Number.isNaN(jusqua.getTime()) || jusqua.getTime() <= depuis.getTime()))) {
    throw new ErreurShopify(0, 'Shopify : date invalide', 'argument_invalide');
  }
  const iso = horodatageRecherche;
  return jusqua === undefined ? `created_at:>=${iso(depuis)}` : `created_at:>=${iso(depuis)} created_at:<${iso(jusqua)}`;
}

const REQUETE_COMMANDES_DEPUIS = `query CommandesDepuis($recherche: String!, $apres: String) {
  orders(first: ${COMMANDES_LEGERES_MAX}, after: $apres, query: $recherche, sortKey: CREATED_AT) {
    nodes { ...ChampsLegers }
    pageInfo { hasNextPage endCursor }
  }
}${CHAMPS_LEGERS}`;

// Commandes créées depuis une date, page par page. `continuer` est consulté avant chaque page suivante (borne de temps de l'appelant) ;
// au-delà de pagesMax ou quand il répond non, la lecture s'arrête et se dit partielle (jamais une somme donnée pour complète).
export async function commandesDepuis(
  config: ConfigShopify, jeton: string, depuis: Date, o: { pagesMax: number; continuer: () => boolean; jusqua?: Date },
): Promise<{ commandes: CommandeLegere[]; partiel: boolean }> {
  const recherche = rechercheDepuis(depuis, o.jusqua);
  const commandes: CommandeLegere[] = [];
  let apres: string | null = null;
  let dernier: CoutRequete | null = null;
  for (let page = 0; ; page++) {
    const data = await graphql(config, jeton, REQUETE_COMMANDES_DEPUIS, { recherche, apres }, { cout: (c) => { dernier = c; } });
    commandes.push(...noeuds(data.orders).map(decoderCommandeLegere));
    const { suite, curseur } = infoPage(data.orders);
    if (!suite) return { commandes, partiel: false };
    if (curseur === null) throw forme();
    if (page + 1 >= o.pagesMax || !o.continuer() || !(await respecterReserve(dernier, porteeLecture.getStore(), o.continuer))) return { commandes, partiel: true };
    apres = curseur;
  }
}

const REQUETE_NOMBRE_COMMANDES = `query NombreDeCommandes {
  ordersCount { count precision }
}`;

// Nombre de commandes de la boutique ; exact : false quand Shopify ne rend qu'un plancher (precision AT_LEAST).
export async function compterCommandes(config: ConfigShopify, jeton: string): Promise<{ nombre: number; exact: boolean }> {
  const data = await graphql(config, jeton, REQUETE_NOMBRE_COMMANDES, {});
  const c = estObjet(data.ordersCount) ? data.ordersCount : null;
  if (c === null) throw forme();
  return { nombre: decoderTotal(c.count), exact: c.precision === 'EXACT' };
}

// ---------- lignes de commande d'une période (écran Mes chiffres, lot U2) ----------
// Lecture « query » seule, portée read_orders. Seuls le nom du produit, son identifiant et la quantité sont demandés : ni adresse e-mail,
// ni client, ni adresse. Noms de champs de la documentation Admin GraphQL (Order.lineItems, LineItem.title, .currentQuantity), pas encore
// vérifiés par un appel réel. Le produit est identifié par son titre : un champ objet (product { id }) coûte un point par ligne et ferait
// passer une page de 50 commandes au-dessus du plafond. Coût demandé d'une page (règle Shopify : un objet 1, une connexion 2 + first × nœud)
// = 2 + COMMANDES_PAR_PAGE_LIGNES × (1 + 2 + LIGNES_PAR_COMMANDE), sous le plafond de 1 000 points ; le coût réel est lu dans
// extensions.cost (LectureBornee.cout).

export const COMMANDES_PAR_PAGE_LIGNES = 50;
export const LIGNES_PAR_COMMANDE = 10;
export const COUT_DEMANDE_PAGE_LIGNES = 2 + COMMANDES_PAR_PAGE_LIGNES * (3 + LIGNES_PAR_COMMANDE);
if (COUT_DEMANDE_PAGE_LIGNES > PLAFOND_COUT) throw new Error('lignes de commande : coût demandé au-dessus du plafond');

export interface LigneVendue {
  titre: string; // titre du produit (sans la variante)
  quantite: number; // currentQuantity : unités restantes après modification de la commande
}

const REQUETE_LIGNES_PERIODE = `query LignesDePeriode($recherche: String!, $apres: String) {
  orders(first: ${COMMANDES_PAR_PAGE_LIGNES}, after: $apres, query: $recherche, sortKey: CREATED_AT) {
    nodes { name cancelledAt lineItems(first: ${LIGNES_PAR_COMMANDE}) { nodes { title currentQuantity } pageInfo { hasNextPage } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export interface LignesPeriode {
  lignes: LigneVendue[]; // commandes annulées exclues
  commandes: number; // non annulées
  tronquees: number; // commandes de plus de LIGNES_PAR_COMMANDE lignes : leurs lignes en trop ne sont pas lues
  partiel: boolean; // borne de pages ou de temps atteinte
  pages: number;
}

// Lignes des commandes d'une période [depuis, jusqua[, éventuellement d'une seule cliente (identifiant numérique, filtre customer_id).
export async function lignesDePeriode(
  config: ConfigShopify, jeton: string, depuis: Date, o: { pagesMax: number; continuer: () => boolean; jusqua?: Date; clientId?: string; cout?: (c: CoutRequete) => void },
): Promise<LignesPeriode> {
  let recherche = rechercheDepuis(depuis, o.jusqua);
  if (o.clientId !== undefined) {
    if (!/^[1-9]\d{0,19}$/.test(o.clientId)) throw new ErreurShopify(0, 'Shopify : identifiant client invalide', 'argument_invalide');
    recherche += ` customer_id:${o.clientId}`;
  }
  const lignes: LigneVendue[] = [];
  let commandes = 0;
  let tronquees = 0;
  let apres: string | null = null;
  let dernier: CoutRequete | null = null;
  for (let page = 0; ; page++) {
    const data = await graphql(config, jeton, REQUETE_LIGNES_PERIODE, { recherche, apres }, { cout: (c) => { dernier = c; o.cout?.(c); } });
    for (const c of noeuds(data.orders)) {
      if (!estObjet(c) || !estObjet(c.lineItems)) throw forme();
      if (texte(c.cancelledAt) !== null) continue;
      commandes++;
      if (estObjet(c.lineItems.pageInfo) && c.lineItems.pageInfo.hasNextPage === true) tronquees++;
      for (const l of noeuds(c.lineItems)) {
        const titre = estObjet(l) ? texte(l.title) : null;
        const q = estObjet(l) ? l.currentQuantity : null;
        if (!estObjet(l) || titre === null || typeof q !== 'number' || !Number.isSafeInteger(q) || q < 0) throw forme();
        lignes.push({ titre, quantite: q });
      }
    }
    const { suite, curseur } = infoPage(data.orders);
    if (!suite) return { lignes, commandes, tronquees, partiel: false, pages: page + 1 };
    if (curseur === null) throw forme();
    if (page + 1 >= o.pagesMax || !o.continuer() || !(await respecterReserve(dernier, porteeLecture.getStore(), o.continuer))) return { lignes, commandes, tronquees, partiel: true, pages: page + 1 };
    apres = curseur;
  }
}

// ---------- agrégat quotidien des ventes (lot ventes-produits, jobs/ventes.ts ; chantier « Mes chiffres », jobs/ventes-histo.ts) ----------
// Lecture « query » seule, portée read_orders (et read_all_orders au-delà de 60 jours : sans elle Shopify OMET en silence les commandes plus anciennes,
// sans erreur ; le job le vérifie sur les portées du jeton). Données personnelles : ni adresse, ni e-mail, ni nom de personne. Deux identifiants seulement,
// lus pour être HACHÉS par agregerJour (store/ventes-calcul.ts) et jamais écrits en clair : le numéro de commande (`name`, « #15400 ») et l'identifiant du
// client (`customer { id }`, gid). L'identifiant `id` de la commande ne sert qu'à relire ses lignes au-delà de la dixième. Noms de champs de la documentation Admin GraphQL
// (Order.updatedAt, totalPriceSet, totalRefundedSet, lineItems.product.id), pas encore vérifiés par un appel réel : la sonde (jobs/ventes.ts --sonde) le dit.
//   1. commandesMisesAJour : quelles commandes ont bougé depuis un instant (date de création et de mise à jour seulement), triées par mise à jour.
//   2. commandesDuJour : TOUTES les commandes créées un jour de Paris (minuit à minuit), avec toutes leurs lignes, ou rien (lecture incomplète).
//   3. capaciteDuSeau : une requête à un point, pour lire la capacité du seau avant de choisir la taille d'une page.

export const COMMANDES_PAR_PAGE_JOUR = 15;
export const LIGNES_PAR_COMMANDE_JOUR = 10;
export const LIGNES_PAR_PAGE_SUPPLEMENT = 50;
// Coût demandé, règle Shopify : un objet 1, une connexion 2 + first × (coût d'un nœud). Une commande : elle-même 1, customer 1, cinq montants à 2
// (totalPriceSet, totalRefundedSet, totalDiscountsSet, totalShippingPriceSet, totalTaxSet : objet 1 + shopMoney 1) = 10, lineItems 2 + 10 × (ligne 1 +
// product 1 + variant 1 + discountedTotalSet 2 = 5) = 52. Total 64 points (ancienne requête : 27). Une page de 15 : 2 + 15 × 64 = 962, sous le plafond de 1 000
// (16 commandes : 1 026, au-dessus). Coût demandé, à confirmer par jobs/ventes-histo.ts --essai (extensions.cost) : le coût réel facturé est inférieur.
export const COUT_DEMANDE_COMMANDE_JOUR = 1 + 1 + 5 * 2 + 2 + LIGNES_PAR_COMMANDE_JOUR * 5;
export const coutPageJour = (commandes: number): number => 2 + commandes * COUT_DEMANDE_COMMANDE_JOUR;
export const COUT_DEMANDE_PAGE_JOUR = coutPageJour(COMMANDES_PAR_PAGE_JOUR);
// Commande de plus de 10 lignes : order(id) { lineItems(first: 50, after) } = 1 + 2 + 50 × 5.
export const COUT_DEMANDE_PAGE_SUPPLEMENT = 1 + 2 + LIGNES_PAR_PAGE_SUPPLEMENT * 5;
export const COMMANDES_MISES_A_JOUR_PAR_PAGE = 250;
export const COUT_DEMANDE_PAGE_MISES_A_JOUR = 2 + COMMANDES_MISES_A_JOUR_PAR_PAGE; // champs simples : aucun point
// Catalogue : productVariants(first: 50) = 2 + 50 × (variante 1 + product 1 + inventoryItem 1 + unitCost 1) = 202 ; 250 variantes = 5 pages.
export const VARIANTES_PAR_PAGE_CATALOGUE = 50;
export const COUT_DEMANDE_PAGE_CATALOGUE = 2 + VARIANTES_PAR_PAGE_CATALOGUE * 4;
if (Math.max(COUT_DEMANDE_PAGE_JOUR, COUT_DEMANDE_PAGE_SUPPLEMENT, COUT_DEMANDE_PAGE_MISES_A_JOUR, COUT_DEMANDE_PAGE_CATALOGUE) > PLAFOND_COUT) throw new Error('agrégat des ventes : coût demandé au-dessus du plafond');

// Taille de page des commandes d'un jour pour une capacité de seau donnée : le coût demandé reste sous (capacité − RESERVE_POINTS), le seau étant partagé
// avec les lectures de l'application. 0 : même une commande seule ne tient pas, la lecture ne se lance pas.
export function commandesParPageJour(capacite: number | null): number {
  if (capacite === null) return COMMANDES_PAR_PAGE_JOUR;
  const n = Math.floor((capacite - RESERVE_POINTS - 2) / COUT_DEMANDE_COMMANDE_JOUR);
  return Math.max(0, Math.min(COMMANDES_PAR_PAGE_JOUR, n));
}

const REQUETE_CAPACITE = `query CapaciteDuSeau {
  shop { id }
}`;

// Une requête à un point : lit la capacité du seau (throttleStatus.maximumAvailable) et les points disponibles.
export async function capaciteDuSeau(config: ConfigShopify, jeton: string): Promise<{ maximum: number | null; cout: CoutRequete }> {
  let maximum: number | null = null;
  let cout: CoutRequete = { demande: null, reel: null, disponible: null, restauration: null };
  await graphql(config, jeton, REQUETE_CAPACITE, {}, { capacite: (m) => { maximum = m; }, cout: (c) => { cout = c; } });
  return { maximum, cout };
}

const instantISO = (d: Date): string => {
  if (Number.isNaN(d.getTime())) throw new ErreurShopify(0, 'Shopify : date invalide', 'argument_invalide');
  return horodatageRecherche(d);
};

const REQUETE_MISES_A_JOUR = `query CommandesMisesAJour($recherche: String!, $apres: String) {
  orders(first: ${COMMANDES_MISES_A_JOUR_PAR_PAGE}, after: $apres, query: $recherche, sortKey: UPDATED_AT) {
    nodes { createdAt updatedAt }
    pageInfo { hasNextPage endCursor }
  }
}`;

export interface CommandeTouchee { creeeLe: Date; misAJourLe: Date }

// Commandes mises à jour depuis `depuis` (inclus : updated_at:>=), de la plus anciennement modifiée à la plus récemment. `surPage` reçoit chaque page, dans l'ordre,
// et est attendue avant la page suivante (le job y marque les jours puis avance son curseur, dans une transaction). Une commande modifiée pendant la lecture
// repasse en fin de tri : elle n'est pas perdue. `complet: false` : borne de pages ou de temps atteinte.
export async function commandesMisesAJour(
  config: ConfigShopify, jeton: string, depuis: Date,
  o: { pagesMax: number; continuer: () => boolean; surPage: (page: CommandeTouchee[]) => Promise<void>; attenteReserveMaxMs?: number },
): Promise<{ complet: boolean; pages: number }> {
  const recherche = `updated_at:>=${instantISO(depuis)}`;
  let apres: string | null = null;
  let dernier: CoutRequete | null = null;
  for (let page = 0; ; page++) {
    const data = await graphql(config, jeton, REQUETE_MISES_A_JOUR, { recherche, apres }, { cout: (c) => { dernier = c; } });
    const lues = noeuds(data.orders).map((n): CommandeTouchee => {
      const cree = estObjet(n) ? texte(n.createdAt) : null;
      const maj = estObjet(n) ? texte(n.updatedAt) : null;
      if (cree === null || maj === null || Number.isNaN(Date.parse(cree)) || Number.isNaN(Date.parse(maj))) throw forme();
      return { creeeLe: new Date(cree), misAJourLe: new Date(maj) };
    });
    await o.surPage(lues);
    const { suite, curseur } = infoPage(data.orders);
    if (!suite) return { complet: true, pages: page + 1 };
    if (curseur === null) throw forme();
    if (page + 1 >= o.pagesMax || !o.continuer() || !(await respecterReserve(dernier, undefined, o.continuer, o.attenteReserveMaxMs))) return { complet: false, pages: page + 1 };
    apres = curseur;
  }
}

const CHAMPS_LIGNE_JOUR = 'title quantity currentQuantity product { id } variant { id } discountedTotalSet(withCodeDiscounts: true) { shopMoney { amount } }';

const REQUETE_COMMANDES_DU_JOUR = `query CommandesDuJour($recherche: String!, $apres: String, $n: Int!) {
  orders(first: $n, after: $apres, query: $recherche, sortKey: CREATED_AT) {
    nodes {
      id name createdAt cancelledAt taxesIncluded
      customer { id }
      totalPriceSet { shopMoney { amount currencyCode } }
      totalRefundedSet { shopMoney { amount } }
      totalDiscountsSet { shopMoney { amount } }
      totalShippingPriceSet { shopMoney { amount } }
      totalTaxSet { shopMoney { amount } }
      shippingAddress { countryCodeV2 }
      taxLines { ratePercentage priceSet { shopMoney { amount } } }
      lineItems(first: ${LIGNES_PAR_COMMANDE_JOUR}) { nodes { ${CHAMPS_LIGNE_JOUR} } pageInfo { hasNextPage } }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

const REQUETE_LIGNES_SUPPLEMENT = `query LignesDeCommande($id: ID!, $apres: String) {
  order(id: $id) {
    lineItems(first: ${LIGNES_PAR_PAGE_SUPPLEMENT}, after: $apres) { nodes { ${CHAMPS_LIGNE_JOUR} } pageInfo { hasNextPage endCursor } }
  }
}`;

export interface LigneDuJour { produitId: number | null; varianteId: number | null; titre: string; quantite: number; quantiteInitiale: number; total: string | null }
// quantite = currentQuantity ; quantiteInitiale = quantity (≥ quantite, sinon forme illisible) ; total = discountedTotalSet.shopMoney.amount, décimal valide ou null
export interface CommandeDuJour {
  creeeLe: string; annuleeLe: string | null;
  total: { montant: string; devise: string } | null; // totalPriceSet.shopMoney : TTC avant remboursements
  rembourse: string | null; // totalRefundedSet.shopMoney.amount
  remises: string | null; port: string | null; taxe: string | null; // montants décimaux valides ou null
  taxesIncluses: boolean | null;
  nom: string | null; // '#15400' seulement si /^#\d{3,9}$/, sinon null (jamais lancer) ; haché, jamais écrit
  clientId: string | null; // gid brut /^gid:\/\/shopify\/Customer\/[1-9]\d{0,19}$/ ; null : sans compte ; JAMAIS écrit en base
  pays?: string | null; // shippingAddress.countryCodeV2 seul (deux lettres) ; jamais une adresse
  taxes?: { taux: number; montant: string | null }[] | null; // taxLines : ratePercentage et priceSet ; null si illisible
  lignes: LigneDuJour[];
}

// Identifiant numérique d'un produit (gid://shopify/Product/123). Un produit supprimé (product null) : null. Une autre forme : lecture refusée.
function produitId(brut: unknown): number | null {
  if (brut === null || brut === undefined) return null;
  const m = estObjet(brut) && typeof brut.id === 'string' ? /^gid:\/\/shopify\/Product\/([1-9]\d{0,14})$/.exec(brut.id) : null;
  if (m === null) throw forme();
  return Number(m[1]);
}

// Montant décimal positif ou nul (« 12.50 ») d'un MoneyBag (objet { shopMoney { amount } }) ; absent ou illisible : null, jamais 0.
const DECIMAL = /^\d{1,12}(\.\d{1,6})?$/;
const montantDecimal = (sac: unknown): string | null => {
  const a = champ(champ(sac, 'shopMoney'), 'amount');
  return typeof a === 'string' && DECIMAL.test(a) ? a : null;
};
// Variante : numérique de gid://shopify/ProductVariant/<n> ; supprimée ou autre forme : null (sans lever, §D.4).
const varianteId = (brut: unknown): number | null => {
  const m = typeof champ(brut, 'id') === 'string' ? /^gid:\/\/shopify\/ProductVariant\/([1-9]\d{0,14})$/.exec(champ(brut, 'id') as string) : null;
  return m === null ? null : Number(m[1]);
};
const NOM_COMMANDE = /^#\d{3,9}$/;
const GID_CLIENT = /^gid:\/\/shopify\/Customer\/[1-9]\d{0,19}$/;

// Pays de livraison : seul le code à deux lettres est lu (jamais une adresse) ; absent ou autre forme : null.
const paysCommande = (adresse: unknown): string | null => {
  const c = champ(adresse, 'countryCodeV2');
  return typeof c === 'string' && /^[A-Z]{2}$/.test(c) ? c : null;
};
// Lignes de taxe (Order.taxLines : ratePercentage, priceSet) ; tableau illisible : null, ligne illisible : ignorée.
const lignesTaxe = (brut: unknown): { taux: number; montant: string | null }[] | null => {
  if (!Array.isArray(brut)) return null;
  return brut.flatMap((t) => (typeof champ(t, 'ratePercentage') === 'number' && Number.isFinite(champ(t, 'ratePercentage') as number)
    ? [{ taux: champ(t, 'ratePercentage') as number, montant: montantDecimal(champ(t, 'priceSet')) }] : []));
};

function decoderLigneDuJour(l: unknown): LigneDuJour {
  if (!estObjet(l) || typeof l.title !== 'string' || typeof l.currentQuantity !== 'number' || !Number.isSafeInteger(l.currentQuantity) || l.currentQuantity < 0) throw forme();
  if (typeof l.quantity !== 'number' || !Number.isSafeInteger(l.quantity) || l.quantity < l.currentQuantity) throw forme();
  return { produitId: produitId(l.product), varianteId: varianteId(l.variant), titre: l.title, quantite: l.currentQuantity, quantiteInitiale: l.quantity, total: montantDecimal(l.discountedTotalSet) };
}

export function decoderCommandeDuJour(brut: unknown): { id: string; commande: CommandeDuJour; lignesSuite: boolean } {
  if (!estObjet(brut) || typeof brut.id !== 'string' || !/^gid:\/\/shopify\/Order\/[1-9]\d{0,19}$/.test(brut.id) || !estObjet(brut.lineItems)) throw forme();
  const creeeLe = texte(brut.createdAt);
  if (creeeLe === null || Number.isNaN(Date.parse(creeeLe))) throw forme();
  const remb = estObjet(brut.totalRefundedSet) && estObjet(brut.totalRefundedSet.shopMoney) && typeof brut.totalRefundedSet.shopMoney.amount === 'string' ? brut.totalRefundedSet.shopMoney.amount : null;
  return {
    id: brut.id,
    commande: {
      creeeLe, annuleeLe: texte(brut.cancelledAt), total: estObjet(brut.totalPriceSet) ? montantShopify(brut.totalPriceSet.shopMoney) : null, rembourse: remb,
      remises: montantDecimal(brut.totalDiscountsSet), port: montantDecimal(brut.totalShippingPriceSet), taxe: montantDecimal(brut.totalTaxSet),
      taxesIncluses: typeof brut.taxesIncluded === 'boolean' ? brut.taxesIncluded : null,
      nom: typeof brut.name === 'string' && NOM_COMMANDE.test(brut.name) ? brut.name : null,
      clientId: typeof champ(brut.customer, 'id') === 'string' && GID_CLIENT.test(champ(brut.customer, 'id') as string) ? (champ(brut.customer, 'id') as string) : null,
      // 0090 : clés posées seulement si lues (une commande sans adresse ni taxes garde sa forme d'avant)
      ...(paysCommande(brut.shippingAddress) === null ? {} : { pays: paysCommande(brut.shippingAddress) }),
      ...(lignesTaxe(brut.taxLines) === null ? {} : { taxes: lignesTaxe(brut.taxLines) }),
      lignes: noeuds(brut.lineItems).map(decoderLigneDuJour),
    },
    lignesSuite: infoPage(brut.lineItems).suite,
  };
}

export interface LectureDuJour { commandes: CommandeDuJour[]; complet: boolean; pages: number }

// Toutes les commandes créées dans [debut, fin[ (minuit à minuit de Paris, bornes de l'appelant), avec TOUTES leurs lignes : une commande de plus de 10 lignes
// est relue par order(id) { lineItems(first: 50, after) }. `complet: false` (borne de pages ou de temps, quota, réserve) : le jour n'est PAS lu en entier et
// l'appelant n'écrit rien. `pagesMax` compte toutes les requêtes. `capacite` : capacité du seau (capaciteDuSeau), qui règle la taille de page.
export async function commandesDuJour(
  config: ConfigShopify, jeton: string, debut: Date, fin: Date,
  o: { pagesMax: number; continuer: () => boolean; capacite?: number | null; attenteReserveMaxMs?: number; surCout?: (c: CoutRequete) => void },
): Promise<LectureDuJour> {
  if (Number.isNaN(debut.getTime()) || Number.isNaN(fin.getTime()) || fin.getTime() <= debut.getTime()) throw new ErreurShopify(0, 'Shopify : date invalide', 'argument_invalide');
  const n = commandesParPageJour(o.capacite ?? null);
  if (n < 1) throw new ErreurShopify(0, 'Shopify : seau de points trop petit pour lire les commandes d\'un jour', 'capacite_insuffisante');
  const recherche = `created_at:>=${instantISO(debut)} created_at:<${instantISO(fin)}`;
  const commandes: CommandeDuJour[] = [];
  let apres: string | null = null;
  let dernier: CoutRequete | null = null;
  let pages = 0;
  const suite = async (): Promise<boolean> => pages < o.pagesMax && o.continuer() && (await respecterReserve(dernier, undefined, o.continuer, o.attenteReserveMaxMs));
  for (;;) {
    const data = await graphql(config, jeton, REQUETE_COMMANDES_DU_JOUR, { recherche, apres, n }, { cout: (c) => { dernier = c; o.surCout?.(c); } });
    pages++;
    for (const brut of noeuds(data.orders)) {
      const { id, commande, lignesSuite } = decoderCommandeDuJour(brut);
      // Garde : une commande hors de [debut, fin) n'est jamais comptée, quelle que soit la lecture du filtre par Shopify.
      const cree = Date.parse(commande.creeeLe);
      if (!(cree >= debut.getTime() && cree < fin.getTime())) continue;
      if (lignesSuite) {
        // Au-delà de dix lignes : toutes les lignes sont relues (de la première), jamais un classement amputé.
        const toutes: LigneDuJour[] = [];
        let curseur: string | null = null;
        for (;;) {
          if (!(await suite())) return { commandes, complet: false, pages };
          const sup = await graphql(config, jeton, REQUETE_LIGNES_SUPPLEMENT, { id, apres: curseur }, { cout: (c) => { dernier = c; } });
          pages++;
          if (!estObjet(sup.order) || !estObjet(sup.order.lineItems)) throw forme();
          toutes.push(...noeuds(sup.order.lineItems).map(decoderLigneDuJour));
          const p = infoPage(sup.order.lineItems);
          if (!p.suite) break;
          if (p.curseur === null) throw forme();
          curseur = p.curseur;
        }
        commandes.push({ ...commande, lignes: toutes });
      } else commandes.push(commande);
    }
    const p = infoPage(data.orders);
    if (!p.suite) return { commandes, complet: true, pages };
    if (p.curseur === null) throw forme();
    if (!(await suite())) return { commandes, complet: false, pages };
    apres = p.curseur;
  }
}

// ---------- sonde de l'hypothèse « un remboursement, une annulation font avancer updatedAt » (jobs/ventes.ts --sonde, lecture seule) ----------
// L'échantillon ne doit pas dépendre de la variable testée : les commandes remboursées, puis annulées, des 60 derniers jours, triées par date de CRÉATION
// (jamais par updatedAt : une commande dont le remboursement n'a pas fait avancer updatedAt en sortirait), 100 par catégorie. Dates seulement (aucune autre donnée).
// Une commande dont updatedAt précède son dernier remboursement ou son annulation réfute l'hypothèse (la lecture incrémentale la raterait).
export const ECHANTILLON_SONDE = 100;
export const JOURS_SONDE = 60;
const REQUETE_SONDE = `query SondeMiseAJour($recherche: String!) {
  orders(first: ${ECHANTILLON_SONDE}, query: $recherche, sortKey: CREATED_AT, reverse: true) {
    nodes { updatedAt cancelledAt refunds { createdAt } }
  }
}`;

export interface SondeMiseAJour { lues: number; evenements: number; enRetard: number } // enRetard : updatedAt < date de l'événement (remboursement ou annulation)

export async function sonderMisesAJour(config: ConfigShopify, jeton: string, maintenant: Date = new Date()): Promise<{ remboursees: SondeMiseAJour; annulees: SondeMiseAJour }> {
  const depuis = `created_at:>=${instantISO(new Date(maintenant.getTime() - JOURS_SONDE * 86_400_000))}`;
  const lire = async (filtre: string): Promise<SondeMiseAJour> => {
    const data = await graphql(config, jeton, REQUETE_SONDE, { recherche: `${depuis} (${filtre})` });
    const r: SondeMiseAJour = { lues: 0, evenements: 0, enRetard: 0 };
    for (const n of noeuds(data.orders)) {
      if (!estObjet(n)) throw forme();
      const maj = Date.parse(texte(n.updatedAt) ?? '');
      if (Number.isNaN(maj)) throw forme();
      const dates = [texte(n.cancelledAt), ...(Array.isArray(n.refunds) ? n.refunds.map((x) => (estObjet(x) ? texte(x.createdAt) : null)) : [])]
        .map((d) => (d === null ? Number.NaN : Date.parse(d))).filter((t) => !Number.isNaN(t));
      r.lues++;
      if (dates.length === 0) continue;
      r.evenements++;
      if (maj < Math.max(...dates)) r.enRetard++;
    }
    return r;
  };
  return { remboursees: await lire('financial_status:refunded OR financial_status:partially_refunded'), annulees: await lire('status:cancelled') };
}

// ---------- comptes en lecture seule (Mes chiffres, §D.4) : commandes d'une période, paniers abandonnés ----------
// ordersCount compte les annulées (aucun filtre de statut) : c'est le repère du contrôle `jobs/ventes-histo.ts --verifier` (commandes + annulées de l'agrégat).
// abandonedCheckoutsCount : compte seul, jamais une liste (aucune donnée de cliente). Forme exacte de `query` et `limit` à confirmer par l'essai d'un jour ;
// un refus lève ErreurShopify et l'écran dit « indisponible », jamais un faux zéro.
const REQUETE_COMMANDES_COMPTE = `query CommandesCompte($recherche: String) {
  ordersCount(query: $recherche, limit: 10000) { count precision }
}`;
const REQUETE_PANIERS_ABANDONNES = `query PaniersAbandonnes($recherche: String) {
  abandonedCheckoutsCount(query: $recherche, limit: 10000) { count precision }
}`;

export const decoderCompte = (v: unknown): { nombre: number; exact: boolean } => {
  if (!estObjet(v)) throw forme();
  return { nombre: decoderTotal(v.count), exact: v.precision === 'EXACT' };
};

// Commandes créées dans [debut, fin[, annulées comprises.
export async function compterCommandesPeriode(config: ConfigShopify, jeton: string, debut: Date, fin: Date): Promise<{ nombre: number; exact: boolean }> {
  if (Number.isNaN(debut.getTime()) || Number.isNaN(fin.getTime()) || fin.getTime() <= debut.getTime()) throw new ErreurShopify(0, 'Shopify : date invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_COMMANDES_COMPTE, { recherche: `created_at:>=${instantISO(debut)} created_at:<${instantISO(fin)}` });
  return decoderCompte(data.ordersCount);
}

// Paniers abandonnés : tous sans `depuis` (mesuré 1 641 le 2026-11-15), sinon ceux créés depuis cet instant.
export async function compterPaniersAbandonnes(config: ConfigShopify, jeton: string, o: { depuis?: Date } = {}): Promise<{ nombre: number; exact: boolean }> {
  const recherche = o.depuis === undefined ? null : `created_at:>=${instantISO(o.depuis)}`;
  const data = await graphql(config, jeton, REQUETE_PANIERS_ABANDONNES, { recherche });
  return decoderCompte(data.abandonedCheckoutsCount);
}

// ---------- catalogue des variantes (Mes chiffres, §D.4 ; jobs/ventes-catalogue.ts) : coût d'achat actuel, stock, date de création ----------
// Lu une fois par variante (jamais par ligne de commande) et au plus une fois par jour. Aucune donnée de cliente. Portées read_products, read_inventory.
const REQUETE_CATALOGUE = `query CatalogueVariantes($apres: String) {
  productVariants(first: ${VARIANTES_PAR_PAGE_CATALOGUE}, after: $apres) {
    nodes { id inventoryQuantity product { id title status createdAt } inventoryItem { tracked unitCost { amount currencyCode } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export interface VarianteCatalogue {
  varianteId: number; produitId: number; titreProduit: string; statut: string | null; creeLe: Date | null;
  coutCentimes: number | null; coutDevise: string | null; // unitCost ; null si non renseigné
  stock: number | null; stockSuivi: boolean | null; // inventoryQuantity, inventoryItem.tracked
}

function decoderVariante(brut: unknown): VarianteCatalogue {
  const v = varianteId(brut);
  const p = estObjet(brut) ? brut.product : null;
  if (v === null || !estObjet(p) || typeof p.title !== 'string' || p.title.trim() === '') throw forme();
  const produit = produitId(p);
  if (produit === null) throw forme();
  const cree = texte(p.createdAt);
  const item = champ(brut, 'inventoryItem');
  const unitCost = champ(item, 'unitCost');
  const montant = champ(unitCost, 'amount');
  const devise = champ(unitCost, 'currencyCode');
  const cout = typeof montant === 'string' && DECIMAL.test(montant) && typeof devise === 'string' && /^[A-Z]{3}$/.test(devise) ? enCentimesDecimal(montant) : null;
  const stock = champ(brut, 'inventoryQuantity');
  const suivi = champ(item, 'tracked');
  return {
    varianteId: v, produitId: produit, titreProduit: p.title.trim().slice(0, 300), statut: texte(p.status), creeLe: cree === null || Number.isNaN(Date.parse(cree)) ? null : new Date(cree),
    coutCentimes: cout, coutDevise: cout === null ? null : (devise as string),
    stock: typeof stock === 'number' && Number.isSafeInteger(stock) ? stock : null, stockSuivi: typeof suivi === 'boolean' ? suivi : null,
  };
}
// « 7.25 » → 725 (arrondi au centime au-delà de deux décimales).
const enCentimesDecimal = (m: string): number => Math.round(Number(m) * 100);

// Toutes les variantes, page par page. `complet: false` : borne de pages ou de temps atteinte (l'appelant ne remplace alors rien).
export async function lireVariantesCatalogue(
  config: ConfigShopify, jeton: string, o: { pagesMax: number; continuer: () => boolean; attenteReserveMaxMs?: number },
): Promise<{ variantes: VarianteCatalogue[]; complet: boolean; pages: number }> {
  const variantes: VarianteCatalogue[] = [];
  let apres: string | null = null;
  let dernier: CoutRequete | null = null;
  for (let page = 0; ; page++) {
    const data = await graphql(config, jeton, REQUETE_CATALOGUE, { apres }, { cout: (c) => { dernier = c; } });
    variantes.push(...noeuds(data.productVariants).map(decoderVariante));
    const { suite, curseur } = infoPage(data.productVariants);
    if (!suite) return { variantes, complet: true, pages: page + 1 };
    if (curseur === null) throw forme();
    if (page + 1 >= o.pagesMax || !o.continuer() || !(await respecterReserve(dernier, undefined, o.continuer, o.attenteReserveMaxMs))) return { variantes, complet: false, pages: page + 1 };
    apres = curseur;
  }
}

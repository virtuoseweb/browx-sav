// Connecteur Shopify en lecture seule, aucune dépendance. Deux appels réseau seulement :
// l'échange du jeton Admin API (client_credentials, 24 h) et des requêtes GraphQL de lecture (document « query »).
// Noms de champs vérifiés dans la documentation Admin GraphQL (lue le 2026-11-10), pas encore par un appel réel.
import { delaiRetryAfter } from './gmail.ts';
import { normaliserNumero } from './futurlog.ts';

export const reessaisShopify = { max: 4, attenteBaseMs: 500 };
const DELAI_MAX_APPEL_MS = 30_000;
export const FENETRE_JOURS = 60; // autres commandes d'un même client (routage R6, R9) ; read_all_orders inutile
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
}

const forme = (statut = 200): ErreurShopify => new ErreurShopify(statut, 'Shopify : réponse illisible (forme inattendue)', 'forme_inattendue');

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

const codeSur = (v: unknown, repli: string): string => (typeof v === 'string' && CODE_SUR.test(v) ? v : repli);

const attendre = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function urlBoutique(config: ConfigShopify, chemin: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/i.test(config.handle)) throw new ErreurShopify(0, 'Shopify : identifiant de boutique invalide', 'config_invalide');
  return `https://${config.handle}.myshopify.com${chemin}`;
}

// Envoi avec réessais sur erreur réseau, 429 et 5xx (Retry-After respecté, borné à 60 s) ; le reste est rendu à l'appelant.
async function envoyer(config: ConfigShopify, url: string, init: RequestInit): Promise<{ statut: number; corps: unknown }> {
  const appeler = config.fetch ?? globalThis.fetch;
  for (let tentative = 0; ; tentative++) {
    let res: Response | null = null;
    try {
      res = await appeler(url, { ...init, signal: AbortSignal.timeout(DELAI_MAX_APPEL_MS) });
    } catch {
      if (tentative >= reessaisShopify.max) throw new ErreurShopify(0, 'Shopify : réseau indisponible', 'reseau');
    }
    if (res) {
      if (res.status !== 429 && res.status < 500) return { statut: res.status, corps: await res.json().catch(() => null) };
      if (tentative >= reessaisShopify.max) throw new ErreurShopify(res.status, `Shopify HTTP ${res.status}`, `HTTP_${res.status}`);
      const apres = delaiRetryAfter(res.headers.get('retry-after'));
      if (apres !== null) {
        await attendre(apres);
        continue;
      }
    }
    await attendre(reessaisShopify.attenteBaseMs * 2 ** tentative + Math.floor(Math.random() * 100));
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
  totalRefundedSet { shopMoney { amount } }
  customer { firstName }
  shippingAddress { zip company }
  returns(first: 10) { nodes { status } }
  lineItems(first: 50) { nodes { name quantity currentQuantity } pageInfo { hasNextPage } }
}`;

// Trois commandes au plus par recherche de nom, cinq par page pour un client : le coût demandé reste sous les 1000 points d'une requête.
const REQUETE_PAR_NOM = `query CommandeParNom($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes { ...ChampsCommande } }
}${CHAMPS}`;

const REQUETE_DU_CLIENT = `query CommandesDuClient($recherche: String!, $apres: String) {
  orders(first: 5, after: $apres, query: $recherche, sortKey: CREATED_AT, reverse: true) {
    nodes { ...ChampsCommande }
    pageInfo { hasNextPage endCursor }
  }
}${CHAMPS}`;

async function graphql(config: ConfigShopify, jeton: string, requete: string, variables: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!/^\d{4}-\d{2}$/.test(config.version)) throw new ErreurShopify(0, 'Shopify : version d\'API invalide', 'config_invalide');
  const url = urlBoutique(config, `/admin/api/${config.version}/graphql.json`);
  for (let tentative = 0; ; tentative++) {
    const { statut, corps } = await envoyer(config, url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'x-shopify-access-token': jeton },
      body: JSON.stringify({ query: requete, variables }),
    });
    if (statut === 401 || statut === 403) throw new ErreurAuthShopify(statut, `Shopify HTTP ${statut}`, `HTTP_${statut}`);
    if (statut < 200 || statut >= 300) throw new ErreurShopify(statut, `Shopify HTTP ${statut}`, `HTTP_${statut}`);
    if (!estObjet(corps)) throw forme(statut);
    // Les erreurs GraphQL arrivent en HTTP 200, parfois avec des données partielles : toute entrée « errors » fait échouer la lecture.
    if (corps.errors !== undefined && corps.errors !== null) {
      const codes = (Array.isArray(corps.errors) ? corps.errors : []).map((e) => (estObjet(e) && estObjet(e.extensions) ? codeSur(e.extensions.code, '') : ''));
      if (codes.includes('THROTTLED') && tentative < reessaisShopify.max) {
        await attendre(reessaisShopify.attenteBaseMs * 2 ** (tentative + 1)); // Shopify conseille une seconde au moins
        continue;
      }
      const code = codes.find((c) => c !== '') ?? 'erreur_graphql';
      const classe = codes.includes('ACCESS_DENIED') ? ErreurAuthShopify : ErreurShopify;
      throw new classe(statut, `Shopify : requête refusée (${code})`, code);
    }
    if (!estObjet(corps.data)) throw forme(statut);
    return corps.data;
  }
}

// ---------- décodage ----------

function noeuds(connexion: unknown): unknown[] {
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

// Commandes d'un même e-mail créées dans les FENETRE_JOURS derniers jours avant `maintenant`, de la plus récente à la plus ancienne.
export async function commandesDuClient(config: ConfigShopify, jeton: string, email: string, maintenant: Date): Promise<CommandeShopify[]> {
  const adresse = email.trim().toLowerCase();
  // L'adresse vient d'un e-mail client : liste blanche de caractères, aucune syntaxe de recherche (espace, guillemet, deux-points, étoile).
  if (!/^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,255}$/.test(adresse) || Number.isNaN(maintenant.getTime())) {
    throw new ErreurShopify(0, 'Shopify : adresse e-mail invalide', 'argument_invalide');
  }
  const depuis = new Date(maintenant.getTime() - FENETRE_JOURS * 86_400_000).toISOString().slice(0, 19);
  const recherche = `email:${adresse} created_at:>=${depuis}Z`;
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

// ---------- fiche de l'application (lecture seule) ----------

// Fiche lue par l'application au moment de l'affichage (docs/application.md §3) : la commande, ses tags et le client Shopify qui la porte
// (nom affiché, tags, nombre de commandes). Portées read_orders et read_customers, déjà accordées. Rien n'est gardé en base.
// Noms de champs de la documentation Admin GraphQL (Order.tags, Customer.displayName, Customer.tags, Customer.numberOfOrders),
// pas encore vérifiés par un appel réel.
export interface FicheCommandeShopify {
  commande: CommandeShopify;
  tags: string[]; // tags de la commande
  client: { nom: string | null; tags: string[]; commandes: number | null } | null;
}

const REQUETE_FICHE = `query FicheCommande($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes { ...ChampsCommande tags customer { displayName tags numberOfOrders } } }
}${CHAMPS}`;

const tagsDe = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap((t) => (typeof t === 'string' && t.trim() !== '' ? [t.trim()] : [])) : []);

export function decoderFiche(brut: unknown): FicheCommandeShopify {
  const commande = decoderCommande(brut);
  const b = brut as Record<string, unknown>;
  const c = estObjet(b.customer) ? b.customer : null;
  // numberOfOrders est un UnsignedInt64, sérialisé en chaîne.
  const n = c === null ? null : typeof c.numberOfOrders === 'string' && /^\d{1,9}$/.test(c.numberOfOrders) ? Number(c.numberOfOrders) : null;
  return { commande, tags: tagsDe(b.tags), client: c === null ? null : { nom: texte(c.displayName), tags: tagsDe(c.tags), commandes: n } };
}

// Même garde et même revérification du nom que commandeParNom ; null quand aucune commande ne porte exactement ce nom.
export async function ficheDeCommande(config: ConfigShopify, jeton: string, nom: string): Promise<FicheCommandeShopify | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#[A-Z0-9-]{1,20}$/.test(numero)) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_FICHE, { recherche: `name:${numero}` });
  return noeuds(estObjet(data) ? data.orders : null).map(decoderFiche).find((f) => f.commande.numero === numero) ?? null;
}

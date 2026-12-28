// Écritures Shopify de H12 b (conception `h12/ecritures.md` §3.2, §6.3) et lectures propres aux gestes. Formes vérifiées dans la documentation Admin
// GraphQL 2026-10 (pages .md de shopify.dev, lues le 2026-11-19 par la conception et relues le 2026-11-20 : orderCancel, OrderCancelUserErrorCode,
// OrderCancelJobResult, OrderCancelStatus, orderCreate, OrderCreateOptionsInput, OrderCreateInputsInventoryBehavior, OrderCreateOrderInput,
// OrderCreateLineItemInput, OrderCreateShippingLineInput, OrderCreateCustomerInput, OrderCreateAssociateCustomerAttributesInput,
// OrderCreateCustomAttributeInput, OrderCreateUserError, MoneyBagInput, MoneyInput, MailingAddressInput, queries/orders, objects/Order). Jamais appelé
// sur la boutique : aucun test ni script ne l'appelle, le premier appel réel de chaque mutation est réservé à Simon (D3).
//
// Garde-fous :
// - Une mutation = UN POST, sans réessai (ni `envoyer` ni `graphql` de connectors/shopify.ts, qui réessaient sur 5xx et réseau) : aucune de ces
//   mutations n'annonce la directive @idempotent. Coupure, 5xx, réponse illisible, erreur GraphQL inconnue : issue `ambigu`, à trancher par relecture
//   (cancelledAt, source_identifier), jamais par un second appel.
// - Arguments d'argent et d'avis posés ICI, jamais par l'appelant : orderCancel sans refundMethod (aucun remboursement demandé ; MAIS un paiement
//   seulement autorisé est libéré par l'annulation quel que soit ce réglage, documentation orderCancel « Authorized payments will be voided
//   regardless of this setting » : l'exécuteur relit le statut financier avant et après, H13 correction 3 ; effet prouvé par Simon au premier appel,
//   réglage `preuve_ordercancel_sans_remboursement`), notifyCustomer false, restock true, reason CUSTOMER ; orderCreate avec chaque option explicite
//   (DECREMENT_OBEYING_POLICY, sendReceipt false, sendFulfillmentReceipt false), lignes et port à 0 €, aucune transaction.
// - Codes sûrs seulement (/^[A-Za-z0-9_]{1,60}$/), jamais un message de Shopify. Les adresses lues restent en mémoire : ce module n'écrit rien en base.
// - Aucun tagsAdd ; orderUpdate admis pour le SEUL attribut de commande `vat_number` (décision n° 20 de Simon du 2026-12-01, FACTURE-1201) ; jamais `tags`,
//   `note`, adresse ni autre champ sur une commande existante.
// - draftOrderCreate (RENVOI-ARTICLES-1228) : un brouillon n'expédie, ne réserve et n'envoie rien ; une personne l'ouvre, le corrige et le valide dans Shopify.
// Importé par jobs/actions.ts seul (lot D) ; connectors/shopify-ecriture.test.ts garde la liste des importeurs.
import { graphql, noeuds } from './shopify.ts';
import type { ConfigShopify } from './shopify.ts';
import { normaliserNumero } from './futurlog.ts';

const DELAI_MAX_APPEL_MS = 30_000;
const CODE_SUR = /^[A-Za-z0-9_]{1,60}$/;
const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const codeSur = (v: unknown, repli: string): string => (typeof v === 'string' && CODE_SUR.test(v) ? v : repli);
const GID_COMMANDE = /^gid:\/\/shopify\/Order\/\d{1,20}$/;
const GID_VARIANTE = /^gid:\/\/shopify\/ProductVariant\/\d{1,20}$/;
const GID_CLIENT = /^gid:\/\/shopify\/Customer\/\d{1,20}$/;
const GID_RESULTAT = /^gid:\/\/shopify\/OrderCancelJobResult\/[A-Za-z0-9-]{1,80}$/;

// Issue d'une écriture : `ok` (réponse lue, aucune erreur), `refuse` (Shopify dit sûrement non : rien n'a été fait), `ambigu` (on ne sait pas).
export type IssueEcriture<T> = { issue: 'ok'; valeur: T } | { issue: 'refuse'; code: string } | { issue: 'ambigu'; code: string };

// Refus avant tout appel (argument invalide) : levé, jamais une issue (rien n'est parti).
export class ErreurArgumentEcriture extends Error {
  code: string;
  constructor(code: string) {
    super(`Shopify écriture : argument refusé avant l'appel (${code})`);
    this.name = 'ErreurArgumentEcriture';
    this.code = code;
  }
}

function urlGraphql(config: ConfigShopify): string {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/i.test(config.handle)) throw new ErreurArgumentEcriture('config_invalide');
  if (!/^\d{4}-\d{2}$/.test(config.version)) throw new ErreurArgumentEcriture('config_invalide');
  return `https://${config.handle}.myshopify.com/admin/api/${config.version}/graphql.json`;
}

// POST unique d'une mutation ; rend la charge utile du champ de la mutation, ou une issue refuse/ambigu.
async function muter(config: ConfigShopify, jeton: string, document: string, variables: Record<string, unknown>, champ: string): Promise<IssueEcriture<Record<string, unknown>>> {
  const url = urlGraphql(config);
  const appeler = config.fetch ?? globalThis.fetch;
  let res: Response;
  try {
    res = await appeler(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'x-shopify-access-token': jeton },
      body: JSON.stringify({ query: document, variables }),
      signal: AbortSignal.timeout(DELAI_MAX_APPEL_MS),
    });
  } catch {
    return { issue: 'ambigu', code: 'reseau' };
  }
  // Refusée avant exécution : jeton ou portée (401, 403), quota HTTP (429), requête mal formée (4xx). 5xx : peut-être exécutée.
  if (res.status >= 500) return { issue: 'ambigu', code: `HTTP_${res.status}` };
  if (res.status < 200 || res.status >= 300) return { issue: 'refuse', code: `HTTP_${res.status}` };
  const corps: unknown = await res.json().catch(() => undefined);
  if (!estObjet(corps)) return { issue: 'ambigu', code: 'reponse_illisible' };
  if (corps.errors !== undefined && corps.errors !== null) {
    const codes = (Array.isArray(corps.errors) ? corps.errors : []).map((e) => (estObjet(e) && estObjet(e.extensions) ? codeSur(e.extensions.code, '') : ''));
    // Quota GraphQL ou portée refusée : la mutation n'a pas tourné. Toute autre erreur de haut niveau : issue inconnue (données partielles possibles).
    const sur = codes.find((c) => c === 'THROTTLED' || c === 'ACCESS_DENIED');
    return sur !== undefined ? { issue: 'refuse', code: sur } : { issue: 'ambigu', code: codes.find((c) => c !== '') ?? 'erreur_graphql' };
  }
  const charge = estObjet(corps.data) ? corps.data[champ] : undefined;
  if (!estObjet(charge)) return { issue: 'ambigu', code: 'reponse_illisible' };
  return { issue: 'ok', valeur: charge };
}

function erreursUtilisateur(liste: unknown): IssueEcriture<never> | null {
  if (!Array.isArray(liste)) return { issue: 'ambigu', code: 'reponse_illisible' };
  if (liste.length === 0) return null;
  return { issue: 'refuse', code: codeSur(estObjet(liste[0]) ? liste[0].code : undefined, 'erreur_utilisateur') };
}

// ---------- orderCancel ----------
export const DOCUMENT_ANNULATION = `mutation AnnulerCommande($orderId: ID!, $reason: OrderCancelReason!, $restock: Boolean!, $notifyCustomer: Boolean, $staffNote: String) {
  orderCancel(orderId: $orderId, reason: $reason, restock: $restock, notifyCustomer: $notifyCustomer, staffNote: $staffNote) {
    job { id done }
    jobResult { id done status }
    orderCancelUserErrors { code field }
  }
}`;
export interface AnnulationLancee { job: string | null; resultat: string; fini: boolean; statut: string | null }

// `geste` : id de la fiche (store/gestes.ts) ; seul texte envoyé : « SAV, geste <id> » (staffNote, invisible à la cliente).
export async function annulerCommande(config: ConfigShopify, jeton: string, a: { orderId: string; geste: number }): Promise<IssueEcriture<AnnulationLancee>> {
  if (!GID_COMMANDE.test(a.orderId)) throw new ErreurArgumentEcriture('commande_invalide');
  if (!Number.isSafeInteger(a.geste) || a.geste <= 0) throw new ErreurArgumentEcriture('geste_invalide');
  const r = await muter(config, jeton, DOCUMENT_ANNULATION, {
    orderId: a.orderId, reason: 'CUSTOMER', restock: true, notifyCustomer: false, staffNote: `SAV, geste ${a.geste}`,
  }, 'orderCancel');
  if (r.issue !== 'ok') return r;
  const erreurs = erreursUtilisateur(r.valeur.orderCancelUserErrors);
  if (erreurs !== null) return erreurs;
  const jr = r.valeur.jobResult;
  const resultat = estObjet(jr) && typeof jr.id === 'string' && GID_RESULTAT.test(jr.id) ? jr.id : null;
  if (resultat === null || !estObjet(jr)) return { issue: 'ambigu', code: 'resultat_illisible' }; // aucun moyen de relire : une personne vérifie
  const job = estObjet(r.valeur.job) && typeof r.valeur.job.id === 'string' ? r.valeur.job.id : null;
  return { issue: 'ok', valeur: { job, resultat, fini: jr.done === true, statut: codeSur(jr.status, '') || null } };
}

// Relecture du résultat d'annulation par la requête `node` (lecture : réessais de connectors/shopify.ts permis). `annulee` : cancelledAt lu non nul.
export const REQUETE_RESULTAT_ANNULATION = `query ResultatAnnulation($id: ID!) {
  node(id: $id) { ... on OrderCancelJobResult { id done status errors { code } order { cancelledAt totalRefundedSet { shopMoney { amount currencyCode } } } } }
}`;
export interface ResultatAnnulation { fini: boolean; statut: 'STARTED' | 'SUCCEEDED' | 'FAILED' | null; codeErreur: string | null; annulee: boolean | null; rembourse: string | null }
export async function lireResultatAnnulation(config: ConfigShopify, jeton: string, resultat: string): Promise<ResultatAnnulation | null> {
  if (!GID_RESULTAT.test(resultat)) throw new ErreurArgumentEcriture('resultat_invalide');
  const data = await graphql(config, jeton, REQUETE_RESULTAT_ANNULATION, { id: resultat });
  const n = estObjet(data) ? data.node : null;
  if (!estObjet(n) || n.id !== resultat) return null;
  const statut = n.status === 'STARTED' || n.status === 'SUCCEEDED' || n.status === 'FAILED' ? n.status : null;
  const erreurs = Array.isArray(n.errors) ? n.errors : [];
  const o = estObjet(n.order) ? n.order : null;
  const montant = o !== null && estObjet(o.totalRefundedSet) && estObjet(o.totalRefundedSet.shopMoney) ? texte(o.totalRefundedSet.shopMoney.amount) : null;
  return {
    fini: n.done === true, statut,
    codeErreur: erreurs.length === 0 ? null : codeSur(estObjet(erreurs[0]) ? erreurs[0].code : undefined, 'inconnue'),
    annulee: o === null ? null : o.cancelledAt !== null && o.cancelledAt !== undefined,
    rembourse: montant !== null && /^\d{1,9}(?:\.\d{1,2})?$/.test(montant) ? montant : null, // décimal Shopify, converti par l'appelant (core/montant.ts)
  };
}

// ---------- lectures de geste ----------
// Commande relue avant chaque appel (core/gestes.ts gestePermis) et avant un renvoi. Adresse et modes de livraison en mémoire seulement.
export const REQUETE_COMMANDE_GESTE = `query CommandeGeste($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes {
    id name cancelledAt displayFinancialStatus displayFulfillmentStatus sourceIdentifier
    totalPriceSet { shopMoney { amount currencyCode } }
    totalRefundedSet { shopMoney { amount currencyCode } }
    customer { id }
    shippingAddress { address1 address2 city company countryCodeV2 firstName lastName phone provinceCode zip }
    shippingLines(first: 5) { nodes { title code source } pageInfo { hasNextPage } }
    customAttributes { key value }
    returns(first: 10) { nodes { status } }
    lineItems(first: 50) { nodes { quantity currentQuantity refundableQuantity sku variant { id inventoryQuantity } originalUnitPriceSet { shopMoney { amount currencyCode } } } pageInfo { hasNextPage } }
  } }
}`;
export interface AdresseLue {
  address1: string | null; address2: string | null; city: string | null; company: string | null; countryCode: string | null;
  firstName: string | null; lastName: string | null; phone: string | null; provinceCode: string | null; zip: string | null;
}
export interface CommandeGeste {
  id: string;
  numero: string;
  annulee: boolean;
  financier: string | null;
  expedition: string | null;
  sourceIdentifier: string | null;
  totalPaye: string | null; // décimal Shopify (shopMoney), devise ci-dessous
  dejaRembourse: string | null;
  devise: string | null;
  client: string | null; // gid du client
  adresse: AdresseLue | null; // EN MÉMOIRE : jamais en base, dans un journal ni dans `detail`
  modesLivraison: { title: string; code: string | null; source: string | null }[] | null; // null : plus de 5 lignes ou illisibles
  attributs: { key: string; value: string }[];
  retours: string[];
  // H13 fin : `remboursable` (refundableQuantity : hors unités remboursées ou retirées), prix unitaire à la commande hors remise (originalUnitPriceSet,
  // shopMoney) ; champ absent : null, jamais 0 (core/gestes.ts lignesDuRenvoi).
  lignes: { quantite: number; restante: number; remboursable: number | null; sku: string | null; variante: string | null; stock: number | null; prixCentimes: number | null; devise: string | null }[] | null; // null : plus de 50
}
const decimal = (sac: unknown): string | null => {
  const m = estObjet(sac) && estObjet(sac.shopMoney) ? texte(sac.shopMoney.amount) : null;
  return m !== null && /^-?\d{1,9}(?:\.\d{1,2})?$/.test(m) ? m : null;
};
const entier = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);

export function decoderCommandeGeste(brut: unknown): CommandeGeste | null {
  if (!estObjet(brut) || typeof brut.id !== 'string' || !GID_COMMANDE.test(brut.id)) return null;
  const numero = normaliserNumero(typeof brut.name === 'string' ? brut.name : '');
  if (numero === null) return null;
  const a = estObjet(brut.shippingAddress) ? brut.shippingAddress : null;
  const sl = brut.shippingLines;
  let modes: CommandeGeste['modesLivraison'] = null;
  if (estObjet(sl) && Array.isArray(sl.nodes) && !(estObjet(sl.pageInfo) && sl.pageInfo.hasNextPage === true)) {
    const m = sl.nodes.map((n) => (estObjet(n) && texte(n.title) !== null ? { title: texte(n.title)!, code: texte(n.code), source: texte(n.source) } : null));
    modes = m.every((x) => x !== null) ? m as NonNullable<CommandeGeste['modesLivraison']> : null;
  }
  const li = brut.lineItems;
  let lignes: CommandeGeste['lignes'] = null;
  if (estObjet(li) && Array.isArray(li.nodes) && !(estObjet(li.pageInfo) && li.pageInfo.hasNextPage === true)) {
    lignes = li.nodes.map((n) => {
      const o = estObjet(n) ? n : {};
      const v = estObjet(o.variant) ? o.variant : null;
      const prix = estObjet(o.originalUnitPriceSet) && estObjet(o.originalUnitPriceSet.shopMoney) ? o.originalUnitPriceSet.shopMoney : null;
      return {
        quantite: entier(o.quantity) ?? 0, restante: entier(o.currentQuantity) ?? 0, remboursable: entier(o.refundableQuantity), sku: texte(o.sku),
        variante: v !== null && typeof v.id === 'string' && GID_VARIANTE.test(v.id) ? v.id : null, stock: v === null ? null : entier(v.inventoryQuantity),
        prixCentimes: centimesDe(decimal(o.originalUnitPriceSet)), devise: prix === null ? null : texte(prix.currencyCode),
      };
    });
  }
  const sac = estObjet(brut.totalPriceSet) && estObjet(brut.totalPriceSet.shopMoney) ? brut.totalPriceSet.shopMoney : null;
  const client = estObjet(brut.customer) && typeof brut.customer.id === 'string' && GID_CLIENT.test(brut.customer.id) ? brut.customer.id : null;
  return {
    id: brut.id, numero, annulee: brut.cancelledAt !== null && brut.cancelledAt !== undefined,
    financier: texte(brut.displayFinancialStatus), expedition: texte(brut.displayFulfillmentStatus), sourceIdentifier: texte(brut.sourceIdentifier),
    totalPaye: decimal(brut.totalPriceSet), dejaRembourse: decimal(brut.totalRefundedSet), devise: sac === null ? null : texte(sac.currencyCode), client,
    adresse: a === null ? null : {
      address1: texte(a.address1), address2: texte(a.address2), city: texte(a.city), company: texte(a.company), countryCode: texte(a.countryCodeV2),
      firstName: texte(a.firstName), lastName: texte(a.lastName), phone: texte(a.phone), provinceCode: texte(a.provinceCode), zip: texte(a.zip),
    },
    modesLivraison: modes,
    attributs: Array.isArray(brut.customAttributes)
      ? brut.customAttributes.flatMap((x) => (estObjet(x) && texte(x.key) !== null && typeof x.value === 'string' ? [{ key: texte(x.key)!, value: x.value }] : []))
      : [],
    retours: estObjet(brut.returns) && Array.isArray(brut.returns.nodes) ? brut.returns.nodes.map((r) => (estObjet(r) ? codeSur(r.status, 'inconnu') : 'inconnu')) : [],
    lignes,
  };
}

export async function lireCommandeGeste(config: ConfigShopify, jeton: string, nom: string): Promise<CommandeGeste | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#\d{4,7}$/.test(numero)) throw new ErreurArgumentEcriture('commande_invalide');
  const data = await graphql(config, jeton, REQUETE_COMMANDE_GESTE, { recherche: `name:${numero}` });
  return noeuds(estObjet(data) ? data.orders : null).map(decoderCommandeGeste).find((c) => c !== null && c.numero === numero) ?? null;
}

// Renvoi déjà créé pour ce geste ? Recherche par source_identifier puis par étiquette (documentées dans `orders`). L'index de recherche peut avoir du
// retard : une recherche vide n'est sûre qu'au-delà de 24 h après l'intention (`sure`), sinon l'équipe vérifie (§8.1).
export const REQUETE_RENVOI = `query RenvoiDuGeste($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes { name sourceIdentifier tags } }
}`;
export const sourceDuGeste = (geste: number): string => `sav-geste-${geste}`;
export async function chercherRenvoi(config: ConfigShopify, jeton: string, geste: number): Promise<string | null> {
  if (!Number.isSafeInteger(geste) || geste <= 0) throw new ErreurArgumentEcriture('geste_invalide');
  const source = sourceDuGeste(geste);
  for (const recherche of [`source_identifier:${source}`, `tag:${source}`]) {
    const data = await graphql(config, jeton, REQUETE_RENVOI, { recherche });
    for (const n of noeuds(estObjet(data) ? data.orders : null)) {
      if (!estObjet(n)) continue;
      const tags = Array.isArray(n.tags) ? n.tags : [];
      if (n.sourceIdentifier === source || tags.includes(source)) return normaliserNumero(typeof n.name === 'string' ? n.name : '');
    }
  }
  return null;
}

// ---------- orderCreate (renvoi gratuit) ----------
export const DOCUMENT_RENVOI = `mutation CreerRenvoi($order: OrderCreateOrderInput!, $options: OrderCreateOptionsInput) {
  orderCreate(order: $order, options: $options) {
    order { id name }
    userErrors { code field }
  }
}`;
export const OPTIONS_RENVOI = Object.freeze({ inventoryBehaviour: 'DECREMENT_OBEYING_POLICY', sendReceipt: false, sendFulfillmentReceipt: false });
export interface DemandeRenvoi {
  geste: number;
  origine: string; // n° de la commande d'origine, '#15432'
  client: string | null; // gid du client de l'origine
  lignes: { variante: string; quantite: number }[];
  adresse: AdresseLue; // relue dans l'origine, en mémoire
  modesLivraison: { title: string; code: string | null; source: string | null }[]; // recopiés pour garder transporteur et point relais
  attributs: { key: string; value: string }[];
}
const ZERO = { shopMoney: { amount: '0.00', currencyCode: 'EUR' } };

export async function creerRenvoi(config: ConfigShopify, jeton: string, d: DemandeRenvoi): Promise<IssueEcriture<{ id: string; numero: string }>> {
  if (!Number.isSafeInteger(d.geste) || d.geste <= 0) throw new ErreurArgumentEcriture('geste_invalide');
  if (!/^#\d{4,7}$/.test(d.origine)) throw new ErreurArgumentEcriture('commande_invalide');
  if (d.client !== null && !GID_CLIENT.test(d.client)) throw new ErreurArgumentEcriture('client_invalide');
  if (d.lignes.length === 0 || d.lignes.length > 50 || !d.lignes.every((l) => GID_VARIANTE.test(l.variante) && Number.isSafeInteger(l.quantite) && l.quantite > 0 && l.quantite <= 20)) {
    throw new ErreurArgumentEcriture('lignes_invalides');
  }
  if (d.modesLivraison.length === 0 || d.modesLivraison.length > 5) throw new ErreurArgumentEcriture('livraison_invalide');
  if (d.adresse.countryCode === null) throw new ErreurArgumentEcriture('adresse_invalide');
  const source = sourceDuGeste(d.geste);
  const order: Record<string, unknown> = {
    // requiresShipping vaut false par défaut (OrderCreateLineItemInput, 2026-10) : posé, sinon rien à expédier pour Futurlog.
    lineItems: d.lignes.map((l) => ({ variantId: l.variante, quantity: l.quantite, priceSet: ZERO, requiresShipping: true })),
    shippingAddress: d.adresse,
    shippingLines: d.modesLivraison.map((m) => ({ title: m.title, code: m.code, source: m.source, priceSet: ZERO })),
    customAttributes: d.attributs.map((a) => ({ key: a.key, value: a.value })),
    financialStatus: 'PAID',
    currency: 'EUR',
    tags: ['sav-renvoi', source],
    note: `Renvoi SAV de ${d.origine}`,
    sourceIdentifier: source,
  };
  if (d.client !== null) order.customer = { toAssociate: { id: d.client } };
  const r = await muter(config, jeton, DOCUMENT_RENVOI, { order, options: { ...OPTIONS_RENVOI } }, 'orderCreate');
  if (r.issue !== 'ok') return r;
  const erreurs = erreursUtilisateur(r.valeur.userErrors);
  if (erreurs !== null) return erreurs;
  const o = r.valeur.order;
  const numero = estObjet(o) ? normaliserNumero(typeof o.name === 'string' ? o.name : '') : null;
  if (!estObjet(o) || typeof o.id !== 'string' || !GID_COMMANDE.test(o.id) || numero === null) return { issue: 'ambigu', code: 'commande_illisible' };
  return { issue: 'ok', valeur: { id: o.id, numero } };
}

// Variantes d'articles hors de la commande d'origine (RENVOI-ARTICLES-1228), relues par leur identifiant (celui du relevé des variantes, store/logistique.ts) :
// référence, stock et prix du moment. Prix : Money de la boutique (EUR). Variante absente : non rendue.
export const REQUETE_VARIANTES_RENVOI = `query VariantesDuRenvoi($ids: [ID!]!) {
  nodes(ids: $ids) { ... on ProductVariant { id sku inventoryQuantity price } }
}`;
export interface VarianteRelue { variante: string; sku: string; stock: number | null; prixCentimes: number | null; devise: string }
export async function lireVariantesRenvoi(config: ConfigShopify, jeton: string, ids: readonly number[]): Promise<VarianteRelue[]> {
  if (ids.length === 0 || ids.length > 50 || !ids.every((i) => Number.isSafeInteger(i) && i > 0)) throw new ErreurArgumentEcriture('variantes_invalides');
  const data = await graphql(config, jeton, REQUETE_VARIANTES_RENVOI, { ids: ids.map((i) => `gid://shopify/ProductVariant/${i}`) });
  return (estObjet(data) && Array.isArray(data.nodes) ? data.nodes : []).flatMap((n) => {
    if (!estObjet(n) || typeof n.id !== 'string' || !GID_VARIANTE.test(n.id) || texte(n.sku) === null) return [];
    return [{ variante: n.id, sku: texte(n.sku)!, stock: entier(n.inventoryQuantity), prixCentimes: centimesDe(texte(n.price)), devise: 'EUR' }];
  });
}

// ---------- draftOrderCreate (RENVOI-ARTICLES-1228) ----------
// Documentation Admin GraphQL 2026-10 (pages .md de shopify.dev, lues le 2026-12-28) : mutations/draftOrderCreate (« Requires write_draft_orders access scope » ;
// payload `draftOrder`, `userErrors [UserError : field, message]`, sans `code` ; « you can't reserve or hold inventory […] by default » : reserveInventoryUntil
// n'est jamais posé), input-objects/DraftOrderInput (`customerId` déprécié : `purchasingEntity.customerId` ; `appliedDiscount`, `lineItems`, `shippingAddress`,
// `shippingLine`, `customAttributes`, `note`, `tags`, `visibleToCustomer`, `useCustomerDefaultAddress`, `acceptAutomaticDiscounts`), DraftOrderLineItemInput (`variantId`,
// `quantity!`), DraftOrderAppliedDiscountInput (`value: Float!`, `valueType!`), ShippingLineInput (`title`, `priceWithCurrency` : UN mode, sans code ni source,
// d'où la consigne à l'équipe de vérifier le mode de livraison). La remise porte sur les articles : le port est posé à 0 à part.
export const DOCUMENT_BROUILLON = `mutation CreerBrouillon($input: DraftOrderInput!) {
  draftOrderCreate(input: $input) {
    draftOrder { id }
    userErrors { field }
  }
}`;
const GID_BROUILLON = /^gid:\/\/shopify\/DraftOrder\/(\d{1,20})$/;
export interface DemandeBrouillon {
  brouillon: number; // id de la demande (store/brouillons-renvoi.ts)
  origine: string;
  client: string | null;
  lignes: { variante: string; quantite: number }[];
  adresse: AdresseLue | null; // absente : l'équipe la saisit dans le brouillon
  modeLivraison: string | null; // titre du mode de la commande d'origine
  attributs: { key: string; value: string }[]; // point relais compris
}
export async function creerBrouillon(config: ConfigShopify, jeton: string, d: DemandeBrouillon): Promise<IssueEcriture<{ id: string }>> {
  if (!Number.isSafeInteger(d.brouillon) || d.brouillon <= 0) throw new ErreurArgumentEcriture('brouillon_invalide');
  if (!/^#\d{4,7}$/.test(d.origine)) throw new ErreurArgumentEcriture('commande_invalide');
  if (d.client !== null && !GID_CLIENT.test(d.client)) throw new ErreurArgumentEcriture('client_invalide');
  if (d.lignes.length === 0 || d.lignes.length > 50 || !d.lignes.every((l) => GID_VARIANTE.test(l.variante) && Number.isSafeInteger(l.quantite) && l.quantite > 0 && l.quantite <= 20)) {
    throw new ErreurArgumentEcriture('lignes_invalides');
  }
  const input: Record<string, unknown> = {
    lineItems: d.lignes.map((l) => ({ variantId: l.variante, quantity: l.quantite })),
    appliedDiscount: { title: 'Renvoi SAV', description: 'Renvoi SAV', value: 100, valueType: 'PERCENTAGE' },
    customAttributes: d.attributs.map((a) => ({ key: a.key, value: a.value })),
    note: `Renvoi SAV de ${d.origine}`,
    tags: ['sav-renvoi', `sav-brouillon-${d.brouillon}`],
    acceptAutomaticDiscounts: false, useCustomerDefaultAddress: false, visibleToCustomer: false,
  };
  if (d.adresse !== null) input.shippingAddress = d.adresse;
  if (d.modeLivraison !== null) input.shippingLine = { title: d.modeLivraison, priceWithCurrency: ZERO.shopMoney };
  if (d.client !== null) input.purchasingEntity = { customerId: d.client };
  const r = await muter(config, jeton, DOCUMENT_BROUILLON, { input }, 'draftOrderCreate');
  if (r.issue !== 'ok') return r;
  const erreurs = erreursUtilisateur(r.valeur.userErrors);
  if (erreurs !== null) return erreurs;
  const o = r.valeur.draftOrder;
  const id = estObjet(o) && typeof o.id === 'string' ? GID_BROUILLON.exec(o.id)?.[1] ?? null : null;
  return id === null ? { issue: 'ambigu', code: 'brouillon_illisible' } : { issue: 'ok', valeur: { id } };
}

// ---------- refundCreate (H13, lot X, `h12/h13-fonctionnel.md` §5 et corrections 1, 14) ----------
// Documentation Admin GraphQL 2026-10, relue le 2026-11-20 : mutations/refundCreate (« As of 2026-01 … optional idempotency key using the @idempotent
// directive », « As of 2026-04, the idempotency key is required » ; RefundCreatePayload : refund, order, userErrors [UserError : field, message]),
// input-objects/RefundInput, input-objects/OrderTransactionInput (orderId!, gateway!, kind!, amount: Money!, parentId), scalars/Money (chaîne décimale
// sans devise, « 100.57 »), objects/Order (suggestedRefund(suggestFullRefund, refundShipping), refundable, presentmentCurrencyCode, totalRefundedSet,
// displayFinancialStatus), objects/SuggestedOrderTransaction (amountSet, gateway, kind SUGGESTED_REFUND, parentTransaction, maximumRefundableSet).
// Un seul POST (muter), jamais repris : la clé d'idempotence (UUID tiré à l'intention, store/remboursements.ts reserverRemboursement) est un second filet,
// pas la garantie (durée de conservation non documentée). notify false : seule T53 parle à la cliente. Aucune ligne d'article : la commande est déjà
// annulée et remise en stock par orderCancel. `currency` jamais envoyé : la relecture exige une devise de paiement EUR (core/remboursement.ts).
export const REQUETE_REMBOURSEMENT = `query RemboursementRelu($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes {
    id name cancelledAt displayFinancialStatus refundable presentmentCurrencyCode
    totalRefundedSet { shopMoney { amount currencyCode } }
    suggestedRefund(suggestFullRefund: true, refundShipping: true) {
      amountSet { shopMoney { amount currencyCode } }
      suggestedTransactions { gateway kind parentTransaction { id } amountSet { shopMoney { amount currencyCode } } maximumRefundableSet { shopMoney { amount currencyCode } } }
    }
  } }
}`;
const GID_TRANSACTION = /^gid:\/\/shopify\/OrderTransaction\/\d{1,20}$/;
const GID_REMBOURSEMENT = /^gid:\/\/shopify\/Refund\/\d{1,20}$/;
const CLE_IDEMPOTENCE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Décimal Shopify (« 12.5 », « 12.50 ») en centimes ; illisible : null.
export function centimesDe(decimal: string | null): number | null {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(decimal ?? '');
  return m === null ? null : Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
}
export interface RemboursementRelu {
  id: string;
  numero: string;
  annulee: boolean;
  statutFinancier: string | null;
  remboursable: boolean;
  devisePaiement: string | null;
  dejaRembourseCentimes: number | null;
  suggereCentimes: number | null;
  transactions: { gateway: string | null; parentId: string | null; maxCentimes: number | null }[]; // suggestedTransactions de type SUGGESTED_REFUND
}
export function decoderRemboursement(brut: unknown): RemboursementRelu | null {
  if (!estObjet(brut) || typeof brut.id !== 'string' || !GID_COMMANDE.test(brut.id)) return null;
  const numero = normaliserNumero(typeof brut.name === 'string' ? brut.name : '');
  if (numero === null) return null;
  const sr = estObjet(brut.suggestedRefund) ? brut.suggestedRefund : null;
  const liste = sr !== null && Array.isArray(sr.suggestedTransactions) ? sr.suggestedTransactions : [];
  return {
    id: brut.id, numero, annulee: brut.cancelledAt !== null && brut.cancelledAt !== undefined, statutFinancier: texte(brut.displayFinancialStatus),
    remboursable: brut.refundable === true, devisePaiement: texte(brut.presentmentCurrencyCode),
    dejaRembourseCentimes: centimesDe(decimal(brut.totalRefundedSet)), suggereCentimes: sr === null ? null : centimesDe(decimal(sr.amountSet)),
    transactions: liste.filter((t) => estObjet(t) && t.kind === 'SUGGESTED_REFUND').map((t) => {
      const o = t as Record<string, unknown>;
      const parent = estObjet(o.parentTransaction) && typeof o.parentTransaction.id === 'string' && GID_TRANSACTION.test(o.parentTransaction.id) ? o.parentTransaction.id : null;
      return { gateway: texte(o.gateway), parentId: parent, maxCentimes: centimesDe(decimal(o.maximumRefundableSet)) };
    }),
  };
}
export async function lireRemboursement(config: ConfigShopify, jeton: string, nom: string): Promise<RemboursementRelu | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#\d{4,7}$/.test(numero)) throw new ErreurArgumentEcriture('commande_invalide');
  const data = await graphql(config, jeton, REQUETE_REMBOURSEMENT, { recherche: `name:${numero}` });
  return noeuds(estObjet(data) ? data.orders : null).map(decoderRemboursement).find((c) => c !== null && c.numero === numero) ?? null;
}

// Document envoyé : la clé d'idempotence (UUID vérifié) est écrite dans la directive, comme l'exemple de la documentation.
export const documentRemboursement = (cle: string): string => {
  if (!CLE_IDEMPOTENCE.test(cle)) throw new ErreurArgumentEcriture('cle_invalide');
  return `mutation Rembourser($input: RefundInput!) {
  refundCreate(input: $input) @idempotent(key: "${cle}") {
    refund { id totalRefundedSet { shopMoney { amount currencyCode } } }
    userErrors { field message }
  }
}`;
};
export interface DemandeRemboursement {
  orderId: string;
  fiche: number; // id de la fiche (store/remboursements.ts) ; seul texte envoyé : « SAV, fiche <id> » (note, invisible à la cliente)
  cle: string; // UUID tiré à l'intention
  montant: string; // Money : chaîne décimale sans devise (core/remboursement.ts montantShopify)
  gateway: string;
  parentId: string;
}
export async function rembourser(config: ConfigShopify, jeton: string, d: DemandeRemboursement): Promise<IssueEcriture<{ refundId: string | null }>> {
  if (!GID_COMMANDE.test(d.orderId)) throw new ErreurArgumentEcriture('commande_invalide');
  if (!Number.isSafeInteger(d.fiche) || d.fiche <= 0) throw new ErreurArgumentEcriture('fiche_invalide');
  if (!/^\d{1,9}\.\d{2}$/.test(d.montant) || d.montant === '0.00') throw new ErreurArgumentEcriture('montant_invalide');
  if (!GID_TRANSACTION.test(d.parentId)) throw new ErreurArgumentEcriture('transaction_invalide');
  if (!/^[A-Za-z0-9_ .-]{1,80}$/.test(d.gateway)) throw new ErreurArgumentEcriture('passerelle_invalide');
  const r = await muter(config, jeton, documentRemboursement(d.cle), {
    input: {
      orderId: d.orderId, notify: false, note: `SAV, fiche ${d.fiche}`,
      transactions: [{ orderId: d.orderId, parentId: d.parentId, gateway: d.gateway, kind: 'REFUND', amount: d.montant }],
    },
  }, 'refundCreate');
  if (r.issue !== 'ok') return r;
  const erreurs = erreursUtilisateur(r.valeur.userErrors);
  if (erreurs !== null) return erreurs;
  const rf = r.valeur.refund;
  // Aucun remboursement lu sans erreur : issue inconnue (jamais rejouée ; la relecture de totalRefundedSet tranche).
  if (!estObjet(rf) || typeof rf.id !== 'string' || !GID_REMBOURSEMENT.test(rf.id)) return { issue: 'ambigu', code: 'remboursement_illisible' };
  return { issue: 'ok', valeur: { refundId: rf.id } };
}

// ---------- orderUpdate : n° de TVA (FACTURE-1201, décision n° 20 de Simon, 2026-12-01) ----------
// Documentation Admin GraphQL, lue le 2026-12-01 (pages .md de shopify.dev) : mutations/orderUpdate (`orderUpdate(input: OrderInput!): OrderUpdatePayload`,
// payload `order` et `userErrors [UserError : field, message]`, portée write_orders), input-objects/OrderInput (`id: ID!` ; `customAttributes: [AttributeInput!]`,
// « A new list of custom attributes for the order. Overwrites the existing custom attributes. » : la liste ENVOYÉE REMPLACE la liste existante), input-objects/
// AttributeInput (`key: String!`, `value: String!`). Conséquence : la liste envoyée est la liste relue de la commande, FUSIONNÉE (attributs existants gardés,
// `vat_number` posé), sinon les autres attributs seraient effacés. Application Simple Invoice (Sharpeon Labs) : lit le n° de TVA dans l'attribut `vat_number`.
// Un POST, sans réessai, aucun `tags` ni `note` ni adresse ; issue inconnue : `ambigu`, tranchée par relecture des attributs (jamais un second appel).
export const CLE_ATTRIBUT_TVA = 'vat_number';
export const DOCUMENT_TVA = `mutation PoserTva($input: OrderInput!) {
  orderUpdate(input: $input) {
    order { id customAttributes { key value } }
    userErrors { field message }
  }
}`;
const FORME_TVA_ATTRIBUT = /^[A-Z]{2}[0-9A-Z+*]{4,14}$/;
const repliCle = (k: string): string => k.normalize('NFKC').trim().toLowerCase().replace(/[\s-]+/g, '_');
const repliValeur = (v: string): string => v.normalize('NFKC').toUpperCase().replace(/[\s.\-]/g, '');

// Attribut `vat_number` déjà présent (clé repliée : casse, espaces, tirets), valeur brute ; null : absent.
export function tvaPresente(attributs: readonly { key: string; value: string }[]): string | null {
  return attributs.find((a) => repliCle(a.key) === CLE_ATTRIBUT_TVA)?.value ?? null;
}
// Liste complète à envoyer : les attributs existants intacts, `vat_number` ajouté. Une clé qui se replie en `vat_number` compte comme présente : jamais de
// doublon (valeur identique : rien à écrire ; valeur différente ou vide : refusée, l'équipe tranche).
export function fusionnerAttributsTva(attributs: readonly { key: string; value: string }[], valeur: string): { key: string; value: string }[] {
  if (!FORME_TVA_ATTRIBUT.test(valeur)) throw new ErreurArgumentEcriture('tva_invalide');
  const presente = tvaPresente(attributs);
  if (presente !== null) throw new ErreurArgumentEcriture(repliValeur(presente) === valeur ? 'tva_deja_identique' : 'tva_differente_presente');
  if (attributs.length >= 249) throw new ErreurArgumentEcriture('attributs_trop_nombreux');
  return [...attributs.map((a) => ({ key: a.key, value: a.value })), { key: CLE_ATTRIBUT_TVA, value: valeur }];
}
export interface DemandeTva {
  orderId: string;
  attributs: readonly { key: string; value: string }[]; // attributs lus dans la commande juste avant (CommandeGeste.attributs)
  valeur: string; // n° de TVA canonique (core/tva.ts), en mémoire : jamais journalisé
}
export async function poserTva(config: ConfigShopify, jeton: string, d: DemandeTva): Promise<IssueEcriture<{ pose: boolean }>> {
  if (!GID_COMMANDE.test(d.orderId)) throw new ErreurArgumentEcriture('commande_invalide');
  const liste = fusionnerAttributsTva(d.attributs, d.valeur);
  const r = await muter(config, jeton, DOCUMENT_TVA, { input: { id: d.orderId, customAttributes: liste } }, 'orderUpdate');
  if (r.issue !== 'ok') return r;
  const erreurs = erreursUtilisateur(r.valeur.userErrors);
  if (erreurs !== null) return erreurs;
  const o = r.valeur.order;
  if (!estObjet(o) || o.id !== d.orderId || !Array.isArray(o.customAttributes)) return { issue: 'ambigu', code: 'commande_illisible' };
  const relue = o.customAttributes.flatMap((x) => (estObjet(x) && typeof x.key === 'string' && typeof x.value === 'string' ? [{ key: x.key, value: x.value }] : []));
  const v = tvaPresente(relue);
  return v !== null && repliValeur(v) === d.valeur ? { issue: 'ok', valeur: { pose: true } } : { issue: 'ambigu', code: 'tva_non_relue' };
}

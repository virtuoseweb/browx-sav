// Lecture d'une commande pour ses documents (facture, avoir, bon de livraison, reçu, formulaire de retour), FACTURES-1219 (Brow.X, 2026-12-19 :
// « reproduire les fonctionnalités de Simple Invoice dont on a besoin » ; « les factures reprennent les numéros de commande Shopify »).
// Une seule requête GraphQL en LECTURE (read_orders, déjà accordée), aucune écriture. Rien n'est gardé en base : la commande lue sert à
// fabriquer le PDF en mémoire (core/facture.ts, core/facture-pdf.ts). Montants en centimes (core/montant.ts), jamais en flottants.
import { enCentimes } from '../core/montant.ts';
import type { CommandeTraitee } from '../core/facture-envoi.ts';
import type { AdresseDocument, CommandeDocument, LigneDocument, RemboursementDocument } from '../core/facture.ts';
import { normaliserNumero } from './futurlog.ts';
import { ErreurShopify, graphql, horodatageRecherche, noeuds } from './shopify.ts';
import type { ConfigShopify, LectureBornee } from './shopify.ts';

const ADRESSE = 'name firstName lastName company address1 address2 zip city province country countryCodeV2 phone';
const ARGENT = 'shopMoney { amount currencyCode }';

export const REQUETE_DOCUMENT = `query CommandeDocument($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes {
    name processedAt createdAt currencyCode taxesIncluded taxExempt email phone paymentGatewayNames discountCodes
    customAttributes { key value }
    customer { displayName }
    billingAddress { ${ADRESSE} }
    shippingAddress { ${ADRESSE} }
    subtotalPriceSet { ${ARGENT} }
    totalDiscountsSet { ${ARGENT} }
    totalShippingPriceSet { ${ARGENT} }
    totalTaxSet { ${ARGENT} }
    totalPriceSet { ${ARGENT} }
    totalOutstandingSet { ${ARGENT} }
    totalRefundedSet { ${ARGENT} }
    shippingLines(first: 5) { nodes { title } }
    lineItems(first: 100) {
      nodes {
        id title variantTitle sku quantity
        originalUnitPriceSet { ${ARGENT} }
        originalTotalSet { ${ARGENT} }
        discountedTotalSet(withCodeDiscounts: true) { ${ARGENT} }
        totalDiscountSet { ${ARGENT} }
        taxLines { ratePercentage priceSet { ${ARGENT} } }
      }
      pageInfo { hasNextPage }
    }
    refunds(first: 20) {
      createdAt totalRefundedSet { ${ARGENT} }
      refundLineItems(first: 100) { nodes { quantity lineItem { id title variantTitle sku } subtotalSet { ${ARGENT} } totalTaxSet { ${ARGENT} } } }
    }
  } }
}`;

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const forme = (): ErreurShopify => new ErreurShopify(200, 'Shopify : commande illisible pour le document', 'forme_inattendue');

function argent(sac: unknown): number | null {
  if (!estObjet(sac) || !estObjet(sac.shopMoney)) return null;
  return typeof sac.shopMoney.amount === 'string' ? enCentimes(sac.shopMoney.amount) : null;
}
const argentOuZero = (sac: unknown): number => argent(sac) ?? 0;

export function decoderAdresse(brut: unknown): AdresseDocument | null {
  if (!estObjet(brut)) return null;
  const nom = texte(brut.name) ?? ([texte(brut.firstName), texte(brut.lastName)].filter((x) => x !== null).join(' ') || null);
  const ville = [texte(brut.zip), texte(brut.city)].filter((x) => x !== null).join(' ');
  const lignes = [texte(brut.address1), texte(brut.address2), ville === '' ? null : ville, texte(brut.country)].filter((x): x is string => x !== null);
  return { nom, societe: texte(brut.company), lignes, telephone: texte(brut.phone), email: null, pays: texte(brut.countryCodeV2) };
}

// Taux d'une ligne : somme des taux de ses taxes (Shopify peut en poser plusieurs) ; aucune taxe : 0 ; illisible : null.
function tauxDe(taxes: unknown): number | null {
  if (!Array.isArray(taxes)) return null;
  let total = 0;
  for (const t of taxes) {
    if (!estObjet(t) || typeof t.ratePercentage !== 'number') return null;
    total += t.ratePercentage;
  }
  return Math.round(total * 100) / 100;
}

export function decoderCommandeDocument(brut: unknown): CommandeDocument {
  if (!estObjet(brut)) throw forme();
  const numero = normaliserNumero(typeof brut.name === 'string' ? brut.name : '');
  if (numero === null) throw forme();
  const li = brut.lineItems;
  if (!estObjet(li) || !Array.isArray(li.nodes)) throw forme();
  // Plus de 100 lignes : document incomplet, jamais un PDF faux.
  if (estObjet(li.pageInfo) && li.pageInfo.hasNextPage === true) throw new ErreurShopify(200, 'Shopify : trop de lignes pour le document', 'lignes_tronquees');
  const lignes: LigneDocument[] = li.nodes.map((n) => {
    if (!estObjet(n)) throw forme();
    const quantite = typeof n.quantity === 'number' && Number.isInteger(n.quantity) ? n.quantity : 0;
    const taxes = Array.isArray(n.taxLines) ? n.taxLines.reduce((s: number, t) => s + (estObjet(t) ? argentOuZero(t.priceSet) : 0), 0) : 0;
    return {
      id: texte(n.id),
      titre: texte(n.title) ?? '',
      variante: texte(n.variantTitle),
      sku: texte(n.sku),
      quantite,
      prixUnitaire: argentOuZero(n.originalUnitPriceSet),
      totalAvantRemise: argentOuZero(n.originalTotalSet),
      total: argentOuZero(n.discountedTotalSet),
      taux: tauxDe(n.taxLines),
      taxes,
    };
  });
  const remboursements: RemboursementDocument[] = (Array.isArray(brut.refunds) ? brut.refunds : []).map((r) => {
    if (!estObjet(r)) throw forme();
    const rli = estObjet(r.refundLineItems) && Array.isArray(r.refundLineItems.nodes) ? r.refundLineItems.nodes : [];
    return {
      le: texte(r.createdAt),
      total: argentOuZero(r.totalRefundedSet),
      lignes: rli.filter(estObjet).map((x) => {
        const l = estObjet(x.lineItem) ? x.lineItem : {};
        const ligne = lignes.find((o) => o.id !== null && o.id === texte(l.id));
        return {
          titre: texte(l.title) ?? '',
          variante: texte(l.variantTitle),
          sku: texte(l.sku),
          quantite: typeof x.quantity === 'number' ? x.quantity : 0,
          total: argentOuZero(x.subtotalSet),
          taxes: argentOuZero(x.totalTaxSet),
          taux: ligne?.taux ?? null,
        };
      }),
    };
  }).sort((a, b) => (a.le ?? '').localeCompare(b.le ?? ''));
  const attributs = (Array.isArray(brut.customAttributes) ? brut.customAttributes : [])
    .filter(estObjet).map((a) => ({ cle: texte(a.key) ?? '', valeur: texte(a.value) ?? '' }));
  const facturation = decoderAdresse(brut.billingAddress);
  const expedition = decoderAdresse(brut.shippingAddress);
  const email = texte(brut.email);
  const total = argent(brut.totalPriceSet);
  if (total === null) throw forme();
  const titresLivraison = estObjet(brut.shippingLines) && Array.isArray(brut.shippingLines.nodes)
    ? brut.shippingLines.nodes.map((n) => (estObjet(n) ? texte(n.title) : null)).filter((t): t is string => t !== null) : [];
  return {
    numero,
    le: texte(brut.processedAt) ?? texte(brut.createdAt) ?? '',
    devise: texte(brut.currencyCode) ?? 'EUR',
    taxesIncluses: brut.taxesIncluded === true,
    exoneree: brut.taxExempt === true,
    paiement: Array.isArray(brut.paymentGatewayNames) ? brut.paymentGatewayNames.map(texte).filter((t): t is string => t !== null) : [],
    codesRemise: Array.isArray(brut.discountCodes) ? brut.discountCodes.map(texte).filter((t): t is string => t !== null) : [],
    client: { nom: estObjet(brut.customer) ? texte(brut.customer.displayName) : null, email, telephone: texte(brut.phone) },
    facturation: facturation === null ? null : { ...facturation, email },
    expedition: expedition === null ? null : { ...expedition, email },
    tvaCliente: attributs.find((a) => /^(vat_number|vat|tva|numero_tva)$/i.test(a.cle))?.valeur || null,
    lignes,
    titresLivraison,
    sousTotal: lignes.reduce((s, l) => s + l.totalAvantRemise, 0),
    remise: argentOuZero(brut.totalDiscountsSet),
    livraison: argentOuZero(brut.totalShippingPriceSet),
    taxes: argentOuZero(brut.totalTaxSet),
    total,
    du: argentOuZero(brut.totalOutstandingSet),
    rembourse: argentOuZero(brut.totalRefundedSet),
    remboursements,
  };
}

// Une requête ; le nom est revérifié (la recherche Shopify n'est pas une égalité stricte). null : aucune commande ne porte exactement ce nom.
export async function commandePourDocument(config: ConfigShopify, jeton: string, nom: string, o: LectureBornee = {}): Promise<CommandeDocument | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#[A-Z0-9-]{1,20}$/.test(numero)) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_DOCUMENT, { recherche: `name:${numero}` }, o);
  return noeuds(estObjet(data) ? data.orders : null).map(decoderCommandeDocument).find((c) => c.numero === numero) ?? null;
}

// FACTURE-AUTO-1221 : commandes « traitées » (toutes les expéditions faites) modifiées depuis un instant, les plus anciennes d'abord. Lecture seule ; ni
// adresse ni nom ici (la commande est relue entière au moment de sa facture). 50 commandes par page : 2 + 50 × 15 points, sous le plafond de 1 000.
export const REQUETE_TRAITEES = `query CommandesTraitees($recherche: String!, $apres: String) {
  orders(first: 50, after: $apres, query: $recherche, sortKey: UPDATED_AT) {
    nodes {
      name cancelledAt displayFulfillmentStatus displayFinancialStatus totalPriceSet { ${ARGENT} }
      fulfillments(first: 10) { createdAt status }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

export function decoderTraitee(brut: unknown): CommandeTraitee | null {
  if (!estObjet(brut)) return null;
  const numero = normaliserNumero(texte(brut.name) ?? '');
  if (numero === null) return null;
  const dates = (Array.isArray(brut.fulfillments) ? brut.fulfillments : []).filter(estObjet).filter((f) => f.status !== 'CANCELLED')
    .map((f) => Date.parse(texte(f.createdAt) ?? '')).filter((d) => !Number.isNaN(d));
  return {
    numero, statut: texte(brut.displayFulfillmentStatus) ?? '', annulee: texte(brut.cancelledAt) !== null, total: argent(brut.totalPriceSet),
    rembourseEntier: brut.displayFinancialStatus === 'REFUNDED', traiteeLe: dates.length === 0 ? null : new Date(Math.max(...dates)),
  };
}

export async function commandesTraitees(config: ConfigShopify, jeton: string, depuis: Date, pagesMax = 40): Promise<{ commandes: CommandeTraitee[]; complet: boolean }> {
  const recherche = `fulfillment_status:fulfilled updated_at:>=${horodatageRecherche(depuis)}`;
  const commandes: CommandeTraitee[] = [];
  let apres: string | null = null;
  for (let page = 0; page < pagesMax; page++) {
    const data = await graphql(config, jeton, REQUETE_TRAITEES, { recherche, apres });
    commandes.push(...noeuds(data.orders).map(decoderTraitee).filter((c): c is CommandeTraitee => c !== null));
    const info = estObjet(data.orders) && estObjet(data.orders.pageInfo) ? data.orders.pageInfo : null;
    if (info?.hasNextPage !== true) return { commandes, complet: true };
    apres = texte(info.endCursor);
    if (apres === null) throw forme();
  }
  return { commandes, complet: false };
}

// NOTES-EQUIPE-1221 : note d'une commande dans Shopify (« Renvoi de la 19122 ») et, parmi les 20 dernières commandes de la même cliente, celles dont la note
// cite cette commande (son renvoi). Lecture seule, montrée à l'équipe, jamais gardée ni donnée à l'IA.
export const REQUETE_NOTES = `query NotesDeCommande($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes {
    name note
    customer { orders(first: 20, sortKey: CREATED_AT, reverse: true) { nodes { name note } } }
  } }
}`;
export interface NotesCommande { numero: string; note: string | null; renvois: string[] }

const citeLaCommande = (note: string | null, numero: string): boolean =>
  note !== null && new RegExp(`(?<![0-9])${numero.replace(/^#/, '').replace(/[^A-Z0-9]/g, '\\$&')}(?![0-9])`).test(note);

export async function notesDeCommande(config: ConfigShopify, jeton: string, nom: string): Promise<NotesCommande | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#[A-Z0-9-]{1,20}$/.test(numero)) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_NOTES, { recherche: `name:${numero}` });
  const brut = noeuds(data.orders).filter(estObjet).find((c) => normaliserNumero(texte(c.name) ?? '') === numero);
  if (brut === undefined) return null;
  const autres = estObjet(brut.customer) && estObjet(brut.customer.orders) && Array.isArray(brut.customer.orders.nodes) ? brut.customer.orders.nodes.filter(estObjet) : [];
  return {
    numero, note: texte(brut.note),
    renvois: autres.map((c) => ({ n: normaliserNumero(texte(c.name) ?? ''), note: texte(c.note) }))
      .filter((c): c is { n: string; note: string | null } => c.n !== null && c.n !== numero && citeLaCommande(c.note, numero)).map((c) => c.n),
  };
}

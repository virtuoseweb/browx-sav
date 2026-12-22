// Commandes et leurs évènements (passée, payée, expédiée, livrée, annulée, remboursée) pour les e-mails automatiques (EMAILS-AUTO-1222,
// core/emails-auto.ts). LECTURE seule (read_orders, déjà accordée). La liste ne porte ni adresse ni nom ; la commande est relue, avec l'e-mail et le
// prénom, juste avant l'envoi. Rien n'est gardé.
import { enCentimes } from '../core/montant.ts';
import type { CommandeEvenement, ExpeditionLue } from '../core/emails-auto.ts';
import { normaliserNumero } from './futurlog.ts';
import { ErreurShopify, graphql, horodatageRecherche, noeuds } from './shopify.ts';
import type { ConfigShopify } from './shopify.ts';

const CHAMPS = `name createdAt cancelledAt currencyCode displayFinancialStatus displayFulfillmentStatus
      totalPriceSet { shopMoney { amount } }
      fulfillments(first: 10) { status displayStatus createdAt updatedAt deliveredAt trackingInfo(first: 1) { company number url } }
      refunds(first: 20) { createdAt totalRefundedSet { shopMoney { amount } } }`;
export const REQUETE_EVENEMENTS = `query CommandesModifiees($recherche: String!, $apres: String) {
  orders(first: 25, after: $apres, query: $recherche, sortKey: UPDATED_AT) {
    nodes { ${CHAMPS} }
    pageInfo { hasNextPage endCursor }
  }
}`;
export const REQUETE_COMMANDE_EVENEMENT = `query CommandeEvenement($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes { ${CHAMPS} email customer { firstName } } }
}`;

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const instant = (v: unknown): Date | null => {
  const d = Date.parse(texte(v) ?? '');
  return Number.isNaN(d) ? null : new Date(d);
};
const argent = (sac: unknown): number | null => (estObjet(sac) && estObjet(sac.shopMoney) && typeof sac.shopMoney.amount === 'string' ? enCentimes(sac.shopMoney.amount) : null);

export function decoderEvenements(brut: unknown): CommandeEvenement | null {
  if (!estObjet(brut)) return null;
  const numero = normaliserNumero(texte(brut.name) ?? '');
  if (numero === null || !/^#[A-Z0-9-]{1,20}$/.test(numero)) return null;
  const expeditions = (Array.isArray(brut.fulfillments) ? brut.fulfillments : []).filter(estObjet).map((f): ExpeditionLue => {
    const s = Array.isArray(f.trackingInfo) ? f.trackingInfo.find(estObjet) : undefined;
    return {
      annulee: f.status === 'CANCELLED' || f.displayStatus === 'CANCELED', statut: texte(f.displayStatus) ?? '',
      creeeLe: instant(f.createdAt), majLe: instant(f.updatedAt), livreeLe: instant(f.deliveredAt),
      suivi: s === undefined ? null : { transporteur: texte(s.company), numero: texte(s.number), url: texte(s.url) },
    };
  });
  // Même ordre que l'avoir PDF (connectors/shopify-facture.ts) : le rang du remboursement fait le n° de l'avoir.
  const remboursements = (Array.isArray(brut.refunds) ? brut.refunds : []).filter(estObjet)
    .map((r) => ({ iso: texte(r.createdAt) ?? '', le: instant(r.createdAt), total: argent(r.totalRefundedSet) ?? 0 }))
    .sort((a, b) => a.iso.localeCompare(b.iso)).map(({ le, total }) => ({ le, total }));
  return {
    numero, creeeLe: instant(brut.createdAt), annuleeLe: instant(brut.cancelledAt), paiement: texte(brut.displayFinancialStatus) ?? '',
    expedition: texte(brut.displayFulfillmentStatus) ?? '', total: argent(brut.totalPriceSet), devise: texte(brut.currencyCode) ?? 'EUR', expeditions, remboursements,
  };
}

// Commandes modifiées depuis un instant, les plus anciennes d'abord. `complet` faux : plafond de pages atteint, la suite est dite dans le bilan.
export async function commandesModifiees(config: ConfigShopify, jeton: string, depuis: Date, pagesMax = 160): Promise<{ commandes: CommandeEvenement[]; complet: boolean }> {
  const recherche = `updated_at:>=${horodatageRecherche(depuis)}`;
  const commandes: CommandeEvenement[] = [];
  let apres: string | null = null;
  for (let page = 0; page < pagesMax; page++) {
    const data = await graphql(config, jeton, REQUETE_EVENEMENTS, { recherche, apres });
    commandes.push(...noeuds(data.orders).map(decoderEvenements).filter((c): c is CommandeEvenement => c !== null));
    const info = estObjet(data.orders) && estObjet(data.orders.pageInfo) ? data.orders.pageInfo : null;
    if (info?.hasNextPage !== true) return { commandes, complet: true };
    apres = texte(info.endCursor);
    if (apres === null) throw new ErreurShopify(200, 'Shopify : page illisible', 'forme_inattendue');
  }
  return { commandes, complet: false };
}

export interface CommandeRelueEvenement { commande: CommandeEvenement; email: string | null; prenom: string | null }
export async function commandeAvecContact(config: ConfigShopify, jeton: string, nom: string): Promise<CommandeRelueEvenement | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#[A-Z0-9-]{1,20}$/.test(numero)) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_COMMANDE_EVENEMENT, { recherche: `name:${numero}` });
  for (const brut of noeuds(data.orders)) {
    const commande = decoderEvenements(brut);
    if (commande?.numero === numero && estObjet(brut)) return { commande, email: texte(brut.email), prenom: estObjet(brut.customer) ? texte(brut.customer.firstName) : null };
  }
  return null;
}

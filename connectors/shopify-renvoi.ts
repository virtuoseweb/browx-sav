// Lectures du bloc « Renvoyer des articles » d'une demande (RENVOI-ARTICLES-1228) : articles, adresse et mode de livraison d'une commande, au moment de
// l'affichage. Une requête en LECTURE (read_orders, déjà accordée) ; rien n'est gardé en base, l'adresse ne vit que le temps du rendu. L'exécuteur relit tout
// de son côté avant d'agir. Aucune écriture ici.
import { normaliserNumero } from './futurlog.ts';
import { ErreurShopify, decoderLivraison, graphql, noeuds } from './shopify.ts';
import type { AdresseShopify, ConfigShopify } from './shopify.ts';

export const REQUETE_ARTICLES = `query ArticlesARenvoyer($recherche: String!) {
  orders(first: 3, query: $recherche) { nodes {
    name
    email
    shippingAddress { name company address1 address2 zip city country phone }
    shippingLines(first: 5) { nodes { title code source } }
    customAttributes { key value }
    lineItems(first: 50) { nodes { title variantTitle sku currentQuantity } pageInfo { hasNextPage } }
  } }
}`;
export interface ArticleCommande { sku: string | null; titre: string; variante: string | null; quantite: number }
export interface CommandeARenvoyer {
  numero: string;
  email: string | null; // comparé à la cliente de la demande (empreinte), jamais montré ni gardé
  articles: ArticleCommande[] | null; // null : plus de 50 lignes, lecture incomplète
  adresse: AdresseShopify | null;
  pointRelais: boolean;
  mode: string | null;
}
const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

export function decoderCommandeARenvoyer(brut: unknown): CommandeARenvoyer {
  if (!estObjet(brut)) throw new ErreurShopify(200, 'Shopify : commande illisible', 'forme_inattendue');
  const livraison = decoderLivraison({ ...brut, fulfillments: [] });
  const li = estObjet(brut.lineItems) ? brut.lineItems : {};
  const suite = estObjet(li.pageInfo) && li.pageInfo.hasNextPage === true;
  return {
    numero: livraison.numero, email: texte(brut.email), adresse: livraison.adresse, pointRelais: livraison.pointRelais !== null, mode: livraison.modes[0]?.titre ?? null,
    articles: suite || !Array.isArray(li.nodes) ? null : li.nodes.filter(estObjet).flatMap((n) => {
      const quantite = typeof n.currentQuantity === 'number' && Number.isInteger(n.currentQuantity) ? n.currentQuantity : 0; // 0 : article retiré de la commande
      const variante = texte(n.variantTitle);
      return quantite < 1 ? [] : [{ sku: texte(n.sku), titre: texte(n.title) ?? '', variante: variante === 'Default Title' ? null : variante, quantite }];
    }),
  };
}

// Même garde et même revérification du nom que les autres lectures d'une commande ; null : aucune commande ne porte exactement ce n°.
export async function commandeARenvoyer(config: ConfigShopify, jeton: string, nom: string): Promise<CommandeARenvoyer | null> {
  const numero = normaliserNumero(nom);
  if (numero === null || !/^#\d{4,7}$/.test(numero)) throw new ErreurShopify(0, 'Shopify : numéro de commande invalide', 'argument_invalide');
  const data = await graphql(config, jeton, REQUETE_ARTICLES, { recherche: `name:${numero}` });
  return noeuds(estObjet(data) ? data.orders : null).map(decoderCommandeARenvoyer).find((c) => c.numero === numero) ?? null;
}

// Droit de créer un brouillon (`write_draft_orders`), lu avant d'enregistrer la demande : la personne le sait tout de suite et garde sa saisie.
export const REQUETE_DROITS = 'query DroitsApplication { currentAppInstallation { accessScopes { handle } } }';
export async function peutCreerBrouillon(config: ConfigShopify, jeton: string): Promise<boolean | null> {
  const data = await graphql(config, jeton, REQUETE_DROITS, {});
  const i = estObjet(data) && estObjet(data.currentAppInstallation) ? data.currentAppInstallation.accessScopes : null;
  return Array.isArray(i) ? i.some((s) => estObjet(s) && s.handle === 'write_draft_orders') : null;
}

// Variantes Shopify (NOMS-PRODUITS-SKU-1202) : le SKU d'une variante est le code d'entrepôt Futurlog (`stocks_futurlog.code`) ; cette lecture rend, pour chaque
// variante, son SKU, son titre, son id et le produit (id, titre, statut) afin que l'écran « Stocks » nomme le produit à côté de son code. Lecture seule, portée
// read_products (déjà accordée) ; AUCUNE donnée de cliente, aucun prix, aucun stock, aucun code-barres (mesuré le 2026-12-02 : le code-barres n'apporte rien
// de plus que le SKU). Fichier à part : `shopify-fiches.ts` reste hors du passage ; celui-ci est importé par jobs/retours-stocks.ts (relevé du passage).
// Requête mesurée le 2026-12-02 sur 817 variantes (4 pages de 250). Coût demandé ≈ 2 points par variante (le produit est un objet par nœud), soit ≈ 500 par
// page, sous la limite de 1 000 ; le coût demandé de la première page est rendu à l'appelant, et le seau est respecté entre deux pages.
// Seuls `graphql`, `noeuds`, `infoPage` et `respecterReserve` viennent de connectors/shopify.ts.
import { ErreurShopify, graphql, infoPage, noeuds, respecterReserve } from './shopify.ts';
import type { ConfigShopify, CoutRequete } from './shopify.ts';

export const VARIANTES_PAR_PAGE = 250;
export const PAGES_MAX_VARIANTES = 10; // 2 500 variantes ; la boutique en avait 817 le 2026-12-02

const REQUETE_VARIANTES = `query VariantesShopify($apres: String) {
  productVariants(first: ${VARIANTES_PAR_PAGE}, after: $apres) {
    nodes { id sku title barcode price product { id title status vendor description(truncateAt: 200) featuredMedia { id } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export interface VarianteShopify {
  varianteId: number;
  sku: string | null; // tel que reçu (la normalisation est celle du magasin : core/sku.ts)
  titreVariante: string | null; // « Default Title » (produit sans déclinaison) devient null
  produitId: number;
  titreProduit: string;
  statut: string | null; // ACTIVE, ARCHIVED, DRAFT
  // 2026-12-15 (contrôle du catalogue, à commander par fournisseur) : posés seulement s'ils sont lus
  fournisseur?: string | null; // product.vendor
  prix?: string | null; // price (décimal)
  codeBarre?: string | null; // barcode
  description?: number; // longueur de product.description (200 au plus)
  image?: boolean; // product.featuredMedia présent
}

const forme = (): ErreurShopify => new ErreurShopify(200, 'Shopify : réponse illisible (forme inattendue)', 'forme_inattendue');
const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const identifiant = (v: unknown, type: 'Product' | 'ProductVariant'): number | null => {
  const m = typeof v === 'string' ? new RegExp(`^gid://shopify/${type}/([1-9]\\d{0,14})$`).exec(v) : null;
  return m === null ? null : Number(m[1]);
};

// Un id illisible, un produit absent ou sans titre : la page est illisible et la lecture échoue (jamais une variante inventée ni à moitié).
export function decoderVariante(brut: unknown): VarianteShopify {
  if (!estObjet(brut) || !estObjet(brut.product)) throw forme();
  const varianteId = identifiant(brut.id, 'ProductVariant');
  const produitId = identifiant(brut.product.id, 'Product');
  const titreProduit = texte(brut.product.title);
  if (varianteId === null || produitId === null || titreProduit === null) throw forme();
  const titre = texte(brut.title);
  return {
    varianteId, sku: texte(brut.sku), titreVariante: titre === null || titre === 'Default Title' ? null : titre, produitId, titreProduit, statut: texte(brut.product.status),
    ...('vendor' in brut.product ? { fournisseur: texte(brut.product.vendor) } : {}),
    ...('price' in brut ? { prix: typeof brut.price === 'string' && /^\d{1,12}(\.\d{1,6})?$/.test(brut.price) ? brut.price : null } : {}),
    ...('barcode' in brut ? { codeBarre: texte(brut.barcode) } : {}),
    ...('description' in brut.product ? { description: typeof brut.product.description === 'string' ? brut.product.description.trim().length : 0 } : {}),
    ...('featuredMedia' in brut.product ? { image: estObjet(brut.product.featuredMedia) } : {}),
  };
}

export interface LectureVariantes { variantes: VarianteShopify[]; complet: boolean; pages: number; coutDemande: number | null }

// Toutes les variantes, page par page. `complet: false` : borne de pages, de temps ou de réserve atteinte (l'appelant n'écrit alors rien).
export async function lireVariantes(
  config: ConfigShopify, jeton: string, o: { pagesMax?: number; continuer?: () => boolean; attenteReserveMaxMs?: number } = {},
): Promise<LectureVariantes> {
  const pagesMax = o.pagesMax ?? PAGES_MAX_VARIANTES;
  const continuer = o.continuer ?? ((): boolean => true);
  const variantes: VarianteShopify[] = [];
  let apres: string | null = null;
  let dernier: CoutRequete | null = null;
  let coutDemande: number | null = null;
  for (let page = 0; ; page++) {
    const data = await graphql(config, jeton, REQUETE_VARIANTES, { apres }, { cout: (c) => { dernier = c; if (page === 0) coutDemande = c.demande; } });
    variantes.push(...noeuds(data.productVariants).map(decoderVariante));
    const { suite, curseur } = infoPage(data.productVariants);
    if (!suite) return { variantes, complet: true, pages: page + 1, coutDemande };
    if (curseur === null) throw forme();
    if (page + 1 >= pagesMax || !continuer() || !(await respecterReserve(dernier, undefined, continuer, o.attenteReserveMaxMs))) {
      return { variantes, complet: false, pages: page + 1, coutDemande };
    }
    apres = curseur;
  }
}

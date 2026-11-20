// Fiches produit Shopify pour la base de connaissance (H12 c, conception `connaissance.md` §4.1). Lecture seule, portée read_products (déjà
// accordée) ; aucun prix, aucun stock, aucune donnée de cliente. Fichier à part : `jobs/passage.ts` ne l'importe pas, ses retouches ne changent pas
// la version du routeur. Seuls `graphql`, `noeuds`, `infoPage` et `decoderCompte` viennent de connectors/shopify.ts.
// Coût : 10 produits × 25 variantes par page, loin sous la limite de 1 000 points par requête ; le coût demandé est rendu à l'appelant.
import { decoderCompte, ErreurShopify, graphql, infoPage, noeuds, respecterReserve } from './shopify.ts';
import type { ConfigShopify, CoutRequete } from './shopify.ts';

export const PRODUITS_PAR_PAGE_FICHES = 10;
export const VARIANTES_PAR_PRODUIT_FICHES = 25;

const REQUETE_COMPTE = `query CompteProduits {
  productsCount(query: "status:active", limit: null) { count precision }
}`;
const REQUETE_FICHES = `query FichesProduits($apres: String) {
  products(first: ${PRODUITS_PAR_PAGE_FICHES}, after: $apres, query: "status:active") {
    nodes { id title handle productType vendor tags status updatedAt onlineStoreUrl description
            variants(first: ${VARIANTES_PAR_PRODUIT_FICHES}) { nodes { title sku selectedOptions { name value } } pageInfo { hasNextPage } } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export interface FicheProduit {
  produitId: number;
  titre: string;
  handle: string | null;
  type: string | null; // productType
  marque: string | null; // vendor
  tags: string[];
  statut: string | null;
  majLe: string | null; // updatedAt
  urlEnLigne: string | null; // onlineStoreUrl ; null si non publié sur la boutique en ligne
  description: string; // texte sans HTML (champ `description` de Shopify)
  variantes: string[]; // titres des variantes (« Default Title » retiré par l'appelant)
  declinaisonsTronquees: boolean; // plus de 25 variantes : la réponse le dit
}

const forme = (): ErreurShopify => new ErreurShopify(200, 'Shopify : réponse illisible (forme inattendue)', 'forme_inattendue');
const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

// Champs non nuls du schéma (id, title, description, variants) absents : la page est illisible et la lecture échoue (jamais une fiche à moitié).
export function decoderFiche(brut: unknown): FicheProduit {
  if (!estObjet(brut)) throw forme();
  const m = typeof brut.id === 'string' ? /^gid:\/\/shopify\/Product\/([1-9]\d{0,14})$/.exec(brut.id) : null;
  const titre = texte(brut.title);
  if (m === null || titre === null || typeof brut.description !== 'string' || !estObjet(brut.variants)) throw forme();
  const variantes = noeuds(brut.variants).map((v) => {
    if (!estObjet(v)) throw forme();
    return texte(v.title) ?? '';
  }).filter((t) => t !== '' && t !== 'Default Title');
  const info = estObjet(brut.variants.pageInfo) ? brut.variants.pageInfo : {};
  return {
    produitId: Number(m[1]), titre, handle: texte(brut.handle), type: texte(brut.productType), marque: texte(brut.vendor),
    tags: Array.isArray(brut.tags) ? brut.tags.filter((t): t is string => typeof t === 'string') : [], statut: texte(brut.status), majLe: texte(brut.updatedAt),
    urlEnLigne: texte(brut.onlineStoreUrl), description: brut.description.trim(), variantes, declinaisonsTronquees: info.hasNextPage === true,
  };
}

// Produits actifs, compte de Shopify. `exact: false` (compte approché) : l'appelant n'écrit rien.
export async function compterProduits(config: ConfigShopify, jeton: string): Promise<{ nombre: number; exact: boolean }> {
  const data = await graphql(config, jeton, REQUETE_COMPTE, {});
  return decoderCompte(data.productsCount);
}

// Toutes les fiches actives, page par page. `complet: false` : borne de pages, de temps ou de réserve atteinte (l'appelant n'écrit alors rien).
// `coutDemande` : coût demandé par la première page (extensions.cost.requestedQueryCost), écrit dans le compte rendu du job.
export async function lireFichesProduits(
  config: ConfigShopify, jeton: string, o: { pagesMax: number; continuer: () => boolean; attenteReserveMaxMs?: number },
): Promise<{ fiches: FicheProduit[]; complet: boolean; pages: number; coutDemande: number | null }> {
  const fiches: FicheProduit[] = [];
  let apres: string | null = null;
  let dernier: CoutRequete | null = null;
  let coutDemande: number | null = null;
  for (let page = 0; ; page++) {
    const data = await graphql(config, jeton, REQUETE_FICHES, { apres }, { cout: (c) => { dernier = c; if (page === 0) coutDemande = c.demande; } });
    fiches.push(...noeuds(data.products).map(decoderFiche));
    const { suite, curseur } = infoPage(data.products);
    if (!suite) return { fiches, complet: true, pages: page + 1, coutDemande };
    if (curseur === null) throw forme();
    if (page + 1 >= o.pagesMax || !o.continuer() || !(await respecterReserve(dernier, undefined, o.continuer, o.attenteReserveMaxMs))) {
      return { fiches, complet: false, pages: page + 1, coutDemande };
    }
    apres = curseur;
  }
}

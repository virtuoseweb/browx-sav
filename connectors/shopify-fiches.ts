// Fiches produit Shopify pour la base de connaissance (H12 c, conception `connaissance.md` §4.1). Lecture seule, portée read_products (déjà
// accordée) ; aucun prix, aucun stock, aucune donnée de cliente. Fichier à part : `jobs/passage.ts` ne l'importe pas, ses retouches ne changent pas
// la version du routeur. Seuls `graphql`, `noeuds`, `infoPage` et `decoderCompte` viennent de connectors/shopify.ts.
// Atelier de contenu (lot M2) : lireFichesParIds lit au plus 5 fiches choisies, avec leurs champs SEO (`seo { title description }`, portée
// read_products), pour le contexte de l'agent ; importé par application/lib/marketing-contenu.ts seulement.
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
            utilisation: metafield(namespace: "custom", key: "utilisation") { type value }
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
  // UTILISATION-FICHE-0102 (demande 1001) : rubrique « Utilisation » de la page produit (champ `custom.utilisation`), une ligne par ligne ; absente si vide ou non demandée.
  utilisation?: string;
  variantes: string[]; // titres des variantes (« Default Title » retiré par l'appelant)
  declinaisonsTronquees: boolean; // plus de 25 variantes : la réponse le dit
  // Présents seulement si la requête demande `seo` (lireFichesParIds) : titre et description SEO, null si Shopify n'en a pas.
  seo?: { titre: string | null; description: string | null };
}

const forme = (): ErreurShopify => new ErreurShopify(200, 'Shopify : réponse illisible (forme inattendue)', 'forme_inattendue');
const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

// Texte enrichi de Shopify (`rich_text_field`, arbre JSON) en lignes : un titre, un paragraphe ou un point de liste par ligne, sans mise en forme. Illisible : chaîne vide.
const BLOCS = new Set(['paragraph', 'heading', 'list-item']);
export function texteEnrichi(champ: unknown): string {
  if (!estObjet(champ) || typeof champ.value !== 'string') return '';
  let brut = champ.value;
  if (champ.type === 'rich_text_field') {
    const lire = (n: unknown): string => {
      if (!estObjet(n)) return '';
      const t = typeof n.value === 'string' ? n.value : (Array.isArray(n.children) ? n.children : []).map(lire).join('');
      return BLOCS.has(String(n.type)) ? `${t}\n` : t;
    };
    try { brut = lire(JSON.parse(champ.value)); } catch { return ''; }
  }
  return brut.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l !== '').join('\n');
}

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
  const utilisation = texteEnrichi(brut.utilisation);
  const info = estObjet(brut.variants.pageInfo) ? brut.variants.pageInfo : {};
  return {
    produitId: Number(m[1]), titre, handle: texte(brut.handle), type: texte(brut.productType), marque: texte(brut.vendor),
    tags: Array.isArray(brut.tags) ? brut.tags.filter((t): t is string => typeof t === 'string') : [], statut: texte(brut.status), majLe: texte(brut.updatedAt),
    urlEnLigne: texte(brut.onlineStoreUrl), description: brut.description.trim(), variantes, declinaisonsTronquees: info.hasNextPage === true,
    ...(utilisation === '' ? {} : { utilisation }),
    ...('seo' in brut ? { seo: estObjet(brut.seo) ? { titre: texte(brut.seo.title), description: texte(brut.seo.description) } : { titre: null, description: null } } : {}),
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

// --- Atelier de contenu (lot M2) : fiches choisies par identifiant, avec leurs champs SEO ---

export const FICHES_PAR_IDS_MAX = 5;
const REQUETE_FICHES_PAR_IDS = `query FichesChoisies($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Product { id title handle productType vendor tags status updatedAt onlineStoreUrl description seo { title description }
      variants(first: ${VARIANTES_PAR_PRODUIT_FICHES}) { nodes { title sku selectedOptions { name value } } pageInfo { hasNextPage } } }
  }
}`;

// Au plus 5 identifiants numériques ; un identifiant inconnu de Shopify (nœud nul) est absent du résultat, jamais inventé. Aucun prix, aucun stock.
export async function lireFichesParIds(config: ConfigShopify, jeton: string, ids: readonly number[]): Promise<FicheProduit[]> {
  if (ids.length === 0) return [];
  if (ids.length > FICHES_PAR_IDS_MAX || ids.some((i) => !Number.isSafeInteger(i) || i < 1)) throw new ErreurShopify(0, 'Shopify : identifiants de fiches invalides', 'config_invalide');
  const data = await graphql(config, jeton, REQUETE_FICHES_PAR_IDS, { ids: ids.map((i) => `gid://shopify/Product/${i}`) });
  if (!Array.isArray(data.nodes)) throw forme();
  return data.nodes.filter((n) => n !== null).map(decoderFiche);
}

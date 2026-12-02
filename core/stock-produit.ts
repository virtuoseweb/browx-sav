// Fait « stock du produit » (COLIS-BLOQUE-RUPTURE-1202, décision 37 de Simon du 2026-12-02 : « rupture de stock : le texte de l'équipe est le modèle »).
// Module pur : ni base ni réseau. Le passage (jobs/passage.ts) l'appelle pour les seules questions de disponibilité d'un produit (sujet `sujet_disponibilite`
// des lexiques) avec l'identification déjà utilisée par la base de connaissance (core/connaissance-reponse.ts produitsNommes sur les titres de
// store/connaissance.ts titresProduits) et les lignes lues par store/logistique.ts stockDuProduit (variantes_shopify du produit, stocks_futurlog par SKU).
// Jamais de devinette : plusieurs produits nommés, aucun, une variante reliée illisible ou un relevé trop ancien donnent `inconnu`.

export const ETATS_STOCK = ['rupture', 'disponible', 'inconnu'] as const;
export type EtatStock = (typeof ETATS_STOCK)[number];

// Fait porté au contexte du routeur (Contexte.stockProduit). `titre` : titre Shopify du produit (variantes_shopify.titre_produit), rendu dans {nom_produit}
// de T38 ; null quand le fait est inconnu.
export interface StockProduit {
  etat: EtatStock;
  titre: string | null;
}

// Relevé Futurlog plus vieux que 24 h : inconnu (deux relevés par jour au passage ; un code absent du dernier relevé garde son ancien instant).
export const FRAICHEUR_STOCK_MS = 24 * 3_600_000;

// Une variante Shopify du produit, avec son stock Futurlog relié par SKU (null : aucune ligne de stock pour ce SKU, variante non reliée).
export interface LigneStockProduit {
  titreProduit: string;
  stock: { disponible: number | null; luLe: Date } | null;
}

export const INCONNU: StockProduit = { etat: 'inconnu', titre: null };

// Produit identifié : exactement un id (produitsNommes rend trois au plus). Sinon null, le fait reste inconnu.
export function produitUnique(ids: readonly number[]): number | null {
  return ids.length === 1 ? ids[0]! : null;
}

// État du stock d'un produit d'après ses variantes reliées : rupture si toutes sont à zéro ou moins, disponible si au moins une est au-dessus de zéro ;
// inconnu si aucune n'est reliée, si une reliée a un disponible illisible (null) ou si un relevé a plus de 24 h (ou est daté après `maintenant`).
export function etatStockProduit(lignes: readonly LigneStockProduit[], maintenant: Date): StockProduit {
  const reliees = lignes.filter((l) => l.stock !== null);
  if (reliees.length === 0) return INCONNU;
  for (const l of reliees) {
    const age = maintenant.getTime() - l.stock!.luLe.getTime();
    if (Number.isNaN(age) || age < 0 || age > FRAICHEUR_STOCK_MS || l.stock!.disponible === null) return INCONNU;
  }
  const titre = reliees[0]!.titreProduit.trim();
  if (titre === '') return INCONNU;
  return { etat: reliees.every((l) => l.stock!.disponible! <= 0) ? 'rupture' : 'disponible', titre };
}

// Clé de rapprochement d'un SKU Shopify et d'un code d'entrepôt Futurlog (NOMS-PRODUITS-SKU-1202) : majuscules, tous les espaces retirés (mesuré le
// 2026-12-02 : 682 des 702 SKU de variantes actives se retrouvent parmi les codes Futurlog ainsi). Une seule fonction, pour l'écriture du relevé des
// variantes (store/logistique.ts) comme pour la jointure de l'écran « Stocks » (application/lib/logistique.ts). Feuille sans import.
export const SKU_MAX = 80; // même borne que `stocks_futurlog.code`

// Vide ou plus long que la borne : pas de clé (null), jamais une clé tronquée qui en rejoindrait une autre.
export function normaliserSku(brut: string | null | undefined): string | null {
  if (typeof brut !== 'string') return null;
  const cle = brut.normalize('NFC').toUpperCase().replace(/\s+/gu, '');
  return cle === '' || [...cle].length > SKU_MAX ? null : cle;
}

// Semis de démonstration des écrans « Colis revenus » et « Stocks » (STOCKS-RETOURS-1202) sur une base LOCALE : données inventées (codes, n° de
// commande et de suivi fictifs, aucune cliente), écrites par les vraies écritures du relevé (store/logistique.ts garderRetours, remplacerStocks), avec la
// date de lecture. Aucun appel réseau, aucune lecture de .env : l'URL est donnée en argument et doit viser localhost ou 127.0.0.1.
// Usage : node scripts/semer-logistique-demo.ts postgres://utilisateur@localhost:5432/base_locale
// Rejoué : les retours sont mis à jour (même clé), les stocks remplacés. Code de sortie : 0 semé, 2 usage ou URL refusée.
import type { RetourFuturlog } from '../connectors/futurlog.ts';
import type { StockFuturlog } from '../connectors/futurlog-stocks.ts';
import type { VarianteShopify } from '../connectors/shopify-variantes.ts';
import { ouvrir } from '../store/db.ts';
import { garderRetours, remplacerStocks, remplacerVariantes } from '../store/logistique.ts';

const JOUR = 86_400_000;

export function urlLocale(url: string | undefined): string | null {
  if (url === undefined || !/^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\/[a-z0-9_]+$/.test(url)) return null;
  return url;
}

export function donneesDemo(maintenant: Date): { retours: RetourFuturlog[]; stocks: StockFuturlog[]; variantes: VarianteShopify[] } {
  // Dates au jour (9 h UTC) : rejoué le même jour, le semis retrouve les mêmes clés (commande, date d'annonce) et met les retours à jour.
  const il = (jours: number): Date => new Date(Math.floor(maintenant.getTime() / JOUR) * JOUR - jours * JOUR + 9 * 3_600_000);
  const ligne = (code: string, n: number, abimes: number, motif: string) => ({ codeProduit: code, quantiteRevenue: n, quantiteAbimee: abimes, motifCode: 'R1', motifLibelle: motif });
  const retour = (n: number, codeEtat: number, etat: string, annonce: number, revenu: number | null, suivi: string | null, lignes: RetourFuturlog['lignes']): RetourFuturlog => ({
    commande: `#9${String(n).padStart(4, '0')}`, etat, codeEtat, annonceLe: il(annonce), revenuLe: revenu === null ? null : il(revenu), transporteur: 'Colissimo retour', numeroSuivi: suivi, lignes,
  });
  const retours: RetourFuturlog[] = [
    retour(1, 300, 'Retournée au stock', 18, 9, 'DEMO00000001', [ligne('DEMO-SERUM', 2, 0, 'Ne convient pas')]),
    retour(2, 300, 'Retournée au stock', 15, 6, 'DEMO00000002', [ligne('DEMO-KIT', 1, 1, 'Produit abîmé'), ligne('DEMO-PINCE', 1, 0, 'Ne convient pas')]),
    retour(3, 215, 'Retour : Livré', 7, 1, 'DEMO00000003', [ligne('DEMO-COLLE', 3, 0, 'Erreur de commande')]),
    retour(4, 200, 'Retour annoncé', 3, null, null, [ligne('DEMO-SERUM', 1, 0, 'Ne convient pas')]),
    retour(5, 200, 'Retour annoncé', 1, null, 'DEMO00000005', []),
  ];
  const stock = (code: string, disponible: number, reserve: number, lots: StockFuturlog['lots'] = []): StockFuturlog => ({ code, codeBarre: `3700000${code.length}00000`, disponible, reserve, lots });
  const stocks: StockFuturlog[] = [
    stock('DEMO-SERUM', 42, 3, [{ numero: 'L-DEMO-01', quantite: 30, dateLimite: '2027-09-30T00:00:00' }, { numero: 'L-DEMO-02', quantite: 15, dateLimite: '2028-01-31T00:00:00' }]),
    stock('DEMO-KIT', 0, 2),
    stock('DEMO-PINCE', 4, 0),
    stock('DEMO-COLLE', -1, 1, [{ numero: 'L-DEMO-03', quantite: 0, dateLimite: '2027-03-31T00:00:00' }]),
    stock('DEMO-BROSSE', 120, 10),
  ];
  // NOMS-PRODUITS-SKU-1202 : variantes de démonstration des codes DEMO-* ; DEMO-BROSSE est laissé SANS variante (« non relié à la boutique »). Le SKU de DEMO-SERUM
  // est écrit en minuscules avec une espace : la clé commune (core/sku.ts) le relie quand même. Aucune fiche au catalogue des ventes n'est semée (ce catalogue est
  // isolé, jobs/ventes-isolement.test.ts) : les noms s'affichent sans lien, sauf si le catalogue a été relu sur cette base (produits 9001 à 9005).
  const variante = (n: number, sku: string, produit: number, titre: string, declinaison: string | null): VarianteShopify => ({
    varianteId: 9_000_000 + n, sku, titreVariante: declinaison, produitId: produit, titreProduit: titre, statut: 'ACTIVE',
  });
  const variantes: VarianteShopify[] = [
    variante(1, 'demo-serum ', 9001, 'Sérum de démonstration', '30 ml'),
    variante(2, 'DEMO-KIT', 9002, 'Kit de démonstration', null),
    variante(3, 'DEMO-PINCE', 9003, 'Pince de démonstration', null),
    variante(4, 'DEMO-COLLE', 9004, 'Colle de démonstration', '15 ml'),
    variante(5, 'DEMO-SANS-STOCK', 9005, 'Produit de démonstration sans stock lu', null),
  ];
  return { retours, stocks, variantes };
}


if (import.meta.main) {
  const url = urlLocale(process.argv[2]);
  if (url === null) {
    console.error('usage : node scripts/semer-logistique-demo.ts postgres://utilisateur@localhost:5432/base_locale (localhost ou 127.0.0.1 seulement)');
    process.exit(2);
  }
  const base = ouvrir(url);
  try {
    const maintenant = new Date();
    const { retours, stocks, variantes } = donneesDemo(maintenant);
    const n = await garderRetours(base.db, retours, maintenant);
    await remplacerStocks(base.db, stocks, maintenant);
    const v = await remplacerVariantes(base.db, variantes, maintenant);
    console.log(`semé : ${n} retours, ${stocks.length} produits, ${v?.gardees ?? 0} variantes ; ouvrir /colis-revenus et /stocks`);
  } finally {
    await base.fermer();
  }
}

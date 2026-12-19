// « Contrôle du catalogue » : calcul pur (sans base ni session) à partir des variantes de la boutique (store/logistique.ts variantesGardees) et du
// stock de l'entrepôt (stocksGardes). Cinq contrôles, chacun une liste de lignes (produit, variante, SKU, ce qui ne va pas). Lecture seule.
// Prix et fiches abîmées : pas en base, donc pas calculés (la page le dit).
import { normaliserSku } from '../../core/sku.ts';

export interface VarianteBoutique { sku: string; produitId: number; titreProduit: string; titreVariante: string | null; statut: string | null }
export interface StockEntrepot { code: string; codeBarre: string | null; disponible: number | null }
export interface LigneControle { produit: string; variante: string; sku: string; probleme: string }
export interface ControleCatalogue {
  sansEan: LigneControle[];
  doublons: LigneControle[];
  sansStock: LigneControle[];
  entrepotSeul: LigneControle[];
  boutiqueSeule: LigneControle[];
}

const PAS_DE_VARIANTE = '—';
const plier = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/gu, ' ').trim();

// Clé de contrôle EAN-8 / EAN-13 : somme pondérée 3/1 depuis la droite (chiffre de contrôle exclu), complément à 10.
export function eanValide(brut: string): boolean {
  if (!/^(\d{8}|\d{13})$/u.test(brut)) return false;
  const chiffres = [...brut].map(Number);
  const cle = chiffres[chiffres.length - 1] as number;
  const corps = chiffres.slice(0, -1).reverse();
  const somme = corps.reduce((s, c, i) => s + c * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (somme % 10)) % 10 === cle;
}

const ligne = (v: VarianteBoutique, probleme: string): LigneControle => ({ produit: v.titreProduit, variante: v.titreVariante ?? PAS_DE_VARIANTE, sku: v.sku, probleme });
const tri = (a: LigneControle, b: LigneControle): number => a.produit.localeCompare(b.produit, 'fr') || a.variante.localeCompare(b.variante, 'fr') || a.sku.localeCompare(b.sku);
const autres = (skus: readonly string[], moi: string): string => {
  const reste = skus.filter((s) => s !== moi);
  return reste.slice(0, 3).join(', ') + (reste.length > 3 ? ` et ${reste.length - 3} autre${reste.length - 3 > 1 ? 's' : ''}` : '');
};

export function controlerCatalogue(variantes: readonly VarianteBoutique[], stocks: readonly StockEntrepot[]): ControleCatalogue {
  const parCode = new Map<string, StockEntrepot>();
  for (const s of stocks) {
    const cle = normaliserSku(s.code);
    if (cle !== null) parCode.set(cle, s);
  }
  const cles = new Set(variantes.map((v) => v.sku));

  const sansEan: LigneControle[] = [];
  const sansStock: LigneControle[] = [];
  const boutiqueSeule: LigneControle[] = [];
  for (const v of variantes) {
    const s = parCode.get(v.sku);
    if (s === undefined) boutiqueSeule.push(ligne(v, 'Dans la boutique, absent de l’entrepôt'));
    const ean = s?.codeBarre?.trim() ?? '';
    if (s === undefined) sansEan.push(ligne(v, 'Code-barres absent : code absent de l’entrepôt'));
    else if (ean === '') sansEan.push(ligne(v, 'Code-barres vide à l’entrepôt'));
    else if (!/^\d+$/u.test(ean) || (ean.length !== 8 && ean.length !== 13)) sansEan.push(ligne(v, `Code-barres ${ean} : 8 ou 13 chiffres attendus`));
    else if (!eanValide(ean)) sansEan.push(ligne(v, `Code-barres ${ean} : clé de contrôle fausse`));
    if (v.statut === 'ACTIVE') {
      if (s === undefined) sansStock.push(ligne(v, 'Actif sans stock : absent de l’entrepôt'));
      else if (s.disponible === null) sansStock.push(ligne(v, 'Actif, stock illisible'));
      else if (s.disponible <= 0) sansStock.push(ligne(v, `Actif sans stock (disponible : ${s.disponible})`));
    }
  }

  const doublons: LigneControle[] = [];
  const parEan = new Map<string, VarianteBoutique[]>();
  const parTitre = new Map<string, VarianteBoutique[]>();
  for (const v of variantes) {
    const ean = parCode.get(v.sku)?.codeBarre?.trim() ?? '';
    if (ean !== '') parEan.set(ean, [...(parEan.get(ean) ?? []), v]);
    const titre = plier(`${v.titreProduit} ${v.titreVariante ?? ''}`);
    parTitre.set(titre, [...(parTitre.get(titre) ?? []), v]);
  }
  for (const [ean, groupe] of parEan) {
    if (groupe.length < 2) continue;
    const skus = groupe.map((v) => v.sku);
    for (const v of groupe) doublons.push(ligne(v, `Même code-barres ${ean} que ${autres(skus, v.sku)}`));
  }
  for (const groupe of parTitre.values()) {
    if (groupe.length < 2) continue;
    const skus = groupe.map((v) => v.sku);
    for (const v of groupe) doublons.push(ligne(v, `Même titre que ${autres(skus, v.sku)}`));
  }

  const entrepotSeul: LigneControle[] = [];
  for (const [cle, s] of parCode) {
    if (!cles.has(cle)) entrepotSeul.push({ produit: PAS_DE_VARIANTE, variante: PAS_DE_VARIANTE, sku: s.code, probleme: 'À l’entrepôt, absent de la boutique' });
  }

  return { sansEan: sansEan.sort(tri), doublons: doublons.sort(tri), sansStock: sansStock.sort(tri), entrepotSeul: entrepotSeul.sort(tri), boutiqueSeule: boutiqueSeule.sort(tri) };
}

// Prix et fiches (2026-12-15) : fiches Shopify gardées au relevé des variantes (prix, description, image). Produits actifs seulement.
export const DESCRIPTION_MIN = 50; // sous 50 caractères, la fiche est jugée abîmée
export interface FicheLue { prix: string | null; description: number | null; image: boolean | null }
export function controlerFiches(variantes: readonly (VarianteBoutique & { varianteId: number })[], fiches: ReadonlyMap<number, FicheLue>): { prixNul: LigneControle[]; ficheAbimee: LigneControle[] } {
  const prixNul: LigneControle[] = [];
  const ficheAbimee: LigneControle[] = [];
  const produitsVus = new Set<number>();
  for (const v of variantes) {
    if (v.statut !== 'ACTIVE') continue;
    const f = fiches.get(v.varianteId);
    if (f === undefined) continue;
    const base = { produit: v.titreProduit, variante: v.titreVariante ?? '—', sku: v.sku };
    if (f.prix === null) prixNul.push({ ...base, probleme: 'Prix illisible' });
    else if (Number(f.prix) === 0) prixNul.push({ ...base, probleme: 'Prix à 0 €' });
    if (produitsVus.has(v.produitId)) continue; // une fiche par produit
    produitsVus.add(v.produitId);
    const manques = [f.image === false ? 'sans image' : null, f.description !== null && f.description < DESCRIPTION_MIN ? (f.description === 0 ? 'sans description' : 'description très courte') : null].filter((x) => x !== null);
    if (manques.length > 0) ficheAbimee.push({ ...base, variante: '—', probleme: manques.join(', ').replace(/^./, (c) => c.toUpperCase()) });
  }
  const tri = (a: LigneControle, b: LigneControle) => a.produit.localeCompare(b.produit, 'fr') || a.sku.localeCompare(b.sku, 'fr');
  return { prixNul: prixNul.sort(tri), ficheAbimee: ficheAbimee.sort(tri) };
}

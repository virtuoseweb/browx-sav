// Lot P : lancements de produits et courbe de lancement moyenne. Module PUR.
import { jourDeParis, jourPlus } from '../../store/ventes-calcul.ts';
import { MIN_PRODUITS_COURBE } from './chiffres-produits.ts';

// miroir de store/ventes.ts, §D.9 de la spécification
export interface LigneHisto { ref: number; jour: string; produitCle: string; varianteId: number | null; quantite: number; caCentimes: number | null; coutCentimes: number | null }
// miroir de store/ventes.ts, §D.9 de la spécification
export interface ProduitCatalogue {
  cle: string; produitId: number; titre: string; statut: string | null; creeLe: Date | null;
  variantes: number; variantesAvecCout: number;
  coutMoyenCentimes: number | null; coutMinCentimes: number | null; coutMaxCentimes: number | null;
  stock: number | null; luLe: Date;
}

export const JOURS_BLOC = 30;
export const BLOCS_MAX = 12;
export const CENSURE_JOURS = 30;
export const DELAI_PREMIERE_VENTE_JOURS = 60;

// miroir de application/lib/chiffres-prevision.ts (lot V), §F.6
export interface CourbeLancementEntree {
  nbProduits: number;
  parMois: { k: number; nbProduits: number; caMoyenCentimes: number; caQ1Centimes: number; caQ3Centimes: number }[];
}
export interface ProduitLance { cle: string; titre: string; premierJour: string; creeLe: Date }
export interface Lancements { courbe: CourbeLancementEntree | null; produits: ProduitLance[]; lancementsParMois: { mois: string; n: number }[]; moyenneMensuelle12Mois: number | null; exclus: { sansCatalogue: number; anterieursALouverture: number; sansCaConnu: number } }

function quantile(tries: readonly number[], p: number): number {
  const pos = (tries.length - 1) * p;
  const bas = Math.floor(pos);
  return tries[bas]! + (tries[Math.ceil(pos)]! - tries[bas]!) * (pos - bas);
}
const indexMois = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const moisDe = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const finDeMois = (j: string): boolean => jourPlus(j, 1).slice(0, 7) !== j.slice(0, 7);

export function courbeLancement(e: { lignes: readonly LigneHisto[]; catalogue: readonly ProduitCatalogue[]; premierJourDetail: string | null; dernierJour: string }): Lancements {
  const catalogue = new Map(e.catalogue.map((c) => [c.cle, c]));
  const parProduit = new Map<string, LigneHisto[]>();
  for (const l of e.lignes) {
    if (l.quantite <= 0) continue;
    const liste = parProduit.get(l.produitCle) ?? [];
    liste.push(l);
    parProduit.set(l.produitCle, liste);
  }
  const exclus = { sansCatalogue: 0, anterieursALouverture: 0, sansCaConnu: 0 };
  const seuil = e.premierJourDetail === null ? null : jourPlus(e.premierJourDetail, CENSURE_JOURS);
  const lances: { produit: ProduitLance; lignes: LigneHisto[] }[] = [];
  for (const [cle, lignes] of parProduit) {
    const c = catalogue.get(cle);
    if (c === undefined) { exclus.sansCatalogue++; continue; }
    const cree = c.creeLe === null ? null : jourDeParis(c.creeLe);
    if (cree === null || seuil === null || cree < seuil) { exclus.anterieursALouverture++; continue; }
    const premierJour = lignes.reduce((m, l) => (l.jour < m ? l.jour : m), lignes[0]!.jour);
    if (premierJour < cree || premierJour > jourPlus(cree, DELAI_PREMIERE_VENTE_JOURS)) continue;
    lances.push({ produit: { cle, titre: c.titre, premierJour, creeLe: c.creeLe! }, lignes });
  }
  lances.sort((a, b) => a.produit.premierJour.localeCompare(b.produit.premierJour) || a.produit.cle.localeCompare(b.produit.cle));

  // CA de chaque bloc entièrement écoulé : null si une ligne du bloc a un CA inconnu ; 0 sans vente.
  const sansCa = new Set<string>();
  const valeurs: number[][] = Array.from({ length: BLOCS_MAX }, () => []);
  for (const { produit, lignes } of lances) {
    for (let k = 1; k <= BLOCS_MAX; k++) {
      const debut = jourPlus(produit.premierJour, JOURS_BLOC * (k - 1));
      const fin = jourPlus(produit.premierJour, JOURS_BLOC * k - 1);
      if (fin > e.dernierJour) break;
      const dedans = lignes.filter((l) => l.jour >= debut && l.jour <= fin);
      if (dedans.some((l) => l.caCentimes === null)) { sansCa.add(produit.cle); continue; }
      valeurs[k - 1]!.push(dedans.reduce((s, l) => s + l.caCentimes!, 0));
    }
  }
  exclus.sansCaConnu = sansCa.size;
  const parMois: CourbeLancementEntree['parMois'] = [];
  for (let k = 1; k <= BLOCS_MAX; k++) {
    const v = [...valeurs[k - 1]!].sort((a, b) => a - b);
    if (v.length === 0) break;
    parMois.push({ k, nbProduits: v.length, caMoyenCentimes: Math.round(v.reduce((s, x) => s + x, 0) / v.length), caQ1Centimes: Math.round(quantile(v, 0.25)), caQ3Centimes: Math.round(quantile(v, 0.75)) });
  }
  const retenus = parMois[0]?.nbProduits ?? 0;
  const courbe = retenus >= MIN_PRODUITS_COURBE ? { nbProduits: retenus, parMois } : null;

  const par = new Map<string, number>();
  for (const { produit } of lances) par.set(produit.premierJour.slice(0, 7), (par.get(produit.premierJour.slice(0, 7)) ?? 0) + 1);
  const lancementsParMois = [...par.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([mois, n]) => ({ mois, n }));

  // Douze derniers mois clos : le détail et la censure doivent couvrir tout le premier mois de la fenêtre.
  const dernierClos = finDeMois(e.dernierJour) ? indexMois(e.dernierJour.slice(0, 7)) : indexMois(e.dernierJour.slice(0, 7)) - 1;
  const debutFenetre = moisDe(dernierClos - 11);
  const couvert = seuil !== null && seuil <= `${debutFenetre}-01`;
  const dansFenetre = lances.filter(({ produit }) => indexMois(produit.premierJour.slice(0, 7)) >= dernierClos - 11 && indexMois(produit.premierJour.slice(0, 7)) <= dernierClos).length;
  return { courbe, produits: lances.map((l) => l.produit), lancementsParMois, moyenneMensuelle12Mois: couvert ? dansFenetre / 12 : null, exclus };
}

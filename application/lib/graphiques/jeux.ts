// Jeux de données synthétiques des graphiques (lot G) : aucune donnée de cliente, aucune valeur réelle de la boutique. Servent aux tests et, en vague 2,
// aux captures de recette. Montants en centimes, parts en rapport (0,25 = 25 %).
import type { EntreeBarresHorizontales, EntreeBarresMensuelles, EntreeCarteChaleur, EntreeCourbe } from './modeles.ts';

const cles = (annee: number, de: number, a: number): string[] => Array.from({ length: a - de + 1 }, (_, i) => `${annee}-${String(de + i).padStart(2, '0')}`);

// Six mois de 2026 : un mois sans donnée (mars), un mois partiel (juin), une référence absente (janvier).
export const JEU_BARRES: EntreeBarresMensuelles = {
  id: 'jeu-barres', titre: 'Ventes TTC par mois', description: 'Jeu synthétique.', unite: 'euros',
  legende: { courante: 'Cette année', reference: 'Année dernière' },
  mois: cles(2026, 1, 6).map((cle, i) => ({
    cle,
    valeur: [100_000_00, 200_000_00, null, 400_000_00, 300_000_00, 250_000_00][i]!,
    reference: [null, 150_000_00, 120_000_00, 300_000_00, 350_000_00, 200_000_00][i]!,
    partiel: i === 5,
    ...(i === 3 ? { href: '/business/ventes?mois=2026-04' } : {}),
  })),
};

// Trois abscisses, une valeur absente au milieu de la courante, une prévision.
export const JEU_COURBE: EntreeCourbe = {
  id: 'jeu-courbe', titre: 'Ventes cumulées', description: 'Jeu synthétique.', unite: 'nombre', cumul: true,
  abscisses: ['janv.', 'févr.', 'mars', 'avr.'],
  series: [
    { cle: 'courante', libelle: 'Cette année', valeurs: [10, 20, null, 50], role: 'courante' },
    { cle: 'reference', libelle: 'Année dernière', valeurs: [5, 15, 25, 35], role: 'reference' },
  ],
};

export const JEU_LIGNES: EntreeBarresHorizontales = {
  id: 'jeu-lignes', titre: 'Produits les plus vendus', description: 'Jeu synthétique.', unite: 'nombre',
  legende: { courante: 'Cette période', reference: 'Période précédente' },
  lignes: [
    { cle: 'a', libelle: 'Produit A', valeur: 100, reference: 50, href: '/business/produits/a' },
    { cle: 'b', libelle: 'Produit B', valeur: 50, reference: null },
    { cle: 'c', libelle: 'Produit C', valeur: null, reference: 20, note: 'nouveau' },
  ],
};

// Trois cohortes de trois colonnes : une cohorte petite, une cellule absente.
export const JEU_CHALEUR: EntreeCarteChaleur = {
  id: 'jeu-chaleur', titre: 'Reachat par cohorte', description: 'Jeu synthétique.', unite: 'pourcent',
  colonnes: ['Mois 0', 'Mois 1', 'Mois 2'],
  lignes: [
    { cle: '2025-01', libelle: 'janvier 2025', taille: 200, petite: false, valeurs: [1, 0.2, 0.1] },
    { cle: '2025-02', libelle: 'février 2025', taille: 150, petite: false, valeurs: [1, 0.1, null] },
    { cle: '2025-03', libelle: 'mars 2025', taille: 12, petite: true, valeurs: [1, 0.5, 0.4] },
  ],
};

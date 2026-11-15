// Jeux d'essai du lot P : synthétiques et déterministes (suite linéaire congruentielle), clés de clientes fictives, titres « Gel test A ».
// Aucun nom, adresse, e-mail ni téléphone. Types miroirs de store/ventes.ts (§D.9), importés des modules du lot.
import type { CommandeHisto } from './chiffres-clientele.ts';
import type { LigneHisto, ProduitCatalogue } from './chiffres-lancements.ts';

// Générateur à graine fixe (suite linéaire congruentielle de Numerical Recipes) : un nombre dans [0, 1).
export function generateur(graine: number): () => number {
  let x = graine >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4_294_967_296;
  };
}

const deuxChiffres = (n: number): string => String(n).padStart(2, '0');
const indexMois = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
export const moisDepuis = (premier: string, n: number): string => { const i = indexMois(premier) + n; return `${Math.floor(i / 12)}-${deuxChiffres((i % 12) + 1)}`; };

// Commandes tirées au hasard : `clientes` clientes, chacune avec 1 à `commandesMax` commandes sur `mois` mois à partir de `premierMois`,
// plus quelques commandes sans clé de cliente. Montants en centimes, parfois inconnus.
export function commandesAleatoires(graine: number, o: { clientes: number; mois: number; premierMois: string; commandesMax: number }): CommandeHisto[] {
  const hasard = generateur(graine);
  const commandes: CommandeHisto[] = [];
  let ref = 1;
  const ajouter = (clientCle: string | null): void => {
    const jour = `${moisDepuis(o.premierMois, Math.floor(hasard() * o.mois))}-${deuxChiffres(1 + Math.floor(hasard() * 28))}`;
    const total = hasard() < 0.05 ? null : 1000 + Math.floor(hasard() * 9000);
    commandes.push({ ref: ref++, jour, creeeLe: new Date(`${jour}T${deuxChiffres(8 + Math.floor(hasard() * 10))}:00:00Z`), clientCle, totalCentimes: total, remisesCentimes: null, portCentimes: null, taxeCentimes: null, rembourseCentimes: null, devise: 'EUR' });
  };
  for (let c = 0; c < o.clientes; c++) {
    const n = 1 + Math.floor(hasard() * o.commandesMax);
    for (let i = 0; i < n; i++) ajouter(`cle-fictive-${String(c).padStart(4, '0')}`);
  }
  for (let i = 0; i < 3; i++) ajouter(null);
  return commandes;
}

// Catalogue fictif de `n` produits « Gel test A », « Gel test B »…
export function catalogueFictif(n: number, creeLe: (i: number) => Date | null): ProduitCatalogue[] {
  return Array.from({ length: n }, (_, i) => ({
    cle: `p:${9000 + i}`, produitId: 9000 + i, titre: `Gel test ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? i : ''}`, statut: 'ACTIVE', creeLe: creeLe(i),
    variantes: 1, variantesAvecCout: 1, coutMoyenCentimes: 400, coutMinCentimes: 400, coutMaxCentimes: 400, stock: 100, luLe: new Date('2026-11-15T00:00:00Z'),
  }));
}

export const ligneFictive = (ref: number, jour: string, produitCle: string, caCentimes: number | null = 1000, quantite = 1): LigneHisto =>
  ({ ref, jour, produitCle, varianteId: null, quantite, caCentimes, coutCentimes: caCentimes === null ? null : Math.round(caCentimes * 0.4) });

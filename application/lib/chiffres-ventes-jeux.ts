// Jeux d'essai du lot V (§3.5 de la spécification) : jours de ventes synthétiques et déterministes, typés sur le miroir JourHisto de chiffres-ventes.ts.
// Générateur à graine fixe (suite linéaire congruentielle) ; aucune cliente, aucun numéro de commande, aucun nom : seulement des comptes et des montants.
import { jourPlus, joursDe } from '../../store/ventes-calcul.ts';
import type { JourHisto } from './chiffres-ventes.ts';

// Suite linéaire congruentielle (constantes de Numerical Recipes) : rend un tirage dans [0, 1[ ; même graine, même suite.
export function generateur(graine: number): () => number {
  let x = graine >>> 0;
  return () => {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

// Un jour calculé 120 jours après sa date (jamais provisoire), en euros, sans remise ni coût par défaut ; chaque champ se surcharge.
export function jourHisto(jour: string, champs: Partial<JourHisto> = {}): JourHisto {
  return {
    jour, commandes: 10, annulees: 0,
    totalCentimes: 100_000, devise: 'EUR', rembourseCentimes: 0,
    remisesCentimes: 0, portCentimes: 0, taxeCentimes: 0,
    caProduitsCentimes: 100_000, coutCentimes: 40_000, caSansCoutCentimes: 0,
    detail: true, aRefaire: false, calculeLe: new Date(`${jourPlus(jour, 120)}T12:00:00Z`),
    ...champs,
  };
}

// Des jours de `de` à `a` dont le total vient d'une fonction du jour (commandes = total / 10 000, arrondi, au moins 1 si le total est positif).
export function joursConstants(de: string, a: string, total: (jour: string) => number): JourHisto[] {
  return joursDe(de, a).map((j) => {
    const t = total(j);
    return jourHisto(j, { totalCentimes: t, commandes: t > 0 ? Math.max(1, Math.round(t / 10_000)) : 0, caProduitsCentimes: t, coutCentimes: Math.round(t * 0.4) });
  });
}

// Historique synthétique : de `de` à `a`, un rythme qui croît de `croissanceMensuelle` par mois, un creux le dimanche et un bruit de ±10 % à graine fixe.
export function historiqueSynthetique(de: string, a: string, graine = 7, croissanceMensuelle = 0.05): JourHisto[] {
  const tirer = generateur(graine);
  const debut = Date.parse(`${de}T00:00:00Z`);
  return joursDe(de, a).map((j) => {
    const mois = (Date.parse(`${j}T00:00:00Z`) - debut) / (30.4 * 86_400_000);
    const dimanche = new Date(`${j}T00:00:00Z`).getUTCDay() === 0 ? 0.6 : 1;
    const commandes = Math.max(1, Math.round(20 * (1 + croissanceMensuelle) ** mois * dimanche * (0.9 + 0.2 * tirer())));
    const panier = 9_000 + Math.floor(tirer() * 3_000);
    const total = commandes * panier;
    const caProduits = Math.round(total * 0.8);
    return jourHisto(j, {
      commandes, annulees: tirer() < 0.1 ? 1 : 0, totalCentimes: total, rembourseCentimes: Math.round(total * 0.02),
      remisesCentimes: Math.round(total * 0.05), portCentimes: commandes * 490, taxeCentimes: Math.round(total / 6),
      caProduitsCentimes: caProduits, coutCentimes: Math.round(caProduits * 0.35), caSansCoutCentimes: Math.round(caProduits * 0.01),
    });
  });
}

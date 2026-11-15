// « À regarder » de « Mes chiffres » (lot V, §F.7 de la spécification) : au plus trois constats, par règles déterministes à seuils visibles (SEUILS_AXES,
// à valider par la direction). Chaque constat donne un code, un chiffre et un lien ; aucun « parce que », aucune action ne part seule. Module pur.
// Le constat ne porte que des nombres (contrat §F.7) : le produit, le groupe ou la rupture visés sont désignés par `chiffres.indice`, leur position
// dans le tableau d'entrée, que la page relit pour en afficher le titre.
import type { AgregatPlage, Comparaison, Decomposition } from './chiffres-ventes.ts';

export type CodeConstat = 'panier_recul' | 'remboursements_hausse' | 'produit_baisse_3_mois' | 'groupe_a_relancer' | 'dependance_produits' | 'marge_recul' | 'clientes_perdues_hausse' | 'rupture_proche';
export type LienConstat = 'ventes' | 'produits' | 'clientele' | 'sav' | 'relances';
export interface EntreeAxes {
  periode: { courante: AgregatPlage; reference: AgregatPlage | null; comparaison: Comparaison | null; decomposition: Decomposition | null } | null;
  produits3Mois: { cle: string; titre: string; unitesCourantes: number; unitesReference: number }[] | null; // 3 derniers mois clos contre les mêmes de N−1 (lot P) ; null sous 15 mois couverts
  groupes: { cle: string; abonnees: number | null }[] | null;
  concentration: { part5Premiers: number } | null; // part des unités des 5 premiers produits
  clientele: { perduesCourantes: number; perduesReference: number } | null;
  ruptures: { cle: string; titre: string; couvertureJours: number; rang: number }[] | null; // produits du top 10 à moins de 14 jours de couverture
}
export interface Constat { code: CodeConstat; valeurCentimes: number | null; chiffres: Record<string, number | null>; lien: LienConstat }

export const SEUILS_AXES: Readonly<{ panierRecul: number; remboursementsPoints: number; produitBaisse: number; produitMinUnitesRef: number; groupeMin: number; dependance: number; margePoints: number; perduesHausse: number; ruptureJours: number }> = Object.freeze({
  panierRecul: -0.05, remboursementsPoints: 0.02, produitBaisse: -0.2, produitMinUnitesRef: 30, groupeMin: 100, dependance: 0.6, margePoints: 0.03, perduesHausse: 0.2, ruptureJours: 14,
});
export const CONSTATS_MAX = 3;
const RANG_TOP = 10;
const REMISE_POINTS = 0.02; // la part de remise accompagne le constat de panier quand elle monte de 2 points ou plus
// Une différence de deux parts (0,07 − 0,05) n'est pas exacte en virgule flottante : un seuil en points se compare à 10⁻⁹ près.
const TOLERANCE_POINTS = 1e-9;

const ORDRE: readonly CodeConstat[] = ['panier_recul', 'remboursements_hausse', 'produit_baisse_3_mois', 'groupe_a_relancer', 'dependance_produits', 'marge_recul', 'clientes_perdues_hausse', 'rupture_proche'];

export function evaluerAxes(e: EntreeAxes): Constat[] {
  const s = SEUILS_AXES;
  const trouves: Constat[] = [];
  const p = e.periode;
  const deuxOk = p !== null && p.reference !== null && p.courante.etat === 'ok' && p.reference.etat === 'ok';

  if (deuxOk && p.comparaison !== null) {
    const k = p.comparaison;
    const panier = k.panier;
    if (panier.etat === 'ok' && panier.relatif !== null && panier.relatif <= s.panierRecul) {
      const remise = k.partRemisePoints !== null && k.partRemisePoints >= REMISE_POINTS - TOLERANCE_POINTS ? k.partRemisePoints : null;
      trouves.push({
        code: 'panier_recul', valeurCentimes: p.decomposition?.effetPanierCentimes ?? null, lien: 'ventes',
        chiffres: { panierRelatif: panier.relatif, panierCourantCentimes: panier.courante, panierReferenceCentimes: panier.reference, partRemisePoints: remise },
      });
    }
    const r = k.partRembourseePoints;
    if (r !== null && !p.courante.provisoire && !p.reference!.provisoire && r >= s.remboursementsPoints - TOLERANCE_POINTS && p.courante.ventesCentimes !== null) {
      trouves.push({ code: 'remboursements_hausse', valeurCentimes: Math.round(r * p.courante.ventesCentimes), lien: 'sav', chiffres: { partRembourseePoints: r, partCourante: p.courante.partRemboursee, partReference: p.reference!.partRemboursee } });
    }
    const m = k.tauxMargePoints;
    if (m !== null && p.courante.tauxMarge !== null && p.reference!.tauxMarge !== null && m <= -s.margePoints + TOLERANCE_POINTS && p.courante.caProduitsCentimes !== null) {
      trouves.push({ code: 'marge_recul', valeurCentimes: Math.round(m * p.courante.caProduitsCentimes), lien: 'produits', chiffres: { tauxMargePoints: m, tauxCourant: p.courante.tauxMarge, tauxReference: p.reference!.tauxMarge } });
    }
  }

  if (e.produits3Mois !== null) {
    let pire: { indice: number; relatif: number } | null = null;
    let nb = 0;
    e.produits3Mois.forEach((x, indice) => {
      if (x.unitesReference < s.produitMinUnitesRef) return;
      const relatif = (x.unitesCourantes - x.unitesReference) / x.unitesReference;
      if (relatif > s.produitBaisse) return;
      nb += 1;
      if (pire === null || relatif < pire.relatif) pire = { indice, relatif };
    });
    if (pire !== null) {
      const { indice, relatif } = pire as { indice: number; relatif: number };
      const x = e.produits3Mois[indice]!;
      trouves.push({ code: 'produit_baisse_3_mois', valeurCentimes: null, lien: 'produits', chiffres: { indice, relatif, unitesCourantes: x.unitesCourantes, unitesReference: x.unitesReference, produits: nb } });
    }
  }

  if (e.groupes !== null) {
    let meilleur = -1;
    e.groupes.forEach((g, i) => { if (g.abonnees !== null && g.abonnees > s.groupeMin && (meilleur < 0 || g.abonnees > e.groupes![meilleur]!.abonnees!)) meilleur = i; });
    if (meilleur >= 0) trouves.push({ code: 'groupe_a_relancer', valeurCentimes: null, lien: 'relances', chiffres: { indice: meilleur, abonnees: e.groupes[meilleur]!.abonnees } });
  }

  if (e.concentration !== null && e.concentration.part5Premiers >= s.dependance) {
    trouves.push({ code: 'dependance_produits', valeurCentimes: null, lien: 'produits', chiffres: { part5Premiers: e.concentration.part5Premiers } });
  }

  if (e.clientele !== null && e.clientele.perduesReference > 0) {
    const hausse = (e.clientele.perduesCourantes - e.clientele.perduesReference) / e.clientele.perduesReference;
    if (hausse >= s.perduesHausse) trouves.push({ code: 'clientes_perdues_hausse', valeurCentimes: null, lien: 'clientele', chiffres: { hausse, perduesCourantes: e.clientele.perduesCourantes, perduesReference: e.clientele.perduesReference } });
  }

  if (e.ruptures !== null) {
    let pire = -1;
    e.ruptures.forEach((x, i) => { if (x.rang <= RANG_TOP && x.couvertureJours < s.ruptureJours && (pire < 0 || x.couvertureJours < e.ruptures![pire]!.couvertureJours)) pire = i; });
    if (pire >= 0) trouves.push({ code: 'rupture_proche', valeurCentimes: null, lien: 'produits', chiffres: { indice: pire, rang: e.ruptures[pire]!.rang, couvertureJours: e.ruptures[pire]!.couvertureJours } });
  }

  // valeurCentimes est signé : négatif pour panier_recul (effet panier) et marge_recul (Δ taux × CA produits), positif pour remboursements_hausse ; le tri porte sur la valeur absolue.
  // euros connus d'abord, par montant (absolu) décroissant, puis les non chiffrés dans l'ordre du tableau ; trois au plus
  const rang = (c: Constat) => ORDRE.indexOf(c.code);
  return trouves
    .sort((a, b) => {
      if (a.valeurCentimes !== null && b.valeurCentimes !== null) return Math.abs(b.valeurCentimes) - Math.abs(a.valeurCentimes) || rang(a) - rang(b);
      if (a.valeurCentimes !== null) return -1;
      if (b.valeurCentimes !== null) return 1;
      return rang(a) - rang(b);
    })
    .slice(0, CONSTATS_MAX);
}

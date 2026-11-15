// Lot P : clientèle (acquises, sorties, réactivées, actives sur 12 mois, perdues, cohortes, valeur d'une cliente). Module PUR.
import { jourPlus } from '../../store/ventes-calcul.ts';

// miroir de store/ventes.ts, §D.9 de la spécification
export interface CommandeHisto {
  ref: number; jour: string; creeeLe: Date; clientCle: string | null;
  totalCentimes: number | null; remisesCentimes: number | null; portCentimes: number | null; taxeCentimes: number | null; rembourseCentimes: number | null;
  devise: string | null;
}
// miroir de application/lib/chiffres-periodes.ts (lot V)
export interface Plage { de: string; a: string }

// Premier jour de la boutique (première commande, mesurée le 2026-11-15) : un détail qui commence plus tard rend les « acquises » incertaines.
export const PREMIER_JOUR_BOUTIQUE = '2024-10-22';
// Une cliente est active si elle a commandé dans les 12 derniers mois civils, le mois courant compris.
export const FENETRE_ACTIVE_MOIS = 12;
export const TAILLE_COHORTE_PETITE = 30;

export interface MoisClientele {
  mois: string; acquises: number; sorties: number; reactivees: number; actives12: number; perdues: number | null; solde: number;
  enCours: boolean;                                                                                   // dernier mois, dernier jour lu avant la fin du mois : aucune sortie ni perte calculée
  commandesNouvelles: number; commandesRecurrentes: number; commandesSansCompte: number; excluesTotalNul: number;   // commandes classées du mois sans montant, exclues des ventes
  ventesNouvellesCentimes: number | null; ventesRecurrentesCentimes: number | null; partNouvelles: number | null;
}
export interface ValeurVie { clientes: number; moyenneCentimes: number | null; medianeCentimes: number | null; clientes12Mois: number; moyenne12MoisCentimes: number | null; commandesParCliente: number | null; excluesTotalNul: number; clientesSansMontant: number }   // clientesSansMontant : aucune commande à montant connu, hors moyenne et médiane
export interface Cohorte { mois: string; taille: number; petite: boolean; actifs: (number | null)[]; cumul: (number | null)[] }
export interface SortieClientele { couvertureComplete: boolean; mois: MoisClientele[]; valeurVie: ValeurVie; cohortes: Cohorte[] }

// ---------- outils ----------
const indexMois = (m: string): number => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const moisDe = (i: number): string => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const dernierJourDuMois = (m: string): string => {
  const a = Number(m.slice(0, 4)); const mm = Number(m.slice(5, 7));
  return `${m}-${String(new Date(Date.UTC(a, mm, 0)).getUTCDate()).padStart(2, '0')}`;
};
const unAnAvant = (jour: string): string => {
  const a = Number(jour.slice(0, 4)) - 1; const m = Number(jour.slice(5, 7)); const j = Number(jour.slice(8, 10));
  const dim = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const fin = j === new Date(Date.UTC(a + 1, m, 0)).getUTCDate();
  return `${a}-${String(m).padStart(2, '0')}-${String(fin ? dim : Math.min(j, dim)).padStart(2, '0')}`;
};
const parOrdre = (a: CommandeHisto, b: CommandeHisto): number => a.creeeLe.getTime() - b.creeeLe.getTime() || a.ref - b.ref;

// Somme des montants connus ; une commande sans montant est exclue ; deux devises : inconnue ; des commandes sans aucun montant : inconnue.
function somme(commandes: readonly CommandeHisto[]): number | null {
  if (commandes.length === 0) return 0;
  const devises = new Set(commandes.map((c) => c.devise).filter((d): d is string => d !== null));
  if (devises.size > 1) return null;
  const connues = commandes.filter((c) => c.totalCentimes !== null);
  return connues.length === 0 ? null : connues.reduce((s, c) => s + c.totalCentimes!, 0);
}

function mediane(valeurs: readonly number[]): number | null {
  if (valeurs.length === 0) return null;
  const t = [...valeurs].sort((a, b) => a - b);
  const m = t.length >> 1;
  return t.length % 2 === 1 ? t[m]! : Math.round((t[m - 1]! + t[m]!) / 2);
}

// Commandes classées par cliente (les commandes sans clé sont écartées), chacune triée de la plus ancienne à la plus récente.
function parCliente(commandes: readonly CommandeHisto[]): Map<string, CommandeHisto[]> {
  const par = new Map<string, CommandeHisto[]>();
  for (const c of commandes) {
    if (c.clientCle === null) continue;
    const l = par.get(c.clientCle) ?? [];
    l.push(c);
    par.set(c.clientCle, l);
  }
  for (const l of par.values()) l.sort(parOrdre);
  return par;
}

// ---------- analyse ----------
export function analyserClientele(commandes: readonly CommandeHisto[], o: { premierJourDetail: string | null; premierMois: string; dernierMois: string; dernierJour: string }): SortieClientele {
  const bas = indexMois(o.premierMois);
  // Jamais un mois postérieur au mois du dernier jour lu : il serait calculé comme un mois clos (zéro vente, sorties figées).
  const haut = Math.min(indexMois(o.dernierMois), indexMois(o.dernierJour.slice(0, 7)));
  const n = Math.max(0, haut - bas + 1);
  const partiel = n > 0 && o.dernierJour < dernierJourDuMois(moisDe(haut));
  const dernierClos = partiel ? haut - 1 : haut;
  const lues = commandes.filter((c) => c.jour <= o.dernierJour);
  const clientes = parCliente(lues);
  const sansCompte = lues.filter((c) => c.clientCle === null);

  // Pour chaque cliente : indice du premier mois, mois de commande, état actif pour chaque mois de bas − 1 à haut.
  interface Etat { premiere: number; mois: Set<number>; actif: boolean[] }
  const etats = new Map<string, Etat>();
  for (const [cle, liste] of clientes) {
    const mois = new Set(liste.map((c) => indexMois(c.jour.slice(0, 7))));
    const actif = new Array<boolean>(n + 1).fill(false); // actif[i + 1] : mois bas + i ; actif[0] : le mois d'avant le premier
    for (const m of mois) for (let k = m; k < m + FENETRE_ACTIVE_MOIS; k++) if (k >= bas - 1 && k <= haut) actif[k - bas + 1] = true;
    // Le mois partiel : active si elle l'était le mois d'avant, ou si elle y a commandé ; aucune sortie n'y est calculée.
    if (partiel) actif[n] = actif[n - 1]! || mois.has(haut);
    etats.set(cle, { premiere: Math.min(...mois), mois, actif });
  }

  const lignes: MoisClientele[] = [];
  for (let i = 0; i < n; i++) {
    const idx = bas + i;
    let acquises = 0; let sorties = 0; let reactivees = 0; let actives = 0; let perdues = 0;
    for (const e of etats.values()) {
      const maintenant = e.actif[i + 1]!;
      const avant = e.actif[i]!;
      if (e.premiere === idx) acquises++;
      if (maintenant) actives++;
      if (avant && !maintenant && !(partiel && i === n - 1)) sorties++;
      if (!avant && maintenant && e.premiere < idx) reactivees++;
      if (e.premiere <= idx && !maintenant) perdues++;
    }
    const enCours = partiel && i === n - 1;
    const nouvelles: CommandeHisto[] = []; const recurrentes: CommandeHisto[] = [];
    for (const liste of clientes.values()) {
      for (let k = 0; k < liste.length; k++) if (indexMois(liste[k]!.jour.slice(0, 7)) === idx) (k === 0 ? nouvelles : recurrentes).push(liste[k]!);
    }
    const classees = nouvelles.length + recurrentes.length;
    lignes.push({
      mois: moisDe(idx), acquises, sorties, reactivees, actives12: actives, perdues: enCours || i < FENETRE_ACTIVE_MOIS ? null : perdues, solde: acquises + reactivees - sorties, enCours,
      commandesNouvelles: nouvelles.length, commandesRecurrentes: recurrentes.length, commandesSansCompte: sansCompte.filter((c) => indexMois(c.jour.slice(0, 7)) === idx).length,
      excluesTotalNul: [...nouvelles, ...recurrentes].filter((c) => c.totalCentimes === null).length,
      ventesNouvellesCentimes: somme(nouvelles), ventesRecurrentesCentimes: somme(recurrentes), partNouvelles: classees === 0 ? null : nouvelles.length / classees,
    });
  }

  // Valeur d'une cliente : somme des montants connus de chacune ; deux devises dans l'historique : montants inconnus.
  const classees = [...clientes.values()].flat();
  const devises = new Set(classees.map((c) => c.devise).filter((d): d is string => d !== null));
  // Une cliente dont aucun montant n'est connu sort de la moyenne et de la médiane (comptée à part) : jamais comptée pour zéro.
  const sommesVie: number[] = []; const sommes12: number[] = [];
  let sansMontant = 0;
  const limite12 = unAnAvant(o.dernierJour);
  const connus = (l: readonly CommandeHisto[]): number[] => l.filter((c) => c.totalCentimes !== null).map((c) => c.totalCentimes!);
  for (const liste of clientes.values()) {
    const m = connus(liste);
    if (m.length === 0) sansMontant++; else sommesVie.push(m.reduce((s, x) => s + x, 0));
    if (liste[0]!.jour <= limite12) {
      const fin = jourPlus(liste[0]!.jour, 364);
      const m12 = connus(liste.filter((c) => c.jour <= fin));
      if (m12.length > 0) sommes12.push(m12.reduce((s, x) => s + x, 0));
    }
  }
  const montantsConnus = devises.size <= 1;
  const moyenne = (xs: readonly number[]): number | null => (xs.length === 0 || !montantsConnus ? null : Math.round(xs.reduce((s, x) => s + x, 0) / xs.length));
  const valeurVie: ValeurVie = {
    clientes: clientes.size, moyenneCentimes: moyenne(sommesVie), medianeCentimes: montantsConnus ? mediane(sommesVie) : null,
    clientes12Mois: [...clientes.values()].filter((l) => l[0]!.jour <= limite12).length, moyenne12MoisCentimes: moyenne(sommes12),
    commandesParCliente: clientes.size === 0 ? null : classees.length / clientes.size,
    excluesTotalNul: classees.filter((c) => c.totalCentimes === null).length, clientesSansMontant: sansMontant,
  };

  // Cohortes : une par mois d'acquisition ; k = 0 est ce mois-là ; un mois pas encore clos reste null.
  const cohortes: Cohorte[] = [];
  for (let i = 0; i < n; i++) {
    const idx = bas + i;
    const membres = [...etats.values()].filter((e) => e.premiere === idx);
    const taille = membres.length;
    const actifs: (number | null)[] = []; const cumul: (number | null)[] = [];
    for (let k = 0; k < n; k++) {
      if (taille === 0 || idx + k > dernierClos) { actifs.push(null); cumul.push(null); continue; }
      actifs.push(membres.filter((e) => e.mois.has(idx + k)).length / taille);
      cumul.push(k === 0 ? 0 : membres.filter((e) => { for (let j = 1; j <= k; j++) if (e.mois.has(idx + j)) return true; return false; }).length / taille);
    }
    cohortes.push({ mois: moisDe(idx), taille, petite: taille < TAILLE_COHORTE_PETITE, actifs, cumul });
  }
  return { couvertureComplete: o.premierJourDetail !== null && o.premierJourDetail <= PREMIER_JOUR_BOUTIQUE, mois: lignes, valeurVie, cohortes };
}

export function repartitionNouvelles(commandes: readonly CommandeHisto[], plage: Plage): { nouvelles: number; recurrentes: number; sansCompte: number; ventesNouvellesCentimes: number | null; ventesRecurrentesCentimes: number | null; partNouvelles: number | null } {
  const premiere = new Set<number>();
  for (const liste of parCliente(commandes).values()) premiere.add(liste[0]!.ref);
  const dans = commandes.filter((c) => c.jour >= plage.de && c.jour <= plage.a);
  const nouvelles = dans.filter((c) => c.clientCle !== null && premiere.has(c.ref));
  const recurrentes = dans.filter((c) => c.clientCle !== null && !premiere.has(c.ref));
  const total = nouvelles.length + recurrentes.length;
  return {
    nouvelles: nouvelles.length, recurrentes: recurrentes.length, sansCompte: dans.filter((c) => c.clientCle === null).length,
    ventesNouvellesCentimes: somme(nouvelles), ventesRecurrentesCentimes: somme(recurrentes), partNouvelles: total === 0 ? null : nouvelles.length / total,
  };
}

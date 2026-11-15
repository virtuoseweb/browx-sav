// Calcul pur de l'agrégat quotidien des ventes (lot ventes-produits) : jour civil de Paris, bornes minuit à minuit, règle de la page actuelle
// (application/lib/business.ts, ventes et produitsVendus) appliquée à UN jour. Aucune base, aucun réseau, aucune donnée personnelle en entrée :
// la commande n'est connue que par sa date, son annulation, ses montants et ses lignes.
import { enCentimes } from '../core/montant.ts';
import { instantParis, partiesParis } from '../core/route/calendrier.ts';

export const TITRE_MAX = 300;
const SANS_TITRE = 'Produit sans titre';

export interface LigneAgregable { produitId: number | null; titre: string; quantite: number } // quantite : currentQuantity
export interface CommandeAgregable {
  creeeLe: string; // ISO 8601
  annuleeLe: string | null;
  total: { montant: string; devise: string } | null; // totalPriceSet.shopMoney : TTC avant remboursements
  rembourse: string | null; // totalRefundedSet.shopMoney.amount
  lignes: LigneAgregable[];
}
export interface ProduitJour { cle: string; produitId: number | null; titre: string; quantite: number }
export interface JourCalcule {
  commandes: number; // non annulées
  annulees: number;
  totalCentimes: number | null; // 0 un jour sans commande ; null : montant illisible ou deux devises
  devise: string | null;
  rembourseCentimes: number | null;
  produits: ProduitJour[]; // somme > 0 seulement
}

const dateISO = (a: number, m: number, j: number): string => `${a}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;

// Jour civil de Paris d'un instant (AAAA-MM-JJ). Jamais le jour UTC : 23 h 30 UTC est déjà le lendemain à Paris.
export function jourDeParis(instant: Date | string): string {
  const p = partiesParis(typeof instant === 'string' ? new Date(instant) : instant);
  return dateISO(p.annee, p.mois, p.jour);
}

const eclater = (jour: string): [number, number, number] => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(jour);
  if (m === null) throw new Error(`jour illisible : ${jour}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
};

export function jourPlus(jour: string, n: number): string {
  const [a, m, j] = eclater(jour);
  const d = new Date(Date.UTC(a, m - 1, j + n));
  return dateISO(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

// Jours de `de` à `a` inclus, dans l'ordre.
export function joursDe(de: string, a: string): string[] {
  const jours: string[] = [];
  for (let j = de; j <= a; j = jourPlus(j, 1)) jours.push(j);
  return jours;
}

// Minuit à minuit de Paris : [début, fin[. Les deux bornes viennent de instantParis (23 ou 25 heures aux changements d'heure), jamais de + 24 h.
export function bornesDuJour(jour: string): { debut: Date; fin: Date } {
  const [a, m, j] = eclater(jour);
  const [a2, m2, j2] = eclater(jourPlus(jour, 1));
  return { debut: instantParis(a, m, j, 0, 0), fin: instantParis(a2, m2, j2, 0, 0) };
}

export function cleProduit(l: { produitId: number | null; titre: string }): string {
  return l.produitId !== null ? `p:${l.produitId}` : `t:${l.titre.trim().toLowerCase()}`.slice(0, TITRE_MAX + 2);
}

const titreBorne = (t: string): string => (t.trim() === '' ? SANS_TITRE : t.trim().slice(0, TITRE_MAX));

// Les commandes d'UN jour de Paris. Même règle que la page : annulée comptée à part, exclue du total et des quantités ; total nul si un montant est
// illisible ou si deux devises se mêlent ; quantités en currentQuantity (remboursées ou retirées exclues) ; produit gardé si sa somme est > 0.
export function agregerJour(commandes: readonly CommandeAgregable[]): JourCalcule {
  const valides = commandes.filter((c) => c.annuleeLe === null);
  let total: number | null = 0;
  let devise: string | null = null;
  let rembourse: number | null = 0;
  for (const c of valides) {
    const centimes = c.total === null ? null : enCentimes(c.total.montant);
    if (total !== null && (centimes === null || (devise !== null && c.total!.devise !== devise))) total = null;
    else if (total !== null) {
      devise = c.total!.devise;
      total += centimes!;
    }
    const r = c.rembourse === null ? null : enCentimes(c.rembourse);
    rembourse = rembourse === null || r === null ? null : rembourse + r;
  }
  const par = new Map<string, ProduitJour>();
  const ordre = [...valides].sort((a, b) => Date.parse(a.creeeLe) - Date.parse(b.creeeLe));
  for (const c of ordre) {
    for (const l of c.lignes) {
      const cle = cleProduit(l);
      const p = par.get(cle);
      if (p) {
        p.quantite += l.quantite;
        p.titre = titreBorne(l.titre); // les commandes sont parcourues de la plus ancienne à la plus récente : le dernier titre est le plus récent
      } else par.set(cle, { cle, produitId: l.produitId, titre: titreBorne(l.titre), quantite: l.quantite });
    }
  }
  return {
    commandes: valides.length,
    annulees: commandes.length - valides.length,
    totalCentimes: total,
    devise: total === null ? null : devise,
    rembourseCentimes: rembourse,
    produits: [...par.values()].filter((p) => p.quantite > 0),
  };
}

// Un produit supprimé dans Shopify (product null) change de clé : `p:<id>` sur les jours calculés avant, `t:<titre>` sur ceux recalculés après. L'ancienne lecture
// regroupait par titre : ici, une clé `t:` est fusionnée dans la clé `p:` dont le titre (le plus récent) est le même, au classement comme à l'évolution.
// Plusieurs `p:` de même titre : celle qui a vendu le plus (puis la clé la plus petite). Aucun `p:` de ce titre : la clé `t:` reste seule.
export interface ProduitDeFenetre { cle: string; titre: string; courante: number; precedente: number }
export function fusionnerProduitsSupprimes<T extends ProduitDeFenetre>(lignes: readonly T[]): T[] {
  const parTitre = new Map<string, T>();
  for (const l of lignes) {
    if (!l.cle.startsWith('p:')) continue;
    const t = cleProduit({ produitId: null, titre: l.titre });
    const m = parTitre.get(t);
    if (m === undefined || l.courante + l.precedente > m.courante + m.precedente || (l.courante + l.precedente === m.courante + m.precedente && l.cle < m.cle)) parTitre.set(t, l);
  }
  const fusion = new Map<string, { courante: number; precedente: number }>();
  const gardees: T[] = [];
  for (const l of lignes) {
    const cible = l.cle.startsWith('t:') ? parTitre.get(l.cle) : undefined;
    if (cible === undefined) gardees.push(l);
    else {
      const f = fusion.get(cible.cle) ?? { courante: 0, precedente: 0 };
      fusion.set(cible.cle, { courante: f.courante + l.courante, precedente: f.precedente + l.precedente });
    }
  }
  return gardees.map((l) => {
    const f = fusion.get(l.cle);
    return f === undefined ? l : { ...l, courante: l.courante + f.courante, precedente: l.precedente + f.precedente };
  });
}

// ---------- plusieurs jours : la période lue par la page ----------

export interface JourLu { jour: string; commandes: number; annulees: number; totalCentimes: number | null; devise: string | null; rembourseCentimes: number | null }
export interface PeriodeAgregee { commandes: number; annulees: number; totalCentimes: number | null; devise: string | null; rembourseCentimes: number | null }

// Somme de jours calculés, avec la règle de ventes() : total nul si un jour a un montant illisible ou si deux devises se mêlent sur la période.
export function agregerPeriode(jours: readonly JourLu[]): PeriodeAgregee {
  let total: number | null = 0;
  let devise: string | null = null;
  let rembourse: number | null = 0;
  let commandes = 0;
  let annulees = 0;
  for (const j of jours) {
    commandes += j.commandes;
    annulees += j.annulees;
    rembourse = rembourse === null || j.rembourseCentimes === null ? null : rembourse + j.rembourseCentimes;
    if (total === null || j.commandes === 0) continue;
    if (j.totalCentimes === null || j.devise === null || (devise !== null && j.devise !== devise)) {
      total = null;
      continue;
    }
    devise = j.devise;
    total += j.totalCentimes;
  }
  return { commandes, annulees, totalCentimes: total, devise: total === null ? null : devise, rembourseCentimes: rembourse };
}

// Les deux périodes de la page : D est la veille du jour de Paris de (ventes:maj − 10 min) ; courante [D − 29, D], précédente [D − 59, D − 30].
export const JOURS_PERIODE = 30;
export const MARGE_MAJ_MS = 10 * 60_000;
export function periodesDe(maj: Date): { jusquau: string; courante: [string, string]; precedente: [string, string] } {
  const d = jourPlus(jourDeParis(new Date(maj.getTime() - MARGE_MAJ_MS)), -1);
  return { jusquau: d, courante: [jourPlus(d, 1 - JOURS_PERIODE), d], precedente: [jourPlus(d, 1 - 2 * JOURS_PERIODE), jourPlus(d, -JOURS_PERIODE)] };
}

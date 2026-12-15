// Calcul pur de l'agrégat quotidien des ventes (lot ventes-produits) : jour civil de Paris, bornes minuit à minuit, règle de la page actuelle
// (application/lib/business.ts, ventes et produitsVendus) appliquée à UN jour. Aucune base, aucun réseau, aucune donnée personnelle en entrée :
// la commande n'est connue que par sa date, son annulation, ses montants et ses lignes.
import { enCentimes } from '../core/montant.ts';
import { instantParis, partiesParis } from '../core/route/calendrier.ts';

export const TITRE_MAX = 300;
const SANS_TITRE = 'Produit sans titre';

// Mes chiffres (§D.6) : le niveau commande et ligne s'ajoute. Une commande arrive avec deux identifiants bruts (numéro `#…`, gid client) qui ne sortent JAMAIS
// d'ici en clair : ils sont remplacés par des clés hachées (Hacheur), et le hacheur est fourni par l'appelant (ce module reste pur, sans core/hachage.ts).
export interface Hacheur { client(gid: string): string; commande(numero: string): string } // HMAC hex de 64 caractères

// Interrupteur RGPD du détail par commande (clé de cliente hachée par commande, finalité « pilotage commercial », pas encore validée par Brow.X) : seule la valeur
// EXACTE « oui » de VENTES_DETAIL l'autorise (ni casse, ni espace rogné, ni « true » ou « 1 »). Fonction pure, la seule qui décide : les jobs la lisent et passent
// le résultat à ecrireJour ; ni ce module ni store/ventes.ts ne lisent l'environnement.
export const detailAutorise = (env: Readonly<Record<string, string | undefined>>): boolean => env.VENTES_DETAIL === 'oui';
export interface CoutsVariantes { devise: string; parVariante: ReadonlyMap<number, number> } // variante_id → centimes d'achat unitaire
export interface LigneAgregable {
  produitId: number | null; varianteId: number | null; titre: string;
  quantite: number; // currentQuantity
  quantiteInitiale: number; // quantity (≥ quantite)
  total: string | null; // discountedTotalSet de la ligne (pour quantiteInitiale unités), décimal ou null
}
export interface CommandeAgregable {
  creeeLe: string; // ISO 8601
  annuleeLe: string | null;
  total: { montant: string; devise: string } | null; // totalPriceSet.shopMoney : TTC avant remboursements
  rembourse: string | null; // totalRefundedSet.shopMoney.amount
  remises: string | null; port: string | null; taxe: string | null; // montants décimaux ou null (non lus)
  taxesIncluses: boolean | null;
  nom: string | null; // numéro « #15400 », haché, jamais écrit
  clientId: string | null; // gid client, haché, jamais écrit ; null : achat sans compte
  pays?: string | null; taxes?: { taux: number; montant: string | null }[] | null; // 0090 : pays de livraison (deux lettres) et lignes de taxe
  lignes: LigneAgregable[];
}
export interface LigneCalculee { ligne: number; produitCle: string; varianteId: number | null; quantite: number; caCentimes: number | null; coutCentimes: number | null }
export interface CommandeCalculee {
  creeeLe: string; commandeCle: string | null; clientCle: string | null;
  totalCentimes: number | null; remisesCentimes: number | null; portCentimes: number | null; taxeCentimes: number | null; rembourseCentimes: number | null;
  devise: string | null; taxesIncluses: boolean | null; lignes: LigneCalculee[];
  pays?: string | null; taxes?: { taux: number; centimes: number | null }[] | null; // 0090
}
export interface ProduitJour { cle: string; produitId: number | null; titre: string; quantite: number; caCentimes: number | null; coutCentimes: number | null }
export interface JourCalcule {
  commandes: number; // non annulées
  annulees: number;
  totalCentimes: number | null; // 0 un jour sans commande ; null : montant illisible ou deux devises
  devise: string | null;
  rembourseCentimes: number | null;
  remisesCentimes: number | null; portCentimes: number | null; taxeCentimes: number | null; // null si un montant est non lu ou si le total du jour est null
  caProduitsCentimes: number | null; // somme du CA HT estimé des lignes ; null si une ligne est illisible
  coutCentimes: number | null; // somme des coûts des lignes au coût connu
  caSansCoutCentimes: number | null; // CA des lignes au coût inconnu ; null si un CA de ligne est illisible
  produits: ProduitJour[]; // somme > 0 seulement
  commandesDetail: CommandeCalculee[]; // non annulées seulement, par date de création
}

// Numéro de commande Shopify normalisé : « #15400 » (3 à 9 chiffres) après trim, sinon null. Même règle que la lecture SAV (contrat croisé, §K.9).
export function normaliserNumeroCommande(brut: string | null | undefined): string | null {
  if (typeof brut !== 'string') return null;
  const n = brut.trim();
  return /^#\d{3,9}$/.test(n) ? n : null;
}
// Séparation de domaine : ces préfixes rendent les clés des ventes distinctes de toute autre empreinte du service (demandeur, brouillons).
export const cleClient = (h: (v: string) => string, gid: string): string => h(`ventes-client:${gid}`);
export const cleCommande = (h: (v: string) => string, numero: string): string => h(`ventes-commande:${numero}`);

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

// Montant positif ou nul en centimes ; null si absent, illisible ou négatif (jamais 0 pour un champ non lu).
const positif = (v: string | null | undefined): number | null => {
  if (typeof v !== 'string') return null;
  const c = enCentimes(v);
  return c === null || c < 0 ? null : c;
};
const somme = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a + b);

// CA hors taxes estimé d'une ligne (§D.6) : CA de ligne au prorata de la quantité restante, puis, taxes incluses, au prorata de (total − taxe) / total.
// Approximation proportionnelle (la taxe du port est répartie sur les lignes), dite dans docs/architecture.md.
function caLigne(c: CommandeAgregable, l: LigneAgregable): number | null {
  const t = positif(l.total);
  if (t === null || typeof l.quantiteInitiale !== 'number' || l.quantiteInitiale <= 0) return null;
  const ca = Math.round((t * l.quantite) / l.quantiteInitiale);
  const totalCommande = c.total === null ? null : positif(c.total.montant);
  const taxe = positif(c.taxe);
  if (totalCommande === null || taxe === null) return null;
  if (c.taxesIncluses === false) return ca;
  if (c.taxesIncluses !== true) return null;
  return totalCommande === 0 ? 0 : Math.round((ca * (totalCommande - taxe)) / totalCommande);
}

// Les commandes d'UN jour de Paris. Même règle que la page : annulée comptée à part, exclue du total et des quantités ; total nul si un montant est
// illisible ou si deux devises se mêlent ; quantités en currentQuantity (remboursées ou retirées exclues) ; produit gardé si sa somme est > 0.
// `hacheur` absent (ancien contrat) : clés nulles. `couts` absent ou nul : coûts inconnus (null), jamais 0.
export function agregerJour(commandes: readonly CommandeAgregable[], hacheur?: Hacheur, couts?: CoutsVariantes | null): JourCalcule {
  const valides = commandes.filter((c) => c.annuleeLe === null);
  let total: number | null = 0;
  let devise: string | null = null;
  let rembourse: number | null = 0;
  let remises: number | null = 0;
  let port: number | null = 0;
  let taxe: number | null = 0;
  for (const c of valides) {
    const centimes = c.total === null ? null : enCentimes(c.total.montant);
    if (total !== null && (centimes === null || (devise !== null && c.total!.devise !== devise))) total = null;
    else if (total !== null) {
      devise = c.total!.devise;
      total += centimes!;
    }
    const r = c.rembourse === null ? null : enCentimes(c.rembourse);
    rembourse = rembourse === null || r === null ? null : rembourse + r;
    remises = somme(remises, positif(c.remises));
    port = somme(port, positif(c.port));
    taxe = somme(taxe, positif(c.taxe));
  }
  if (total === null) [remises, port, taxe] = [null, null, null];
  // Deux devises dans le jour : aucune somme de centimes n'a de sens (§3.1, devise unique par période, sinon null), ni le CA des produits ni le coût ni le CA sans coût.
  const devisesDuJour = new Set(valides.map((c) => c.total?.devise ?? null).filter((d) => d !== null));
  const melange = devisesDuJour.size > 1;
  const devisesParProduit = new Map<string, Set<string | null>>();
  const par = new Map<string, ProduitJour>();
  const ordre = [...valides].sort((a, b) => Date.parse(a.creeeLe) - Date.parse(b.creeeLe));
  let caProduits: number | null = 0;
  let cout = 0;
  let caSansCout: number | null = 0;
  const commandesDetail: CommandeCalculee[] = [];
  for (const c of ordre) {
    const deviseCommande = c.total?.devise ?? null;
    const lignes: LigneCalculee[] = [];
    c.lignes.forEach((l, i) => {
      const cle = cleProduit(l);
      const p = par.get(cle);
      devisesParProduit.set(cle, (devisesParProduit.get(cle) ?? new Set()).add(deviseCommande));
      const quantite = l.quantite;
      const ca = quantite > 0 ? caLigne(c, l) : 0;
      const unitaire = couts && couts.devise === deviseCommande && l.varianteId !== null && l.varianteId !== undefined ? couts.parVariante.get(l.varianteId) : undefined;
      const coutLigne = quantite > 0 ? (unitaire === undefined ? null : quantite * unitaire) : 0;
      if (p) {
        p.quantite += quantite;
        p.titre = titreBorne(l.titre); // les commandes sont parcourues de la plus ancienne à la plus récente : le dernier titre est le plus récent
        p.caCentimes = somme(p.caCentimes, ca);
        p.coutCentimes = somme(p.coutCentimes, coutLigne);
      } else par.set(cle, { cle, produitId: l.produitId, titre: titreBorne(l.titre), quantite, caCentimes: ca, coutCentimes: coutLigne });
      if (quantite <= 0) return; // ligne entièrement retirée : ni écrite (CHECK quantite > 0), ni comptée
      caProduits = somme(caProduits, ca);
      if (coutLigne !== null) cout += coutLigne;
      else caSansCout = somme(caSansCout, ca);
      lignes.push({ ligne: i + 1, produitCle: cle, varianteId: l.varianteId ?? null, quantite, caCentimes: ca, coutCentimes: coutLigne });
    });
    const numero = normaliserNumeroCommande(c.nom);
    commandesDetail.push({
      creeeLe: c.creeeLe,
      commandeCle: hacheur && numero !== null ? hacheur.commande(numero) : null,
      clientCle: hacheur && typeof c.clientId === 'string' ? hacheur.client(c.clientId) : null,
      totalCentimes: c.total === null ? null : positif(c.total.montant), remisesCentimes: positif(c.remises), portCentimes: positif(c.port), taxeCentimes: positif(c.taxe),
      rembourseCentimes: c.rembourse === null ? null : positif(c.rembourse), devise: deviseCommande, taxesIncluses: typeof c.taxesIncluses === 'boolean' ? c.taxesIncluses : null, lignes,
      pays: c.pays ?? null, taxes: c.taxes == null ? null : c.taxes.map((t) => ({ taux: t.taux, centimes: t.montant === null ? null : positif(t.montant) })),
    });
  }
  return {
    commandes: valides.length,
    annulees: commandes.length - valides.length,
    totalCentimes: total,
    devise: total === null ? null : devise,
    rembourseCentimes: rembourse,
    remisesCentimes: remises, portCentimes: port, taxeCentimes: taxe,
    caProduitsCentimes: melange ? null : caProduits, coutCentimes: melange ? null : cout, caSansCoutCentimes: melange ? null : caSansCout,
    produits: [...par.values()].filter((p) => p.quantite > 0).map((p) => (melange && (devisesParProduit.get(p.cle)?.size ?? 0) > 1 ? { ...p, caCentimes: null, coutCentimes: null } : p)),
    commandesDetail,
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

// Même règle pour les lectures de Mes chiffres (§D.9) : `t:<titre>` → clé `p:` de même titre (titre le plus récent de la clé), la plus lourde, puis la plus petite.
export function tableDeFusion(lignes: readonly { cle: string; titre: string; poids: number }[]): Map<string, string> {
  const poids = new Map<string, { titre: string; poids: number }>();
  for (const l of lignes) {
    const p = poids.get(l.cle);
    poids.set(l.cle, { titre: p?.titre ?? l.titre, poids: (p?.poids ?? 0) + l.poids });
  }
  const parTitre = new Map<string, { cle: string; poids: number }>();
  for (const [cle, p] of poids) {
    if (!cle.startsWith('p:')) continue;
    const t = cleProduit({ produitId: null, titre: p.titre });
    const m = parTitre.get(t);
    if (m === undefined || p.poids > m.poids || (p.poids === m.poids && cle < m.cle)) parTitre.set(t, { cle, poids: p.poids });
  }
  const table = new Map<string, string>();
  for (const cle of poids.keys()) {
    const cible = cle.startsWith('t:') ? parTitre.get(cle) : undefined;
    if (cible !== undefined) table.set(cle, cible.cle);
  }
  return table;
}

export interface ProduitMois { mois: string; cle: string; titre: string; quantite: number; caCentimes: number | null; coutCentimes: number | null } // mois = 'AAAA-MM'
export interface ProduitJourLu { jour: string; cle: string; titre: string; quantite: number; caCentimes: number | null; coutCentimes: number | null }
export interface ProduitPeriode {
  cle: string; titre: string; quantite: number;
  caCentimes: number | null; coutCentimes: number | null; // null si un jour du produit a null
  joursAvecVentes: number; premierJour: string; dernierJour: string;
}

// Titre le plus récent de chaque clé (lignes datées par `quand`, AAAA-MM ou AAAA-MM-JJ) : la clé fusionnée prend celui de la clé p:.
function titresRecents<T extends { cle: string; titre: string }>(lignes: readonly T[], quand: (l: T) => string): Map<string, string> {
  const t = new Map<string, { titre: string; quand: string }>();
  for (const l of lignes) {
    const m = t.get(l.cle);
    if (m === undefined || quand(l) > m.quand) t.set(l.cle, { titre: l.titre, quand: quand(l) });
  }
  return new Map([...t].map(([k, v]) => [k, v.titre]));
}

// Mois par clé (regroupement SQL) puis fusion t: → p: : quantités et montants additionnés (null contagieux), titre le plus récent de la clé gardée.
export function fusionnerProduitsMois(lignes: readonly ProduitMois[]): ProduitMois[] {
  const titres = titresRecents(lignes, (l) => l.mois);
  const table = tableDeFusion(lignes.map((l) => ({ cle: l.cle, titre: titres.get(l.cle)!, poids: l.quantite })));
  const par = new Map<string, ProduitMois>();
  for (const l of lignes) {
    const cle = table.get(l.cle) ?? l.cle;
    const k = `${l.mois}|${cle}`;
    const m = par.get(k);
    if (m === undefined) par.set(k, { mois: l.mois, cle, titre: titres.get(cle) ?? l.titre, quantite: l.quantite, caCentimes: l.caCentimes, coutCentimes: l.coutCentimes });
    else par.set(k, { ...m, quantite: m.quantite + l.quantite, caCentimes: somme(m.caCentimes, l.caCentimes), coutCentimes: somme(m.coutCentimes, l.coutCentimes) });
  }
  return [...par.values()].sort((a, b) => (a.mois < b.mois ? -1 : a.mois > b.mois ? 1 : a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0));
}

// Jours lus par clé (lignes de ventes_jours_produits) ⇒ un produit par clé fusionnée sur la période : jours avec ventes distincts, somme > 0 seulement, tri par clé.
export function fusionnerProduitsPeriode(jours: readonly ProduitJourLu[]): ProduitPeriode[] {
  const titres = titresRecents(jours, (l) => l.jour);
  const table = tableDeFusion(jours.map((l) => ({ cle: l.cle, titre: titres.get(l.cle)!, poids: l.quantite })));
  const par = new Map<string, ProduitPeriode & { vus: Set<string> }>();
  for (const l of jours) {
    const cle = table.get(l.cle) ?? l.cle;
    const m = par.get(cle);
    if (m === undefined) {
      par.set(cle, { cle, titre: titres.get(cle) ?? l.titre, quantite: l.quantite, caCentimes: l.caCentimes, coutCentimes: l.coutCentimes, joursAvecVentes: 0, premierJour: l.jour, dernierJour: l.jour, vus: new Set(l.quantite > 0 ? [l.jour] : []) });
      continue;
    }
    m.quantite += l.quantite;
    m.caCentimes = somme(m.caCentimes, l.caCentimes);
    m.coutCentimes = somme(m.coutCentimes, l.coutCentimes);
    if (l.quantite > 0) m.vus.add(l.jour);
    if (l.jour < m.premierJour) m.premierJour = l.jour;
    if (l.jour > m.dernierJour) m.dernierJour = l.jour;
  }
  return [...par.values()].filter((p) => p.quantite > 0).map(({ vus, ...p }) => ({ ...p, joursAvecVentes: vus.size }))
    .sort((a, b) => (a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0));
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

// CRM business (lot L17) : calculs purs sur ce que Shopify rend en direct (panier moyen, cadence, prochaine commande, taux de SAV,
// ventes d'une période) et lecture des paramètres de la liste des clients (segment, tri, filtres) en liste blanche. Aucun appel, aucune
// base : testé par lib/business.spec.ts. Montants calculés en centimes (jamais en flottants additionnés).
import { BORNES_FILTRES, PERIODES_DERNIERE, SEGMENTS, TRIS } from '../../connectors/shopify.ts';
import type { CommandeLegere, FiltresSegment, LigneVendue, PeriodeDerniere, Segment, Tri } from '../../connectors/shopify.ts';

const JOUR_MS = 86_400_000;

// « 245.5 » → 24550 ; forme illisible : null.
export function enCentimes(montant: string): number | null {
  const m = /^(-?)(\d{1,12})(?:\.(\d{1,2})\d*)?$/.exec(montant);
  if (m === null) return null;
  const c = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] === '-' ? -c : c;
}

// Panier moyen en centimes (arrondi) ; aucune commande : null.
export function panierMoyen(totalCentimes: number | null, commandes: number | null): number | null {
  if (totalCentimes === null || commandes === null || !Number.isFinite(commandes) || commandes <= 0) return null;
  return Math.round(totalCentimes / commandes);
}

export interface Ventes {
  commandes: number; // non annulées
  annulees: number;
  total: number | null; // centimes ; null si un montant est illisible ou si deux devises se mêlent
  devise: string | null;
  panier: number | null; // centimes
}

// Somme des commandes non annulées (totalPriceSet) : une commande annulée ne compte ni dans le CA ni dans le panier.
export function ventes(commandes: CommandeLegere[]): Ventes {
  const valides = commandes.filter((c) => c.annuleeLe === null);
  let total: number | null = 0;
  let devise: string | null = null;
  for (const c of valides) {
    const centimes = c.total === null ? null : enCentimes(c.total.montant);
    if (total === null || centimes === null || (devise !== null && c.total!.devise !== devise)) {
      total = null;
      break;
    }
    devise = c.total!.devise;
    total += centimes;
  }
  return { commandes: valides.length, annulees: commandes.length - valides.length, total, devise: total === null ? null : devise, panier: panierMoyen(total, valides.length) };
}

export interface Activite {
  premiere: Date | null;
  derniere: Date | null;
  cadenceJours: number | null; // écart moyen entre deux commandes, en jours (une décimale) ; moins de deux commandes : null
  joursDepuis: number | null; // jours entiers depuis la dernière commande
  prochaine: Date | null; // dernière + cadence : une estimation, jamais une promesse
}

// Cadence et récence sur les commandes non annulées : (dernière − première) ÷ (n − 1).
export function activite(commandes: CommandeLegere[], maintenant: Date): Activite {
  const dates = commandes.filter((c) => c.annuleeLe === null).map((c) => Date.parse(c.creeeLe)).filter((t) => !Number.isNaN(t)).sort((a, b) => a - b);
  if (dates.length === 0) return { premiere: null, derniere: null, cadenceJours: null, joursDepuis: null, prochaine: null };
  const premiere = dates[0]!;
  const derniere = dates[dates.length - 1]!;
  const cadence = dates.length < 2 ? null : (derniere - premiere) / (dates.length - 1) / JOUR_MS;
  return {
    premiere: new Date(premiere),
    derniere: new Date(derniere),
    cadenceJours: cadence === null ? null : Math.round(cadence * 10) / 10,
    joursDepuis: Math.max(0, Math.floor((maintenant.getTime() - derniere) / JOUR_MS)),
    prochaine: cadence === null ? null : new Date(derniere + cadence * JOUR_MS),
  };
}

// Taux de SAV : dossiers ÷ commandes, en pour cent (une décimale) ; aucune commande : null.
export function tauxSav(dossiers: number, commandes: number | null): number | null {
  if (commandes === null || commandes <= 0 || !Number.isFinite(dossiers) || dossiers < 0) return null;
  return Math.round((dossiers / commandes) * 1000) / 10;
}

// ---------- liste des clients : paramètres d'URL en liste blanche ----------

export interface EtatListe {
  segment: Segment;
  tri: Tri;
  inverse: boolean; // true : décroissant
  filtres: FiltresSegment;
  apres: string | null;
}
export const SEGMENT_DEFAUT: Segment = 'acheteurs';
export const TRI_DEFAUT: Tri = 'depense';

type Parametres = Record<string, string | string[] | undefined>;
const un = (v: string | string[] | undefined): string => (typeof v === 'string' ? v : '');
const CURSEUR = /^[A-Za-z0-9+/=_-]{1,600}$/;

function entier(v: string, [min, max]: readonly [number, number]): number | undefined {
  if (!/^\d{1,9}$/.test(v)) return undefined;
  const n = Number(v);
  return n >= min && n <= max ? n : undefined;
}

// Une valeur hors liste est ignorée (valeur par défaut), jamais transmise : seul ce qui sort d'ici atteint requeteSegment.
export function lireEtatListe(p: Parametres): EtatListe {
  const segment = un(p.segment);
  const tri = un(p.tri);
  const derniere = un(p.derniere);
  const filtres: FiltresSegment = {};
  const cmin = entier(un(p.cmin), BORNES_FILTRES.commandesMin);
  const dmin = entier(un(p.dmin), BORNES_FILTRES.depenseMin);
  if (cmin !== undefined) filtres.commandesMin = cmin;
  if (dmin !== undefined) filtres.depenseMin = dmin;
  if (Object.hasOwn(PERIODES_DERNIERE, derniere)) filtres.derniere = derniere as PeriodeDerniere;
  const curseur = un(p.apres);
  return {
    segment: (SEGMENTS as readonly string[]).includes(segment) ? (segment as Segment) : SEGMENT_DEFAUT,
    tri: Object.hasOwn(TRIS, tri) ? (tri as Tri) : TRI_DEFAUT,
    inverse: un(p.sens) !== 'asc',
    filtres,
    apres: CURSEUR.test(curseur) ? curseur : null,
  };
}

// Adresse de la liste pour un état : segment, tri et filtres seulement (jamais un nom, une adresse ni une saisie de recherche).
// Les valeurs par défaut sont omises ; le curseur n'est gardé que s'il est donné.
export function hrefListe(e: EtatListe): string {
  const q = new URLSearchParams();
  if (e.segment !== SEGMENT_DEFAUT) q.set('segment', e.segment);
  if (e.tri !== TRI_DEFAUT) q.set('tri', e.tri);
  if (!e.inverse) q.set('sens', 'asc');
  if (e.filtres.commandesMin !== undefined) q.set('cmin', String(e.filtres.commandesMin));
  if (e.filtres.depenseMin !== undefined) q.set('dmin', String(e.filtres.depenseMin));
  if (e.filtres.derniere !== undefined) q.set('derniere', e.filtres.derniere);
  if (e.apres !== null) q.set('apres', e.apres);
  const s = q.toString();
  return s === '' ? '/clients' : `/clients?${s}`;
}

// ---------- comparaison de deux périodes (lot U2) ----------

// Écart en pour cent, une décimale ; période d'avant nulle ou inconnue : null (jamais « +∞ % » ni un chiffre inventé).
export function ecartPourcent(courant: number | null, precedent: number | null): number | null {
  if (courant === null || precedent === null || !Number.isFinite(courant) || !Number.isFinite(precedent) || precedent <= 0) return null;
  return Math.round(((courant - precedent) / precedent) * 1000) / 10;
}

export type VentesLues = Ventes & { partiel: boolean };
export interface ComparaisonVentes {
  commandes: number; // écart en nombre de commandes
  total: number | null; // pour cent
  panier: number | null; // pour cent
}

// null : comparaison impossible (une période partielle, deux devises, un total illisible). Une somme partielle n'est jamais comparée à une
// somme complète : l'écart serait faux sans que rien ne le dise.
export function comparerVentes(courante: VentesLues, precedente: VentesLues): ComparaisonVentes | null {
  if (courante.partiel || precedente.partiel) return null;
  if (courante.total === null || precedente.total === null || courante.devise !== precedente.devise) return null;
  return { commandes: courante.commandes - precedente.commandes, total: ecartPourcent(courante.total, precedente.total), panier: ecartPourcent(courante.panier, precedente.panier) };
}

// ---------- produits vendus (lignes de commande, lot U2) ----------

export interface ProduitVendu { cle: string; titre: string; quantite: number }

// Quantités par produit (titre, casse et espaces de bordure ignorés), les plus vendus d'abord, puis par titre.
export function produitsVendus(lignes: LigneVendue[]): ProduitVendu[] {
  const par = new Map<string, ProduitVendu>();
  for (const l of lignes) {
    const cle = l.titre.trim().toLowerCase();
    const p = par.get(cle);
    if (p) p.quantite += l.quantite;
    else par.set(cle, { cle, titre: l.titre, quantite: l.quantite });
  }
  return [...par.values()].filter((p) => p.quantite > 0).sort((a, b) => b.quantite - a.quantite || a.titre.localeCompare(b.titre, 'fr'));
}

export interface EvolutionProduit { cle: string; titre: string; courante: number; precedente: number; ecart: number }

// Ce qui monte et ce qui baisse, en unités, entre deux périodes. Un produit absent d'une période y compte 0.
export function evolutionProduits(courants: ProduitVendu[], precedents: ProduitVendu[], limite = 5): { monte: EvolutionProduit[]; baisse: EvolutionProduit[] } {
  const tous = new Map<string, EvolutionProduit>();
  for (const p of precedents) tous.set(p.cle, { cle: p.cle, titre: p.titre, courante: 0, precedente: p.quantite, ecart: 0 });
  for (const p of courants) {
    const e = tous.get(p.cle);
    if (e) e.courante = p.quantite;
    else tous.set(p.cle, { cle: p.cle, titre: p.titre, courante: p.quantite, precedente: 0, ecart: 0 });
  }
  const liste = [...tous.values()].map((e) => ({ ...e, ecart: e.courante - e.precedente })).filter((e) => e.ecart !== 0);
  const ordre = (a: EvolutionProduit, b: EvolutionProduit): number => a.titre.localeCompare(b.titre, 'fr');
  return {
    monte: liste.filter((e) => e.ecart > 0).sort((a, b) => b.ecart - a.ecart || ordre(a, b)).slice(0, limite),
    baisse: liste.filter((e) => e.ecart < 0).sort((a, b) => a.ecart - b.ecart || ordre(a, b)).slice(0, limite),
  };
}

// ---------- adresse « Ouvrir dans Shopify » (lot U2) ----------
// Fonction pure : handle de la boutique (SHOPIFY_STORE_HANDLE) et identifiants numériques seulement. Aucune donnée de cliente dans l'adresse
// (ni nom, ni e-mail) ; un identifiant ou un handle hors forme donne null, jamais une adresse « au mieux ». Chemins de l'administration
// pas encore vérifiés dans un navigateur connecté.
export type CibleShopify =
  | { type: 'commande'; id: string } // identifiant numérique de la commande
  | { type: 'commande_numero'; numero: string } // '#15400'
  | { type: 'cliente'; id: string }
  | { type: 'segment'; id?: string } // identifiant numérique du segment créé dans Shopify ; absent : liste des clientes
  | { type: 'shopify_email' };

const HANDLE = /^[a-z0-9][a-z0-9-]{0,60}$/i;
const ID_NUMERIQUE = /^[1-9]\d{0,19}$/;

export function adresseShopify(handle: string, cible: CibleShopify): string | null {
  if (typeof handle !== 'string' || !HANDLE.test(handle)) return null;
  const base = `https://admin.shopify.com/store/${handle}`;
  switch (cible.type) {
    case 'commande':
      return ID_NUMERIQUE.test(cible.id) ? `${base}/orders/${cible.id}` : null;
    case 'commande_numero': {
      const m = /^#?(\d{1,12})$/.exec(typeof cible.numero === 'string' ? cible.numero.trim() : '');
      return m ? `${base}/orders?query=${m[1]}` : null;
    }
    case 'cliente':
      return ID_NUMERIQUE.test(cible.id) ? `${base}/customers/${cible.id}` : null;
    case 'segment':
      if (cible.id === undefined) return `${base}/customers`;
      return ID_NUMERIQUE.test(cible.id) ? `${base}/customers?segment_id=${cible.id}` : null;
    case 'shopify_email':
      return `${base}/apps/shopify-email`;
    default:
      return null;
  }
}

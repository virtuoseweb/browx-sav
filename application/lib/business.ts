// CRM business (lot L17) : calculs purs sur ce que Shopify rend en direct (panier moyen, cadence, prochaine commande, taux de SAV,
// ventes d'une période) et lecture des paramètres de la liste des clients (segment, tri, filtres) en liste blanche. Aucun appel, aucune
// base : testé par lib/business.spec.ts. Montants calculés en centimes (jamais en flottants additionnés).
import { BORNES_FILTRES, PERIODES_DERNIERE, SEGMENTS, TRIS } from '../../connectors/shopify.ts';
import type { CommandeLegere, FiltresSegment, PeriodeDerniere, Segment, Tri } from '../../connectors/shopify.ts';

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

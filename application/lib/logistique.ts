// Écrans « Stocks » et « Colis revenus » (STOCKS-RETOURS-1202) : paramètres d'adresse, filtres, tris, pastilles, états et pagination, sans base ni
// session (lib/logistique.spec.ts). Les lignes viennent de store/logistique.ts (relevé du passage) ; les listes sont petites (≈ 850 produits,
// ≈ 150 retours sur 90 jours) : filtrées, triées et découpées ici, en mémoire.
import { normaliserSku } from '../../core/sku.ts';
import type { LigneRetourGardee, LotGarde } from '../../store/schema-logistique.ts';
import { CLE_ETAT_RETOUR, ETATS_RETOUR } from './vocabulaire-logistique.ts';
import type { EtatRetour } from './vocabulaire-logistique.ts';

export const SEUIL_STOCK_BAS = 5; // disponible de 1 à 5 : « Bas » ; 0 ou moins : « Rupture »
export const PAR_PAGE_STOCKS = 50;
export const PAR_PAGE_RETOURS = 50;
export const RECHERCHE_MAX = 80;
export const LECTURE_ANCIENNE_MS = 40 * 3_600_000; // aucune tournée le samedi : du vendredi 19 h 35 au dimanche 11 h 05, 39 h 30 sans panne

type Parametres = Record<string, string | string[] | undefined>;
const un = (v: string | string[] | undefined): string => (typeof v === 'string' ? v : Array.isArray(v) ? (v[0] ?? '') : '');
const recherche = (v: string | string[] | undefined): string => [...un(v).normalize('NFC').trim()].slice(0, RECHERCHE_MAX).join('');
const page = (v: string | string[] | undefined): number => (/^\d{1,4}$/.test(un(v)) && Number(un(v)) >= 1 ? Number(un(v)) : 1);
const plier = (t: string): string => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// Découpe une liste déjà triée : la page demandée, bornée à la dernière.
export function decouper<T>(lignes: readonly T[], p: number, par: number): { lignes: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(lignes.length / par));
  const n = Math.min(Math.max(1, p), pages);
  return { lignes: lignes.slice((n - 1) * par, n * par), page: n, pages };
}

const adresse = (chemin: string, q: URLSearchParams): string => (q.toString() === '' ? chemin : `${chemin}?${q.toString()}`);

// --- Stocks ---

export const TRIS_STOCKS = ['disponible', 'code', 'reserve'] as const;
export type TriStocks = (typeof TRIS_STOCKS)[number];
export interface FiltreStocks { recherche: string; ruptures: boolean; tri: TriStocks; page: number }

export function filtreStocks(p: Parametres): FiltreStocks {
  const tri = un(p.tri);
  return {
    recherche: recherche(p.q), ruptures: un(p.ruptures) === 'oui',
    tri: (TRIS_STOCKS as readonly string[]).includes(tri) ? (tri as TriStocks) : 'disponible', page: page(p.page),
  };
}
export const filtreStocksActif = (f: FiltreStocks): boolean => f.recherche !== '' || f.ruptures || f.tri !== 'disponible';

export function adresseStocks(f: FiltreStocks, p = f.page): string {
  const q = new URLSearchParams();
  if (f.recherche !== '') q.set('q', f.recherche);
  if (f.ruptures) q.set('ruptures', 'oui');
  if (f.tri !== 'disponible') q.set('tri', f.tri);
  if (p > 1) q.set('page', String(p));
  return adresse('/stocks', q);
}

// Produit de la boutique relié au code d'entrepôt (NOMS-PRODUITS-SKU-1202) : `produit` absent ou null = code sans variante connue (« non relié à la boutique »).
export interface ProduitDuCode { produitId: number; titre: string; variante: string | null; fiche: boolean }
export interface StockLu { code: string; codeBarre: string | null; disponible: number | null; reserve: number | null; lots: LotGarde[]; produit?: ProduitDuCode | null }
export interface VarianteDuRelevé { sku: string; produitId: number; titreProduit: string; titreVariante: string | null; fiche: boolean }

// Relie chaque code d'entrepôt à sa variante par la clé commune des deux côtés (core/sku.ts : majuscules, sans espace). Aucune devinette : pas de SKU égal, pas de nom.
export function nommerStocks<T extends StockLu>(stocks: readonly T[], variantes: readonly VarianteDuRelevé[]): (T & { produit: ProduitDuCode | null })[] {
  const par = new Map(variantes.map((v) => [v.sku, v]));
  return stocks.map((s) => {
    const cle = normaliserSku(s.code);
    const v = cle === null ? undefined : par.get(cle);
    return { ...s, produit: v === undefined ? null : { produitId: v.produitId, titre: v.titreProduit, variante: v.titreVariante, fiche: v.fiche } };
  });
}

// Fiche du produit dans « Mes chiffres » (clé `p:<id>` de store/ventes-calcul.ts cleProduit) ; la page de chaque produit existe quand il est au catalogue des ventes (`fiche`).
export const adresseFicheProduit = (produitId: number): string => `/business/produits/${encodeURIComponent(`p:${produitId}`)}`;
export type PastilleStock = 'rupture' | 'bas' | 'inconnu' | null;

export function pastilleStock(disponible: number | null): PastilleStock {
  if (disponible === null) return 'inconnu';
  if (disponible <= 0) return 'rupture';
  return disponible <= SEUIL_STOCK_BAS ? 'bas' : null;
}

export const estRupture = (s: Pick<StockLu, 'disponible'>): boolean => pastilleStock(s.disponible) === 'rupture';

// Recherche : chaque mot doit se trouver dans le code, le code-barres ou le nom du produit et de sa variante, sans casse ni accent.
export function correspondStock(s: StockLu, texte: string): boolean {
  const mots = plier(texte).split(/\s+/).filter((m) => m !== '');
  const foin = plier(`${s.code} ${s.codeBarre ?? ''} ${s.produit?.titre ?? ''} ${s.produit?.variante ?? ''}`);
  return mots.every((m) => foin.includes(m));
}

// Tri « disponible » : du plus bas au plus haut (les ruptures d'abord), un disponible inconnu en dernier ; « réservé » : du plus haut ; égalités par code.
export function trierStocks<T extends StockLu>(lignes: readonly T[], tri: TriStocks): T[] {
  const parCode = (a: T, b: T): number => a.code.localeCompare(b.code, 'fr', { numeric: true });
  const nombre = (v: number | null, inconnu: number): number => (v === null ? inconnu : v);
  return [...lignes].sort((a, b) => {
    if (tri === 'code') return parCode(a, b);
    const d = tri === 'disponible' ? nombre(a.disponible, Infinity) - nombre(b.disponible, Infinity) : nombre(b.reserve, -Infinity) - nombre(a.reserve, -Infinity);
    return Number.isNaN(d) || d === 0 ? parCode(a, b) : d;
  });
}

export function stocksAffiches<T extends StockLu>(lignes: readonly T[], f: FiltreStocks): T[] {
  return trierStocks(lignes.filter((s) => (!f.ruptures || estRupture(s)) && (f.recherche === '' || correspondStock(s, f.recherche))), f.tri);
}

// --- Colis revenus ---

export function etatRetour(code: number | null): EtatRetour {
  if (code === 200) return 'annonce';
  if (code === 210) return 'en_route';
  if (code === 215) return 'livre';
  if (code === 300) return 'en_stock';
  return 'autre';
}

export interface FiltreRetours { etat: EtatRetour | null; recherche: string; page: number }

export function filtreRetours(p: Parametres): FiltreRetours {
  const cle = un(p.etat);
  const etat = ETATS_RETOUR.find((e) => CLE_ETAT_RETOUR[e] === cle) ?? null;
  return { etat, recherche: recherche(p.q), page: page(p.page) };
}
export const filtreRetoursActif = (f: FiltreRetours): boolean => f.etat !== null || f.recherche !== '';

export function adresseRetours(f: FiltreRetours, p = f.page): string {
  const q = new URLSearchParams();
  if (f.etat !== null) q.set('etat', CLE_ETAT_RETOUR[f.etat]);
  if (f.recherche !== '') q.set('q', f.recherche);
  if (p > 1) q.set('page', String(p));
  return adresse('/colis-revenus', q);
}

export interface RetourEcran { commande: string; annonceLe: Date; etatCode: number | null; revenuLe: Date | null; lignes: LigneRetourGardee[] }

// Articles revenus et abîmés : somme des lignes ; une quantité illisible rend le total inconnu (null), jamais un total faux.
export function articlesDuRetour(lignes: readonly LigneRetourGardee[]): { revenus: number | null; abimes: number | null } {
  if (lignes.length === 0) return { revenus: null, abimes: null };
  const somme = (v: (l: LigneRetourGardee) => number | null): number | null => lignes.reduce<number | null>((t, l) => (t === null || v(l) === null ? null : t + v(l)!), 0);
  return { revenus: somme((l) => l.quantiteRevenue), abimes: somme((l) => l.quantiteAbimee) };
}

// Détail d'un retour, article par article (RETOUR-DETAIL-1228, #18708 : « 2 articles » à l'écran, trois dans MyFuturLog). Futurlog liste trois articles et n'en compte
// que deux : le troisième porte la quantité 0. Le total reste celui de Futurlog ; l'article non compté est montré, à vérifier, jamais ajouté.
export type SortArticle = 'recu' | 'annonce' | 'pas_compte' | 'inconnu';
export interface ArticleDuRetour { reference: string | null; sort: SortArticle; recus: number; abimes: number }
export function detailDuRetour(r: Pick<RetourEcran, 'lignes' | 'revenuLe' | 'etatCode'>): ArticleDuRetour[] {
  const arrive = r.revenuLe !== null || r.etatCode === 300;
  return r.lignes.map((l) => {
    const recus = l.quantiteRevenue ?? 0;
    const sort: SortArticle = l.quantiteRevenue === null ? 'inconnu' : recus > 0 ? 'recu' : arrive ? 'pas_compte' : 'annonce';
    return { reference: l.codeProduit, sort, recus, abimes: l.quantiteAbimee ?? 0 };
  });
}

// N° de commande cherché : chiffres seuls (« #15400 », « 15400 », « 154 » trouvent #15400).
export function correspondRetour(r: Pick<RetourEcran, 'commande'>, texte: string): boolean {
  const chiffres = texte.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  return chiffres === '' || r.commande.replace(/^#/, '').toUpperCase().includes(chiffres);
}

// Tri : date de retour à l'entrepôt la plus récente d'abord ; les retours pas encore revenus (annoncés) ensuite, par annonce la plus récente.
export function trierRetours<T extends RetourEcran>(lignes: readonly T[]): T[] {
  return [...lignes].sort((a, b) => {
    if (a.revenuLe !== null && b.revenuLe !== null) return b.revenuLe.getTime() - a.revenuLe.getTime() || b.annonceLe.getTime() - a.annonceLe.getTime();
    if (a.revenuLe !== null) return -1;
    if (b.revenuLe !== null) return 1;
    return b.annonceLe.getTime() - a.annonceLe.getTime() || a.commande.localeCompare(b.commande);
  });
}

export function retoursAffiches<T extends RetourEcran>(lignes: readonly T[], f: FiltreRetours): T[] {
  return trierRetours(lignes.filter((r) => (f.etat === null || etatRetour(r.etatCode) === f.etat) && correspondRetour(r, f.recherche)));
}

export function compterParEtat(lignes: readonly Pick<RetourEcran, 'etatCode'>[]): Record<EtatRetour, number> {
  const n: Record<EtatRetour, number> = { annonce: 0, en_route: 0, livre: 0, en_stock: 0, autre: 0 };
  for (const r of lignes) n[etatRetour(r.etatCode)] += 1;
  return n;
}

export const lectureAncienne = (luLe: Date | null, maintenant: Date): boolean => luLe !== null && maintenant.getTime() - luLe.getTime() > LECTURE_ANCIENNE_MS;

// --- Retours sur les fiches (RETOURS-FICHE-1202) : l'état du retour d'une commande se lit depuis la fiche cliente, la commande et la demande ---

// Retour pas encore remis en stock (annoncé, livré à l'entrepôt ou dans un autre état) : « en cours ».
export const retourEnCours = (r: Pick<RetourEcran, 'etatCode'>): boolean => etatRetour(r.etatCode) !== 'en_stock';
export const compterRetoursEnCours = (parCommande: ReadonlyMap<string, readonly Pick<RetourEcran, 'etatCode'>[]>): number => {
  let n = 0;
  for (const liste of parCommande.values()) n += liste.filter(retourEnCours).length;
  return n;
};
// Lien vers « Colis revenus » filtré sur la commande (n° sans « # » : la recherche ne garde que les chiffres et lettres).
export const adresseRetoursDeCommande = (numero: string): string => adresseRetours({ etat: null, recherche: numero.replace(/^\s*#\s*/, '').trim(), page: 1 });

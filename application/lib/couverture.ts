// « Couverture » des stocks : combien de jours le stock de l'entrepôt tient au rythme des ventes des 30 derniers jours, et quoi commander.
// Calcul pur, sans base (lib/couverture.spec.ts). Les lectures viennent de store/couverture.ts, de store/logistique.ts (stock, noms) : lecture seule.
// Fournisseur : `vendor` de la fiche Shopify, gardé au relevé des variantes (fichesGardees) ; la liste « à commander » est regroupée par fournisseur.
import { normaliserSku } from '../../core/sku.ts';

export const JOURS_VENTES = 30; // fenêtre de ventes
export const SEUIL_COUVERTURE_JOURS = 30; // sous ce seuil : « À commander »
export const JOURS_CIBLE = 60; // quantité suggérée pour tenir autant de jours

export type StatutCouverture = 'rupture' | 'commander' | 'ok' | 'inconnu';

export interface StockEntrant { code: string; disponible: number | null }
export interface VarianteEntrante { sku: string; varianteId: number; produitId: number; titreProduit: string; titreVariante: string | null; statut: string | null }

export interface LigneCouverture {
  code: string;
  produit: string; // titre du produit, ou le code quand la boutique ne le connaît pas
  variante: string | null;
  relie: boolean; // le code est une variante de la boutique (sans elle, aucune vente connue)
  disponible: number | null;
  vendus: number;
  moyenneParJour: number;
  couvertureJours: number | null; // null : aucune vente
  statut: StatutCouverture;
  suggere: number; // à commander pour JOURS_CIBLE jours, jamais négatif ; 0 quand le statut est « OK » ou « Inconnu »
}

// Rupture : plus rien à vendre (stock nul ou négatif), même sans vente récente : un stock à 0 ou en dessous n'est jamais « OK » (2026-12-19).
// À commander : moins de 30 jours de stock. Inconnu : stock illisible ou code non relié à la boutique.
export function statutDe(disponible: number | null, vendus: number, relie: boolean): StatutCouverture {
  if (disponible === null || !relie) return 'inconnu';
  if (disponible <= 0) return 'rupture';
  if (vendus > 0 && (disponible * JOURS_VENTES) / vendus < SEUIL_COUVERTURE_JOURS) return 'commander';
  return 'ok';
}

export const suggereDe = (disponible: number | null, vendus: number): number =>
  disponible === null ? 0 : Math.max(0, Math.ceil((vendus * JOURS_CIBLE) / JOURS_VENTES - disponible));

export function calculerCouverture(stocks: readonly StockEntrant[], variantes: readonly VarianteEntrante[], ventesParVariante: ReadonlyMap<number, number>): LigneCouverture[] {
  const parSku = new Map(variantes.map((v) => [v.sku, v]));
  return stocks.map((s): LigneCouverture => {
    const cle = normaliserSku(s.code);
    const v = cle === null ? undefined : parSku.get(cle);
    const relie = v !== undefined;
    const vendus = v === undefined ? 0 : (ventesParVariante.get(v.varianteId) ?? 0);
    const dispo = s.disponible;
    const statut = statutDe(dispo, vendus, relie);
    return {
      code: s.code, produit: v?.titreProduit ?? s.code, variante: v?.titreVariante ?? null, relie, disponible: dispo, vendus,
      moyenneParJour: vendus / JOURS_VENTES,
      couvertureJours: vendus > 0 && dispo !== null ? Math.max(0, (dispo * JOURS_VENTES) / vendus) : null,
      // Une quantité à commander seulement quand le statut le dit : jamais « OK » ou « Inconnu » avec un nombre à commander.
      statut, suggere: statut === 'rupture' || statut === 'commander' ? suggereDe(dispo, vendus) : 0,
    };
  });
}

// « À commander » en tête : ruptures puis couverture croissante, égalités par code. Une rupture sans vente ni quantité suggérée
// (stock à 0, rien ne se vend) reste dans le tableau complet mais pas dans cette liste : rien à y commander.
export function aCommander(lignes: readonly LigneCouverture[]): LigneCouverture[] {
  return lignes.filter((l) => l.statut === 'commander' || (l.statut === 'rupture' && (l.vendus > 0 || l.suggere > 0)))
    .sort((a, b) => (a.couvertureJours ?? 0) - (b.couvertureJours ?? 0) || a.code.localeCompare(b.code, 'fr', { numeric: true }));
}

const plier = (t: string): string => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

export function correspond(l: LigneCouverture, texte: string): boolean {
  const mots = plier(texte).split(/\s+/).filter((m) => m !== '');
  const foin = plier(`${l.code} ${l.produit} ${l.variante ?? ''}`);
  return mots.every((m) => foin.includes(m));
}

export interface FiltreCouverture { recherche: string; statut: StatutCouverture | 'tous' }
const STATUTS_FILTRE: readonly string[] = ['rupture', 'commander', 'ok', 'inconnu'];
const un = (v: string | string[] | undefined): string => (typeof v === 'string' ? v : Array.isArray(v) ? (v[0] ?? '') : '');

export function filtreCouverture(p: Record<string, string | string[] | undefined>): FiltreCouverture {
  const s = un(p.statut);
  return { recherche: [...un(p.q).normalize('NFC').trim()].slice(0, 80).join(''), statut: STATUTS_FILTRE.includes(s) ? (s as StatutCouverture) : 'tous' };
}

// Tableau complet : du plus pressé au moins pressé (rupture, à commander, ok, inconnu), puis par couverture croissante.
const RANG: Record<StatutCouverture, number> = { rupture: 0, commander: 1, ok: 2, inconnu: 3 };
export function lignesAffichees(lignes: readonly LigneCouverture[], f: FiltreCouverture): LigneCouverture[] {
  return lignes.filter((l) => (f.statut === 'tous' || l.statut === f.statut) && (f.recherche === '' || correspond(l, f.recherche)))
    .sort((a, b) => RANG[a.statut] - RANG[b.statut] || (a.couvertureJours ?? Infinity) - (b.couvertureJours ?? Infinity) || a.code.localeCompare(b.code, 'fr', { numeric: true }));
}

export const COUVERTURE = {
  titre: 'Couverture',
  ongletNavigateur: 'Couverture · SAV Brow.X', // un seul nom : titre, onglet de page et onglet du navigateur (2026-12-19)
  intro: 'Combien de jours le stock tient au rythme des ventes, et quoi commander.',
  indisponible: 'Les stocks ne sont pas lisibles pour le moment. Réessayez dans un instant.',
  vide: 'Aucun stock relevé pour le moment.',
  videFiltre: 'Aucun produit ne correspond.',
  aCommanderTitre: 'À commander',
  aCommanderVide: 'Rien à commander : tout tient plus de 30 jours.',
  tableauTitre: 'Tous les produits',
  suggereAide: 'Quantité suggérée pour tenir 60 jours.',
  ventesCourtes: (jours: number): string => (jours <= 0 ? 'Aucune vente lue pour le moment : les moyennes sont à zéro.' : `Les ventes ne couvrent que ${jours} jour${jours > 1 ? 's' : ''} : les moyennes sont sous-estimées.`),
  ventesIllisibles: 'Les ventes ne sont pas lisibles : aucune couverture calculée.',
  sansVente: '—',
  colonnes: { produit: 'Produit', variante: 'Variante', code: 'Code', disponible: 'Disponible', vendus: 'Vendus (30 j)', moyenne: 'Par jour', couverture: 'Couverture', statut: 'Statut', suggere: 'À commander' },
  statuts: { rupture: 'Rupture', commander: 'À commander', ok: 'OK', inconnu: 'Inconnu' } as Record<StatutCouverture, string>,
  filtres: { recherche: 'Chercher', rechercheAide: 'Produit, variante ou code', statut: 'Statut', tous: 'Tous', appliquer: 'Filtrer', effacer: 'Tout afficher' },
  nombre: (n: number): string => (n === 1 ? '1 produit' : `${n.toLocaleString('fr-FR')} produits`),
  exporter: 'Télécharger le tableau',
  jours: (n: number): string => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} j`,
} as const;

export const nombreFr = (n: number | null, decimales = 0): string => (n === null ? '—' : n.toLocaleString('fr-FR', { maximumFractionDigits: decimales, minimumFractionDigits: decimales }));

// Fournisseur de chaque code (fiche Shopify `vendor` gardée au relevé des variantes) ; inconnu : « Fournisseur non renseigné ».
export const SANS_FOURNISSEUR = 'Fournisseur non renseigné';
export function fournisseursParCode(variantes: readonly VarianteEntrante[], fournisseurs: ReadonlyMap<number, string | null>): Map<string, string> {
  const m = new Map<string, string>();
  for (const v of variantes) {
    const f = fournisseurs.get(v.varianteId);
    if (typeof f === 'string' && f.trim() !== '') m.set(normaliserSku(v.sku) ?? v.sku, f.trim());
  }
  return m;
}
export const fournisseurDe = (code: string, parCode: ReadonlyMap<string, string>): string => parCode.get(normaliserSku(code) ?? code) ?? SANS_FOURNISSEUR;

// Liste « à commander » regroupée par fournisseur : groupes triés par nombre de lignes, le groupe sans fournisseur en dernier.
export function parFournisseur(lignes: readonly LigneCouverture[], parCode: ReadonlyMap<string, string>): { fournisseur: string; lignes: LigneCouverture[] }[] {
  const g = new Map<string, LigneCouverture[]>();
  for (const l of lignes) { const f = fournisseurDe(l.code, parCode); g.set(f, [...(g.get(f) ?? []), l]); }
  return [...g.entries()].map(([fournisseur, ls]) => ({ fournisseur, lignes: ls }))
    .sort((a, b) => Number(a.fournisseur === SANS_FOURNISSEUR) - Number(b.fournisseur === SANS_FOURNISSEUR) || b.lignes.length - a.lignes.length || a.fournisseur.localeCompare(b.fournisseur, 'fr'));
}

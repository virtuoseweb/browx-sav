// « Renvoyer des articles » (RENVOI-ARTICLES-1228) : règles pures partagées par le formulaire (components/renvoyer-articles.tsx) et par l'action serveur
// (app/(app)/remboursements/commandes-geste.ts). Articles préremplis, contrôle ligne par ligne, recherche d'un produit. Aucune lecture.
import { RENVOI_QUANTITE_MAX, ligneRenvoiValide } from '../../core/gestes.ts';
import { normaliserSku } from '../../core/sku.ts';
import type { ArticleRenvoi } from './renvoi-etat.ts';
import { RENVOI } from './vocabulaire-renvoi.ts';

// Lignes de la commande lues dans Shopify : une ligne par référence (quantités ajoutées) ; un article sans référence est nommé à part.
export function articlesDeLaCommande(lignes: readonly { sku: string | null; titre: string; variante: string | null; quantite: number }[]): { articles: ArticleRenvoi[]; sansReference: string[] } {
  const par = new Map<string, ArticleRenvoi>();
  const sansReference: string[] = [];
  for (const l of lignes) {
    const sku = normaliserSku(l.sku);
    if (sku === null) { sansReference.push(l.titre); continue; }
    const deja = par.get(sku);
    if (deja === undefined) par.set(sku, { sku, titre: l.titre, variante: l.variante, max: l.quantite });
    else deja.max = (deja.max ?? 0) + l.quantite;
  }
  return { articles: [...par.values()], sansReference };
}

export interface LigneSaisie { sku: string; quantite: string }
export function lignesSaisies(f: FormData): LigneSaisie[] {
  const texte = (v: FormDataEntryValue | undefined): string => (typeof v === 'string' ? v : '');
  const q = f.getAll('quantite');
  return f.getAll('sku').map((s, i) => ({ sku: texte(s), quantite: texte(q[i]).trim() })).filter((l) => l.sku.trim() !== '' || l.quantite !== '');
}

// Une phrase par ligne en défaut. `articles` : ceux de la commande (null : Shopify illisible) ; `connues` : références du relevé des variantes (null : relevé
// absent). Rien de lisible nulle part : la référence passe, le service la vérifiera. `plafonner` : au plus la quantité commandée (le brouillon n'en a pas besoin).
export function erreursDesLignes(lignes: readonly LigneSaisie[], articles: readonly ArticleRenvoi[] | null, connues: ReadonlySet<string> | null, plafonner: boolean): Record<string, string> {
  const e: Record<string, string> = {};
  const vues = new Set<string>();
  for (const l of lignes) {
    const sku = normaliserSku(l.sku);
    const quantite = /^\d{1,3}$/.test(l.quantite) ? Number(l.quantite) : 0;
    const article = articles?.find((a) => a.sku === sku);
    if (sku === null || !ligneRenvoiValide({ sku, quantite: 1 })) e[l.sku] = RENVOI.erreurReference;
    else if (vues.has(sku)) e[l.sku] = RENVOI.erreurDouble;
    else if (article === undefined && (articles !== null || connues !== null) && connues?.has(sku) !== true) e[l.sku] = RENVOI.erreurInconnue(l.sku.trim());
    else if (quantite < 1 || quantite > RENVOI_QUANTITE_MAX) e[l.sku] = RENVOI.erreurQuantite(RENVOI_QUANTITE_MAX);
    else if (plafonner && article?.max != null && quantite > article.max) e[l.sku] = RENVOI.erreurTrop(article.max);
    if (sku !== null) vues.add(sku);
  }
  return e;
}

// Recherche d'un produit du relevé des variantes, par nom ou référence, sans accents ni casse ; produits en vente d'abord.
const plier = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr-FR');
export const PRODUITS_TROUVES_MAX = 12;
export function chercherArticles(variantes: readonly { sku: string; titreProduit: string; titreVariante: string | null; statut: string | null }[], saisie: string): ArticleRenvoi[] {
  const mots = plier(saisie).split(/\s+/).filter(Boolean);
  if (mots.length === 0) return [];
  const actif = (s: string | null) => (s?.toUpperCase() === 'ACTIVE' ? 0 : 1);
  return variantes.filter((v) => { const t = plier(`${v.titreProduit} ${v.titreVariante ?? ''} ${v.sku}`); return mots.every((m) => t.includes(m)); })
    .sort((a, b) => actif(a.statut) - actif(b.statut) || a.titreProduit.localeCompare(b.titreProduit, 'fr') || a.sku.localeCompare(b.sku))
    .slice(0, PRODUITS_TROUVES_MAX).map((v) => ({ sku: v.sku, titre: v.titreProduit, variante: v.titreVariante, max: null }));
}

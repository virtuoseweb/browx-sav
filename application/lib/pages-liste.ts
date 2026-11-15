// Pagination des listes de clientes (lot « Listes »). Fonctions pures et mémoire des curseurs, sans appel : testé par pages-liste.spec.ts.
// Shopify ne pagine qu'au curseur : pour ouvrir la page N, il faut le curseur de la page N, que l'on a vu (mémoire du processus, TTL court),
// que l'URL porte (lien « Suivante »), ou que l'on obtient en avançant page à page (SAUTS_MAX au plus), ou en reculant depuis la fin
// (tri inversé). Au-delà, le saut est dit impossible : jamais une boucle de parcours sans borne. La mémoire ne garde que des curseurs
// opaques : ni nom, ni adresse, ni montant.
import { TAILLE_SEGMENT_MAX } from '../../connectors/shopify.ts';

export const TAILLES_PAGE = [25, 50, 100, 250] as const;
export const TAILLE_PAGE_DEFAUT = 25;
export const SAUTS_MAX = 6; // requêtes de membres (sans fiches) au plus pour atteindre une page dont le curseur est inconnu
export const PAGE_MAX = 100_000;

// Les tailles proposées : celles de la liste qui tiennent dans la limite de lecture (TAILLE_SEGMENT_MAX).
export const taillesPermises = (max: number = TAILLE_SEGMENT_MAX): number[] => TAILLES_PAGE.filter((t) => t <= max);

// Valeur d'URL en liste blanche : une taille hors liste vaut la taille par défaut, jamais une valeur transmise.
export function lireTaille(v: string, max: number = TAILLE_SEGMENT_MAX): number {
  const n = /^\d{1,4}$/.test(v) ? Number(v) : NaN;
  return taillesPermises(max).includes(n) ? n : TAILLE_PAGE_DEFAUT;
}

export function lirePageNumero(v: string): number {
  const n = /^\d{1,6}$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n >= 1 && n <= PAGE_MAX ? n : 1;
}

export const nombrePages = (total: number, taille: number): number => (total <= 0 ? 1 : Math.ceil(total / taille));
// Taille de la dernière page : le reste de total ÷ taille, ou une page pleine quand la division tombe juste.
export const tailleDernierePage = (total: number, taille: number): number => (total <= 0 ? taille : total % taille === 0 ? taille : total % taille);

export interface BoutonsPages { premiere: boolean; precedente: boolean; suivante: boolean; derniere: boolean } // true : utilisable
export function boutonsPages(page: number, pages: number): BoutonsPages {
  return { premiere: page > 1, precedente: page > 1, suivante: page < pages, derniere: page < pages };
}

// ---------- mémoire des curseurs ----------

export interface Memoire {
  noter(cle: string, page: number, curseur: string): void;
  lire(cle: string, page: number): string | undefined;
  plusProche(cle: string, page: number): { page: number; curseur: string | null }; // plus grande page connue ≤ page ; la page 1 vaut null
}

// `curseurs` : page → curseur de DÉBUT de cette page (la page 1 n'en a pas). Entrées bornées (clés et pages par clé), durée de vie courte.
export function creerMemoire(o: { ttlMs?: number; clesMax?: number; pagesMax?: number; horloge?: () => number } = {}): Memoire {
  const ttl = o.ttlMs ?? 10 * 60_000;
  const clesMax = o.clesMax ?? 100;
  const pagesMax = o.pagesMax ?? 400;
  const horloge = o.horloge ?? Date.now;
  const m = new Map<string, { jusqua: number; curseurs: Map<number, string> }>();
  const vivante = (cle: string) => {
    const e = m.get(cle);
    if (e === undefined) return undefined;
    if (e.jusqua <= horloge()) {
      m.delete(cle);
      return undefined;
    }
    return e;
  };
  return {
    noter(cle, page, curseur) {
      if (page < 2 || page > pagesMax) return;
      let e = vivante(cle);
      if (e === undefined) {
        while (m.size >= clesMax) m.delete(m.keys().next().value as string);
        e = { jusqua: horloge() + ttl, curseurs: new Map() };
        m.set(cle, e);
      }
      e.jusqua = horloge() + ttl; // durée glissante : tant que la navigation continue, la mémoire tient
      e.curseurs.set(page, curseur);
    },
    lire: (cle, page) => vivante(cle)?.curseurs.get(page),
    plusProche(cle, page) {
      let meilleur = { page: 1, curseur: null as string | null };
      for (const [p, c] of vivante(cle)?.curseurs ?? []) if (p <= page && p > meilleur.page) meilleur = { page: p, curseur: c };
      return meilleur;
    },
  };
}

// Une mémoire par processus, sur globalThis (Next peut charger ce module dans plusieurs bundles serveur : lecture-directe.ts fait de même).
const g = globalThis as typeof globalThis & { __curseursListes?: Memoire };
export const memoireCurseurs: Memoire = (g.__curseursListes ??= creerMemoire());

// Clé de la mémoire : ce qui change l'ensemble ou l'ordre des pages. Les filtres sont triés par nom : même clé quel que soit leur ordre.
export function cleCurseurs(d: { segment: string; filtres?: object; tri: string; inverse: boolean; taille: number }): string {
  const f = Object.entries(d.filtres ?? {}).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${String(v)}`).join('&');
  return [d.segment, f, d.tri, d.inverse ? 'desc' : 'asc', d.taille].join('|');
}

// ---------- chemin vers une page ----------

export type Chemin =
  | { mode: 'avant'; page: number; curseur: string | null; sauts: number } // lire `page` après `curseur`, après `sauts` pages à franchir pour trouver le curseur
  | { mode: 'arriere'; page: number; sauts: number } // lire `page` dans le tri inversé, après `sauts` pages à franchir depuis la fin
  | { mode: 'impossible'; page: number; curseur: string | null }; // aucune voie dans la borne : on retombe sur la plus proche page connue

// Choisit la voie la moins chère vers `page` quand son curseur n'est ni dans l'URL ni en mémoire. Le total est connu ici.
export function choisirChemin(page: number, pages: number, connue: { page: number; curseur: string | null }, sautsMax: number = SAUTS_MAX): Chemin {
  const p = Math.min(Math.max(1, page), pages);
  if (p === connue.page) return { mode: 'avant', page: p, curseur: connue.curseur, sauts: 0 };
  const avant = p - connue.page;
  const arriere = pages - p;
  if (arriere < avant && arriere <= sautsMax) return { mode: 'arriere', page: p, sauts: arriere };
  if (avant <= sautsMax) return { mode: 'avant', page: p, curseur: connue.curseur, sauts: avant };
  if (arriere <= sautsMax) return { mode: 'arriere', page: p, sauts: arriere };
  return { mode: 'impossible', page: connue.page, curseur: connue.curseur };
}

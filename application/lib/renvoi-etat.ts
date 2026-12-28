// « Renvoyer des articles » (RENVOI-ARTICLES-1228) : formes partagées entre la page, l'action serveur et le formulaire. Sans aucun import : c'est la seule partie
// des règles que le navigateur charge (lib/renvoi.ts lit core/gestes.ts, qui amène les lexiques du routeur).
export interface ArticleRenvoi { sku: string; titre: string | null; variante: string | null; max: number | null } // max : quantité commandée ; null : hors de la commande
export interface CommandeRenvoi {
  numero: string;
  articles: ArticleRenvoi[] | null; // null : Shopify illisible, on saisit les références
  sansReference: string[]; // articles que la boutique vend sans référence : à ajouter dans Shopify
  adresse: string[] | null;
  pointRelais: boolean;
  autreAdresse: boolean; // commande passée avec une autre adresse e-mail : l'adresse n'est pas montrée ici
}
export interface BrouillonAffiche { id: number; etat: 'demande' | 'en_cours' | 'cree' | 'refuse' | 'ambigu'; commande: string; lien: string | null; quand: string; par: string; droit: boolean; lignes: { sku: string; quantite: number }[] }

export type Malgre = 'brouillon' | 'renvoi';
export interface EtatRenvoi {
  statut: 'repos' | 'ok' | 'refus';
  texte: string;
  erreurs: Record<string, string>; // par référence, telle que saisie
  malgre: Malgre | null; // ce qui existe déjà : une case à cocher pour continuer quand même
  lien: string | null; // brouillon déjà créé
  version: number;
}
export const REPOS_RENVOI: EtatRenvoi = { statut: 'repos', texte: '', erreurs: {}, malgre: null, lien: null, version: 0 };

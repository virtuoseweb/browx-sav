// Commandes payées non expédiées (COMMANDES-NON-EXPEDIEES-1219) : lecture Shopify SEULE (document `query`, portée read_orders déjà accordée), appelée par
// jobs/commandes-non-expediees.ts sous son interrupteur (absent = coupé : ni jeton ni requête). AUCUNE donnée de cliente : n° de commande, dates de création et
// d'annulation, deux statuts. Aucune lecture existante ne porte ces statuts (commandesDepuis : n°, date, annulation, total ; lignesDePeriode : lignes) : une
// requête à part, filtrée côté Shopify (payées, non expédiées, ouvertes, créées depuis `jours` jours) donc courte : une page de 100 suffit en temps normal.
// Coût demandé : connexion 2 + 100 × 1 = 102 points par page, sous la limite de 1 000 ; un appel (une page) par passage, 3 pages au plus.
// Seuls `graphql`, `noeuds`, `infoPage`, `respecterReserve` et `horodatageRecherche` viennent de connectors/shopify.ts.
import { ErreurShopify, graphql, horodatageRecherche, infoPage, noeuds, respecterReserve } from './shopify.ts';
import type { ConfigShopify, CoutRequete } from './shopify.ts';

export const COMMANDES_PAR_PAGE_NON_EXPEDIEES = 100;
export const PAGES_MAX_NON_EXPEDIEES = 3;
export const JOURS_LECTURE_NON_EXPEDIEES = 30; // Shopify ne rend que 60 jours sans read_all_orders : la lecture reste loin de cette borne

const REQUETE = `query CommandesNonExpediees($recherche: String!, $apres: String) {
  orders(first: ${COMMANDES_PAR_PAGE_NON_EXPEDIEES}, after: $apres, query: $recherche, sortKey: CREATED_AT) {
    nodes { name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus }
    pageInfo { hasNextPage endCursor }
  }
}`;

export interface CommandeNonExpedieeShopify {
  numero: string;
  creeeLe: Date;
  annuleeLe: Date | null;
  statutPaiement: string | null;
  statutExpedition: string | null;
}

const forme = (): ErreurShopify => new ErreurShopify(200, 'Shopify : réponse illisible (forme inattendue)', 'forme_inattendue');
const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texte = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

// Un n° qui n'est pas « #12345 » (cinq chiffres, la forme des tickets manuels) ou une date illisible : la page est illisible et la lecture échoue.
export function decoderCommandeNonExpediee(brut: unknown): CommandeNonExpedieeShopify {
  if (!estObjet(brut)) throw forme();
  const numero = texte(brut.name);
  const cree = texte(brut.createdAt);
  if (numero === null || !/^#\d{5}$/.test(numero) || cree === null) throw forme();
  const creeeLe = new Date(cree);
  if (Number.isNaN(creeeLe.getTime())) throw forme();
  const annulee = texte(brut.cancelledAt);
  const annuleeLe = annulee === null ? null : new Date(annulee);
  if (annuleeLe !== null && Number.isNaN(annuleeLe.getTime())) throw forme();
  return { numero, creeeLe, annuleeLe, statutPaiement: texte(brut.displayFinancialStatus), statutExpedition: texte(brut.displayFulfillmentStatus) };
}

export const rechercheNonExpediees = (depuis: Date): string =>
  `fulfillment_status:unfulfilled financial_status:paid status:open created_at:>=${horodatageRecherche(depuis)}`;

export interface LectureNonExpediees { commandes: CommandeNonExpedieeShopify[]; complet: boolean; pages: number; coutDemande: number | null }

// Toutes les commandes du filtre, page par page. `complet: false` : borne de pages, de temps ou de réserve atteinte (l'appelant n'écrit alors rien).
export async function lireCommandesNonExpediees(
  config: ConfigShopify, jeton: string, maintenant: Date, o: { jours?: number; pagesMax?: number; continuer?: () => boolean } = {},
): Promise<LectureNonExpediees> {
  const depuis = new Date(maintenant.getTime() - (o.jours ?? JOURS_LECTURE_NON_EXPEDIEES) * 86_400_000);
  const pagesMax = o.pagesMax ?? PAGES_MAX_NON_EXPEDIEES;
  const continuer = o.continuer ?? ((): boolean => true);
  const recherche = rechercheNonExpediees(depuis);
  const commandes: CommandeNonExpedieeShopify[] = [];
  let apres: string | null = null;
  let dernier: CoutRequete | null = null;
  let coutDemande: number | null = null;
  for (let page = 0; ; page++) {
    const data = await graphql(config, jeton, REQUETE, { recherche, apres }, { cout: (c) => { dernier = c; if (page === 0) coutDemande = c.demande; } });
    commandes.push(...noeuds(data.orders).map(decoderCommandeNonExpediee));
    const { suite, curseur } = infoPage(data.orders);
    if (!suite) return { commandes, complet: true, pages: page + 1, coutDemande };
    if (curseur === null) throw forme();
    if (page + 1 >= pagesMax || !continuer() || !(await respecterReserve(dernier, undefined, continuer))) return { commandes, complet: false, pages: page + 1, coutDemande };
    apres = curseur;
  }
}

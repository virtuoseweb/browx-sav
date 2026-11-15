// Boutique Shopify factice pour les tests de l'agrégat des ventes : un faux fetch qui répond comme l'API Admin GraphQL (échange du jeton, capacité du seau,
// commandes mises à jour, commandes d'un jour, lignes au-delà de la dixième) à partir d'une liste de commandes en mémoire. Aucun appel réseau, aucune
// donnée réelle. Pagination propre à la boutique factice (taille réglable) pour pouvoir couper une lecture à la page voulue.
import type { ConfigShopify } from '../connectors/shopify.ts';

export interface LigneFactice { titre: string; quantite: number; restante: number; produit: number | null }
export interface CommandeFactice {
  id: number;
  creeeLe: string;
  misAJourLe?: string; // par défaut : creeeLe
  annuleeLe?: string | null;
  total?: string;
  devise?: string;
  rembourse?: string;
  lignes?: LigneFactice[];
}
export interface BoutiqueFactice {
  commandes: CommandeFactice[];
  portees: string;
  taillePage: number; // commandes mises à jour et commandes d'un jour par page
  maximumSeau: number;
  maintenant: Date; // pour la fenêtre de 60 jours sans read_all_orders
  casseAuAppel?: number; // n° (à partir de 1) de la requête GraphQL qui échoue par une erreur réseau
  appels: { nom: string; variables: Record<string, unknown>; query: string }[];
  config: ConfigShopify;
}

const gid = (t: string, n: number): string => `gid://shopify/${t}/${n}`;
const json = (corps: unknown): Response => new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });

export function boutiqueFactice(commandes: CommandeFactice[] = [], o: { portees?: string; taillePage?: number; maximumSeau?: number; maintenant?: Date } = {}): BoutiqueFactice {
  const b: BoutiqueFactice = {
    commandes, portees: o.portees ?? 'read_orders,read_all_orders', taillePage: o.taillePage ?? 250, maximumSeau: o.maximumSeau ?? 1000, maintenant: o.maintenant ?? new Date(), appels: [],
    config: { handle: 'boutique-fictive', clientId: 'id', clientSecret: 'secret', version: '2026-07' },
  };
  const extensions = { cost: { requestedQueryCost: 10, actualQueryCost: 5, throttleStatus: { maximumAvailable: b.maximumSeau, currentlyAvailable: b.maximumSeau - 5, restoreRate: 50 } } };
  const ligne = (l: LigneFactice) => ({ title: l.titre, quantity: l.quantite, currentQuantity: l.restante, product: l.produit === null ? null : { id: gid('Product', l.produit) } });
  const lignesDe = (c: CommandeFactice): LigneFactice[] => c.lignes ?? [{ titre: 'Gel', quantite: 1, restante: 1, produit: 7 }];
  const page = <T>(liste: T[], apres: unknown, taille: number): { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } => {
    const debut = typeof apres === 'string' ? Number(apres.replace('c', '')) : 0;
    const nodes = liste.slice(debut, debut + taille);
    const suite = debut + taille < liste.length;
    return { nodes, pageInfo: { hasNextPage: suite, endCursor: suite ? `c${debut + taille}` : null } };
  };
  b.config.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).includes('/oauth/access_token')) return json({ access_token: 'jeton-factice', expires_in: 86399, scope: b.portees });
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
    const nom = /^query (\w+)/.exec(query)?.[1] ?? '?';
    b.appels.push({ nom, variables, query });
    if (b.casseAuAppel !== undefined && b.appels.length === b.casseAuAppel) throw new TypeError('réseau coupé');
    // Sans read_all_orders, Shopify OMET en silence (sans erreur) les commandes de plus de 60 jours.
    const visible = (c: CommandeFactice): boolean => b.portees.includes('read_all_orders') || Date.parse(c.creeeLe) >= b.maintenant.getTime() - 60 * 86_400_000;
    const lues = (f: (c: CommandeFactice) => boolean, tri: (c: CommandeFactice) => string): CommandeFactice[] => b.commandes.filter((c) => visible(c) && f(c)).sort((x, y) => Date.parse(tri(x)) - Date.parse(tri(y)) || x.id - y.id);
    if (nom === 'CapaciteDuSeau') return json({ data: { shop: { id: gid('Shop', 1) } }, extensions });
    if (nom === 'CommandesMisesAJour') {
      const depuis = Date.parse(/updated_at:>='?([^'\s]+)'?/.exec(String(variables.recherche))![1]!);
      const p = page(lues((c) => Date.parse(c.misAJourLe ?? c.creeeLe) >= depuis, (c) => c.misAJourLe ?? c.creeeLe), variables.apres, b.taillePage);
      return json({ data: { orders: { ...p, nodes: p.nodes.map((c) => ({ createdAt: c.creeeLe, updatedAt: c.misAJourLe ?? c.creeeLe })) } }, extensions });
    }
    if (nom === 'CommandesDuJour') {
      const m = /created_at:>='?([^'\s]+)'? created_at:<'?([^'\s]+)'?/.exec(String(variables.recherche))!;
      const [debut, fin] = [Date.parse(m[1]!), Date.parse(m[2]!)];
      const p = page(lues((c) => Date.parse(c.creeeLe) >= debut && Date.parse(c.creeeLe) < fin, (c) => c.creeeLe), variables.apres, Math.min(b.taillePage, Number(variables.n)));
      return json({
        data: {
          orders: {
            ...p,
            nodes: p.nodes.map((c) => ({
              id: gid('Order', c.id), createdAt: c.creeeLe, cancelledAt: c.annuleeLe ?? null,
              totalPriceSet: { shopMoney: { amount: c.total ?? '10.00', currencyCode: c.devise ?? 'EUR' } },
              currentTotalPriceSet: { shopMoney: { amount: '0.01', currencyCode: c.devise ?? 'EUR' } },
              totalRefundedSet: { shopMoney: { amount: c.rembourse ?? '0.00' } },
              lineItems: { nodes: lignesDe(c).slice(0, 10).map(ligne), pageInfo: { hasNextPage: lignesDe(c).length > 10 } },
            })),
          },
        },
        extensions,
      });
    }
    if (nom === 'LignesDeCommande') {
      const c = b.commandes.find((x) => gid('Order', x.id) === variables.id)!;
      const p = page(lignesDe(c), variables.apres, 50);
      return json({ data: { order: { lineItems: { ...p, nodes: p.nodes.map(ligne) } } }, extensions });
    }
    throw new Error(`requête inattendue : ${nom}`);
  }) as typeof fetch;
  return b;
}

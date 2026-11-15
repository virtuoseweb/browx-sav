// Boutique Shopify factice pour les tests de l'agrégat des ventes : un faux fetch qui répond comme l'API Admin GraphQL (échange du jeton, capacité du seau,
// commandes mises à jour, commandes d'un jour, lignes au-delà de la dixième, catalogue des variantes, compte des commandes, paniers abandonnés) à partir
// d'une liste de commandes en mémoire. Aucun appel réseau, aucune donnée réelle : clientes fictives (gid://shopify/Customer/9000001…), produits « Gel test … »,
// jamais de nom, d'adresse, d'e-mail ni de téléphone. Pagination propre à la boutique factice (taille réglable) pour couper une lecture à la page voulue.
// boutique26Mois : générateur déterministe (graine fixe, suite linéaire congruentielle) de 26 mois de commandes aux volumes mesurés (§1.2 de la spécification
// « Mes chiffres »), réduits par un diviseur. Sert au lot D, puis au rendu réel et au test de contrat de la vague 2.
import type { ConfigShopify } from '../connectors/shopify.ts';

export interface LigneFactice {
  titre: string; quantite: number; restante: number; produit: number | null;
  variante?: number | null; // par défaut : nulle (variante supprimée)
  montant?: string; // discountedTotalSet de la ligne ; par défaut 1 € par unité initiale
}
export interface CommandeFactice {
  id: number;
  creeeLe: string;
  misAJourLe?: string; // par défaut : creeeLe
  annuleeLe?: string | null;
  total?: string;
  devise?: string;
  rembourse?: string;
  remises?: string; port?: string; taxe?: string; // par défaut 0.00
  taxesIncluses?: boolean; // par défaut vrai
  nom?: string | null; // par défaut `#<id>` (id de 3 à 9 chiffres)
  client?: number | null; // suffixe du gid client ; null : achat sans compte ; par défaut 9000001
  lignes?: LigneFactice[];
}
export interface VarianteFactice {
  variante: number; produit: number; titre: string; statut: string; creeLe: string;
  cout: string | null; devise: string; stock: number | null; suivi: boolean;
}
export interface BoutiqueFactice {
  commandes: CommandeFactice[];
  portees: string;
  taillePage: number; // commandes mises à jour et commandes d'un jour par page
  maximumSeau: number;
  maintenant: Date; // pour la fenêtre de 60 jours sans read_all_orders
  casseAuAppel?: number; // n° (à partir de 1) de la requête GraphQL qui échoue par une erreur réseau
  variantes: VarianteFactice[]; // catalogue (CatalogueVariantes, 50 par page)
  paniers: number; // abandonedCheckoutsCount
  refusePaniers?: boolean; // Shopify refuse la requête (forme de `limit` ou de `query` non acceptée)
  appels: { nom: string; variables: Record<string, unknown>; query: string }[];
  config: ConfigShopify;
}

const gid = (t: string, n: number): string => `gid://shopify/${t}/${n}`;
const json = (corps: unknown): Response => new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });

export function boutiqueFactice(
  commandes: CommandeFactice[] = [],
  o: { portees?: string; taillePage?: number; maximumSeau?: number; maintenant?: Date; variantes?: VarianteFactice[]; paniers?: number } = {},
): BoutiqueFactice {
  const b: BoutiqueFactice = {
    commandes, portees: o.portees ?? 'read_orders,read_all_orders', taillePage: o.taillePage ?? 250, maximumSeau: o.maximumSeau ?? 1000, maintenant: o.maintenant ?? new Date(), appels: [],
    variantes: o.variantes ?? [], paniers: o.paniers ?? 0,
    config: { handle: 'boutique-fictive', clientId: 'id', clientSecret: 'secret', version: '2026-07' },
  };
  const extensions = { cost: { requestedQueryCost: 10, actualQueryCost: 5, throttleStatus: { maximumAvailable: b.maximumSeau, currentlyAvailable: b.maximumSeau - 5, restoreRate: 50 } } };
  const ligne = (l: LigneFactice) => ({
    title: l.titre, quantity: l.quantite, currentQuantity: l.restante, product: l.produit === null ? null : { id: gid('Product', l.produit) },
    variant: l.variante === undefined || l.variante === null ? null : { id: gid('ProductVariant', l.variante) },
    discountedTotalSet: { shopMoney: { amount: l.montant ?? l.quantite.toFixed(2) } },
  });
  const argent = (amount: string) => ({ shopMoney: { amount } });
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
              id: gid('Order', c.id), name: c.nom === undefined ? `#${c.id}` : c.nom, createdAt: c.creeeLe, cancelledAt: c.annuleeLe ?? null, taxesIncluded: c.taxesIncluses ?? true,
              customer: c.client === null ? null : { id: gid('Customer', c.client ?? 9_000_001) },
              totalDiscountsSet: argent(c.remises ?? '0.00'), totalShippingPriceSet: argent(c.port ?? '0.00'), totalTaxSet: argent(c.taxe ?? '0.00'),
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
    if (nom === 'CatalogueVariantes') {
      const p = page(b.variantes, variables.apres, 50);
      return json({
        data: {
          productVariants: {
            ...p,
            nodes: p.nodes.map((v) => ({
              id: gid('ProductVariant', v.variante), inventoryQuantity: v.stock,
              product: { id: gid('Product', v.produit), title: v.titre, status: v.statut, createdAt: v.creeLe },
              inventoryItem: { tracked: v.suivi, unitCost: v.cout === null ? null : { amount: v.cout, currencyCode: v.devise } },
            })),
          },
        },
        extensions,
      });
    }
    if (nom === 'CommandesCompte') {
      // ordersCount : annulées comprises, mêmes bornes que CommandesDuJour.
      const m = /created_at:>='?([^'\s]+)'? created_at:<'?([^'\s]+)'?/.exec(String(variables.recherche))!;
      const [debut, fin] = [Date.parse(m[1]!), Date.parse(m[2]!)];
      return json({ data: { ordersCount: { count: lues((c) => Date.parse(c.creeeLe) >= debut && Date.parse(c.creeeLe) < fin, (c) => c.creeeLe).length, precision: 'EXACT' } }, extensions });
    }
    if (nom === 'PaniersAbandonnes') {
      if (b.refusePaniers) return json({ errors: [{ message: 'Field abandonedCheckoutsCount doesn\'t accept argument limit' }] });
      return json({ data: { abandonedCheckoutsCount: { count: b.paniers, precision: 'EXACT' } }, extensions });
    }
    throw new Error(`requête inattendue : ${nom}`);
  }) as typeof fetch;
  return b;
}

// ---------- 26 mois de commandes synthétiques (§D.11) ----------

// Commandes par mois mesurées le 2026-11-15 (§1.2 de la spécification « Mes chiffres » ; 2026-11 : au 15).
export const VOLUMES_MESURES: Readonly<Record<string, number>> = {
  '2024-10': 10, '2024-11': 112, '2024-12': 68, '2025-01': 133, '2025-02': 183, '2025-03': 248, '2025-04': 233, '2025-05': 180, '2025-06': 228,
  '2025-07': 222, '2025-08': 294, '2025-09': 362, '2025-10': 514, '2025-11': 617, '2025-12': 606, '2026-01': 1046, '2026-02': 924, '2026-03': 1267,
  '2026-04': 654, '2026-05': 950, '2026-06': 1342, '2026-07': 1292, '2026-08': 1286, '2026-09': 1628, '2026-10': 1611, '2026-11': 876,
};
export const PREMIER_JOUR_FACTICE = '2024-10-22';
export const CLIENT_FACTICE_MIN = 9_000_001;
export const PRODUITS_FACTICES = 40;
export const JOUR_DEUX_DEVISES = '2025-06-02'; // un jour où une commande arrive en dollars : total du jour nul (deux devises)

// Suite linéaire congruentielle (constantes de Numerical Recipes) : même graine, mêmes commandes.
export function aleatoire(graine: number): () => number {
  let x = graine >>> 0;
  return () => {
    x = (Math.imul(x, 1_664_525) + 1_013_904_223) >>> 0;
    return x / 4_294_967_296;
  };
}

const jourMois = (mois: string): string[] => {
  const [a, m] = mois.split('-').map(Number) as [number, number];
  const n = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${mois}-${String(i + 1).padStart(2, '0')}`);
};
const euros = (centimes: number): string => (centimes / 100).toFixed(2);

export interface Boutique26Mois { commandes: CommandeFactice[]; variantes: VarianteFactice[]; clientes: number[] }

// 26 mois de commandes de PREMIER_JOUR_FACTICE à `maintenant` (exclu), volumes de VOLUMES_MESURES divisés par `diviseur` (au moins une commande par mois).
// 40 produits « Gel test N », 3 variantes chacun (120, toutes avec un coût d'achat en euros) ; 20 % de réachat, 5 % sans compte ; 2 % d'annulées ;
// 3 % de remboursements tardifs (une unité retirée, mise à jour 40 jours après) ; une commande sur 150 de 12 lignes (lecture des lignes en supplément) ;
// une commande en dollars le JOUR_DEUX_DEVISES ; prix TTC, taxes incluses (20 %), port 4,90 € sous 60 €, remise de 10 % une fois sur 8.
export function boutique26Mois(graine: number, maintenant: Date, o: { diviseur?: number } = {}): Boutique26Mois {
  const diviseur = o.diviseur ?? 1;
  const r = aleatoire(graine);
  const variantes: VarianteFactice[] = [];
  for (let p = 1; p <= PRODUITS_FACTICES; p++) {
    for (let v = 1; v <= 3; v++) {
      variantes.push({
        variante: p * 10 + v, produit: p, titre: `Gel test ${p}`, statut: p % 13 === 0 ? 'ARCHIVED' : 'ACTIVE', creeLe: `2024-${String(1 + (p % 9)).padStart(2, '0')}-01T09:00:00Z`,
        cout: euros(150 + p * 20 + v * 5), devise: 'EUR', stock: p % 7 === 0 ? null : 5 + ((p * 7 + v) % 60), suivi: p % 7 !== 0,
      });
    }
  }
  const prix = (variante: number): number => 900 + Math.floor(variante / 10) * 60 + (variante % 10) * 30; // centimes TTC unitaires
  const clientes: number[] = [];
  const commandes: CommandeFactice[] = [];
  let id = 100_000;
  for (const [mois, volume] of Object.entries(VOLUMES_MESURES)) {
    const jours = jourMois(mois).filter((j) => j >= PREMIER_JOUR_FACTICE && Date.parse(`${j}T00:00:00Z`) < maintenant.getTime());
    if (jours.length === 0) continue;
    const n = Math.max(1, Math.round(volume / diviseur));
    for (let k = 0; k < n; k++) {
      const jour = jours[Math.floor(r() * jours.length)]!;
      const heure = 7 + Math.floor(r() * 15);
      const minute = Math.floor(r() * 60);
      const creeeLe = `${jour}T${String(heure).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`;
      if (Date.parse(creeeLe) >= maintenant.getTime()) continue;
      id += 1;
      const tirage = r();
      let client: number | null;
      if (tirage < 0.05) client = null;
      else if (tirage < 0.25 && clientes.length > 0) client = clientes[Math.floor(r() * clientes.length)]!;
      else {
        client = CLIENT_FACTICE_MIN + clientes.length;
        clientes.push(client);
      }
      const nbLignes = id % 150 === 0 ? 12 : 1 + Math.floor(r() * 3);
      const lignes: LigneFactice[] = [];
      let brut = 0;
      for (let l = 0; l < nbLignes; l++) {
        const p = nbLignes === 12 ? 1 + ((l * 3 + id) % PRODUITS_FACTICES) : 1 + Math.floor(r() * PRODUITS_FACTICES);
        const variante = p * 10 + 1 + Math.floor(r() * 3);
        const quantite = 1 + Math.floor(r() * 3);
        const montant = prix(variante) * quantite;
        brut += montant;
        lignes.push({ titre: `Gel test ${p}`, quantite, restante: quantite, produit: p, variante, montant: euros(montant) });
      }
      const remise = id % 8 === 0 ? Math.round(brut * 0.1) : 0;
      const port = brut - remise < 6000 ? 490 : 0;
      const total = brut - remise + port;
      const c: CommandeFactice = {
        id, creeeLe, total: euros(total), devise: jour === JOUR_DEUX_DEVISES && k % 2 === 0 ? 'USD' : 'EUR', rembourse: '0.00', remises: euros(remise), port: euros(port),
        taxe: euros(Math.round((total * 20) / 120)), taxesIncluses: true, nom: `#${id}`, client, lignes,
      };
      if (r() < 0.02) c.annuleeLe = `${jour}T23:00:00Z`;
      else if (r() < 0.03) {
        const l0 = lignes[0]!;
        l0.restante = l0.quantite - 1;
        c.rembourse = euros(Math.round(Number(l0.montant) * 100 / l0.quantite));
        c.misAJourLe = new Date(Math.min(Date.parse(creeeLe) + 40 * 86_400_000, maintenant.getTime() - 60_000)).toISOString();
      }
      commandes.push(c);
    }
  }
  commandes.sort((a, b) => Date.parse(a.creeeLe) - Date.parse(b.creeeLe) || a.id - b.id);
  return { commandes, variantes, clientes };
}

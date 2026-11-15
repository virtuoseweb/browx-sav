// Relevé du catalogue des variantes (Mes chiffres, §D.6) : coût d'achat d'aujourd'hui, stock, date de création des produits. Appelé par jobs/ventes.ts et
// jobs/ventes-histo.ts avant le calcul des jours (le coût des lignes en dépend), jamais plus d'une fois par 24 h sauf `forcer`. Lecture Shopify seule
// (documents `query`, connectors/shopify.ts) ; aucune donnée de cliente. Les deux tables sont remplacées en UNE transaction, avec le curseur `ventes:catalogue`.
// Un catalogue illisible, incomplet ou vide ne remplace rien et ne fait pas échouer l'appelant : le journal le dit, les coûts restent ceux du dernier relevé
// (ou inconnus : les lignes ont alors un coût nul, jamais 0).
import { lireVariantesCatalogue } from '../connectors/shopify.ts';
import type { ConfigShopify } from '../connectors/shopify.ts';
import { erreurCourte } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { curseurs } from '../store/schema.ts';
import { catalogueProduits, catalogueVariantes } from '../store/schema-ventes.ts';
import { CLE_CATALOGUE, lireCurseurVentes } from '../store/ventes.ts';
import { sql } from 'drizzle-orm';

export const CATALOGUE_FRAICHEUR_MS = 24 * 60 * 60_000;
export const PAGES_MAX_CATALOGUE = 40; // 2 000 variantes ; la boutique en a 250 (mesuré le 2026-11-15)

export interface RafraichissementCatalogue { lu: boolean; variantes: number; sansCout: number }

async function compter(db: Pick<Db, 'select'>): Promise<{ variantes: number; sansCout: number }> {
  const [l] = await db.select({
    variantes: sql<number>`count(*)::int`, sansCout: sql<number>`count(*) filter (where ${catalogueVariantes.coutCentimes} is null)::int`,
  }).from(catalogueVariantes);
  return { variantes: l?.variantes ?? 0, sansCout: l?.sansCout ?? 0 };
}

export async function rafraichirCatalogue(o: {
  db: Db; config: ConfigShopify; jeton: string; maintenant: Date; signal?: AbortSignal; forcer?: boolean; journal?: (ligne: string) => void;
}): Promise<RafraichissementCatalogue> {
  const journal = o.journal ?? ((l: string) => console.log(l));
  const dernier = await lireCurseurVentes(o.db, CLE_CATALOGUE);
  if (!o.forcer && dernier !== null && o.maintenant.getTime() - dernier.getTime() < CATALOGUE_FRAICHEUR_MS) return { lu: false, ...(await compter(o.db)) };
  let lecture: Awaited<ReturnType<typeof lireVariantesCatalogue>>;
  try {
    if (o.signal?.aborted) throw new Error('lecture coupée');
    lecture = await lireVariantesCatalogue(o.config, o.jeton, { pagesMax: PAGES_MAX_CATALOGUE, continuer: () => !o.signal?.aborted });
  } catch (e) {
    journal(`catalogue : lecture impossible (${erreurCourte(e)}), le dernier relevé est gardé`);
    return { lu: false, ...(await compter(o.db)) };
  }
  if (!lecture.complet || lecture.variantes.length === 0) {
    journal(`catalogue : ${lecture.complet ? 'vide' : 'incomplet'}, le dernier relevé est gardé`);
    return { lu: false, ...(await compter(o.db)) };
  }
  const produits = new Map<number, typeof catalogueProduits.$inferInsert>();
  for (const v of lecture.variantes) {
    if (!produits.has(v.produitId)) produits.set(v.produitId, { produitId: v.produitId, titre: v.titreProduit, statut: v.statut, creeLe: v.creeLe, luLe: o.maintenant });
  }
  const iso = o.maintenant.toISOString();
  await o.db.transaction(async (tx) => {
    await tx.delete(catalogueVariantes);
    await tx.delete(catalogueProduits);
    await tx.insert(catalogueProduits).values([...produits.values()]);
    const uniques = new Map(lecture.variantes.map((v) => [v.varianteId, v]));
    await tx.insert(catalogueVariantes).values([...uniques.values()].map((v) => ({
      varianteId: v.varianteId, produitId: v.produitId, coutCentimes: v.coutCentimes, coutDevise: v.coutDevise, stock: v.stock, stockSuivi: v.stockSuivi, luLe: o.maintenant,
    })));
    await tx.insert(curseurs).values({ cle: CLE_CATALOGUE, valeur: iso }).onConflictDoUpdate({ target: curseurs.cle, set: { valeur: iso, majLe: sql`now()` } });
  });
  const n = await compter(o.db);
  journal(`catalogue : ${n.variantes} variantes relevées, ${n.sansCout} sans coût d'achat`);
  return { lu: true, ...n };
}

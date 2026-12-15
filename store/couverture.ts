// Lecture des ventes pour la page « Couverture » (application/app/(app)/stocks/couverture) : quantités vendues par variante sur les N derniers jours
// civils (Europe/Paris, aujourd'hui compris). Lecture seule. Les commandes annulées ne sont pas dans ces tables (store/schema-ventes.ts).
// Aucune donnée de cliente : seulement variante_id et quantités.
import { and, gt, sql, sum } from 'drizzle-orm';
import type { Db } from './db.ts';
import { variantesShopify } from './schema-logistique.ts';
import { ventesCommandes, ventesCommandesLignes, ventesJours } from './schema-ventes.ts';

export interface VentesParVariante {
  parVariante: Map<number, number>;
  jourLePlusAncien: string | null; // plus ancien jour dont le détail des commandes est gardé dans la fenêtre (AAAA-MM-JJ) ; null : aucun
  joursCouverts: number; // de ce jour à aujourd'hui, compris (≤ jours) : sous `jours`, l'historique des ventes est plus court que la fenêtre
}

export async function ventesParVariante(db: Pick<Db, 'select'>, jours: number): Promise<VentesParVariante> {
  if (!Number.isInteger(jours) || jours < 1 || jours > 366) throw new Error('jours_invalide');
  const aujourdhui = sql<string>`(now() at time zone 'Europe/Paris')::date`;
  const depuis = sql`${aujourdhui} - (${jours - 1})::int`;
  const lignes = await db.select({ varianteId: ventesCommandesLignes.varianteId, quantite: sum(ventesCommandesLignes.quantite).mapWith(Number) })
    .from(ventesCommandesLignes)
    .innerJoin(ventesCommandes, sql`${ventesCommandes.id} = ${ventesCommandesLignes.commandeRef}`)
    .where(and(sql`${ventesCommandes.jour} >= ${depuis}`, gt(ventesCommandesLignes.quantite, 0), sql`${ventesCommandesLignes.varianteId} is not null`))
    .groupBy(ventesCommandesLignes.varianteId);
  const [bornes] = await db.select({ plusAncien: sql<string | null>`min(${ventesJours.jour})::text`, aujourdhui: sql<string>`${aujourdhui}::text` })
    .from(ventesJours).where(and(sql`${ventesJours.jour} >= ${depuis}`, sql`${ventesJours.detailLe} is not null`));
  const parVariante = new Map<number, number>();
  for (const l of lignes) if (l.varianteId !== null) parVariante.set(l.varianteId, l.quantite);
  const plusAncien = bornes?.plusAncien ?? null;
  const jc = plusAncien === null || bornes === undefined ? 0 : Math.round((Date.parse(bornes.aujourdhui) - Date.parse(plusAncien)) / 86_400_000) + 1;
  return { parVariante, jourLePlusAncien: plusAncien, joursCouverts: Math.min(jours, jc) };
}

// Variantes de la boutique avec leur identifiant (store/logistique.ts variantesGardees ne le rend pas) : relie un SKU d'entrepôt aux ventes par variante.
export async function variantesAvecId(db: Pick<Db, 'select'>) {
  return db.select({
    sku: variantesShopify.sku, varianteId: variantesShopify.varianteId, produitId: variantesShopify.produitId, titreProduit: variantesShopify.titreProduit,
    titreVariante: variantesShopify.titreVariante, statut: variantesShopify.statut,
  }).from(variantesShopify);
}

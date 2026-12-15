// Lectures de « Par mois » (base seulement, jamais Shopify) : couverture, jours des 13 derniers mois, commandes d'un mois pour le rapport de TVA.
import { and, asc, eq, gte, isNotNull, lte, sql } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { ventesCommandes, ventesJours } from '../../store/schema-ventes.ts';
import { lireCouverture, lireJours } from '../../store/ventes.ts';
import type { Couverture } from '../../store/ventes.ts';
import { dernierJourDe } from './chiffres-donnees.ts';
import { lignesParMois, premierMoisAffiche } from './chiffres-mois.ts';
import type { CommandeTva, LigneMois } from './chiffres-mois.ts';
import { plageDuMois } from './chiffres-ventes.ts';
import type { JourHisto } from './chiffres-ventes.ts';

type Lecteur = Pick<Db, 'select'>;

export type BaseMois = { etat: 'vide'; couverture: Couverture } | { etat: 'ok'; couverture: Couverture; dernierJour: string; jours: JourHisto[]; lignes: LigneMois[] };

export async function chargerMois(db: Lecteur, maintenant: Date): Promise<BaseMois> {
  const couverture = await lireCouverture(db, maintenant);
  const d = dernierJourDe(couverture.majLe);
  if (d === null || couverture.premierJour === null) return { etat: 'vide', couverture };
  const de = `${premierMoisAffiche(d)}-01`;
  const jours = await lireJours(db, de, d);
  return { etat: 'ok', couverture, dernierJour: d, jours, lignes: lignesParMois(jours, d, maintenant) };
}

// Commandes non annulées d'un mois (jours dont le détail est écrit) : montants, jour, devise, drapeau de taxes. Aucun identifiant, aucune clé de cliente.
export async function lireCommandesTva(db: Lecteur, mois: string, dernierJour: string): Promise<CommandeTva[]> {
  const p = plageDuMois(mois);
  const a = dernierJour < p.a ? dernierJour : p.a;
  const c = ventesCommandes;
  const lus = await db.select({
    jour: c.jour, totalCentimes: c.totalCentimes, taxeCentimes: c.taxeCentimes, rembourseCentimes: c.rembourseCentimes, devise: c.devise, taxesIncluses: c.taxesIncluses,
    // colonnes de la migration 0090 lues sans être nommées : la requête marche avant comme après la migration
    pays: sql<string | null>`to_jsonb(${c}) ->> 'pays'`, taxes: sql<unknown>`to_jsonb(${c}) -> 'taxes'`,
  }).from(c).innerJoin(ventesJours, eq(ventesJours.jour, c.jour))
    .where(and(gte(c.jour, p.de), lte(c.jour, a), isNotNull(ventesJours.calculeLe), isNotNull(ventesJours.detailLe)))
    .orderBy(asc(c.creeLe), asc(c.id));
  return lus;
}

export function joursAvecDetail(jours: readonly JourHisto[], mois: string): number {
  const p = plageDuMois(mois);
  return jours.filter((j) => j.jour >= p.de && j.jour <= p.a && j.detail).length;
}

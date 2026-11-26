// Lectures et écritures de la mesure du rejeu par fil entier (lot R3, store/schema-mesure.ts, migration 0068), par la seule phase de comparaison
// (scripts/rapport-rejeu-fil.ts). Ni le passage, ni l'ombre, ni un envoi, ni le disjoncteur ne l'importent (jobs/ombre-isolement.test.ts).
// Codes, compteurs et identifiants seulement.
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Db } from './db.ts';
import { parametres } from './schema.ts';
import { simulations } from './schema-simulations.ts';
import { modelesAppris, redactions } from './schema-redaction.ts';
import { executionsMesure, verdictsFil } from './schema-mesure.ts';
import type { EtapeMesuree } from './schema-mesure.ts';

export interface NouvelleExecution { mode: 'rejeu' | 'banc'; etiquette: string; versionOmbre: string | null; versionJuge: string; versionComparateur: string }
export async function ouvrirExecution(db: Pick<Db, 'insert'>, e: NouvelleExecution): Promise<number> {
  const [l] = await db.insert(executionsMesure).values(e).returning({ id: executionsMesure.id });
  return l!.id;
}

export interface ClotureExecution { statut: 'reussi' | 'echec'; coutUsd: number; comptes: Record<string, number> }
export async function cloreExecution(db: Pick<Db, 'update'>, id: number, c: ClotureExecution): Promise<void> {
  await db.update(executionsMesure).set({ statut: c.statut, fin: new Date(), coutUsd: c.coutUsd.toFixed(6), comptes: c.comptes }).where(eq(executionsMesure.id, id));
}

export interface NouveauVerdictFil {
  executionId: number;
  filId: string;
  echantillon: 'mesure' | 'controle';
  etapes: EtapeMesuree[];
  etapeRupture: number | null;
  causeRupture: string | null;
  verdict: string;
  verdictControle: string | null;
  accordControle: boolean | null;
  flux: string | null;
  coutUsd: number;
}
export async function ecrireVerdictFil(db: Pick<Db, 'insert'>, v: NouveauVerdictFil): Promise<void> {
  await db.insert(verdictsFil).values({ ...v, nbEtapes: v.etapes.length, coutUsd: v.coutUsd.toFixed(6) });
}

// Colonnes de la migration 0068 sur les simulations lues (faits masqués, exclusion dure).
export interface ExtraSimulation { faitsMasques: string[] | null; exclusionDure: string | null }
export async function extrasSimulations(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<Map<number, ExtraSimulation>> {
  if (ids.length === 0) return new Map();
  const lignes = await db.select({ id: simulations.id, faitsMasques: simulations.faitsMasques, exclusionDure: simulations.exclusionDure })
    .from(simulations).where(inArray(simulations.id, [...ids]));
  return new Map(lignes.map((l) => [l.id, { faitsMasques: l.faitsMasques, exclusionDure: l.exclusionDure }]));
}

// Gabarit d'un modèle appris (A<n>) : texte à variables, sans valeur (contrainte modeles_appris_gabarit) ; null s'il n'existe pas.
export async function gabaritAppris(db: Pick<Db, 'select'>, id: number): Promise<string | null> {
  const [l] = await db.select({ gabarit: modelesAppris.gabarit }).from(modelesAppris).where(eq(modelesAppris.id, id)).limit(1);
  return l?.gabarit ?? null;
}

// MESURE-TEXTE-ECRIT (2026-11-26) : texte que la voie C a écrit POUR cette simulation (clé fil, rang, version de l'ombre), rattaché au modèle servi. Au
// plafond de modèles par sujet (`renforcer_plafond`), la rédaction acceptée est rattachée au modèle le plus proche : juger le texte de ce voisin mesurait
// une réponse que le service n'a pas écrite (rejeu ref19 : 68 étapes, texte écrit différent du modèle). null : aucune rédaction gardée (modèle choisi par
// le moteur, rédaction refusée) ; l'appelant lit alors le texte du modèle.
export async function gabaritEcrit(db: Pick<Db, 'select'>, simulationId: number, modeleId: number): Promise<string | null> {
  const [l] = await db.select({ gabarit: redactions.gabarit }).from(simulations)
    .innerJoin(redactions, and(eq(redactions.filId, simulations.filId), eq(redactions.rang, simulations.rang), eq(redactions.versionOmbre, simulations.versionOmbre)))
    .where(and(eq(simulations.id, simulationId), eq(redactions.modeleApprisId, modeleId), isNotNull(redactions.gabarit))).limit(1);
  return l?.gabarit ?? null;
}

// Marque positive d'une base jetable (jobs/ombre-humain.ts REJEU_COMPLET_MARQUE, posée à la main) : `oui` seulement.
export async function marqueePourRejeu(db: Pick<Db, 'select'>, cle: string): Promise<boolean> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, cle)).limit(1);
  return l?.valeur === 'oui';
}

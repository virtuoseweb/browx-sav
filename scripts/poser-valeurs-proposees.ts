// Chargement des valeurs proposées (H12 a, lot V, conception §8) : lit store/valeurs-proposees.json et pose chaque valeur avec origine « service »,
// relue nulle (rien d'utilisable avant la première relecture réussie). Idempotent : une clé présente n'est jamais écrasée (l'équipe a pu la corriger),
// une clé retirée par l'équipe n'est jamais recréée. Aucun réseau. Exécution sur la base réelle : accord de Simon, après la migration 0051
// (suite MIGRER-0051-AVANT, docs/exploitation.md).
// Usage : node --env-file=.env scripts/poser-valeurs-proposees.ts
import { readFileSync } from 'node:fs';
import { erreurCourte, exigerTables, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { poserValeurProposee, RefusValeurProposee } from '../store/valeurs.ts';

export interface Proposition { cle: string; valeur: unknown; confiance: 'sur' | 'probable'; sources: unknown[] }
export const FICHIER_PROPOSITIONS = new URL('../store/valeurs-proposees.json', import.meta.url);
export const lirePropositions = (f: URL = FICHIER_PROPOSITIONS): Proposition[] => (JSON.parse(readFileSync(f, 'utf8')) as { valeurs: Proposition[] }).valeurs;

export async function poserTout(db: Db, propositions: readonly Proposition[], dossier?: URL): Promise<Record<'posee' | 'existe' | 'retiree' | 'refusee', number>> {
  const bilan = { posee: 0, existe: 0, retiree: 0, refusee: 0 };
  for (const p of propositions) {
    try {
      bilan[await poserValeurProposee(db, p, dossier)] += 1;
    } catch (e) {
      if (!(e instanceof RefusValeurProposee)) throw e;
      console.error(`${p.cle} : refusée (${e.code}${e.detail === null ? '' : ` ${e.detail}`})`);
      bilan.refusee += 1;
    }
  }
  return bilan;
}

export async function main(env: Record<string, string | undefined> = process.env): Promise<number> {
  if (!env.DATABASE_URL?.trim()) throw new Error('variables manquantes : DATABASE_URL');
  const base = ouvrir(env.DATABASE_URL);
  try {
    await exigerTables(base.sql as unknown as Parameters<typeof exigerTables>[0], ['valeurs_proposees', 'journal_reglages']);
    const b = await poserTout(base.db, lirePropositions());
    console.log(`${b.posee} posées, ${b.existe} déjà présentes, ${b.retiree} retirées par l'équipe (non recréées), ${b.refusee} refusées`);
    return b.refusee === 0 ? 0 : 1;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main().then((code) => { process.exitCode = code; }, (e: unknown) => {
    const notre = e instanceof Error && /^(variables manquantes|tables absentes)/.test(e.message);
    console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
    process.exitCode = 1;
  });
}

// Lecture des valeurs proposées (H12 a, lot V) : lignes de valeurs_proposees, et la carte des seules valeurs du texte utilisables (core/valeurs.ts
// valeurUtilisable). Module de lecture seul, sans import de store/modeles.ts (store/modeles.ts l'importe pour validerTexteEnVigueur). Aucun chemin d'envoi
// ne l'importe (garde de core/valeurs.test.ts) : la substitution au rendu réel reste à brancher (suite VALEURS-BRANCHEMENT-RENDU).
import { asc } from 'drizzle-orm';
import { valeurUtilisable, texteDeValeur } from '../core/valeurs.ts';
import type { LigneValeur } from '../core/valeurs.ts';
import type { Db } from './db.ts';
import { valeursProposees } from './schema-valeurs.ts';

export async function lireLignesValeurs(db: Pick<Db, 'select'>): Promise<LigneValeur[]> {
  const l = await db.select().from(valeursProposees).orderBy(asc(valeursProposees.cle));
  return l.map((x) => ({ ...x, origine: x.origine as LigneValeur['origine'], confiance: x.confiance as LigneValeur['confiance'], motifPeremption: x.motifPeremption as LigneValeur['motifPeremption'] }));
}

// Valeurs du texte utilisables à `maintenant` (forme texte seulement) : carte cle → texte, pour appliquerValeurs.
export function carteUtilisable(lignes: readonly LigneValeur[], maintenant: Date): Map<string, string> {
  const out = new Map<string, string>();
  for (const l of lignes) {
    const t = texteDeValeur(l.valeur);
    if (t !== null && valeurUtilisable(l, maintenant)) out.set(l.cle, t);
  }
  return out;
}
export async function lireValeursUtilisables(db: Pick<Db, 'select'>, maintenant: Date): Promise<Map<string, string>> {
  return carteUtilisable(await lireLignesValeurs(db), maintenant);
}

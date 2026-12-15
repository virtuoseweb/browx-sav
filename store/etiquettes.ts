// Étiquettes de l'équipe par sujet (ETIQUETTES-1215, core/etiquettes.ts) : lecture des clés `etiquette_<sujet>` de `parametres`, pour l'ombre
// (jobs/ombre-humain.ts) et l'application. Une valeur illisible est lue « l'équipe garde » (core/etiquettes.ts positionsDeLignes).
import { inArray } from 'drizzle-orm';
import { CLES_ETIQUETTES, positionsDeLignes } from '../core/etiquettes.ts';
import type { PositionEtiquette } from '../core/etiquettes.ts';
import type { Db } from './db.ts';
import { parametres } from './schema.ts';

export async function lireEtiquettes(db: Pick<Db, 'select'>): Promise<Map<string, PositionEtiquette>> {
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [...CLES_ETIQUETTES]));
  return positionsDeLignes(lignes);
}

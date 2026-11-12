// Lectures du tableau de bord (phase 5) : derniers passages et dossiers ouverts, base seule (ni Gmail, ni Shopify, ni Futurlog).
// Les tables et la règle de clôture viennent de store/ ; ces deux requêtes vivent ici parce que requetePassagesDepuis (store/db.ts)
// ne lit pas le mode du passage. Même filtre de rejeu que store/db.ts : les comptes d'un rejeu portent `rejeu`.
import 'server-only';
import { and, count, desc, gt, isNull, sql } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { JOURS_CLOTURE_DOSSIER } from '../../store/dossiers.ts';
import { dossiers, passages } from '../../store/schema.ts';
import type { ModePassage, StatutPassage } from '../../store/schema.ts';

const JOUR_MS = 86_400_000;

export interface PassageLu {
  id: number;
  debut: Date;
  fin: Date | null;
  statut: StatutPassage;
  mode: ModePassage;
  planifie: boolean;
  comptes: Record<string, number> | null;
  erreur: string | null;
}

export function derniersPassages(db: Pick<Db, 'select'>, limite: number): Promise<PassageLu[]> {
  return db.select({
    id: passages.id, debut: passages.debut, fin: passages.fin, statut: passages.statut, mode: passages.mode, planifie: passages.planifie,
    comptes: passages.comptes, erreur: passages.erreur,
  }).from(passages).where(sql`${passages.comptes}->>'rejeu' is null`).orderBy(desc(passages.id)).limit(limite);
}

// Ouvert : ni clos, ni sans message depuis JOURS_CLOTURE_DOSSIER jours (même règle que estClos, store/dossiers.ts : la clôture par
// inactivité n'est écrite qu'au rattachement suivant, le compte ne l'attend pas).
export async function dossiersOuverts(db: Pick<Db, 'select'>, maintenant: Date): Promise<number> {
  const limite = new Date(maintenant.getTime() - JOURS_CLOTURE_DOSSIER * JOUR_MS);
  const [ligne] = await db.select({ n: count() }).from(dossiers).where(and(isNull(dossiers.closLe), gt(dossiers.majLe, limite)));
  return ligne?.n ?? 0;
}

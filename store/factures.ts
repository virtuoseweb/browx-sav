// Mode des factures (FACTURES-1219) : `simple` (défaut, comme Simple Invoice) ou `pro` (facture rectificative et avoir), réglage `factures_mode`.
import { eq } from 'drizzle-orm';
import type { Db } from './db.ts';
import { parametres } from './schema.ts';
import { CLE_FACTURES_MODE } from './reglages.ts';
import type { ModeFactures } from '../core/facture.ts';

export async function modeFactures(db: Pick<Db, 'select'>): Promise<ModeFactures> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_FACTURES_MODE));
  return l?.valeur === 'pro' ? 'pro' : 'simple';
}

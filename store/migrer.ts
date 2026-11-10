// Applique les migrations SQL de store/migrations/ : `node --env-file=.env store/migrer.ts` (DATABASE_URL dans l'environnement).
// Le journal drizzle (schéma « drizzle ») sait quelles migrations sont déjà passées ; relancer est sans effet.
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { ouvrir } from './db.ts';

export const DOSSIER_MIGRATIONS = fileURLToPath(new URL('./migrations/', import.meta.url));

export async function migrer(url: string): Promise<void> {
  const base = ouvrir(url);
  try {
    await migrate(base.db, { migrationsFolder: DOSSIER_MIGRATIONS });
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  await migrer(process.env.DATABASE_URL ?? '');
  console.log('migrations appliquées');
}

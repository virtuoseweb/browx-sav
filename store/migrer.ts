// Applique les migrations SQL de store/migrations/ : `node --env-file=.env store/migrer.ts` (DATABASE_URL dans l'environnement).
// Le journal drizzle (schéma « drizzle ») sait quelles migrations sont déjà passées ; relancer est sans effet.
// Le passage planifié migre lui-même, après son filtre horaire, son verrou et l'interrupteur (jobs/passage.ts) ; ce script
// sert à l'installation d'une base neuve (l'interrupteur se lit dans une table créée par la première migration).
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { erreurCourte, ouvrir } from './db.ts';
import type { Db } from './db.ts';

export const DOSSIER_MIGRATIONS = fileURLToPath(new URL('./migrations/', import.meta.url));

export async function appliquerMigrations(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder: DOSSIER_MIGRATIONS });
}

export async function migrer(url: string): Promise<void> {
  const base = ouvrir(url);
  try {
    await appliquerMigrations(base.db);
  } finally {
    await base.fermer();
  }
}

// Code de sortie ; une erreur n'affiche que son nom et son code sûr (erreurCourte) : ni hôte, ni rôle, ni pile.
export async function migrerEnSortie(url: string, journal: (ligne: string) => void = console.log): Promise<number> {
  try {
    await migrer(url);
    journal('migrations appliquées');
    return 0;
  } catch (e) {
    journal(`migrations en échec : ${erreurCourte(e)}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await migrerEnSortie(process.env.DATABASE_URL ?? '');
}

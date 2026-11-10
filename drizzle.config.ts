// Configuration de drizzle-kit : `npx drizzle-kit generate --name <nom>` produit le SQL dans store/migrations/, hors ligne.
// Aucune connexion ici : l'application des migrations passe par `node store/migrer.ts`.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './store/schema.ts',
  out: './store/migrations',
});

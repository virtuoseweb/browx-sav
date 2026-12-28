// Configuration de drizzle-kit : `npx drizzle-kit generate --name <nom>` produit le SQL dans store/migrations/, hors ligne.
// Aucune connexion ici : l'application des migrations passe par `node store/migrer.ts`.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./store/schema.ts', './store/schema-ombre.ts', './store/schema-sous-categories.ts', './store/schema-appels-ia.ts', './store/schema-simulations.ts', './store/schema-ventes.ts', './store/schema-conversations.ts', './store/schema-remboursements.ts', './store/schema-connaissance.ts', './store/schema-valeurs.ts', './store/schema-gestes.ts', './store/schema-redaction.ts', './store/schema-mesure.ts', './store/schema-marketing.ts', './store/schema-logistique.ts', './store/schema-fils.ts', './store/schema-litiges.ts', './store/schema-brouillons-renvoi.ts'], // schema-ombre.ts (0023) et schema-sous-categories.ts (0024) : hors de schema.ts
  out: './store/migrations',
});

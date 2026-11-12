// Configuration de l'application (docs/application.md, « Application, pile et lancement »).
// Le code serveur importe directement ../store/*.ts et ../core/*.ts : la racine du dépôt doit être visible de Turbopack
// (turbopack.root, https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopack#root-directory : « use turbopack.root
// when your application directly imports files outside the detected root ») et du traçage des fichiers du serveur
// (outputFileTracingRoot, https://nextjs.org/docs/app/api-reference/config/next-config-js/output#caveats). Les deux valeurs restent égales.
import path from 'node:path';
import type { NextConfig } from 'next';

const racineDepot = path.join(import.meta.dirname, '..');

const config: NextConfig = {
  turbopack: { root: racineDepot },
  outputFileTracingRoot: racineDepot,
  // Les modèles de templates/ sont lus par fichier à l'exécution (lib/dossier-modeles.ts), pas importés : le traçage ne les voit pas seul.
  // Chemins relatifs au dossier du projet Next (https://nextjs.org/docs/app/api-reference/config/next-config-js/output, « Caveats »).
  outputFileTracingIncludes: { '/*': ['../templates/**/*'] },
  // next dev écrit sinon un AGENTS.md dans application/ (option agentRules, node_modules/next/dist/server/config-shared.d.ts) : le
  // dépôt a déjà le sien à la racine.
  agentRules: false,
};

export default config;

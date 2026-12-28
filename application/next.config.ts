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
  // DOCUMENTS-EQUIPE-1228 : fichiers joints par l'équipe (4 Mo au plus, core/fichiers-joints.ts), dans la limite de 4,5 Mo par requête de Vercel ; 1 Mo par défaut.
  // node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/serverActions.md
  experimental: { serverActions: { bodySizeLimit: '4.5mb' } },
  // Lot L13 : pas d'en-tête X-Powered-By, et des en-têtes de sûreté sur toute réponse (https://nextjs.org/docs/app/api-reference/config/next-config-js/headers,
  // https://nextjs.org/docs/app/api-reference/config/next-config-js/poweredByHeader) : aucune page dans un cadre (clickjacking : X-Frame-Options pour les
  // anciens navigateurs, frame-ancestors pour les autres), pas de devinette du type de contenu, le référent n'est envoyé qu'au même site.
  poweredByHeader: false,
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    }];
  },
};

export default config;

// Toutes les pages et routes derrière la connexion (https://authjs.dev/getting-started/session-management/protecting, « Next.js
// Proxy » ; proxy.ts remplace middleware.ts depuis Next 16, https://nextjs.org/docs/app/api-reference/file-conventions/proxy).
// Sans session autorisée : redirection vers /connexion. Exclus : les routes d'Auth.js, la page de connexion, la désinscription des e-mails marketing
// (lot M1 : page et POST « un clic » des messageries, sans session ; jeton signé, app/desinscription/), le cron de Vercel
// (/api/cron/passage, gardé par son secret CRON_SECRET, app/api/cron/passage/route.ts), le formulaire de contact avec photos de la boutique
// (/api/formulaire, public, gardé par lib/formulaire-photos.ts) et les fichiers de Next.
// Le layout de l'application revérifie la session (le proxy n'est pas la seule garde).
export { auth as proxy } from './auth.ts';

export const config = {
  // Exclusions ancrées : /api/authx ou /connexions restent gardées (un préfixe seul en ferait sortir toute route qui le prolonge).
  matcher: ['/((?!api/auth(?:/|$)|api/cron/passage$|api/formulaire$|connexion(?:/|$)|desinscription/|_next/static/|_next/image(?:/|$)|favicon\\.ico$|icon\\.png$|apple-icon\\.png$).*)'],
};

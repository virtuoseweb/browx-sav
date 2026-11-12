// Connexion (Auth.js v5, https://authjs.dev/getting-started/installation?framework=Next.js) : Google, limité à ADRESSES_AUTORISEES.
// La liste est relue à chaque requête (callback `authorized` du proxy et layout) : retirer une adresse coupe sa session au clic suivant
// du MÊME processus ; sur Vercel, une variable changée ne vaut qu'au déploiement suivant (redéployer, docs/livrables-et-jalons.md §6).
// Accès de développement : fournisseur Credentials ajouté seulement si accesDevActif (jamais en production), soumis à la même liste.
import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';
import type { Provider } from 'next-auth/providers';
import { accesDevActif, adressesAutorisees, estAutorisee } from './lib/acces.ts';

export const autorisee = (adresse: string | null | undefined): boolean => estAutorisee(adresse, adressesAutorisees(process.env.ADRESSES_AUTORISEES));

const fournisseurs: Provider[] = [Google];
// Littéral `process.env.NODE_ENV` : Next le remplace au build, le fournisseur disparaît du bundle de production ; jamais sur Vercel.
if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL && accesDevActif(process.env)) {
  fournisseurs.push(Credentials({
    id: 'dev',
    name: 'Accès de développement',
    credentials: { email: { label: 'Adresse', type: 'email' } },
    // Revérifié à l'appel : le module chargé en développement ne sert jamais en production, mais la garde ne coûte rien.
    authorize: (c) => {
      const email = typeof c?.email === 'string' ? c.email.trim().toLowerCase() : '';
      return accesDevActif(process.env) && email !== '' ? { id: email, email } : null;
    },
  }));
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: fournisseurs,
  pages: { signIn: '/connexion', error: '/connexion' },
  session: { strategy: 'jwt' },
  callbacks: {
    // Google : adresse vérifiée par Google et dans la liste ; développement : dans la liste.
    signIn: ({ user, account, profile }) => {
      if (account?.provider === 'google' && profile?.email_verified !== true) return false;
      return autorisee(user.email);
    },
    authorized: ({ auth: session }) => autorisee(session?.user?.email),
  },
});

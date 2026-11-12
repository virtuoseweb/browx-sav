// Coquille de l'application, derrière la connexion : le proxy redirige déjà, ce layout revérifie la session et la liste blanche
// (https://nextjs.org/docs/app/guides/authentication : ne pas s'en remettre au proxy seul).
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { auth, autorisee, signOut } from '../../auth.ts';
import { Navigation } from '../../components/navigation.tsx';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  if (!autorisee(session?.user?.email)) redirect('/connexion');
  return (
    <div className="coquille">
      <header className="barre-haut">
        <span className="nom-service">SAV Brow.X</span>
        <div className="barre-droite">
          <span className="code">{session?.user?.email}</span>
          <form action={async () => { 'use server'; await signOut({ redirectTo: '/connexion' }); }}>
            <button type="submit" className="bouton bouton-secondaire">Se déconnecter</button>
          </form>
        </div>
      </header>
      <Navigation />
      <main className="contenu">{children}</main>
    </div>
  );
}

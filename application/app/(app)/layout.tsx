// Coquille de l'application, derrière la connexion : le proxy redirige déjà, ce layout revérifie la session et la liste blanche
// (https://nextjs.org/docs/app/guides/authentication : ne pas s'en remettre au proxy seul). Barre du haut (docs/design.md §7) : nom du
// service, recherche au centre (adresse, n° de commande, n° de ticket), session à droite ; sous 600 px, la recherche passe en seconde rangée.
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { auth, autorisee, signOut } from '../../auth.ts';
import { Navigation } from '../../components/navigation.tsx';
import { Recherche } from '../../components/recherche.tsx';
import '../../components/crm.css';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  if (!autorisee(session?.user?.email)) redirect('/connexion');
  return (
    <div className="coquille crm-coquille">
      <header className="barre-haut crm-barre">
        <span className="nom-service">SAV Brow.X</span>
        <Recherche />
        <div className="barre-droite">
          <span className="code crm-session">{session?.user?.email}</span>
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

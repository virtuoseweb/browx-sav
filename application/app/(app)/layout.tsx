// Coquille de l'application, derrière la connexion : le proxy redirige déjà, ce layout revérifie la session et la liste blanche
// (https://nextjs.org/docs/app/guides/authentication : ne pas s'en remettre au proxy seul). Barre du haut collante (docs/design.md §7) :
// nom du service, recherche au centre, état du service et menu Compte à droite ; menu latéral groupé avec compteurs ; au téléphone, une
// barre de 56 px avec Recherche et Menu (components/navigation.tsx). L'état et les compteurs sont lus en base sous Suspense : la
// coquille s'affiche sans les attendre. Un layout ne se rend pas de nouveau à la navigation interne : état et compteurs sont ceux du
// dernier chargement complet de la page (limite écrite dans docs/design.md §7).
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { auth, autorisee, signOut } from '../../auth.ts';
import { Compteur, EtatService } from '../../components/etat-service.tsx';
import { CoquilleNavigation } from '../../components/navigation.tsx';
import { Recherche } from '../../components/recherche.tsx';
import '../../components/crm.css';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  if (!autorisee(session?.user?.email)) redirect('/connexion');
  const etat = <Suspense fallback={<span className="etat-service etat-service-attente" aria-busy="true">État du service…</span>}><EtatService /></Suspense>;
  const compte = (
    <form action={async () => { 'use server'; await signOut({ redirectTo: '/connexion' }); }}>
      <button type="submit" className="bouton bouton-secondaire">Se déconnecter</button>
    </form>
  );
  return (
    <CoquilleNavigation
      etat={etat} compte={compte} email={session?.user?.email ?? ''} recherche={<Recherche />}
      compteurs={{
        urgentes: <Suspense fallback={null}><Compteur de="urgentes" /></Suspense>,
        alertes: <Suspense fallback={null}><Compteur de="alertes" /></Suspense>,
      }}
    >
      {children}
    </CoquilleNavigation>
  );
}

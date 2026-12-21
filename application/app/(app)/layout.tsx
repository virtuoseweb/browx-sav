// Coquille de l'application, derrière la connexion : le proxy redirige déjà, ce layout revérifie la session et la liste blanche
// (https://nextjs.org/docs/app/guides/authentication : ne pas s'en remettre au proxy seul). Barre du haut collante (docs/design.md §7) :
// nom du service, recherche au centre, phrase d'état et menu Compte à droite ; au téléphone, une barre de 56 px avec Recherche et Menu
// (components/navigation.tsx). Lot U1 (docs/ux-equipe.md §2) : le rôle est calculé ici (lib/role.ts) ; l'équipe a six entrées sans intitulé
// de groupe, l'administration les mêmes plus « Espace Simon » et ses compteurs. Masquer une entrée ne protège rien : chaque page de l'Espace
// Simon appelle exigerAdmin(). L'état et les compteurs sont lus en base sous Suspense : la coquille s'affiche sans les attendre. Un layout ne
// se rend pas de nouveau à la navigation interne : ils datent du dernier chargement complet de la page (docs/design.md §7).
// Lot P1 (docs/ux-equipe.md §2, §5) : agent ouvert, le champ de la barre cherche une cliente ou pose une question à l'agent (portée boutique) ;
// coupé ou illisible, il ne fait que chercher. Le réglage est lu une fois par requête (components/agent-boutique.ts, partagé avec Aujourd'hui),
// sous Suspense : le repli est la recherche seule, la coquille ne l'attend pas.
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { auth, signOut } from '../../auth.ts';
import { Compteur, CompteurConnaissance, EtatService } from '../../components/etat-service.tsx';
import { CompteurRemboursements } from '../../components/compteur-remboursements.tsx';
import { CompteurNotifications } from '../../components/compteur-notifications.tsx';
import { CoquilleNavigation } from '../../components/navigation.tsx';
import { HorlogePassages } from '../../components/horloge-passages.tsx';
import { base } from '../../lib/base.ts';
import { passages } from '../../../store/schema.ts';
import { desc, eq } from 'drizzle-orm';
import { RafraichirAuto } from '../../components/rafraichir-auto.tsx';
import { ActualisationEnCours } from '../../components/actualisation-en-cours.tsx';
import { Recherche } from '../../components/recherche.tsx';
import { agentBoutiqueOuvert } from '../../components/agent-boutique.ts';
import { menuDe, roleCourant } from '../../lib/role.ts';
import { marketingOuvert } from '../../lib/marketing.ts';
import { etiquetteEcran, perimetreActif } from '../../lib/perimetre.ts';
import type { GroupeMenu } from '../../lib/role.ts';

// Démonstration (lib/perimetre.ts) : réglage éteint, le menu est rendu tel quel ; allumé, chaque entrée porte l'étiquette de son écran.
const avecPerimetre = (groupes: GroupeMenu[]): GroupeMenu[] => (!perimetreActif() ? groupes : groupes.map((g) => ({
  ...g, entrees: g.entrees.map((e) => { const p = etiquetteEcran(e.href); return p === null ? e : { ...e, perimetre: p }; }),
})));

const attente = <span className="etat-attente" aria-busy="true">État du service…</span>;

// Réunion du 21/12 : dernier passage planifié lu en base (début), pour l'horloge du menu ; lecture en échec : « inconnu », jamais une 500.
async function Horloge() {
  const dernier = await base().db.select({ debut: passages.debut }).from(passages).where(eq(passages.planifie, true)).orderBy(desc(passages.debut)).limit(1).catch(() => []);
  return <HorlogePassages dernier={dernier[0]?.debut.toISOString() ?? null} chargeLe={new Date().toISOString()} />;
}

async function ChampBarre() {
  return <Recherche agent={await agentBoutiqueOuvert()} />;
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const role = await roleCourant();
  if (role === null) redirect('/connexion');
  const session = await auth();
  // Module Marketing (lot M1) : l'entrée n'apparaît qu'à l'administration, module ouvert (une lecture de `parametres`, base illisible : coupé).
  const marketing = role === 'admin' && await marketingOuvert();
  const compte = (
    <form action={async () => { 'use server'; await signOut({ redirectTo: '/connexion' }); }}>
      <button type="submit" className="bouton bouton-secondaire">Se déconnecter</button>
    </form>
  );
  return (
    <CoquilleNavigation
      etat={<Suspense fallback={attente}><EtatService variante="barre" role={role} /></Suspense>}
      etatMenu={<Suspense fallback={attente}><EtatService variante="menu" role={role} /></Suspense>}
      horloge={<Suspense fallback={null}><Horloge /></Suspense>}
      compte={compte} email={session?.user?.email ?? ''} recherche={<Suspense fallback={<Recherche />}><ChampBarre /></Suspense>} menu={avecPerimetre(menuDe(role, { marketing }))} demo={perimetreActif()}
      compteurs={{
        remboursements: <Suspense fallback={null}><CompteurRemboursements /></Suspense>,
        connaissance: <Suspense fallback={null}><CompteurConnaissance /></Suspense>,
        notifications: <Suspense fallback={null}><CompteurNotifications /></Suspense>,
        ...(role === 'admin' ? {
          urgentes: <Suspense fallback={null}><Compteur de="urgentes" /></Suspense>,
          alertes: <Suspense fallback={null}><Compteur de="alertes" /></Suspense>,
        } : {}),
      }}
    >
      {/* Réunion du 21/12 : compteurs et listes relus quand l'onglet revient et chaque minute, jamais pendant une saisie. */}
      <RafraichirAuto />
      <Suspense fallback={null}><ActualisationEnCours /></Suspense>
      {children}
    </CoquilleNavigation>
  );
}

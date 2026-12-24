// « Parcours » (éditeur de flux en blocs, première version, 2026-12-15) : chaque sujet et ses réponses en blocs « Quand », « Le service vérifie »,
// « Il répond », « Il fait », construits depuis le code (lib/flux-blocs.ts). Une seule lecture : les réglages (positions des sujets et des actions) ;
// la base ne répond pas : « Illisible », jamais une position supposée. Écritures par le panneau « Réglages » de l'écran seulement (qui répond et mode de chaque sujet : mêmes rangées, droits et magasin que /reglages).
import { redirect } from 'next/navigation';
import { EnTete } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { actionsDuService, construireFlux } from '../../../lib/flux-blocs.ts';
import type { Lu } from '../../../lib/flux-blocs.ts';
import { roleCourant } from '../../../lib/role.ts';
import { NAVIGATION } from '../../../lib/vocabulaire-equipe.ts';
import { EcranFlux } from '../../../components/flux-blocs.tsx';
import { ReglagesEcran } from '../../../components/reglages-ecran.tsx';
import { reglagesAffiches } from '../../../../store/reglages.ts';
import './parcours.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: NAVIGATION.parcours };

export default async function PageParcours({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [role, p] = await Promise.all([roleCourant(), searchParams]);
  if (role === null) redirect('/connexion');
  const r: Lu = await reglagesAffiches(base().db).catch(() => null);
  return (
    <>
      <div className="entete-reglages">
        <EnTete titre={NAVIGATION.parcours} phrase="Pour chaque sujet : quand le service répond, ce qu’il vérifie, ce qu’il écrit et ce qu’il fait." />
        <ReglagesEcran ecran="parcours" q={p} />
      </div>
      <EcranFlux flux={construireFlux(role)} actions={actionsDuService(r)} r={r} />
    </>
  );
}

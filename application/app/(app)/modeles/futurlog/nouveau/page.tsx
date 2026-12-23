// Nouvelle réponse type Futurlog : vide, ou à partir d'une réponse de départ (?depart=F2).
import { EditeurModeleFuturlog } from '../../../../../components/editeur-modele-futurlog.tsx';
import { EnTeteEquipe } from '../../../../../components/crm.tsx';
import { base } from '../../../../../lib/base.ts';
import { modelesFuturlog } from '../../../../../lib/dossier-reponses.ts';
import { REPONSES_TYPES } from '../../../../../lib/vocabulaire-equipe.ts';
import '../../modeles.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Nouvelle réponse type Futurlog · SAV Brow.X' };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const r = await searchParams;
  const demande = typeof r.demande === 'string' && /^\d{1,9}$/.test(r.demande) ? r.demande : null;
  const depart = typeof r.depart === 'string' ? (await modelesFuturlog(base().db).catch(() => [])).find((m) => m.cle === r.depart) : undefined;
  return (
    <>
      <EnTeteEquipe titre="Nouvelle réponse type Futurlog" courant="Nouvelle"
        ariane={[{ href: '/modeles', libelle: REPONSES_TYPES.titre }, { href: `/modeles/futurlog${demande === null ? '' : `?demande=${demande}`}`, libelle: 'Futurlog' }]} />
      <EditeurModeleFuturlog key={depart?.cle ?? 'vide'} demande={demande}
        initial={{ id: null, titre: depart?.titre ?? '', reponse: depart?.relance ?? false, sujet: depart?.sujet ?? '', texte: depart?.texte ?? '' }} />
    </>
  );
}

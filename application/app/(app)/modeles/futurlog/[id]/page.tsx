// Modifier une réponse type Futurlog de l'équipe.
import { notFound } from 'next/navigation';
import { EditeurModeleFuturlog } from '../../../../../components/editeur-modele-futurlog.tsx';
import { EnTeteEquipe } from '../../../../../components/crm.tsx';
import { base } from '../../../../../lib/base.ts';
import { REPONSES_TYPES } from '../../../../../lib/vocabulaire-equipe.ts';
import { lireModeleFuturlogEquipe } from '../../../../../../store/modeles-futurlog-equipe.ts';
import '../../modeles.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Réponse type Futurlog · SAV Brow.X' };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ id }, r] = await Promise.all([params, searchParams]);
  const demande = typeof r.demande === 'string' && /^\d{1,9}$/.test(r.demande) ? r.demande : null;
  const m = /^\d{1,9}$/.test(id) ? await lireModeleFuturlogEquipe(base().db, Number(id)) : null;
  if (m === null) notFound();
  return (
    <>
      <EnTeteEquipe titre={m.titre} courant={m.titre}
        ariane={[{ href: '/modeles', libelle: REPONSES_TYPES.titre }, { href: `/modeles/futurlog${demande === null ? '' : `?demande=${demande}`}`, libelle: 'Futurlog' }]} />
      <EditeurModeleFuturlog key={m.id} demande={demande} initial={{ id: m.id, titre: m.titre, reponse: m.sujet === null, sujet: m.sujet ?? '', texte: m.texte }} />
    </>
  );
}

// Nouvel e-mail automatique (EMAILS-AUTO-1222) : texte de départ de l'étape choisie, coupé à la création.
import { redirect } from 'next/navigation';
import { EditeurEmailAuto } from '../../../../../components/editeur-email-auto.tsx';
import { EnTete } from '../../../../../lib/affichage.tsx';
import { base } from '../../../../../lib/base.ts';
import { roleCourant } from '../../../../../lib/role.ts';
import { EMAILS_AUTO as M, EVENEMENT_EQUIPE } from '../../../../../lib/vocabulaire-emails-auto.ts';
import { TEXTES_DEPART, estEvenement } from '../../../../../../core/emails-auto.ts';
import { emailsAutoPrets } from '../../../../../../store/emails-auto.ts';
import '../automatiques.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'E-mails automatiques · SAV Brow.X' };

export default async function PageNouvelEmail({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { evenement } = await searchParams;
  if (!(await emailsAutoPrets(base().db))) redirect('/emails/automatiques');
  const ev = typeof evenement === 'string' && estEvenement(evenement) ? evenement : 'commande_passee';
  const d = TEXTES_DEPART[ev];
  return (
    <>
      <EnTete titre={M.nouveau} courant={M.nouveau} ariane={[{ href: '/emails/automatiques', libelle: M.titre }]} />
      <EditeurEmailAuto key={ev} admin={(await roleCourant()) === 'admin'}
        initial={{ id: null, vuLe: '', actif: false, intitule: EVENEMENT_EQUIPE[ev].nom, evenement: ev, delai: 0, piece: d.piece ?? '', sujet: d.sujet, contenu: d.contenu }} />
    </>
  );
}

// Un e-mail automatique (EMAILS-AUTO-1222) : son texte, son aperçu, son activation et ses derniers envois.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MessageFocalise } from '../../../../../components/conversation-client.tsx';
import { EditeurEmailAuto } from '../../../../../components/editeur-email-auto.tsx';
import { EnTete, EtatVide, Marqueur, Section } from '../../../../../lib/affichage.tsx';
import { base } from '../../../../../lib/base.ts';
import { dateCourte } from '../../../../../lib/fiche-cliente.ts';
import { roleCourant } from '../../../../../lib/role.ts';
import { EMAILS_AUTO as M, RETOUR_EMAIL } from '../../../../../lib/vocabulaire-emails-auto.ts';
import { derniersEnvois, emailsAutoPrets, lireEmail } from '../../../../../../store/emails-auto.ts';
import { retirerEmailAuto } from '../commandes-emails-auto.ts';
import '../automatiques.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'E-mails automatiques · SAV Brow.X' };

export default async function PageEmailAuto({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const { info } = await searchParams;
  const { db } = base();
  if (!/^\d{1,9}$/.test(id) || !(await emailsAutoPrets(db))) notFound();
  const [e, envois, role] = await Promise.all([lireEmail(db, Number(id)), derniersEnvois(db, Number(id)), roleCourant()]);
  if (e === null) notFound();
  const retour = typeof info === 'string' ? RETOUR_EMAIL[info] : undefined;
  const maintenant = new Date();
  const vuLe = e.majLe.toISOString();
  return (
    <>
      <EnTete titre={e.intitule} courant={e.intitule} ariane={[{ href: '/emails/automatiques', libelle: M.titre }]}
        marqueurs={<Marqueur famille={e.actifDepuis !== null ? 'etat-envoi' : 'etat-clos'}>{e.actifDepuis !== null ? M.actif : M.coupe}</Marqueur>} />
      {retour !== undefined && <MessageFocalise key={`${info as string}-${vuLe}`} className={`message-etat ${retour.erreur ? 'etat-attention' : 'etat-envoi'}`}>{retour.texte}</MessageFocalise>}
      <EditeurEmailAuto key={vuLe} admin={role === 'admin'}
        initial={{ id: e.id, vuLe, actif: e.actifDepuis !== null, intitule: e.intitule, evenement: e.evenement, delai: e.delaiJours, piece: e.piece ?? '', sujet: e.sujet, contenu: e.contenu }} />
      <Section titre={M.derniers} id="ea-derniers">
        {envois.length === 0 ? <EtatVide variante="ligne">{M.aucunEnvoi}</EtatVide> : (
          <ul className="carte ea-envois">
            {envois.map((x) => (
              <li key={`${x.commande} ${x.le.toISOString()}`}>
                <Link href={`/commandes/${encodeURIComponent(x.commande)}`}>{x.commande}</Link>
                <span className="secondaire">{dateCourte(x.le, maintenant)}</span>
                <Marqueur famille={x.etat === 'envoye' ? 'etat-envoi' : 'etat-echec'}>{x.etat === 'envoye' ? M.envoye : M.echec}</Marqueur>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <details className="ea-retirer">
        <summary>{M.retirer}</summary>
        <form action={retirerEmailAuto} className="formulaire">
          <input type="hidden" name="id" value={e.id} />
          <p className="secondaire marge-nulle">{M.retirerNote}</p>
          <button type="submit" className="bouton bouton-destructif">{M.retirer}</button>
        </form>
      </details>
    </>
  );
}

// E-mails automatiques (EMAILS-AUTO-1222) : chaque étape possible d'une commande Shopify et les e-mails que la cliente reçoit alors. Lecture seule de la base.
import Link from 'next/link';
import { MessageFocalise } from '../../../../components/conversation-client.tsx';
import { EnTete, EtatVide, Marqueur } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { EMAILS_AUTO as M, EVENEMENT_EQUIPE, PIECE_EMAIL, RETOUR_EMAIL, delaiEnMots } from '../../../../lib/vocabulaire-emails-auto.ts';
import { EVENEMENTS } from '../../../../../core/emails-auto.ts';
import { comptesEnvoyes, emailsAutoPrets, listerEmails } from '../../../../../store/emails-auto.ts';
import { OngletsEmails } from '../onglets.tsx';
import './automatiques.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'E-mails automatiques · SAV Brow.X' };

export default async function PageEmailsAuto({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { info } = await searchParams;
  const { db } = base();
  const pret = await emailsAutoPrets(db);
  const [emails, comptes] = pret ? await Promise.all([listerEmails(db), comptesEnvoyes(db, new Date(Date.now() - 30 * 86_400_000))]) : [[], new Map<number, number>()];
  const retour = typeof info === 'string' ? RETOUR_EMAIL[info] : undefined;
  return (
    <>
      <EnTete titre={M.titre} phrase={M.phrase} />
      <OngletsEmails actif="automatiques" />
      {retour !== undefined && <MessageFocalise className={`message-etat ${retour.erreur ? 'etat-attention' : 'etat-envoi'}`}>{retour.texte}</MessageFocalise>}
      {!pret ? <EtatVide>{M.pasPret}</EtatVide> : (
        <>
          <ul className="carte ea-liste">
            {EVENEMENTS.map((ev) => {
              const siens = emails.filter((e) => e.evenement === ev);
              return (
                <li key={ev} className="ea-etape" data-evenement={ev}>
                  <div>
                    <h2 className="ea-titre">{EVENEMENT_EQUIPE[ev].nom}</h2>
                    <p className="caption secondaire marge-nulle">{EVENEMENT_EQUIPE[ev].quand}</p>
                  </div>
                  <div className="ea-emails">
                    {siens.map((e) => (
                      <Link key={e.id} href={`/emails/automatiques/${e.id}`} className="ea-email">
                        <span className="ea-nom">{e.intitule}</span>
                        <Marqueur famille={e.actifDepuis !== null ? 'etat-envoi' : 'etat-clos'}>{e.actifDepuis !== null ? M.actif : M.coupe}</Marqueur>
                        <span className="caption secondaire ea-detail">
                          {[delaiEnMots(e.delaiJours), e.piece === null ? null : `${PIECE_EMAIL[e.piece]} en PDF`, (comptes.get(e.id) ?? 0) > 0 ? M.envoyes(comptes.get(e.id)!) : null].filter((x) => x !== null).join(' · ')}
                        </span>
                      </Link>
                    ))}
                    <Link href={`/emails/automatiques/nouveau?evenement=${ev}`} className="ea-creer">
                      {siens.length === 0 && <span className="secondaire">{M.aucun}</span>}
                      <span className="ea-lien">{siens.length === 0 ? M.creer : 'Ajouter un autre'}<span className="masque"> e-mail, {EVENEMENT_EQUIPE[ev].nom}</span></span>
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="caption secondaire">{M.quandPart}</p>
        </>
      )}
    </>
  );
}

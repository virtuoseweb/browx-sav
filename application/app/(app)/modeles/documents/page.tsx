// « Documents à joindre » (DOCUMENTS-EQUIPE-1228, Brow.X 2026-12-28 : « l'équipe doit pouvoir les ajouter elle-même dans la liste ») : ajouter, voir, renommer,
// retirer. Ouverte à toute l'équipe, à côté de ses réponses types ; les documents se cochent dans « Répondre » (components/documents-commande.tsx).
import { AjouterDocument } from '../../../../components/ajouter-document.tsx';
import { MessageFocalise } from '../../../../components/conversation-client.tsx';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { auth } from '../../../../auth.ts';
import { EtatVide } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { tailleLisible } from '../../../../lib/taille-lisible.ts';
import { NAVIGATION, REPONSES_TYPES } from '../../../../lib/vocabulaire-equipe.ts';
import { DOCUMENTS, PAGE_DOCUMENTS } from '../../../../lib/vocabulaire-factures.ts';
import { TITRE_DOCUMENT_MAX, listerDocumentsEquipe } from '../../../../../store/documents-equipe.ts';
import { quiPourEquipe } from '../../reglages/etat-lu.ts';
import { renommerDocument, retirerDocument } from '../commandes-documents.ts';
import '../modeles.css';
import '../../reglages/reglages.css';
import '../../dossiers/demandes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: `${PAGE_DOCUMENTS.titre} · SAV Brow.X` };

const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });
const REUSSITES = new Set(['ajoute', 'renomme', 'retire']);

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [r, session, documents] = await Promise.all([searchParams, auth(), listerDocumentsEquipe(base().db).catch(() => null)]);
  const info = typeof r.info === 'string' && Object.hasOwn(PAGE_DOCUMENTS.retour, r.info) ? r.info as keyof typeof PAGE_DOCUMENTS.retour : null;
  const courante = session?.user?.email ?? '';
  return (
    <>
      <EnTeteEquipe ariane={[{ href: '/reglages', libelle: NAVIGATION.reglages }, { href: '/modeles', libelle: REPONSES_TYPES.titre }]} titre={PAGE_DOCUMENTS.titre} courant={PAGE_DOCUMENTS.titre}
        phrase={<p className="secondaire marge-nulle">{PAGE_DOCUMENTS.intro}</p>} />
      {info !== null && <MessageFocalise key={info} className={`message-etat ${REUSSITES.has(info) ? 'etat-envoi' : 'etat-attention'}`}>{PAGE_DOCUMENTS.retour[info]}</MessageFocalise>}
      {documents === null ? <p className="message-etat etat-attention marge-nulle" role="status" data-documents-indisponibles="">{PAGE_DOCUMENTS.indisponible}</p> : (
        <>
          <section className="rt-groupe rt-equipe" aria-labelledby="documents-ajouter">
            <h2 className="display-sm" id="documents-ajouter">{PAGE_DOCUMENTS.ajouter}</h2>
            <p className="secondaire marge-nulle">{PAGE_DOCUMENTS.dejaLa}</p>
            <AjouterDocument key={documents.length} />
          </section>
          <section className="rt-groupe rt-equipe" aria-labelledby="documents-liste">
            <h2 className="display-sm" id="documents-liste">{PAGE_DOCUMENTS.liste}</h2>
            {documents.length === 0 ? <EtatVide variante="ligne">{PAGE_DOCUMENTS.vide}</EtatVide> : (
              <ul className="rt-liste">
                {documents.map((d) => (
                  <li key={d.id} className="rt-equipe-ligne" data-document-equipe={d.id}>
                    <div className="rt-equipe-tete">
                      <span className="rt-nom" data-texte-cliente="">{d.titre}</span>
                      <a className="bouton bouton-secondaire" href={`/api/document-equipe?id=${d.id}`} target="_blank" rel="noopener">{DOCUMENTS.voir}<span className="masque" data-texte-cliente=""> {d.titre}</span></a>
                    </div>
                    <span className="caption secondaire">{tailleLisible(d.taille)} · {PAGE_DOCUMENTS.par(quiPourEquipe(d.ajoutePar, courante), jour.format(d.ajouteLe))}</span>
                    <details className="rt-equipe-gerer">
                      <summary className="caption">{PAGE_DOCUMENTS.gerer}</summary>
                      <div className="rt-equipe-actions">
                        <form action={renommerDocument} className="form-ligne">
                          <input type="hidden" name="id" value={d.id} />
                          <label className="champ-etiquete rt-equipe-nom">
                            <span className="caption secondaire">{PAGE_DOCUMENTS.nom}</span>
                            <input name="titre" className="champ" type="text" maxLength={TITRE_DOCUMENT_MAX} required defaultValue={d.titre} autoComplete="off" />
                          </label>
                          <button type="submit" className="bouton bouton-secondaire">{PAGE_DOCUMENTS.renommer}</button>
                        </form>
                        <form action={retirerDocument} className="form-ligne">
                          <input type="hidden" name="id" value={d.id} />
                          <label className="rg-case">
                            <input type="checkbox" name="confirme" value="oui" required />
                            <span>{PAGE_DOCUMENTS.confirmer}</span>
                          </label>
                          <button type="submit" className="bouton bouton-secondaire">{PAGE_DOCUMENTS.retirer}</button>
                        </form>
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </>
  );
}

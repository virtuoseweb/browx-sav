// Réponses types Futurlog (Brow.X, 2026-12-22 : « dans les tickets futurlog on doit pouvoir les éditer, en créer ») : celles de l'équipe, à créer, modifier
// ou supprimer ; celles de départ (F1 à F9), dont chacune sert de point de départ à une nouvelle. Les textes de départ servent aussi aux tickets que le
// service ouvre : les modifier reste à l'administration (/modeles/[code]).
import Link from 'next/link';
import { MessageFocalise } from '../../../../components/conversation-client.tsx';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { EtatVide } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { modelesFuturlog } from '../../../../lib/dossier-reponses.ts';
import { roleCourant } from '../../../../lib/role.ts';
import { NAVIGATION, REPONSES_TYPES } from '../../../../lib/vocabulaire-equipe.ts';
import { listerModelesFuturlogEquipe } from '../../../../../store/modeles-futurlog-equipe.ts';
import { MODELE_PRODUIT_MANQUANT } from '../../../../lib/modeles-futurlog.ts';
import { copierModeleFuturlog, supprimerModeleFuturlog } from '../commandes-modeles-futurlog.ts';
import '../modeles.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Réponses types Futurlog · SAV Brow.X' };

const RETOUR: Record<string, { texte: string; erreur: boolean }> = {
  creee: { texte: 'Réponse type créée : elle est proposée dans les tickets Futurlog.', erreur: false },
  modifiee: { texte: 'Réponse type modifiée.', erreur: false },
  supprimee: { texte: 'Réponse type supprimée.', erreur: false },
  introuvable: { texte: 'Cette réponse type n’existe plus.', erreur: true },
};

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const r = await searchParams;
  const demande = typeof r.demande === 'string' && /^\d{1,9}$/.test(r.demande) ? r.demande : null;
  const { db } = base();
  const [equipe, depart, role] = await Promise.all([
    listerModelesFuturlogEquipe(db).catch(() => null), modelesFuturlog(db).catch(() => []), roleCourant(),
  ]);
  const retour = typeof r.info === 'string' && Object.hasOwn(RETOUR, r.info) ? RETOUR[r.info]! : null;
  const vers = (chemin: string): string => {
    const q = new URLSearchParams(demande === null ? {} : { demande }).toString();
    return `/modeles/futurlog/${chemin}${q === '' ? '' : `?${q}`}`;
  };
  return (
    <>
      <EnTeteEquipe ariane={[{ href: '/reglages', libelle: NAVIGATION.reglages }, { href: '/modeles', libelle: REPONSES_TYPES.titre }]} titre="Réponses types Futurlog" courant="Futurlog"
        phrase={<p className="secondaire marge-nulle">Proposées quand vous écrivez à Futurlog. Rien ne part sans votre clic.</p>}
        actions={<Link className="bouton bouton-principal" href={vers('nouveau')} data-nouveau-modele-futurlog>Nouvelle réponse type</Link>} />
      {demande !== null && <p className="marge-nulle"><Link href={`/dossiers/${demande}#futurlog`}>Revenir à la demande</Link></p>}
      <p className="secondaire marge-nulle" data-aide-produits>« Produits concernés (SKU) » : dans un message à Futurlog, cochez les produits de la commande ; leurs références et quantités s’écrivent à cet endroit.</p>
      {retour !== null && <MessageFocalise className={`message-etat ${retour.erreur ? 'etat-attention' : 'etat-envoi'}`}>{retour.texte}</MessageFocalise>}
      <section className="rt-groupe rt-equipe" aria-labelledby="mf-equipe">
        <h2 className="display-sm" id="mf-equipe">Les vôtres</h2>
        {equipe === null ? <p className="message-erreur marge-nulle" role="alert">Vos réponses types n’ont pas pu être lues. Réessayez dans un instant.</p>
          : equipe.length === 0 ? <EtatVide variante="ligne">Aucune pour l’instant.</EtatVide> : (
            <ul className="rt-liste">
              {equipe.map((m) => (
                <li key={m.id} className="rt-equipe-ligne" data-modele-futurlog-equipe={m.id}>
                  <div className="rt-equipe-tete">
                    <span className="rt-nom">{m.titre}</span>
                    <Link className="bouton bouton-secondaire" href={vers(String(m.id))}>Modifier<span className="masque"> {m.titre}</span></Link>
                  </div>
                  <span className="caption secondaire">{m.sujet === null ? 'Répondre dans un ticket' : `Ouvrir un ticket : ${m.sujet}`}</span>
                  <details className="rt-equipe-gerer">
                    <summary className="caption">Voir le texte ou supprimer</summary>
                    <div className="rt-equipe-actions">
                      <p className="rt-equipe-texte">{m.texte}</p>
                      <form action={supprimerModeleFuturlog} className="form-ligne">
                        <input type="hidden" name="id" value={m.id} />
                        {demande !== null && <input type="hidden" name="demande" value={demande} />}
                        <button type="submit" className="bouton bouton-secondaire">Supprimer<span className="masque"> {m.titre}</span></button>
                      </form>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
      </section>
      <section className="rt-groupe rt-equipe" aria-labelledby="mf-depart">
        <h2 className="display-sm" id="mf-depart">Celles de départ</h2>
        <p className="secondaire marge-nulle">Copiez-en une : la copie est à vous, modifiable, et proposée en tête de liste. Les textes d’origine servent aussi aux tickets ouverts par le service.</p>
        <ul className="rt-liste">
          {depart.map((m) => (
            <li key={m.cle} className="rt-equipe-ligne" data-modele-futurlog-depart={m.cle}>
              <div className="rt-equipe-tete">
                <span className="rt-nom">{m.titre}</span>
                <span className="rt-actions">
                  {role === 'admin' && m.cle !== MODELE_PRODUIT_MANQUANT.cle && <Link className="bouton bouton-secondaire" href={`/modeles/${m.cle}`}>Modifier l’original<span className="masque"> {m.titre}</span></Link>}
                  <form action={copierModeleFuturlog}>
                    <input type="hidden" name="depart" value={m.cle} />
                    {demande !== null && <input type="hidden" name="demande" value={demande} />}
                    <button type="submit" className="bouton bouton-secondaire" data-copier-modele={m.cle}>Copier et modifier<span className="masque"> : {m.titre}</span></button>
                  </form>
                </span>
              </div>
              <details className="rt-equipe-gerer">
                <summary className="caption">Voir le texte</summary>
                <p className="rt-equipe-texte">{m.sujet}{'\n\n'}{m.texte}</p>
              </details>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

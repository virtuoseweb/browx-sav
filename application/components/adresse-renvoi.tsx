// Adresse d'un renvoi à confirmer (RENVOI-ARTICLES-1228), relue dans Shopify au rendu et jamais gardée : la personne voit où part le colis avant « Créer le
// renvoi », sur la page d'une demande comme dans « À confirmer ». Brouillon déjà fait ou commande d'une autre personne : dit ici, avec une case à cocher
// (champ du formulaire de la fiche) que le serveur exige aussi.
import { base } from '../lib/base.ts';
import { alertesDuRenvoi, commandeRenvoiLue } from '../lib/renvoi-page.ts';
import { adresseEnLignes } from '../lib/livraison.ts';
import { RENVOI } from '../lib/vocabulaire-renvoi.ts';
import { BlocAdresse } from './bloc-adresse-renvoi.tsx';

export async function AdresseRenvoi({ fiche }: { fiche: { id: number; dossierId: number; commande: string } }) {
  const [c, a] = await Promise.all([commandeRenvoiLue(fiche.commande), alertesDuRenvoi(base().db, fiche).catch(() => null)]);
  return (
    <>
      <BlocAdresse lignes={c?.adresse == null ? null : adresseEnLignes(c.adresse)} pointRelais={c?.pointRelais === true} />
      {a !== null && (a.brouillon || a.autreCliente || a.dejaRenvoyee !== null) && (
        <div className="message-etat etat-attention" data-alertes-renvoi={a.dejaRenvoyee !== null ? 'deja-renvoyee' : a.brouillon ? 'brouillon' : 'autre-cliente'}>
          {a.dejaRenvoyee !== null && <p className="marge-nulle">{RENVOI.dejaRenvoyee(a.dejaRenvoyee)}</p>}
          {a.autreCliente && <p className="marge-nulle">{RENVOI.autreAdresse}</p>}
          {a.brouillon && <p className="marge-nulle">{RENVOI.brouillonExiste}{a.lien !== null && <> <a href={a.lien} target="_blank" rel="noopener noreferrer">{RENVOI.ouvrirBrouillon}</a></>}</p>}
          {a.dejaRenvoyee === null && <label className="dm-fiche-case"><input type="checkbox" name="alertes_vues" value="oui" required form={`geste-${fiche.id}`} /> <span>{RENVOI.alertesVues}</span></label>}
        </div>
      )}
    </>
  );
}

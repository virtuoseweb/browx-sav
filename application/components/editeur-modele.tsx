'use client';
// Éditeur d'un modèle (page /modeles/[code]) : texte du .md entier, aperçu rendu par le serveur sur des variables d'exemple fictives
// (parseur du moteur, rien n'est écrit), enregistrement en nouvelle version active après confirmation. Aucune aide à la rédaction.
import { useActionState } from 'react';
import { apercu, enregistrer } from '../app/(app)/modeles/commandes-modeles.ts';
import type { EtatApercu } from '../app/(app)/modeles/commandes-modeles.ts';

const VIDE: EtatApercu = { erreur: null, objet: null, corps: null, pieces: [], sansNumero: null };

// `attendue` : empreinte de la version effective au chargement ; le serveur refuse l'enregistrement si elle a changé depuis (version_changee).
export function EditeurModele({ code, contenu, attendue }: { code: string; contenu: string; attendue: string }) {
  const [etat, demanderApercu, enCours] = useActionState(apercu, VIDE);
  return (
    <form action={enregistrer} className="md-editeur" data-editeur={code}>
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="attendue" value={attendue} />
      <label className="md-champ">
        <span className="caption-mono secondaire">Texte du modèle (format du fichier : le bloc entre ``` est envoyé)</span>
        <textarea className="champ md-texte" name="contenu" defaultValue={contenu} spellCheck lang="fr" rows={18} required />
      </label>
      <div className="md-boutons">
        <button type="submit" className="bouton bouton-secondaire" formAction={demanderApercu} formNoValidate disabled={enCours}>
          {enCours ? 'Aperçu…' : 'Voir l’aperçu'}
        </button>
      </div>
      <section className="md-apercu" aria-live="polite" aria-label="Aperçu rendu" data-apercu={etat.erreur !== null ? 'erreur' : etat.corps !== null ? 'rendu' : 'vide'}>
        {etat.erreur !== null && <p className="md-erreur marge-nulle" role="alert">{etat.erreur}</p>}
        {etat.corps !== null && (
          <>
            <p className="caption-mono secondaire marge-nulle">Objet : {etat.objet ?? 'réponse dans le fil (« Re: » + objet du message de la cliente)'}</p>
            <pre className="md-rendu">{etat.corps}</pre>
            {etat.sansNumero !== null && (
              <details>
                <summary className="caption secondaire">Variante sans n° de commande</summary>
                <pre className="md-rendu">{etat.sansNumero}</pre>
              </details>
            )}
            {etat.pieces.length > 0 && <p className="caption secondaire marge-nulle">Pièce jointe : <span className="code">{etat.pieces.join(', ')}</span></p>}
          </>
        )}
        {etat.erreur === null && etat.corps === null && <p className="caption secondaire marge-nulle">L&apos;aperçu rend le texte saisi, sans l&apos;enregistrer.</p>}
      </section>
      <label className="rg-case">
        <input type="checkbox" name="confirme" value="oui" required />
        <span>Je confirme : ce texte devient la version active, utilisée par les prochains brouillons et envois de ce modèle.</span>
      </label>
      <button type="submit" className="bouton bouton-principal md-enregistrer">Enregistrer la version</button>
    </form>
  );
}

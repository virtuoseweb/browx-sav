'use client';
// Erreur d'une page de l'application (lot A), rendue dans la coquille : une phrase en mots d'équipe, Réessayer, retour à l'accueil.
// Le message et la pile ne sont jamais montrés ; seule la référence (digest de Next) aide à retrouver l'incident côté serveur.
import { EnTete, EtatVide } from '../../lib/affichage.tsx';
import { referenceErreur } from '../../lib/coquille.ts';
import { COQUILLE } from '../../lib/vocabulaire-equipe.ts';

export default function ErreurPage({ error, retry }: { error: unknown; retry: () => void }) {
  const reference = referenceErreur({ digest: typeof error === 'object' && error !== null && 'digest' in error && typeof error.digest === 'string' ? error.digest : undefined });
  return (
    <>
      <EnTete titre={COQUILLE.erreurTitre} />
      <EtatVide
        action={
          <div style={{ display: 'flex', gap: 'var(--e-4)', justifyContent: 'center' }}>
            <button type="button" className="bouton bouton-principal" onClick={retry}>{COQUILLE.reessayer}</button>
            {/* Rechargement complet : un lien Next vers la même adresse laisserait la page d’erreur affichée (la frontière ne se remet à zéro que si l’adresse change). */}
            <a href="/" className="bouton bouton-secondaire">{COQUILLE.accueil}</a>
          </div>
        }
      >
        {COQUILLE.erreurPhrase}
        {reference ? <><br /><span className="secondaire">{reference}</span></> : null}
      </EtatVide>
    </>
  );
}

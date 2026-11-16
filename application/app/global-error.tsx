'use client';
// Erreur du layout racine (lot A) : remplace toute la page, donc <html> et <body> sont rendus ici, sans styles de l'application.
// Texte simple, jamais le message de l'erreur.
import { referenceErreur } from '../lib/coquille.ts';
import { COQUILLE } from '../lib/vocabulaire-equipe.ts';

export default function ErreurGlobale({ error, retry }: { error: unknown; retry: () => void }) {
  const reference = referenceErreur({ digest: typeof error === 'object' && error !== null && 'digest' in error && typeof error.digest === 'string' ? error.digest : undefined });
  return (
    <html lang="fr">
      <body style={{ fontFamily: 'system-ui, sans-serif', margin: '4rem auto', maxWidth: 560, padding: '0 1rem' }}>
        <h1>{COQUILLE.erreurTitre}</h1>
        <p>{COQUILLE.erreurPhrase}</p>
        {reference ? <p>{reference}</p> : null}
        <button type="button" onClick={retry}>{COQUILLE.reessayer}</button>{' '}
        <a href="/">{COQUILLE.accueil}</a>
      </body>
    </html>
  );
}

// Avertissement « Un brouillon Gmail existe déjà » au-dessus du champ Répondre (BROUILLON-PREVENIR-1222) : il prévient, il ne bloque rien.
import 'server-only';
import { BROUILLON_GMAIL, brouillonDeLEquipe } from '../../../../lib/brouillon-gmail.ts';
import type { FilsAffiches, Lecture } from '../../../../lib/lecture-directe.ts';

export async function BrouillonGmail({ lecture }: { lecture: Promise<Lecture<FilsAffiches>> | null }) {
  const l = lecture === null ? null : await lecture.catch(() => null);
  const brouillon = l?.etat === 'ok' ? brouillonDeLEquipe(l.valeur) : null;
  if (brouillon === null) return null;
  return (
    <div className="dm-attente" data-envoi-etat="en-cours" data-brouillon-gmail="" role="status">
      <p><span className="fort">{BROUILLON_GMAIL.titre}</span> {BROUILLON_GMAIL.suite}</p>
      {brouillon.texte.trim() !== '' && (
        <details>
          <summary>{BROUILLON_GMAIL.voir}</summary>
          <blockquote className="dm-attente-texte corps-texte" data-texte-cliente="">{brouillon.texte}</blockquote>
        </details>
      )}
    </div>
  );
}

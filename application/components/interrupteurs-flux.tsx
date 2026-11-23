// Interrupteurs marche/arrêt des flux, sur l'écran des flux (Simon, 2026-11-22). Un formulaire par flux : le bouton (rôle switch, état coché = en
// marche) poste la position inverse à l'action serveur. L'état est écrit en toutes lettres à côté du bouton ; une valeur illisible en base est dite
// telle quelle, jamais remplacée par une position supposée. Couper : toute l'équipe ; remettre en marche : administration (rappelé sous le bouton).
import type { PositionMarche } from '../../core/flux.ts';
import { libelleFlux } from '../lib/libelles.ts';

export type Basculer = (f: FormData) => void | Promise<void>;
export interface ProprietesInterrupteurs {
  marche: Readonly<Record<string, PositionMarche | null>>;
  admin: boolean;
  action: Basculer;
  message?: { flux: string; texte: string } | null;
}

const ETAT: Record<PositionMarche, string> = { marche: 'En marche', arret: 'Arrêté' };
// Effet de l'arrêt en plus du flux lui-même (voie C, 2026-11-23 : core/redaction.ts FLUX_REDACTION, égalité vérifiée par lib/interrupteurs-flux-rendu.spec.ts).
export const EFFET_EN_PLUS: Readonly<Record<string, string>> = {
  question_produit: 'L’arrêter coupe aussi les réponses rédigées par le service en essai et retire les modèles appris du choix.',
};

export function InterrupteursFlux({ marche, admin, action, message = null }: ProprietesInterrupteurs) {
  return (
    <section className="section" aria-labelledby="interrupteurs" id="interrupteurs">
      <div className="entete-section">
        <h2 className="display-sm" id="interrupteurs">Marche et arrêt des flux</h2>
      </div>
      <p className="secondaire marge-nulle">Un flux arrêté ne prépare plus rien : ses demandes vont à l&apos;équipe, les messages suivants de ses conversations aussi, la réponse calculée reste visible en ombre. Arrêter : toute l&apos;équipe. Remettre en marche : administration.</p>
      <ul className="interrupteurs">
        {Object.entries(marche).map(([flux, position]) => {
          const nom = libelleFlux(flux);
          const enMarche = position === 'marche';
          const bloque = position === null || (!enMarche && !admin);
          return (
            <li key={flux} className="interrupteur" id={`interrupteur-${flux}`}>
              <form action={action} className="interrupteur-form">
                <input type="hidden" name="flux" value={flux} />
                <input type="hidden" name="vers" value={enMarche ? 'arret' : 'marche'} />
                <button type="submit" role="switch" aria-checked={enMarche} className="interrupteur-bouton" disabled={bloque}
                  aria-describedby={`interrupteur-etat-${flux}`}>
                  <span className="interrupteur-piste" aria-hidden="true"><span className="interrupteur-curseur" /></span>
                  <span className="interrupteur-nom">{nom}</span>
                </button>
                <span className="interrupteur-etat" id={`interrupteur-etat-${flux}`} data-etat={position ?? 'illisible'}>
                  {position === null ? 'Valeur illisible' : ETAT[position]}
                  {!enMarche && !admin && position !== null ? ' · remise en marche par l’administration' : ''}
                </span>
              </form>
              {EFFET_EN_PLUS[flux] !== undefined && <p className="caption marge-nulle">{EFFET_EN_PLUS[flux]}</p>}
              {message !== null && message.flux === flux && <p className="caption interrupteur-message" role="status">{message.texte}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

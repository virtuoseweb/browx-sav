// Rendu de « Voir la réponse que le service aurait écrite » (lot L3), sans l'action serveur : components/reponse-simulee.tsx le pilote. Lecture seule : un seul bouton
// (celui qui demande la réponse, `type="button"`), le texte dans un paragraphe, aucun formulaire, aucun champ, aucun bouton d'envoi (lib/simule.spec.ts le vérifie
// sur le balisage réel).
import { CARTE } from '../lib/vocabulaire-simulations.ts';
import type { EtatProposer } from '../app/(app)/dossiers/[id]/commandes-reponses.ts';

export type EtatPropositionSimulee = 'ouverte' | 'coupee' | 'plafond';

export function VueReponseSimulee({ etat, proposition, enCours, idRaison, demander }: {
  etat: Pick<EtatProposer, 'statut' | 'texte' | 'message' | 'restantes'>; proposition: EtatPropositionSimulee; enCours: boolean; idRaison: string; demander: () => void;
}) {
  const raison = proposition === 'coupee' ? CARTE.reponseCoupee : proposition === 'plafond' ? CARTE.reponsePlafond : null;
  return (
    <div className="dm-reponse-simulee" data-reponse-simulee-bloc>
      <button type="button" className="bouton bouton-secondaire" onClick={demander} disabled={raison !== null || enCours} aria-describedby={raison === null ? undefined : idRaison} data-voir-reponse-simulee>
        {enCours ? CARTE.reponseEnCours : CARTE.voirReponseSimulee}
      </button>
      {raison !== null && <p id={idRaison} className="caption secondaire marge-nulle" data-raison-reponse-simulee>{raison}</p>}
      {etat.statut === 'refus' && <p className="message-etat etat-attention" role="status" data-refus-reponse-simulee>{etat.message}</p>}
      {etat.statut === 'ok' && (
        <div className="dm-service-texte" data-reponse-simulee role="status">
          <p className="caption secondaire">{CARTE.reponseTitre}</p>
          <p data-texte-cliente="">{etat.texte}</p>
          {etat.restantes.length > 0 && <p className="caption secondaire marge-nulle">{CARTE.reponseAccolades}</p>}
          <p className="caption secondaire marge-nulle"><strong>{CARTE.simulationRienPart}</strong></p>
        </div>
      )}
    </div>
  );
}

// « C'est réglé » / « Pas réglé » de la page d'une demande (lot U4, déplacé ici au lot L0 pour être rendu par ses tests sans la page, qui est « server-only »).
// `clienteAttend` : la cliente a écrit en dernier, sans réponse de l'équipe depuis (lib/demandes-base.ts, clienteAttendEnBase, la même définition que la liste). Marquer
// réglée demande alors une confirmation : le bouton ouvre la question (un `details`, sans script) et seul « Oui, marquer réglée » poste l'action. Sinon, le bouton
// poste tout de suite, comme avant. « Pas réglé » ne demande rien. Les actions viennent de la page (commandes-exceptions.ts) : ce composant ne décide de rien.
import { BoutonAction } from './conversation-client.tsx';
import { BOUTONS, REGLER_SANS_REPONSE } from '../lib/vocabulaire-equipe.ts';

type Action = (donnees: FormData) => void | Promise<void>;
export function GesteRegle({ dossierId, aTraiter, clienteAttend, traiter, rouvrir }: {
  dossierId: number; aTraiter: readonly { id: number; marque: unknown | null }[]; clienteAttend: boolean; traiter: Action; rouvrir: Action;
}) {
  const ouvertes = aTraiter.filter((x) => x.marque === null);
  const reglees = aTraiter.filter((x) => x.marque !== null);
  // Une décision encore ouverte : « C'est réglé » (toutes d'un geste). Toutes marquées : « Pas réglé » les rouvre.
  const [cibles, action, libelle, attribut] = ouvertes.length > 0 ? [ouvertes, traiter, BOUTONS.regle, 'traiter'] as const
    : reglees.length > 0 ? [reglees, rouvrir, BOUTONS.pasRegle, 'rouvrir'] as const : [null, null, null, null] as const;
  if (cibles === null) return null;
  const confirmer = attribut === 'traiter' && clienteAttend;
  const formulaire = (
    <form action={action} className="form-ligne">
      <input type="hidden" name="retour" value="dossier" />
      <input type="hidden" name="dossier" value={dossierId} />
      {cibles.map((x) => <input key={x.id} type="hidden" name="decision" value={x.id} />)}
      {confirmer && <p className="marge-nulle" data-regle-question>{REGLER_SANS_REPONSE.question}</p>}
      <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-geste': attribut }}>{confirmer ? REGLER_SANS_REPONSE.confirmer : libelle}</BoutonAction>
    </form>
  );
  if (!confirmer) return formulaire;
  return (
    <details className="dm-regle-confirmer" data-geste="traiter-confirmation">
      <summary className="bouton bouton-secondaire">{libelle}</summary>
      {formulaire}
    </details>
  );
}

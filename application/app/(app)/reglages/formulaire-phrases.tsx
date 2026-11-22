'use client';
// Formulaire des phrases de Futurlog (lot A2) rendu par useActionState (SAISIE-PHRASES-PERDUE) : un refus du magasin revient dans le formulaire, avec le
// texte posté, la case du panneau cochée et la phrase du refus, sans redirection ; rien de ce qui est saisi ne passe par l'URL. La soumission reste celle
// d'un formulaire HTML dont `action` est une Server Action (Next la poste même avant l'hydratation). Un changement fait redirige (retour `?fait`).
import { useActionState } from 'react';
import { REGLAGES_EQUIPE } from '../../../lib/vocabulaire-equipe.ts';
import { Case, MessageReglage } from './gabarits.tsx';
import type { EtatSaisie } from './refus-reglage.ts';

export type ActionPhrases = (etat: EtatSaisie, f: FormData) => Promise<EtatSaisie>;
export interface PropsPhrases {
  ancre: string; libelle: string; separateur: boolean; valeur: string | null; effet: string; caseTexte: string; consigne: string;
}

// Corps pur (l'état en entrée) : les specs de rendu le montent avec un état refusé, le formulaire le monte avec celui de l'action.
export function CorpsPhrases({ p, etat, action, enCours }: { p: PropsPhrases; etat: EtatSaisie; action: (f: FormData) => void; enCours: boolean }) {
  const id = `champ-${p.ancre}`;
  const refuse = etat !== null;
  const saisie = refuse ? etat.saisie : p.valeur ?? '';
  return (
    <details className="rg-geste" data-champ={p.ancre} open={refuse ? true : undefined}>
      <summary className="bouton bouton-secondaire"><span className="rg-geste-ferme">Changer</span><span className="rg-geste-ouvert">{REGLAGES_EQUIPE.annuler}</span></summary>
      <form action={action} className="rg-confirmation rg-conf-protege">
        <input type="hidden" name="a" value={p.ancre} />
        <input type="hidden" name="confirme" value="oui" />
        <p className="rg-conf-titre">{`${p.libelle} : ce qui change`}</p>
        {refuse && <MessageReglage key={etat.essai} texte={`${etat.texte} ${REGLAGES_EQUIPE.saisieGardeeFuturlog}`} famille="etat-echec" alerte code={etat.refus} />}
        <label className="rg-champ" htmlFor={id}>
          <span className="rg-etiquette">{p.consigne}</span>
          {p.separateur
            ? <input id={id} key={etat?.essai ?? 0} className="champ" name="valeur" spellCheck={false} autoComplete="off" defaultValue={saisie} />
            : <textarea id={id} key={etat?.essai ?? 0} className="champ" name="valeur" rows={4} spellCheck={false} autoComplete="off" defaultValue={saisie} />}
        </label>
        <p className="marge-nulle" data-effet>{p.effet}</p>
        <Case name="panneau" texte={p.caseTexte} coche={refuse && etat.panneau} />
        <button type="submit" className="bouton bouton-secondaire" disabled={enCours}>Enregistrer</button>
      </form>
    </details>
  );
}

export function FormulairePhrases({ action, p }: { action: ActionPhrases; p: PropsPhrases }) {
  const [etat, envoyer, enCours] = useActionState(action, null);
  return <CorpsPhrases p={p} etat={etat} action={envoyer} enCours={enCours} />;
}

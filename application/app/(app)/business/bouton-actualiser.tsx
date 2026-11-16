'use client';
// Bouton « Actualiser » (§K.2) : le seul script de Mes chiffres. Pendant l'appel, « Actualisation… », aria-busy et désactivé ; la phrase du serveur s'affiche
// ensuite dans une zone role="status". Un clic = au plus un appel : un second clic (ou une seconde soumission) pendant l'appel est ignoré avant tout envoi,
// sans attendre le nouveau rendu. Aucun minuteur, aucune relance automatique.
import { useActionState, useEffect, useRef } from 'react';
import { useFormStatus } from 'react-dom';
import { actualiser } from './commandes-actualiser.ts';
import type { EtatActualiser } from './commandes-actualiser.ts';

function Bouton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="bouton bouton-secondaire" disabled={pending} aria-busy={pending} data-actualiser>
      {pending ? 'Actualisation…' : 'Actualiser'}
    </button>
  );
}

export function BoutonActualiser() {
  const [etat, action] = useActionState<EtatActualiser, FormData>(actualiser, { phrase: null, etat: null, essai: 0 });
  const enCours = useRef(false);
  useEffect(() => { enCours.current = false; }, [etat]);
  return (
    <form
      action={action}
      className="cf-actualiser"
      onSubmit={(e) => {
        if (enCours.current) { e.preventDefault(); return; }
        enCours.current = true;
      }}
    >
      <Bouton />
      <p className="secondaire marge-nulle" role="status" data-phrase-actualiser={etat.etat ?? ''}>{etat.phrase}</p>
    </form>
  );
}

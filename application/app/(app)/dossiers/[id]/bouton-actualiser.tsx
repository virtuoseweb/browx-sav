'use client';
// Bouton « Actualiser » d'un dossier : pendant la relecture, « Actualisation… » et désactivé ; un clic = un appel.
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { actualiserDossier } from './commandes-actualiser.ts';
import type { EtatActualiserDossier } from './commandes-actualiser.ts';
import { ACTUALISER } from '../../../../lib/vocabulaire-repondre.ts';

function Bouton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="bouton bouton-secondaire" disabled={pending} aria-busy={pending} title={ACTUALISER.aide} data-actualiser-dossier>
      {pending ? 'Actualisation…' : 'Actualiser'}
    </button>
  );
}

export function ActualiserDossier({ dossierId }: { dossierId: number }) {
  const [etat, action] = useActionState<EtatActualiserDossier, FormData>(actualiserDossier, { phrase: null });
  return (
    <form action={action} className="cf-actualiser">
      <input type="hidden" name="dossier" value={dossierId} />
      <Bouton />
      {etat.phrase !== null && <p className="secondaire marge-nulle" role="status">{etat.phrase}</p>}
    </form>
  );
}

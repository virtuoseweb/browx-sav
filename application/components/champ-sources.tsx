'use client';
// Champ « Sources » d'une information (lot K5) : une source illisible bloque l'envoi dans la page, sans recharger, pour que la question et la
// réponse déjà tapées ne soient pas perdues. Le serveur refait le contrôle (lib/connaissance.ts sourcesDeSaisie).
import { sourcesLisibles } from '../lib/sources-page.ts';
import { RETOUR_CONNAISSANCE } from '../lib/vocabulaire-connaissance.ts';

export function ChampSources({ defaut, aide }: { defaut: string; aide: string }) {
  const verifier = (e: { currentTarget: HTMLTextAreaElement }) => {
    e.currentTarget.setCustomValidity(sourcesLisibles(e.currentTarget.value) ? '' : RETOUR_CONNAISSANCE.sources.texte);
  };
  return (
    <textarea className="champ kc-zone-courte" name="sources" rows={2} defaultValue={defaut} aria-describedby={aide} onInput={verifier} onBlur={verifier} />
  );
}

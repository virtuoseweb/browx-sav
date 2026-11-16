'use client';
// « Voir la réponse que le service aurait écrite » (lot L3) : sous la carte « Le service aurait… » d'une demande qu'il vous aurait laissée. Le texte écrit par le
// proposeur (le même que « Proposer une réponse », mêmes gardes) s'affiche en LECTURE SEULE, marqué « Simulation : rien n'est parti, rien n'est enregistré ».
// Ni champ, ni bouton d'envoi, ni lien avec le champ « Votre réponse » : le texte ne quitte pas cet écran et n'est jamais gardé (docs/agent-ia.md).
import { startTransition, useActionState, useId } from 'react';
import { simulerReponse } from '../app/(app)/dossiers/[id]/commandes-reponses.ts';
import type { EtatProposer } from '../app/(app)/dossiers/[id]/commandes-reponses.ts';
import type { Valeurs } from '../lib/variables-reponse.ts';
import { VueReponseSimulee } from './reponse-simulee-vue.tsx';
import type { EtatPropositionSimulee } from './reponse-simulee-vue.tsx';

const VIDE: EtatProposer = { statut: 'repos', texte: '', message: '', restantes: [], version: 0 };

export function ReponseSimulee({ dossierId, fil, valeurs, proposition }: { dossierId: number; fil: string; valeurs: Valeurs; proposition: EtatPropositionSimulee }) {
  const id = useId();
  const [etat, lancer, enCours] = useActionState(simulerReponse, VIDE);
  const demander = () => {
    const f = new FormData();
    f.set('dossier', String(dossierId));
    f.set('fil', fil);
    f.set('valeurs', JSON.stringify(valeurs));
    startTransition(() => lancer(f));
  };
  return <VueReponseSimulee etat={etat} proposition={proposition} enCours={enCours} idRaison={`${id}-raison`} demander={demander} />;
}

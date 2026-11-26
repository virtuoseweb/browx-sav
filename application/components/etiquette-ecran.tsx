'use client';
// Étiquette du titre d'un écran (lib/perimetre.ts) : l'en-tête de page est rendu côté serveur sans connaître son chemin ; le chemin est connu de la
// coquille de navigation (client, components/navigation.tsx), qui le publie ici par un contexte React (aucun import de next/navigation : les tests de
// rendu des pages ne le résolvent pas). Hors coquille, ou réglage éteint (la coquille publie alors null) : rien.
import { createContext, useContext } from 'react';
import type { Perimetre } from '../lib/perimetre.ts';
import { EtiquettePerimetre } from './etiquette-perimetre.tsx';

export const PerimetreDeLEcran = createContext<Perimetre | null>(null);

export function EtiquetteEcran() {
  return <EtiquettePerimetre perimetre={useContext(PerimetreDeLEcran)} />;
}

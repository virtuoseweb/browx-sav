// « Demander à l'agent » sur la boutique (lot P1, docs/ux-equipe.md §5) : le réglage lu UNE fois par requête. La barre du haut (layout) et
// Aujourd'hui (components/aujourdhui.tsx) appellent la même fonction ; React `cache` la partage entre le layout et la page d'un même rendu
// serveur. Une lecture en échec vaut « coupé » : le champ ne fait alors que chercher, et la coquille ne tombe jamais en erreur.
import 'server-only';
import { cache } from 'react';
import { agentOuvert } from '../lib/agent-sav.ts';
import { base } from '../lib/base.ts';

export const agentBoutiqueOuvert = cache(async (): Promise<boolean> => {
  try {
    return await agentOuvert(base().db);
  } catch {
    return false;
  }
});

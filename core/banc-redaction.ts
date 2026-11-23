// Banc des tests de la voie C (core/redaction.test.ts, core/redaction-injection.test.ts, jobs/ombre-redaction.test.ts) : reprise typée d'un premier
// message, client Claude doublé (aucun appel réseau). Hors de la version du routeur (aucun fichier décisif ne l'importe). Données synthétiques.
import { entreeReprise } from './banc-reprise.ts';
import type { OptionsReprise } from './banc-reprise.ts';
import { router } from './route.ts';
import type { Entree, Sortie } from './route/types.ts';

export const FORMATION = 'Bonjour, proposez-vous des formations pour apprendre le rehaussement de cils ?';
export const CORPS_OK = 'Nos formations sont ouvertes à toutes les professionnelles, débutantes comprises, et le programme est présenté sur la page Formations de notre site.';

export function reprise(texte = FORMATION, o: OptionsReprise = {}, etape = 'moteur_passe'): { entree: Entree; sortie: Sortie } {
  const entree = entreeReprise(texte, o);
  const s = router(entree);
  return { entree, sortie: { ...s, diagnostic: { ...s.diagnostic, etape } } };
}

// Client doublé : rend les sorties dans l'ordre (rédacteur puis juge), capture chaque appel.
export function client(...sorties: unknown[]) {
  const appels: any[] = [];
  return {
    appels,
    messages: {
      async create(params: any) {
        appels.push(params);
        const s = sorties[Math.min(appels.length - 1, sorties.length - 1)];
        if (s instanceof Error) throw s;
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(s) }], usage: { input_tokens: 100, output_tokens: 20 } };
      },
    },
  };
}
export const redige = (corps: string, p: Record<string, unknown> = {}) => ({ couverte: true, corps, acte: corps.includes('?') ? 'question_precision' : 'information', faits_cites: [], confiance: 'haute', ...p });
export const JUGE_OK = { repond: 'toute', affirmation_non_etayee: false, consigne_suivie: false, hors_perimetre: false };

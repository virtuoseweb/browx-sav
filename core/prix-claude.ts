// Tarifs de la clé API Claude du service, en dollars par million de jetons (page officielle des tarifs, relue le 2026-11-15) ; un seul endroit,
// lu par le passage, l'enquête, l'agent, le juge, l'évaluation et l'écran « Coûts IA ». Haiku 5.5 au prix des prompts jusqu'à 100 000 jetons.
// Une ligne de coût garde la VERSION_TARIF qui l'a calculée : un changement de tarif ne réécrit pas le passé.
export interface PrixModele {
  input: number;
  output: number;
  cacheWrite: number; // écriture de cache, 5 minutes
  cacheRead: number;
}

export const VERSION_TARIF = '2026-11-19';
// Recherche web (outil `web_search`, page officielle relue le 2026-11-19) : 10 $ par 1 000 recherches, en plus des jetons ; une recherche en erreur
// n'est pas facturée (le compte `usage.server_tool_use.web_search_requests` ne la compte pas).
export const PRIX_RECHERCHE_WEB_USD = 0.01;

export const PRICES: Record<string, PrixModele> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  // Juge du second avis de la voie C (core/redaction.ts MODELE_JUGE_REDACTION, 2026-11-23) : tarif du skill claude-api relu le 2026-11-23 (4 $ et 20 $ ;
  // lecture de cache 0,20 $, soit 0,05 fois l'entrée ; écriture 5 minutes 1,25 fois l'entrée).
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
};

// Quatre compteurs facturés séparément : `inputTokens` est l'entrée HORS cache (le champ input_tokens de l'API).
export interface UsageFacture {
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
}

export const modeleConnu = (modele: string): boolean => Object.hasOwn(PRICES, modele);

export function coutUsd(modele: string, usage: UsageFacture): number {
  const prix = Object.hasOwn(PRICES, modele) ? PRICES[modele] : undefined;
  if (!prix) throw new Error(`Modèle sans prix connu : ${modele}`);
  return (
    (usage.inputTokens * prix.input +
      usage.cacheCreationTokens * prix.cacheWrite +
      usage.cacheReadTokens * prix.cacheRead +
      usage.outputTokens * prix.output) /
    1_000_000
  );
}

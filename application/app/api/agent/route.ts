// « Demander à l'agent » (lot IA-7) : route POST plutôt qu'action serveur. Next distribue les actions serveur une à une par client
// (node_modules/next/dist/docs/01-app/02-guides/server-actions.md, « Sequential dispatch on the client ») : une question de 60 s bloquerait
// toutes les autres actions de la page (traiter, relancer). Une route est un fetch ordinaire, en parallèle des actions.
//
// Gardes : le proxy (proxy.ts) protège déjà /api/agent ; la logique (lib/route-agent.ts, appelée pour de vrai par le spec) relit la session
// (401), exige la même origine et un corps JSON (403), borne le corps en octets (413), revalide les entrées (400), puis poserQuestion
// (réglages, quota sous verrous, boucle bornée, journal en codes). Ce fichier ne fait que brancher les dépendances réelles.
//
// Durée (route-segment-config/maxDuration.md de la doc Next 16 embarquée) : la boucle borne elle-même la question à 60 s (DELAI_TOTAL_MS) ;
// 90 s laisse la marge des lectures de base, de la réservation et du journal, sous la durée par défaut d'une fonction Vercel avec Fluid
// compute (300 s, https://vercel.com/docs/functions/configuring-functions/duration, lu le 2026-11-13). Posé pour que la borne soit écrite,
// pas héritée.
//
// Clé : ANTHROPIC_API_KEY du service (décision de Simon, 2026-11-13). Absente ou au modèle : « erreur », aucun appel. maxRetries 0 : un seul
// essai par tour, le délai total reste celui de la boucle.
import Anthropic from '@anthropic-ai/sdk';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { creerPost } from '../../../lib/route-agent.ts';
import type { ClientAgent } from '../../../lib/agent-sav.ts';
import { roleDe } from '../../../../store/reglages.ts';

export const maxDuration = 90;

function clientAnthropic(): ClientAgent | null {
  const cle = process.env.ANTHROPIC_API_KEY?.trim() ?? '';
  if (cle === '' || cle.startsWith('REMPLACER_')) return null;
  return new Anthropic({ apiKey: cle, maxRetries: 0 }) as unknown as ClientAgent;
}

export const POST = creerPost({
  session: async () => (await auth())?.user?.email ?? '',
  autorise: (a) => roleDe(a, autorisee(a), process.env.ADRESSES_ADMIN) !== null,
  db: () => base().db,
  env: process.env,
  client: clientAnthropic,
  estDelai: (e) => e instanceof Anthropic.APIConnectionTimeoutError,
});

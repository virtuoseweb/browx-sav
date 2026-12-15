// Une seule connexion à la base pour tout le serveur de l'application : `ouvrir` de store/db.ts (normalisation de l'URL, refus de
// l'hôte -pooler), gardée sur globalThis pour que le rechargement à chaud de `next dev` n'ouvre pas un client par édition.
// CONNEXIONS_APP connexions (le passage en garde une seule) : les blocs d'une page (Suspense) se lisent en parallèle au lieu de faire la queue
// derrière une seule connexion (mesure du 2026-12-15). L'application ne prend jamais le verrou de session du passage.
import 'server-only';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';

export const CONNEXIONS_APP = 6;
const global = globalThis as typeof globalThis & { baseSav?: Base };

export function base(): Base {
  global.baseSav ??= ouvrir(process.env.DATABASE_URL ?? '', CONNEXIONS_APP);
  return global.baseSav;
}

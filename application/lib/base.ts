// Une seule connexion à la base pour tout le serveur de l'application : `ouvrir` de store/db.ts (normalisation de l'URL, refus de
// l'hôte -pooler), gardée sur globalThis pour que le rechargement à chaud de `next dev` n'ouvre pas un client par édition.
// `ouvrir` tient une seule connexion (max: 1) : les lectures d'une page passent l'une après l'autre, ce qui suffit à une équipe.
import 'server-only';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';

const global = globalThis as typeof globalThis & { baseSav?: Base };

export function base(): Base {
  global.baseSav ??= ouvrir(process.env.DATABASE_URL ?? '');
  return global.baseSav;
}

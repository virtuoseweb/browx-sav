import 'server-only';
// Dossier templates/ du dépôt vu par le serveur de l'application : `next start` tourne dans application/ (process.cwd()). Le
// DOSSIER_MODELES de core/modeles.ts se résout depuis import.meta.url, qui est celui du bundle Turbopack : l'application passe ce dossier à
// chaque lecture de fichier de modèle (store/modeles.ts, core/modeles.ts). Limite : sur Vercel, ces fichiers ne sont pas tracés.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DOSSIER_MODELES_APP = pathToFileURL(`${join(process.cwd(), '..', 'templates')}/`);

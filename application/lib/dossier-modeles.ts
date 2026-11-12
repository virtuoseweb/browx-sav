import 'server-only';
// Dossier templates/ du dépôt vu par le serveur de l'application. Le DOSSIER_MODELES de core/modeles.ts se résout depuis import.meta.url,
// qui est celui du bundle : l'application passe ce dossier à chaque lecture de fichier de modèle (store/modeles.ts, core/modeles.ts).
// `next start` tourne dans application/ : templates/ est à côté (../templates). Sur Vercel, les fichiers sont tracés par
// outputFileTracingIncludes (next.config.ts) à leur chemin relatif à la racine du dépôt ; le dossier de travail de la fonction n'étant pas
// garanti, on retient le premier des deux emplacements qui existe (sinon le premier : la page des modèles affichera l'erreur de lecture).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const candidats = [join(process.cwd(), '..', 'templates'), join(process.cwd(), 'templates')];

export const DOSSIER_MODELES_APP = pathToFileURL(`${candidats.find((d) => existsSync(d)) ?? candidats[0]}/`);

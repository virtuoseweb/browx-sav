// Textes des modèles cités par les cartes « Le service aurait… » (page d'une demande) : un seul chargeur, appelé par la page et par son spec. Sans
// 'server-only' (le spec l'importe) : la page lui passe le dossier templates/ vu par le serveur (lib/dossier-modeles.ts).
// T1 à T9 et F1 à F5 : la version active en base, sinon le fichier (store/modeles.ts contenuActif). T10 à T12 (réponses de suivi émises par le routeur,
// hors des modèles versionnables) : le fichier seul. Un texte illisible vaut null : la carte dit qu'il l'est, jamais un texte supposé.
import { estCodeModele, fichierMessage, lireMd } from '../../core/modeles.ts';
import { MODELES } from '../../core/route/types.ts';
import type { CodeMessage } from '../../core/route/types.ts';
import type { Db } from '../../store/db.ts';
import { contenuActif } from '../../store/modeles.ts';
import type { CarteLue } from '../../store/revue-simulations.ts';

// Codes cités par des cartes : la réponse, puis les réclamations et relances Futurlog.
export const codesDesCartes = (cartes: readonly Pick<CarteLue, 'codeMessage' | 'actions'>[]): string[] =>
  [...new Set(cartes.flatMap((c) => [...(c.codeMessage === null ? [] : [c.codeMessage]), ...c.actions.filter((a) => /^F[1-5]$/.test(a))]))];

const estCodeMessage = (code: string): code is CodeMessage => Object.hasOwn(MODELES, code);

export async function texteDuModele(db: Pick<Db, 'select'>, code: string, dossier: URL): Promise<string | null> {
  try {
    if (estCodeModele(code)) return await contenuActif(db, code, dossier);
    if (estCodeMessage(code)) return lireMd(fichierMessage(code), dossier);
    return null;
  } catch {
    return null;
  }
}

export async function modelesDesCartes(db: Pick<Db, 'select'>, cartes: readonly Pick<CarteLue, 'codeMessage' | 'actions'>[], dossier: URL): Promise<Record<string, string | null>> {
  const codes = codesDesCartes(cartes);
  return Object.fromEntries(await Promise.all(codes.map(async (k) => [k, await texteDuModele(db, k, dossier)] as const)));
}

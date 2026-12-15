// Lancer un passage depuis l'application (docs/application.md §6) : seul module du dépôt qui appelle l'API `workflow_dispatch` de GitHub
// (garde racine : application/lib/declencheur.test.ts). Appel depuis le serveur seulement, jeton `GITHUB_JETON_DECLENCHEUR` (jeton à grain
// fin limité au dépôt, « Actions : lecture et écriture »), jamais dans une réponse, un journal ni une erreur affichée.
// Écriture externe : l'intention est journalisée avant l'appel (store/reglages.ts), l'issue après ; 204 = accepté ; tout autre statut = refus
// sûr ; délai ou réseau = ambigu, jamais réessayé (un second clic relancerait peut-être un second passage, que le verrou en base arrête).
// Pas de `server-only` ici : le fichier est testé par node --test (lib/declencheur.spec.ts) ; seules les Server Actions l'importent.
import { ID_CAMPAGNE } from '../../store/campagnes.ts';
import type { IssueLancement } from '../../store/reglages.ts';

export const URL_DISPATCH = 'https://api.github.com/repos/virtuoseweb/browx-sav/actions/workflows/passage.yml/dispatches';
export const DELAI_DISPATCH_MS = 10_000;

type Env = Record<string, string | undefined>;

// Absent, vide ou au modèle de .env.example : bouton désactivé, avec la raison.
export function jetonDeclencheur(env: Env): string | null {
  const v = env.GITHUB_JETON_DECLENCHEUR?.trim() ?? '';
  return v === '' || v.startsWith('REMPLACER_') ? null : v;
}

// Relance du flux pour un fil (lot L7a) : mode `fil` et l'identifiant du fil Gmail, 16 caractères hexadécimaux (revalidé par le passage).
export interface DemandeFil { mode: 'fil'; fil: string }
// Campagne SAV `relance` (lot L9) : mode `campagne` et l'identifiant entier de la campagne (revalidé par le passage).
export interface DemandeCampagne { mode: 'campagne'; campagne: number }
const FIL_GMAIL = /^[0-9a-f]{16}$/;
type Demande = string | DemandeFil | DemandeCampagne;

// Corps de passage.yml (entrées `mode`, `force` et, pour `fil`, `fil`, pour `campagne`, `campagne` ; .github/workflows/passage.yml) : force = lancé
// tout de suite, hors filtre horaire.
export function corpsDispatch(demande: Demande): string {
  // `planifie` (cron de Vercel, DECLENCHEUR-VERCEL-1215) : jamais forcé, le passage garde son filtre horaire et ne repasse pas un créneau réussi.
  if (demande === 'planifie') return JSON.stringify({ ref: 'main', inputs: { mode: 'planifie', force: 'false' } });
  if (typeof demande === 'string') return JSON.stringify({ ref: 'main', inputs: { mode: demande, force: 'true' } });
  if (demande.mode === 'campagne') return JSON.stringify({ ref: 'main', inputs: { mode: 'campagne', force: 'true', campagne: String(demande.campagne) } });
  return JSON.stringify({ ref: 'main', inputs: { mode: 'fil', force: 'true', fil: demande.fil } });
}

// Une demande sans sa cible valide (mode `fil` ou `campagne` seul, identifiant invalide) : refus sûr, aucun appel.
function cibleInvalide(demande: Demande): boolean {
  if (typeof demande === 'string') return demande === 'fil' || demande === 'campagne';
  if (demande.mode === 'campagne') return !Number.isSafeInteger(demande.campagne) || !ID_CAMPAGNE.test(String(demande.campagne));
  return !FIL_GMAIL.test(demande.fil);
}

export async function lancerPassage(jeton: string, demande: Demande, f: typeof fetch = globalThis.fetch, delaiMs = DELAI_DISPATCH_MS): Promise<IssueLancement> {
  // Les modes `fil` et `campagne` exigent leur cible valide : sinon refus sûr, aucun appel (jamais une relance sans cible ni un identifiant injecté).
  if (cibleInvalide(demande)) return (typeof demande === 'string' ? demande : demande.mode) === 'campagne' ? 'refus_campagne_invalide' : 'refus_fil_invalide';
  let res: Response;
  try {
    res = await f(URL_DISPATCH, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${jeton}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json',
      },
      body: corpsDispatch(demande),
      signal: AbortSignal.timeout(delaiMs),
    });
  } catch {
    return 'ambigu'; // la demande est peut-être arrivée : jamais relancée d'office
  }
  await res.body?.cancel().catch(() => {});
  if (res.status === 204) return 'accepte';
  return res.status >= 500 ? 'ambigu' : `refus_HTTP_${res.status}`;
}

// Cron de Vercel (app/api/cron/passage/route.ts) : Vercel pose `Authorization: Bearer <CRON_SECRET>`. Secret absent ou court : toujours refusé.
export function autoriseCron(entete: string | null, secret: string | undefined): boolean {
  const s = secret?.trim() ?? '';
  return s.length >= 16 && entete === `Bearer ${s}`;
}

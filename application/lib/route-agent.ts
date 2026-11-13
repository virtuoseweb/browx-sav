// Logique de la route POST /api/agent (lot IA-7), séparée de app/api/agent/route.ts pour être appelée pour de vrai par le spec : la route
// ne fait que brancher les dépendances réelles (session Auth.js, droits, base, client Anthropic, prédicat de délai du SDK).
//
// Ordre : session relue (401 sans adresse autorisée), même origine et corps JSON (403, requeteSure), corps borné en octets (413 si
// content-length annonce plus, ou si le flux dépasse en cours de lecture), entrées revalidées (400), puis poserQuestion.
import type { Db } from '../../store/db.ts';
import { entreesAgent, poserQuestion, requeteSure } from './agent-sav.ts';
import type { ClientAgent } from './agent-sav.ts';

export const CORPS_MAX = 4_096; // octets du corps JSON (question de 500 caractères au plus, 4 octets au plus par caractère)

export interface DependancesRoute {
  session(): Promise<string>; // adresse de la session, '' sans session
  autorise(adresse: string): boolean;
  db(): Db;
  env: Record<string, string | undefined>;
  client(): ClientAgent | null;
  estDelai?: (e: unknown) => boolean;
  maintenant?: () => Date;
}

const SANS_CACHE = { 'cache-control': 'no-store' };
const statut = (etat: string, status: number): Response => Response.json({ etat }, { status, headers: SANS_CACHE });

// Corps lu au plus `max` octets ; null au-delà (annoncé ou constaté), jamais lu en entier.
export async function lireCorpsBorne(req: Request, max: number): Promise<string | null> {
  const annonce = req.headers.get('content-length');
  if (annonce !== null && !(Number(annonce) <= max)) return null;
  if (req.body === null) return '';
  const lecteur = req.body.getReader();
  const morceaux: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) {
      await lecteur.cancel();
      return null;
    }
    morceaux.push(value);
  }
  const tout = new Uint8Array(n);
  let i = 0;
  for (const m of morceaux) {
    tout.set(m, i);
    i += m.byteLength;
  }
  return new TextDecoder().decode(tout);
}

export function creerPost(d: DependancesRoute): (req: Request) => Promise<Response> {
  return async (req) => {
    const adresse = await d.session();
    if (adresse === '' || !d.autorise(adresse)) return statut('erreur', 401);
    if (!requeteSure(req.headers, req.url)) return statut('erreur', 403);
    const texte = await lireCorpsBorne(req, CORPS_MAX);
    if (texte === null) return statut('question_invalide', 413);
    let corps: { portee?: unknown; dossierId?: unknown; question?: unknown } = {};
    try {
      const v: unknown = JSON.parse(texte);
      if (typeof v === 'object' && v !== null) corps = v;
    } catch {
      corps = {};
    }
    const e = entreesAgent(corps.portee, corps.dossierId, corps.question);
    if (e === null) return statut('question_invalide', 400);
    const r = await poserQuestion(
      { db: d.db(), env: d.env, client: d.client, maintenant: d.maintenant, bornes: { estDelai: d.estDelai } },
      { auteur: adresse, ...e },
    );
    return Response.json(r, { headers: SANS_CACHE });
  };
}

// Logique de la route POST /api/retouche (« Plus court », « Plus chaleureux », « Dites-lui… » sous le champ Répondre), séparée de
// app/api/retouche/route.ts pour être appelée pour de vrai par le spec, comme lib/route-agent.ts.
// REECRITURE-SANS-BLOCAGE-1222 : une route et non une action serveur, car Next exécute les actions d'une page une à une (« Proposer une réponse » de 30 s
// faisait attendre la réécriture). Ordre : session relue (401), même origine et corps JSON (403), corps borné (413), entrées revalidées, puis l'appel.
// Rien n'est envoyé d'ici : le texte revient dans le champ, modifiable, et l'envoi reste le clic Envoyer (lib/envoi-manuel.ts).
import { blocBaseValidee } from '../../core/base-validee.ts';
import type { FicheValidee } from '../../core/base-validee.ts';
import type { ClientEnquete } from '../../core/enquete.ts';
import type { UsageFacture } from '../../core/prix-claude.ts';
import { CONSIGNE_MAX, TEXTE_RETOUCHE_MAX, estGenreRetouche, fichesProches, retoucher } from '../../core/retouche.ts';
import { requeteSure } from './agent-sav.ts';
import { SIGNATURE_EQUIPE } from './libelles.ts';
import { separerSignature } from './retouche.ts';
import { lireCorpsBorne } from './route-agent.ts';
import { RETOUCHE } from './vocabulaire-retouche.ts';

export const CORPS_RETOUCHE_MAX = 40_000; // octets : texte de 5 000 caractères et consigne de 1 500, 4 octets au plus par caractère, marge du JSON
export const ATTENTE_MESSAGE_MS = 2_500; // le message de la cliente aide, il ne fait jamais attendre

export interface ReponseRetouche { statut: 'ok' | 'refus'; texte: string; message: string }

export interface DependancesRetouche {
  session(): Promise<string>; // adresse de la session, '' sans session
  autorise(adresse: string): boolean;
  client(): ClientEnquete | null;
  fiches(): Promise<FicheValidee[]>;
  messageCliente(dossierId: number, fil: string): Promise<string | null>;
  noterCout(jetons: UsageFacture): Promise<unknown>;
  attenteMessageMs?: number;
}

const rendre = (r: ReponseRetouche, status = 200): Response => Response.json(r, { status, headers: { 'cache-control': 'no-store' } });
const refus = (message: string, status = 200): Response => rendre({ statut: 'refus', texte: '', message }, status);
const texteDe = (v: unknown): string => (typeof v === 'string' ? v : '');

async function auPlus<T>(p: Promise<T>, ms: number, sinon: T): Promise<T> {
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const borne = new Promise<T>((resolve) => { minuteur = setTimeout(() => resolve(sinon), ms); });
  try { return await Promise.race([p.catch(() => sinon), borne]); } finally { clearTimeout(minuteur); }
}

export function creerPostRetouche(d: DependancesRetouche): (req: Request) => Promise<Response> {
  return async (req) => {
    const adresse = await d.session();
    if (adresse === '' || !d.autorise(adresse)) return refus(RETOUCHE.reconnecter, 401);
    if (!requeteSure(req.headers, req.url)) return refus(RETOUCHE.indisponible, 403);
    const brut = await lireCorpsBorne(req, CORPS_RETOUCHE_MAX);
    if (brut === null) return refus(RETOUCHE.tropLong, 413);
    let corps: Record<string, unknown> = {};
    try {
      const v: unknown = JSON.parse(brut);
      if (typeof v === 'object' && v !== null) corps = v as Record<string, unknown>;
    } catch { /* corps illisible : entrées vides, refusées plus bas */ }
    const genre = texteDe(corps.genre);
    if (!estGenreRetouche(genre)) return refus(RETOUCHE.indisponible, 400);
    const consigne = genre === 'consigne' ? texteDe(corps.consigne).slice(0, CONSIGNE_MAX).trim() : '';
    // La signature de l'équipe est mise de côté avant l'appel et remise après : l'IA ne la touche jamais.
    const { corps: texte, signature } = separerSignature(texteDe(corps.texte), SIGNATURE_EQUIPE);
    if (genre === 'consigne' && consigne === '') return refus(RETOUCHE.consigneVide);
    if (texte.trim() === '' && genre !== 'consigne') return refus(RETOUCHE.vide);
    if ([...texte].length > TEXTE_RETOUCHE_MAX) return refus(RETOUCHE.tropLong);
    const client = d.client();
    if (client === null) return refus(RETOUCHE.indisponible);
    const dossierId = typeof corps.dossierId === 'number' && Number.isInteger(corps.dossierId) && corps.dossierId > 0 && corps.dossierId < 1e9 ? corps.dossierId : null;
    const [fiches, messageCliente] = genre !== 'consigne' ? [[] as FicheValidee[], null] : await Promise.all([
      d.fiches().catch((): FicheValidee[] => []),
      dossierId === null ? null : auPlus(d.messageCliente(dossierId, texteDe(corps.fil)), d.attenteMessageMs ?? ATTENTE_MESSAGE_MS, null),
    ]);
    const proches = fichesProches(fiches, consigne, messageCliente ?? '');
    const bloc = blocBaseValidee(proches);
    const r = await retoucher(client, {
      texte, genre, consigne, messageCliente, base: bloc?.texte ?? null,
      texteBase: bloc === null ? '' : proches.filter((x) => bloc.ids.includes(x.id)).map((x) => `${x.question}\n${x.reponse}`).join('\n'),
    });
    await d.noterCout(r.usage).catch(() => false);
    if (r.issue !== 'ok') return refus(r.issue === 'delai' ? RETOUCHE.delai : r.issue === 'trop_long' ? RETOUCHE.tropLong : RETOUCHE.indisponible);
    const message = [RETOUCHE.fait[genre], ...(r.aVerifier.length > 0 ? [RETOUCHE.aVerifier(r.aVerifier)] : []), ...(r.lienRetire ? [RETOUCHE.lienRetire] : [])].join(' ');
    return rendre({ statut: 'ok', texte: `${r.texte}${signature}`, message });
  };
}

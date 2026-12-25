// Écritures du support Futurlog : CreateSupportRequest et ReplySupportRequest, rien d'autre (docs/flux-ou-est-mon-colis.md §6,
// documentation technique Futurlog lue le 2026-11-10, relue le 2026-12-25 : les deux acceptent des pièces jointes). Réservé aux tickets de test pilotés (jobs/ticket-essai.ts), avec l'accord
// de Simon ticket par ticket : ni le passage ni le mode brouillon n'importent ce module (test sur les sources).
// Authentification par en-têtes (mode 2). Réponses toujours en HTTP 200 : succès = absence d'Error ; LogId gardé.
// Aucun réessai : la doc prévient que deux appels créent deux tickets. Une issue inconnue (coupure, 5xx, n° absent) est
// « ticket_ambigu » : vérifier dans MyFuturLog, jamais rejouer.
import { ErreurAuthFuturlog, ErreurFuturlog, numerosDuTitre } from './futurlog.ts';
import type { ConfigFuturlog } from './futurlog.ts';
import { PIECES_FUTURLOG_MAX, PIECES_FUTURLOG_TOTAL_OCTETS, PIECE_FUTURLOG_MAX_OCTETS } from '../core/pieces-futurlog.ts';

const DELAI_MAX_APPEL_MS = 30_000;
const DELAI_MAX_AVEC_PIECES_MS = 180_000; // jusqu'à 50 Mo à envoyer : trop court, un envoi réussi serait dit incertain
const CODES_AUTH = new Set(['E_UNKNOWN_USER_OR_KEY', 'E_METHOD_NOT_ALLOWED', 'E_UNKNOWN_MERCHANT']);
const CODE_SUR = /^[A-Za-z0-9_]{1,60}$/;
const TYPES_PERMIS = /\.(?:png|jpg|pdf|csv|txt)$/i; // types de pièces acceptés par Futurlog

export interface PieceTicket {
  nom: string; // FileName, extension comprise
  contenu: Uint8Array;
}

export interface DemandeTicket {
  sujet: string; // Subject, 200 caractères au plus ; le n° de la commande y est ajouté s'il manque (sujetAvecCommande)
  message: string; // Message, 10 000 caractères au plus
  commande: string; // '#15400' ; liée sans « # » (LinkedEntities, Type order)
  pieces: PieceTicket[]; // 10 au plus, 10 Mo chacune (core/pieces-futurlog.ts)
}

const refus = (code: string): ErreurFuturlog => new ErreurFuturlog(0, `Futurlog support : demande refusée avant l'appel (${code})`, code);

function controlerPieces(pieces: PieceTicket[]): void {
  if (pieces.length > PIECES_FUTURLOG_MAX) throw refus('pieces_trop_nombreuses');
  for (const p of pieces) {
    if (!TYPES_PERMIS.test(p.nom) || p.nom.length > 255) throw refus('piece_type_refuse');
    if (p.contenu.byteLength > PIECE_FUTURLOG_MAX_OCTETS) throw refus('piece_trop_lourde');
  }
  if (pieces.reduce((n, p) => n + p.contenu.byteLength, 0) > PIECES_FUTURLOG_TOTAL_OCTETS) throw refus('pieces_trop_lourdes');
}

const pieces = (liste: PieceTicket[]) => liste.map((p) => ({ FileName: p.nom, ContentBase64: Buffer.from(p.contenu).toString('base64') }));

// POST unique. Corps rendu : Data, ou erreur au code sûr (jamais le Message libre de Futurlog).
async function ecrire(config: ConfigFuturlog, methode: string, corps: Record<string, unknown>): Promise<{ data: unknown; logId: number | null }> {
  const appeler = config.fetch ?? globalThis.fetch;
  const url = `${config.baseUrl.replace(/\/+$/, '')}/v2/Support/${methode}/${encodeURIComponent(config.merchantCode)}`;
  let res: Response;
  try {
    res = await appeler(url, {
      method: 'POST',
      headers: { 'X-FuturLog-Login': config.login, 'X-FuturLog-Key': config.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(corps),
      signal: AbortSignal.timeout(corps.Attachments === undefined ? DELAI_MAX_APPEL_MS : DELAI_MAX_AVEC_PIECES_MS),
    });
  } catch {
    throw new ErreurFuturlog(0, 'Futurlog support : réseau coupé, issue inconnue', 'ticket_ambigu');
  }
  if (res.status === 401 || res.status === 403) throw new ErreurAuthFuturlog(res.status, `Futurlog HTTP ${res.status}`, `HTTP_${res.status}`);
  if (res.status >= 500) throw new ErreurFuturlog(res.status, `Futurlog HTTP ${res.status}, issue inconnue`, 'ticket_ambigu');
  if (!res.ok) throw new ErreurFuturlog(res.status, `Futurlog HTTP ${res.status}`, `HTTP_${res.status}`);
  const r = (await res.json().catch(() => null)) as { Data?: unknown; LogId?: unknown; Error?: unknown } | null;
  if (r === null || typeof r !== 'object') throw new ErreurFuturlog(200, 'Futurlog support : réponse illisible', 'ticket_ambigu');
  const logId = typeof r.LogId === 'number' ? r.LogId : null;
  if (r.Error !== undefined && r.Error !== null) {
    const brut = typeof r.Error === 'object' ? (r.Error as { Code?: unknown }).Code : undefined;
    const code = typeof brut === 'string' && CODE_SUR.test(brut) ? brut : 'inconnue';
    const classe = CODES_AUTH.has(code) ? ErreurAuthFuturlog : ErreurFuturlog;
    throw new classe(200, `Futurlog a refusé la demande (${code})`, code, logId);
  }
  return { data: r.Data, logId };
}

// Titre envoyé (Simon, 2026-11-23 : « les tickets futurlog créer dans le titre doivent tjr inclure le numéro de commande en lien ») : le n° de la commande
// liée y figure TOUJOURS, une seule fois. Lu par numerosDuTitre (formes sûres de connectors/futurlog.ts) : déjà présent, le titre part tel quel ; absent, il
// est préfixé « Commande n° 15400 : » (style des objets des modèles F*, templates/futurlog-*.md), tronqué à SUJET_MAX ; un AUTRE n° dans le titre : refus.
const SUJET_MAX = 200;
export function sujetAvecCommande(sujet: string, commande: string): string {
  const lus = numerosDuTitre(sujet);
  if (lus.some((n) => n !== commande)) throw refus('sujet_autre_commande');
  if (lus.includes(commande)) return sujet;
  return `Commande n° ${commande.slice(1)} : ${sujet.trim()}`.slice(0, SUJET_MAX).trimEnd();
}

// Crée un ticket ; rend son n° (Data, long) et le LogId. Sans n° lisible : ticket_ambigu (le ticket existe peut-être).
export async function creerTicket(config: ConfigFuturlog, d: DemandeTicket): Promise<{ ticket: string; logId: number | null }> {
  if (d.sujet.trim() === '') throw refus('sujet_vide');
  if (d.sujet.length > SUJET_MAX) throw refus('sujet_trop_long');
  if (d.message.trim() === '') throw refus('message_vide');
  if (d.message.length > 10_000) throw refus('message_trop_long');
  if (!/^#\d{5}$/.test(d.commande)) throw refus('commande_invalide');
  const sujet = sujetAvecCommande(d.sujet, d.commande);
  controlerPieces(d.pieces);
  const { data, logId } = await ecrire(config, 'CreateSupportRequest', {
    Subject: sujet,
    Message: d.message,
    ...(d.pieces.length > 0 ? { Attachments: pieces(d.pieces) } : {}),
    LinkedEntities: [{ Reference: d.commande.slice(1), Type: 'order' }],
  });
  const ticket = typeof data === 'number' && Number.isSafeInteger(data) && data > 0 ? String(data)
    : typeof data === 'string' && /^\d{1,19}$/.test(data) ? data : null;
  if (ticket === null) throw new ErreurFuturlog(200, 'Futurlog support : ticket sans n° lisible', 'ticket_ambigu', logId);
  return { ticket, logId };
}

// Répond dans un ticket existant (rouvre un ticket résolu ; un ticket clos est refusé). Succès : Data vrai.
export async function repondreTicket(config: ConfigFuturlog, ticket: string, message: string, liste: PieceTicket[] = []): Promise<{ logId: number | null }> {
  if (!/^\d{1,15}$/.test(ticket)) throw refus('ticket_invalide');
  if (message.trim() === '' || message.length > 10_000) throw refus('message_invalide');
  controlerPieces(liste);
  const { data, logId } = await ecrire(config, 'ReplySupportRequest', {
    TicketId: Number(ticket),
    Message: message,
    ...(liste.length > 0 ? { Attachments: pieces(liste) } : {}),
  });
  if (data !== true) throw new ErreurFuturlog(200, 'Futurlog support : réponse non acceptée', 'reponse_refusee', logId);
  return { logId };
}

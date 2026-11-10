// Brouillons Gmail du mode brouillon (tests réels pilotés, Simon, 2026-11-10) : drafts.create, drafts.get et drafts.delete,
// rien d'autre ; aucune fonction d'envoi. Portée : gmail.modify (ou gmail.compose).
// Sûreté par construction : le brouillon n'a qu'un destinataire, la boîte SAV elle-même (From et To), jamais l'adresse d'une
// cliente ; il est rangé dans le fil d'origine (threadId, In-Reply-To et References sur le Message-ID du dernier message client,
// objet « Re: <objet> », guide Gmail threads) ; son corps commence par LIGNE_TEST. Un clic sur « Envoyer » ne l'enverrait
// qu'à la boîte. La suppression relit le brouillon et refuse tout brouillon qui n'a pas ces deux marques.
import { randomBytes } from 'node:crypto';
import { ErreurGmail, codeErreur, decoderMessage, delaiRetryAfter } from './gmail.ts';
import type { FilGmail, MessageGmail } from './gmail.ts';
import type { CodeMessage } from '../core/route/types.ts';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const CRLF = '\r\n';

export const LIGNE_TEST = '[BROUILLON DE TEST DU SAV AUTOMATIQUE · NE PAS ENVOYER]';
export const reessaisBrouillons = { max: 3, attenteBaseMs: 500 }; // lecture et suppression seulement, jamais la création

export interface ConfigBrouillons {
  token: string;
  boite: string; // adresse de la boîte SAV : seul destinataire possible
  fetch?: typeof fetch; // injectable pour les tests ; sinon le fetch global
}

export interface PieceBrouillon {
  nom: string;
  type: string;
  contenu: Uint8Array;
}

export interface DemandeBrouillon {
  filId: string;
  messageIdClient: string; // en-tête Message-ID du dernier message client, « <…> »
  objetOrigine: string;
  code: CodeMessage;
  fichier: string; // modèle rendu (templates/)
  texte: string; // texte rendu du modèle
  pieces: PieceBrouillon[];
}

export const corpsDuBrouillon = (code: CodeMessage, fichier: string, texte: string): string =>
  `${LIGNE_TEST}\nRéponse prévue pour la cliente de ce fil (modèle ${code}, ${fichier}) :\n\n${texte}`;

// « Re: <objet d'origine> », les « Re: » de tête dédoublonnés ; aucun retour à la ligne (injection d'en-tête).
export function objetDeReponse(objet: string): string {
  const sans = objet.replace(/[\r\n]+/g, ' ').trim().replace(/^(?:re\s*:\s*)+/i, '');
  return `Re: ${sans}`.trim();
}

// RFC 2047 : mots encodés en base64, chacun de 45 octets au plus, sans couper un caractère.
function encoderEntete(valeur: string): string {
  if (/^[\x20-\x7e]*$/.test(valeur)) return valeur;
  const mots: string[] = [];
  let courant = '';
  for (const c of valeur) {
    if (Buffer.byteLength(courant + c) > 45) {
      mots.push(courant);
      courant = '';
    }
    courant += c;
  }
  if (courant !== '') mots.push(courant);
  return mots.map((m) => `=?UTF-8?B?${Buffer.from(m, 'utf8').toString('base64')}?=`).join(`${CRLF} `);
}

const base64Lignes = (octets: Uint8Array): string => Buffer.from(octets).toString('base64').replace(/.{1,76}/g, (l) => `${l}${CRLF}`);
const nomSur = (nom: string): string => nom.replace(/[^A-Za-z0-9._-]/g, '_');

// Message RFC 2822 du brouillon. Les adresses ne viennent que de `boite` : la demande n'a aucun champ destinataire.
export function construireMime(boite: string, d: DemandeBrouillon, frontiere = `sav-${randomBytes(12).toString('hex')}`): string {
  if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[a-z]{2,}$/i.test(boite)) throw new ErreurGmail(0, 'boîte SAV invalide', 'boite_invalide');
  if (!/^<[^<>\s]+>$/.test(d.messageIdClient)) throw new ErreurGmail(0, 'Message-ID du client illisible', 'message_id_invalide');
  const tete = [
    `From: ${boite}`,
    `To: ${boite}`,
    `Subject: ${encoderEntete(objetDeReponse(d.objetOrigine))}`,
    `In-Reply-To: ${d.messageIdClient}`,
    `References: ${d.messageIdClient}`,
    'MIME-Version: 1.0',
  ];
  const texte = [
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lignes(Buffer.from(corpsDuBrouillon(d.code, d.fichier, d.texte), 'utf8')),
  ].join(CRLF);
  if (d.pieces.length === 0) return [...tete, texte].join(CRLF);
  const parties = [
    texte,
    ...d.pieces.map((p) => [
      `Content-Type: ${p.type}; name="${nomSur(p.nom)}"`,
      `Content-Disposition: attachment; filename="${nomSur(p.nom)}"`,
      'Content-Transfer-Encoding: base64',
      '',
      base64Lignes(p.contenu),
    ].join(CRLF)),
  ];
  return [
    ...tete,
    `Content-Type: multipart/mixed; boundary="${frontiere}"`,
    '',
    ...parties.map((p) => `--${frontiere}${CRLF}${p}`),
    `--${frontiere}--`,
    '',
  ].join(CRLF);
}

const attendre = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// Un appel. POST (création) : jamais de réessai, un 5xx ou une coupure peut avoir créé le brouillon. GET et DELETE :
// réessais sur réseau, 429 et 5xx. Rend le corps JSON, ou null pour 204 et 404 (brouillon absent).
async function appeler(c: ConfigBrouillons, methode: 'GET' | 'POST' | 'DELETE', url: string, corps?: unknown): Promise<unknown> {
  const f = c.fetch ?? globalThis.fetch;
  const max = methode === 'POST' ? 0 : reessaisBrouillons.max;
  const entetes: Record<string, string> = { authorization: `Bearer ${c.token}` };
  if (corps !== undefined) entetes['content-type'] = 'application/json';
  for (let tentative = 0; ; tentative++) {
    let res: Response | null = null;
    try {
      res = await f(url, { method: methode, headers: entetes, body: corps === undefined ? undefined : JSON.stringify(corps) });
    } catch {
      if (tentative >= max) throw new ErreurGmail(0, 'réseau indisponible', methode === 'POST' ? 'creation_ambigue' : 'reseau');
    }
    if (res) {
      if (res.status === 204 || (res.status === 404 && methode !== 'POST')) return null;
      if (res.ok) return res.json().catch(() => {
        throw new ErreurGmail(res.status, 'réponse illisible', 'forme_inattendue');
      });
      if (!(res.status === 429 || res.status >= 500) || tentative >= max) {
        const code = codeErreur(await res.json().catch(() => null));
        throw new ErreurGmail(res.status, `Gmail HTTP ${res.status} (${code})`, code);
      }
      const apres = delaiRetryAfter(res.headers.get('retry-after'));
      if (apres !== null) {
        await attendre(apres);
        continue;
      }
    }
    await attendre(reessaisBrouillons.attenteBaseMs * 2 ** tentative);
  }
}

// drafts.create : POST users/me/drafts { message: { raw, threadId } }. `threadId` rendu : celui où Gmail a rangé le brouillon.
export async function creerBrouillon(c: ConfigBrouillons, d: DemandeBrouillon): Promise<{ id: string; threadId: string | null }> {
  const raw = Buffer.from(construireMime(c.boite, d), 'utf8').toString('base64url');
  const r = (await appeler(c, 'POST', `${API}/drafts`, { message: { raw, threadId: d.filId } })) as
    { id?: unknown; message?: { threadId?: unknown } } | null;
  if (typeof r?.id !== 'string' || r.id === '') throw new ErreurGmail(200, 'brouillon sans identifiant', 'creation_ambigue');
  return { id: r.id, threadId: typeof r.message?.threadId === 'string' ? r.message.threadId : null };
}

// drafts.get (format full) : le message du brouillon décodé, ou null s'il n'existe plus.
export async function lireBrouillon(c: ConfigBrouillons, id: string): Promise<MessageGmail | null> {
  const r = (await appeler(c, 'GET', `${API}/drafts/${encodeURIComponent(id)}?format=full`)) as { message?: unknown } | null;
  if (r === null) return null;
  if (typeof r.message !== 'object' || r.message === null) throw new ErreurGmail(200, 'brouillon illisible', 'forme_inattendue');
  return decoderMessage(r.message as Parameters<typeof decoderMessage>[0]);
}

// Nos brouillons : un seul destinataire, la boîte, aucune copie, et le texte commence par la ligne de test.
export function estANous(boite: string, m: MessageGmail): boolean {
  return m.a.length === 1 && m.a[0]!.adresse === boite.toLowerCase() && !m.entetes.cc && m.texte.startsWith(LIGNE_TEST);
}

// drafts.delete après relecture : 'absent' si le brouillon n'existe plus ; refus (brouillon_etranger) sans DELETE sinon.
export async function supprimerBrouillon(c: ConfigBrouillons, id: string): Promise<'supprime' | 'absent'> {
  const m = await lireBrouillon(c, id);
  if (m === null) return 'absent';
  if (!estANous(c.boite, m)) throw new ErreurGmail(0, 'brouillon qui n\'est pas un brouillon de test du service', 'brouillon_etranger');
  await appeler(c, 'DELETE', `${API}/drafts/${encodeURIComponent(id)}`);
  return 'supprime';
}

// Fil sans nos brouillons de test (libellé DRAFT et ligne de test) : un brouillon du service n'est ni un message de l'équipe
// ni un message client. Les brouillons écrits par l'équipe restent.
export function sansNosBrouillons(fil: FilGmail): FilGmail {
  return { ...fil, messages: fil.messages.filter((m) => !(m.labelIds.includes('DRAFT') && m.texte.startsWith(LIGNE_TEST))) };
}

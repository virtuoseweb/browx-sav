// Brouillons Gmail du mode brouillon (tests réels pilotés, Simon, 2026-11-10) : drafts.create, drafts.get, drafts.delete
// et users.getProfile (lecture), rien d'autre ; aucune fonction d'envoi. Portée : gmail.modify (ou gmail.compose).
// Sûreté par construction : le brouillon n'a qu'un destinataire, la boîte SAV elle-même (From et To), jamais l'adresse d'une
// cliente ; il est rangé dans le fil d'origine (threadId, In-Reply-To et References sur le Message-ID du dernier message client,
// objet « Re: <objet> », guide Gmail threads) ; son corps commence par LIGNE_TEST. Un clic sur « Envoyer » ne l'enverrait
// qu'à la boîte. La suppression relit le brouillon et refuse tout brouillon qui n'a pas ces marques, ou dont le texte relu n'a
// plus l'empreinte enregistrée à la création (HMAC à clé du corps normalisé, brouillons.empreinte). users.getProfile sert
// jobs/nettoyer.ts à vérifier que le jeton est bien celui de la boîte.
import { randomBytes } from 'node:crypto';
import { hmac } from '../core/hachage.ts';
import { ErreurGmail, codeErreur, decoderMessage, delaiRetryAfter } from './gmail.ts';
import type { FilGmail, MessageGmail } from './gmail.ts';
import type { CodeMessage } from '../core/route/types.ts';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const API_FICHIERS = 'https://gmail.googleapis.com/upload/gmail/v1/users/me';
export const CRLF = '\r\n'; // repris par connectors/gmail-envoi.ts

export const LIGNE_TEST = '[BROUILLON DE TEST DU SAV AUTOMATIQUE · NE PAS ENVOYER]';
export const LIGNE_MANUEL = '[MESSAGE DE L\'ÉQUIPE EN ATTENTE D\'ENVOI PAR LE SAV · NE PAS ENVOYER D\'ICI]';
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

// Message manuel : la ligne marqueur, une ligne vide, puis le texte de l'équipe tel que saisi.
export const corpsDuManuel = (texte: string): string => `${LIGNE_MANUEL}\n\n${texte}`;

// Normalisation appliquée des deux côtés de l'empreinte, au corps construit comme au texte relu par drafts.get : Gmail peut
// rendre le texte en CRLF et toucher aux espaces de fin de ligne ; decoderMessage retire les blancs de tête et de fin ; une
// lettre accentuée peut revenir décomposée (NFC). Tout autre changement, un mot, une ligne, une ponctuation, change l'empreinte.
export const normaliserTexte = (t: string): string =>
  t.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n').trim().normalize('NFC');

// Empreinte du corps d'un brouillon : HMAC-SHA256 à clé (core/hachage.ts, SAV_CLE_HACHAGE) du texte normalisé, seule trace du
// texte en base (brouillons.empreinte). Le corps porte le prénom : un sha256 nu se retrouverait par dictionnaire de prénoms.
// Même fonction à la création (jobs/brouillons.ts) et à la vérification (estANous).
export const empreinteTexte = (t: string): string => hmac(normaliserTexte(t));

// « Re: <objet d'origine> », les « Re: » de tête dédoublonnés ; aucun retour à la ligne (injection d'en-tête).
export function objetDeReponse(objet: string): string {
  const sans = objet.replace(/[\r\n]+/g, ' ').trim().replace(/^(?:re\s*:\s*)+/i, '');
  return `Re: ${sans}`.trim();
}

// RFC 2047 : mots encodés en base64, chacun de 45 octets au plus, sans couper un caractère.
export function encoderEntete(valeur: string): string {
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

export const base64Lignes = (octets: Uint8Array): string => Buffer.from(octets).toString('base64').replace(/.{1,76}/g, (l) => `${l}${CRLF}`);
export const nomSur = (nom: string): string => nom.replace(/[^A-Za-z0-9._-]/g, '_');

// En-têtes et partie texte du brouillon, communs aux deux sortes. Les adresses ne viennent que de `boite`.
function enteteBrouillon(boite: string, messageIdClient: string, objetOrigine: string): string[] {
  if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[a-z]{2,}$/i.test(boite)) throw new ErreurGmail(0, 'boîte SAV invalide', 'boite_invalide');
  if (!/^<[^<>\s]+>$/.test(messageIdClient)) throw new ErreurGmail(0, 'Message-ID du client illisible', 'message_id_invalide');
  return [
    `From: ${boite}`,
    `To: ${boite}`,
    `Subject: ${encoderEntete(objetDeReponse(objetOrigine))}`,
    `In-Reply-To: ${messageIdClient}`,
    `References: ${messageIdClient}`,
    'MIME-Version: 1.0',
  ];
}

const partieTexte = (corps: string): string => [
  'Content-Type: text/plain; charset=UTF-8',
  'Content-Transfer-Encoding: base64',
  '',
  base64Lignes(Buffer.from(corps, 'utf8')),
].join(CRLF);

// Message RFC 2822 du brouillon. Les adresses ne viennent que de `boite` : la demande n'a aucun champ destinataire.
export function construireMime(boite: string, d: DemandeBrouillon, frontiere = `sav-${randomBytes(12).toString('hex')}`): string {
  const tete = enteteBrouillon(boite, d.messageIdClient, d.objetOrigine);
  const texte = partieTexte(corpsDuBrouillon(d.code, d.fichier, d.texte));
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

export interface DemandeManuel {
  filId: string;
  messageIdClient: string; // en-tête Message-ID du dernier message client, « <…> »
  objetOrigine: string;
  texte: string; // texte écrit par l'équipe, sans la ligne marqueur
  // Documents fabriqués par l'application (FACTURES-1219), attestations, fichiers choisis par l'équipe (DOCUMENTS-EQUIPE-1228).
  pieces?: PieceBrouillon[];
}

// Message RFC 2822 du brouillon manuel : From = To = la boîte, corps = LIGNE_MANUEL puis le texte, puis les documents joints. Jamais d'adresse de cliente.
export function construireMimeManuel(boite: string, d: DemandeManuel, frontiere = `sav-${randomBytes(12).toString('hex')}`): string {
  const tete = enteteBrouillon(boite, d.messageIdClient, d.objetOrigine);
  const texte = partieTexte(corpsDuManuel(d.texte));
  const pieces = d.pieces ?? [];
  if (pieces.length === 0) return [...tete, texte].join(CRLF);
  const parties = [
    texte,
    ...pieces.map((p) => [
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
    ...parties.map((x) => `--${frontiere}${CRLF}${x}`),
    `--${frontiere}--`,
    '',
  ].join(CRLF);
}

// DOCUMENTS-EQUIPE-1228 : au-delà de cette taille, le message part par l'adresse /upload de Gmail, en deux parties (l'objet JSON, puis le message tel quel). Google
// documente 36 700 160 octets pour /upload (drafts.create et l'envoi, document de découverte gmail v1) et aucune limite pour le champ JSON `raw`, qui grossit encore
// d'un tiers : seuil prudent. En dessous, rien ne change. https://developers.google.com/workspace/gmail/api/guides/uploads
export const MIME_JSON_MAX = 2_000_000;
export function corpsEnDeuxParties(objet: unknown, mime: string, frontiere = `sav-corps-${randomBytes(12).toString('hex')}`): { type: string; octets: Uint8Array<ArrayBuffer> } {
  const texte = `--${frontiere}${CRLF}Content-Type: application/json; charset=UTF-8${CRLF}${CRLF}${JSON.stringify(objet)}${CRLF}`
    + `--${frontiere}${CRLF}Content-Type: message/rfc822${CRLF}${CRLF}${mime}${CRLF}--${frontiere}--${CRLF}`;
  return { type: `multipart/related; boundary=${frontiere}`, octets: new Uint8Array(Buffer.from(texte, 'utf8')) };
}

const attendre = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// Un appel. POST (création) : jamais de réessai, un 5xx ou une coupure peut avoir créé le brouillon. GET et DELETE :
// réessais sur réseau, 429 et 5xx. Rend le corps JSON, ou null pour 204 et 404 (brouillon absent).
async function appeler(c: ConfigBrouillons, methode: 'GET' | 'POST' | 'DELETE', url: string, corps?: unknown, lourd?: { type: string; octets: Uint8Array<ArrayBuffer> }): Promise<unknown> {
  const f = c.fetch ?? globalThis.fetch;
  const max = methode === 'POST' ? 0 : reessaisBrouillons.max;
  const entetes: Record<string, string> = { authorization: `Bearer ${c.token}` };
  if (lourd !== undefined) entetes['content-type'] = lourd.type;
  else if (corps !== undefined) entetes['content-type'] = 'application/json';
  for (let tentative = 0; ; tentative++) {
    let res: Response | null = null;
    try {
      res = await f(url, { method: methode, headers: entetes, body: lourd?.octets ?? (corps === undefined ? undefined : JSON.stringify(corps)) });
    } catch {
      if (tentative >= max) throw new ErreurGmail(0, 'réseau indisponible', methode === 'POST' ? 'creation_ambigue' : 'reseau');
    }
    if (res) {
      if (res.status === 204 || (res.status === 404 && methode !== 'POST')) return null;
      // 2xx illisible : sur la création, le brouillon existe peut-être (creation_ambigue, compté par jobs/nettoyer.ts).
      if (res.ok) return res.json().catch(() => {
        throw new ErreurGmail(res.status, 'réponse illisible', methode === 'POST' ? 'creation_ambigue' : 'forme_inattendue');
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

// drafts.create : POST users/me/drafts { message: { raw, threadId } } (gros message : MIME_JSON_MAX). `threadId` rendu : celui où Gmail a rangé le brouillon.
async function creer(c: ConfigBrouillons, mime: string, filId: string): Promise<{ id: string; threadId: string | null }> {
  const r = (await (Buffer.byteLength(mime) > MIME_JSON_MAX
    ? appeler(c, 'POST', `${API_FICHIERS}/drafts?uploadType=multipart`, undefined, corpsEnDeuxParties({ message: { threadId: filId } }, mime))
    : appeler(c, 'POST', `${API}/drafts`, { message: { raw: Buffer.from(mime, 'utf8').toString('base64url'), threadId: filId } }))) as
    { id?: unknown; message?: { threadId?: unknown } } | null;
  if (typeof r?.id !== 'string' || r.id === '') throw new ErreurGmail(200, 'brouillon sans identifiant', 'creation_ambigue');
  return { id: r.id, threadId: typeof r.message?.threadId === 'string' ? r.message.threadId : null };
}

export const creerBrouillon = (c: ConfigBrouillons, d: DemandeBrouillon): Promise<{ id: string; threadId: string | null }> =>
  creer(c, construireMime(c.boite, d), d.filId);

// Brouillon manuel (lot L6) : création depuis le seul module applicatif de l'envoi manuel (liste blanche, gmail-brouillons.test.ts).
export const creerBrouillonManuel = (c: ConfigBrouillons, d: DemandeManuel): Promise<{ id: string; threadId: string | null }> =>
  creer(c, construireMimeManuel(c.boite, d), d.filId);

// Message d'un brouillon relu, avec le fil où Gmail l'a rangé (threadId du brouillon : jobs/actions.ts le compare au fil de la ligne manuelle).
export interface BrouillonLu extends MessageGmail {
  threadId: string | null;
}

// drafts.get (format full) : le message du brouillon décodé, ou null s'il n'existe plus. L'en-tête Bcc est relu par son nom
// dans les en-têtes bruts : estANous ne dépend pas de la liste blanche de connectors/gmail.ts.
export async function lireBrouillon(c: ConfigBrouillons, id: string): Promise<BrouillonLu | null> {
  const r = (await appeler(c, 'GET', `${API}/drafts/${encodeURIComponent(id)}?format=full`)) as { message?: unknown } | null;
  if (r === null) return null;
  if (typeof r.message !== 'object' || r.message === null) throw new ErreurGmail(200, 'brouillon illisible', 'forme_inattendue');
  const brut = r.message as Parameters<typeof decoderMessage>[0] & { threadId?: unknown };
  const m = decoderMessage(brut);
  const bcc = brut.payload?.headers?.find((h) => h.name.toLowerCase() === 'bcc')?.value;
  const threadId = typeof brut.threadId === 'string' ? brut.threadId : null;
  return { ...(bcc === undefined || 'bcc' in m.entetes ? m : { ...m, entetes: { ...m.entetes, bcc } }), threadId };
}

// users.getProfile : adresse de la boîte du jeton, en minuscules.
export async function lireProfil(c: ConfigBrouillons): Promise<string> {
  const r = (await appeler(c, 'GET', `${API}/profile`)) as { emailAddress?: unknown } | null;
  if (typeof r?.emailAddress !== 'string' || r.emailAddress === '') throw new ErreurGmail(200, 'profil illisible', 'forme_inattendue');
  return r.emailAddress.trim().toLowerCase();
}

// Nos brouillons : un seul destinataire, la boîte, aucune copie ni copie cachée, un texte qui commence par la ligne de test et
// dont l'empreinte est celle enregistrée à la création (un brouillon retouché depuis, même d'une ligne, n'est plus le nôtre).
export function estANous(boite: string, m: MessageGmail, empreinte: string | null): boolean {
  return m.a.length === 1 && m.a[0]!.adresse === boite.toLowerCase() && !m.entetes.cc && !m.entetes.bcc
    && m.texte.startsWith(LIGNE_TEST) && empreinte !== null && empreinteTexte(m.texte) === empreinte;
}

// Brouillon manuel : un seul destinataire, la boîte, aucune copie ni copie cachée, un texte qui commence par LIGNE_MANUEL. Rend le texte de
// l'équipe (sans la ligne marqueur, normalisé), null si la ligne marqueur manque.
export function texteDuManuel(m: MessageGmail): string | null {
  return m.texte.startsWith(LIGNE_MANUEL) ? normaliserTexte(m.texte.slice(LIGNE_MANUEL.length)) : null;
}

// Même garde que estANous : le texte relu (sans la ligne marqueur) doit avoir l'empreinte enregistrée à l'écriture ; un brouillon retouché
// depuis, même d'un mot, n'est plus celui qu'on a écrit et ne part pas.
export function estManuel(boite: string, m: MessageGmail, empreinte: string | null): boolean {
  const texte = texteDuManuel(m);
  return m.a.length === 1 && m.a[0]!.adresse === boite.toLowerCase() && !m.entetes.cc && !m.entetes.bcc
    && texte !== null && empreinte !== null && empreinteTexte(texte) === empreinte;
}

// drafts.delete après relecture : 'absent' si le brouillon n'existe plus ; refus (brouillon_etranger) sans DELETE sinon.
async function supprimerSi(c: ConfigBrouillons, id: string, nous: (m: MessageGmail) => boolean, refus: string): Promise<'supprime' | 'absent'> {
  const m = await lireBrouillon(c, id);
  if (m === null) return 'absent';
  if (!nous(m)) throw new ErreurGmail(0, refus, 'brouillon_etranger');
  await appeler(c, 'DELETE', `${API}/drafts/${encodeURIComponent(id)}`);
  return 'supprime';
}

export const supprimerBrouillon = (c: ConfigBrouillons, id: string, empreinte: string | null): Promise<'supprime' | 'absent'> =>
  supprimerSi(c, id, (m) => estANous(c.boite, m, empreinte), 'brouillon qui n\'est pas un brouillon de test du service');

// Suppression d'un brouillon manuel : application (annulation) et jobs/actions.ts (après l'envoi), liste blanche.
export const supprimerBrouillonManuel = (c: ConfigBrouillons, id: string, empreinte: string | null): Promise<'supprime' | 'absent'> =>
  supprimerSi(c, id, (m) => estManuel(c.boite, m, empreinte), 'brouillon qui n\'est pas un message manuel du service');

// Fil sans nos brouillons (libellé DRAFT et ligne de test ou ligne manuelle) : un brouillon du service n'est ni un message de l'équipe
// ni un message client. Les brouillons écrits par l'équipe restent.
export function sansNosBrouillons(fil: FilGmail): FilGmail {
  return {
    ...fil,
    messages: fil.messages.filter((m) => !(m.labelIds.includes('DRAFT') && (m.texte.startsWith(LIGNE_TEST) || m.texte.startsWith(LIGNE_MANUEL)))),
  };
}

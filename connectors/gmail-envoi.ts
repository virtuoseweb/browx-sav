// Envoi Gmail du service : messages.send (POST users/me/messages/send), rien d'autre ; seul module des connecteurs à envoyer
// (liste blanche, jobs/passage.test.ts), appelé seulement par jobs/actions.ts : réponses aux clients (envoyerMessage) et courrier
// interne, alertes et récapitulatif (envoyerCourrier). Portée : gmail.modify ou gmail.send.
// Jamais réessayé : un 5xx, une coupure ou une réponse illisible peut avoir envoyé le message (erreur de code `envoi_ambigu`, jamais
// rejouée ; jobs/actions.ts la réconcilie en cherchant notre Message-ID dans le fil, trouverEnvoi). Un refus 4xx est certain.
// Message : From = boîte SAV, To = le demandeur relu dans le fil (destinataireDe), Message-ID choisi par nous (C16), In-Reply-To et
// References sur le Message-ID du dernier message client, objet « Re: <objet> », threadId, pièces du modèle, aucune bannière de test.
import { randomUUID } from 'node:crypto';
import { CRLF, base64Lignes, encoderEntete, nomSur, objetDeReponse } from './gmail-brouillons.ts';
import type { PieceBrouillon } from './gmail-brouillons.ts';
import { ErreurGmail, codeErreur, retryAfterBrutMs } from './gmail.ts';
import type { FilGmail, MessageGmail } from './gmail.ts';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const ADRESSE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[a-z]{2,}$/i;
const SANS_REPONSE = /^(?:no-?reply|noreply|do-?not-?reply|mailer-daemon|postmaster|bounces?)(?:[+._-][^@]*)?@/i;

export interface ConfigEnvoi {
  token: string;
  boite: string; // adresse de la boîte SAV : expéditeur, jamais destinataire
  fetch?: typeof fetch; // injectable pour les tests ; sinon le fetch global
}

export interface DemandeEnvoi {
  filId: string; // threadId
  destinataire: string; // destinataireDe(), jamais saisi ailleurs
  messageId: string; // choisi par nous, « <…@domaine de la boîte> »
  messageIdClient: string; // Message-ID du dernier message client, « <…> »
  objetOrigine: string;
  texte: string; // texte rendu du modèle, tel quel
  pieces: PieceBrouillon[];
}

// « <sav-uuid@domaine de la boîte> » : unique, et du domaine de l'expéditeur.
export function nouveauMessageId(boite: string): string {
  if (!ADRESSE.test(boite)) throw new ErreurGmail(0, 'boîte SAV invalide', 'boite_invalide');
  return `<sav-${randomUUID()}@${boite.slice(boite.lastIndexOf('@') + 1).toLowerCase()}>`;
}

// Destinataire d'après le message client relu : formulaire, son Reply-To ; sinon l'expéditeur. Refus, avant tout appel : adresse
// absente ou invalide, notre propre adresse, no-reply, rebond. `refuse` : domaine de la boîte (adresse Brow.X, R11 b) fourni par l'appelant.
export function destinataireDe(m: MessageGmail, boite: string, formulaire: boolean, refuse: (adresse: string) => boolean = () => false): string {
  const adresse = (formulaire ? m.repondreA?.adresse : m.de.adresse)?.trim().toLowerCase() ?? '';
  if (!ADRESSE.test(adresse)) throw new ErreurGmail(0, 'destinataire absent ou invalide', 'destinataire_invalide');
  if (adresse === boite.trim().toLowerCase() || refuse(adresse)) throw new ErreurGmail(0, 'destinataire : notre propre adresse', 'destinataire_propre_adresse');
  if (SANS_REPONSE.test(adresse)) throw new ErreurGmail(0, 'destinataire : adresse sans réponse', 'destinataire_sans_reponse');
  return adresse;
}

const entete = (valeur: string): string => valeur.replace(/[\r\n]+/g, ' ');

// Message RFC 2822. Le destinataire et les identifiants sont contrôlés ici : un retour à la ligne ou un chevron égaré n'y passe pas.
export function construireMimeEnvoi(boite: string, d: DemandeEnvoi, frontiere = `sav-${randomUUID()}`): string {
  if (!ADRESSE.test(boite)) throw new ErreurGmail(0, 'boîte SAV invalide', 'boite_invalide');
  if (!ADRESSE.test(d.destinataire)) throw new ErreurGmail(0, 'destinataire invalide', 'destinataire_invalide');
  if (d.destinataire.toLowerCase() === boite.toLowerCase()) throw new ErreurGmail(0, 'destinataire : notre propre adresse', 'destinataire_propre_adresse');
  if (!/^<[^<>\s]+>$/.test(d.messageId)) throw new ErreurGmail(0, 'Message-ID invalide', 'message_id_invalide');
  if (!/^<[^<>\s]+>$/.test(d.messageIdClient)) throw new ErreurGmail(0, 'Message-ID du client illisible', 'message_id_invalide');
  const tete = [
    `From: ${boite}`,
    `To: ${d.destinataire}`,
    `Subject: ${encoderEntete(entete(objetDeReponse(d.objetOrigine)))}`,
    `Message-ID: ${d.messageId}`,
    `In-Reply-To: ${d.messageIdClient}`,
    `References: ${d.messageIdClient}`,
    'MIME-Version: 1.0',
  ];
  const texte = [
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lignes(Buffer.from(d.texte, 'utf8')),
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

const AMBIGU = (message: string, statut = 0): ErreurGmail => new ErreurGmail(statut, message, 'envoi_ambigu');

// messages.send : un seul POST, jamais de réessai (seul appel du module, partagé par les deux envois). Rend l'id Gmail et le fil. Ambigu
// (coupure, 5xx, réponse 2xx sans id lisible) : ErreurGmail `envoi_ambigu`. Refus certain (4xx, dont 401 et 403 : arrêt du passage chez
// l'appelant) : ErreurGmail au code de Google, avec son Retry-After (`attenteMs`). Un 429 ou une limite de débit n'a rien envoyé : l'appelant
// peut réessayer (jobs/actions.ts) ; ce module ne réessaie jamais.
async function poster(c: ConfigEnvoi, mime: string, filId?: string): Promise<{ id: string; threadId: string | null }> {
  const raw = Buffer.from(mime, 'utf8').toString('base64url');
  const f = c.fetch ?? globalThis.fetch;
  let res: Response;
  try {
    res = await f(`${API}/messages/send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(filId === undefined ? { raw } : { raw, threadId: filId }),
    });
  } catch {
    throw AMBIGU('réseau coupé, issue inconnue');
  }
  if (res.status >= 500) throw AMBIGU(`Gmail HTTP ${res.status}, issue inconnue`, res.status);
  if (!res.ok) {
    const code = codeErreur(await res.json().catch(() => null));
    const e = new ErreurGmail(res.status, `Gmail HTTP ${res.status} (${code})`, code);
    e.attenteMs = retryAfterBrutMs(res.headers.get('retry-after'));
    throw e;
  }
  const r = (await res.json().catch(() => null)) as { id?: unknown; threadId?: unknown } | null;
  if (typeof r?.id !== 'string' || r.id === '') throw AMBIGU('réponse illisible', res.status);
  return { id: r.id, threadId: typeof r.threadId === 'string' ? r.threadId : null };
}

export async function envoyerMessage(c: ConfigEnvoi, d: DemandeEnvoi): Promise<{ id: string; threadId: string | null }> {
  return poster(c, construireMimeEnvoi(c.boite, d), d.filId);
}

// --- Courrier interne (alertes et récapitulatif, jobs/actions.ts) ---
// Un message neuf, texte seul, de la boîte SAV vers l'équipe : jamais un client, jamais la boîte elle-même (il retomberait dans
// `in:inbox` et le passage suivant le lirait comme un fil). Aucun fil, aucun In-Reply-To.

export interface Courrier {
  destinataires: string[];
  objet: string;
  texte: string;
}

export function construireMimeCourrier(boite: string, d: Courrier): string {
  if (!ADRESSE.test(boite)) throw new ErreurGmail(0, 'boîte SAV invalide', 'boite_invalide');
  if (d.destinataires.length === 0) throw new ErreurGmail(0, 'aucun destinataire', 'destinataire_invalide');
  for (const a of d.destinataires) {
    if (!ADRESSE.test(a)) throw new ErreurGmail(0, 'destinataire invalide', 'destinataire_invalide');
    if (a.toLowerCase() === boite.toLowerCase()) throw new ErreurGmail(0, 'destinataire : notre propre adresse', 'destinataire_propre_adresse');
  }
  return [
    `From: ${boite}`,
    `To: ${d.destinataires.join(', ')}`,
    `Subject: ${encoderEntete(entete(d.objet))}`,
    `Message-ID: ${nouveauMessageId(boite)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lignes(Buffer.from(d.texte, 'utf8')),
  ].join(CRLF);
}

export async function envoyerCourrier(c: ConfigEnvoi, d: Courrier): Promise<{ id: string }> {
  const { id } = await poster(c, construireMimeCourrier(c.boite, d));
  return { id };
}

const normaliser = (id: string): string => id.trim().toLowerCase();

// Relecture : le message du fil qui porte notre Message-ID (réconciliation d'une issue ambiguë), hors brouillon ; null sinon.
// Gmail peut ne pas garder le Message-ID choisi (routage §10 question 16, non vérifiée) : un message absent ne prouve pas l'absence d'envoi.
export function trouverEnvoi(fil: FilGmail, messageId: string): MessageGmail | null {
  const voulu = normaliser(messageId);
  return fil.messages.find((m) => !m.labelIds.includes('DRAFT') && normaliser(m.entetes['message-id'] ?? '') === voulu) ?? null;
}

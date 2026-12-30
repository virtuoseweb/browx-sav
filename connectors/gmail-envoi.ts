// Envoi Gmail du service : messages.send (POST users/me/messages/send), rien d'autre ; seul module des connecteurs à envoyer
// (liste blanche, jobs/passage.test.ts), appelé seulement par jobs/actions.ts : réponses aux clients (envoyerMessage) et courrier
// interne, alertes et récapitulatif (envoyerCourrier), e-mail marketing (envoyerMarketing, lot M1). Portée : gmail.modify ou gmail.send.
// Jamais réessayé : un 5xx, une coupure ou une réponse illisible peut avoir envoyé le message (erreur de code `envoi_ambigu`, jamais
// rejouée ; jobs/actions.ts la réconcilie en cherchant notre Message-ID dans le fil, trouverEnvoi). Un refus 4xx est certain.
// Message : From = boîte SAV, To = le demandeur relu dans le fil (destinataireDe), Message-ID choisi par nous (C16), In-Reply-To et
// References sur le Message-ID du dernier message client, objet « Re: <objet> », threadId, pièces du modèle, aucune bannière de test.
import { randomUUID } from 'node:crypto';
import { CRLF, MIME_JSON_MAX, base64Lignes, corpsEnDeuxParties, encoderEntete, nomSur, objetDeReponse } from './gmail-brouillons.ts';
import type { PieceBrouillon } from './gmail-brouillons.ts';
import { ADRESSE, destinataireDe, nouveauMessageId } from './gmail-adresses.ts';
import { ErreurGmail, codeErreur, retryAfterBrutMs } from './gmail.ts';
import { porteUnMarqueur } from '../core/a-personnaliser.ts';
import type { FilGmail, MessageGmail } from './gmail.ts';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const API_FICHIERS = 'https://gmail.googleapis.com/upload/gmail/v1/users/me'; // gros messages : MIME_JSON_MAX

// Aides pures partagées avec l'application (envoi manuel) : déplacées dans ./gmail-adresses.ts, qui n'écrit rien ; réexportées ici.
export { destinataireDe, nouveauMessageId };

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

const entete = (valeur: string): string => valeur.replace(/[\r\n]+/g, ' ');

// Message RFC 2822. Le destinataire et les identifiants sont contrôlés ici : un retour à la ligne ou un chevron égaré n'y passe pas.
export function construireMimeEnvoi(boite: string, d: DemandeEnvoi, frontiere = `sav-${randomUUID()}`): string {
  if (!ADRESSE.test(boite)) throw new ErreurGmail(0, 'boîte SAV invalide', 'boite_invalide');
  if (!ADRESSE.test(d.destinataire)) throw new ErreurGmail(0, 'destinataire invalide', 'destinataire_invalide');
  if (d.destinataire.toLowerCase() === boite.toLowerCase()) throw new ErreurGmail(0, 'destinataire : notre propre adresse', 'destinataire_propre_adresse');
  if (!/^<[^<>\s]+>$/.test(d.messageId)) throw new ErreurGmail(0, 'Message-ID invalide', 'message_id_invalide');
  if (!/^<[^<>\s]+>$/.test(d.messageIdClient)) throw new ErreurGmail(0, 'Message-ID du client illisible', 'message_id_invalide');
  // Dernière barrière (Simon, 2026-11-23) : un texte qui porte encore un marqueur « à personnaliser » (modèle ou message de l'équipe) ne part jamais,
  // refus certain avant tout appel (jobs/actions.ts le compte comme un refus : rien n'est parti).
  if (porteUnMarqueur(d.texte)) throw new ErreurGmail(0, 'texte à personnaliser', 'texte_a_personnaliser');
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
  const fil = filId === undefined ? {} : { threadId: filId };
  const lourd = Buffer.byteLength(mime) > MIME_JSON_MAX ? corpsEnDeuxParties(fil, mime) : null;
  const f = c.fetch ?? globalThis.fetch;
  let res: Response;
  try {
    res = await f(lourd === null ? `${API}/messages/send` : `${API_FICHIERS}/messages/send?uploadType=multipart`, {
      method: 'POST',
      headers: { authorization: `Bearer ${c.token}`, 'content-type': lourd?.type ?? 'application/json' },
      body: lourd?.octets ?? JSON.stringify({ raw: Buffer.from(mime, 'utf8').toString('base64url'), ...fil }),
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

// --- E-mail marketing (lot M1, 2026-11-24, jobs/marketing.ts par jobs/actions.ts) ---
// Un message neuf de la boîte SAV vers UNE cliente abonnée, texte seul, hors de tout fil. En-têtes de désinscription (RFC 2369 et RFC 8058) :
// `List-Unsubscribe` vers l'adresse « un clic » de l'application (https seulement, sans espace ni chevron) et `List-Unsubscribe-Post`. Mêmes barrières
// que la réponse au client : adresse contrôlée, jamais la boîte elle-même, aucun marqueur « à personnaliser ».
export interface CourrierMarketing {
  destinataire: string;
  sujet: string;
  texte: string; // corps rendu, pied de désinscription compris
  desinscription: string; // https://…/desinscription/<jeton>/confirmer
}

const LIEN_DESINSCRIPTION = /^https:\/\/[^\s<>"',;]+$/;

export function construireMimeMarketing(boite: string, d: CourrierMarketing): string {
  if (!ADRESSE.test(boite)) throw new ErreurGmail(0, 'boîte SAV invalide', 'boite_invalide');
  if (!ADRESSE.test(d.destinataire)) throw new ErreurGmail(0, 'destinataire invalide', 'destinataire_invalide');
  if (d.destinataire.toLowerCase() === boite.toLowerCase()) throw new ErreurGmail(0, 'destinataire : notre propre adresse', 'destinataire_propre_adresse');
  if (!LIEN_DESINSCRIPTION.test(d.desinscription)) throw new ErreurGmail(0, 'lien de désinscription invalide', 'desinscription_invalide');
  if (porteUnMarqueur(d.sujet) || porteUnMarqueur(d.texte)) throw new ErreurGmail(0, 'texte à personnaliser', 'texte_a_personnaliser');
  return [
    `From: ${boite}`,
    `To: ${d.destinataire}`,
    `Subject: ${encoderEntete(entete(d.sujet))}`,
    `Message-ID: ${nouveauMessageId(boite)}`,
    `List-Unsubscribe: <${d.desinscription}>`,
    'List-Unsubscribe-Post: List-Unsubscribe=One-Click',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lignes(Buffer.from(d.texte, 'utf8')),
  ].join(CRLF);
}

// Rend aussi le fil Gmail du message (lot M3) : la réponse d'une cliente y arrive, ce qui la relie à la campagne (jobs/marketing.ts).
export async function envoyerMarketing(c: ConfigEnvoi, d: CourrierMarketing): Promise<{ id: string; threadId: string | null }> {
  return poster(c, construireMimeMarketing(c.boite, d));
}

// --- E-mail automatique d'un évènement de commande (EMAILS-AUTO-1222, jobs/emails-auto.ts par jobs/actions.ts) ---
// Un message neuf de la boîte SAV vers la cliente de la commande, texte de l'équipe rendu (core/emails-auto.ts), sa version HTML et au plus un PDF
// joint, hors de tout fil. Mêmes barrières. Le courrier ne dit rien de Gmail : un autre fournisseur (Amazon SES…) prendra le même.
export interface CourrierAuto {
  destinataire: string;
  sujet: string;
  texte: string;
  html: string;
  piece: PieceBrouillon | null;
}

export function construireMimeAuto(boite: string, d: CourrierAuto, frontiere = `sav-${randomUUID()}`): string {
  if (!ADRESSE.test(boite)) throw new ErreurGmail(0, 'boîte SAV invalide', 'boite_invalide');
  if (!ADRESSE.test(d.destinataire)) throw new ErreurGmail(0, 'destinataire invalide', 'destinataire_invalide');
  if (d.destinataire.toLowerCase() === boite.toLowerCase()) throw new ErreurGmail(0, 'destinataire : notre propre adresse', 'destinataire_propre_adresse');
  if (porteUnMarqueur(d.sujet) || porteUnMarqueur(d.texte)) throw new ErreurGmail(0, 'texte à personnaliser', 'texte_a_personnaliser');
  if (d.piece !== null && (d.piece.type !== 'application/pdf' || d.piece.contenu.length === 0)) throw new ErreurGmail(0, 'pièce jointe absente', 'piece_absente');
  const partie = (type: string, contenu: string): string => [`Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', base64Lignes(Buffer.from(contenu, 'utf8'))].join(CRLF);
  const versions = `${frontiere}-v`;
  const corps = [
    `Content-Type: multipart/alternative; boundary="${versions}"`, '',
    `--${versions}`, partie('text/plain', d.texte), `--${versions}`, partie('text/html', d.html), `--${versions}--`,
  ].join(CRLF);
  const tete = [
    `From: ${boite}`,
    `To: ${d.destinataire}`,
    `Subject: ${encoderEntete(entete(d.sujet))}`,
    `Message-ID: ${nouveauMessageId(boite)}`,
    'MIME-Version: 1.0',
  ];
  if (d.piece === null) return [...tete, corps, ''].join(CRLF);
  const nom = nomSur(d.piece.nom);
  return [
    ...tete,
    `Content-Type: multipart/mixed; boundary="${frontiere}"`,
    '',
    `--${frontiere}`,
    corps,
    `--${frontiere}`,
    `Content-Type: application/pdf; name="${nom}"`,
    `Content-Disposition: attachment; filename="${nom}"`,
    'Content-Transfer-Encoding: base64',
    '',
    base64Lignes(d.piece.contenu),
    `--${frontiere}--`,
    '',
  ].join(CRLF);
}

export async function envoyerAuto(c: ConfigEnvoi, d: CourrierAuto): Promise<{ id: string; threadId: string | null }> {
  return poster(c, construireMimeAuto(c.boite, d));
}

const normaliser = (id: string): string => id.trim().toLowerCase();

// Relecture : le message du fil qui porte notre Message-ID (réconciliation d'une issue ambiguë), hors brouillon ; null sinon.
// Gmail remplace le Message-ID choisi (routage §10 question 16, vérifié le 2026-12-30 : 58 envois sur 58) : un message absent ne prouve pas l'absence d'envoi, une issue ambiguë reste à
// l'équipe et rien n'est renvoyé.
export function trouverEnvoi(fil: FilGmail, messageId: string): MessageGmail | null {
  const voulu = normaliser(messageId);
  return fil.messages.find((m) => !m.labelIds.includes('DRAFT') && normaliser(m.entetes['message-id'] ?? '') === voulu) ?? null;
}

// Formulaire de contact avec photos (réunion du 2026-12-17, choix de Brow.X du 2026-12-19 : « des fichiers/preuves qui sont envoyés par email et
// qu'on lit […] pas besoin de save les images »). Le formulaire natif de Shopify n'envoie que du texte. Quand une cliente joint des photos, le thème
// envoie le formulaire à l'application (application/app/api/formulaire/route.ts), qui DÉPOSE un message dans la boîte SAV (users.messages.insert :
// rien n'est envoyé, rien ne sort de la boîte) : même objet et même corps « Libellé: / valeur » que l'e-mail de Shopify, la cliente dans le Reply-To,
// les photos en vraies pièces jointes. Aucune photo n'est gardée ailleurs que dans ce message.
//
// Confiance : l'e-mail de Shopify est reconnu par son domaine authentifié (shopify.com, jobs/entree.ts R13 a). Un message déposé par insert n'a pas
// d'authentification de Google ; il porte à la place l'en-tête X-BrowX-Formulaire, un HMAC de son Message-ID, de son Reply-To et de son objet sous une
// clé tirée de GOOGLE_CLIENT_SECRET (secret que l'application et le passage ont déjà, et que seul un détenteur des accès à la boîte connaît). Un e-mail
// venu de l'extérieur avec le même en-tête ne peut pas le signer : il reste un e-mail libre.
import { randomUUID } from 'node:crypto';
import { EXPEDITEUR_FORMULAIRE, signer } from './formulaire-signature.ts';
import { CRLF, base64Lignes, encoderEntete } from './gmail-brouillons.ts';
import { ADRESSE } from './gmail-adresses.ts';
import { ErreurGmail, codeErreur } from './gmail.ts';

export { EXPEDITEUR_FORMULAIRE };
export const OBJET_FORMULAIRE_DEPOSE = 'Nouveau message de client';

// Plafonds : sous les 4,5 Mo d'une requête Vercel ; le thème réduit chaque photo (1600 px, JPEG) avant l'envoi.
export const PHOTOS_MAX = 5;
export const PHOTO_OCTETS_MAX = 3 * 1024 * 1024;
export const PHOTOS_OCTETS_MAX = 4 * 1024 * 1024;
export const CHAMPS_MAX = 15;
export const LIBELLE_MAX = 60;
export const VALEUR_MAX = 5000;

export type TypePhoto = 'image/jpeg' | 'image/png' | 'image/webp';
export interface Photo { octets: Uint8Array; type: TypePhoto }

const commence = (o: Uint8Array, debut: readonly number[]): boolean => debut.every((b, i) => o[i] === b);
// Le type vient de la signature du contenu, jamais du type annoncé ni du nom (même règle que core/lecture-pieces.ts).
export function typePhoto(o: Uint8Array): TypePhoto | null {
  if (commence(o, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (commence(o, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (commence(o, [0x52, 0x49, 0x46, 0x46]) && o[8] === 0x57 && o[9] === 0x45 && o[10] === 0x42 && o[11] === 0x50) return 'image/webp';
  return null;
}

// ---------- message ----------

export interface DemandeFormulaire {
  champs: ReadonlyArray<readonly [string, string]>; // libellé tel que le formulaire le nomme, valeur saisie ; « Message » mis en dernier
  email: string; // adresse de la cliente (Reply-To)
  nom: string | null;
  photos: readonly Photo[];
  recuLe: Date;
}

const sansRetour = (v: string): string => v.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
const estMessage = (libelle: string): boolean => /^(message|messaggio|mensaje|nachricht|bericht|comment)$/i.test(sansRetour(libelle));

// Corps au format de l'e-mail de Shopify (eval/extract.ts parserFormulaire) : « Libellé: » puis la valeur, le message en dernier (le parseur lit
// toute la suite comme le message).
export function corpsFormulaire(champs: DemandeFormulaire['champs']): string {
  const lignes = [...champs.filter(([l]) => !estMessage(l)), ...champs.filter(([l]) => estMessage(l))]
    .map(([l, v]) => `${sansRetour(l).replace(/:/g, ' ')}:\n${v.replace(/\r\n?/g, '\n').trim()}`);
  return `${lignes.join('\n')}\n`;
}

const DATE_PARIS = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: 'long', year: 'numeric' });
const HEURE_PARIS = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
// `ref` : Gmail range dans une même conversation deux messages de même objet ; deux clientes dans la même minute se retrouvaient mêlées (réunion du 21/12).
export const objetFormulaire = (d: Date, ref: string): string => `${OBJET_FORMULAIRE_DEPOSE} le ${DATE_PARIS.format(d)} à ${HEURE_PARIS.format(d)} (${ref})`;

const EXTENSIONS: Record<TypePhoto, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// Message RFC 2822 à déposer. Contrôles avant tout appel : adresse de la cliente, nombre et taille des photos, champs bornés.
export function construireMimeFormulaire(cle: Buffer, boite: string, d: DemandeFormulaire, frontiere = `formulaire-${randomUUID()}`): { mime: string; messageId: string } {
  if (!ADRESSE.test(boite)) throw new ErreurGmail(0, 'boîte SAV invalide', 'boite_invalide');
  const email = d.email.trim();
  if (!ADRESSE.test(email) || email.toLowerCase() === boite.toLowerCase()) throw new ErreurGmail(0, 'adresse de la cliente invalide', 'email_invalide');
  if (d.photos.length === 0 || d.photos.length > PHOTOS_MAX) throw new ErreurGmail(0, 'nombre de photos', 'photos_nombre');
  if (d.photos.some((p) => p.octets.byteLength > PHOTO_OCTETS_MAX || typePhoto(p.octets) !== p.type)) throw new ErreurGmail(0, 'photo refusée', 'photo_refusee');
  if (d.photos.reduce((n, p) => n + p.octets.byteLength, 0) > PHOTOS_OCTETS_MAX) throw new ErreurGmail(0, 'photos trop lourdes', 'photos_taille');
  if (d.champs.length === 0 || d.champs.length > CHAMPS_MAX || d.champs.some(([l, v]) => sansRetour(l) === '' || l.length > LIBELLE_MAX || v.length > VALEUR_MAX)) {
    throw new ErreurGmail(0, 'champs du formulaire', 'champs_invalides');
  }
  if (!d.champs.some(([l, v]) => estMessage(l) && v.trim() !== '')) throw new ErreurGmail(0, 'message vide', 'message_vide');
  const id = randomUUID();
  const messageId = `<formulaire-${id}@formulaire-boutique.invalid>`;
  const objet = objetFormulaire(d.recuLe, id.slice(0, 6));
  const nom = d.nom === null ? '' : sansRetour(d.nom).replace(/["\\]/g, '').slice(0, 100);
  const tete = [
    `From: ${encoderEntete('Formulaire de contact')} <${EXPEDITEUR_FORMULAIRE}>`,
    `To: ${boite}`,
    `Reply-To: ${nom === '' ? email : `${encoderEntete(nom)} <${email}>`}`,
    `Subject: ${encoderEntete(objet)}`,
    `Date: ${d.recuLe.toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: ${messageId}`,
    `X-BrowX-Formulaire: ${signer(cle, messageId, email, objet)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${frontiere}"`,
  ];
  const parties = [
    ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', base64Lignes(Buffer.from(corpsFormulaire(d.champs), 'utf8'))].join(CRLF),
    ...d.photos.map((p, i) => {
      const nomFichier = `photo-${i + 1}.${EXTENSIONS[p.type]}`;
      return [
        `Content-Type: ${p.type}; name="${nomFichier}"`,
        `Content-Disposition: attachment; filename="${nomFichier}"`,
        'Content-Transfer-Encoding: base64',
        '',
        base64Lignes(p.octets),
      ].join(CRLF);
    }),
  ];
  const mime = [...tete, '', ...parties.map((p) => `--${frontiere}${CRLF}${p}`), `--${frontiere}--`, ''].join(CRLF);
  return { mime, messageId };
}

// ---------- dépôt ----------

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

// users.messages.insert : dépose le message dans la boîte (boîte de réception, non lu), sans rien envoyer. Portée gmail.modify (déjà accordée).
// Jamais réessayé : un échec est rendu à la cliente, qui peut renvoyer le formulaire.
export async function deposerFormulaire(token: string, mime: string, f: typeof fetch = fetch): Promise<{ id: string; threadId: string | null }> {
  const res = await f(`${API}/messages?internalDateSource=receivedTime`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ raw: Buffer.from(mime, 'utf8').toString('base64url'), labelIds: ['INBOX', 'UNREAD'] }),
  }).catch(() => null);
  if (res === null) throw new ErreurGmail(0, 'réseau indisponible', 'reseau');
  if (!res.ok) throw new ErreurGmail(res.status, `Gmail HTTP ${res.status}`, codeErreur(await res.json().catch(() => null)));
  const corps = (await res.json().catch(() => null)) as { id?: unknown; threadId?: unknown } | null;
  if (typeof corps?.id !== 'string') throw new ErreurGmail(502, 'réponse illisible', 'illisible');
  return { id: corps.id, threadId: typeof corps.threadId === 'string' ? corps.threadId : null };
}

// Nombre de messages déposés par le formulaire dans la dernière heure (garde contre les envois abusifs) ; lecture seule.
export async function deposesRecemment(token: string, f: typeof fetch = fetch): Promise<number> {
  const q = encodeURIComponent(`from:${EXPEDITEUR_FORMULAIRE} newer_than:1h`);
  const res = await f(`${API}/messages?maxResults=100&q=${q}`, { headers: { authorization: `Bearer ${token}` } }).catch(() => null);
  if (res === null || !res.ok) throw new ErreurGmail(res?.status ?? 0, 'comptage impossible', 'comptage');
  const corps = (await res.json().catch(() => null)) as { messages?: unknown[] } | null;
  return Array.isArray(corps?.messages) ? corps.messages.length : 0;
}

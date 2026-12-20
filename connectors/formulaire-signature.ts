// Signature des messages déposés par le formulaire avec photos (connectors/gmail-formulaire.ts) : module sans dépendance interne, lu par le décodage
// Gmail (connectors/gmail.ts, decoderMessage) et par le dépôt.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const ENTETE_SIGNATURE = 'x-browx-formulaire';
// Expéditeur du message déposé : jamais la boîte SAV (propre adresse), jamais un domaine réel ; `.invalid` est réservé (RFC 2606).
export const EXPEDITEUR_FORMULAIRE = 'formulaire@formulaire-boutique.invalid';

// Clé tirée du secret client Google (jamais le secret lui-même dans un HMAC partagé avec d'autres usages) ; secret absent : null (rien n'est reconnu).
export function cleFormulaire(secretClientGoogle: string | undefined | null): Buffer | null {
  const s = (secretClientGoogle ?? '').trim();
  return s === '' || s.startsWith('REMPLACER') ? null : createHash('sha256').update(`browx-sav formulaire photos v1\n${s}`).digest();
}

const matiere = (messageId: string, replyTo: string, objet: string): string =>
  `${messageId.trim()}\n${replyTo.trim().toLowerCase()}\n${objet.replace(/\s+/g, ' ').trim()}`;

export const signer = (cle: Buffer, messageId: string, replyTo: string, objet: string): string =>
  `v1.${createHmac('sha256', cle).update(matiere(messageId, replyTo, objet)).digest('hex')}`;

// Vrai seulement si la signature correspond (comparaison à temps constant). `replyTo` : l'adresse seule, sans le nom.
export function signatureValide(cle: Buffer | null, valeur: string | undefined, messageId: string | undefined, replyTo: string | undefined, objet: string): boolean {
  if (cle === null || !valeur || !messageId || !replyTo) return false;
  const attendu = Buffer.from(signer(cle, messageId, replyTo, objet));
  const recu = Buffer.from(valeur.trim());
  return recu.length === attendu.length && timingSafeEqual(recu, attendu);
}

// Clé lue dans l'environnement du processus (application et passage) ; calculée une fois.
let cleProcessus: Buffer | null | undefined;
export function cleDuProcessus(): Buffer | null {
  if (cleProcessus === undefined) cleProcessus = cleFormulaire(process.env.GOOGLE_CLIENT_SECRET);
  return cleProcessus;
}
export const oublierCleDuProcessus = (): void => { cleProcessus = undefined; }; // tests


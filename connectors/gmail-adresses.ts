// Aides pures sur les adresses et les Message-ID, SANS aucune écriture ni appel : partagées par le module d'envoi (connectors/gmail-envoi.ts,
// qui les réexporte) et par l'application (envoi manuel, lot L6), qui n'a pas le droit d'importer le module d'envoi.
import { randomUUID } from 'node:crypto';
import { ErreurGmail } from './gmail.ts';
import type { MessageGmail } from './gmail.ts';

export const ADRESSE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[a-z]{2,}$/i;
const SANS_REPONSE = /^(?:no-?reply|noreply|do-?not-?reply|mailer-daemon|postmaster|bounces?)(?:[+._-][^@]*)?@/i;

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


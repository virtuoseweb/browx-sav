// Documents joints à un message de l'équipe (FACTURES-1219) : l'application fabrique le PDF de la commande (facture, avoir…) et le joint au
// brouillon manuel ; le passage, au moment d'envoyer, relit le brouillon et reprend ces pièces telles quelles. Seuls passent les
// documents de l'application : un nom de la liste fermée, un PDF (signature %PDF-), 5 Mo au plus. Toute autre pièce refuse l'envoi (l'équipe relit).
// ATTESTATION-EQUIPE-1228 (demandes 826 et 926) : les attestations vierges que l'application propose de joindre depuis le 2026-12-23 étaient refusées ici, et la réponse
// de l'équipe annulée. Elles passent, à l'octet près (core/modeles.ts EMPREINTES). Tout document proposé par l'application est admis ici : égalité testée (pieces-manuel.test.ts).
// DOCUMENTS-EQUIPE-1228 : un fichier choisi par l'équipe passe aussi si son empreinte a été gardée au clic, pour cette réponse (envois_manuels_pieces) ; son type vient
// de là, jamais de Gmail. Une pièce ajoutée à la main dans Gmail n'a pas d'empreinte : refusée.
import { createHash } from 'node:crypto';
import { DOCUMENTS_MAX } from '../core/fichiers-joints.ts';
import { estAttestationVierge, nomDAttestation } from '../core/modeles.ts';
import type { PieceAdmise } from '../store/envois-manuels.ts';
import type { PieceBrouillon } from '../connectors/gmail-brouillons.ts';
import type { MessageGmail } from '../connectors/gmail.ts';

export const NOM_DOCUMENT = /^(Facture|Avoir|Recu|Bon-de-livraison|Formulaire-de-retour)-[A-Za-z0-9-]{1,40}\.pdf$/;
export const DOCUMENT_MAX_OCTETS = 5 * 1024 * 1024;

export const empreintePiece = (contenu: Uint8Array): string => createHash('sha256').update(contenu).digest('hex');

const estPdf = (o: Uint8Array): boolean => o.length > 5 && o[0] === 0x25 && o[1] === 0x50 && o[2] === 0x44 && o[3] === 0x46 && o[4] === 0x2d;

// Même règle à la demande (application/lib/envoi-manuel.ts) et à l'envoi : un document que le passage refuserait est dit tout de suite à l'équipe.
export const documentAdmis = (nom: string, contenu: Uint8Array): boolean =>
  estPdf(contenu) && contenu.length <= DOCUMENT_MAX_OCTETS && (nomDAttestation(nom) ? estAttestationVierge(nom, contenu) : NOM_DOCUMENT.test(nom));

// Rend les pièces à joindre, ou la raison du refus (code court, pour annuler la ligne).
export async function piecesDuManuel(
  brouillon: Pick<MessageGmail, 'id' | 'pieces' | 'piecesJointes'>,
  lire: ((messageId: string, attachmentId: string, max: number) => Promise<Uint8Array>) | undefined,
  admises: readonly PieceAdmise[] = [],
): Promise<{ ok: true; pieces: PieceBrouillon[] } | { ok: false; raison: string }> {
  const pieces = brouillon.pieces ?? [];
  if (pieces.length === 0) return brouillon.piecesJointes ? { ok: false, raison: 'brouillon_piece_illisible' } : { ok: true, pieces: [] };
  if (pieces.length > DOCUMENTS_MAX) return { ok: false, raison: 'brouillon_piece_inconnue' };
  if (lire === undefined) return { ok: false, raison: 'brouillon_piece_illisible' };
  const rendues: PieceBrouillon[] = [];
  for (const p of pieces) {
    if (!(NOM_DOCUMENT.test(p.nom) || nomDAttestation(p.nom) || admises.length > 0) || p.emailJoint || p.attachmentId === null) return { ok: false, raison: 'brouillon_piece_inconnue' };
    let contenu: Uint8Array;
    try {
      contenu = await lire(brouillon.id, p.attachmentId, DOCUMENT_MAX_OCTETS);
    } catch {
      return { ok: false, raison: 'brouillon_piece_illisible' };
    }
    const empreinte = admises.length === 0 ? null : empreintePiece(contenu);
    const type = documentAdmis(p.nom, contenu) ? 'application/pdf' : admises.find((a) => a.sha256 === empreinte)?.type;
    if (type === undefined) return { ok: false, raison: 'brouillon_piece_inconnue' };
    rendues.push({ nom: p.nom, type, contenu });
  }
  return { ok: true, pieces: rendues };
}

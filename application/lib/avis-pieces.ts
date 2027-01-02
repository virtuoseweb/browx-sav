// Avis du service sur une pièce jointe, en mots d'équipe (AVIS-PIECES-1225). Pur : les codes gardés (store/avis-pieces.ts) ou, sans lecture possible, la raison tirée du type et de la
// taille. null : rien à dire (pièce pas encore lue). Un avis aide à trier, il ne remplace pas l'ouverture de la pièce.
import { TAILLE_MAX_OCTETS, trierPieces } from '../../core/lecture-pieces.ts';
import type { CodesPiece } from '../../core/route/pieces.ts';
import { cleAvis } from '../../store/avis-pieces.ts';
import type { AvisPiece } from '../../store/avis-pieces.ts';
import { AVIS_PIECE as V } from './vocabulaire-pieces.ts';

export interface AvisAffiche { texte: string; ton: 'neutre' | 'attention' }
export interface PieceDecrite { cle: string; type: string; taille: number | null; emailJoint: boolean }

const attention = (texte: string): AvisAffiche => ({ texte, ton: 'attention' });
function avisDesCodes(c: CodesPiece): AvisAffiche {
  if (c.instruction_detectee) return attention(V.consigne);
  if (c.type_piece === 'illisible') return attention(V.illisible);
  const faits: string[] = [];
  let ton: AvisAffiche['ton'] = 'neutre';
  const dire = (texte: string, alerte = false): void => { faits.push(texte); if (alerte) ton = 'attention'; };
  if (c.type_piece === 'photo_produit') dire(V.defaut[c.defaut_visible], c.defaut_visible === 'incertain');
  if (c.type_piece === 'photo_produit' || c.type_piece === 'photo_colis_etiquette') {
    if (c.type_piece === 'photo_colis_etiquette' && c.defaut_visible === 'oui') dire(V.defaut.oui);
    if (c.etiquette_lisible !== 'sans_objet') dire(c.etiquette_lisible === 'oui' ? V.etiquetteLisible : V.etiquetteIllisible);
  }
  if (c.type_piece === 'attestation') {
    for (const [etat, mots] of [[c.attestation_remplie, V.remplie], [c.attestation_signee, V.signee], [c.attestation_datee, V.datee]] as const) {
      if (etat === 'oui' || etat === 'non' || etat === 'illisible') dire(mots[etat], etat !== 'oui');
    }
    if (c.numero_concordant === 'oui') dire(V.numero.oui);
    if (c.numero_concordant === 'non') dire(V.numero.non, true);
  }
  if ((c.type_piece === 'attestation' || c.type_piece === 'piece_identite') && c.nom_concordant === 'non') dire(V.autreNom, true);
  if (c.identite_visible === true && c.type_piece !== 'piece_identite') dire(V.identiteVisible, true);
  return { texte: [V.type[c.type_piece], ...faits].join(', '), ton };
}

export function avisAffiche(p: PieceDecrite, avis: AvisPiece | undefined): AvisAffiche | null {
  if (avis !== undefined && 'codes' in avis) return avisDesCodes(avis.codes);
  if (p.emailJoint) return null;
  if (p.type.startsWith('video/')) return attention(V.video);
  if (p.taille !== null && p.taille > TAILLE_MAX_OCTETS && trierPieces([{ ...p, taille: 0, messageId: 'x', attachmentId: 'x' }]).nonLue === null) return attention(V.tropLourde);
  if (/^image\/hei[cf]/.test(p.type)) return attention(V.heic);
  if (avis === undefined) return null;
  return attention(avis.nonLue === 'taille' ? V.tropLourde : avis.nonLue === 'pdf_long' ? V.pdfLong : V.nonLue);
}
export const avisDeLaPiece = (messageId: string, p: PieceDecrite, lus: ReadonlyMap<string, AvisPiece>): AvisAffiche | null => avisAffiche(p, lus.get(cleAvis({ messageId, cle: p.cle })));

// État d'un modèle appris dit en une phrase sur sa ligne (section « Appris par le service » de /modeles, components/modeles-appris.tsx), pour que l'équipe
// sache après une correction s'il est essayé ou non (VOIEC-APPRIS-ACTIVATION, store/redactions.ts corrigerAppris, core/redaction.ts etatApresCorrection) :
//  - actif : essayé en observation, rien ne part ;
//  - appris avec au moins une case à personnaliser : pas encore essayé, il le sera dès que plus aucune case ne reste ;
//  - accusé de pièce né inactif (`pieceNee`, store/redactions.ts listerAppris), avec ou sans case : il reste à l'écart même corrigé (le plus prudent :
//    rien ne relit la présence d'une pièce) ; lu AVANT les cases, sinon sa ligne promettrait un essai qui n'arrivera pas ;
//  - appris sans case et sans trace de pièce : même phrase (aucune correction ne l'activera) ;
//  - coupé : aucune phrase (l'étiquette « Coupé » suffit).
// Détection des cases partagée avec la garde d'envoi (core/a-personnaliser.ts porteUnMarqueur : aucune seconde expression).
import { porteUnMarqueur } from '../../core/a-personnaliser.ts';

export const ETAT_APPRIS_EXPLIQUE = {
  actif: 'Essayé en observation : le service peut le choisir, mais rien ne part pour l’instant.',
  aRemplir: 'Pas encore essayé : il le sera en observation dès qu’aucune case à personnaliser ne restera dans le texte.',
  piece: 'Pas essayé : il est né d’un message avec une pièce jointe, il reste à l’écart même corrigé. Vous pouvez le couper.',
  // Ajouté au retour « Modèle corrigé. » : où lire l'état après la correction.
  apresCorrection: 'Son état est indiqué sur sa ligne.',
} as const;

export function etatApprisExplique(m: { etat: string; gabarit: string; pieceNee?: boolean }): string | null {
  if (m.etat === 'actif') return ETAT_APPRIS_EXPLIQUE.actif;
  if (m.etat !== 'appris') return null;
  if (m.pieceNee === true) return ETAT_APPRIS_EXPLIQUE.piece;
  return porteUnMarqueur(m.gabarit) ? ETAT_APPRIS_EXPLIQUE.aRemplir : ETAT_APPRIS_EXPLIQUE.piece;
}

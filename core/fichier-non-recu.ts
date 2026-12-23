// FICHIER-NON-RECU-1223 (demande 731) : la cliente met un lien vers une vidéo partagée, puis écrit qu'elle ne parvient pas à l'envoyer et demande un numéro ; une image
// collée dans l'e-mail était bien reçue, et l'IA a écrit « votre vidéo, que nous avons bien reçue ». Le code lit les deux cas et le dit au rédacteur
// (core/redaction.ts traiterRedaction) ; le contrôle refuse toujours une vidéo « bien reçue ». Module pur.
import { plier } from './route/texte.ts';

const LIEN = /https?:\/\/(?:[\w-]+\.)*(?:drive\.google\.com|photos\.google\.com|photos\.app\.goo\.gl|we\.tl|wetransfer\.com|swisstransfer\.com|grosfichiers\.com|dropbox\.com|icloud\.com|1drv\.ms|onedrive\.live\.com)\//i;
const FICHIER = String.raw`(?:videos?|photos?|fotos?|fichiers?|images?|pieces?|documents?|files?|pictures?|atachments?|archivos?|imagen\w*|alegat\w*|imagini|datei\w*|bilde?r?)`;
// Écrit sur le texte replié : sans accent ni apostrophe, lettre doublée réduite à une.
const ECHEC = new RegExp([
  String.raw`\bn?(?:arive|arivons|parviens|parvenons|reusis|reusi|peux|pouvons)(?: \w+)? pas (?:a )?(?:vous )?(?:les? |la )?(?:envoyer|joindre|transmetre|inserer|ajouter|metre)\b`,
  String.raw`\bimposible de (?:vous )?(?:les? |la )?(?:envoyer|joindre|transmetre|inserer|ajouter)\b`,
  String.raw`\b${FICHIER}\b.{0,40}\b(?:trop (?:lourd\w*|volumineu\w*|long\w*|gros\w*)|ne (?:pase|part|senvoie|pasent|partent) pas|to (?:large|big|heavy|long)|(?:demasiado|muy|mui) (?:pesad\w*|grande|larg\w*)|tropo (?:pesant\w*|grand\w*|lung\w*)|zu gros)\b`,
  String.raw`\bno (?:puedo|consigo|logro|pude|he podido) (?:\w+ )?(?:enviar\w*|adjuntar\w*|mandar\w*|subir\w*)\b`, String.raw`\b(?:enviar\w*|adjuntar\w*|mandar\w*|subir\w*)\b.{0,40}\bno (?:me|se) (?:deja|permite|puede)\b`,
  String.raw`\b(?:canot|can not|cant|couldnt|could not|unable to|not able to) (?:send|atach|upload)\b`,
  String.raw`\bnon (?:riesco|poso|sono riuscit\w*) (?:a )?(?:inviar\w*|alegar\w*|mandar\w*|caricar\w*)\b`,
  String.raw`\b(?:kan|konte)\b.{0,40}\bnicht (?:senden|schicken|anhangen|hochladen|verschicken)\b`,
].join('|'));

export type FichierNonRecu = 'lien_partage' | 'fichier_non_recu';
// `texte` : ce que la cliente a écrit, citation retirée. Le lien passe d'abord : la vidéo est là, une personne l'ouvre.
export function fichierNonRecu(texte: string): FichierNonRecu | null {
  if (LIEN.test(texte)) return 'lien_partage';
  return ECHEC.test(plier(texte)) ? 'fichier_non_recu' : null;
}

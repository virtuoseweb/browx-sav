// Traduction des messages (TRADUCTION-1215, core/traduction.ts) : quel texte d'un message est à traduire, sous quelle clé il est gardé. Fonctions
// pures, partagées par la collecte (jobs/traduction-messages.ts) et la page d'une demande : les deux calculent la même clé pour le même message.
import { francais } from '../../core/redaction.ts';
import { LANGUES_ENVOI, estDansLaLangue } from '../../core/langue-envoi.ts';
import { cleTraduction } from '../../core/traduction.ts';
import { separerCitation } from './fil-citations.ts';

// Le texte écrit du message (citation retirée), s'il n'est pas en français ; null sinon. Moins de trois mots : rien à traduire (« Thanks! » se lit).
export function texteATraduire(texteBrut: string): string | null {
  const propre = separerCitation(texteBrut).propre.trim();
  const mots = propre.match(/\p{L}{2,}/gu) ?? [];
  if (mots.length < 3) return null;
  // LANGUE-CLIENTE-1230 : « la », « de », « que » sont aussi espagnols : un texte espagnol pris pour du français restait sans traduction dans la page.
  if (francais(propre) && !LANGUES_ENVOI.some((l) => estDansLaLangue(propre, l))) return null;
  return propre;
}

export const cleMessageEnFrancais = (propre: string): string => cleTraduction(propre, 'fr');

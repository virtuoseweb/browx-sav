// Relance du flux pour un fil (« re-décision », lot L7a, docs/application.md §3) : une seule règle, appelée par l'application avant de lancer le
// passage `fil` et par ce passage avant de décider. Jamais deux réponses à la même cliente : refus si une réponse est en cours, d'issue inconnue
// ou déjà partie après le dernier message de la cliente. Les contrôles d'executerUn (C4, C16) restent la dernière barrière.
// Aucune lecture ni écriture : les blocages viennent de la base (store/relance-fil.ts), le fil de Gmail (déjà filtré de nos brouillons).
import type { FilGmail } from '../connectors/gmail.ts';
import type { BlocagesRelance } from '../store/relance-fil.ts';
import { estNotreEnvoi } from './entree.ts';
import type { NosEnvois } from './entree.ts';

// Identifiant d'un fil Gmail : 16 caractères hexadécimaux, vérifié par l'application ET par le passage (il voyage dans l'entrée du workflow).
export const FIL_GMAIL = /^[0-9a-f]{16}$/;

export type MotifRefusRelance =
  | 'envoi_automatique_en_attente' | 'message_manuel_en_attente' | 'message_manuel_incertain' | 'ticket_f1_en_cours' | 'reponse_en_cours_autre_fil'
  | 'reponse_deja_partie';

// Un de NOS envois (automatique, par son Message-ID ou son id Gmail) est dans le fil après le message `dernierMessage` de la cliente : la réponse
// est déjà partie. Message introuvable : vrai (fermé par défaut, le fil a changé).
export function reponseApresDernierMessage(fil: FilGmail, dernierMessage: string, nos: NosEnvois): boolean {
  const i = fil.messages.findIndex((m) => m.id === dernierMessage);
  return i < 0 || fil.messages.slice(i + 1).some((m) => estNotreEnvoi(m, nos));
}

// Ordre : ce qui est en cours sur le fil d'abord (le plus urgent à régler), puis sur un autre fil du même dossier (lot L12 : jamais deux réponses
// au niveau du dossier, store/relance-fil.ts, sqlReponseEnCoursAutreFil), puis ce qui est parti.
export function motifRefusRelance(b: BlocagesRelance, reponseDejaPartie: boolean): MotifRefusRelance | null {
  if (b.autos.length > 0) return 'envoi_automatique_en_attente';
  if (b.manuels.some((s) => s !== 'ambigu')) return 'message_manuel_en_attente';
  if (b.manuels.length > 0) return 'message_manuel_incertain';
  if (b.ticketsF1.length > 0) return 'ticket_f1_en_cours';
  if (b.autreFil === true) return 'reponse_en_cours_autre_fil';
  if (reponseDejaPartie) return 'reponse_deja_partie';
  return null;
}

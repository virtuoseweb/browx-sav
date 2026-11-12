// Lot L11 : « une exception a une suite » (docs/application.md §3). Règle PURE, sans import d'exécution : application/lib/conversation.ts
// (en-tête du dossier, L8b) l'applique à la chronologie, store/traitement.ts la redit en SQL pour la liste et les compteurs ; store/traitement.test.ts
// compare les deux sur la même base. Une suite = un envoi ou un message manuel du dossier, STRICTEMENT postérieur à la décision d'exception
// (heure de l'envoi, sinon de sa création), hors annulé et échec : un envoi planifié, prévu ou ambigu compte.
export const STATUTS_SANS_SUITE = ['annule', 'echec'] as const;

export interface EffetDeSuite { le: Date; statut: string }

export function suiteApres(decisionLe: Date, effets: readonly EffetDeSuite[]): boolean {
  return effets.some((e) => e.le.getTime() > decisionLe.getTime() && !(STATUTS_SANS_SUITE as readonly string[]).includes(e.statut));
}

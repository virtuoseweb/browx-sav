// Mots et période de la page « Pourquoi laissées » (POURQUOI-1216). Module pur, testé par pourquoi-laissees.spec.ts.
export const POURQUOI = {
  titre: 'Pourquoi laissées',
  intro: 'Chaque raison pour laquelle le service vous a laissé des demandes, la plus fréquente d’abord : ce qui l’a arrêté, ce qui manque et ce qu’il faudrait changer pour qu’il le fasse seul.',
  periode: 'Période',
  jours: (j: number): string => `${j} jours`,
  total: (n: number, j: number): string => `${n} demande${n > 1 ? 's' : ''} laissée${n > 1 ? 's' : ''} sur ${j} jours`,
  compte: (decisions: number, dossiers: number): string => `${decisions} fois${dossiers !== decisions ? ` (${dossiers} dossiers)` : ''} :`,
  reprises: (n: number, total: number): string => `${n === total ? 'Toutes' : `Dont ${n}`} dans des conversations reprises par l’équipe : le service s’en est retiré par règle, et cette raison est celle de la conversation rejouée sans la réponse de l’équipe.`,
  derriere: 'Et même sans la pièce jointe, le texte seul l’aurait arrêté :',
  manque: 'Ce qui manque :',
  automatiser: 'Pour qu’il le fasse seul :',
  sujets: 'Sujet lu :',
  exemples: 'Exemples :',
  dossier: (id: number): string => `dossier ${id}`,
  nonDecrite: 'Raison pas encore décrite en clair.',
  vide: 'Aucune demande laissée sur cette période.',
  indisponible: 'Lecture impossible pour le moment. Rechargez la page.',
} as const;

const PERIODES = [7, 30, 90] as const;
export function periodePourquoi(v: string | string[] | undefined): number {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return (PERIODES as readonly number[]).includes(n) ? n : 30;
}

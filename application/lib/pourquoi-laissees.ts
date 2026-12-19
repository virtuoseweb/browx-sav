// Mots et période de la page « Pourquoi laissées » (POURQUOI-1216). Module pur, testé par pourquoi-laissees.spec.ts.
export const POURQUOI = {
  titre: 'Pourquoi laissées',
  intro: 'Chaque raison pour laquelle le service vous a laissé des demandes, la plus fréquente d’abord : ce qui l’a arrêté, ce qui manque et ce qu’il faudrait changer pour qu’il le fasse seul.',
  periode: 'Période',
  jours: (j: number): string => `${j} jours`,
  total: (n: number, j: number): string => `${n} demande${n > 1 ? 's' : ''} laissée${n > 1 ? 's' : ''} sur ${j} jours`,
  compte: (decisions: number, dossiers: number): string => `${decisions} fois${dossiers !== decisions ? ` (${dossiers} dossiers)` : ''} :`,
  reprises: (n: number, total: number): string => `${n === total ? 'Toutes' : `Dont ${n}`} dans des conversations reprises par l’équipe : le service s’en est retiré par règle, et cette raison est celle de la conversation rejouée sans la réponse de l’équipe.`,
  // RATTRAPEES-1219 : demandes décidées en direct, que la simulation du même message aurait fait partir avec le dernier recours du service.
  rattrapees: (n: number, total: number): string => `${n === total ? 'Toutes' : `Dont ${n}`} où le service aurait quand même répondu en simulation, par son dernier recours : une réponse pas encore prouvée, qui ne part pas seule aujourd’hui.`,
  // COMME-EQUIPE-1219 : le signal de progrès de la page (Brow.X, 2026-12-19). La simulation du même message répond et le juge la trouve comparable à l'équipe.
  commeEquipe: (n: number, total: number): string => `${n === total ? 'Toutes' : `Dont ${n}`} où le service aurait répondu comme l’équipe : seul l’envoi fermé l’arrête.`,
  commeEquipeTotal: (n: number, total: number): string => `${n} sur ${total} : le service aurait répondu comme l’équipe, seul l’envoi fermé l’arrête. C’est le chiffre à faire monter.`,
  derriere: 'Et même sans la pièce jointe, le texte seul l’aurait arrêté :',
  // POURQUOI-VRAIE-1218 : la pièce non demandée n'est pas la cause quand le texte seul aurait aussi laissé la demande ; la raison du texte est la cause.
  avecPiece: (n: number, total: number): string => `${n === total ? 'Toutes' : `Dont ${n}`} avec une pièce jointe non demandée : la pièce est lue, ce n’est pas elle qui arrête le service, c’est le texte.`,
  manque: 'Ce qui manque :',
  automatiser: 'Pour qu’il le fasse seul :',
  sujets: 'Sujet lu :',
  exemples: 'Exemples :',
  dossier: (id: number): string => `demande n° ${id}`, // « dossier » n'est pas un mot de l'équipe (docs/ux-equipe.md §4)
  nonDecrite: 'Raison pas encore décrite en clair.',
  vide: 'Aucune demande laissée sur cette période.',
  indisponible: 'Lecture impossible pour le moment. Rechargez la page.',
} as const;

// Raison du texte derrière une pièce jointe, en quelques mots : le libellé du motif, sauf l'étape interne de lecture d'une réponse.
const DERRIERE_COURT: Record<string, string> = { suite_a_classer: 'Réponse de la cliente que le service n’avait pas encore lue' };
export const derriereCourt = (motif: string, libelle: (m: string) => string | null): string | null =>
  Object.hasOwn(DERRIERE_COURT, motif) ? DERRIERE_COURT[motif]! : libelle(motif);

const PERIODES = [7, 30, 90] as const;
export function periodePourquoi(v: string | string[] | undefined): number {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return (PERIODES as readonly number[]).includes(n) ? n : 30;
}

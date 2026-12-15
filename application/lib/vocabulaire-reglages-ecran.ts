// Textes du panneau « Réglages » de chaque écran et du bouton « Apprendre de l'historique » (Simon, 2026-12-15). Français simple, une phrase courte.
export const REGLAGES_ECRAN = {
  bouton: 'Réglages',
  titre: 'Réglages de cet écran',
  illisible: 'Je n’arrive pas à lire les réglages pour l’instant.',
  toutLeReste: 'Tous les réglages',
} as const;

export const APPRENDRE_HISTORIQUE = {
  bouton: 'Apprendre de l’historique',
  phrase: 'Le service relit des conversations passées déjà traitées par l’équipe, pour s’exercer. Rien n’est envoyé.',
  confirmer: 'Oui, lancer',
  annuler: 'Annuler',
  jamais: 'Jamais lancé pour l’instant.',
  coupe: 'L’observation est coupée : ce lancement ne fera rien tant que Simon ne l’a pas rouverte.',
  enCours: 'En cours.',
  accepte: 'C’est demandé : la lecture commence dans quelques secondes.',
  ambigu: 'Je ne sais pas si c’est parti. Regardez avant de relancer.',
  refus: 'Le lancement n’a pas pu partir. Réessayez dans une minute.',
  jeton: 'Ce bouton n’est pas disponible pour l’instant.',
  dernier: (quand: string, n: number): string => `Dernière lecture : ${quand}, ${n} conversation${n > 1 ? 's' : ''} lue${n > 1 ? 's' : ''}.`,
  derniereEchec: (quand: string): string => `Dernière lecture : ${quand}, sans réussir.`,
} as const;

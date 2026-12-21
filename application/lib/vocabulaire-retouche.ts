// Retouche du brouillon (COPILOTE-1218) : mots de l'écran, courts, pour une équipe non technique.
export const RETOUCHE = {
  plusCourt: 'Plus court',
  plusChaleureux: 'Plus chaleureux',
  consigne: 'Dites-lui…',
  consigneExemple: 'Dites-lui… ex. que son colis repart lundi (le champ peut être vide : la réponse est écrite d’après vos mots)',
  reecrire: 'Réécrire',
  enCours: 'Réécriture…',
  annuler: 'Revenir au texte d’avant',
  fait: {
    court: 'Texte raccourci. Relisez-le avant d’envoyer.',
    chaleureux: 'Texte réchauffé. Relisez-le avant d’envoyer.',
    consigne: 'Texte réécrit. Relisez-le avant d’envoyer.',
  },
  vide: 'Écrivez ou insérez d’abord une réponse.',
  consigneVide: 'Écrivez ce qu’il faut lui dire.',
  tropLong: 'Réponse trop longue pour être réécrite.',
  gardeRefusee: 'La réécriture ajoutait un numéro ou un lien absent de votre consigne. Votre texte n’a pas bougé : écrivez ce numéro ou ce lien dans la consigne.',
  delai: 'La réécriture a pris trop de temps. Réessayez.',
  indisponible: 'Réécriture indisponible pour le moment.',
} as const;

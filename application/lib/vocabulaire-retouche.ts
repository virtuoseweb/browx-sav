// Retouche du brouillon (COPILOTE-1218) : mots de l'écran, courts, pour une équipe non technique.
export const RETOUCHE = {
  plusCourt: 'Plus court',
  plusChaleureux: 'Plus chaleureux',
  consigne: 'Dites-lui…',
  consigneTitre: 'Dites à l’IA quoi répondre',
  consigneExemple: 'Ex. : oui pour continuer la collaboration, qu’elle envoie la liste des produits souhaités',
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
  aVerifier: (l: readonly string[]) => `À vérifier : ${l.join(', ')}.`,
  lienRetire: 'Un lien ou une adresse ajouté par l’IA a été retiré.',
  reconnecter: 'Votre session a expiré. Copiez votre texte, puis reconnectez-vous.',
  delai: 'La réécriture a pris trop de temps. Votre texte n’a pas bougé : recliquez sur « Réécrire ».',
  indisponible: 'Réécriture indisponible pour le moment. Votre texte n’a pas bougé.',
} as const;

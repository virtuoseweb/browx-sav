// Mots de la liste des pièces jointes (lot B), pour l'équipe : phrases courtes, aucun mot de la machine (docs/ux-equipe.md §4).
export const PIECES = {
  titre: 'Pièces jointes',
  ouvrir: 'Ouvrir',
  telecharger: 'Télécharger',
  sansNom: 'Pièce jointe sans nom',
  emailJoint: 'E-mail joint',
  indisponible: 'Non disponible ici',
  ouvreDans: (nom: string) => `Ouvrir ${nom} dans un nouvel onglet`,
  telechargeNom: (nom: string) => `Télécharger ${nom}`,
} as const;

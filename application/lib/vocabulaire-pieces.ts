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

// « Joindre les pièces de la cliente » à un message pour Futurlog (components/pieces-futurlog.tsx).
export const PIECES_FUTURLOG = {
  titre: (n: number) => `Joindre les pièces de la cliente (${n})`,
  liste: 'Pièces envoyées par la cliente',
  aide: 'Cochez celles à envoyer à Futurlog : 10 au plus, photos ou PDF de 10 Mo au plus.',
  demandees: 'Futurlog demande des preuves : les pièces de la cliente sont cochées. Ouvrez-les et décochez celles qui ne servent pas.',
  demandeesAChoisir: 'Futurlog demande des preuves : ouvrez les pièces de la cliente et cochez celles qui conviennent.',
  demandeesAttestation: 'Futurlog demande l’attestation signée et la pièce d’identité : ouvrez les pièces de la cliente et cochez celles qui conviennent. Pour Chronopost, un dépôt de plainte remplace la pièce d’identité.',
  demandeesSansPiece: 'Futurlog demande des preuves, mais la cliente n’a encore envoyé aucune pièce : demandez-les-lui dans « Répondre ».',
  illisibles: 'Les pièces de la cliente n’ont pas pu être lues. Réessayez dans un instant.',
  dejaEnvoyee: 'déjà envoyée dans ce ticket',
  raison: { format: 'Futurlog n’accepte que les photos JPG ou PNG et les PDF', taille: 'plus de 10 Mo : Futurlog la refuse', illisible: 'non lisible ici' },
} as const;

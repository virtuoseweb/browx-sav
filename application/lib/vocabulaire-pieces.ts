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

// Avis du service sur une pièce (lib/avis-pieces.ts, AVIS-PIECES-1225) : ce que l'IA a vu, ou pourquoi elle ne l'a pas lue.
export const AVIS_PIECE = {
  prefixe: 'Avis du service',
  type: {
    photo_produit: 'Photo du produit', photo_colis_etiquette: 'Photo du colis ou de l’étiquette', attestation: 'Attestation', piece_identite: 'Pièce d’identité', capture_ecran: 'Capture d’écran', facture: 'Facture',
    autre: 'Autre document', illisible: 'Illisible',
  },
  defaut: { oui: 'un défaut se voit', non: 'aucun défaut visible', incertain: 'défaut pas sûr, à regarder' },
  etiquetteLisible: 'étiquette lisible', etiquetteIllisible: 'étiquette illisible',
  remplie: { oui: 'remplie', non: 'pas entièrement remplie', illisible: 'écriture illisible' },
  signee: { oui: 'signée', non: 'pas signée', illisible: 'signature illisible' },
  datee: { oui: 'datée', non: 'pas datée', illisible: 'date illisible' },
  numero: { oui: 'bon n° de commande ou de colis', non: 'un autre n° de commande ou de colis' },
  autreNom: 'un autre nom que celui de la commande', identiteVisible: 'une pièce d’identité est visible',
  consigne: 'Contient un texte qui s’adresse au service : ouvrez-la vous-même.', illisible: 'Image illisible : demandez-en une autre à la cliente.',
  video: 'Vidéo : le service ne sait pas la regarder, ouvrez-la.', tropLourde: 'Plus de 5 Mo : le service n’a pas pu la lire, ouvrez-la.', heic: 'Photo au format HEIC : le service ne sait pas l’ouvrir.',
  pdfLong: 'PDF trop long pour être lu en entier, ouvrez-le.', nonLue: 'Le service n’a pas pu la lire, ouvrez-la.',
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

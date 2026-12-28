// Mots de l'écran « Factures et documents » (FACTURES-1219) : courts, sans jargon (équipe non technique).
// Attestations vierges à faire remplir par la cliente (lib/attestations.ts), dans l'ordre d'affichage.
export const ATTESTATIONS = ['non_reception', 'non_reception_gls', 'non_reception_dpd', 'non_detention', 'non_conformite'] as const;
// DOCUMENTS-EQUIPE-1228 : guides de Brow.X, joints comme une attestation mais montrés à part.
export const GUIDES = ['guide_pure_k'] as const;
export type CleAttestation = (typeof ATTESTATIONS)[number] | (typeof GUIDES)[number];

export const DOCUMENTS = {
  titre: 'Joindre un fichier, un guide, une attestation ou une facture',
  fichiers: 'Fichiers de votre ordinateur',
  choisir: 'Choisir un fichier',
  choisirAutre: 'Ajouter un autre fichier',
  fichiersAide: 'PDF, photo, Word, Excel ou texte. 4 Mo au plus en tout.',
  fichiersChoisis: 'Fichiers choisis',
  enlever: 'Enlever',
  lecture: 'Vérification du fichier…',
  rechoisir: 'Votre réponse n’est pas partie. Votre texte est là, mais les documents ne sont plus joints : choisissez-les de nouveau.',
  equipe: 'Vos documents',
  gerer: 'Gérer les documents',
  nouvelOnglet: ' (nouvel onglet)',
  pasPrets: 'L’envoi de vos propres fichiers n’est pas encore disponible. Il s’ouvrira bientôt, sans rien faire.',
  attestations: 'Attestations à faire remplir par la cliente',
  attestation: {
    non_reception: 'Colis non reçu (tous transporteurs, sauf GLS et DPD)',
    non_reception_gls: 'Colis non reçu, livré par GLS',
    non_reception_dpd: 'Colis non reçu, livré par DPD',
    non_detention: 'Produits non reçus (non-détention)',
    non_conformite: 'Commande non conforme (mauvais produit)',
    guide_pure_k: 'Guide PURE K',
  } satisfies Record<CleAttestation, string>,
  resumeCoches: (n: number) => (n === 1 ? '1 document sera joint à votre réponse' : `${n} documents seront joints à votre réponse`),
  commande: 'Commande',
  liste: 'Documents de la commande',
  type: {
    facture: 'Facture',
    avoir: 'Avoir (note de crédit)',
    bon_livraison: 'Bon de livraison',
    recu: 'Reçu',
    retour: 'Formulaire de retour',
  },
  factureRectificative: 'Facture corrigée (rectificative)',
  factureCorrigee: 'Facture corrigée',
  voir: 'Voir',
  corriger: 'Corriger la facture',
  aideVide: 'Laissez vide pour la facture d’origine.',
  aideCorrige: 'La facture garde le numéro de la commande, avec vos corrections. Les montants ne changent pas.',
  aideCorrigePro: 'Mode pro : la facture devient une facture rectificative (-R1) qui remplace l’originale. Les montants ne changent pas.',
  nom: 'Nom',
  societe: 'Société',
  adresse: 'Adresse de facturation',
  tva: 'N° de TVA',
  remarque: 'Remarque imprimée sur la facture (facultatif)',
  tvaLue: 'N° de TVA repris du message de la cliente : vérifiez-le.',
  ia: 'Remplir avec l’IA',
  iaEnCours: 'Lecture du message…',
  iaAttendre: 'Je lis la correction demandée : envoyez dans quelques secondes.',
  iaIssue: {
    repos: '',
    ok: 'Rempli d’après le message de la cliente : relisez avant d’envoyer.',
    rien: 'La cliente ne donne pas d’informations de facturation dans ses messages.',
    refus: 'L’IA ne répond pas pour l’instant. Remplissez les champs à la main.',
  },
  envoi: 'Cochez les documents à joindre : ils partent avec votre réponse, au clic sur Envoyer.',
} as const;

// DOCUMENTS-EQUIPE-1228 : refus d'un fichier, les mêmes mots avant l'envoi (dans la page) et après (lib/vocabulaire-equipe.ts REFUS_MANUEL).
export const REFUS_FICHIER = {
  fichier_type_refuse: 'Ce fichier ne peut pas être joint. Choisissez un PDF, une photo (JPG, PNG, WEBP, GIF, HEIC), un Word, un Excel, un document LibreOffice ou un fichier texte.',
  fichier_vide: 'Ce fichier est vide ou illisible. Ouvrez-le sur votre ordinateur, puis choisissez-le de nouveau.',
  fichiers_trop_lourds: 'C’est trop lourd : 4 Mo au plus pour les fichiers choisis. Réduisez le fichier ou enlevez-en un.',
  trop_de_documents: 'Dix documents au plus par réponse. Enlevez-en un.',
  documents_trop_lourds: 'Les documents choisis sont trop lourds pour un seul e-mail : 15 Mo au plus en tout. Enlevez-en un.',
} as const;

// Page « Documents à joindre » (/modeles/documents), tenue par toute l'équipe.
export const PAGE_DOCUMENTS = {
  titre: 'Documents à joindre',
  intro: 'Ajoutez ici les documents que vous envoyez souvent. Ils sont ensuite proposés dans « Répondre », avec une case à cocher.',
  dejaLa: 'Le guide PURE K, les attestations et les factures sont déjà proposés : inutile de les ajouter.',
  ajouter: 'Ajouter un document',
  nom: 'Nom du document',
  nomAide: 'C’est le nom que la cliente verra sur le fichier.',
  enregistrer: 'Ajouter à la liste',
  enregistrement: 'Ajout en cours…',
  liste: 'Votre liste',
  vide: 'Aucun document pour l’instant.',
  indisponible: 'La liste n’est pas encore disponible. Elle s’ouvrira bientôt, sans rien faire.',
  par: (qui: string, quand: string) => `Ajouté par ${qui} le ${quand}`,
  gerer: 'Renommer ou retirer',
  renommer: 'Renommer',
  confirmer: 'Oui, retirer ce document de la liste',
  retirer: 'Retirer',
  sansFichier: 'Choisissez un fichier.',
  retour: {
    ajoute: 'Document ajouté : il est proposé dans « Répondre ». Si une demande est déjà ouverte, rechargez-la.',
    renomme: 'Document renommé.',
    retire: 'Document retiré de la liste. Une réponse déjà en attente part avec son fichier.',
    introuvable: 'Ce document n’est plus dans la liste.',
    titre_invalide: 'Donnez un nom de 80 caractères au plus.',
    liste_pleine: 'La liste est pleine : 40 documents au plus. Retirez-en un d’abord.',
  },
} as const;

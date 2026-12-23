// Mots de l'écran « Factures et documents » (FACTURES-1219) : courts, sans jargon (équipe non technique).
// Attestations vierges à faire remplir par la cliente (lib/attestations.ts), dans l'ordre d'affichage.
export const ATTESTATIONS = ['non_reception', 'non_reception_gls', 'non_reception_dpd', 'non_detention', 'non_conformite'] as const;
export type CleAttestation = (typeof ATTESTATIONS)[number];

export const DOCUMENTS = {
  titre: 'Joindre une facture, une attestation ou un document',
  attestations: 'Attestations à faire remplir par la cliente',
  attestation: {
    non_reception: 'Colis non reçu (tous transporteurs, sauf GLS et DPD)',
    non_reception_gls: 'Colis non reçu, livré par GLS',
    non_reception_dpd: 'Colis non reçu, livré par DPD',
    non_detention: 'Produits non reçus (non-détention)',
    non_conformite: 'Commande non conforme (mauvais produit)',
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
  iaIssue: {
    repos: '',
    ok: 'Rempli d’après le message de la cliente : relisez avant d’envoyer.',
    rien: 'La cliente ne donne pas d’informations de facturation dans ses messages.',
    refus: 'L’IA ne répond pas pour l’instant. Remplissez les champs à la main.',
  },
  envoi: 'Cochez les documents à joindre : ils partent avec votre réponse, au clic sur Envoyer.',
} as const;

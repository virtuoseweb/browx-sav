// Définitions des intentions pour l'étape de classification (specs : docs/flux-*.md).
// Le texte sert de consigne au modèle : il doit rester stable (cache de requête).

import { INTENTS } from './types.ts';
import type { Intent } from './types.ts';

export interface IntentDefinition {
  definition: string;
  distinguish: string;
}

export const INTENT_DEFINITIONS: Record<Intent, IntentDefinition> = {
  suivi_colis: {
    definition:
      "Le client demande où en est sa commande ou son colis : suivi qui n'avance pas, retard, colis en transit, ou « ma commande est-elle partie ? ».",
    distinguish:
      "Le suivi n'indique PAS « livré ». Si le suivi indique livré mais que le client n'a rien reçu : livre_non_recu. Colis en point relais, retour à l'expéditeur, incident transporteur : point_relais.",
  },
  livre_non_recu: {
    definition:
      "Le suivi ou le transporteur indique que le colis est livré (avec ou sans signature), mais le client déclare ne rien avoir reçu ou n'avoir rien signé. Une non-réception (« je n'ai rien reçu », « pas réceptionnée ») reste livre_non_recu quand le client demande en plus d'être remboursé ; « pas encore arrivé » sans « livré » est un suivi_colis.",
    distinguish:
      "Remboursement demandé pour un colis non reçu : livre_non_recu, pas autre_sav. Colis simplement en retard ou en transit : suivi_colis. Colis disponible en point relais ou retourné à l'expéditeur : point_relais.",
  },
  retractation: {
    definition:
      "Le client veut retourner ou échanger des produits qu'il a COMMANDÉS par choix : changement d'avis, plus besoin, produit qui ne convient pas, erreur de commande de sa part (« j'ai commandé le mauvais produit »), demande de remboursement après changement d'avis.",
    distinguish:
      "Repère : « j'ai commandé… ». Si le client dit avoir REÇU un autre produit que celui commandé (« on m'a envoyé… ») : erreur_preparation. Produit reçu cassé ou défectueux : produit_defectueux. Annulation avant expédition : annulation.",
  },
  erreur_preparation: {
    definition:
      "Le client a reçu autre chose que sa commande à cause de notre préparation : mauvais produit reçu, quantité incorrecte, article manquant dans le colis, conditionnement différent de l'attendu.",
    distinguish:
      "Repère : « on m'a envoyé… », « il manque… ». Si le client s'est trompé en commandant : retractation. Produit abîmé, cassé ou qui ne fonctionne pas : produit_defectueux. Colis entier non reçu : suivi_colis ou livre_non_recu.",
  },
  produit_defectueux: {
    definition:
      "Le produit reçu est défectueux, abîmé, cassé, périmé ou ne fonctionne pas, quelle que soit la demande associée (retour, remplacement, remboursement).",
    distinguish:
      "« Je veux retourner mon produit » sans défaut allégué : retractation. Produit différent de celui commandé sans défaut : erreur_preparation.",
  },
  annulation: {
    definition:
      "Le client veut annuler une commande avant qu'elle soit expédiée, ou demande l'annulation d'une commande déjà passée.",
    distinguish:
      "Colis déjà reçu et renvoi souhaité : retractation. Changement d'adresse ou d'article sans annuler : modification.",
  },
  modification: {
    definition:
      "Le client veut modifier une commande non encore expédiée : adresse de livraison, article, quantité, coordonnées.",
    distinguish:
      "Annuler entièrement la commande : annulation. Adresse erronée sur un colis déjà parti avec incident transporteur : point_relais.",
  },
  facture: {
    definition:
      "Le client demande une facture, un justificatif de paiement, une modification de facture (TVA, raison sociale, adresse de facturation).",
    distinguish:
      "Remboursement ou paiement refusé non lié à un document : autre_sav.",
  },
  point_relais: {
    definition:
      "Colis en point relais (retrait, dépassement du délai de garde), retourné à l'expéditeur, adresse incorrecte détectée par le transporteur, ou tout autre incident de livraison causé par le transporteur.",
    distinguish:
      "Simple demande de suivi sans incident : suivi_colis. Indiqué livré mais non reçu : livre_non_recu.",
  },
  autre_sav: {
    definition:
      "Demande d'un client ou d'un professionnel ayant acheté ou voulant acheter, hors des flux ci-dessus : question sur un produit, le stock, un compte, un paiement, un remboursement sans motif de rétractation, une réclamation générale.",
    distinguish:
      "Le message n'est pas une demande de client (prospection, partenariat, candidature) : hors_perimetre.",
  },
  hors_perimetre: {
    definition:
      "Le message n'est pas une demande de service après-vente : prospection commerciale, offre de service, partenariat, collaboration, candidature, démarchage, message sans objet.",
    distinguish:
      "Un client existant ou potentiel qui pose une question sur un produit ou une commande : autre_sav ou un flux dédié.",
  },
};

// Bloc de texte stable décrivant toutes les intentions, dans l'ordre de INTENTS.
export function renderIntentGuide(): string {
  return INTENTS.map((intent) => {
    const d = INTENT_DEFINITIONS[intent];
    return `- ${intent} : ${d.definition}\n  Distinction : ${d.distinguish}`;
  }).join('\n');
}

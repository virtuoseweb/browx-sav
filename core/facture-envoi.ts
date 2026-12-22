// Facture envoyée quand la commande est expédiée (FACTURE-AUTO-1221, réunion du 21/12 : « dès que le colis est en statut traité sur Shopify, tu envoies un
// e-mail : merci pour votre commande, votre colis a été préparé, retrouvez votre facture en pièce jointe »). Fonctions pures : qui reçoit, et le texte.
// Texte fixe, aucune date, aucun montant, aucun lien ; il remplace l'e-mail de Simple Invoice.

export interface CommandeTraitee {
  numero: string; // « #19749 »
  statut: string; // displayFulfillmentStatus brut
  annulee: boolean;
  total: number | null; // centimes ; null : illisible
  rembourseEntier: boolean;
  traiteeLe: Date | null; // dernière expédition non annulée ; null : aucune ou illisible
}

export type RaisonSansFacture = 'pas_traitee' | 'avant_ouverture' | 'annulee' | 'sans_montant' | 'remboursee';

// null : la facture part. `pas_traitee` et `avant_ouverture` ne sont pas gardées en base (la commande peut changer, ou n'a jamais été concernée) : une commande
// partie en plusieurs colis n'est « traitée » qu'au dernier. `avant_ouverture` : expédiée avant que le réglage soit ouvert, Simple Invoice s'en est chargé.
export function raisonSansFacture(c: CommandeTraitee, ouvertDepuis: Date): RaisonSansFacture | null {
  if (c.statut !== 'FULFILLED' || c.traiteeLe === null) return 'pas_traitee';
  if (c.traiteeLe.getTime() < ouvertDepuis.getTime()) return 'avant_ouverture';
  if (c.annulee) return 'annulee';
  if (c.total === null || c.total <= 0) return 'sans_montant'; // renvoi gratuit : aucune facture
  if (c.rembourseEntier) return 'remboursee';
  return null;
}

export const objetFacture = (numero: string): string => `Votre facture Brow.X, commande ${numero}`;

export const texteFacture = (numero: string): string => [
  'Bonjour,',
  '',
  'Merci pour votre commande ! 💗',
  '',
  `Votre commande ${numero} a été préparée. Vous trouverez votre facture en pièce jointe.`,
  '',
  'Une question ? Répondez simplement à cet e-mail.',
  '',
  'Merci pour votre confiance. Belle journée,',
  'L’équipe Brow.X Professionnel ✨',
].join('\n');

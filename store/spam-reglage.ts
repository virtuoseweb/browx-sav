// Réglage « e-mails de clientes tombés dans le Spam » (SPAM-REMONTE-1223) : ABSENT = OUVERT (demande de Brow.X) ; seul `oui` ou l'absence ouvrent,
// toute autre valeur coupe. Couper : toute l'équipe ; rouvrir : administration.
export const CLE_SPAM_REMONTE = 'spam_remonte';
export const spamRemonteDeValeur = (v: string | null): boolean => v === null || v === 'oui';

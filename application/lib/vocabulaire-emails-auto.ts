// Mots de l'écran « E-mails automatiques » (EMAILS-AUTO-1222) : courts, sans jargon.
import type { Evenement, RefusEmail, VariableEmail } from '../../core/emails-auto.ts';
import type { TypeDocument } from '../../core/facture.ts';

export const EVENEMENT_EQUIPE: Readonly<Record<Evenement, { nom: string; quand: string; shopify: string | null }>> = {
  commande_passee: { nom: 'Commande passée', quand: 'La cliente vient de payer sa commande.', shopify: 'Shopify envoie toujours sa propre confirmation de commande : la cliente recevra les deux.' },
  paiement_attendu: { nom: 'Paiement attendu', quand: 'La commande est passée, mais pas encore payée (virement par exemple).', shopify: null },
  expediee_en_partie: { nom: 'Expédiée en partie', quand: 'Un premier colis est parti, le reste suivra.', shopify: 'expédition' },
  commande_expediee: { nom: 'Commande expédiée', quand: 'Toute la commande est expédiée.', shopify: 'expédition' },
  en_livraison: { nom: 'En cours de livraison', quand: 'Le transporteur livre le colis.', shopify: 'en cours de livraison' },
  livraison_echouee: { nom: 'Livraison échouée', quand: 'Le transporteur n’a pas pu livrer.', shopify: null },
  commande_livree: { nom: 'Commande livrée', quand: 'Tous les colis sont livrés.', shopify: 'livraison' },
  commande_annulee: { nom: 'Commande annulée', quand: 'La commande vient d’être annulée.', shopify: 'annulation' },
  commande_remboursee: { nom: 'Remboursement', quand: 'Un remboursement, total ou partiel, vient d’être fait.', shopify: 'remboursement' },
};
export const doublonShopify = (e: Evenement): string | null => {
  const s = EVENEMENT_EQUIPE[e].shopify;
  if (s === null || e === 'commande_passee') return s;
  return `Shopify peut déjà envoyer le sien. Pour éviter un doublon, coupez sa notification (${s}) dans Shopify : Paramètres, puis Notifications.`;
};

export const CHAMPS_EMAIL: Readonly<Record<VariableEmail, string>> = {
  prenom: 'Prénom', numero: 'N° de commande', total: 'Montant', transporteur: 'Transporteur', numero_suivi: 'N° de suivi', lien_suivi: 'Bouton de suivi', montant_rembourse: 'Montant remboursé',
};
export const PIECE_EMAIL: Readonly<Record<TypeDocument, string>> = { facture: 'Facture', avoir: 'Avoir', bon_livraison: 'Bon de livraison', recu: 'Reçu', retour: 'Formulaire de retour' };
export const delaiEnMots = (j: number): string => (j === 0 ? 'Tout de suite' : `${j} jour${j > 1 ? 's' : ''} après`);

export const EMAILS_AUTO = {
  onglet: 'E-mails automatiques',
  ongletGroupe: 'À un groupe',
  titre: 'E-mails automatiques',
  phrase: 'Choisissez l’e-mail que la cliente reçoit à chaque étape de sa commande.',
  quandPart: 'Envoi depuis votre boîte Gmail à 11 h et 19 h 30, du dimanche au vendredi.',
  pasPret: 'Cet écran s’ouvrira après le prochain envoi de 11 h ou 19 h 30.',
  aucun: 'Aucun e-mail',
  creer: 'Créer',
  nouveau: 'Nouvel e-mail',
  actif: 'Activé',
  coupe: 'Coupé',
  envoyes: (n: number): string => `${n} envoyé${n > 1 ? 's' : ''} en 30 jours`,
  nom: 'Nom (pour vous)',
  evenement: 'Quand l’envoyer',
  delai: 'Délai',
  piece: 'Document joint',
  sansPiece: 'Aucun',
  sujet: 'Objet',
  texte: 'Texte',
  champs: 'Ajouter',
  apercu: 'Aperçu',
  apercuNote: 'Avec une commande d’exemple.',
  enregistrer: 'Enregistrer',
  enregistrement: 'Enregistrement…',
  iaTitre: 'Écrire avec l’IA',
  iaAide: 'Dites ce que l’e-mail doit dire. L’IA ne met ni prix, ni date, ni lien que vous n’avez pas donnés.',
  iaBouton: 'Écrire',
  iaEnCours: 'Écriture…',
  iaAnnuler: 'Revenir au texte d’avant',
  iaFait: 'Texte écrit. Relisez-le avant d’enregistrer.',
  iaVide: 'Dites d’abord ce que l’e-mail doit dire.',
  iaGarde: 'L’IA a ajouté un nombre, un lien ou un champ que vous n’aviez pas donné. Rien n’a changé.',
  iaIndisponible: 'L’IA ne répond pas pour l’instant. Rien n’a changé.',
  envoiTitre: 'Envoi',
  activer: 'Activer l’envoi',
  couper: 'Couper l’envoi',
  activerCase: 'J’ai relu l’e-mail. Il partira seul à chaque nouvelle commande concernée.',
  activerNote: 'Seules les commandes concernées à partir de maintenant le recevront.',
  coupeNote: 'Coupé : rien ne part.',
  actifNote: 'Activé : il part seul.',
  reserve: 'L’activation est réservée à l’administration.',
  modifie: 'Enregistrez d’abord vos changements.',
  factureDoublon: 'Simple Invoice envoie peut-être encore les factures : arrêtez-le avant d’activer.',
  retirer: 'Retirer cet e-mail',
  retirerNote: 'Il disparaît de la liste et ne part plus. Les envois déjà faits restent dans l’historique.',
  derniers: 'Derniers envois',
  aucunEnvoi: 'Aucun envoi pour le moment.',
  envoye: 'Envoyé',
  echec: 'À vérifier dans Gmail',
} as const;

export const RETOUR_EMAIL: Readonly<Record<string, { texte: string; erreur?: true }>> = {
  cree: { texte: 'E-mail créé. Il est coupé tant qu’il n’est pas activé.' },
  enregistre: { texte: 'E-mail enregistré.' },
  active: { texte: 'Envoi activé. Les prochaines commandes concernées le recevront.' },
  coupe: { texte: 'Envoi coupé. Plus rien ne part.' },
  retire: { texte: 'E-mail retiré.' },
  reserve: { texte: 'L’activation est réservée à l’administration.', erreur: true },
  confirmer: { texte: 'Cochez la case avant d’activer l’envoi.', erreur: true },
  change: { texte: 'Cet e-mail vient d’être modifié. Relisez-le, puis activez-le.', erreur: true },
  introuvable: { texte: 'Cet e-mail n’existe plus.', erreur: true },
};
export const REFUS_EMAIL: Readonly<Record<RefusEmail | 'reserve_admin' | 'introuvable' | 'modifie_entre_temps', string>> = {
  evenement_inconnu: 'Choisissez quand l’envoyer.', intitule_vide: 'Donnez un nom à cet e-mail.', intitule_long: 'Nom trop long : 80 caractères au plus.', delai_invalide: 'Choisissez un délai entre 0 et 30 jours.',
  sujet_vide: 'Écrivez l’objet.', sujet_long: 'Objet trop long : 150 caractères au plus.', contenu_vide: 'Écrivez le texte.', contenu_long: 'Texte trop long : 5 000 caractères au plus.',
  piece_invalide: 'Ce document ne va pas avec ce moment.', variable_inconnue: 'Ce champ n’existe pas à ce moment de la commande :', a_personnaliser: 'Il reste un mot à compléter entre crochets.',
  reserve_admin: 'E-mail activé : son moment, son délai et son document sont réservés à l’administration. Coupez-le d’abord.', introuvable: 'Cet e-mail n’existe plus.',
  modifie_entre_temps: 'Quelqu’un vient de modifier cet e-mail. Copiez votre texte, puis rechargez la page.',
};

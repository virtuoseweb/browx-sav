// Mots de l'écran « Litiges Futurlog » (LITIGES-FUTURLOG-1222), dans les mots de l'équipe (docs/ux-equipe.md §4). Sans import serveur.
import type { CauseLitige, EtatLitige } from '../../core/litiges.ts';

export const CAUSES: Readonly<Record<CauseLitige, string>> = {
  colis_perdu: 'Colis perdu',
  livre_non_recu: 'Colis indiqué livré, non reçu',
  colis_abime: 'Colis abîmé',
  erreur_preparation: 'Erreur de préparation',
  produit_manquant: 'Produit manquant',
  autre: 'Autre problème',
};
export const ETATS: Readonly<Record<EtatLitige, string>> = {
  a_reclamer: 'À réclamer',
  reclame: 'Réclamé',
  accepte: 'Accepté par Futurlog',
  refuse: 'Refusé par Futurlog',
  regle: 'Réglé',
  sans_suite: 'Sans suite',
};
// Bouton qui mène à chaque état.
export const BOUTONS_ETAT: Readonly<Record<Exclude<EtatLitige, 'a_reclamer'>, string>> = {
  reclame: 'Je l’ai réclamé',
  accepte: 'Futurlog accepte',
  refuse: 'Futurlog refuse',
  regle: 'Réglé',
  sans_suite: 'Sans suite',
};

export const euros = (centimes: number): string => `${Math.floor(centimes / 100)},${String(centimes % 100).padStart(2, '0')} €`;

export const LITIGES = {
  titre: 'Litiges Futurlog',
  ongletNavigateur: 'Litiges Futurlog · SAV Brow.X',
  intro: 'Ce que Futurlog doit à Brow.X après un problème de livraison. Rien n’est envoyé à Futurlog par l’application.',
  chargement: 'Chargement des litiges',
  indisponible: 'Les litiges ne sont pas encore disponibles. Réessayez dans un instant.',
  illisible: 'La liste n’a pas pu être lue. Réessayez dans un instant.',
  totaux: { aReclamer: 'À réclamer', reclame: 'Réclamé, en attente', regle: 'Réglé' },
  sansMontant: (n: number): string => (n === 1 ? '1 litige sans montant n’est pas compris dans ces montants.' : `${n} litiges sans montant ne sont pas compris dans ces montants.`),
  aVerifier: 'À vérifier',
  aideAVerifier: 'Ces commandes ont une réclamation chez Futurlog et vous avez remboursé ou renvoyé. Ajoutez-les seulement si la faute est celle de Futurlog ; sinon, cliquez « Pas un litige ».',
  videAVerifier: 'Rien à vérifier.',
  propositionsIllisibles: 'Les commandes à vérifier n’ont pas pu être lues.',
  aReclamer: 'À réclamer',
  videAReclamer: 'Rien à réclamer.',
  reclames: 'Réclamés',
  videReclames: 'Rien en attente de Futurlog.',
  clos: 'Réglés ou clos',
  videClos: 'Aucun litige clos.',
  rembourse: 'Remboursée',
  rembourseDe: (m: string): string => `Remboursée : ${m}`,
  reclamationDu: (date: string): string => `Réclamation du ${date}`,
  ecarter: 'Pas un litige',
  voirAutres: (n: number): string => (n === 1 ? 'Voir 1 autre commande' : `Voir ${n} autres commandes`),
  renvoye: 'Renvoyée',
  cause: 'Cause',
  montant: 'Montant, en euros (facultatif)',
  montantRegle: 'Montant reçu, en euros',
  ticket: 'N° de ticket Futurlog (facultatif)',
  ajouter: 'Ajouter aux litiges',
  voirDemande: 'Voir la demande',
  corriger: 'Corriger le montant ou le ticket',
  enregistrer: 'Enregistrer',
  montantInconnu: 'Montant non noté',
  ticketDe: (n: string): string => `Ticket ${n}`,
  noteLe: (date: string): string => `Noté le ${date}`,
  reclameLe: (date: string): string => `Réclamé le ${date}`,
  closLe: (date: string): string => `Clos le ${date}`,
  recu: (m: string): string => `Reçu : ${m}`,
  texteTitre: 'Texte à copier pour Futurlog',
  texteAide: 'Copiez ce texte et envoyez-le vous-même à Futurlog. Puis cliquez « Je l’ai réclamé » sur chaque ligne.',
  copier: 'Copier le texte',
  texte: {
    debut: 'Bonjour,\n\nNous vous demandons un dédommagement pour ces commandes :',
    ligne: (l: { commande: string; cause: string; montant: string | null; ticket: string | null }): string =>
      `- Commande ${l.commande} : ${l.cause}, ${l.montant ?? 'montant à préciser'}${l.ticket === null ? '' : ` (ticket ${l.ticket})`}`,
    fin: 'Merci de nous confirmer la prise en charge.\n\nL’équipe Brow.X',
  },
  noter: 'Noter un litige Futurlog',
  commande: 'Commande',
  noterEnvoyer: 'Noter le litige',
  noterAide: 'Notez-le si la faute est celle de Futurlog. Rien ne part vers Futurlog.',
  deLaDemande: (commande: string, cause: string, etat: string): string => `Litige Futurlog ${commande} : ${cause}, ${etat.toLowerCase()}.`,
  voirLitiges: 'Voir les litiges',
  notes: {
    ajoute: { texte: 'Litige noté.', erreur: false },
    existe: { texte: 'Ce litige était déjà noté : rien n’a été ajouté.', erreur: false },
    change: { texte: 'C’est enregistré.', erreur: false },
    ecarte: { texte: 'C’est noté : cette commande n’est pas un litige.', erreur: false },
    deja: { texte: 'Ce litige a changé entre-temps. Regardez la liste et recommencez.', erreur: true },
    refusee: { texte: 'Ce changement n’est pas possible.', erreur: true },
    introuvable: { texte: 'Ce litige est introuvable.', erreur: true },
    montant_invalide: { texte: 'Le montant n’est pas lisible. Écrivez par exemple 12,50.', erreur: true },
    montant_requis: { texte: 'Indiquez le montant reçu de Futurlog.', erreur: true },
    ticket_invalide: { texte: 'Le n° de ticket ne contient que des chiffres, 12 au plus.', erreur: true },
    cause_invalide: { texte: 'Choisissez une cause.', erreur: true },
    commande_inconnue: { texte: 'Cette commande n’est pas celle de la demande. Rien n’a été noté.', erreur: true },
    plus_propose: { texte: 'Cette commande n’est plus à vérifier. Rien n’a été ajouté.', erreur: true },
    indisponible: { texte: 'Les litiges ne sont pas encore disponibles. Rien n’a été noté.', erreur: true },
  } as Record<string, { texte: string; erreur: boolean }>,
  retourInconnu: { texte: 'Rien n’a été noté.', erreur: true },
} as const;

export const retourLitige = (code: string | null): { texte: string; erreur: boolean } | null =>
  code === null || code === '' ? null : Object.hasOwn(LITIGES.notes, code) ? LITIGES.notes[code]! : LITIGES.retourInconnu;

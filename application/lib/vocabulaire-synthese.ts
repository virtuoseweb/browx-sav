// Mots de la synthèse d'une tournée (SYNTHESE-TOURNEE-1224) : page /synthese et bloc d'Aujourd'hui. « Tournée » : le mot d'équipe d'un passage (docs/ux-equipe.md).
const s = (n: number): string => (n > 1 ? 's' : '');

// Ce que l'équipe a à décider, par sujet. Jamais un droit affirmé : la phrase nomme la décision, la personne tranche.
export type Nature = 'reclamation' | 'remboursement';
export const A_DECIDER: Readonly<Record<string, { nature: Nature | null; action: string }>> = {
  erreur_preparation: { nature: 'reclamation', action: 'Décider : renvoi du bon produit ou remboursement.' },
  produit_defectueux: { nature: 'reclamation', action: 'Décider : renvoi ou remboursement.' },
  livre_non_recu: { nature: 'reclamation', action: 'Décider : réclamation chez Futurlog, renvoi ou remboursement.' },
  suivi_retour: { nature: 'remboursement', action: 'Vérifier le retour, puis décider du remboursement.' },
  retractation: { nature: 'remboursement', action: 'Vérifier le retour, puis décider du remboursement.' },
  annulation: { nature: 'remboursement', action: 'Décider de l’annulation et du remboursement.' },
  modification: { nature: null, action: 'Faire la modification demandée, ou lui dire qu’elle n’est plus possible.' },
  suivi_colis: { nature: null, action: 'Vérifier où est le colis et lui répondre.' },
  facture: { nature: null, action: 'Envoyer la facture.' },
};

export const SYNTHESE = {
  titre: 'Synthèse de la tournée',
  ongletNavigateur: 'Synthèse de la tournée · SAV Brow.X',
  titreAujourdhui: 'Synthèse de la dernière tournée',
  intro: 'Ce que le service a fait pendant cette tournée, et ce qui reste à valider par votre équipe.',
  chargement: 'Chargement de la synthèse',
  voir: 'Voir la synthèse',
  tournee: (quand: string) => `Tournée du ${quand}`,
  enEchec: 'Cette tournée s’est arrêtée avant la fin : la synthèse est incomplète.',
  vide: 'Aucune tournée n’a encore traité de demande.',
  illisible: 'La synthèse n’a pas pu être lue. Réessayez dans un instant.',
  inconnue: 'Cette tournée n’est pas reconnue : voici la dernière.',
  precedente: 'Tournée précédente',
  suivante: 'Tournée suivante',
  revenir: 'Revenir à la dernière',
  navigation: 'Changer de tournée',
  // Chiffres de la tête.
  demandes: (n: number) => `${n} demande${s(n)} lue${s(n)}`,
  reponses: (n: number) => `${n} réponse${s(n)} envoyée${s(n)} par le service`,
  aVous: (n: number) => `${n} demande${s(n)} à vous`,
  sansSuite: (n: number) => `${n} message${s(n)} sans réponse à donner (notifications, robots)`,
  aValider: (n: number) => `${n} validation${s(n)} en attente`,
  reclamations: (n: number) => `dont ${n} réclamation${s(n)}`,
  // Sections.
  titreValider: 'À valider',
  aideValider: 'Tout ce qui attend votre accord en ce moment, toutes tournées confondues.',
  rienAValider: 'Aucun remboursement, aucune action ni réclamation n’attend votre accord.',
  validerIllisible: 'Les validations n’ont pas pu être lues. Ouvrez « À confirmer ».',
  titreAVous: 'À vous de répondre ou de décider',
  rienAVous: 'Aucune demande de cette tournée ne vous attend.',
  titreTraitees: 'Traitées par le service',
  titreSuivies: 'Avancées depuis',
  // Lignes.
  nature: { reclamation: 'Réclamation', remboursement: 'Remboursement' } as Record<Nature, string>,
  leService: 'Le service',
  aFaire: 'À faire',
  aRepondu: 'a répondu :',
  aReponduType: (nom: string) => `a envoyé la réponse type « ${nom} ».`,
  aReponduSansTexte: 'a répondu.',
  pasRepondu: (raison: string | null) => (raison === null ? 'n’a pas répondu.' : `n’a pas répondu : ${raison}.`),
  // Prises d'office quand elles sont vraies, avant la décision du sujet.
  lireFuturlog: 'Lire la réponse de Futurlog, puis décider.',
  validerFiche: 'Valider le remboursement préparé, dans « À confirmer ».',
  confirmerAction: 'Confirmer l’action préparée, dans « À confirmer ».',
  donnerSuite: 'Faire ce que la réponse annonce, puis cliquer « C’est réglé ».',
  verifierSuite: 'Vérifier s’il reste quelque chose à faire ; sinon, cliquer « C’est réglé ».',
  lireEtRepondre: 'Lire et répondre.',
  ouvrir: 'Ouvrir la demande',
  sansNom: 'Demande',
  depuis: (j: number) => (j === 0 ? 'depuis aujourd’hui' : `depuis ${j} jour${s(j)}`),
  // Lignes de « À valider ».
  remboursement: (montant: string | null) => (montant === null ? 'Remboursement à valider, montant à fixer' : `Remboursement de ${montant} à valider`),
  remboursementAFaire: (montant: string | null) => (montant === null ? 'Remboursement validé, à faire' : `Remboursement de ${montant} validé, à faire`),
  action: (type: string) => `${type} à confirmer`,
  reclamation: (nom: string) => `Réclamation Futurlog à valider (${nom})`,
  voirFiche: 'Valider',
  voirDemande: 'Voir la demande',
} as const;

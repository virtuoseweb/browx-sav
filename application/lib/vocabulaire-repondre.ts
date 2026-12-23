// Textes du lot « Répondre » (réponses types, proposition de réponse, réponses enregistrées par l'équipe), pour l'équipe Brow.X (Myriam, Cindy) :
// phrases courtes, aucun mot technique (docs/ux-equipe.md §4). Fichier propre au lot : lib/vocabulaire-equipe.ts n'est pas touché. Une garde du
// spec (vocabulaire-repondre.spec.ts) passe tous ces textes au filtre de mots de l'équipe (lib/mots-equipe.ts).
import type { RefusReponse, VariableReponse } from './reponses-equipe.ts';

export const LIBELLE_VARIABLE: Record<VariableReponse, string> = {
  prenom: 'prénom', nom: 'nom', numero_commande: 'n° de commande', email: 'e-mail', telephone: 'téléphone',
  lien_suivi: 'lien de suivi', numero_suivi: 'n° de suivi', transporteur: 'transporteur', adresse: 'adresse',
};
export const libelleVariable = (nom: string): string => (nom === 'numero_colis' ? LIBELLE_VARIABLE.numero_suivi : nom === 'nom_transporteur' ? LIBELLE_VARIABLE.transporteur
  : Object.hasOwn(LIBELLE_VARIABLE, nom) ? LIBELLE_VARIABLE[nom as VariableReponse] : nom.replace(/_/g, ' '));

// Rubriques du sélecteur de réponses types (familles du catalogue des modèles, core/catalogue-modeles.ts), dans l'ordre d'affichage.
export const RUBRIQUE_REPONSE: Record<'livraison' | 'commande' | 'reclamation' | 'remboursement' | 'formation' | 'produits' | 'partenariat' | 'relances', string> = {
  livraison: 'Livraison et suivi', commande: 'Commande, facture et adresse', reclamation: 'Réclamation et erreur', remboursement: 'Remboursement et retour',
  formation: 'Formation', produits: 'Produits', partenariat: 'Partenariat et professionnelles', relances: 'Relances',
};

export const REPONDRE = {
  // Sélecteur
  inserer: 'Réponses types',
  choisir: 'Choisir une réponse type',
  chercher: 'Chercher une réponse type',
  colisDejaLivre: 'Futurlog\u00a0: déjà livré',
  aucune: 'Aucune réponse type ne correspond.',
  nombre: (n: number) => `${n} réponse${n > 1 ? 's' : ''}`,
  groupeBrowX: 'Réponses de Brow.X',
  groupeEquipe: 'Réponses de l’équipe',
  aCompleter: 'à compléter',
  aideInserer: 'Le texte remplace celui du champ « Votre réponse ». Vous pouvez le modifier avant d’envoyer.',
  insere: 'Réponse insérée. Relisez-la avant d’envoyer.',
  restantes: (noms: readonly string[]) => `À compléter avant d’envoyer (entre accolades dans le texte) : ${noms.map(libelleVariable).join(', ')}.`,
  remplir: 'Remplir le texte',
  // Proposition
  proposer: 'Proposer une réponse',
  proposerEnCours: 'Je prépare une proposition…',
  proposee: 'Proposition insérée. Relisez-la et modifiez-la : elle ne part que si vous cliquez sur Envoyer.',
  badgeProposee: 'Proposée, à relire',
  // Lot K6 : réponse tirée de ce que le service sait.
  badgeBase: 'Tirée de ce que le service sait, à relire',
  baseProposee: 'Réponse insérée. Relisez-la : elle ne part que si vous cliquez sur Envoyer.',
  informationsUtilisees: 'Informations utilisées',
  informationAVerifier: 'à vérifier',
  baseNonCouverte: 'Le service ne sait pas encore répondre. La question est notée : elle sera cherchée.',
  baseNonCouverteSansNote: 'Le service ne sait pas répondre à cette demande.',
  coupee: 'La proposition de réponse n’est pas ouverte pour l’instant. Simon peut l’ouvrir dans les réglages.',
  plafond: 'Le maximum de réponses proposées pour aujourd’hui est atteint. Réessayez demain.',
  indisponible: 'Je n’ai pas pu préparer de proposition. Écrivez la réponse vous-même ou choisissez une réponse type.',
  sansMessage: 'Je ne retrouve pas le dernier message de la cliente. Écrivez la réponse vous-même.',
  refusee: 'Ma proposition n’a pas passé les contrôles : elle promettait ou citait ce que je ne peux pas confirmer. Écrivez la réponse vous-même.',
  // Parcours réel du lot K/V (défaut 2) : santé, allergie ou litige, aucune proposition, quel que soit le proposeur.
  reserveEquipe: 'Cette demande parle de santé ou d’un litige : je ne propose pas de réponse. Répondez vous-même, avec soin.',
  // Enregistrement
  enregistrer: 'Enregistrer comme réponse type',
  nomReponse: 'Nom de la réponse',
  nomAide: 'Par exemple : « Colis bloqué chez le transporteur ». 80 caractères au plus.',
  apercuTitre: 'Voici ce qui sera enregistré',
  apercuAide: 'Les informations de cette cliente sont remplacées par des cases à compléter, pour une autre cliente.',
  texteReponse: 'Texte de la réponse',
  apercuRappel: 'Vérifiez qu’il ne reste aucun nom ni détail propre à cette cliente.',
  apercuBouton: 'Voir l’aperçu',
  apercuEnCours: 'Je prépare l’aperçu…',
  confirmer: 'Enregistrer cette réponse',
  enregistrement: 'Enregistrement…',
  annuler: 'Annuler',
  enregistree: 'Réponse enregistrée. Elle est dans la liste « Réponses types », pour toute l’équipe.',
  // Réunion du 2026-12-17 : un seul bouton par formulaire, l'état dit en clair (enregistrée ou non, et où la retrouver).
  enregistreeNommee: (titre: string) => `Réponse «\u00a0${titre}\u00a0» enregistrée. Vous la trouvez en tête de «\u00a0Réponses types\u00a0», rubrique «\u00a0Réponses de l’équipe\u00a0».`,
  boutonEnregistrer: 'Enregistrer',
  boutonConfirmer: 'Confirmer l’enregistrement',
  apercuPret: 'Relisez le texte ci-dessus, puis cliquez sur «\u00a0Confirmer l’enregistrement\u00a0».',
  pasEnregistree: 'Pas enregistrée.',
  // Refus
  refus: {
    vide: 'Écrivez d’abord la réponse à enregistrer.',
    trop_long: 'Le texte est trop long : 5 000 caractères au plus.',
    email: 'Une adresse e-mail est encore écrite dans le texte. Retirez-la.',
    telephone: 'Un numéro de téléphone est encore écrit dans le texte. Retirez-le.',
    numero_commande: 'Un n° de commande est encore écrit dans le texte. Retirez-le.',
    prenom: 'Un prénom est écrit après « Bonjour ». Remplacez-le par {prenom}.',
    mots: 'Le texte contient un mot réservé à l’équipe. Reformulez-le.',
    promesse: 'Le texte promet une date, un délai, un remboursement ou un geste. Retirez-le.',
    accolades: 'Une information entre accolades n’est pas reconnue. Retirez-la.',
    lien: 'Un lien est encore écrit dans le texte. Remplacez-le par {lien_suivi} ou retirez-le.',
  } satisfies Record<RefusReponse, string>,
  titreInvalide: 'Donnez un nom à cette réponse : 80 caractères au plus.',
  sessionPerdue: 'Reconnectez-vous.',
  echec: 'Je n’ai pas pu enregistrer. Réessayez.',
};

// Page « Réponses types » : réponses enregistrées par l'équipe.
export const REPONSES_EQUIPE = {
  titre: 'Réponses enregistrées par l’équipe',
  intro: 'Elles ne partent jamais seules : on les choisit dans « Répondre », sur une demande, puis on les relit.',
  illisible: 'Cette liste n’a pas pu être lue. Rechargez la page dans un instant.',
  vide: 'Aucune réponse enregistrée pour l’instant. Sur une demande, écrivez une réponse puis cliquez sur « Enregistrer comme réponse type ».',
  par: (qui: string, date: string) => `Enregistrée par ${qui}, le ${date}`,
  renommer: 'Renommer',
  nouveauNom: 'Nouveau nom',
  valider: 'Valider',
  supprimer: 'Supprimer',
  confirmerSuppression: 'Je confirme la suppression de cette réponse.',
  renommee: 'Nom modifié.',
  supprimee: 'Réponse supprimée.',
  introuvable: 'Cette réponse n’existe plus. Rechargez la page.',
  // Réunion du 2026-12-17 : ranger une réponse de l'équipe sous le motif d'une réponse type, par un choix clair puis un bouton ; rien n'est remplacé ici.
  motif: 'Utiliser ce texte pour une réponse type',
  motifChoisir: 'Choisir le motif',
  motifOuvrir: 'Ouvrir',
  motifAide: 'La réponse type s’ouvre avec ce texte à côté. Rien n’est remplacé avant que vous cliquiez sur «\u00a0Enregistrer\u00a0».',
  motifAutres: 'Autres réponses',
  gerer: 'Renommer ou supprimer',
};

// Voie C (Simon, 2026-11-23) : section « Appris par le service » de Réponses types (components/modeles-appris.tsx). Mots simples, sans code.
export const APPRIS_EQUIPE = {
  titre: 'Appris par le service',
  intro: 'Quand aucune réponse type ne convenait, le service a écrit un modèle, vérifié avant d’être gardé. Pour l’instant, il est seulement essayé en observation : rien ne part. Vous pouvez le corriger ou le couper.',
  vide: 'Aucun modèle appris pour l’instant.',
  etat: { actif: 'Essayé en observation', appris: 'Appris', coupe: 'Coupé' } as Record<string, string>,
  socle: { avec_commande: 'Quand la commande est retrouvée', sans_commande: 'Sans commande' } as Record<string, string>,
  sujetInconnu: 'Autre sujet',
  compte: (ecrit: number, repris: number) => `Écrit ${ecrit} fois, repris ${repris} fois`,
  texte: 'Texte du modèle',
  corriger: 'Corriger',
  couper: 'Couper',
  confirmerCoupe: 'Je confirme : le service ne l’utilisera plus.',
  // Modèles à personnaliser (voie C, core/a-personnaliser.ts) : le fond que le service ne connaissait pas est une case à remplir par l'équipe.
  filtreNom: 'Afficher',
  filtreTous: 'Tous',
  filtreAPersonnaliser: 'À personnaliser',
  compteurAPersonnaliser: (n: number) => (n === 0 ? 'Aucun modèle à personnaliser.' : `${n} modèle${n > 1 ? 's' : ''} à personnaliser.`),
  aucunAPersonnaliser: 'Aucun modèle à personnaliser.',
  etiquetteAPersonnaliser: 'À personnaliser',
  marqueursIntro: 'À remplir dans le texte :',
  nePartPas: 'Ce modèle ne peut pas partir tant qu’une case à personnaliser reste dans le texte. Remplacez chaque case par votre texte, puis Corriger.',
  aide: 'Gardez « Bonjour {prenom}, » au début. Ni date, ni montant, ni lien, ni coordonnées, ni promesse.',
  retours: {
    corrige: 'Modèle corrigé.',
    coupe: 'Modèle coupé : le service ne l’utilisera plus.',
    refuse: 'Ce texte n’est pas accepté. Gardez « Bonjour {prenom}, » au début, sans date, montant, lien, coordonnées ni promesse.',
    perime: 'Ce modèle a changé entre-temps. Rechargez la page.',
    introuvable: 'Ce modèle n’existe plus ou est déjà coupé. Rechargez la page.',
  } as Record<string, string>,
};

// Phrases du bouton « Actualiser » d'une demande (ACTUALISER-TRAITE-1223).
export const ACTUALISER = {
  aide: 'Relit les messages et le suivi. Si la cliente attend une réponse, le service traite aussi sa demande.',
  aJour: 'À jour.',
  lance: 'À jour. Le service relit le suivi chez Futurlog et traite la demande : résultat dans quelques minutes.',
  enCours: 'À jour. Le service traite déjà cette demande : résultat dans quelques minutes.',
  nonLance: 'À jour, mais le service n’a pas pu être lancé sur cette demande. Il la reprendra au prochain passage.',
} as const;

export const SUIVI_DIRECT = { titre: 'Suivi du colis', suivre: 'Suivre le colis' } as const;
// Dit sous « Répondre » quand une réponse du service est prévue (REPONSE-REMPLACEE-1223).
export const REPONSE_PREVUE = 'Une réponse du service est prévue. Si vous envoyez la vôtre, elle la remplace.';

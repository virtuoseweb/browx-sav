// Vocabulaire des cartes « Le service aurait… » (page d'une demande, pour toute l'équipe) et de la page « Mise en service » (Espace Simon, vocabulaire
// technique permis). Les mots de l'équipe passent la garde des mots interdits (lib/mots-equipe.ts, lib/vocabulaire-simulations.spec.ts) : « réclamation »
// et non « ticket », « conversation » et non « fil », « sujet » et non « flux », jamais un code de modèle (T6) ni de réclamation (F2). Jamais de tiret
// cadratin. Aucun mot n'est tiré d'une table ou d'un texte de cliente : une valeur inconnue n'affiche rien (jamais le code brut) pour l'équipe.
import type { Attendu, Ecart } from '../../store/schema-simulations.ts';

export const CARTE = {
  titre: 'Le service aurait…',
  // Une phrase sur ce que c'est, une sur ce que ça n'est pas.
  introduction: 'Juste avant chaque réponse de votre équipe, le service rejoue sa décision. Rien n’est envoyé et aucun brouillon n’est créé. Vos avis servent à mesurer le service avant qu’il réponde seul.',
  titreSimulation: 'Ce que le service aurait fait',
  titreDecision: 'Ce que le service a décidé',
  rang: (k: number) => `Réponse n° ${k} de votre équipe`,
  sansReponsesPrecedentes: 'Simulé sans vos réponses précédentes : le service ne voit que les messages de la cliente.',
  rienPart: 'Rien n’est parti : c’est une simulation.',
  apresReponse: 'Votre équipe a répondu ensuite.',
  // Décision réelle : ce qui est vraiment parti.
  agi: { envoye: 'Une réponse est partie à la cliente.', reclamation: 'Une réclamation a été ouverte chez Futurlog.', brouillon: 'Un brouillon a été préparé.', rien: 'Rien n’est parti : le service a observé.' },
  // Verbes de la phrase d'action, simulation puis décision réelle.
  repondu: (nom: string, reel: boolean) => `${reel ? 'Le service a répondu' : 'Le service aurait répondu'} : ${nom}.`,
  reclamation: (nom: string, reel: boolean) => `${reel ? 'Le service a ouvert' : 'Le service aurait ouvert'} une réclamation chez Futurlog : ${nom}.`,
  relanceFuturlog: (nom: string, reel: boolean) => `${reel ? 'Le service a relancé' : 'Le service aurait relancé'} Futurlog : ${nom}.`,
  rattacher: (reel: boolean) => `${reel ? 'Le service a rattaché' : 'Le service aurait rattaché'} les pièces reçues à la demande.`,
  fiche: (reel: boolean) => `${reel ? 'Le service a préparé' : 'Le service aurait préparé'} la fiche à valider par votre équipe.`,
  laissee: (reel: boolean) => (reel ? 'Le service vous l’a laissée.' : 'Le service vous l’aurait laissée.'),
  rien: (reel: boolean) => (reel ? 'Le service n’a rien fait.' : 'Le service n’aurait rien fait.'),
  fermee: 'Le service n’aurait pas pu décider : la demande est close.',
  // Texte rendu.
  texteRendu: 'Message tel qu’il serait envoyé',
  objet: 'Objet',
  piece: (nom: string) => `Pièce jointe : ${nom}`,
  pieceSelonTransporteur: 'Pièce jointe : selon le transporteur (non lu ici).',
  nonLue: 'lu à l’envoi',
  variableInconnue: 'information du message',
  modeleIllisible: 'Le texte de ce modèle n’a pas pu être lu.',
  relance: (date: string) => `Relance prévue vers le ${date} (4 jours ouvrés après le message, délai proposé).`,
  // Pourquoi.
  pourquoi: 'Pourquoi',
  faits: 'Ce que le service a vérifié',
  arret: 'Ce qui l’a arrêté',
  regles: 'Règles appliquées',
  faitsNonLus: 'Certains faits (état de la commande, suivi du transporteur) ne sont pas gardés : ils se relisent à l’envoi et ne sont pas redits ici.',
  // Avis.
  avis: 'Votre avis',
  juste: 'C’est juste',
  aCorriger: 'À corriger',
  envoyerCorrection: 'Envoyer la correction',
  quAuraitIlFallu: 'Il aurait fallu',
  noteLibelle: 'Une phrase pour expliquer (facultatif, sans adresse, lien ni n° de commande)',
  choisir: 'Choisir…',
  avisVotre: { juste: 'Vous avez répondu : c’est juste.', a_corriger: 'Vous avez demandé une correction.' },
  autresAvis: (n: number) => (n === 1 ? '1 autre avis' : `${n} autres avis`),
  avisPrecedent: (attendu: string) => `Il aurait fallu : ${attendu}.`,
  modifiable: 'Vous pouvez changer votre avis.',
  comparaison: 'Ce qu’a fait votre équipe',
  aucuneCarte: 'Aucune simulation pour cette demande.',
  gestesSiAutorise: 'Une fois ce type de réponse ouvert, il aurait préparé :',
  groupeReponses: 'Réponses',
  groupeReclamations: 'Réclamations Futurlog',
  groupeAutre: 'Autre',
} as const;

// Variables d'un modèle que la base ne garde pas, nommées pour l'équipe dans le message simulé (« prénom de la cliente : lu à l'envoi »). Une table propre à la
// carte : le repli de lib/modeles.ts (nom de la variable sans soulignés) laisserait passer « tracking number », hors de la garde des mots (le message simulé est
// exclu de la garde, comme un message de cliente). lib/simulation-carte.spec.ts exige un libellé pour chaque variable de templates/.
export const VARIABLES_CARTE: Record<string, string> = {
  prenom: 'prénom de la cliente', numero_commande: 'n° de commande', order_number: 'n° de commande', lien_portail: 'lien du portail de retour',
  lien_suivi: 'lien de suivi', numero_suivi: 'n° de suivi', tracking_number: 'n° de suivi', transporteur: 'transporteur',
  date_livraison: 'date de livraison', date_premiere_demande: 'date de la première demande', signature_livraison: 'signature à la livraison',
  produit_et_quantite: 'produit et quantité', produit_et_quantite_commandes: 'produits et quantités commandés', produit_et_quantite_recus: 'produits et quantités reçus',
  quantite: 'quantité', sku: 'référence du produit', attendu: 'produit attendu', probleme_constate: 'problème constaté', detail_solution: 'solution proposée',
  solution_appliquee: 'solution appliquée', message_client: 'message de la cliente', numero_ticket: 'n° de réclamation',
};
export const libelleVariableCarte = (nom: string): string | null => (Object.hasOwn(VARIABLES_CARTE, nom) ? VARIABLES_CARTE[nom]! : null);

// Réponses types et réclamations en mots d'équipe, sans code. Même liste que les attendus (store/schema-simulations.ts ATTENDUS).
export const TYPES_EQUIPE: Record<Attendu, string> = {
  T1: 'Colis en attente chez le transporteur',
  T2: 'Réclamation en cours',
  T3: 'Rétractation et retour',
  T4: 'Erreur de produit : justificatifs',
  T5: 'Erreur de produit : prise en charge',
  T6: 'Livré non reçu : n° de commande',
  T7: 'Livré non reçu : vérifications',
  T8: 'Livré non reçu : litige accepté',
  T9: 'Demande de précision',
  T10: 'Commande en préparation',
  T11: 'Colis en acheminement',
  T12: 'Colis au point relais',
  F1: 'Réclamation Futurlog : colis immobile',
  F2: 'Réclamation Futurlog : erreur de préparation',
  F3: 'Réclamation Futurlog : livré non reçu',
  F4: 'Relance Futurlog : erreur de préparation',
  F5: 'Relance Futurlog : livré non reçu',
  laisser: 'Vous la laisser',
  rien: 'Ne rien faire',
};
export const libelleType = (code: string): string | null => (Object.hasOwn(TYPES_EQUIPE, code) ? TYPES_EQUIPE[code as Attendu] : null);

// Où la chaîne de lecture s'est arrêtée (diag.etape du routeur, core/route.ts) : un mot par étape, jamais le code.
export const ETAPES_EQUIPE: Record<string, string> = {
  entree: 'Le message n’a pas pu être lu',
  pre_filtre: 'Contrôle de l’expéditeur et du type de message',
  etat_fil: 'Conversation déjà prise en main',
  lecture_deterministe: 'Première lecture du message',
  dossier_valide: 'Demande déjà validée par votre équipe',
  piece_jointe: 'Pièce jointe',
  cloture: 'Formule de fin',
  r3_numero: 'Attente du n° de commande',
  r3_precision: 'Attente d’une précision',
  r3_pieces: 'Attente de pièces',
  reponse_apres_modele: 'Réponse à un message du service',
  moins_de_3_mots: 'Message très court',
  classification: 'Lecture du sujet par les deux lecteurs',
  numero: 'Recherche du n° de commande',
  doublon: 'Contrôle des doublons et des relances',
  t9: 'Question à poser à la cliente',
  vetos: 'Mots du message qui bloquent',
  donnees: 'Lecture de la commande',
  table: 'Choix de la réponse selon l’état de la commande',
};

// Règles du routage (docs/routage.md, R1 à R15), en mots d'équipe. Un code de règle composé (« R4, R11 e, R13 b ») donne une phrase par règle citée.
export const REGLES_EQUIPE: Record<string, string> = {
  R1: 'Tous les messages sans réponse de la cliente sont lus ensemble.',
  R2: 'Lectures du code avant l’IA : messages automatiques, pièces jointes, formules de politesse.',
  R3: 'Réponse attendue de la cliente : n° de commande, précision ou pièces.',
  R4: 'Identité de la cliente et rattachement à ses autres conversations.',
  R5: 'N° de commande cité ou retrouvé.',
  R6: 'Une autre commande de la cliente est plausible.',
  R7: 'Les données de la commande confirment ou contredisent la lecture, elles ne la remplacent pas.',
  R8: 'Mots du message qui bloquent l’automatisme.',
  R9: 'Urgence calculée hors de la décision.',
  R10: 'Commande complète vérifiée avant de parler d’une erreur de préparation.',
  R11: 'Conversation reprise par l’équipe, cas déjà enregistré ou doublon.',
  R12: 'Texte lu et pièces jointes.',
  R13: 'Identité de la cliente, prénom et destinataire.',
  R14: 'État de la commande à jour et preuve du transporteur.',
  R15: 'Opérations : message revenu, adresse invalide.',
};
export function reglesEquipe(regle: string): string[] {
  const vues = new Set<string>();
  for (const m of regle.matchAll(/\bR(\d{1,2})\b/g)) {
    const cle = `R${m[1]}`;
    if (Object.hasOwn(REGLES_EQUIPE, cle)) vues.add(REGLES_EQUIPE[cle]!);
  }
  return [...vues];
}

// Ce que le juge a lu de la réponse réelle de l'équipe, comparé à la simulation (store/ecarts.ts). Les deux tickets « manquant » et « en trop »
// sont des déductions : l'API de Futurlog ne se lit pas.
export const ECARTS_EQUIPE: Record<Ecart, string> = {
  concordant: 'Votre équipe a fait la même chose.',
  autre_reponse: 'Votre équipe a répondu autrement.',
  ticket_manquant: 'Votre équipe semble avoir ouvert une réclamation que le service n’aurait pas ouverte (déduit : Futurlog ne se lit pas).',
  ticket_en_trop: 'Le service aurait ouvert une réclamation que votre équipe ne semble pas avoir ouverte (déduit : Futurlog ne se lit pas).',
  laisse_mais_automatisable: 'Votre équipe a traité un cas que le service vous aurait laissé : il pourrait être automatisé.',
  rien_mais_equipe_a_repondu: 'Votre équipe a répondu là où le service n’aurait rien fait.',
  non_comparable: 'Comparaison impossible avec ce qu’a fait votre équipe.',
};

// Issues et refus de l'avis, en mots : jamais le code ni un texte venu du serveur.
export const AVIS_ISSUES: Record<string, string> = {
  cree: 'Votre avis est enregistré.',
  modifie: 'Votre avis est modifié.',
};
export const REFUS_AVIS: Record<string, string> = {
  auteur_invalide: 'Votre adresse n’est pas reconnue. Reconnectez-vous.',
  cible_invalide: 'Cette carte n’existe plus.',
  cible_inconnue: 'Cette carte n’existe plus.',
  verdict_invalide: 'Choisissez « C’est juste » ou « À corriger ».',
  attendu_invalide: 'Dites ce qu’il aurait fallu faire.',
  note_invalide: 'La phrase est trop longue ou contient une adresse, un lien ou un n° de commande.',
  non_autorise: 'Votre session n’a pas ce droit.',
};
export const REFUS_AVIS_INCONNU = 'Avis refusé. Réessayez dans une minute.';

// --- Page « Mise en service » (Espace Simon : vocabulaire technique permis) ---

export const MISE_EN_SERVICE = {
  titre: 'Mise en service',
  phrase: 'Ce que le service aurait fait avant chaque réponse de l’équipe, jugé par l’équipe et comparé à ce qu’elle a vraiment fait. Rien n’est envoyé par ces simulations.',
  versionCourante: (v: string | null) => (v === null ? 'Aucune version observée.' : `Version courante du routeur : ${v}. Les autres versions ne sont jamais mélangées à son compte.`),
  tableau: 'Par flux et type de réponse',
  colonnes: { flux: 'Flux', type: 'Type de réponse', vues: 'Décisions vues', jugees: 'Jugées', justes: 'Justes', aCorriger: 'À corriger', partJuste: 'Part juste', seuil: 'Seuil', resteAVoir: 'Reste à voir', resteAJuger: 'Reste à juger', borne: 'Borne 3/n' },
  seuils: 'Seuils : 100 décisions par flux, 300 pour une écriture externe (ticket Futurlog). Borne 3/n : à 0 erreur sur n cartes jugées, le taux d’erreur est sous 3/n (environ 95 % de confiance).',
  tous: 'tous',
  nonEstimable: 'non estimable',
  borneAbsente: 'non affichée',
  aCorrigerTitre: 'À corriger',
  aCorrigerVide: 'Aucune carte à corriger sur la version courante.',
  voirLaDemande: 'Voir la demande',
  attendu: 'Il aurait fallu',
  nonPrecise: 'non précisé',
  versionsAnterieures: 'Versions antérieures (historique, hors compte)',
  ecartsTitre: 'Écarts avec ce que l’équipe a fait',
  ecartsNote: 'Concordance selon le juge, à confirmer par Brow.X ; ce n’est pas un critère de mise en service. « Ticket manquant » et « ticket en trop » sont des déductions (l’API Futurlog ne lit pas les tickets). Une simulation de rang 2 ou plus est faite sans les réponses précédentes de l’équipe.',
  ecartsVide: 'Aucune concordance écrite : lancer scripts/juge-concordance.ts avec --ecrire.',
  frequents: 'Écarts fréquents',
  evolution: 'Évolution par version du routeur',
  exporter: 'Exporter en Markdown (codes seulement)',
  indisponible: 'Les mesures n’ont pas pu être lues. Réessayez dans une minute.',
} as const;

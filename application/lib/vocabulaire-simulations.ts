// Vocabulaire des cartes « Le service aurait… » (page d'une demande, pour toute l'équipe) et de la page « Mise en service » (Espace Simon, vocabulaire
// technique permis). Les mots de l'équipe passent la garde des mots interdits (lib/mots-equipe.ts, lib/vocabulaire-simulations.spec.ts) : « réclamation »
// et non « ticket », « conversation » et non « fil », « sujet » et non « flux », jamais un code de modèle (T6) ni de réclamation (F2). Jamais de tiret
// cadratin. Aucun mot n'est tiré d'une table ou d'un texte de cliente : une valeur inconnue n'affiche rien (jamais le code brut) pour l'équipe.
import type { Attendu, Ecart } from '../../store/schema-simulations.ts';
import { VARIABLES_EQUIPE } from './vocabulaire-equipe.ts';

export const CARTE = {
  titre: 'Le service aurait…',
  // Juge v2 (H12 e, lot J5 partiel) : sous la ligne « Écart ».
  controleGrave: 'À vérifier : le service aurait sans doute fait autrement que vous. Votre avis nous aide.',
  controleBenigne: 'Petite différence avec votre réponse, sans gravité.',
  // Étape tirée par l'échantillon de la semaine (store/mesure-juge.ts cartesAVerifier) : le service et votre équipe ont fait la même chose, mais c'est cette étape-ci, et pas une autre de la demande, qu'on vous demande de juger.
  controleEchantillon: 'À vérifier cette semaine : c’est cette étape qu’il faut juger, le service semble avoir fait comme vous. Dites si c’est juste ou à corriger.',
  // Une phrase sur ce que c'est, une sur ce que ça n'est pas.
  introduction: 'Juste avant chaque réponse de votre équipe, le service rejoue sa décision. Rien n’est envoyé et aucun brouillon n’est créé. Vos avis servent à mesurer le service avant qu’il réponde seul.',
  titreSimulation: 'Ce que le service aurait fait',
  titreDecision: 'Ce que le service a décidé',
  // Chemin de décision (CHEMIN-DECISION-1215) : qui a tranché, et dans quel flux (core/chemin-decision.ts). Une phrase, sans code.
  chemin: 'Comment il a décidé',
  cheminPar: {
    correction: (n: number) => `Votre correction n° ${n} : elle s’applique aux cas de même contexte.`,
    modele_appris: 'Un modèle appris : rédigé une fois par l’IA, contrôlé, puis réutilisé.',
    agent_ia: 'L’agent IA, en dernier recours : aucune règle écrite ne savait répondre.',
    moteur: 'L’IA a choisi la réponse dans la liste des modèles Brow.X ; le code a vérifié les faits.',
    flux: 'Les règles écrites de ce sujet, sans IA.',
    regles: 'Les règles générales du service (sécurité, attente, cas à ne pas traiter seul).',
  },
  cheminFlux: (nom: string) => `Sujet « ${nom} ».`,
  rang: (k: number) => `Réponse n° ${k} de votre équipe`,
  rangOuvert: 'Dernier message de la cliente, pas encore de réponse de votre équipe',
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
  texteRendu: 'Message tel qu’il serait envoyé à la cliente',
  texteReclamation: 'Réclamation telle qu’elle serait envoyée à Futurlog',
  objet: 'Objet',
  piece: (nom: string) => `Pièce jointe : ${nom}`,
  pieceSelonTransporteur: 'Pièce jointe : selon le transporteur (non lu ici).',
  nonLue: 'lu à l’envoi',
  variableInconnue: 'information du message',
  modeleIllisible: 'Le texte de ce modèle n’a pas pu être lu.',
  // Étapes qu'on ne simule pas : dites, jamais inventées (lot L3).
  // Décision de Brow.X du 2026-11-30 (remplace H10 c) : sans réponse de Futurlog, le service relance la réclamation tous les 4 jours (délai réglable),
  // autant de fois que nécessaire jusqu'au plafond ; aucune date n'est promise à la cliente, aucun bouton ne relance (core/relance-futurlog.ts).
  relance: 'Relance de Futurlog par le service : tant que Futurlog ne répond pas, la réclamation est relancée tous les 4 jours (délai réglé par l’administration). Après le nombre de relances fixé, elle revient à l’équipe.',
  nonSimuleFuturlog: 'Non simulé : la réponse de Futurlog.',
  nonSimuleSolution: 'Non simulé : la solution finale (remboursement, échange ou renvoi). Elle est décidée par votre équipe.',
  // Ce qui manque pour que le service réponde seul (carte d'une demande qu'il vous aurait laissée) et sa réponse écrite à la demande.
  manque: 'Ce qui manque pour qu’il réponde seul',
  voirReponseSimulee: 'Voir la réponse que le service aurait écrite',
  reponseEnCours: 'Je prépare la réponse…',
  reponseTitre: 'Réponse que le service aurait écrite',
  simulationRienPart: 'Simulation : rien n’est parti, rien n’est enregistré.',
  reponseAccolades: 'Les informations entre accolades seraient remplies au moment d’envoyer.',
  reponseCoupee: 'Réponses IA coupées dans Réglages.',
  reponsePlafond: 'Le maximum de réponses écrites par le service pour aujourd’hui est atteint. Réessayez demain.',
  reponseIndisponible: 'Je n’ai pas pu écrire de réponse pour l’instant.',
  reponseSansMessage: 'Je ne retrouve pas le dernier message de la cliente.',
  reponseRefusee: 'La réponse écrite n’a pas passé les contrôles : elle promettait ou citait ce que le service ne peut pas confirmer.',
  reponseReserveEquipe: 'Cette demande parle de santé ou d’un litige : le service ne propose pas de réponse, elle revient à l’équipe.',
  // Pourquoi.
  pourquoi: 'Pourquoi',
  faits: 'Ce que le service a vérifié',
  arret: 'Ce qui l’a arrêté',
  automatiser: 'Pour qu’il le fasse seul',
  memeSansPiece: (arret: string): string => `Et même sans la pièce jointe, le texte seul l’aurait arrêté : ${arret.charAt(0).toLocaleLowerCase('fr-FR')}${arret.slice(1)}`,
  sansParcoursAussi: (sujet: string): string => `Et même sans cela, le service n’a pas encore de parcours pour «\u00a0${sujet}\u00a0» : il vous l’aurait laissée.`,
  regles: 'Règles appliquées',
  faitsNonLus: 'Certains faits (état de la commande, suivi du transporteur) ne sont pas gardés : ils se relisent à l’envoi et ne sont pas redits ici.',
  // Avis.
  avis: 'Votre avis',
  juste: 'C’est juste',
  aCorriger: 'À corriger',
  envoyerCorrection: 'Envoyer la correction',
  quAuraitIlFallu: 'Il aurait fallu',
  noteLibelle: 'Une phrase pour expliquer (facultatif, sans nom ni coordonnées de la cliente, sans lien ni n° de commande)',
  choisir: 'Choisir…',
  avisVotre: { juste: 'Vous avez répondu : c’est juste.', a_corriger: 'Vous avez demandé une correction.' },
  autresAvis: (n: number) => (n === 1 ? '1 autre avis' : `${n} autres avis`),
  avisPrecedent: (attendu: string) => `Il aurait fallu : ${attendu}.`,
  modifiable: 'Vous pouvez changer votre avis.',
  comparaison: 'Ce qu’a fait votre équipe',
  comparaisonEquipe: 'Votre équipe',
  comparaisonService: 'Le service',
  comparaisonEcart: 'Écart',
  equipeInconnue: 'Ce que votre équipe a fait n’a pas pu être lu.',
  siOuvert: (phrase: string) => `Une fois ce type de réponse ouvert : ${phrase.charAt(0).toLocaleLowerCase('fr-FR')}${phrase.slice(1)}`,
  concordantSiOuvert: 'Votre équipe a fait ce que le service aurait préparé une fois ce type de réponse ouvert.',
  avantVotreReponse: (le: string) => `Avant votre réponse du ${le}`,
  voirReponse: 'Voir votre réponse',
  voirCarte: 'Ce que le service aurait fait',
  enregistrerReponse: 'Enregistrer la réponse de votre équipe',
  avisEtat: { juste: 'Choisi : c’est juste.', a_corriger: 'Choisi : à corriger.' },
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
  lien_suivi: 'lien de suivi', numero_suivi: 'n° de suivi', tracking_number: 'n° de suivi', transporteur: 'transporteur', nom_transporteur: 'nom du transporteur lu par Futurlog', numero_colis: 'n° de suivi du colis lu par Futurlog',
  date_livraison: 'date de livraison', livre_le: 'date de livraison lue chez le transporteur', date_premiere_demande: 'date de la première demande', signature_livraison: 'signature à la livraison',
  produit_et_quantite: 'produit et quantité', produit_et_quantite_commandes: 'produits et quantités commandés', produit_et_quantite_recus: 'produits et quantités reçus',
  quantite: 'quantité', sku: 'référence du produit', attendu: 'produit attendu', probleme_constate: 'problème constaté', detail_solution: 'solution proposée',
  solution_appliquee: 'solution appliquée', message_client: 'message de la cliente', numero_ticket: 'n° de réclamation',
  // Catalogue H10 (tranche 3a) : mêmes libellés que l'éditeur des réponses types (lib/vocabulaire-equipe.ts VARIABLES_EQUIPE).
  ...Object.fromEntries(Object.entries(VARIABLES_EQUIPE).filter(([n]) => !['prenom', 'numero_commande', 'lien_portail', 'lien_suivi', 'transporteur'].includes(n))),
  adresse_livraison: 'adresse de livraison',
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
  T13: 'Commande trop avancée',
  T15: 'Question produit : réponse d’attente',
  T16: 'Produit défectueux : photos',
  T18: 'Partenariat : réponse d’attente',
  T19: 'Colis en acheminement : délai de livraison',
  T20: 'Frais de douane hors Union européenne',
  T21: 'Boutique physique et retrait sur place',
  T22: 'Obtenir les produits : commander sur le site',
  F1: 'Réclamation Futurlog : colis immobile',
  F2: 'Réclamation Futurlog : erreur de préparation',
  F3: 'Réclamation Futurlog : livré non reçu',
  F4: 'Relance Futurlog : erreur de préparation',
  F5: 'Relance Futurlog : livré non reçu',
  laisser: 'Vous la laisser',
  rien: 'Ne rien faire',
};
export const libelleType = (code: string): string | null => (Object.hasOwn(TYPES_EQUIPE, code) ? TYPES_EQUIPE[code as Attendu] : null);
// Réponse que le routeur peut envoyer sans que l'équipe puisse l'attendre dans un avis (hors de ATTENDUS, donc de la contrainte avis_attendu) : T66, point
// d'avancement d'une réclamation ouverte (lot conversation L2). Elle n'apparaît que sur une carte simulée ou décidée.
// T150 (SUIVI-LIVRE-1126) : colis indiqué livré, même cas (hors de ATTENDUS : l'ajouter demanderait une migration de la contrainte avis_attendu).
export const TYPES_SANS_ATTENDU: Readonly<Record<string, string>> = { T66: 'Réclamation en cours : point d’avancement', T150: 'Colis indiqué livré : lien de suivi',
  // NEGO-1201 (2026-12-01) : négociation commerciale, même cas que T150.
  T160: 'Ambassadrice : programme complet', T161: 'Revendeur : prix professionnels', T162: 'Code de première commande', T163: 'Geste commercial : refus poli',
  T164: 'Formateur : trois questions', T165: 'Négociation : position inchangée',
  // FACTURE-1201 (2026-12-01) : n° de TVA ajouté à la commande.
  T170: 'Facture : n° de TVA ajouté à la commande',
  // MODELES-MANQUANTS-1202 (2026-12-02) : même cas que T150.
  T180: 'Annulation trop tardive : retour demandé, remboursement à réception', T181: 'Colis non retiré revenu : réexpédition au choix', T182: 'Numéro d’une autre enseigne', T183: 'Article manquant sans numéro : numéro, pièces et attestations',
  // SUIVI-SANS-LIEN-1202 (2026-12-02) : même cas que T150.
  T184: 'Colis en cours d’acheminement : sans lien de suivi', T185: 'Colis disponible au point relais : sans lien de suivi', T186: 'Colis indiqué livré : sans lien de suivi', T187: 'Colis pris en charge par le transporteur : sans mouvement ni date',
  // COLIS-BLOQUE-RUPTURE-1202 (2026-12-02) : même cas que T150.
  T38: 'Produit en rupture de stock',
  T24: 'Rappel : documents attendus',
};
export const libelleReponse = (code: string): string | null => libelleType(code) ?? (Object.hasOwn(TYPES_SANS_ATTENDU, code) ? TYPES_SANS_ATTENDU[code]! : null);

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
// Sections de docs/routage.md citées par le routeur (« §3.1 ligne C, F1 puis T2 », « §4 point 4 », « §5.3 T9 ») : la plupart des règles réelles.
// La section la plus précise connue l'emporte (§3.1, sinon §3).
export const SECTIONS_EQUIPE: Record<string, string> = {
  '§2': 'Contrôles avant la décision : expéditeur, mots qui bloquent, règles communes.',
  '§2.1': 'Mots du message qui bloquent l’automatisme.',
  '§2.2': 'Règles communes à toutes les demandes.',
  '§3': 'Choix de la réponse selon le sujet lu et l’état réel de la commande.',
  '§3.1': 'Choix de la réponse selon le sujet lu et l’état réel de la commande.',
  '§3.2': 'Accord entre la catégorie du formulaire et le sujet lu.',
  '§4': 'Information manquante ou cas non prouvé : ce qu’il faut obtenir avant d’agir.',
  '§4.1': 'Cas laissés à votre équipe après les vérifications.',
  '§5': 'Contrôles de chaque geste avant tout envoi.',
  '§5.1': 'Liste fermée des gestes permis au service.',
  '§5.2': 'Contrôles communs avant tout envoi.',
  '§5.3': 'Contrôles propres au geste prévu.',
  '§6': 'Conduite à tenir en cas d’erreur.',
};
export function reglesEquipe(regle: string): string[] {
  const vues = new Set<string>();
  for (const m of regle.matchAll(/§(\d{1,2}(?:\.\d{1,2})?)/g)) {
    const precise = `§${m[1]}`;
    const cle = Object.hasOwn(SECTIONS_EQUIPE, precise) ? precise : `§${m[1]!.split('.')[0]}`;
    if (Object.hasOwn(SECTIONS_EQUIPE, cle)) vues.add(SECTIONS_EQUIPE[cle]!);
  }
  for (const m of regle.matchAll(/\bR(\d{1,2})\b/g)) {
    const cle = `R${m[1]}`;
    if (Object.hasOwn(REGLES_EQUIPE, cle)) vues.add(REGLES_EQUIPE[cle]!);
  }
  return [...vues];
}

// Pourquoi le service aurait répondu (motif d'une décision qui répond), en mots d'équipe : la raison de la réponse, pas seulement la règle.
export const MOTIFS_REPONSE: Record<string, string> = {
  consigne_preferer: 'Le service a suivi votre correction sur un cas semblable : il répond avec le modèle que vous aviez choisi.',
  colisee_en_attente: 'Le colis attend chez le transporteur : la réponse type le dit à la cliente.',
  commande_en_preparation: 'La commande est encore en préparation.',
  colis_en_acheminement: 'Le colis est en cours d’acheminement chez le transporteur.',
  delai_livraison: 'La cliente demande le délai de livraison d’un colis en acheminement : réponse type, sans date promise.',
  info_douane: 'Question sur les frais de douane hors Union européenne : réponse type.',
  boutique_physique: 'Question sur une boutique physique ou un retrait sur place : réponse type.',
  orientation_commande_site: 'Question sur la façon d’obtenir les produits : la réponse oriente vers la commande sur le site.',
  colis_au_point_relais: 'Le colis attend au point relais.',
  colis_indique_livre: 'Le transporteur indique le colis livré : la réponse type donne le lien de suivi pour vérifier, sans date.',
  // SUIVI-COLIS-1202 (2026-12-02) : état lu chez le transporteur, en ombre seule.
  colis_livre_date_lue: 'Le transporteur indique le colis livré à une date passée : la réponse type donne cette date et le lien de suivi.',
  colis_au_point_relais_lu: 'Le transporteur indique le colis au point relais : la réponse type donne le lien de suivi pour le retrait.',
  colis_en_route_lu: 'Le transporteur indique le colis en route : la réponse type donne le lien de suivi.',
  // SUIVI-SANS-LIEN-1202 (2026-12-02) : ombre seule, sans lien de suivi conforme ou sans historique de mouvement.
  colis_en_acheminement_sans_lien: 'Le colis est en cours d’acheminement chez le transporteur, Futurlog ne donne pas de lien de suivi conforme : la réponse type le dit sans lien.',
  colis_au_point_relais_sans_lien: 'Le colis attend au point relais, Futurlog ne donne pas de lien de suivi conforme : la réponse type le dit sans lien.',
  colis_indique_livre_sans_lien: 'Le transporteur indique le colis livré, Futurlog ne donne pas de lien de suivi conforme : la réponse type le dit sans lien ni date, sans l’affirmer comme prouvé.',
  colis_pris_en_charge_sans_mouvement: 'Le colis est remis au transporteur mais aucun mouvement n’est lu : la réponse type dit seulement qu’il est pris en charge, sans avancement ni date.',
  // MODELES-MANQUANTS-1202 (2026-12-02) : en ombre seule.
  annulation_trop_tard_retour: 'Annulation demandée trop tard : la réponse type annonce la demande de retour et le remboursement à réception.',
  colis_non_retire_revenu: 'Colis non retiré, revenu à l’entrepôt : la réponse type propose la réexpédition et demande le mode choisi.',
  erreur_enseigne: 'Le numéro donné n’est pas une commande Brow.X : la réponse type parle d’une autre enseigne.',
  article_manquant_sans_numero: 'Un article manque et aucun numéro de commande n’est connu : un seul message demande le numéro, les photos et les deux attestations.',
  // COLIS-BLOQUE-RUPTURE-1202 (2026-12-02) : stock lu, ombre seule.
  produit_en_rupture_lu: 'Le produit demandé est en rupture de stock d’après le stock lu : la réponse type propose l’alerte de retour en stock sur sa fiche.',
  colis_immobile_reclamation: 'Le colis ne bouge plus depuis plusieurs jours : réclamation chez Futurlog, puis réponse à la cliente.',
  // SUIVI-COLIS-RECLAMATION (2026-12-02) : immobilité lue chez le transporteur, en ombre seule.
  colis_immobile_suivi_lu: 'Le transporteur n’indique plus aucun mouvement depuis plusieurs jours : réclamation chez Futurlog, puis réponse à la cliente.',
  e_mail_a_numero_absent: 'Aucun n° de commande trouvé : la réponse le demande à la cliente.',
  retractation_retour: 'Rétractation dans le délai : la réponse explique le retour.',
  erreur_preparation_justificatifs: 'Erreur de produit signalée : la réponse demande les justificatifs.',
  article_manquant_renvoi: 'Article manquant prouvé par les lignes de Futurlog : un renvoi serait préparé, puis la réponse l’annoncerait.',
  livre_non_recu_verifications: 'Colis livré mais non reçu : la réponse demande les vérifications d’usage.',
  livre_non_recu_suivi_lu: 'Le transporteur indique le colis livré, la cliente dit ne pas l’avoir reçu : la réponse demande les vérifications d’usage.',
  t9_precision: 'Le message n’est pas clair : la réponse demande une précision.',
  dossier_valide_f2_t5: 'Demande déjà validée par votre équipe : prise en charge de l’erreur de produit.',
  dossier_valide_f3_t8: 'Demande déjà validée par votre équipe : réclamation du colis non reçu ouverte chez Futurlog, sans e-mail à la cliente.',
  pieces_rattachees: 'Les pièces reçues sont rattachées à la demande.',
};

// Ce que votre équipe a fait, d'après le juge (concordances.processus_equipe), en mots d'équipe. « autre » et « indéterminable » : rien n'est affirmé.
export const PROCESSUS_EQUIPE: Record<string, string> = {
  suivi_info: 'Votre équipe a donné des nouvelles du colis.',
  enquete_transporteur: 'Votre équipe a ouvert une enquête chez le transporteur.',
  livre_non_recu_procedure: 'Votre équipe a suivi la démarche du colis livré mais non reçu.',
  retour_retractation: 'Votre équipe a organisé le retour de la rétractation.',
  justificatifs_produit: 'Votre équipe a demandé des photos ou justificatifs du produit.',
  renvoi_remplacement: 'Votre équipe a renvoyé ou remplacé le produit.',
  remboursement: 'Votre équipe a remboursé la cliente.',
  annulation: 'Votre équipe a annulé la commande.',
  modification_commande: 'Votre équipe a modifié la commande.',
  point_relais: 'Votre équipe a répondu sur le point relais.',
  facture: 'Votre équipe a envoyé la facture.',
  demande_precision: 'Votre équipe a demandé une précision à la cliente.',
  information_produit: 'Votre équipe a renseigné la cliente sur un produit.',
  redirection: 'Votre équipe a orienté la cliente vers le bon interlocuteur.',
};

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
  note_invalide: 'La phrase est trop longue ou contient des coordonnées, un lien ou un numéro (commande, téléphone, code postal).',
  texte_invalide: 'Votre texte n’a pas été enregistré : il dépasse 1 000 caractères ou contient une adresse, un lien ou un numéro (commande, téléphone, code postal). Réécrivez-le sans ces éléments.',
  non_autorise: 'Votre session n’a pas ce droit.',
};
export const REFUS_AVIS_INCONNU = 'Avis refusé. Réessayez dans une minute.';

// --- Page « Mise en service » (Espace Simon : vocabulaire technique permis) ---

export const MISE_EN_SERVICE = {
  titre: 'Mise en service',
  phrase: 'Ce que le service aurait fait avant chaque réponse de l’équipe, jugé par l’équipe et comparé à ce qu’elle a vraiment fait. Rien n’est envoyé par ces simulations.',
  versionCourante: (v: { simulation: string | null; decision: string | null }) => (v.simulation === null && v.decision === null ? 'Aucune version observée.'
    : `Versions courantes du routeur : simulations ${v.simulation ?? 'aucune'}, décisions réelles ${v.decision ?? 'aucune'}. Les autres versions ne sont jamais mélangées à leur compte.`),
  genres: { simulation: 'simulations', decision: 'décisions réelles' },
  concordanceTitre: (t: string) => `${t} : concordance et justesse`,
  ecartsDetailTitre: (t: string) => `${t} : nature des écarts`,
  noteEquipe: 'Phrase de l’équipe',
  equipeA: 'l’équipe a fait',
  ecartLu: 'écart',
  cas: 'cas',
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
  ecartsVide: 'Aucune concordance écrite : ouvrir juge_actif dans Réglages, ou lancer scripts/juge-concordance.ts avec --ecrire.',
  // Juge v2 (H12 e, lot J3) : vue d'administration (vocabulaire technique permis). Un chiffre absent se lit « pas encore mesuré », jamais zéro.
  pasEncoreMesure: 'pas encore mesuré',
  sansObjet: 'sans objet',
  graviteTitre: 'Gravité selon le juge',
  graviteNote: (v: string | null) => `Version du juge : ${v ?? 'pas encore mesuré'}. Une grave reste un soupçon tant que personne ne l’a revue. Les versions du juge ne se mélangent jamais.`,
  graviteVide: 'Pas encore mesuré : aucune concordance du juge v2 écrite.',
  graviteColonnes: ['Type', 'Jugées', 'Même issue', 'Compatible', 'Bénignes', 'À revoir', 'Graves soupçonnées', 'Graves confirmées', 'Graves infirmées', 'Automatisables', 'Justifiées', 'Non comparables', 'Part juste'],
  fiabiliteTitre: 'Fiabilité du juge',
  fiabiliteRegle: 'Règle proposée, à valider par Simon : 50 couples, 90 % d’accord, aucun faux juste.',
  fiabiliteLignes: { couples: 'Couples', accords: 'Accords', accord: 'Accord', fauxJustes: 'Faux justes', fauxGraves: 'Faux graves', utilisable: 'Utilisable comme critère' },
  fiabiliteOui: 'oui',
  fiabiliteNon: (manque: string) => `non : ${manque === 'couples' ? 'moins de 50 couples' : manque === 'accord' ? 'accord sous 90 %' : 'au moins un faux juste'}`,
  sortiesTitre: 'Sorties d’exception',
  sortiesVide: 'Aucune sortie d’exception à la version courante du routeur.',
  sortiesColonnes: ['Site', 'Nœud', 'Raison', 'Demandes retenues', 'Étapes retenues', 'Premier arrêt (demandes)', 'Avis justes', 'Avis à corriger', 'Jugées', 'Automatisables', 'Justifiées', 'Non comparables', 'Codes de l’équipe'],
  horsGraphe: 'hors graphe',
  // Conclusions (JUGE-CONCLUSIONS) : ce qu'il reste à faire, d'après la mesure ; chaque ligne dit sa preuve.
  conclusionsTitre: 'Conclusions',
  conclusionsNote: 'Ce que la mesure dit qu’il reste à faire, groupé et classé par nombre de demandes retenues. Chaque ligne dit ce qui prouvera que c’est fait : une mesure à la version suivante.',
  conclusionsVide: 'Pas encore mesuré : aucune concordance du juge v2 écrite, les listes qui en viennent restent vides.',
  conclusionsListes: {
    modelesManquants: 'Modèles manquants : l’équipe a répondu sans modèle, sur le fond, et le service s’est arrêté',
    modelesNonChoisis: 'Modèles existants que le service n’a pas choisis',
    entreesManquantes: 'Entrées de base manquantes : l’équipe a renseigné, la base n’avait pas la réponse',
    valeursARenseigner: 'Valeurs à renseigner dans Réponses types',
    lecturesIncertaines: 'Lectures incertaines : les deux lectures du message ne s’accordent pas',
    divergences: 'Divergences à vérifier : une grave reste un soupçon tant que personne ne l’a revue',
  },
  conclusionsColonnes: ['Clé', 'Demandes', 'Étapes', 'Exemples'],
  travailTitre: 'Liste de travail',
  travailColonnes: ['Action', 'Clé', 'Demandes', 'Étapes', 'Exemples', 'Preuve'],
  travailVide: 'Rien à faire d’après la mesure actuelle.',
  // « aucun » s'accorde avec la liste : les listes dites au féminin (entrées, valeurs, lectures, divergences) disent « aucune », page et export.
  conclusionsAucun: 'aucun',
  conclusionsAucune: 'aucune',
  conclusionsAucunDe: (id: string): string => (['entrees-manquantes', 'valeurs', 'lectures-incertaines', 'divergences'].includes(id) ? 'aucune' : 'aucun'),
  nePermetPas: 'Ce que la mesure ne permet pas encore : lever une garde ou changer une route. Il faut d’abord un juge jugé fiable, puis les critères de levée écrits dans docs/decisions-delegation.md, validés par Simon.',
  frequents: 'Écarts fréquents',
  evolution: 'Évolution par version du routeur',
  exporter: 'Exporter en Markdown (codes seulement)',
  indisponible: 'Les mesures n’ont pas pu être lues. Réessayez dans une minute.',
} as const;

// Mesure par conversation entière (rejeu par fil, scripts/rapport-rejeu-fil.ts, tables de la migration 0068) : section de « Mise en service ». Un mot par
// verdict et par cause de rupture, clés égales aux listes fermées de store/schema-mesure.ts (lib/vocabulaire-simulations.spec.ts) ; jamais le code brut
// d'un verdict. Les conversations ne sont montrées que par compte, jamais par adresse, identifiant ni texte.
export const MESURE_FIL = {
  titre: 'Mesure par conversation entière',
  note: 'Chaque conversation est rejouée du premier au dernier message : elle n’est juste que si le service aurait fait comme l’équipe à chaque étape. Verdicts, causes et sujets comptent les conversations de mesure ; celles de contrôle, jugées deux fois, servent seulement à la fiabilité du juge.',
  vide: 'Aucune mesure par conversation entière pour l’instant : lancer scripts/rapport-rejeu-fil.ts sur une étiquette rejouée.',
  indisponible: 'La mesure par conversation entière n’a pas pu être lue. Réessayez dans une minute.',
  derniere: (date: string, etiquette: string) => `Dernière mesure réussie : ${date}, étiquette ${etiquette}.`,
  population: { fils: 'Conversations jugées', mesure: 'Conversations de mesure', controle: 'Conversations de contrôle', accord: 'Même verdict au second jugement' },
  accord: (a: number, n: number, part: string) => `${a} sur ${n} (${part})`,
  verdictsTitre: 'Verdicts des conversations de mesure',
  verdictsColonnes: ['Verdict', 'Conversations', 'Part'],
  causesTitre: 'Par cause de rupture',
  causesNote: 'Conversations de mesure qui ne sont pas justes, par cause de la première étape qui diffère de l’équipe.',
  causesColonnes: ['Cause', 'Conversations', 'Verdicts'],
  causesVide: 'Aucune rupture : chaque conversation mesurée est juste ou n’a aucune étape.',
  etapesTitre: 'Première étape qui diffère',
  etape: (n: number) => `Étape ${n}`,
  sujetsTitre: 'Par sujet',
  sujetsColonnes: ['Sujet', 'Conversations', 'Même réponse que l’équipe', 'Verdicts'],
  sansSujet: 'Sans sujet',
  evolutionTitre: 'Évolution sur les dernières mesures réussies',
  evolutionTete: ['Étiquette', 'Date', 'Mesure'],
  nonEstimable: 'non estimable',
  verdicts: {
    vert: 'Même réponse que l’équipe',
    ecart: 'Répond autrement',
    rouge: 'Réponse à côté',
    bloque: 'Laissé à l’équipe',
    mis_de_cote: 'Mis de côté',
    non_mesurable: 'Non comparable',
    panne: 'Juge en panne',
    non_joue: 'Non joué',
  },
  causes: {
    modele_different: 'Autre réponse type que l’équipe',
    action_manquante: 'Action manquante',
    action_en_trop: 'Action en trop',
    action_differente: 'Autre action que l’équipe',
    silence: 'Silence face à une demande',
    chemin_different: 'Même but, autre chemin',
    laisse: 'Laissé à l’équipe',
    automatisation_manquee: 'Aurait pu répondre seul',
    exclusion_dure: 'Cas fermé par une règle de sûreté',
    information_absente: 'Information absente',
    fait_masque: 'Fait postérieur au message',
    juge_en_echec: 'Juge en échec',
    comparateur_en_echec: 'Comparaison en échec',
    etape_non_jugee: 'Étape non jugée',
  },
  causeInconnue: 'Cause non relevée',
} as const;

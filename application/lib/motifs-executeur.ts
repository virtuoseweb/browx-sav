// Motifs levés par l'exécuteur de jobs/actions.ts (V4-MOTIFS-EQUIPE-RESTE) : pour chacun, le libellé d'administration et le mot de l'équipe (Myriam, Cindy),
// écrits à un seul endroit, SANS IMPORT (lus par libelles.ts et par vocabulaire-equipe.ts, sans cycle). Le test lib/vocabulaire-equipe.spec.ts relève
// dans la source de l'exécuteur chaque motif possible et exige un mot ici ou dans MOTIFS_EQUIPE : un motif levé sans mot casse ce test.
//
// Phrases courtes, sans détail technique, qui disent ce qui s'est passé puis qui doit agir. Deux formes pour les annulations d'envoi :
//  - réponse du service (`envoi_annule_<raison>`) : « Rien n'est parti, <cause> : à vous de répondre » ;
//  - message de l'équipe (`manuel_<raison>`) : « Votre message n'est pas parti, <cause> : à vous de le relire ».
export interface MotDeMotif {
  admin: string;
  equipe: string;
}

// raison : [cause pour l'administration, cause pour l'équipe]. Communes aux deux formes d'annulation.
const CAUSES_COMMUNES: Record<string, readonly [string, string]> = {
  nouveau_message: ['un message est arrivé depuis la décision', 'un message est arrivé entre-temps'],
  envoi_perime: ['la ligne attendait depuis trop longtemps', 'il attendait depuis trop longtemps'],
  message_introuvable: ['le message de la cliente est introuvable dans Gmail', 'le message de la cliente n’est plus dans Gmail'],
  message_id_client_absent: ['le message de la cliente n\'a pas d\'identifiant lisible', 'le message de la cliente est illisible'],
  destinataire_non_verifie: ['l\'adresse de la cliente n\'est comparée à aucune identité', 'l’adresse de la cliente n’a pas pu être vérifiée'],
  destinataire_change: ['l\'adresse de la cliente a changé depuis la décision', 'la cliente écrit depuis une autre adresse'],
  rebond: ['un message d\'erreur de messagerie est arrivé', 'un message d’erreur de messagerie est arrivé'],
  fil_ambigu: ['un autre message de la conversation est d\'issue incertaine', 'un autre message de la conversation est peut-être déjà parti'],
  fil_vide: ['la conversation n\'a plus de message à lire', 'la conversation est vide'],
  fil_propre_adresse: ['la conversation ne contient que nos messages', 'la conversation ne contient que nos messages'],
  fil_rebond: ['le dernier message est un rebond', 'le dernier message est une erreur de messagerie'],
  fil_reponse_automatique: ['le dernier message est une réponse automatique', 'le dernier message est une réponse automatique'],
  reponse_auto_autre_fil: ['une réponse automatique est déjà partie sur une autre conversation du dossier', 'une réponse automatique est déjà partie pour cette cliente'],
  reponse_incertaine_autre_fil: ['une réponse de l\'équipe est d\'issue incertaine sur une autre conversation du dossier', 'un envoi de l’équipe est incertain pour cette cliente'],
  reponse_en_cours_autre_fil: ['une autre réponse est déjà prévue sur le dossier', 'une autre réponse est déjà prévue pour cette cliente'],
  reponse_deja_partie_autre_fil: ['une réponse est déjà partie sur une autre conversation du dossier', 'une réponse est déjà partie pour cette cliente'],
  reponse_equipe_autre_conversation: ['l\'équipe a déjà répondu à cette cliente dans une conversation reprise, sans n° de commande', 'vous avez déjà répondu à cette cliente dans une autre conversation'],
};
// Réponse du service seulement.
const CAUSES_SERVICE: Record<string, readonly [string, string]> = {
  flux_inconnu: ['aucune règle d\'envoi ne connaît cette réponse', 'cette réponse n’a pas de règle d’envoi'],
  prenom_illisible: ['le prénom n\'est pas lisible dans Shopify', 'le prénom de la cliente n’est pas lisible'],
  prenom_change: ['le prénom relu n\'est plus celui jugé sûr', 'le prénom de la cliente a changé dans Shopify'],
  reports_interrupteur: ['l\'interrupteur d\'envoi est coupé', 'l’envoi des réponses est arrêté'],
  reports_envoi_inactif: ['l\'envoi réel est coupé', 'l’envoi réel est coupé'],
  reports_mode_flux: ['ce type de réponse n\'est pas en mode envoi', 'ce type de réponse n’est pas en envoi automatique'],
  reports_disjoncteur: ['le disjoncteur des envois est ouvert', 'les envois ont été coupés par sécurité'],
  base_position: ['la réponse tirée de la base n\'est plus en automatique', 'la réponse tirée de la base n’est plus en automatique'],
  base_sans_reponse: ['la réponse tirée de la base est introuvable', 'la réponse tirée de la base est introuvable'],
  base_ligne_refusee: ['la réponse tirée de la base n\'est plus valable', 'la réponse tirée de la base n’est plus valable'],
  base_perimee: ['les informations de la base ont changé depuis', 'les informations de la base ont changé depuis'],
  base_filtre: ['la réponse tirée de la base ne passe plus les contrôles', 'la réponse tirée de la base ne passe plus les contrôles'],
  base_sujet_reserve: ['le sujet est réservé à l\'équipe', 'ce sujet est réservé à l’équipe'],
  base_variable: ['une valeur manque dans le texte tiré de la base', 'le texte tiré de la base est incomplet'],
  // REDACTION-ENVOI-1220 : réponse rédigée par l'IA (voie C), relue avant l'envoi.
  redaction_position: ['les réponses rédigées ne partent plus seules', 'les réponses rédigées ne partent plus seules'],
  redaction_sans_redaction: ['la réponse rédigée est introuvable', 'la réponse rédigée est introuvable'],
  redaction_ligne_refusee: ['la réponse rédigée n\'est plus valable', 'la réponse rédigée n’est plus valable'],
  redaction_issue: ['la réponse rédigée n\'a pas passé les contrôles', 'la réponse rédigée n’a pas passé les contrôles'],
  redaction_juge: ['la réponse rédigée n\'a pas été acceptée par la relecture', 'la réponse rédigée n’a pas été acceptée'],
  redaction_sans_gabarit: ['la réponse rédigée est vide', 'la réponse rédigée est vide'],
  redaction_a_personnaliser: ['la réponse rédigée garde une partie à compléter', 'la réponse rédigée est incomplète'],
  remplacee_par_recente: ['une réponse plus récente à la même demande l\'a remplacée', 'une réponse plus récente l’a remplacée'],
  remplace_equipe: ['l\'équipe a répondu avant l\'envoi', 'l’équipe a répondu avant'],
  redaction_suivi: ['le suivi du colis a changé ou ne se lit plus', 'le suivi du colis a changé ou ne se lit plus'],
  redaction_facture: ['la facture n’a pas pu être préparée en entier (informations à corriger, adresse e-mail différente ou sujet Facture coupé)', 'la facture n’est pas partie : informations à relire ou adresse e-mail différente'],
  redaction_document: ['la commande a changé depuis, le document ne pouvait plus être envoyé', 'la commande a changé depuis, le document n’est pas parti'],
  redaction_rendu: ['la réponse rédigée ne passe plus les contrôles', 'la réponse rédigée ne passe plus les contrôles'],
  relance_coupee: ['la relance de la cliente est coupée', 'la relance de la cliente est coupée'],
  relance_non_validee: ['le texte de la relance n\'est pas validé', 'le texte de la relance n’est pas validé'],
};
// Message de l'équipe seulement.
const CAUSES_MANUEL: Record<string, readonly [string, string]> = {
  suite_introuvable: ['le message de suite ne retrouve plus le dernier message vu dans la conversation', 'la conversation a changé depuis votre lecture'],
  destinataire_refuse: ['l\'adresse de réponse est refusée', 'l’adresse de réponse ne peut pas recevoir de message'],
  reponse_deja_partie: ['une réponse est déjà partie dans la conversation', 'une réponse est déjà partie'],
  brouillon_absent: ['le brouillon n\'existe plus dans Gmail', 'le brouillon n’existe plus dans Gmail'],
  brouillon_sans_marqueur: ['le brouillon ne porte pas le repère de l\'application', 'le brouillon ne vient pas de l’application'],
  brouillon_destinataire: ['le brouillon n\'a pas le destinataire prévu', 'le brouillon n’est pas adressé comme prévu'],
  brouillon_hors_fil: ['le brouillon n\'est plus dans la bonne conversation', 'le brouillon n’est plus dans la bonne conversation'],
  // REMBOURSER-ET-PREVENIR-1225 : la réponse attendait un remboursement (core/remboursement.ts suiteReponse).
  remboursement_abandonne: ['le remboursement annoncé a été refusé, annulé ou clos', 'le remboursement qu’il annonçait n’a pas été fait'],
  remboursement_non_relu: ['Shopify n’a pas pu être relu après le remboursement', 'le remboursement n’a pas pu être vérifié dans Shopify'],
  remboursement_different: ['la somme remboursée dans Shopify n’est pas celle annoncée', 'la somme remboursée n’est pas celle qu’il annonçait'],
  brouillon_modifie: ['le brouillon a changé dans Gmail depuis la préparation', 'le brouillon a changé dans Gmail'],
  brouillon_piece_inconnue: ['le brouillon porte une pièce jointe qui ne vient pas de l\'application', 'une pièce jointe ajoutée dans Gmail n’est pas un document de l’application'],
  brouillon_piece_illisible: ['un document joint au brouillon n\'a pas pu être relu', 'un document joint n’a pas pu être relu'],
};

const motsEnvoi = (r: string, [a, e]: readonly [string, string]): [string, MotDeMotif] => [
  `envoi_annule_${r}`, { admin: `Réponse annulée : ${a}`, equipe: `Rien n’est parti, ${e} : à vous de répondre` },
];
const motsManuel = (r: string, [a, e]: readonly [string, string]): [string, MotDeMotif] => [
  `manuel_${r}`, { admin: `Message annulé : ${a}`, equipe: `Votre message n’est pas parti, ${e} : à vous de le relire` },
];

// Détails d'un texte de réponse non rendu (`envoi_annule_rendu:<détail>`, jobs/actions.ts) : sept détails posés par l'exécuteur ; les autres (ErreurModele.detail :
// code et noms de variables, jamais connus d'avance) tombent sur la famille `FAMILLES_MOTIFS`.
const RENDUS: Record<string, readonly [string, string]> = {
  'rendu:transporteur_inconnu': ['le transporteur du colis n\'est pas connu', 'le transporteur n’est pas connu'],
  'rendu:montant_inconnu': ['le montant remboursé n\'est pas relu', 'le montant remboursé n’est pas connu'],
  'rendu:renvoi_inconnu': ['le numéro du renvoi manque', 'le numéro du renvoi n’est pas connu'],
  'rendu:articles_inconnus': ['les articles du renvoi manquent', 'les articles du renvoi ne sont pas connus'],
  'rendu:lien_suivi_change': ['le lien de suivi du renvoi n\'est pas conforme', 'le lien de suivi du renvoi n’est pas valable'],
  'rendu:pays_change': ['le pays de livraison relu n\'est plus celui de la réponse', 'l’adresse de livraison a changé'],
  'rendu:a_personnaliser': ['un marqueur « à personnaliser » reste dans le texte', 'la réponse type est encore à personnaliser'],
};

// Autres motifs, un par clé (la clé est le motif écrit tel quel).
const SEULS: Record<string, MotDeMotif> = {
  t1_apres_enlevement: { admin: 'Réponse de suivi annulée : après l\'enlèvement du jour', equipe: 'La réponse de suivi arrive après l’enlèvement du jour, rien n’est parti : à vous de répondre' },
  envoi_refuse: { admin: 'Envoi refusé par Gmail, rien n\'est parti', equipe: 'Gmail a refusé l’envoi, rien n’est parti : à vous de répondre' },
  manuel_envoi_refuse: { admin: 'Message refusé par Gmail, rien n\'est parti', equipe: 'Gmail a refusé votre message, rien n’est parti : à vous de le relire' },
  manuel_ecriture_ambigue_jamais_de_renvoi: { admin: 'Message d\'issue incertaine, jamais renvoyé', equipe: 'Envoi non confirmé : vérifiez dans Gmail' },
  ecriture_futurlog_ambigue: { admin: 'Écriture chez Futurlog d\'issue incertaine, jamais refaite', equipe: 'Demande à Futurlog sans réponse sûre : vérifiez dans MyFuturLog' },
  ticket_refuse: { admin: 'Réclamation refusée par Futurlog', equipe: 'Futurlog a refusé la réclamation : à vous de répondre à la cliente' },
  envoi_non_planifie_demandeur: { admin: 'Réponse non planifiée : demandeur non vérifié', equipe: 'L’adresse de la cliente n’a pas pu être vérifiée, la réponse n’est pas prévue : à vous de répondre' },
  demandeur_non_verifie: { admin: 'Réclamation sans e-mail : demandeur non vérifié', equipe: 'Réclamation ouverte, adresse de la cliente non vérifiée : e-mail à faire' },
  ticket_sans_commande: { admin: 'Réclamation non envoyée : aucun numéro de commande', equipe: 'Réclamation non envoyée, pas de numéro de commande : à vous de répondre à la cliente' },
  ticket_rendu_impossible: { admin: 'Réclamation non envoyée : texte non rendu', equipe: 'Réclamation non envoyée, le texte n’a pas pu être préparé : à vous de répondre à la cliente' },
  ticket_reglages_fermes: { admin: 'Réclamation non envoyée : envoi réel fermé', equipe: 'Réclamation non envoyée, l’envoi est fermé : à vous de répondre à la cliente' },
  ticket_suivi_illisible: { admin: 'Réclamation non envoyée : suivi Futurlog illisible', equipe: 'Réclamation non envoyée, le suivi du colis est illisible : à vous de répondre à la cliente' },
  ticket_etat_change: { admin: 'Réclamation non envoyée : l\'état du colis a changé', equipe: 'Réclamation non envoyée, le colis a changé d’étape : à vous de répondre à la cliente' },
  ticket_futurlog_existant: { admin: 'Réclamation non envoyée : un ticket Futurlog existe déjà pour la commande', equipe: 'Demande déjà ouverte chez Futurlog pour cette commande : à vous de suivre' },
  ticket_releve_non_lu: { admin: 'Réclamation non envoyée : tickets Futurlog non relus', equipe: 'Réclamation non envoyée, les demandes ouvertes chez Futurlog n’ont pas pu être relues : à vous de l’ouvrir' },
  ticket_sans_validation: { admin: 'Réclamation non envoyée : validation retirée', equipe: 'Réclamation non envoyée, la validation a été retirée : à vous de répondre à la cliente' },
  ticket_deja_ligne: { admin: 'Réclamation non envoyée : une réclamation existe déjà', equipe: 'Réclamation non envoyée, il y en a déjà une : à vous de regarder' },
  ticket_commande_differente: { admin: 'Réclamation non envoyée : autre commande que celle validée', equipe: 'Réclamation non envoyée, la commande n’est pas celle validée : à vous de répondre à la cliente' },
  ticket_fil_illisible: { admin: 'Réclamation non envoyée : conversation illisible', equipe: 'Réclamation non envoyée, la conversation est illisible : à vous de répondre à la cliente' },
  ticket_message_cite_absent: { admin: 'Réclamation non envoyée : message cité absent', equipe: 'Réclamation non envoyée, le message de la cliente manque : à vous de répondre à la cliente' },
  validation_perimee: { admin: 'Réclamation non envoyée : validation périmée', equipe: 'Réclamation non envoyée, la validation est trop ancienne : à vous de répondre à la cliente' },
  piece_absente: { admin: 'Réclamation non envoyée : pièce absente', equipe: 'Réclamation non envoyée, une photo manque : à vous de répondre à la cliente' },
  piece_illisible: { admin: 'Réclamation non envoyée : pièce illisible', equipe: 'Réclamation non envoyée, une photo est illisible : à vous de répondre à la cliente' },
  piece_changee: { admin: 'Réclamation non envoyée : pièce changée', equipe: 'Réclamation non envoyée, une photo a changé : à vous de répondre à la cliente' },
};

// Actions (« Action close », rien n'est fait) : `geste_<cause>` ; admin « Action close : <cause> », équipe « Rien n'a été fait, <cause> : à vous de répondre à la cliente ».
const GESTES: Record<string, readonly [string, string]> = {
  etape_hors_geste: ['étape inattendue', 'une étape inattendue a été rencontrée'],
  nouveau_message: ['la cliente a écrit depuis', 'la cliente a écrit depuis'],
  reponse_equipe: ['l\'équipe a répondu depuis', 'l’équipe a répondu depuis'],
  fil_humain: ['conversation reprise par une personne', 'la conversation a été reprise par une personne'],
  conversation_gelee: ['conversation en pause', 'la conversation est en pause'],
  etat_change: ['la commande a changé d\'étape', 'la commande a changé d’étape'],
  deja_fait: ['déjà annulée, remboursée ou en retour', 'la commande est déjà annulée, remboursée ou en retour'],
  absente_du_releve: ['commande absente du relevé Futurlog', 'la commande n’est pas dans le relevé de Futurlog'],
  adresse_inchangee: ['nouvelle adresse pas saisie dans Shopify', 'la nouvelle adresse n’est pas saisie dans Shopify'],
  adresse_illisible: ['adresse illisible dans Shopify', 'l’adresse est illisible dans Shopify'],
  pays_change: ['le pays de livraison a changé', 'le pays de livraison a changé'],
  renvoi_non_relu: ['renvoi introuvable dans Shopify', 'le renvoi est introuvable dans Shopify'],
  recherche_incertaine: ['recherche incertaine dans Shopify', 'la recherche dans Shopify est incertaine'],
  deja_renvoyee: ['commande déjà renvoyée', 'cette commande a déjà été renvoyée'],
  stock: ['stock insuffisant', 'le stock est insuffisant'],
  commande_introuvable: ['commande introuvable dans Shopify', 'la commande est introuvable dans Shopify'],
  ticket_rendu_impossible: ['demande à Futurlog impossible à préparer', 'la demande à Futurlog n’a pas pu être préparée'],
  ticket_deja_ligne: ['une demande à Futurlog existe déjà', 'une demande à Futurlog existe déjà'],
  executeur_non_construit: ['action pas encore construite', 'l’action n’est pas encore construite'],
  lignes_hors_commande: ['articles absents de la commande d\'origine', 'des articles ne sont pas dans la commande d’origine'],
  ticket_refuse: ['Futurlog a refusé la demande', 'Futurlog a refusé la demande'],
  ticket_ambigu: ['Futurlog sans réponse sûre', 'Futurlog n’a pas répondu de façon sûre'],
};
const motsGeste = (c: string, [a, e]: readonly [string, string]): [string, MotDeMotif] => [
  `geste_${c}`, { admin: `Action close : ${a}`, equipe: `Rien n’a été fait, ${e} : à vous de répondre à la cliente` },
];

// Renvoi donné à la main non conforme, annulation conclue, remboursement : mots d'équipe déjà complets (la fin dit quoi faire).
const COMPLETS: Record<string, string> = {
  // Rebond de notre envoi (jobs/echeances.ts et store/rebonds.ts le relèvent depuis MOTIFS-EXECUTEUR-HORS-ACTIONS) : la ligne était au repli « Demande à lire ».
  adresse_client_invalide: 'Notre message à la cliente est revenu, adresse invalide : à vous de la joindre autrement',
  geste_renvoi_main_non_conforme_introuvable: 'Renvoi donné introuvable dans Shopify : numéro redemandé',
  geste_renvoi_main_non_conforme_meme_commande: 'Numéro de la commande d’origine donné : numéro redemandé',
  geste_renvoi_main_non_conforme_annulee: 'Renvoi donné annulé dans Shopify : numéro redemandé',
  geste_renvoi_main_non_conforme_montant: 'Renvoi donné pas à 0 € : numéro redemandé',
  geste_renvoi_main_non_conforme_sans_client: 'Commande d’origine sans compte client : vérifiez le renvoi',
  geste_renvoi_main_non_conforme_client: 'Renvoi donné pour une autre cliente : numéro redemandé',
  geste_renvoi_main_non_conforme_articles: 'Renvoi donné sans les articles demandés : numéro redemandé',
  geste_renvoi_relu_non_conforme: 'Renvoi du service non conforme : vérifiez dans Shopify', // premier renvoi du service (premier clic vaut preuve) relu non conforme
  geste_rembourse_par_annulation: 'Annulée, mais Shopify indique un remboursement : vérifiez',
  geste_paiement_libere: 'Annulée, paiement non encaissé : rien à rembourser',
  geste_statut_financier_inattendu: 'Annulée, paiement illisible : regardez le remboursement',
  geste_fiche_regle_close: 'Annulée, remboursement déjà clos : à vous',
  geste_fiche_fiche_tenue: 'Annulée, remboursement déjà en cours : à vous',
  remboursement_refuse: 'Shopify a refusé le remboursement : à vous',
  remboursement_ambigu: 'Remboursement sans réponse sûre : vérifiez dans Shopify',
  remboursement_relecture_absente: 'Remboursement non relu : vérifiez dans Shopify',
  remboursement_montant_different: 'Montant remboursé différent : vérifiez dans Shopify',
  remboursement_regle_non_executable: 'Remboursement à faire à la main : cas pas pris en charge par le service',
  remboursement_montant_absent: 'Remboursement à faire à la main : montant pas fixé',
  remboursement_non_annulee: 'Remboursement à faire à la main : commande pas annulée',
  remboursement_commande_annulee: 'Remboursement à faire à la main : commande annulée depuis la fiche',
  remboursement_non_payee: 'Remboursement à faire à la main : commande pas payée',
  remboursement_non_remboursable: 'Remboursement à faire à la main : paiement non remboursable',
  remboursement_devise: 'Remboursement à faire à la main : monnaie inattendue',
  remboursement_deja_rembourse: 'Remboursement à faire à la main : déjà en partie remboursée',
  remboursement_montant_change: 'Remboursement à faire à la main : le montant a changé',
  remboursement_plusieurs_paiements: 'Remboursement à faire à la main : plusieurs paiements',
  remboursement_plafond_vide: 'Remboursement à faire à la main : aucune limite posée pour le service',
  remboursement_plafond_depasse: 'Remboursement à faire à la main : montant au-dessus de la limite du service',
  remboursement_depasse_le_reste: 'Remboursement à faire à la main : montant trop élevé',
};

// Les motifs d'administration des `COMPLETS` existent déjà dans libelles.ts (MOTIFS_ACTIONS) : seul le mot d'équipe est neuf ici.
export const MOTS_EQUIPE_COMPLETS: Readonly<Record<string, string>> = COMPLETS;

export const MOTIFS_EXECUTEUR_MOTS: Readonly<Record<string, MotDeMotif>> = Object.fromEntries([
  ...Object.entries(CAUSES_COMMUNES).flatMap(([r, c]) => [motsEnvoi(r, c), motsManuel(r, c)]),
  ...Object.entries(CAUSES_SERVICE).map(([r, c]) => motsEnvoi(r, c)),
  ...Object.entries(CAUSES_MANUEL).map(([r, c]) => motsManuel(r, c)),
  ...Object.entries(RENDUS).map(([r, c]) => motsEnvoi(r, c)),
  ...Object.entries(GESTES).map(([r, c]) => motsGeste(r, c)),
  ...Object.entries(SEULS),
]);

// Familles ouvertes : un seul mot par préfixe (le reste du motif n'est connu qu'à l'exécution).
export const FAMILLES_MOTIFS: readonly (readonly [string, MotDeMotif])[] = [
  ['envoi_annule_rendu:', { admin: 'Réponse annulée : texte non rendu (modèle incomplet ou invalide)', equipe: 'Rien n’est parti, le texte de la réponse n’a pas pu être rédigé : à vous de répondre' }],
  ['envoi_annule_destinataire_refuse:', { admin: 'Réponse annulée : adresse de réponse refusée', equipe: 'Rien n’est parti, l’adresse de réponse ne peut pas recevoir de message : à vous de répondre' }],
];
export const motDeFamille = (motif: string): MotDeMotif | null => FAMILLES_MOTIFS.find(([p]) => motif.startsWith(p))?.[1] ?? null;

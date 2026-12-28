// Libellés en clair de l'application (docs/design.md §7, leçon « sans détail technique ») : motifs, intentions et routes du graphe du
// routeur (core/route/graphe.ts), statuts de chaque entité avec leur famille d'état. Une seule source : lib/affichage.tsx les rend, le
// code reste au second rang ou en `title`. Une valeur hors de ces tables (motif de l'exécuteur des envois, version antérieure du routeur)
// s'affiche par son code : jamais un libellé deviné. Couverture vérifiée par lib/libelles.spec.ts, comme core/route/graphe.test.ts.
import { MOTIFS_EXECUTEUR_MOTS, motDeFamille } from './motifs-executeur.ts';
import type { Intention, Route } from '../../core/route/types.ts';
import type {
  ModePassage, StatutBrouillon, StatutCampagne, StatutEnvoi, StatutEnvoiManuel, StatutPassage, StatutTicket, TypeAlerte, TypeCampagne,
} from '../../store/schema.ts';
import type { ETATS_FIL } from '../../store/schema.ts';

// Familles des États du SAV (docs/design.md §7) : la couleur ne porte jamais l'information seule, le libellé est toujours écrit.
export type Famille = 'etat-ombre' | 'etat-brouillon' | 'etat-envoi' | 'etat-attention' | 'etat-echec' | 'etat-clos' | 'etat-succes';
export interface Statut { libelle: string; famille: Famille }
export type EtatDossier = (typeof ETATS_FIL)[number];

// Étiquettes de périmètre de la démonstration client (lib/perimetre.ts, components/etiquette-perimetre.tsx).
export const LIBELLE_PERIMETRE = { v1: 'Opérationnel · inclus V1', beta: 'Bêta · proposition' } as const;

// --- Intentions (classifieurs A et B) ---

export const LIBELLE_INTENTION: Record<Intention, string> = {
  suivi_colis: 'Suivi de colis',
  livre_non_recu: 'Livré non reçu',
  retractation: 'Rétractation',
  erreur_preparation: 'Erreur de produit',
  produit_defectueux: 'Produit défectueux',
  annulation: 'Annulation',
  modification: 'Modification de commande',
  facture: 'Facture',
  point_relais: 'Point relais',
  autre_sav: 'Autre demande SAV',
  hors_perimetre: 'Hors SAV',
  sans_demande: 'Sans demande',
  suivi_retour: 'Suivi d\'un retour',
};

// --- Routes ---

export const LIBELLE_ROUTE: Record<Route, string> = {
  flux_1_A2: 'Suivi de colis',
  flux_1_C: 'Suivi, réclamation',
  flux_2: 'Rétractation',
  flux_3: 'Erreur de produit',
  flux_4: 'Livré non reçu',
  modele_brow_x: 'Message Brow.X',
  exception: 'Exception',
  aucune_action: 'Aucune action',
};

// --- Motifs du graphe ---

export const SIGNAL: Record<string, string> = {
  defaut: 'Défaut signalé',
  sante: 'Santé évoquée',
  colis_recu_sans_contenu: 'Colis reçu sans contenu',
  evenement_transporteur: 'Incident chez le transporteur',
  retour_deja_poste: 'Retour déjà posté',
  parcours_deja_tente: 'Démarches déjà tentées',
  verifications_deja_faites: 'Vérifications déjà faites',
  autre_commande: 'Autre commande citée',
};

export const FAMILLE_ETRANGERE: Record<string, string> = {
  autoErreur: 'erreur de produit',
  envoiErrone: 'envoi erroné',
  defaut: 'défaut',
  nonReception: 'non-réception',
  annulMod: 'annulation ou modification',
  livreNonRecu: 'livré non reçu',
};

const MOTIFS: Record<string, string> = {
  // Exclusions et entrées
  adresse_client_invalide: 'Adresse du client invalide, notre envoi est revenu',
  exclusion_reponse_automatique: 'Réponse automatique',
  exclusion_rebond_autre: 'Message revenu non distribué',
  exclusion_no_reply: 'Adresse qui n\'accepte pas de réponse',
  exclusion_futurlog: 'Message de Futurlog',
  exclusion_notification: 'Notification automatique',
  exclusion_liste_diffusion: 'Liste de diffusion',
  exclusion_spam: 'Message indésirable',
  adresse_brow_x_reprise_humaine: 'Message d\'une adresse Brow.X',
  fil_humain: 'Conversation reprise par l\'équipe',
  relance_dossier_suivi: 'Relance d\'un dossier que l\'équipe suit déjà',
  spam_ancien: 'Message retrouvé dans les spams après plusieurs jours',
  fil_clos_rouvert: 'Conversation close qui se rouvre',
  ecriture_confirmee_jamais_de_renvoi: 'Envoi incertain, notre message est bien parti',
  ecriture_ambigue_jamais_de_renvoi: 'Envoi incertain, issue inconnue',
  brouillon_caduc_deja_repondu: 'Déjà répondu depuis le brouillon',
  // Sûreté du texte
  texte_masque: 'Texte caché dans le message',
  consigne_ia: 'Consigne adressée à une IA',
  ecriture_non_latine: 'Écriture non latine',
  langue_non_confirmee: 'Langue non comprise',
  // Dossiers validés par l'équipe
  validation_incomplete: 'Validation du dossier incomplète',
  envoi_a_faire_a_la_main: 'Réponse à envoyer à la main',
  dossier_deja_ticket: 'Dossier validé : ticket déjà ouvert',
  dossier_valide_f2_t5: 'Erreur de produit validée : ticket et réponse',
  etat_non_relu: 'État de la commande non relu',
  f3_exige_statut_livre: 'Commande du dossier pas encore livrée',
  dossier_valide_f3_t8: 'Livré non reçu validé : ticket ouvert',
  texte_a_lire_pieces: 'Pièces reçues avec un texte à lire',
  pieces_rattachees: 'Pièces rattachées pour validation',
  piece_jointe_inattendue: 'Pièce jointe inattendue',
  // Lecture des pièces demandées par l'IA (R2.2, 2026-11-15) : jamais une décision prise par l'IA ; conformes, elles restent pieces_rattachees.
  // Pièce non demandée lue (G4, 2026-11-16) : pieces_a_lire aussi (étape interne) ; un veto garde piece_jointe_inattendue, une consigne consigne_ia.
  pieces_a_lire: 'Lecture IA des pièces : étape interne',
  pieces_non_conformes: 'Lecture IA des pièces : non conformes',
  pieces_non_lues: 'Lecture IA des pièces : non lues',
  // Réponses dans une conversation
  formule_seule_en_attente: '« Merci » seul, une réponse est attendue',
  formule_avec_marqueur: '« Merci » avec une question',
  cloture_formule: '« Merci » après notre réponse : close',
  premier_message_non_clos: '« Merci » en premier message',
  sans_numero_ni_piece: 'N° attendu, ni n° ni pièce reçus',
  second_numero: 'Plusieurs n° de commande reçus',
  resolu_probable: 'Le client dit que c\'est résolu',
  reponse_hors_cadre: 'Réponse hors du cadre attendu',
  numero_seul_ne_repond_pas: 'Un n° seul ne répond pas à la question',
  moins_de_3_mots: 'Message trop court',
  reponse_attendue_sans_piece: 'Pièces attendues, réponse sans pièce',
  pieces_toujours_attendues: 'Relance sans les pièces : documents redemandés',
  reponse_apres_modele: 'Réponse à un de nos messages',
  // Lot suites (2026-11-23, core/suite.ts) : message suivant d'une conversation, lu par le service ; suite_a_classer est une étape interne.
  suite_a_classer: 'Message suivant : étape interne',
  suite_remerciement: 'Message suivant : un merci, rien à faire',
  remerciement_apres_reponse: 'Un merci après votre réponse, rien à faire',
  suite_remerciement_en_attente: 'Message suivant : un merci, l’attente continue',
  suite_attente_continue: 'Message suivant : pièces annoncées',
  suite_meme_modele: 'Message suivant : même réponse déjà envoyée',
  suite_plafond_tours: 'Message suivant : relance au plafond',
  suite_relance_rembourse: 'Message suivant : relance, déjà remboursé',
  fusion_deux_demandes: 'Deux demandes : une seule réponse (essai)',
  // Réclamation ouverte (série 5, T66) : point d'avancement envoyé une fois, ou la demande revient à l'équipe.
  reclamation_en_cours: 'Réclamation en cours : point d’avancement',
  reclamation_deja_repondue: 'Réclamation déjà répondue une fois',
  reclamation_mail_futurlog_recu: 'Futurlog a répondu à la réclamation',
  reclamation_commande_non_ancree: 'Réclamation : n° de commande pas sûr',
  reclamation_ouverte_autre_demande: 'Réclamation ouverte, autre demande',
  // Classification
  classification_absente: 'Classification manquante',
  intention_inconnue: 'Demande hors de la liste connue',
  preuve_invalide: 'Classification sans appui dans le message',
  mixed: 'Message à plusieurs demandes',
  langue_non_concordante: 'Langue du message incertaine',
  divergence_livre_non_recu: 'Lectures en désaccord, dont livré non reçu',
  divergence_non_joignable: 'Lectures en désaccord, client injoignable',
  precision_divergente: 'Précision manquante incertaine',
  manques_differents: 'Désaccord sur ce qui manque',
  divergence_ab: 'Lectures en désaccord',
  manques_differents_livre_non_recu: 'Livré non reçu : désaccord sur ce qui manque',
  veto_t9_livre_non_recu: 'Livré non reçu : il manque plus que le n°',
  divergence_numero_ab: 'N° de commande différent selon la lecture',
  categorie_inconnue: 'Catégorie du formulaire inconnue',
  categorie_incompatible: 'Catégorie du formulaire incompatible',
  // N° de commande et demandeur
  deux_numeros: 'Deux n° de commande',
  ecart_numero_schema_code: 'N° de commande incertain',
  numeros_connus_multiples: 'Plusieurs n° connus pour ce client',
  doublon_rattache: 'Autre message du même client, déjà suivi',
  relance_apres_envoi: 'Relance moins de 7 jours après notre réponse',
  numero_introuvable: 'N° de commande introuvable',
  precision_numero_deja_donne: 'N° déjà donné ou déjà connu',
  // Demande de précision
  seconde_t9_interdite: 'Précision déjà demandée une fois',
  t9_pas_premier_envoi: 'Précision possible au premier envoi seulement',
  veto_sante: 'Question de santé',
  sous_type_portail_en_echec: 'Portail en échec',
  sous_type_article_en_trop: 'Article en trop',
  sous_type_colis_vide: 'Colis vide',
  // Flux moins retenus (Simon, 2026-11-22) : veto_t9 scindé pour mesurer ce qui retient la précision.
  veto_t9_signal: 'Pas de précision possible : autre problème signalé',
  veto_t9_vocabulaire: 'Pas de précision possible : mots hors suivi',
  numero_expediteur_non_verifie: 'N° non demandé, expéditeur non vérifié',
  numero_probable_non_ancre: 'N° probable, non confirmé',
  urgence_prime_sur_precision: 'Demande urgente : annulation, modification ou délai',
  t9_reprise_impossible: 'Précision inutile, le cas ne pourrait pas aboutir',
  t9_precision: 'Demande de précision au client',
  sans_demande_non_close: 'Pas de demande, message à lire',
  sans_demande_clos: 'Pas de demande : close',
  // Livré non reçu
  t6_deja_envoye: 'Livré non reçu : n° déjà demandé',
  numero_connu_base: 'Livré non reçu : n° déjà connu',
  e_mail_a_numero_absent: 'Livré non reçu sans n° : demande du n°',
  numero_absent: 'N° de commande absent',
  // Commande lue
  code_transporteur_inconnu: 'Transporteur inconnu',
  state_code_inconnu: 'État logistique inconnu',
  commande_deja_traitee: 'Commande déjà traitée',
  commande_annulee: 'Commande annulée',
  reference_temporelle_non_verifiee: 'Date citée non vérifiable',
  reference_temporelle_incompatible: 'Date citée incompatible avec la commande',
  pas_la_plus_recente: '« Dernière commande » : une plus récente existe',
  numero_faible_hors_fenetre: 'N° de commande ancien',
  commande_concurrente_plausible: 'Autre commande possible',
  identite_non_confirmee: 'Identité du client non confirmée',
  ecart_parcel_lines_autre_intention: 'Colis et commande ne concordent pas',
  // Suivi de colis
  commande_en_preparation: 'Commande en préparation : réponse type',
  colis_en_acheminement: 'Colis en acheminement : réponse type',
  delai_livraison: 'Délai de livraison demandé : réponse type',
  info_douane: 'Frais de douane : réponse type',
  boutique_physique: 'Boutique physique ou retrait : réponse type',
  orientation_commande_site: 'Obtenir les produits : commande sur le site',
  // Flux manquants (Simon, 2026-11-22) : fiches du moteur T33 à T71, textes de templates/ tels quels.
  livraison_zone_oui: 'Livraison dans une zone : réponse type',
  livraison_zone_et_iles: 'Livraison vers une zone et ses îles : réponse type',
  formation_commande_introuvable: 'Formation achetée, commande introuvable : n° demandé',
  // Moteur partout (Simon, 2026-11-23) : T23, n° cité introuvable (levée numero_introuvable), choisi par le moteur en ombre.
  commande_introuvable_numero: 'N° de commande introuvable : n° redemandé',
  // PRO-PARTENARIAT-1202 (2026-12-02, décision 33) : T31, produit qui ne fonctionne pas (levée defaut_decision), choisi par le moteur en ombre.
  video_defaut_demandee: 'Produit qui ne fonctionne pas : vidéo demandée',
  orientation_formation: 'Se former à une technique : réponse type',
  faq_usage_video: 'Usage d\'un produit commandé : vidéo du protocole',
  douane_a_charge_destinataire: 'Douane payée à la livraison : réponse type',
  point_relais_non_modifiable: 'Point relais plus modifiable : réponse type',
  adresse_demandee: 'Nouvelle adresse ou point relais demandé',
  colis_au_point_relais: 'Colis au point relais : réponse type',
  colis_indique_livre: 'Colis indiqué livré : réponse type avec le lien de suivi',
  commande_en_preparation_en_retard: 'Commande encore en préparation après plus d\'un jour ouvré',
  commande_en_preparation_incomplete: 'Commande en préparation : complétude ou stock non vérifiés',
  etats_colis_non_homogenes: 'Colis à des étapes différentes',
  lien_suivi_absent: 'Lien de suivi du colis absent',
  lien_suivi_non_conforme: 'Lien de suivi du colis non conforme',
  retrait_en_difficulte: 'Colis au point relais, retrait impossible pour la cliente',
  suivi_90_ambigu: 'Commande livrée, suivi demandé',
  // SUIVI-COLIS-1202 (2026-12-02, décision 27) : état lu chez le transporteur (Shopify UPS, page Colis Privé), modèles en ombre seule.
  colis_livre_date_lue: 'Livré selon le transporteur : réponse avec la date',
  colis_au_point_relais_lu: 'Au point relais selon le transporteur : réponse type',
  colis_en_route_lu: 'Colis en route selon le transporteur : réponse type',
  // SUIVI-SANS-LIEN-1202 (2026-12-02) : réponses sans lien de suivi ou sans historique de mouvement, ombre seule.
  colis_en_acheminement_sans_lien: 'Colis en acheminement, sans lien de suivi : réponse type',
  colis_au_point_relais_sans_lien: 'Colis au point relais, sans lien de suivi : réponse type',
  colis_indique_livre_sans_lien: 'Colis indiqué livré, sans lien de suivi : réponse type',
  colis_pris_en_charge_sans_mouvement: 'Colis pris en charge, sans historique : réponse type',
  suivi_tentative_echouee: 'Tentative de livraison échouée selon le transporteur',
  suivi_transporteur_contredit: 'Transporteur et Futurlog ne disent pas la même chose',
  // SUIVI-COLIS-RECLAMATION (2026-12-02, décision 27) : immobilité lue chez le transporteur, ligne C en ombre seule.
  colis_immobile_suivi_lu: 'Colis immobile selon le transporteur : réclamation ouverte',
  // NEGO-1201 (2026-12-01) : négociation commerciale (T160 à T165).
  ambassadrice_programme_complet: 'Ambassadrice : programme complet',
  revendeur_prix_professionnels: 'Revendeur : prix professionnels',
  code_premiere_commande: 'Code de première commande',
  geste_commercial_refuse: 'Geste commercial : refus poli',
  formateur_trois_questions: 'Formateur : trois questions',
  negociation_position_inchangee: 'Négociation : position inchangée',
  // FACTURE-1201 (2026-12-01) : n° de TVA ajouté à la commande.
  facture_tva_a_ajouter: 'Facture : n° de TVA à ajouter à la commande',
  // MODELES-MANQUANTS-1202 (2026-12-02, décisions 28 à 30) : réponses de l'équipe devenues modèles, en ombre seule.
  annulation_trop_tard_retour: 'Annulation trop tardive : retour demandé',
  colis_non_retire_revenu: 'Colis non retiré revenu : réexpédition au choix',
  erreur_enseigne: 'Numéro d’une autre enseigne',
  article_manquant_sans_numero: 'Article manquant sans numéro : tout demandé en un message',
  produit_en_rupture_lu: 'Produit en rupture de stock (stock lu) : réponse type',
  trente_non_colise_sans_ligne: 'Commande préparée, pas encore remise au transporteur',
  etat_incoherent_futurlog_shopify: 'États logistique et boutique incohérents',
  colisee_en_attente: 'Colis en attente chez le transporteur',
  colis_immobile_reclamation: 'Colis immobile : réclamation au transporteur',
  preuve_transporteur_absente: 'Colis immobile, sans preuve du transporteur',
  historique_colisage_insuffisant: 'Date de remise au transporteur incertaine',
  historique_insuffisant: 'En transit, historique insuffisant',
  mouvement_recent_cas_b: 'En transit, mouvement récent',
  etat_sans_ligne: 'État de commande non prévu',
  intention_sans_ligne: 'Demande sans traitement prévu pour cet état',
  parcel_lines_inconnues: 'Contenu des colis inconnu',
  ecriture_futurlog_ambigue: 'Réclamation déjà tentée, issue inconnue',
  ticket_futurlog_existant: 'Colis immobile, un ticket Futurlog existe déjà',
  tickets_futurlog_non_relus: 'Colis immobile, tickets Futurlog non relus',
  brouillon_t1_a_16h: 'Brouillon de suivi refusé au passage de 19 h 30',
  brouillon_t1_hors_11h: 'Brouillon de suivi refusé hors du passage de 11 h',
  t1_apres_enlevement: 'Réponse de suivi après l\'enlèvement du jour',
  t1_report_jour_non_ouvre: 'Jour non ouvré : réponse de suivi reportée',
  // Rétractation
  retractation_retour: 'Rétractation, commande livrée : retour',
  retractation_commande_1_annulation: 'Rétractation, commande pas encore préparée',
  retractation_hors_etat_90: 'Rétractation, commande pas encore livrée',
  aucune_preuve_de_retour: 'Rétractation sans demande de retour citée',
  retour_ou_remboursement_existant: 'Retour ou remboursement déjà en cours',
  remboursement_demande: 'Demande de remboursement, laissée à l\'équipe',
  // Erreur de produit
  erreur_preparation_justificatifs: 'Erreur de produit : justificatifs demandés',
  article_manquant_renvoi: 'Article manquant prouvé : renvoi, puis réponse',
  erreur_preparation_hors_90: 'Erreur de produit, commande pas encore livrée',
  colis_multiples_c8: 'Erreur de produit, plusieurs colis',
  commande_incomplete_r10: 'Erreur de produit : commande incomplète',
  article_hors_commande: 'Article cité absent de la commande',
  lignes_non_lues: 'Article cité, commande non relue',
  // Livré non reçu
  livre_non_recu_verifications: 'Livré non reçu : vérifications demandées',
  livre_non_recu_suivi_lu: 'Livré non reçu selon le transporteur : vérifications',
  livree_apres_message: 'Colis livré après son message',
  a_verifier_colis_multiples_ou_code_inconnu: 'Livré non reçu : colis non livrés ou transporteur incertain',
  autre_commande_probable: 'Livré non reçu, commande pas encore expédiée',
  etat_en_retard_possible: 'Livré non reçu, colis encore en transit',
  point_relais_ou_annulee: 'Livré non reçu, point relais ou commande annulée',
  seconde_demande: 'Deuxième demande après une précision',
  // Annulation ou modification trop tard (T13, lot 5 du 2026-11-16)
  commande_trop_avancee: 'Trop tard pour annuler ou modifier : réponse type',
  changement_adresse_ou_relais: 'Trop tard, adresse, lieu ou contact évoqué',
  trop_tard_colis_immobile: 'Trop tard, mais colis immobile',
  // Question sur un produit (T15, lot 5) : réponse d'attente, l'équipe répond ensuite
  question_produit_attente: 'Question sur un produit : réponse d\'attente',
  // Lot V4 : le moteur de conversation choisit T15 pour une question libre sur un produit, sans commande (variante `moteur`, jamais émis par le routeur).
  question_produit_libre: 'Question libre sur un produit : attente choisie par l\'IA',
  // Produit défectueux (T16) et partenariat (T18), lot 6 : demande de photos, réponse d'attente, et les cas laissés à l'équipe
  produit_defectueux_photos: 'Produit défectueux : demande de photos',
  photos_produit_recues: 'Photos du produit défectueux reçues',
  // PRODUIT-DEFECTUEUX-SUITE (2026-11-23) : photos lues conformes après T16, fiche de remboursement préparée (la fiche qui ne naît pas : plus bas, exécuteur).
  photos_defaut_visibles: 'Photos du produit défectueux lues : remboursement préparé',
  defaut_decision_demandee: 'Produit défectueux, retour ou remboursement demandé',
  defaut_non_visible: 'Dommage du produit non affirmé, photos non demandées',
  produit_defectueux_non_livre: 'Produit défectueux, commande non livrée',
  conversation_en_cours: 'Conversation déjà en cours',
  partenariat_reponse_attente: 'Partenariat : réponse d\'attente',
  partenariat_expediteur_non_verifie: 'Partenariat, expéditeur non vérifié',
  demarchage_commercial: 'Démarchage commercial',
  demarchage_sans_reponse: 'Démarchage commercial : aucune réponse',
  distribution_gammes: 'Distribution : gammes ouvertes, projet demandé',
  distribution_infos: 'Distribution : activité et projet demandés',
  partenariat_infos: 'Tarifs professionnels : présentation demandée',
  // Flux manquants, lot du 2026-11-23 : fiches du moteur (T14, T68, T86, T91 à T96, T98 à T101).
  guide_numerique: 'Guide d\'utilisation : guide numérique',
  appel_telephonique_refuse: 'Demande d\'appel : réponse par e-mail',
  livraison_frais_et_delai: 'Avant achat : frais et délai de livraison',
  facture_espace_client: 'Facture : disponible dans l\'espace client',
  facture_informations_demandees: 'Facture de société : informations demandées',
  facture_a_refaire: 'Facture à refaire : demande prise en compte',
  professionnel_prix_du_site: 'Professionnelle : prix du site déjà professionnels',
  partenariat_programme_complet: 'Partenariat : programme complet',
  partenariat_message_transmis: 'Partenaire cliente : message transmis',
  formation_produits_separes: 'Formation : produits achetés séparément',
  code_promo_refuse: 'Code promo refusé : code et panier demandés',
  code_promo_demande: 'Code promo demandé : refus poli',
  frais_retour_par_zone: 'Frais de retour par zone',
  // Questions produit (2026-11-23) : fiches du moteur T120 à T128, à la place de l'attente T15.
  question_produit_protocole: 'Question produit : mode d\'emploi ou protocole',
  question_produit_temps_de_pose: 'Question produit : temps de pose',
  question_produit_resultat_decevant: 'Question produit : résultat décevant',
  question_produit_choix_gamme: 'Question produit : choix d\'une gamme',
  question_produit_composition: 'Question produit : composition',
  question_produit_compatibilite: 'Question produit : compatibilité',
  question_produit_conservation: 'Question produit : conservation',
  question_produit_disponibilite: 'Question produit : disponibilité',
  question_produit_formation: 'Question produit : formation',
  // Argent, annulation et retour (2026-11-23) : fiches du moteur T110 à T116, en ombre.
  retour_dans_le_delai: 'Retour dans le délai de 14 jours : modalités envoyées',
  demande_argent_transmise: 'Demande d\'argent : transmise à l\'équipe',
  annulation_avant_expedition_recue: 'Annulation avant expédition : demande reçue',
  commande_expediee_retour_apres_reception: 'Annulation trop tard : retour après réception',
  remboursement_deja_effectue: 'Remboursement déjà effectué',
  remboursement_deja_effectue_detaille: 'Remboursement déjà effectué, date et montant',
  retour_enregistre_en_attente: 'Retour enregistré : remboursement après contrôle',
  numero_demande_argent: 'Demande d\'argent : n° de commande demandé',
  partenariat_avec_commande: 'Partenariat avec un n° de commande',
  // PRO-PARTENARIAT-1202 (décision 38, 2026-12-02) : centre de formation, école, élèves ou volumes ; l'équipe, signalé urgent.
  partenariat_porteur: 'Partenariat à étudier',
  // Signalements (2026-11-24) : accusés T140 à T143, en ombre.
  plainte_accusee: 'Plainte : accusé de réception',
  menace_accusee: 'Menace d\'avis ou de recours : accusé de réception',
  paiement_conteste_accuse: 'Paiement contesté : vérification en cours',
  montant_verifie: 'Montant cité : contrôle du paiement',
  // Familles : signal qui bloque l'action, famille de mots étrangère à l'intention, intention sans flux automatique
  ...Object.fromEntries(Object.entries(SIGNAL).map(([k, v]) => [`signal_${k}`, v])),
  ...Object.fromEntries(Object.entries(FAMILLE_ETRANGERE).map(([k, v]) => [`veto_${k}`, `Le message parle aussi de « ${v} »`])),
  ...Object.fromEntries(
    (['facture', 'autre_sav', 'hors_perimetre', 'point_relais', 'suivi_retour', 'annulation', 'modification'] as const)
      .map((i) => [`intention_${i}_sans_flux`, `${LIBELLE_INTENTION[i]}, sans traitement automatique`]),
  ),
  // MODELES-MANQUANTS-1202 (décision 31) : la facture ne se lit pas avec les accès du service (docs/capacites-sav.md §5, suivi FACTURE-PDF-1202) : motif précis.
  intention_facture_sans_flux: 'Facture demandée, introuvable par le service : à envoyer',
};

export const MOTIFS_LIBELLES: readonly string[] = Object.keys(MOTIFS);

// Motifs de l'exécuteur des envois (jobs/actions.ts : `envoi_annule_<détail>`, `manuel_<raison>`), hors du graphe du routeur : table à part, écrite
// motif par motif (jamais deviné). Lot L14 : un brouillon de l'équipe dans Gmail sur un autre fil du dossier (réponse en préparation).
function MOTIFS_ACTIONS(): Record<string, string> {
  const rien = 'Action close';
  return {
    geste_etape_hors_geste: `${rien} : étape inattendue`, geste_nouveau_message: `${rien} : la cliente a écrit depuis`,
    geste_reponse_equipe: `${rien} : l'équipe a répondu depuis`, geste_fil_humain: `${rien} : conversation reprise par une personne`,
    geste_conversation_gelee: `${rien} : conversation en pause`, geste_etat_change: `${rien} : la commande a changé d'étape`,
    geste_deja_fait: `${rien} : déjà annulée, remboursée ou en retour`, geste_absente_du_releve: `${rien} : commande absente du relevé Futurlog`,
    geste_adresse_inchangee: `${rien} : nouvelle adresse pas saisie dans Shopify`, geste_adresse_illisible: `${rien} : adresse illisible dans Shopify`,
    geste_pays_change: `${rien} : le pays de livraison a changé`, geste_renvoi_non_relu: `${rien} : renvoi introuvable dans Shopify`,
    geste_recherche_incertaine: `${rien} : recherche incertaine dans Shopify`, geste_stock: `${rien} : stock insuffisant`,
    geste_commande_introuvable: `${rien} : commande introuvable dans Shopify`, geste_ticket_rendu_impossible: `${rien} : demande à Futurlog impossible à préparer`,
    geste_ticket_deja_ligne: `${rien} : une demande à Futurlog existe déjà`, geste_executeur_non_construit: `${rien} : action pas encore construite`,
    geste_colis_parti: 'Le colis est parti avant la réponse : à vous',
    geste_ticket_refuse: 'Futurlog a refusé la demande : à vous', geste_ticket_ambigu: 'Futurlog sans réponse sûre : vérifiez dans MyFuturLog',
    geste_ticket_ouvert_suite_a_faire: 'Demande à Futurlog envoyée, la suite est à faire',
    geste_trop_tard: 'Trop tard chez Futurlog : à vous',
    geste_annulation_a_confirmer: 'Annulation automatique arrêtée : à confirmer',
    // Relances Futurlog (décision de Brow.X du 2026-11-30, jobs/actions.ts relancerFuturlog).
    relance_futurlog_ambigue: 'Relance Futurlog sans réponse sûre : vérifiez dans MyFuturLog', relance_futurlog_refusee: 'Futurlog a refusé la relance : à vous',
    relance_futurlog_sans_reponse: 'Réclamation sans réponse après les relances : à vous', relance_futurlog_rendu_impossible: 'Relance Futurlog impossible à préparer : à vous',
    geste_ordercancel_refuse: 'Shopify a refusé l\'annulation : à vous', geste_ordercancel_ambigu: 'Annulation sans réponse sûre : vérifiez dans Shopify',
    geste_ordercancel_echec: 'L\'annulation dans Shopify n\'a pas abouti : à vous',
    geste_ordercreate_refuse: 'Shopify a refusé le renvoi : créez-le à la main', geste_ordercreate_ambigu: 'Renvoi sans réponse sûre : cherchez-le dans Shopify',
    geste_orderupdate_refuse: 'Shopify a refusé l\'ajout du n° de TVA : à vous', geste_orderupdate_ambigu: 'Ajout du n° de TVA sans réponse sûre : vérifiez dans Shopify',
    geste_tva_deja_identique: 'Le n° de TVA était déjà sur la commande : rien écrit', geste_tva_differente: 'La commande porte déjà un autre n° de TVA : à vous',
    geste_tva_illisible: 'N° de TVA illisible dans Shopify ou le message : à vous', geste_tva_relue_differente: 'N° de TVA relu différent de celui préparé : à vous',
    geste_renvoi_relu_non_conforme: 'Renvoi du service non conforme : vérifiez dans Shopify',
    geste_lignes_hors_commande: `${rien} : articles absents de la commande d'origine`,
    geste_renvoi_non_transmis: 'Renvoi pas expédié par Futurlog : voir MyFuturLog',
    // F9-TICKET-RETOUR-1202 (décision 28) : demande de retour du colis à Futurlog (geste « retour »), puis colis revenu lu par le relevé des retours (jobs/retours-stocks.ts).
    geste_retour_deja_annonce: `${rien} : un retour est déjà annoncé chez Futurlog`, geste_retour_non_relu: `${rien} : retours Futurlog illisibles`,
    colis_revenu_remboursement: 'Colis revenu : remboursement à décider',
    // Lot V5 : changement d'adresse automatique, la nouvelle adresse n'est pas encore saisie dans Shopify ; rien n'est demandé à Futurlog avant.
    geste_saisie_adresse_attendue: 'Adresse à saisir dans Shopify : la cliente attend',
    // Lot V2 (D-V2) : un manque prouvé par les lignes dont le renvoi n'a pas pu être préparé (jobs/actions.ts, preparer) ; la cliente n'a reçu aucune réponse.
    geste_renvoi_manque_position_coupee: 'Manque prouvé, renvoi coupé : répondez à la cliente', geste_renvoi_manque_sans_lignes: 'Manque prouvé sans article lisible : répondez à la cliente',
    geste_renvoi_manque_lignes_invalides: 'Manque prouvé, articles hors limites : répondez à la cliente', geste_renvoi_manque_sans_dossier: 'Manque prouvé sans dossier : répondez à la cliente',
    geste_renvoi_manque_deja_ouvert: 'Manque prouvé, une action est déjà ouverte : répondez à la cliente',
    geste_renvoi_main_non_conforme_introuvable: 'Renvoi donné introuvable dans Shopify : numéro redemandé',
    geste_renvoi_main_non_conforme_meme_commande: 'Numéro de l\'origine donné : numéro redemandé',
    geste_renvoi_main_non_conforme_annulee: 'Renvoi donné annulé dans Shopify : numéro redemandé',
    geste_renvoi_main_non_conforme_montant: 'Renvoi donné pas à 0 € : numéro redemandé',
    geste_renvoi_main_non_conforme_sans_client: 'Origine sans compte client : vérifiez le renvoi',
    geste_renvoi_main_non_conforme_client: 'Renvoi donné pour une autre cliente : numéro redemandé',
    geste_renvoi_main_non_conforme_articles: 'Renvoi donné sans les articles demandés : numéro redemandé',
    geste_rembourse_par_annulation: 'Annulée, mais Shopify indique un remboursement : vérifiez',
    geste_paiement_libere: 'Annulée, paiement non encaissé : rien à rembourser',
    geste_statut_financier_inattendu: 'Annulée, paiement illisible : regardez le remboursement',
    geste_remboursement_a_faire: 'Annulée, remboursement coupé : à faire dans Shopify',
    geste_fiche_regle_close: 'Annulée, fiche de remboursement déjà close : à vous',
    geste_fiche_fiche_tenue: 'Annulée, fiche de remboursement déjà en cours : à vous',
    remboursement_refuse: 'Shopify a refusé le remboursement : à vous', remboursement_ambigu: 'Remboursement sans réponse sûre : vérifiez dans Shopify',
    remboursement_relecture_absente: 'Remboursement non relu : vérifiez dans Shopify',
    remboursement_montant_different: 'Montant remboursé différent : vérifiez dans Shopify',
    remboursement_regle_non_executable: 'Remboursement à faire à la main : règle non prise en charge', remboursement_montant_absent: 'Remboursement à faire à la main : montant pas fixé',
    remboursement_non_annulee: 'Remboursement à faire à la main : commande pas annulée', remboursement_commande_annulee: 'Remboursement à faire à la main : commande annulée', remboursement_non_payee: 'Remboursement à faire à la main : commande pas payée',
    remboursement_non_remboursable: 'Remboursement à faire à la main : paiement non remboursable', remboursement_devise: 'Remboursement à faire à la main : devise inattendue',
    remboursement_deja_rembourse: 'Remboursement à faire à la main : déjà en partie remboursée', remboursement_montant_change: 'Remboursement à faire à la main : le montant a changé',
    remboursement_plusieurs_paiements: 'Remboursement à faire à la main : plusieurs paiements',
    remboursement_plafond_vide: 'Remboursement à faire à la main : aucune limite posée pour le service',
    remboursement_plafond_depasse: 'Remboursement à faire à la main : montant au-dessus de la limite du service',
    remboursement_depasse_le_reste: 'Remboursement à faire à la main : montant trop élevé',
  };
}

const MOTIFS_ECRITURE: Record<string, string> = {
  // Revue de la vague 3 : motifs levés par l'exécuteur qui n'avaient aucun libellé (jobs/actions.ts, lever et annuler).
  ticket_ouvert_email_a_faire: 'Réclamation ouverte chez Futurlog : e-mail à la cliente à faire',
  planification_en_echec: 'Planification de la réponse en échec : réponse à faire à la main',
  planification_interrompue: 'Planification de la réponse interrompue : réponse à faire à la main',
  envoi_refuse_brouillon_ferme: 'Réponse refusée à la planification : réponse type fermée (brouillons ouverts)',
  envoi_non_planifie_rendu: 'Réponse non planifiée : texte non rendu',
  envoi_non_planifie_a_personnaliser: 'Réponse non planifiée : marqueur « à personnaliser » encore dans le texte',
  envoi_non_replanifie: 'Réponse non replanifiée : ligne déjà prise ou partie',
  envoi_annule_fil_repris: 'Réponse annulée : conversation reprise par une personne',
  envoi_annule_reponse_reclamation_coupee: 'Réponse annulée : réponse aux réclamations coupée depuis la planification',
  envoi_annule_reclamation_mail_futurlog_recu: 'Réponse annulée : Futurlog a répondu à la réclamation depuis la planification',
  envoi_annule_reponse_reclamation_non_validee: 'Réponse annulée : texte de la réponse aux réclamations non validé à l\'envoi',
  envoi_annule_reclamation_close: 'Réponse annulée : réclamation levée ou inconnue depuis la planification',
  envoi_annule_reclamation_deja_repondue: 'Réponse annulée : une autre réponse sur la réclamation est déjà prévue ou partie',
  envoi_annule_brouillon_equipe_autre_fil: 'Réponse annulée : brouillon de l\'équipe sur un autre fil',
  // Lot 3 (2026-11-16) : suivi Futurlog relu juste avant l'envoi de T10, T11, T12 (jobs/actions.ts, suiviPermis).
  envoi_annule_etat_change: 'Réponse annulée : la commande a changé d\'étape depuis la décision',
  envoi_annule_lien_suivi_change: 'Réponse annulée : le lien de suivi a changé depuis la décision',
  // Revue du lot 3 : gardes d'âge de la décision rejouées à l'instant de l'envoi (jobs/actions.ts, gardeTemporelle).
  envoi_annule_commande_en_preparation_en_retard: 'Réponse annulée : commande encore en préparation après plus d\'un jour ouvré à l\'envoi',
  envoi_annule_mouvement_plus_recent: 'Réponse annulée : le dernier mouvement du colis n\'est plus récent à l\'envoi',
  // Revue du lot 5 : faits de T13 (« trop tard ») relus à l'instant de l'envoi (jobs/actions.ts, suiviPermis, gardeTemporelle).
  envoi_annule_trop_tard_a_revoir: 'Réponse annulée : « trop tard » n\'est plus sûr à l\'envoi (colis immobile ou décision d\'un autre jour)',
  envoi_annule_commande_deja_traitee: 'Réponse annulée : commande annulée, remboursée, retournée ou introuvable dans Shopify à l\'envoi',
  // Lot 3, CONVERSATION-PRODUCTEUR-ENVOI : refus de la conversation du dossier juste avant l'envoi (store/conversations.ts reserverEnvoi).
  envoi_annule_conversation_gelee: 'Réponse annulée : l\'équipe a repris la conversation de ce dossier',
  envoi_annule_conversation_deux_questions: 'Réponse annulée : une question attend déjà la cliente (jamais deux de suite)',
  envoi_annule_conversation_relance_hors_echeance: 'Réponse annulée : une relance ne part qu\'à son échéance',
  envoi_annule_conversation_sujet_pris: 'Réponse annulée : un autre e-mail est déjà prévu ou parti sur ce message',
  envoi_annule_ombre_seule: 'Réponse annulée : réponse type en ombre seule (T19 à T22), jamais envoyée par le service',
  // Lot V4 : lignes planifiées avant le lot, ou refus à l\'exécution (jobs/actions.ts).
  envoi_annule_brouillon_ferme: 'Réponse annulée : brouillon de la marque (T19 à T22) fermé au moment de l\'envoi',
  envoi_annule_moteur_coupe: 'Réponse annulée : envoi du choix de l\'IA coupé au moment de l\'envoi',
  envoi_annule_flux_coupe: 'Réponse annulée : flux arrêté au moment de l\'envoi',
  // Revue adverse du 2026-11-17, tour 2 : commande relue dans Shopify juste avant le ticket F2 ou F3 d'un dossier validé (jobs/actions.ts).
  ticket_commande_deja_traitee: 'Réclamation non envoyée : commande annulée, remboursée, retournée ou introuvable dans Shopify',
  ticket_commande_illisible: 'Réclamation non envoyée : commande illisible dans Shopify',
  manuel_brouillon_equipe_autre_fil: 'Message annulé : brouillon de l\'équipe sur un autre fil',
  // Lot 5 (2026-11-16) : réponse d'attente partie (MESSAGES_ATTENTE, T15, T18 depuis le lot 6), la demande revient à l'équipe (jobs/actions.ts, exceptionAttente).
  reponse_attente_suite_equipe: 'Réponse d\'attente envoyée, suite à l\'équipe',
  ticket_service_impossible: 'Ticket Futurlog annoncé à la cliente, non créé par le service',
  // Lot A2 (store/enquetes.ts rattacherMailFuturlog) : e-mail de Futurlog sur une réclamation, hors accusé de réception, à lire par une personne.
  mail_futurlog_a_lire: 'Réponse de Futurlog à lire',
  // Lot B (store/suivi-reclamation.ts) : colis relu livré pendant une réclamation F1, position `equipe` de `suivi_reclamation_livre`.
  reclamation_colis_livre: 'Colis livré pendant une réclamation',
  // Lot V3a (store/constats-lus.ts) : constat lu dans un e-mail de Futurlog. Les deux premiers sont la trace d'un constat fait par le service (aucune exception) ; les autres,
  // un constat que le service n'a pas pu faire (la réponse de Futurlog reste à lire).
  constat_lu_renvoi_prepare: 'Futurlog reconnaît l\'erreur : renvoi préparé par le service',
  constat_lu_adresse_constatee: 'Futurlog a modifié l\'adresse : constat fait par le service',
  // L9, voie B (migration 0091, store/campagnes-reclamations.ts) : ancre d'une réclamation Futurlog ouverte par une campagne `message` (aucune exception).
  campagne_reclamation_ancree: 'Réclamation Futurlog ouverte par une campagne',
  constat_lu_position_coupee: 'Constat lu de Futurlog non appliqué : action coupée',
  constat_lu_deja_ouvert: 'Constat lu de Futurlog non appliqué : renvoi déjà ouvert ou traité',
  constat_lu_deja_constate: 'Constat lu de Futurlog non appliqué : constat déjà fait par une personne',
  constat_lu_sans_lignes: 'Constat lu de Futurlog non appliqué : articles de la fiche absents ou invalides',
  constat_lu_ticket_ferme: 'Constat lu de Futurlog non appliqué : réclamation déjà levée',
  constat_lu_sans_geste: 'Constat lu de Futurlog non appliqué : aucune fiche en attente',
  constat_lu_impossible: 'Constat lu de Futurlog non appliqué : réglage ou dossier illisible',
  // Lot V5 (jobs/actions.ts, preparer) : l'annulation ou le changement d'adresse demandé n'a pas pu être préparé ; la cliente n'a reçu aucune réponse.
  preparation_impossible_annulation: 'Annulation impossible à préparer : répondez à la cliente',
  preparation_impossible_adresse: 'Changement d’adresse impossible à préparer : répondez à la cliente',
  preparation_impossible_retour: 'Retour du colis impossible à préparer : répondez à la cliente',
  fiche_produit_endommage_impossible: 'Produit endommagé, remboursement impossible à préparer : répondez à la cliente',
  // Lot L4 (jobs/echeances.ts) : échéance d'une conversation passée sans réponse de la cliente, rendue à l'équipe.
  echeance_sans_reponse: 'Échéance passée sans réponse de la cliente',
  // Revue H13 (M8) : exceptions levées par l'exécuteur (« Action close » : rien n'est fait) des actions et du remboursement (jobs/actions.ts exceptionGeste, exceptionFiche), en mots d'équipe.
  // V4-MOTIFS-EQUIPE-RESTE : le reste des motifs de l'exécuteur (lib/motifs-executeur.ts) ; les libellés ci-dessus et ceux de MOTIFS_ACTIONS priment.
  ...Object.fromEntries(Object.entries(MOTIFS_EXECUTEUR_MOTS).filter(([k]) => !Object.hasOwn(MOTIFS, k)).map(([k, m]) => [k, m.admin])),
  ...MOTIFS_ACTIONS(),
};

// Motifs levés par l'exécuteur (jobs/actions.ts : `envoi_annule_*`, `geste_*`, `remboursement_*`), un par clé de MOTIFS_ECRITURE : le test de vocabulaire-equipe.spec.ts exige un mot d'équipe pour chacun.
export const MOTIFS_EXECUTEUR: readonly string[] = Object.keys(MOTIFS_ECRITURE);

// Motifs que le routeur n'émet plus, gardés pour les décisions déjà en base (hors du graphe, donc hors de MOTIFS). Lot 3 (2026-11-16) : la garde
// calendaire de T10 (15 jours) est remplacée par commande_en_preparation_en_retard (au plus 1 jour ouvré).
const MOTIFS_HISTORIQUES: Record<string, string> = {
  commande_en_preparation_trop_ancienne: 'Commande en préparation depuis trop longtemps',
  // Lot 6 (2026-11-16) : le produit défectueux a un flux (T16), le motif « sans traitement automatique » ne sort plus.
  intention_produit_defectueux_sans_flux: 'Produit défectueux, sans traitement automatique',
  // Réunion Brow.X du 2026-11-30 : Mondial Relay, DPD et la demande de remboursement suivent la procédure (T7), plus d'exception.
  livre_non_recu_mondial_relay: 'Livré non reçu par Mondial Relay (avant le 30 novembre)',
  attestation_dpd_incomplete: 'Livré non reçu : attestation DPD incomplète (avant le 30 novembre)',
  livre_non_recu_remboursement_demande: 'Livré non reçu : remboursement demandé (avant le 30 novembre)',
};

// Décisions écrites hors du routeur par jobs/passage.ts (exceptionHorsRouteur), absentes du graphe : libellé d'administration de chacune.
const MOTIFS_PASSAGE: Record<string, string> = {
  formulaire_non_conforme: 'Formulaire hors du contrat V1',
  lecture_impossible: 'Lecture en échec à plusieurs passages de suite',
  doublon_non_authentifie: 'Doublon d\'un expéditeur non authentifié',
};

// Libellé d'un motif, ou null hors des tables (le code s'affiche alors seul).
export const libelleMotif = (motif: string): string | null =>
  (Object.hasOwn(MOTIFS, motif) ? MOTIFS[motif]!
    : Object.hasOwn(MOTIFS_ECRITURE, motif) ? MOTIFS_ECRITURE[motif]!
      : Object.hasOwn(MOTIFS_HISTORIQUES, motif) ? MOTIFS_HISTORIQUES[motif]! : Object.hasOwn(MOTIFS_PASSAGE, motif) ? MOTIFS_PASSAGE[motif]! : motDeFamille(motif)?.admin ?? null);
export const libelleIntention = (i: string): string | null => (Object.hasOwn(LIBELLE_INTENTION, i) ? LIBELLE_INTENTION[i as Intention] : null);

// Libellé repris au milieu d'une phrase (« bloqué : modèle T2 », « B : hors SAV ») : seule l'initiale baisse, les codes et les noms
// propres gardent leurs capitales (toLowerCase donnerait « modèle t2 », « message brow.x »).
// Un nom propre en tête (Futurlog, Gmail, Shopify, Brow.X) garde sa majuscule (revue de l'intégration : « Je vous la laisse : Futurlog a répondu »).
const NOMS_PROPRES = /^(Futurlog|Gmail|Shopify|Brow\.X|MyFuturLog|Colis Privé)\b/;
export const minusculeInitiale = (t: string): string => (t === '' || NOMS_PROPRES.test(t) ? t : t[0]!.toLocaleLowerCase('fr-FR') + t.slice(1));

// Flux d'envoi (store/db.ts FLUX) : « Flux 1 », « Précision » ; une valeur inconnue garde son code.
// Flux du lot 1 (2026-11-16, store/db.ts FLUX_DU_CODE) : leur nom, jamais la clé à tiret bas.
const FLUX_NOMMES: Record<string, string> = {
  // Les quatre premiers flux nommés par ce qu'ils font (demande de Simon, 2026-12-15), mêmes mots que l'écran Preuves (motDuFlux).
  flux_1: 'Suivi de colis', flux_2: 'Rétractation', flux_3: 'Erreur de produit', flux_4: 'Livré non reçu',
  precision: 'Précision', question_produit: 'Question produit', produit_defectueux: 'Produit défectueux', partenariat: 'Partenariat',
  // Flux manquants (2026-11-23).
  livraison_avant_achat: 'Livraison avant achat', facture: 'Facture', professionnel: 'Professionnelle', formation: 'Formation', code_promo_fidelite: 'Code promo et fidélité', frais_retour: 'Frais de retour',
  // Argent, annulation et retour (2026-11-23).
  remboursement_annulation: 'Remboursement et annulation',
};
export const libelleFlux = (f: string): string => (Object.hasOwn(FLUX_NOMMES, f) ? FLUX_NOMMES[f]! : /^flux_\d+$/.test(f) ? f.replace('flux_', 'Flux ') : f);

// Réponse d'une décision : le modèle quand elle en porte un (« Modèle T1 »), sinon la route en clair.
export function libelleReponse(route: string, code: string | null): string {
  if (code !== null) return `Modèle ${code}`;
  return Object.hasOwn(LIBELLE_ROUTE, route) ? LIBELLE_ROUTE[route as Route] : route;
}

// --- Statuts par entité, avec leur famille (une seule table pour toute l'application) ---

export const STATUT_PASSAGE: Record<StatutPassage, Statut> = {
  reussi: { libelle: 'réussi', famille: 'etat-envoi' },
  echec: { libelle: 'en échec', famille: 'etat-echec' },
  en_cours: { libelle: 'en cours', famille: 'etat-attention' },
};

export const MODE_PASSAGE: Record<ModePassage, Statut> = {
  ombre: { libelle: 'ombre', famille: 'etat-ombre' },
  brouillon: { libelle: 'brouillon', famille: 'etat-brouillon' },
  envoi: { libelle: 'envoi', famille: 'etat-envoi' },
};
// Un passage lancé par l'application pour les seuls messages de l'équipe (`manuels_seulement`) garde le mode du service, « ombre » compris, alors qu'il les
// envoie vraiment : il se nomme « vos envois » (Brow.X, 2026-12-22 : « pourquoi mode ombre et pas mode envoi pour les passages ? »).
export const MODE_VOS_ENVOIS: Statut = { libelle: 'vos envois', famille: 'etat-envoi' };
export const modeDuPassage = (mode: ModePassage, comptes?: Record<string, unknown> | null): Statut => (comptes?.manuels_seulement ? MODE_VOS_ENVOIS : MODE_PASSAGE[mode]);

export const STATUT_ENVOI: Record<StatutEnvoi, Statut> = {
  planifie: { libelle: 'planifié', famille: 'etat-brouillon' },
  prevu: { libelle: 'en cours d\'envoi', famille: 'etat-brouillon' },
  envoye: { libelle: 'envoyé', famille: 'etat-envoi' },
  ambigu: { libelle: 'issue incertaine', famille: 'etat-attention' },
  echec: { libelle: 'refusé', famille: 'etat-echec' },
  annule: { libelle: 'annulé', famille: 'etat-clos' },
};

export const STATUT_BROUILLON: Record<StatutBrouillon, Statut> = {
  cree: { libelle: 'brouillon prêt', famille: 'etat-brouillon' },
  variable_manquante: { libelle: 'variable manquante', famille: 'etat-attention' },
  erreur: { libelle: 'en erreur', famille: 'etat-echec' },
  supprime: { libelle: 'supprimé', famille: 'etat-clos' },
  envoye: { libelle: 'envoyé', famille: 'etat-envoi' },
};

export const STATUT_TICKET: Record<StatutTicket, Statut> = {
  prevu: { libelle: 'en cours de création', famille: 'etat-brouillon' },
  cree: { libelle: 'créé', famille: 'etat-envoi' },
  ambigu: { libelle: 'issue incertaine', famille: 'etat-attention' },
  echec: { libelle: 'refusé', famille: 'etat-echec' },
  leve: { libelle: 'levé (plus une réclamation ouverte)', famille: 'etat-clos' }, // lot A2 : par l'administration ou par « Réclamation réglée » (détail en infobulle)
};

// Ticket Futurlog relevé au portail MyFuturLog (migration 0061) : statut normalisé (store/schema.ts STATUTS_TICKET_PORTAIL) et auteur du dernier message.
export const STATUT_TICKET_PORTAIL: Record<'en_cours' | 'attente_nous' | 'attente_futurlog' | 'resolu' | 'autre', Statut> = {
  en_cours: { libelle: 'en cours', famille: 'etat-brouillon' },
  attente_nous: { libelle: 'en attente de notre réponse', famille: 'etat-attention' },
  attente_futurlog: { libelle: 'en attente de Futurlog', famille: 'etat-brouillon' },
  resolu: { libelle: 'résolu', famille: 'etat-clos' },
  autre: { libelle: 'état non reconnu', famille: 'etat-ombre' },
};
export const AUTEUR_TICKET_PORTAIL: Record<'futurlog' | 'marchand', string> = { futurlog: 'Futurlog', marchand: 'nous' };

export const STATUT_ENVOI_MANUEL: Record<StatutEnvoiManuel, Statut> = {
  brouillon_prevu: { libelle: 'en préparation', famille: 'etat-brouillon' },
  planifie: { libelle: 'planifié', famille: 'etat-brouillon' },
  prevu: { libelle: 'en cours d\'envoi', famille: 'etat-brouillon' },
  envoye: { libelle: 'envoyé', famille: 'etat-envoi' },
  ambigu: { libelle: 'issue incertaine', famille: 'etat-attention' },
  echec: { libelle: 'refusé', famille: 'etat-echec' },
  annule: { libelle: 'annulé', famille: 'etat-clos' },
};

// État d'un dossier (état du fil) : qui le tient et ce qu'il attend.
export const ETAT_DOSSIER: Record<EtatDossier, Statut> = {
  NOUVEAU: { libelle: 'nouveau', famille: 'etat-ombre' },
  AUTO: { libelle: 'pris en charge auto', famille: 'etat-envoi' },
  HUMAIN: { libelle: 'pris par l\'équipe', famille: 'etat-brouillon' },
  VALIDE_HUMAIN: { libelle: 'validé par l\'équipe', famille: 'etat-brouillon' },
  EN_ATTENTE_NUMERO_COMMANDE: { libelle: 'n° de commande attendu', famille: 'etat-ombre' },
  EN_ATTENTE_PRECISION: { libelle: 'précision attendue', famille: 'etat-ombre' },
  JUSTIFICATIFS_DEMANDES: { libelle: 'justificatifs demandés', famille: 'etat-ombre' },
  ATTESTATION_ATTENDUE: { libelle: 'attestation attendue', famille: 'etat-ombre' },
  CLOS: { libelle: 'clos', famille: 'etat-clos' },
};

export const TYPE_ALERTE: Record<TypeAlerte, Statut> = {
  disjoncteur_ouvert: { libelle: 'Disjoncteur ouvert', famille: 'etat-echec' },
  disjoncteur_ouvert_manuel: { libelle: 'Disjoncteur ouvert à la main', famille: 'etat-echec' },
  disjoncteur_ferme: { libelle: 'Disjoncteur refermé', famille: 'etat-envoi' },
  passage_manquant: { libelle: 'Passage manquant', famille: 'etat-attention' },
  controle_en_echec: { libelle: 'Contrôle en échec', famille: 'etat-echec' },
  envoi_en_attente: { libelle: 'Envoi en attente', famille: 'etat-attention' },
  valeur_perimee: { libelle: 'Valeur proposée suspendue', famille: 'etat-attention' },
  portail_futurlog_en_echec: { libelle: 'Lecture des tickets Futurlog en échec', famille: 'etat-attention' },
};

// État d'expédition d'une commande Shopify (displayFulfillmentStatus, connectors/shopify.ts) : le code reste en infobulle ; un code inconnu
// garde son code (statut()).
export const EXPEDITION_SHOPIFY: Record<string, Statut> = {
  FULFILLED: { libelle: 'expédiée', famille: 'etat-envoi' },
  PARTIALLY_FULFILLED: { libelle: 'partielle', famille: 'etat-attention' },
  UNFULFILLED: { libelle: 'non expédiée', famille: 'etat-ombre' },
  IN_PROGRESS: { libelle: 'en préparation', famille: 'etat-brouillon' },
  PENDING_FULFILLMENT: { libelle: 'en attente d\'expédition', famille: 'etat-brouillon' },
  SCHEDULED: { libelle: 'programmée', famille: 'etat-brouillon' },
  OPEN: { libelle: 'ouverte', famille: 'etat-ombre' },
  ON_HOLD: { libelle: 'en attente', famille: 'etat-attention' },
  REQUEST_DECLINED: { libelle: 'demande refusée', famille: 'etat-echec' },
  RESTOCKED: { libelle: 'remise en stock', famille: 'etat-clos' },
};

// Campagnes SAV (lot L9) : type, statut, et issue d'une cible.
export const TYPE_CAMPAGNE: Record<TypeCampagne, string> = { message: 'Message de l\'équipe', relance: 'Relance de l\'analyse' };
export const STATUT_CAMPAGNE: Record<StatutCampagne, Statut> = {
  en_cours: { libelle: 'en cours', famille: 'etat-brouillon' },
  terminee: { libelle: 'terminée', famille: 'etat-envoi' },
};

// Ouvert ou clos (règle d'estClos), écrit à côté de l'état du fil.
export const OUVERTURE: Record<'ouvert' | 'clos', Statut> = {
  ouvert: { libelle: 'ouvert', famille: 'etat-envoi' },
  clos: { libelle: 'clos', famille: 'etat-clos' },
};

// Tables par entité, pour les composants qui reçoivent l'entité en paramètre (chronologie d'un dossier).
export const STATUTS = {
  passage: STATUT_PASSAGE, envoi: STATUT_ENVOI, brouillon: STATUT_BROUILLON, ticket: STATUT_TICKET, envoiManuel: STATUT_ENVOI_MANUEL,
  dossier: ETAT_DOSSIER, alerte: TYPE_ALERTE, campagne: STATUT_CAMPAGNE, expeditionShopify: EXPEDITION_SHOPIFY,
} as const;

// Sort du message d'une cible de campagne `message` (lot L12) : planifié, envoyé, annulé, échec, incertain.
const SUIVI_MESSAGE: Record<StatutEnvoiManuel, Statut> = {
  brouillon_prevu: { libelle: 'message en préparation', famille: 'etat-brouillon' },
  planifie: { libelle: 'message planifié', famille: 'etat-brouillon' },
  prevu: { libelle: 'message en cours d\'envoi', famille: 'etat-brouillon' },
  envoye: { libelle: 'message envoyé', famille: 'etat-envoi' },
  annule: { libelle: 'message annulé', famille: 'etat-clos' },
  echec: { libelle: 'message en échec', famille: 'etat-echec' },
  ambigu: { libelle: 'message d\'issue incertaine', famille: 'etat-attention' },
};

// Statut affiché d'une campagne : « terminée » seulement quand aucun de ses messages n'attend encore son envoi (lot L12 : la campagne `message`
// est close dès que chaque cible a son brouillon, ses messages partent ensuite au passage).
export function statutCampagneAffiche(statut: StatutCampagne, messagesEnAttente: number): Statut {
  if (statut === 'terminee' && messagesEnAttente > 0) return { libelle: `envois en attente (${messagesEnAttente})`, famille: 'etat-brouillon' };
  return STATUT_CAMPAGNE[statut];
}

// Issue d'une cible de campagne (store/schema.ts, campagnes_cibles.issue) : code court ouvert (`decide_<route>`, `refus_<code>`,
// `relance_refusee_<motif>`, `manuel_<statut>` pour un envoi manuel déjà né de la cible, lib/campagnes.ts). Les issues connues et les
// familles de préfixe ont un libellé ; le reste garde son code. Les issues `manuel_<statut>` suivent la table des envois manuels : une issue
// incertaine porte le même nom partout.
const ISSUES_CAMPAGNE: Record<string, Statut> = {
  en_cours: { libelle: 'en cours', famille: 'etat-brouillon' },
  planifie: { libelle: 'message planifié', famille: 'etat-brouillon' },
  // Balise sans valeur pour cette cliente (campagne `message`, lib/campagnes.ts) : la cible est refusée, rien n'est parti.
  refus_variable_restante: { libelle: 'refusé : information manquante', famille: 'etat-attention' },
  ...Object.fromEntries(Object.entries(STATUT_ENVOI_MANUEL).map(([code, s]) => [
    `manuel_${code}`, { libelle: code === 'ambigu' ? s.libelle : `message ${s.libelle}`, famille: s.famille },
  ])),
  // Lot L12 : sort du message d'une cible `message` (store/campagnes.ts, issueSuivie), lu dans sa ligne envois_manuels.
  ...Object.fromEntries(Object.entries(SUIVI_MESSAGE).map(([code, s]) => [`message_${code}`, s])),
};
// Réclamation Futurlog d'une cible de campagne `message` (L9, voie B, migration 0091 ; store/campagnes-reclamations.ts issueReclamation) : l'issue de
// l'intention, ou `ticket_<statut>` de sa ligne tickets une fois réservée. Mots de l'équipe : ni flux, ni fil, ni dossier, ni passage, ni ticket.
const ISSUES_RECLAMATION: Record<string, Statut> = {
  a_faire: { libelle: 'réclamation à ouvrir', famille: 'etat-brouillon' },
  sans_commande: { libelle: 'pas de réclamation : aucune commande', famille: 'etat-ombre' },
  deja_ouverte: { libelle: 'réclamation déjà ouverte', famille: 'etat-envoi' },
  simulee: { libelle: 'réclamation simulée (service en observation)', famille: 'etat-ombre' },
  commande_illisible: { libelle: 'pas de réclamation : commande illisible', famille: 'etat-attention' },
  commande_deja_traitee: { libelle: 'pas de réclamation : commande déjà traitée', famille: 'etat-ombre' },
  suivi_illisible: { libelle: 'pas de réclamation : suivi Futurlog illisible', famille: 'etat-attention' },
  etat_change: { libelle: 'pas de réclamation : le colis a bougé', famille: 'etat-ombre' },
  rendu_impossible: { libelle: 'pas de réclamation : texte incomplet', famille: 'etat-attention' },
  ticket_prevu: { libelle: 'réclamation en cours d\'ouverture', famille: 'etat-brouillon' },
  ticket_cree: { libelle: 'réclamation ouverte', famille: 'etat-envoi' },
  ticket_echec: { libelle: 'réclamation refusée par Futurlog', famille: 'etat-echec' },
  ticket_ambigu: { libelle: 'réclamation incertaine : à vérifier dans MyFuturLog', famille: 'etat-attention' },
};
export function issueReclamationCampagne(issue: string | null): Statut {
  if (issue === null) return ISSUES_RECLAMATION.a_faire!;
  return Object.hasOwn(ISSUES_RECLAMATION, issue) ? ISSUES_RECLAMATION[issue]! : { libelle: issue, famille: 'etat-ombre' }; // jamais un libellé deviné
}

export function issueCampagne(issue: string | null): Statut {
  if (issue === null || issue === 'a_traiter') return { libelle: 'à traiter', famille: 'etat-ombre' };
  if (Object.hasOwn(ISSUES_CAMPAGNE, issue)) return ISSUES_CAMPAGNE[issue]!;
  if (issue.startsWith('decide_')) {
    const route = issue.slice('decide_'.length);
    return { libelle: `décidé : ${minusculeInitiale(libelleReponse(route, null))}`, famille: route === 'exception' ? 'etat-attention' : 'etat-envoi' };
  }
  if (issue.startsWith('relance_refusee_')) return { libelle: 'relance refusée', famille: 'etat-attention' };
  if (issue.startsWith('refus_')) return { libelle: 'refusé', famille: 'etat-echec' };
  return { libelle: issue, famille: 'etat-ombre' };
}

// Statut connu de l'entité, ou le code brut en famille ombre (jamais un libellé deviné).
export function statut(entite: keyof typeof STATUTS, valeur: string): Statut {
  const table = STATUTS[entite] as Record<string, Statut>;
  return Object.hasOwn(table, valeur) ? table[valeur]! : { libelle: valeur, famille: 'etat-ombre' };
}

// Gestes « traiter une exception » et « acquitter une alerte » (lot L11) : message d'issue (code court de l'URL, listes fermées) et refus nommés
// (store/traitement.ts, CodeRefusTraitement). Jamais un texte recopié de l'URL.
export const ISSUE_TRAITEMENT: Record<string, { texte: string; famille: Famille }> = {
  'traitee=fait': { texte: 'Exception marquée traitée.', famille: 'etat-envoi' },
  'traitee=inchange': { texte: 'Déjà traitée : rien à changer.', famille: 'etat-attention' },
  'rouverte=fait': { texte: 'Exception rouverte : elle redevient à traiter.', famille: 'etat-envoi' },
  'rouverte=inchange': { texte: 'Aucune marque à retirer : rien à rouvrir.', famille: 'etat-attention' },
  'acquittee=fait': { texte: 'Alerte acquittée.', famille: 'etat-envoi' },
  'acquittee=inchange': { texte: 'Déjà acquittée : rien à changer.', famille: 'etat-attention' },
};
export const REFUS_TRAITEMENT: Record<string, string> = {
  id_invalide: 'Refusé : identifiant illisible.',
  pas_une_exception: 'Refusé : cette décision n\'est pas une exception à traiter.',
  alerte_inconnue: 'Refusé : alerte inconnue.',
  auteur_invalide: 'Refusé : adresse de session illisible.',
};

// --- Catégories de la File (lot L16, store/categories.ts) ---
// Étiquette de vue de chaque e-mail : libellé court et famille de marqueur. Une catégorie sans libellé garde son code (jamais un libellé deviné) ;
// lib/libelles.spec.ts vérifie que chaque catégorie de CATEGORIES_VUE en a un.
const LIBELLE_SAV: Record<string, string> = {
  flux_1: 'Suivi de colis', flux_2: 'Rétractation', flux_3: 'Erreur de produit', flux_4: 'Livré non reçu', precision: 'Précision demandée',
  question_produit: 'Question produit', produit_defectueux: 'Produit défectueux', partenariat: 'Partenariat',
  // Flux manquants (2026-11-23).
  livraison_avant_achat: 'Livraison avant achat', facture: 'Facture', professionnel: 'Professionnelle', formation: 'Formation', code_promo_fidelite: 'Code promo et fidélité', frais_retour: 'Frais de retour',
  // Argent, annulation et retour (2026-11-23).
  remboursement_annulation: 'Remboursement et annulation',
};
const CATEGORIES_FIXES: Record<string, Statut> = {
  spam: { libelle: 'Spam', famille: 'etat-clos' },
  automatique: { libelle: 'Automatique', famille: 'etat-clos' },
  pris_equipe: { libelle: 'Pris par l\'équipe', famille: 'etat-brouillon' },
  urgente: { libelle: 'Urgente', famille: 'etat-echec' },
  prospect: { libelle: 'Prospect ou démarchage', famille: 'etat-ombre' },
  sans_demande: { libelle: 'Sans demande', famille: 'etat-ombre' },
  exception: { libelle: 'Exception à traiter', famille: 'etat-attention' },
  sav_autre: { libelle: 'Autre demande SAV', famille: 'etat-envoi' },
  ecartes: { libelle: 'Écartés', famille: 'etat-clos' },
};
export function categorieAffichee(c: string): Statut {
  if (Object.hasOwn(CATEGORIES_FIXES, c)) return CATEGORIES_FIXES[c]!;
  if (c.startsWith('sav_')) {
    const flux = c.slice('sav_'.length);
    if (Object.hasOwn(LIBELLE_SAV, flux)) return { libelle: LIBELLE_SAV[flux]!, famille: 'etat-envoi' };
  }
  return { libelle: c, famille: 'etat-ombre' };
}

// Client : commandes Shopify trouvées pour l'expéditeur (« connu »), aucune (« sans commande », pas forcément un prospect), non lu.
export const LIBELLE_CLIENT: Record<'connu' | 'nouveau' | 'inconnu', string> = {
  connu: 'Client connu', nouveau: 'Sans commande', inconnu: 'Non vérifié',
};

// Exclusions du routeur (motif `exclusion_<x>`).
export const LIBELLE_EXCLUSION: Record<string, string> = {
  spam: 'Spam', reponse_automatique: 'Réponse automatique', rebond_autre: 'Rebond', no_reply: 'Adresse sans réponse', futurlog: 'Futurlog',
  notification: 'Notification', liste_diffusion: 'Liste de diffusion',
};

// Raisons d'un e-mail écarté avant le routeur (store/schema.ts, RAISONS_ECART).
export const LIBELLE_RAISON_ECART: Record<string, string> = {
  vide: 'Fil vide', propre_adresse: 'Notre adresse', rebond: 'Rebond', reponse_automatique: 'Réponse automatique',
};

// CRM business (lot L17) : segments de la liste des clients et segment RFM de Shopify (statistics.rfmGroup, énumération CustomerRfmGroup ;
// predictedSpendTier, énumération CustomerPredictedSpendTier ; documentation Admin GraphQL). Une valeur inconnue garde son code, jamais
// un libellé deviné.
export const LIBELLES_SEGMENT: Record<string, { titre: string; definition: string }> = {
  acheteurs: { titre: 'Acheteurs', definition: 'au moins une commande' },
  fideles: { titre: 'Fidèles', definition: '3 commandes ou plus, dont une dans les 12 derniers mois' },
  grands_comptes: { titre: 'Grands comptes', definition: 'montant dépensé au-dessus du seuil' },
  a_risque: { titre: 'À risque', definition: '2 commandes ou plus, aucune depuis 180 jours' },
  nouveaux: { titre: 'Nouveaux', definition: 'première commande il y a moins de 90 jours' },
  pros: { titre: 'Pros', definition: 'étiquette Shopify des professionnels' },
};
const RFM_SHOPIFY: Record<string, string> = {
  CHAMPIONS: 'champions', LOYAL: 'fidèles', ACTIVE: 'actifs', NEW: 'nouveaux', PROMISING: 'prometteurs', NEEDS_ATTENTION: 'à surveiller',
  AT_RISK: 'à risque', ALMOST_LOST: 'presque perdus', PREVIOUSLY_LOYAL: 'anciennement fidèles', DORMANT: 'endormis', PROSPECTS: 'prospects',
};
export const libelleRfm = (code: string): string => (Object.hasOwn(RFM_SHOPIFY, code) ? RFM_SHOPIFY[code]! : code);
const PALIER_SHOPIFY: Record<string, string> = { HIGH: 'dépense prévue élevée', MEDIUM: 'dépense prévue moyenne', LOW: 'dépense prévue faible' };
export const libellePalier = (code: string): string => (Object.hasOwn(PALIER_SHOPIFY, code) ? PALIER_SHOPIFY[code]! : code);

// Lot L15 (Simon, 2026-11-13) : formule de fin du message de l'équipe (dossier et campagne), préremplie et modifiable ; si l'équipe l'efface, rien
// n'est ajouté. Mêmes mots que les modèles de templates/ (apostrophe typographique, ✨ U+2728 sans U+FE0F depuis la décision G2 du 2026-11-16).
// Un message réduit à cette formule est refusé. Égale à core/proposition.ts SIGNATURE_CODE (vérifié par un test).
export const SIGNATURE_EQUIPE = 'Belle journée à vous,\nL\u2019équipe Brow.X Professionnel \u2728';
export const TEXTE_PREREMPLI = `\n\n${SIGNATURE_EQUIPE}`;

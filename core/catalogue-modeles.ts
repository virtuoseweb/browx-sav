// Généré depuis le catalogue H10 (h9/catalogue.json, version h9-h10-arbitrage-2026-11-17, hors dépôt) par un script hors dépôt, puis relu : NE PAS
// éditer à la main sans garder la concordance avec templates/ (core/catalogue-modeles.test.ts). Décisions H9, H10, H11 de Simon (docs/decisions-delegation.md).
// 71 modèles : T18 à T22 et T66 (au routeur), T14 (facture : présent, jamais émis par le routeur), F6 et F7 (tickets Futurlog) et T23 à T85 (nouveaux, dans
// l'ordre du registre). Chacun : nom pour l'équipe, famille, fichier de templates/, variables, valeurs à renseigner (H10, décrites en mots simples),
// conditions de fait (prose du registre, aucune traduite en prédicat ici : core/route/catalogue.ts les rattache), statut et manques du registre.
// Données seulement : aucun import, aucun fichier lu (le composant client de /modeles peut l'importer).

export type EmplacementValeur = 'texte' | 'condition' | 'piece_jointe' | 'reglage_partiel' | 'condition_partielle';
export type StatutRegistre = 'actif_ombre' | 'pret_valeur_a_renseigner' | 'inactif_reglage' | 'inactif_champ_non_lu' | 'inactif_connecteur' | 'feu_vert';
export type FamilleModele = 'livraison' | 'commande' | 'reclamation' | 'remboursement' | 'formation' | 'produits' | 'partenariat' | 'relances';
export const FAMILLES_MODELES: readonly FamilleModele[] = ['livraison', 'commande', 'reclamation', 'remboursement', 'formation', 'produits', 'partenariat', 'relances'];

export interface ValeurARenseigner {
  nom: string;
  description: string; // en langage simple, montrée à l'équipe
  emplacement: EmplacementValeur; // texte : un marqueur {A_RENSEIGNER:nom} du texte ; les autres : une donnée de condition, sans stockage aujourd'hui
}

export interface ModeleCatalogue {
  code: string; // code du dépôt (T, F) : celui de modeles_versions
  nomRegistre: string; // nom du registre H9 (data, jamais montré à l'équipe)
  nom: string; // nom pour l'équipe
  famille: FamilleModele;
  role: 'reponse' | 'question' | 'relance' | 'accuse' | 'ticket' | 'confirmation' | 'attente';
  fichier: string;
  variables: readonly string[];
  valeurs: readonly ValeurARenseigner[];
  conditionsDeFait: readonly string[];
  statut: StatutRegistre;
  manques: readonly string[];
  feuVertEquipe: boolean;
  etapeApres: string;
  attenteDe: string;
}

export const MODELES_CATALOGUE: readonly ModeleCatalogue[] = [
  {
    code: "T21", nomRegistre: "FAQ_BOUTIQUE", nom: "Boutique physique et retrait sur place", famille: "produits", role: "reponse", fichier: "client-boutique-physique.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["A et B lisent autre_sav ; lexique BOUTIQUE_PHYSIQUE et chaque mot dans le vocabulaire fermé du modèle", "Aucun n°, aucune famille, aucun signal, aucun sous-type ; aucun possessif de commande ou de colis", "Au plus un « ? » ; premier message du fil, expéditeur authentifié", "Ni familles.sante ni signal sante"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T20", nomRegistre: "INFO_DOUANE", nom: "Frais de douane hors Union européenne", famille: "livraison", role: "reponse", fichier: "client-info-douane.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["A et B lisent autre_sav ; mot de douane (douane, dédouan*, customs, aduana, dogana, Zoll) ET nom d’un pays de la liste pays_tiers_douane", "Aucun n°, aucune commande de l’expéditrice créée avant le message", "Aucun mot de paiement fait, de montant ou de plainte (payé, réglé, facturé, rembours*, montant, CHF, €, réclamation)", "Premier message du fil, expéditeur authentifié sans Reply-To différent, aucune famille ni signal, ni santé"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T22", nomRegistre: "ORIENTATION", nom: "Obtenir les produits : commander sur le site", famille: "produits", role: "reponse", fichier: "client-commande-sur-le-site.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["A et B lisent autre_sav ; verbe d’obtention ET objet produit ; vocabulaire fermé du modèle", "Aucun mot de formation, partenariat, collaboration, ambassadrice, contrat, tarif, remise, gros, revente, distribu*", "Aucun n° ; aucune commande de l’expéditrice créée avant le message ; aucune famille ni signal ni santé ; au plus un « ? » ; premier message, expéditeur authentifié"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T19", nomRegistre: "DELAI_LIVRAISON", nom: "Colis en acheminement : délai de livraison", famille: "livraison", role: "reponse", fichier: "client-delai-livraison.fr.md",
    variables: ["prenom", "numero_commande", "lien_suivi"],
    valeurs: [{ nom: "titres_livraison_express", description: "Les intitulés exacts des lignes d’expédition express dans Shopify (branche express seulement)", emplacement: "condition_partielle" }],
    conditionsDeFait: ["Tous les faits de T11 relus à l’envoi (états 40, 55 ou 60, mouvement récent, colis homogènes, identité, lien conforme)", "Mot de délai (DELAI_DEMANDE) et aucun mot d’express (EXPRESS)", "Aucune famille, aucun signal R8, aucun mot de remboursement", "Premier envoi du fil", "Envoi express (shippingLines.title dans titres_livraison_express, à lire) : seulement si l’expédition date d’au plus 2 jours ouvrés ; au-delà, équipe"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T23", nomRegistre: "COMMANDE_INTROUVABLE", nom: "Commande introuvable : demande du n°", famille: "commande", role: "question", fichier: "client-commande-introuvable.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Aucune commande Shopify à l’adresse de l’expéditrice", "Numéro cité absent (commandeParNom, sans borne de date) ou d’une autre identité ; rien n’en est révélé", "Aucune demande de précision ni de pièce déjà envoyée dans le fil (garde seconde_demande, C11)", "Une seule demande dans le message (message mixte : équipe)"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_numero", attenteDe: "cliente",
  },
  {
    code: "T24", nomRegistre: "RELANCE_PIECES", nom: "Rappel : documents attendus", famille: "relances", role: "relance", fichier: "client-relance-pieces.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Une question de notre part dans le fil (état d’attente attente_de = cliente) et aucune réponse reçue depuis, tous fils et dossiers du même demandeur confondus", "Échéance relance_delai_jours_ouvres atteinte, comptée en jours ouvrés (calendrier des fériés versionné)", "relances = 0 pour cette demande (une seule relance) ; aucun fil du dossier en HUMAIN ; conversation non gelée", "Question d’origine : T4, T7 ou T16"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "inchangee", attenteDe: "cliente",
  },
  {
    code: "T25", nomRegistre: "RELANCE_PHOTO", nom: "Rappel : photo attendue", famille: "relances", role: "relance", fichier: "client-relance-photo.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Une question de notre part dans le fil (état d’attente attente_de = cliente) et aucune réponse reçue depuis, tous fils et dossiers du même demandeur confondus", "Échéance relance_delai_jours_ouvres atteinte, comptée en jours ouvrés (calendrier des fériés versionné)", "relances = 0 pour cette demande (une seule relance) ; aucun fil du dossier en HUMAIN ; conversation non gelée", "Question d’origine : DEMANDE_CODE_BARRES ou DEMANDE_PHOTO_COLIS_RECU_PAR_ERREUR"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "inchangee", attenteDe: "cliente",
  },
  {
    code: "T26", nomRegistre: "RELANCE_VIDEO", nom: "Rappel : vidéo attendue", famille: "relances", role: "relance", fichier: "client-relance-video.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Une question de notre part dans le fil (état d’attente attente_de = cliente) et aucune réponse reçue depuis, tous fils et dossiers du même demandeur confondus", "Échéance relance_delai_jours_ouvres atteinte, comptée en jours ouvrés (calendrier des fériés versionné)", "relances = 0 pour cette demande (une seule relance) ; aucun fil du dossier en HUMAIN ; conversation non gelée", "Question d’origine : DEMANDE_VIDEO_DEFAUT"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "inchangee", attenteDe: "cliente",
  },
  {
    code: "T27", nomRegistre: "RELANCE_NUMERO_COMMANDE", nom: "Rappel : n° de commande attendu", famille: "relances", role: "relance", fichier: "client-relance-numero-commande.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Une question de notre part dans le fil (état d’attente attente_de = cliente) et aucune réponse reçue depuis, tous fils et dossiers du même demandeur confondus", "Échéance relance_delai_jours_ouvres atteinte, comptée en jours ouvrés (calendrier des fériés versionné)", "relances = 0 pour cette demande (une seule relance) ; aucun fil du dossier en HUMAIN ; conversation non gelée", "Question d’origine : T6 (e-mail A) ou COMMANDE_INTROUVABLE"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "inchangee", attenteDe: "cliente",
  },
  {
    code: "T28", nomRegistre: "PIECES_RECUES_TRANSMISSION", nom: "Documents reçus, réclamation transmise", famille: "reclamation", role: "accuse", fichier: "client-pieces-recues-transmission.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Pièces reçues conformes à la liste demandée (lecture des pièces : attestation signée, identité si demandée)", "Ticket F3 réellement ouvert par le code dans la même décision ; transporteur différent de Mondial Relay et de DPD", "Aucun accusé déjà envoyé pour ce dossier"],
    statut: "actif_ombre", manques: ["états d’attente produits par la tranche 3 (VALIDATION-FICHE-INATTEIGNABLE)"], feuVertEquipe: false, etapeApres: "reclamation_ouverte", attenteDe: "futurlog",
  },
  {
    code: "T29", nomRegistre: "DEMANDE_CODE_BARRES", nom: "Mauvais produit : photo du code-barres", famille: "reclamation", role: "question", fichier: "client-demande-code-barres.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Un message de la cliente porte une pièce jointe image (photo_produit) sans code-barres lisible", "Écart lignes commandées et lignes préparées (ecartParcelOrderLines) ou déclaration d’erreur de produit lue", "T4 non envoyé dans le fil ; aucune autre demande en cours", "Commande retrouvée, identité confirmée, livrée", "Aucun écart prouvé par les lignes (sinon ERREUR_PRODUIT_DEUX_ISSUES ou ARTICLE_MANQUANT_RENVOI)"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_pieces", attenteDe: "cliente",
  },
  {
    code: "T30", nomRegistre: "DEMANDE_PHOTO_COLIS_RECU_PAR_ERREUR", nom: "Colis reçu par erreur : photo", famille: "reclamation", role: "question", fichier: "client-demande-photo-colis-recu-par-erreur.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Commande retrouvée, identité confirmée, livrée (état 90)", "Le message déclare un colis reçu qui ne correspond pas à la commande (lexique à créer : mauvais colis, casier, locker)", "Aucune réclamation déjà ouverte ; aucune autre demande dans le fil", "Transporteur différent de Mondial Relay et de DPD"],
    statut: "actif_ombre", manques: ["lexique « colis reçu par erreur » à créer, mesuré en ombre"], feuVertEquipe: false, etapeApres: "attente_pieces", attenteDe: "cliente",
  },
  {
    code: "T31", nomRegistre: "DEMANDE_VIDEO_DEFAUT", nom: "Produit qui ne fonctionne pas : vidéo", famille: "reclamation", role: "question", fichier: "client-demande-video-defaut.fr.md",
    variables: ["prenom"],
    valeurs: [],
    // PRO-PARTENARIAT-1202 (décision 33 de Simon, 2026-12-02) : premier message d'un produit qui ne fonctionne pas avec retour, échange ou remboursement demandé.
    conditionsDeFait: ["Identité confirmée (commande retrouvée, voie 1), commande et colis livrés (état 90), rien de déjà remboursé ni retourné", "Premier message : un produit qui ne fonctionne pas (aucun dommage visible), retour, échange ou remboursement demandé, hors catégorie « Retour / Remboursement »", "Levée `defaut_decision` ouverte (réglage `moteur_levees`, ou rejeu du recours en ombre) ; choisi par le moteur", "Aucun signal de santé ni de menace (R8)"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_pieces", attenteDe: "cliente",
  },
  {
    code: "T32", nomRegistre: "MODIF_DEMANDE_INFO", nom: "Changement d’adresse : nouvelle adresse demandée", famille: "commande", role: "question", fichier: "client-modif-demande-info.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["État Futurlog 1 (reçue informatiquement) et Shopify UNFULFILLED, relus juste avant l’envoi", "Demande de changement d’adresse ou de point relais, sans adresse ni capture dans le message ; aucun signal R8, aucun remboursement ni retour", "Aucune demande déjà en cours dans le fil (C11)", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "États 25 et 30 : jamais cette question ; PR_INFO_NON_MODIFIABLE (Mondial Relay) ou T13"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_information", attenteDe: "cliente",
  },
  {
    code: "T33", nomRegistre: "LIVRAISON_ZONE_OUI", nom: "Livraison dans un pays : oui", famille: "livraison", role: "reponse", fichier: "client-livraison-zone-oui.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "zone_livree", description: "Le pays desservi, précédé de « en » ou « au », comme « en Belgique »", emplacement: "texte" }, { nom: "noms_reconnus_zone_livree", description: "Les noms du pays à reconnaître dans le message d’une cliente", emplacement: "condition" }],
    conditionsDeFait: ["Aucun numéro de commande cité ni commande en cours ; aucun mot de douane, d'express ni de remboursement", "Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond", "Le message demande seulement si ce pays est livré, nommé par un des noms renseignés ; prix ou délai demandés : équipe"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T34", nomRegistre: "ACCES_FORMATION", nom: "Accès à une formation achetée", famille: "formation", role: "reponse", fichier: "client-acces-formation.fr.md",
    variables: ["prenom", "nom_formation"],
    valeurs: [{ nom: "lien_formation", description: "Adresse https d’accès à la formation, la même pour toutes les acheteuses", emplacement: "texte" }, { nom: "produit_formation", description: "Le produit du catalogue Shopify qui correspond à cette formation", emplacement: "condition" }],
    conditionsDeFait: ["Commande trouvée à l'adresse de l'expéditrice (emailIdentique vrai), non annulée, sans remboursement", "Statut financier de la commande : payée (displayFinancialStatus lu depuis le lot D : PAID, PARTIALLY_REFUNDED ou REFUNDED ; illisible, la condition vaut faux)", "Le message parle de l'accès à une formation déjà achetée", "Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond", "Exactement une ligne de commande porte le produit renseigné dans produit_formation"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T35", nomRegistre: "CERTIFICAT_DIGITAL", nom: "Certificat numérique d’un kit", famille: "formation", role: "reponse", fichier: "client-certificat-digital.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "fichier_certificat", description: "Le PDF du certificat digital, le même pour toutes les acheteuses du kit", emplacement: "piece_jointe" }, { nom: "produit_kit_certificat", description: "Le produit du catalogue qui donne droit au certificat", emplacement: "condition" }],
    conditionsDeFait: ["Commande trouvée à l'adresse de l'expéditrice, non annulée, sans remboursement", "Statut financier de la commande : payée (displayFinancialStatus lu depuis le lot D : PAID, PARTIALLY_REFUNDED ou REFUNDED ; illisible, la condition vaut faux)", "Le message demande seulement le certificat (68/1 mêle un temps de pose : équipe)", "Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond", "Exactement une ligne de commande porte le produit renseigné dans produit_kit_certificat"],
    statut: "inactif_connecteur", manques: ["pièce jointe d’un modèle client autre que T4 et T7 à brancher"], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T36", nomRegistre: "FORMATION_COMMANDE_INTROUVABLE", nom: "Formation : commande introuvable", famille: "formation", role: "question", fichier: "client-formation-commande-introuvable.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Le message parle de l'accès à une formation achetée", "Aucune commande trouvée à l'adresse de l'expéditrice ni par un numéro cité", "Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond", "Fin d’attente : réglage fin_attente_sans_reponse (même règle que tout état d’attente)"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_numero", attenteDe: "cliente",
  },
  {
    code: "T37", nomRegistre: "ORIENTATION_FORMATION", nom: "Orientation vers un organisme de formation", famille: "formation", role: "reponse", fichier: "client-orientation-formation.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "organisme_formation", description: "Le nom de l’organisme de formation recommandé par l’équipe", emplacement: "texte" }, { nom: "lien_organisme_formation", description: "L’adresse https de cet organisme", emplacement: "texte" }],
    conditionsDeFait: ["Le message demande comment se former à une technique (et, le cas échéant, comment commander)", "Aucun numéro de commande, aucune formation achetée citée (sinon e-mail 15)", "Aucun mot de partenariat, de tarif professionnel ni de revente (sinon T18 ou équipe)", "Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T38", nomRegistre: "PRODUIT_INDISPONIBLE", nom: "Produit en rupture de stock", famille: "produits", role: "reponse", fichier: "client-produit-indisponible.fr.md",
    variables: ["prenom", "nom_produit"],
    valeurs: [],
    conditionsDeFait: ["Un seul produit du catalogue reconnu dans le message, statut actif", "Stock relu à l'envoi : toutes les variantes suivies (tracked vrai) et à zéro ou moins ; une variante non suivie envoie la demande à l'équipe", "Point à vérifier, non lu aujourd'hui : un produit à zéro mais encore vendable par sa règle de vente rendrait le texte faux", "Le produit n'est pas un kit dont un seul composant manque (32/8 : équipe)", "Réglage alerte_retour_stock_sur_fiche à oui", "Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond"],
    statut: "inactif_champ_non_lu", manques: ["catalogue non branché au routeur", "inventoryPolicy non lu"], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T39", nomRegistre: "FAQ_USAGE_VIDEO", nom: "Vidéo du protocole d’une gamme", famille: "produits", role: "reponse", fichier: "client-faq-usage-video.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "lien_video_protocole", description: "L’adresse https de la vidéo de protocole de cette gamme", emplacement: "texte" }, { nom: "gamme_video", description: "Les produits du catalogue que cette vidéo couvre", emplacement: "condition" }],
    conditionsDeFait: ["Question d'usage sans mot de défaut d'usage ni d'astuce de technique", "Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond", "Commande trouvée, identité confirmée, au moins un produit de la commande dans gamme_video, aucun produit d’une autre gamme vidéo"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T40", nomRegistre: "CONFORMITE", nom: "Conformité réglementaire d’une marque", famille: "produits", role: "reponse", fichier: "client-conformite.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "marque_conforme", description: "Le nom de la marque (sert aussi à reconnaître la demande)", emplacement: "texte" }, { nom: "nom_notification", description: "Le nom de la notification, tel qu’il figure sur le document", emplacement: "texte" }, { nom: "fichier_notification", description: "Le PDF de la notification, celui que l’équipe envoie déjà aux clientes", emplacement: "piece_jointe" }],
    conditionsDeFait: ["Le message demande seulement la conformité ou les normes, sans substance, ingrédient ni allergie", "Aucun dossier de défaut ouvert dans le fil", "Premier envoi du fil (aucune réponse déjà envoyée par l'équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d'allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond", "La marque renseignée est citée dans le message, aucune autre marque"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T41", nomRegistre: "REMBOURSEMENT_EFFECTUE", nom: "Remboursement effectué", famille: "remboursement", role: "confirmation", fichier: "client-remboursement-effectue.fr.md",
    variables: ["prenom", "objet_remboursement", "montant_rembourse"],
    valeurs: [],
    conditionsDeFait: ["Remboursement créé dans Shopify par le clic d’une personne, relu (order.refunds)", "Montant relu supérieur à 0 et au plus égal au total payé", "Aucune confirmation déjà envoyée pour ce remboursement", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "totalRefundedSet relu supérieur à la valeur gardée à la création de la fiche", "Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe"],
    statut: "feu_vert", manques: ["fiche de feu vert (application)"], feuVertEquipe: true, etapeApres: "close", attenteDe: "evenement",
  },
  {
    code: "T42", nomRegistre: "REMBOURSEMENT_AU_RETOUR", nom: "Remboursement au retour du colis", famille: "remboursement", role: "attente", fichier: "client-remboursement-au-retour.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Colis en retour vers l’entrepôt lu dans Futurlog", "Demande de remboursement lue, aucun remboursement ni renvoi déjà fait", "Montant de la fiche : total moins frais de port initiaux si le colis est passé par l’état 70 (non retiré), total payé sinon", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "Colis bloqué en route sans passage par l’état 70 et sans refus de la cliente (motif lu) ; refus de livraison : règle de rétractation (D13, D17) ; motif illisible : REMBOURSEMENT_DEMANDE_TRANSMISE", "Fiche créée dans la même transaction que l’envoi", "Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe"],
    statut: "inactif_champ_non_lu", manques: ["motif du retour illisible (bloqué, refusé, non retiré) : GetReturns absent, aucun historique d’états"], feuVertEquipe: true, etapeApres: "attente_retour_colis", attenteDe: "evenement",
  },
  {
    code: "T43", nomRegistre: "REMBOURSEMENT_DEMANDE_TRANSMISE", nom: "Demande de remboursement transmise", famille: "remboursement", role: "attente", fichier: "client-remboursement-demande-transmise.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Demande de remboursement lue, aucune règle de montant applicable", "Fiche « sans règle » créée", "Premier envoi du dossier sur ce sujet", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe", "Fiche « sans règle » créée dans la même transaction que l’envoi"],
    statut: "feu_vert", manques: ["fiche de feu vert (application)"], feuVertEquipe: true, etapeApres: "attente_feu_vert", attenteDe: "equipe",
  },
  {
    code: "T44", nomRegistre: "STATUT_REMBOURSEMENT_EFFECTUE", nom: "Où en est mon remboursement : déjà fait", famille: "remboursement", role: "reponse", fichier: "client-statut-remboursement-effectue.fr.md",
    variables: ["prenom", "numero_commande", "date_remboursement", "montant_rembourse"],
    valeurs: [],
    conditionsDeFait: ["Au moins un remboursement Shopify sur la commande", "Question de statut lue, aucune contestation du montant", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "Commande entièrement remboursée (totalRefundedSet égal au total payé) ; aucune fiche ouverte ; aucun retour annoncé non reçu ; sinon STATUT_RETOUR_NON_RECU ou équipe", "Aucune confirmation REMBOURSEMENT_EFFECTUE prévue ou partie depuis le message (exclusion des événements)"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T45", nomRegistre: "STATUT_RETOUR_NON_RECU", nom: "Où en est mon remboursement : retour pas encore reçu", famille: "remboursement", role: "reponse", fichier: "client-statut-retour-non-recu.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Retour annoncé dans GetReturns, pas encore « Retournée au stock »", "Aucun remboursement sur la commande", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "inactif_champ_non_lu", manques: ["GetReturns absent de connectors/"], feuVertEquipe: false, etapeApres: "attente_retour_colis", attenteDe: "evenement",
  },
  {
    code: "T46", nomRegistre: "COMMANDE_NON_TRANSMISE_GESTE", nom: "Commande non transmise, avec un bon d’achat", famille: "livraison", role: "reponse", fichier: "client-commande-non-transmise-geste.fr.md",
    variables: ["prenom", "numero_commande", "montant_geste", "code_promo"],
    valeurs: [],
    conditionsDeFait: ["Commande payée, non annulée ni remboursée, depuis au moins 6 jours calendaires", "Commande absente chez Futurlog par une lecture fiable (à outiller)", "Transmission relancée et relue (à outiller)", "Aucun code déjà créé pour cette commande", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "inactif_connecteur", manques: ["mêmes manques que COMMANDE_NON_TRANSMISE", "portée write_discounts (nouvelle version de l’app)"], feuVertEquipe: false, etapeApres: "attente_expedition", attenteDe: "evenement",
  },
  {
    code: "T47", nomRegistre: "RENVOI_COMMANDE_CREEE", nom: "Renvoi gratuit créé", famille: "reclamation", role: "confirmation", fichier: "client-renvoi-commande-creee.fr.md",
    variables: ["prenom", "numero_commande_renvoi", "articles_renvoyes"],
    valeurs: [],
    conditionsDeFait: ["Commande de renvoi créée et relue, liée à la commande d’origine", "Un des quatre faits de preuve vrai", "Stock disponible pour chaque ligne", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "Fait de preuve parmi : manque pur (lignes) ; qualification « erreur reconnue par Futurlog » ou « perte confirmée » posée par une personne (un clic) ; retour du produit erroné relu en stock", "Plafonds globaux renseignés et non atteints"],
    statut: "inactif_reglage", manques: ["geste_renvoi coupé par défaut (H13) : à confirmer ou automatique dans Réglages", "sans preuve_ordercreate_jeton, une personne crée le renvoi dans Shopify et donne son n°, relu avant l’envoi", "automatique : trois plafonds (renvois_max_par_jour, renvois_valeur_max_jour_centimes, renvois_max_par_demandeur_90_jours) relus à l’intention"], feuVertEquipe: false, etapeApres: "attente_expedition", attenteDe: "evenement",
  },
  {
    code: "T48", nomRegistre: "RENVOI_EXPEDIE", nom: "Renvoi gratuit expédié", famille: "reclamation", role: "reponse", fichier: "client-renvoi-expedie.fr.md",
    variables: ["prenom", "numero_commande_renvoi", "lien_suivi"],
    valeurs: [],
    conditionsDeFait: ["Commande de renvoi expédiée (état Futurlog 40 ou plus, suivi présent)", "Un seul envoi de ce modèle par commande de renvoi", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "inactif_reglage", manques: ["suit RENVOI_COMMANDE_CREEE (geste_renvoi coupé par défaut) ; lien de suivi du renvoi relu à l’envoi"], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune", // lot B (h12/auto-futurlog.md D-F10) : le renvoi parti règle la réclamation, rien n’est plus attendu
  },
  {
    code: "T49", nomRegistre: "PIECES_SANS_EMBALLAGE", nom: "Sans emballage : photo des produits reçus", famille: "reclamation", role: "question", fichier: "client-pieces-sans-emballage.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["T4 déjà envoyé dans le fil et la cliente répond", "Le message dit que le carton ou l’emballage a été jeté", "Aucune autre demande en cours"],
    statut: "actif_ombre", manques: ["jointure de l’attestation PDF à un modèle autre que T4"], feuVertEquipe: false, etapeApres: "attente_pieces", attenteDe: "cliente",
  },
  {
    code: "T50", nomRegistre: "DEMANDE_PHOTO_CARTON", nom: "Photo du carton demandée", famille: "reclamation", role: "question", fichier: "client-demande-photo-carton.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Réclamation d’articles manquants en cours, pièces reçues sans photo du carton", "Le message ne dit pas que le carton est jeté", "Aucune photo du carton déjà demandée dans le fil"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_pieces", attenteDe: "cliente",
  },
  {
    code: "T51", nomRegistre: "DOUANE_A_CHARGE_DESTINATAIRE", nom: "Frais de douane à la charge de la cliente", famille: "livraison", role: "reponse", fichier: "client-douane-a-charge-destinataire.fr.md",
    variables: ["prenom", "pays_livraison"],
    valeurs: [],
    conditionsDeFait: ["Commande livrée (état 90) hors UE", "Le message parle de frais de douane payés, sans autre demande", "Aucune réponse déjà envoyée sur la douane dans le fil", "Pays de livraison (countryCodeV2, lu depuis le lot D) présent dans pays_tiers_douane ; pays non listé : équipe", "Mention des conditions générales de vente : reprise de l’équipe (78/2), non vérifiée (CGV absentes du dépôt)"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T52", nomRegistre: "ARTICLE_MANQUANT_HORS_UE_DEUX_ISSUES", nom: "Article manquant hors Union européenne : renvoi ou remboursement", famille: "reclamation", role: "question", fichier: "client-article-manquant-hors-ue-deux-issues.fr.md",
    variables: ["prenom", "articles_manquants", "pays_livraison"],
    valeurs: [],
    conditionsDeFait: ["Écart prouvé (ParcelLines ou réponse Futurlog), sujet « Article manquant »", "Livraison hors UE", "douane_renvoi_prise_en_charge_eur vide", "Aucun renvoi ni remboursement déjà fait", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "Pays de livraison (countryCodeV2, lu depuis le lot D) présent dans pays_tiers_douane ; pays non listé : équipe", "Mention des conditions générales de vente : reprise de l’équipe (78/2), non vérifiée (CGV absentes du dépôt)"],
    statut: "inactif_champ_non_lu", manques: ["prix payé de chaque ligne lu en somme seulement (lecture des montants du lot D), pas ligne par ligne", "manque pur calculé sur les lignes"], feuVertEquipe: true, etapeApres: "attente_choix", attenteDe: "cliente",
  },
  {
    code: "T53", nomRegistre: "ANNULATION_REMBOURSEE", nom: "Annulation remboursée", famille: "commande", role: "confirmation", fichier: "client-annulation-remboursee.fr.md",
    variables: ["prenom", "numero_commande", "montant_rembourse"],
    valeurs: [],
    conditionsDeFait: ["Commande annulée dans Shopify et chez Futurlog (relu)", "Remboursement créé au clic et relu", "Aucune confirmation déjà envoyée", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "totalRefundedSet relu supérieur à la valeur gardée à la création de la fiche", "Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe", "Gardes de T13 rejouées (vocabulaire fermé, aucune négation ni condition, A = B)"],
    statut: "inactif_connecteur", manques: ["orderCancel codé, fermé tant que la preuve « annulation sans remboursement » du lot 0 manque", "jamais planifiée par l’exécuteur : montrée sur la fiche de remboursement née de l’annulation (suite H12-T53-PLANIFICATION)"], feuVertEquipe: true, etapeApres: "close", attenteDe: "evenement",
  },
  {
    code: "T54", nomRegistre: "ANNULATION_EN_COURS", nom: "Annulation demandée au logisticien", famille: "commande", role: "attente", fichier: "client-annulation-en-cours.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["État Futurlog 1, 25 ou 30, aucun colis « Colisé », Shopify non expédiée (revue de H13 : l’état 1 passe aussi par la demande F6, le texte ne dit plus « en cours de préparation »)", "Ticket d’annulation Futurlog créé dans la même décision", "Demande d’annulation de toute la commande, identité confirmée", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "Gardes de T13 rejouées : vocabulaire fermé, aucune négation ni tournure conditionnelle, A = B, aucune autre demande"],
    statut: "inactif_connecteur", manques: ["ticket F6 et orderCancel codés, clic fermé tant que la preuve « annulation sans remboursement » du lot 0 manque"], feuVertEquipe: true, etapeApres: "reclamation_ouverte", attenteDe: "futurlog",
  },
  {
    code: "T55", nomRegistre: "COLIS_RETOURNE_DEUX_ISSUES", nom: "Colis revenu : réexpédition ou remboursement", famille: "livraison", role: "question", fichier: "client-colis-retourne-deux-issues.fr.md",
    variables: ["prenom", "numero_commande", "tarif_reexpedition"],
    valeurs: [{ nom: "tarifs_hors_france", description: "Les tarifs de réexpédition ou de complément hors de France, par pays et mode", emplacement: "reglage_partiel" }],
    conditionsDeFait: ["Retour « Retournée au stock » lu pour cette commande", "Colis passé par l’état Futurlog 70 (disponible au point de retrait) avant son retour", "Aucun remboursement, aucune réexpédition déjà faits", "Aucun message de ce modèle déjà envoyé", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "Aucun PR_TARD, REMBOURSEMENT_AU_RETOUR ni fiche de remboursement déjà émis pour la commande (la promesse déjà faite l’emporte : total payé)", "Passage par l’état 70 lu dans l’historique des états (releves_futurlog, à créer) ; sans historique, condition fausse"],
    statut: "inactif_champ_non_lu", manques: ["GetReturns absent", "historique d’états (passage par 70) absent : store/etats-futurlog.ts garde le dernier état"], feuVertEquipe: true, etapeApres: "attente_choix", attenteDe: "cliente",
  },
  {
    code: "T56", nomRegistre: "REEXPEDITION_LIEN_PAIEMENT", nom: "Réexpédition : lien de paiement", famille: "livraison", role: "reponse", fichier: "client-reexpedition-lien-paiement.fr.md",
    variables: ["prenom", "numero_commande", "tarif_reexpedition"],
    valeurs: [],
    conditionsDeFait: ["Facture créée et envoyée par Shopify, montant relu égal au tarif", "Choix « réexpédition » cité par la cliente", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "inactif_connecteur", manques: ["portée write_draft_orders", "orderCreate"], feuVertEquipe: false, etapeApres: "attente_paiement", attenteDe: "evenement",
  },
  {
    code: "T57", nomRegistre: "MODIF_COMPLEMENT_FACTURE", nom: "Changement d’adresse : facture du complément", famille: "commande", role: "reponse", fichier: "client-modif-complement-facture.fr.md",
    variables: ["prenom", "montant_complement"],
    valeurs: [{ nom: "tarifs_hors_france", description: "Les tarifs de réexpédition ou de complément hors de France, par pays et mode", emplacement: "reglage_partiel" }],
    conditionsDeFait: ["Passage du point relais au domicile, adresse complète reçue", "État Futurlog toujours 1", "Facture créée, montant relu", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "inactif_connecteur", manques: ["portée write_draft_orders"], feuVertEquipe: true, etapeApres: "attente_paiement", attenteDe: "evenement",
  },
  {
    code: "T58", nomRegistre: "PR_MODIF_SUIVI", nom: "Changement de point relais confirmé", famille: "commande", role: "reponse", fichier: "client-pr-modif-suivi.fr.md",
    variables: ["prenom", "transporteur"],
    valeurs: [],
    conditionsDeFait: ["Modification confirmée par Futurlog (réponse au ticket) ou faite dans Shopify et relue", "Commande toujours avant remise au transporteur", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "inactif_connecteur", manques: ["confirmation Futurlog lue par une personne (« Futurlog a fait le changement ») ; transporteur inconnu avant l’expédition : texte non rendable (suite H12-T58-TRANSPORTEUR)"], feuVertEquipe: false, etapeApres: "attente_expedition", attenteDe: "evenement",
  },
  {
    code: "T59", nomRegistre: "PR_INFO_NON_MODIFIABLE", nom: "Point relais non modifiable", famille: "commande", role: "reponse", fichier: "client-pr-info-non-modifiable.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["État Futurlog 25 ou 30", "Livraison en point relais Mondial Relay", "Demande d’un autre point relais"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T60", nomRegistre: "PR_TARD", nom: "Point relais : trop tard pour changer", famille: "commande", role: "reponse", fichier: "client-pr-tard.fr.md",
    variables: ["prenom", "commandes_concernees", "retour_colis"],
    valeurs: [],
    conditionsDeFait: ["États Futurlog 40, 55 ou 60 pour chaque commande", "Livraison en point relais", "Aucun remboursement déjà fait", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "Fiche « remboursement intégral au retour » (total payé) créée dans la même transaction que l’envoi", "Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe", "Livraison en point relais lue dans Futurlog (transporteur Mondial Relay) ; autre transporteur : équipe"],
    statut: "feu_vert", manques: ["fiche de feu vert (application)"], feuVertEquipe: true, etapeApres: "attente_retour_colis", attenteDe: "evenement",
  },
  {
    code: "T61", nomRegistre: "ERREUR_PRODUIT_DEUX_ISSUES", nom: "Erreur de produit : garder ou renvoyer", famille: "reclamation", role: "question", fichier: "client-erreur-produit-deux-issues.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Erreur établie : écart ParcelLines ou accord de Futurlog sur le ticket F2", "Différence de prix strictement positive", "Aucun remboursement ni renvoi déjà fait", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "Substitution calculée sur les lignes (une ligne commandée en moins ET une ligne non commandée en plus), ou qualification « erreur reconnue par Futurlog »", "Question fermée « garder ou renvoyer » levée par H7 (choix entre deux issues) et H9"],
    statut: "inactif_champ_non_lu", manques: ["lineItems.discountedTotalSet lu en somme seulement (lot D) : différence de prix par ligne non calculée", "substitution calculée sur les lignes, pas sur le booléen ecartLignes"], feuVertEquipe: true, etapeApres: "attente_choix", attenteDe: "cliente",
  },
  {
    code: "T62", nomRegistre: "ERREUR_PRODUIT_BORDEREAU", nom: "Erreur de produit : bordereau de retour", famille: "reclamation", role: "reponse", fichier: "client-erreur-produit-bordereau.fr.md",
    variables: ["prenom", "lien_bordereau"],
    valeurs: [],
    conditionsDeFait: ["Choix « renvoyer » cité", "Retour attendu créé chez Futurlog et dans Shopify (returnCreate)", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "inactif_connecteur", manques: ["lien_bordereau : source inconnue", "returnCreate et CreateNewExpectedReturn non codés"], feuVertEquipe: false, etapeApres: "attente_retour_colis", attenteDe: "evenement",
  },
  {
    code: "T63", nomRegistre: "PRODUIT_ENDOMMAGE_REMBOURSE", nom: "Produit endommagé remboursé", famille: "reclamation", role: "confirmation", fichier: "client-produit-endommage-rembourse.fr.md",
    variables: ["prenom", "numero_commande", "montant_rembourse"],
    valeurs: [],
    conditionsDeFait: ["Commande livrée (état 90)", "Photo du dommage reçue et jointe à la fiche", "Remboursement créé au clic et relu", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "totalRefundedSet relu supérieur à la valeur gardée à la création de la fiche", "Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe"],
    statut: "feu_vert", manques: ["fiche de feu vert (application)"], feuVertEquipe: true, etapeApres: "close", attenteDe: "evenement",
  },
  {
    code: "T64", nomRegistre: "ARTICLE_MANQUANT_RENVOI", nom: "Article manquant renvoyé", famille: "reclamation", role: "confirmation", fichier: "client-article-manquant-renvoi.fr.md",
    variables: ["prenom", "articles_manquants"],
    valeurs: [],
    conditionsDeFait: ["Manque pur calculé sur les lignes : chaque code des colis est commandé et chaque quantité expédiée est au plus celle de la commande, au moins une ligne en moins", "Shopify FULFILLED, une seule expédition, R10 lue et fausse (GetOrderErrors sans erreur) ; tant que R10 n’est pas lue, action inactive", "Livraison dans l’Union européenne ; signalement au plus 2 jours ouvrés après la livraison", "Commande de renvoi créée par le service avant la réponse (un seul orderCreate, relu) ; aucun renvoi ni remboursement déjà fait sur ces lignes", "Plafonds globaux renseignés et non atteints (renvois_max_par_jour, renvois_valeur_max_jour_centimes, renvois_max_par_demandeur_90_jours)", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "inactif_reglage", manques: ["renvoi_sur_manque_lignes et manque_prouve_par_lignes coupés par défaut (administration seule, lot V2)", "geste_renvoi coupé par défaut (H13) et plafonds globaux vides", "date de livraison : Shopify deliveredAt quand il existe (UPS seulement, mesure du 2026-11-22), sinon la dernière vue de la commande avant sa première entrée en état livré (borne basse, observations_colis.etat_avant_vu_le) ; une commande livrée dès la première vue ou revenue à l'état livré n'a pas de date, T4 comme avant", "retard de Futurlog à passer une commande à 90 non mesuré (T64-LAG-FUTURLOG) : la borne basse n'est prudente que sans ce retard"], feuVertEquipe: false, etapeApres: "attente_expedition", attenteDe: "evenement",
  },
  {
    code: "T65", nomRegistre: "EXPRESS_FRAIS_REMBOURSES", nom: "Livraison express en retard : frais remboursés", famille: "livraison", role: "confirmation", fichier: "client-express-frais-rembourses.fr.md",
    variables: ["prenom", "montant_rembourse"],
    valeurs: [{ nom: "titres_livraison_express", description: "Les intitulés exacts des lignes d’expédition express dans Shopify", emplacement: "condition" }],
    conditionsDeFait: ["Demande de remboursement des frais de livraison lue", "Ligne d’expédition dans titres_livraison_express", "Délai de 2 jours ouvrés dépassé, calculé par le code", "Remboursement de la ligne créé au clic et relu", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "totalRefundedSet relu supérieur à la valeur gardée à la création de la fiche", "Une seule fiche de remboursement ouverte par commande ; une seconde demande sur la même commande va à l’équipe", "Règle remplie seulement si l’état Futurlog n’est pas 90 au-delà de 2 jours ouvrés après l’expédition ; sinon fiche « sans règle »"],
    statut: "inactif_champ_non_lu", manques: ["shippingLines.title lu par le connecteur depuis le lot D, pas encore porté jusqu’au moteur (SOURCE-TITRE-LIVRAISON)", "montant de la ligne d’expédition non lu par la fiche : la règle express_retard n’a jamais de montant (MONTANTS-PAR-LIGNE)"], feuVertEquipe: true, etapeApres: "close", attenteDe: "evenement",
  },
  {
    code: "T66", nomRegistre: "DELAI_RECLAMATION", nom: "Où en est ma réclamation", famille: "livraison", role: "accuse", fichier: "client-delai-reclamation.fr.md",
    variables: ["prenom", "numero_commande", "interlocuteurs"],
    valeurs: [],
    conditionsDeFait: ["ticket F1, F2 ou F3 au statut créé en base pour la commande ancrée du dossier", "aucun mail de fond de Futurlog lu depuis la création du ticket", "identité confirmée et commande ancrée", "A et B lisent une demande d’avancement ou de délai, sans demande nouvelle d’annulation, de renvoi ni de remboursement immédiat", "DELAI_RECLAMATION jamais envoyé dans ce dossier", "aucun signal santé, menace ni consigne d’IA", "fil non repris par l’équipe"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "reclamation_ouverte", attenteDe: "futurlog",
  },
  {
    code: "T67", nomRegistre: "COLIS_PERDU_CHOIX", nom: "Colis perdu : réexpédition ou remboursement", famille: "livraison", role: "question", fichier: "client-colis-perdu-choix.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["ticket F1 ou F3 en base pour la commande", "perte marquée dans la fiche par une personne de l’équipe (auteur et horodatage enregistrés)", "commande ni remboursée, ni remplacée, ni annulée (relu dans Shopify juste avant l’envoi)", "aucune question déjà en attente dans le dossier", "fil non repris par l’équipe", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "Branche « réexpédition » : renvoi_apres_perte vide par défaut, donc fiche à l’équipe ; renseigné : état Futurlog différent de 90 et aucun retour en stock, relus juste avant la création"],
    statut: "feu_vert", manques: ["qualification « perte confirmée » (un clic, application)"], feuVertEquipe: true, etapeApres: "attente_choix", attenteDe: "cliente",
  },
  {
    code: "T18", nomRegistre: "PARTENARIAT_ATTENTE", nom: "Partenariat : réponse d’attente", famille: "partenariat", role: "reponse", fichier: "client-partenariat-attente.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["A et B lisent un partenariat ou une collaboration (contenu, ambassadrice)", "aucun n° de commande, aucune demande de tarifs, d’achat en gros ni de distribution (sinon le sujet suivant)", "l’expéditeur ne vend rien à Brow.X (sinon démarchage)", "expéditeur authentifié", "premier message du fil", "programme_partenariat_complet vide"],
    statut: "actif_ombre", manques: ["lecture du partenariat dans un e-mail libre, mesurée en ombre"], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T68", nomRegistre: "PARTENARIAT_COMPLET", nom: "Partenariat : programme complet", famille: "partenariat", role: "reponse", fichier: "client-partenariat-complet.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Moteur (flux manquants, 2026-11-23) : aucun n° ni commande de l’expéditrice avant le message", "le message parle d’un partenariat, d’une collaboration ou d’ambassadrice, sans distribution ni revente", "premier message du fil, aucun signal, ni paiement ni plainte", "pratique observée de l’équipe : « programme complet » ; le routeur garde T18 tant que programme_partenariat_complet est vide"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T69", nomRegistre: "DISTRIBUTION_GAMMES", nom: "Distribution : gammes ouvertes", famille: "partenariat", role: "question", fichier: "client-distribution-gammes.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "gammes_distribution_ouvertes", description: "Les gammes ouvertes à la distribution, telles qu’elles se lisent après « Gammes disponibles : »", emplacement: "texte" }],
    conditionsDeFait: ["A et B lisent une demande de distribution ou de revente des produits Brow.X", "expéditeur authentifié", "premier message du fil, aucune question déjà en attente", "aucun n° de commande ni signal"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "attente_information", attenteDe: "cliente",
  },
  {
    code: "T70", nomRegistre: "DISTRIBUTION_INFOS", nom: "Distribution : informations sur l’activité", famille: "partenariat", role: "question", fichier: "client-distribution-infos.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["A et B lisent une demande de distribution ou de revente des produits Brow.X", "expéditeur authentifié", "premier message du fil, aucune question déjà en attente", "aucun n° de commande ni signal", "DISTRIBUTION_GAMMES incomplet (valeur à renseigner) ; renseignée, DISTRIBUTION_GAMMES la remplace"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_information", attenteDe: "cliente",
  },
  {
    code: "T71", nomRegistre: "PARTENARIAT_INFOS", nom: "Partenariat : informations demandées", famille: "partenariat", role: "question", fichier: "client-partenariat-infos.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["A et B lisent une demande de tarifs professionnels ou d’achat en gros par une structure qui forme ou exerce (centre de formation, institut), sans projet de revente", "expéditeur authentifié", "premier message du fil, aucune question déjà en attente", "aucun n° de commande ni signal"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_information", attenteDe: "cliente",
  },
  {
    code: "T14", nomRegistre: "FACTURE", nom: "Facture d’une commande", famille: "commande", role: "reponse", fichier: "client-facture.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Commande ancrée par la voie 1", "le message demande une facture sans correction (ni société, ni TVA, ni raison sociale ; sinon T92 ou T93)", "premier message du fil, aucun remboursement, aucun signal", "texte réécrit le 2026-11-23 (Simon) : la facture est disponible dans l’espace client, aucune pièce jointe"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T72", nomRegistre: "RELANCE_CHOIX", nom: "Rappel : choix attendu", famille: "relances", role: "relance", fichier: "client-relance-choix.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Question d’origine : ARTICLE_MANQUANT_HORS_UE_DEUX_ISSUES, COLIS_RETOURNE_DEUX_ISSUES, ERREUR_PRODUIT_DEUX_ISSUES ou COLIS_PERDU_CHOIX", "Aucune réponse de la cliente depuis, tous fils du demandeur confondus ; échéance relance_delai_jours_ouvres atteinte", "relances = 0 ; aucun fil du dossier en HUMAIN ; conversation non gelée"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "inchangee", attenteDe: "cliente",
  },
  {
    code: "T73", nomRegistre: "RECLAMATION_SANS_PHOTO", nom: "Réclamation sans photo : attestation et numéro de réclamation", famille: "reclamation", role: "question", fichier: "client-reclamation-sans-photo.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["DEMANDE_PHOTO_COLIS_RECU_PAR_ERREUR envoyée et la cliente répond sans pièce jointe ; A et B lisent l’absence de photo", "Transporteur différent de Mondial Relay et de DPD", "Aucune réclamation déjà ouverte ; aucune autre demande en cours", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_pieces", attenteDe: "cliente",
  },
  {
    code: "T74", nomRegistre: "DERNIERE_COMMANDE_LIVREE", nom: "Dernière commande livrée", famille: "livraison", role: "reponse", fichier: "client-derniere-commande-livree.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Aucun n° cité ; commande la plus récente de l’adresse : Shopify FULFILLED et Futurlog 90, créée il y a plus de 30 jours (par défaut)", "Aucune autre commande de l’adresse depuis", "Aucun mot de remboursement (veto existant), aucun signal, premier message", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T75", nomRegistre: "COMMANDE_NON_TRANSMISE", nom: "Commande non transmise au logisticien", famille: "livraison", role: "reponse", fichier: "client-commande-non-transmise.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Commande payée, non annulée ni remboursée, Shopify UNFULFILLED", "Commande absente chez Futurlog par une lecture fiable (à outiller)", "Transmission relancée et relue (à outiller)", "Version sans geste : geste_actif vide ou non", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "inactif_connecteur", manques: ["lecture fiable « commande absente chez Futurlog » (GetShipments ne lit pas une commande seule)", "relance de transmission à outiller"], feuVertEquipe: false, etapeApres: "attente_expedition", attenteDe: "evenement",
  },
  {
    code: "T76", nomRegistre: "LIVRAISON_ZONE_ET_ILES", nom: "Livraison dans un pays et ses îles", famille: "livraison", role: "reponse", fichier: "client-livraison-zone-et-iles.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "zone_principale", description: "Le pays ou la région desservie, précédé de « en » ou « au », comme « en Espagne »", emplacement: "texte" }, { nom: "nom_des_iles", description: "Le nom de l’archipel, tel qu’il se lit après « les îles »", emplacement: "texte" }, { nom: "tarif_livraison_zone", description: "Les frais de livraison vers la zone, en euros, comme « 14,99 € » (montant : vérifié par l’équipe avant tout usage)", emplacement: "texte" }, { nom: "tarif_livraison_iles", description: "Les frais de livraison vers les îles, en euros, comme « 25,00 € » (montant : vérifié par l’équipe avant tout usage)", emplacement: "texte" }, { nom: "noms_reconnus_zone_principale", description: "Les noms de la zone, en français et dans la langue du pays, à reconnaître dans le message d’une cliente", emplacement: "condition" }, { nom: "noms_reconnus_iles", description: "Les noms des îles et de leur région, à reconnaître dans le message d’une cliente", emplacement: "condition" }],
    conditionsDeFait: ["Le message cite la zone principale ou ses îles, reconnues par les seuls noms renseignés (aucun extracteur libre)", "Aucun n° de commande ni commande en cours de l’expéditrice (sinon flux de suivi, T11 ou T19)", "Aucun mot de douane (sinon T20), d’express ni de remboursement", "Montants en valeurs à renseigner (décision V-T76, 2026-11-19) : les 9,95 € et 14,90 € donnés par l’équipe le 2026-11-12 (21/2) ne figuraient plus dans la politique de livraison publique ; délai écrit tel que l’équipe l’a donné", "Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T77", nomRegistre: "COMPOSITION_KIT_DECOUVERTE", nom: "Contenu d’un kit découverte", famille: "produits", role: "reponse", fichier: "client-composition-kit-decouverte.fr.md",
    variables: ["prenom", "nom_kit"],
    valeurs: [{ nom: "produit_kit_decouverte", description: "Le kit découverte dans le catalogue Shopify", emplacement: "condition" }],
    conditionsDeFait: ["Le message nomme ce kit (titre reconnu par le code) et demande s’il contient des pads (vocabulaire fermé : pad, pads, coussinet)", "Question avant ou hors commande, sans signalement d’un article manquant", "Aucun mot d’ingrédient, d’allergie ni de santé", "Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T78", nomRegistre: "COMMANDE_CONFORME_LOT", nom: "Contenu d’un lot : commande conforme", famille: "produits", role: "reponse", fichier: "client-commande-conforme-lot.fr.md",
    variables: ["prenom", "numero_commande", "nom_lot"],
    valeurs: [{ nom: "produit_lot", description: "Le lot dans le catalogue Shopify (par exemple un « duo pack »)", emplacement: "condition" }, { nom: "contenu_lot", description: "Le contenu du lot, tel qu’il se lit après « contient »", emplacement: "texte" }],
    conditionsDeFait: ["Commande livrée (Futurlog 90), le produit renseigné dans produit_lot figure dans la commande", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe", "Lignes des colis identiques aux lignes commandées (aucun écart, ni manque ni substitution)", "A et B lisent une erreur de produit sur ce lot ; aucune photo de dommage, aucun mot de remboursement", "« comme indiqué sur la fiche descriptive » de 3/2 retiré : le code ne le vérifie pas", "Expéditeur authentifié, ni réponse automatique, ni rebond"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T79", nomRegistre: "CONSEIL_PADS_COURBURE", nom: "Conseil : pads pour une courbure marquée", famille: "produits", role: "reponse", fichier: "client-conseil-pads-courbure.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "effet_courbure", description: "Le nom de l’effet recherché, tel que les clientes l’écrivent (sert aussi à reconnaître la demande)", emplacement: "texte" }, { nom: "gamme_pads_coquillage", description: "Le nom de la gamme de pads en forme de coquillage", emplacement: "texte" }, { nom: "produit_pads_coquillage", description: "Le produit correspondant dans le catalogue", emplacement: "condition" }],
    conditionsDeFait: ["Le message demande un conseil de pads et nomme l’effet renseigné dans effet_courbure", "Aucune commande liée, aucune marque tierce citée, une seule question", "Produit renseigné actif au catalogue (relu à l’envoi)", "Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T80", nomRegistre: "CONSEIL_PADS_NATUREL", nom: "Conseil : pads pour un effet naturel", famille: "produits", role: "reponse", fichier: "client-conseil-pads-naturel.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "gamme_pads_naturel", description: "Le nom de la gamme de pads au rendu le plus naturel", emplacement: "texte" }, { nom: "lien_pads_naturel", description: "L’adresse https de sa fiche produit", emplacement: "texte" }, { nom: "produit_pads_naturel", description: "Le produit correspondant dans le catalogue", emplacement: "condition" }],
    conditionsDeFait: ["Le message demande des pads pour un rendu naturel ou discret (vocabulaire fermé : naturel, discret, doux, pas trop relevé)", "Aucune commande liée, aucune marque tierce citée, une seule question", "Produit renseigné actif au catalogue (relu à l’envoi)", "Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T81", nomRegistre: "CONSEIL_DIFFERENCE_TAILLES_PADS", nom: "Conseil : tailles des pads", famille: "produits", role: "reponse", fichier: "client-conseil-difference-tailles-pads.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "gamme_pads_tailles", description: "La gamme de pads concernée dans le catalogue", emplacement: "condition" }],
    conditionsDeFait: ["Le message demande la différence entre les tailles de pads de la gamme renseignée", "Aucune commande liée, aucune marque tierce citée, une seule question", "Produit renseigné actif au catalogue (relu à l’envoi)", "Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T82", nomRegistre: "USAGE_APPLICATION_STEPS_COREEN", nom: "Usage : étapes du rehaussement coréen", famille: "produits", role: "reponse", fichier: "client-usage-application-steps-coreen.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "produit_rehaussement_coreen", description: "Les produits du catalogue de la gamme rehaussement de cils coréen", emplacement: "condition" }],
    conditionsDeFait: ["Question sur l’endroit où appliquer les steps 1 et 2 (vocabulaire fermé : racine, pointe, longueur, tout le cil)", "Commande trouvée, identité confirmée, le produit renseigné figure dans la commande ET est nommé dans le message (danger : temps de pose d’un autre produit)", "Aucun mot de défaut d’usage, de réaction ni de santé", "Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond", "Au plus une réponse du service déjà envoyée dans le fil, et c’était FAQ_USAGE_VIDEO (cas 53/3)"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T83", nomRegistre: "USAGE_TEMPS_DE_POSE_BROW_LIFT", nom: "Usage : temps de pose du brow lift", famille: "produits", role: "reponse", fichier: "client-usage-temps-de-pose-brow-lift.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "produit_brow_lift", description: "Les produits brow lift du catalogue auxquels ces temps s’appliquent", emplacement: "condition" }],
    conditionsDeFait: ["Question sur le temps de pose du brow lift", "Commande trouvée, identité confirmée, le produit renseigné figure dans la commande ET est nommé dans le message (danger : temps de pose d’un autre produit)", "Aucun mot de défaut d’usage, de réaction ni de santé", "Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond", "Au plus une réponse du service déjà envoyée dans le fil, et c’était FAQ_USAGE_VIDEO (cas 53/3)"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T84", nomRegistre: "LIMITE_SUIVI_TECHNIQUE", nom: "Pas de suivi technique par e-mail", famille: "formation", role: "reponse", fichier: "client-limite-suivi-technique.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Le service a déjà envoyé dans ce fil un modèle de conseil ou d’usage (CONSEIL_*, FAQ_USAGE_VIDEO, USAGE_*), et la cliente pose une nouvelle question de technique (A et B d’accord)", "Aucune pièce jointe (16/3 : photo d’une tierce personne, équipe)", "Aucun mot de défaut, de réaction, de santé, de remboursement ni de commande", "Jamais envoyé dans ce dossier", "Expéditeur authentifié, ni réponse automatique, ni rebond"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T85", nomRegistre: "MARQUE_NON_DISTRIBUEE", nom: "Marque non distribuée", famille: "produits", role: "reponse", fichier: "client-marque-non-distribuee.fr.md",
    variables: ["prenom"],
    valeurs: [{ nom: "marque_non_distribuee", description: "Le nom de la marque que Brow.X ne vend pas (sert aussi à reconnaître la demande ; une réponse par marque)", emplacement: "texte" }],
    conditionsDeFait: ["La marque renseignée est citée dans le message, aucun produit du catalogue Brow.X n’est nommé", "Question sur la vente de ce produit, sans demande de distribution, de revente ni de tarif", "Premier envoi du fil (aucune réponse déjà envoyée par l’équipe ou le service)", "Un seul sujet dans le message ; aucun signal de santé, d’allergie, de défaut, de remboursement ni de réclamation", "Expéditeur authentifié, ni réponse automatique, ni rebond"],
    statut: "pret_valeur_a_renseigner", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "F6", nomRegistre: "TICKET_ANNULATION", nom: "Annulation d’une commande", famille: "commande", role: "ticket", fichier: "futurlog-ticket-annulation.md",
    variables: ["order_number"],
    valeurs: [],
    conditionsDeFait: ["État Futurlog 25 ou 30 sans colis, ou 1 quand CancelOrder est refusé (entrepôt MPO/MPM, capacites-sav.md:181)", "Gardes de T13 rejouées (vocabulaire fermé, aucune négation ni condition, A = B)", "Ticket ouvert par CreateSupportRequest, un seul par commande, LinkedEntities = la commande", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "actif_ombre", manques: ["ouvert seulement par une fiche « À confirmer », fermé tant que la preuve « annulation sans remboursement » du lot 0 manque"], feuVertEquipe: false, etapeApres: "reclamation_ouverte", attenteDe: "futurlog",
  },
  {
    code: "F7", nomRegistre: "TICKET_MODIFICATION_ADRESSE", nom: "Changement d’adresse de livraison", famille: "commande", role: "ticket", fichier: "futurlog-ticket-modification-adresse.md",
    variables: ["order_number", "adresse_livraison"],
    valeurs: [],
    conditionsDeFait: ["État Futurlog 1 relu juste avant le ticket", "Adresse mise à jour dans Shopify et relue (orderUpdate)", "Ticket ouvert par CreateSupportRequest, un seul par commande, LinkedEntities = la commande", "Identité par la voie 1 seule : même adresse que la commande, expéditeur authentifié, sans Reply-To différent (core/route.ts:1616-1618) ; en voie 2 ou 3, la demande va à l’équipe"],
    statut: "inactif_connecteur", manques: ["orderUpdate non codé : l’équipe change l’adresse dans Shopify puis confirme dans « À confirmer » ; premier ticket réel réservé à Simon"], feuVertEquipe: false, etapeApres: "reclamation_ouverte", attenteDe: "futurlog",
  },
  // F9-TICKET-RETOUR-1202 (2026-12-02, décision 28 de Simon) : demande de retour du colis d'une annulation trop tardive, ticket du geste « retour » (jobs/actions.ts).
  {
    code: "F9", nomRegistre: "TICKET_RETOUR", nom: "Demande de retour d’un colis parti", famille: "commande", role: "ticket", fichier: "futurlog-ticket-retour.md",
    variables: ["order_number"],
    valeurs: [],
    conditionsDeFait: ["Annulation trop tardive (T180 du routeur) : état Futurlog 30, 40, 55 ou 60 relu juste avant le ticket", "Aucun retour déjà annoncé chez Futurlog (relevé des retours), ni ouvert dans Shopify ; commande ni annulée ni remboursée", "Ticket ouvert par CreateSupportRequest, un seul par commande, LinkedEntities = la commande ; une issue inconnue n’est jamais rejouée", "Identité par la voie 1, 2 ou 3 du routeur (gardes de T180)"],
    statut: "actif_ombre", manques: ["ouvert seulement par une fiche « À confirmer » (position par défaut) ; premier ticket réel réservé à Simon"], feuVertEquipe: false, etapeApres: "attente_retour_colis", attenteDe: "evenement",
  },
  // --- Flux manquants, lot du 2026-11-23 (Simon) : T86, T91 à T96, T98 à T101 (T97, T87 à T90 non livrés : tasks/todo.md FLUX-MANQUANTS-RESTE). ---
  {
    code: "T86", nomRegistre: "GUIDE_NUMERIQUE", nom: "Guide d’utilisation numérique", famille: "produits", role: "reponse", fichier: "client-guide-numerique.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Commande ancrée par la voie 1, livrée (état 90, tous les colis)", "Le message parle du guide, du livret, de la notice ou du PDF (« article manquant » qui n’en est pas un)", "Premier message du fil, aucun signal, aucune famille, ni paiement ni plainte"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T91", nomRegistre: "LIVRAISON_FRAIS_DELAI", nom: "Avant achat : frais et délai de livraison", famille: "livraison", role: "reponse", fichier: "client-livraison-frais-delai.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Aucun n° ni commande de l’expéditrice avant le message (historique lu)", "Le message parle de livraison, de frais de port ou de délai, sans mot de douane", "Premier message du fil, aucun signal, aucune famille, ni paiement ni plainte"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T92", nomRegistre: "FACTURE_INFORMATIONS", nom: "Facture au nom d’une société : informations demandées", famille: "commande", role: "question", fichier: "client-facture-informations.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Commande ancrée par la voie 1", "Le message demande une facture au nom d’une société, avec TVA, raison sociale ou correction, sans n° de TVA écrit", "Premier message du fil, aucun remboursement, aucun signal"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_information", attenteDe: "cliente",
  },
  {
    code: "T93", nomRegistre: "FACTURE_A_REFAIRE", nom: "Facture à refaire : demande prise en compte", famille: "commande", role: "accuse", fichier: "client-facture-a-refaire.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Commande ancrée par la voie 1", "Le message demande une facture et porte un n° de TVA ou de SIRET (booléen lu, la valeur n’est jamais gardée)", "Premier message du fil, aucun remboursement, aucun signal", "Après l’envoi, la demande reste à l’équipe (exception d’attente) : elle refait la facture et la joint"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "equipe", attenteDe: "equipe",
  },
  {
    code: "T94", nomRegistre: "PROFESSIONNEL_PRIX_DU_SITE", nom: "Professionnelle : prix du site et commande en ligne", famille: "partenariat", role: "reponse", fichier: "client-professionnel-prix-du-site.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Aucun n° de commande", "Le message vient d’une professionnelle (salon, institut, esthéticienne, compte pro)", "Aucun mot de partenariat, de tarif, de remise, de gros, de revente ni de distribution (sinon T71, T69, T70 ou l’équipe)", "Premier message du fil, aucun signal, ni paiement ni plainte"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T95", nomRegistre: "PARTENARIAT_MESSAGE_TRANSMIS", nom: "Partenaire en place : message transmis", famille: "partenariat", role: "accuse", fichier: "client-partenariat-message-transmis.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Aucun n° de commande ; l’expéditrice a déjà commandé (cliente connue, historique lu)", "Le message parle d’un partenariat, d’une collaboration ou d’ambassadrice", "Premier message du fil, aucun signal, ni paiement ni plainte", "Après l’envoi, la demande reste à l’équipe (exception d’attente) : décisions de fond (commande offerte, contrat, code) à l’équipe seule"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "equipe", attenteDe: "equipe",
  },
  {
    code: "T96", nomRegistre: "FORMATION_PRODUITS_SEPARES", nom: "Formation : produits achetés séparément", famille: "formation", role: "reponse", fichier: "client-formation-produits-separes.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Aucun n° ni commande de l’expéditrice avant le message", "Le message parle de formation et demande si les produits sont fournis, inclus ou compris", "Aucun mot de partenariat ni de revente ; premier message, aucun signal"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T98", nomRegistre: "CODE_PROMO_REFUSE", nom: "Code promotionnel refusé", famille: "produits", role: "question", fichier: "client-code-promo-refuse.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Aucun n° de commande", "Le message parle d’un code promotionnel qui ne fonctionne pas, refusé ou expiré", "Aucun code n’est créé ni offert par le service (Simon, 2026-11-23) ; un geste d’excuse reste une proposition à l’équipe", "Premier message du fil, aucun signal, ni paiement ni plainte"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_information", attenteDe: "cliente",
  },
  {
    code: "T100", nomRegistre: "CODE_PROMO_DEMANDE", nom: "Demande d’un code de réduction", famille: "produits", role: "reponse", fichier: "client-code-promo-demande.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Aucun n° de commande", "Le message demande un code promotionnel ou de réduction, sans dire qu’un code est refusé", "Refus poli par défaut : aucun code créé sur demande (Simon, 2026-11-23)", "Premier message du fil, aucun signal, ni paiement ni plainte"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T99", nomRegistre: "FRAIS_RETOUR_PAR_ZONE", nom: "Frais de retour par zone", famille: "remboursement", role: "reponse", fichier: "client-frais-retour-par-zone.fr.md",
    variables: ["prenom", "lien_portail"],
    valeurs: [],
    conditionsDeFait: ["Aucun n° de commande ; aucune demande de retour posée (une demande de retour va à la rétractation, T3)", "Le message demande ce que coûte un retour", "Montants décidés le 2026-11-23 : France 5,99 €, Union européenne 7,99 €, hors Union européenne et outre-mer 25 € (outre-mer déduit de la page d’expédition, à confirmer par Brow.X)", "Premier message du fil, aucun signal, ni paiement ni plainte"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T101", nomRegistre: "APPEL_TELEPHONIQUE", nom: "Demande d’appel : réponse par e-mail", famille: "produits", role: "reponse", fichier: "client-appel-telephonique.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Aucun n° de commande", "Le message demande un appel, un rappel ou une visio (analyse de la boîte, point 14 : refusé, renvoi au guide, à la fiche, à la formation)", "Premier message du fil, aucun signal (une question de santé reste à l’équipe, exclusions dures), ni paiement ni plainte"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  // --- Argent, annulation et retour (ouvarg, Simon, 2026-11-23) : T110 à T116 (plage T110 à T119 réservée à ce lot). ---
  {
    code: "T110", nomRegistre: "RETOUR_DANS_LE_DELAI", nom: "Rétractation d’une commande livrée : modalités de retour", famille: "remboursement", role: "reponse", fichier: "client-retour-dans-le-delai.fr.md",
    variables: ["prenom", "numero_commande", "lien_portail"],
    valeurs: [],
    conditionsDeFait: ["Commande ancrée par la voie 1 seule (même adresse que la commande, expéditeur authentifié, sans Reply-To différent), relue, non annulée", "Demande de remboursement, d’avoir ou de geste écrite, ou rétractation ou annulation lue", "Commande livrée (état 90, tous les colis) au plus 14 jours avant le message : date Shopify, sinon borne basse de nos observations", "Aucun retour ni remboursement déjà fait ; aucun défaut, erreur de produit, non-réception ni sous-type lu", "Remboursement préparé pour un clic de l’équipe après réception et contrôle du retour, jamais par ce modèle"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T111", nomRegistre: "DEMANDE_ARGENT_TRANSMISE", nom: "Demande d’argent ou de retour transmise à l’équipe", famille: "remboursement", role: "accuse", fichier: "client-demande-argent-transmise.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Commande ancrée par la voie 1 seule (même adresse que la commande, expéditeur authentifié, sans Reply-To différent), relue, non annulée", "Demande de remboursement, d’avoir ou de geste écrite, ou rétractation, annulation ou suivi d’un retour lu", "Aucune règle des autres modèles de la famille ne répond (délai de rétractation inconnu ou dépassé, colis en route, geste demandé)", "Après l’envoi, la demande reste à l’équipe (réponse d’attente) ; une fiche de remboursement « sans règle » est préparée pour son clic"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "equipe", attenteDe: "equipe",
  },
  {
    code: "T112", nomRegistre: "ANNULATION_AVANT_EXPEDITION_RECUE", nom: "Annulation d’une commande pas encore partie : demande reçue", famille: "commande", role: "accuse", fichier: "client-annulation-avant-expedition-recue.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Commande ancrée par la voie 1 seule (même adresse que la commande, expéditeur authentifié, sans Reply-To différent), relue, non annulée", "Annulation ou rétractation lue, ou demande d’argent écrite", "État Futurlog 1, 25 ou 30 (tous les colis), aucune expédition Shopify", "Aucun retour ni remboursement déjà fait", "L’annulation est préparée « à confirmer » par l’équipe (geste d’annulation) ; une annulation ne rembourse jamais seule ; après l’envoi, la demande reste à l’équipe"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "equipe", attenteDe: "equipe",
  },
  {
    code: "T113", nomRegistre: "COMMANDE_EXPEDIEE_RETOUR_APRES_RECEPTION", nom: "Commande déjà partie : retour possible après réception", famille: "commande", role: "reponse", fichier: "client-commande-expediee-retour.fr.md",
    variables: ["prenom", "numero_commande", "lien_portail"],
    valeurs: [],
    conditionsDeFait: ["Commande ancrée par la voie 1 seule (même adresse que la commande, expéditeur authentifié, sans Reply-To différent), relue, non annulée", "Annulation ou rétractation lue, ou demande d’argent écrite", "Commande remise au transporteur, en route ou au point relais (40, 55, 60 ou 70, tous les colis), pas encore livrée", "Aucun retour ni remboursement déjà fait ; aucun défaut, erreur de produit, non-réception ni sous-type lu"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T114", nomRegistre: "REMBOURSEMENT_DEJA_EFFECTUE", nom: "Où en est mon remboursement : commande remboursée", famille: "remboursement", role: "reponse", fichier: "client-remboursement-deja-effectue.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Commande ancrée par la voie 1 seule (même adresse que la commande, expéditeur authentifié, sans Reply-To différent), relue, non annulée", "Suivi d’un retour ou d’un remboursement, rétractation, annulation, ou demande d’argent écrite", "Remboursement lu dans Shopify et statut financier « remboursée » (REFUNDED) : commande entièrement remboursée", "Aucune date ni aucun montant écrit ; délai bancaire indicatif de 5 à 10 jours ouvrés (page publique des retours)"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T115", nomRegistre: "RETOUR_ENREGISTRE_EN_ATTENTE", nom: "Retour enregistré : remboursement après contrôle", famille: "remboursement", role: "accuse", fichier: "client-retour-enregistre-en-attente.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Commande ancrée par la voie 1 seule (même adresse que la commande, expéditeur authentifié, sans Reply-To différent), relue, non annulée", "Suivi d’un retour, rétractation, ou demande d’argent écrite", "Retour enregistré dans Shopify, aucun remboursement encore (commande ni article)", "Après l’envoi, la demande reste à l’équipe (réponse d’attente) : elle rembourse après réception et contrôle"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "equipe", attenteDe: "equipe",
  },
  {
    code: "T116", nomRegistre: "NUMERO_DEMANDE_ARGENT", nom: "Demande d’argent ou de retour sans numéro : numéro demandé", famille: "remboursement", role: "question", fichier: "client-numero-demande-argent.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Aucun n° de commande dans le message", "Demande de remboursement, d’avoir ou de geste écrite, ou rétractation, annulation ou suivi d’un retour lu", "Expéditeur authentifié, sans Reply-To différent ; une seule question, ouverte"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_numero", attenteDe: "cliente",
  },
  // --- Signalements (Simon, 2026-11-24 : « On ne doit pas bloquer un montant cité, un paiement contesté ou une plainte ») : T140 à T143 (plage T140 à T149),
  // accusés fusionnés devant la réponse de fond (core/signalement.ts) ou choisis par le recours. Après l'envoi, la demande reste suivie par l'équipe. ---
  ...([
    ["T140", "ACCUSE_PLAINTE", "Plainte ou mécontentement : excuses et prise en charge", "client-accuse-plainte.fr.md", "Plainte ou mécontentement écrit (inadmissible, mécontente, arnaque, plainte…)", "reclamation"],
    ["T141", "ACCUSE_MENACE", "Menace (avis, avocat, association) : demande suivie par un responsable", "client-accuse-menace.fr.md", "Menace écrite : avis négatif, avocat, mise en demeure, association de consommateurs, signalement, tribunal, réseaux sociaux", "reclamation"],
    ["T142", "ACCUSE_PAIEMENT_CONTESTE", "Paiement contesté ou opposition bancaire : vérification", "client-accuse-paiement-conteste.fr.md", "Paiement contesté, opposition bancaire, rétrofacturation ou litige ouvert auprès de PayPal ou de la banque", "remboursement"],
    ["T143", "ACCUSE_MONTANT", "Montant cité ou double prélèvement : paiement vérifié", "client-accuse-montant.fr.md", "Montant écrit (€, euros, CHF) ou double prélèvement supposé (débitée deux fois, double paiement)", "remboursement"],
  ] as const).map(([code, nomRegistre, nom, fichier, signal, famille]): ModeleCatalogue => ({
    code, nomRegistre, nom, famille, role: "accuse", fichier, variables: ["prenom"], valeurs: [],
    conditionsDeFait: [signal, "Expéditeur authentifié, sans Reply-To différent ; aucune donnée de commande révélée", "Jamais deux fois dans un dossier ; aucune date promise, aucun montant, aucune faute reconnue, aucun code promo", "Santé, consigne, pièces et automates restent fermés avant (exclusions d’avant)"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "equipe", attenteDe: "equipe",
  })),
  // --- Questions produit (Simon, 2026-11-23 : « même si les réponses sont inventées […] on personnalisera plus tard ») : T120 à T128, réponses à la place de
  // l'attente T15 quand le sujet est lu (core/route/lexiques.ts SUJETS_PRODUIT). Plage T120 à T139 réservée à cette famille. ---
  ...([
    ["T120", "QUESTION_PROTOCOLE", "Question produit : mode d’emploi ou protocole", "client-question-protocole.fr.md", "Le message demande le mode d’emploi, le protocole ou les étapes d’utilisation d’un produit"],
    ["T121", "QUESTION_TEMPS_DE_POSE", "Question produit : temps de pose", "client-question-temps-de-pose.fr.md", "Le message demande un temps de pose (combien de temps laisser poser, durée de pose)"],
    ["T122", "QUESTION_RESULTAT_DECEVANT", "Question produit : résultat décevant ou échec de pose", "client-question-resultat-decevant.fr.md", "Le message décrit un résultat décevant ou une pose qui n’a pas tenu, sans défaut du produit, sans réaction ni santé"],
    ["T123", "QUESTION_CHOIX_GAMME", "Question produit : choix d’une gamme ou par quoi commencer", "client-question-choix-gamme.fr.md", "Le message demande quelle gamme ou quel kit choisir, par quoi commencer, ou la différence entre deux gammes"],
    ["T124", "QUESTION_COMPOSITION", "Question produit : composition ou ingrédients", "client-question-composition.fr.md", "Le message demande la composition, les ingrédients ou la formule d’un produit, sans allergie ni réaction (santé : l’équipe)"],
    ["T125", "QUESTION_COMPATIBILITE", "Question produit : compatibilité entre produits", "client-question-compatibilite.fr.md", "Le message demande si deux produits sont compatibles, peuvent être mélangés ou utilisés ensemble"],
    ["T126", "QUESTION_CONSERVATION", "Question produit : conservation après ouverture", "client-question-conservation.fr.md", "Le message demande comment conserver un produit, combien de temps après ouverture ou sa date de péremption"],
    ["T127", "QUESTION_DISPONIBILITE", "Question produit : disponibilité ou retour en stock", "client-question-disponibilite.fr.md", "Le message demande si un produit est disponible, en rupture ou quand il revient en stock (aucune date donnée)"],
    ["T128", "QUESTION_FORMATION", "Question produit : formation nécessaire ou proposée", "client-question-formation-academie.fr.md", "Le message parle d’une formation (nécessaire, proposée, en ligne, certificat), sans mot de partenariat ni de revente"],
  ] as const).map(([code, nomRegistre, nom, fichier, sujet]): ModeleCatalogue => ({
    code, nomRegistre, nom, famille: "produits", role: "reponse", fichier, variables: ["prenom"], valeurs: [],
    conditionsDeFait: ["Aucun n° de commande", sujet, "Premier message du fil, aucun signal, aucune famille (santé, allergie, défaut : l’équipe), ni paiement ni plainte", "Un marqueur « à personnaliser » porte ce qui dépend du produit : jamais envoyé en réel tant qu’il reste"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  })),
  // --- SUIVI-LIVRE-1126 (2026-11-26) : T150, code du routeur (core/route/types.ts MODELES), hors CODES_NOUVEAUX comme T18 à T22 et T66. Plage T150 à
  // T159 : premier lot après T140 à T149 (signalements) ; T87 à T90 et T97 restent réservés (tasks/todo.md), T117 à T139 aussi (ouvarg, questions produit). ---
  {
    code: "T150", nomRegistre: "COLIS_INDIQUE_LIVRE", nom: "Colis indiqué livré : lien de suivi pour vérifier", famille: "livraison", role: "reponse", fichier: "client-colis-indique-livre.fr.md",
    variables: ["prenom", "numero_commande", "lien_suivi"],
    valeurs: [],
    conditionsDeFait: ["A et B lisent suivi_colis (point relais et livré non reçu : inchangés) ; commande et tous les colis à l’état 90 (livrés) dans Futurlog", "Identité par la voie 1, 2 ou 3 (comme T12) ; lien de suivi conforme (core/route/lien-suivi.ts)", "Ni remboursement, ni retour, ni article remboursé ; aucun mot de non-réception, d’argent, de signalement ni d’urgence ; chaque mot dans le vocabulaire fermé de T150 (aucune négation, aucune réception)", "Aucune date, aucun délai, aucune promesse ; route du jour : exception (ombre seule)"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  // --- NEGO-1201 (2026-12-01, décisions 17 et 25 de Simon) : T160 à T165, codes du routeur (core/route/types.ts MODELES), hors CODES_NOUVEAUX comme T150. Négociation
  // commerciale, pratique de l'équipe relevée sur 39 fils. Plage T160 à T169 : lot suivant T150 à T159. Ombre seule (MODELES_OMBRE_SEULE). ---
  ...([
    ["T160", "AMBASSADRICE_PROGRAMME_COMPLET", "Ambassadrice ou collaboration : programme complet", "client-ambassadrice-programme-complet.fr.md", "reponse", "Le message propose une collaboration, un partenariat de contenu, l’influence ou le programme d’ambassadrices, sans distribution, revente, tarif professionnel ni formation", "close", "aucune"],
    ["T161", "REVENDEUR_PRIX_PROFESSIONNELS", "Revendeur ou achat en gros : prix déjà professionnels", "client-revendeur-prix-professionnels.fr.md", "question", "Le message demande un tarif professionnel, un prix de gros, la revente, la distribution ou le dropshipping, sans formation : aucun seuil ni pourcentage cité", "attente_information", "cliente"],
    ["T162", "CODE_PREMIERE_COMMANDE", "Code de première commande : newsletter", "client-code-premiere-commande.fr.md", "reponse", "Le message demande un code de réduction, une remise ou un code de bienvenue (un code refusé au panier garde T98) : réduction par l’inscription à la newsletter, usage unique", "close", "aucune"],
    ["T163", "GESTE_COMMERCIAL_REFUSE", "Geste commercial sans litige : refus poli", "client-geste-commercial-refuse.fr.md", "reponse", "Le message demande un geste commercial sans litige, plainte ni faute du transporteur (litige : l’équipe, décision 18) : renvoi aux conditions de la page retours et échanges", "close", "aucune"],
    ["T164", "FORMATEUR_TROIS_QUESTIONS", "Formateur ou centre de formation : trois questions", "client-formateur-trois-questions.fr.md", "question", "Le message vient d’un formateur ou d’un centre de formation qui demande un tarif professionnel ou un achat en gros, sans avoir fourni programme, nombre d’élèves et marques (fournis : l’équipe)", "attente_information", "cliente"],
    ["T165", "NEGOCIATION_POSITION_INCHANGEE", "Négociation commerciale : réponse de suite, position inchangée", "client-negociation-position-inchangee.fr.md", "reponse", "La cliente relance une demande commerciale déjà traitée par T160, T161, T162 ou T163 : rappel poli de la même position, une seule fois par dossier", "close", "aucune"],
  ] as const).map(([code, nomRegistre, nom, fichier, role, sujet, etapeApres, attenteDe]): ModeleCatalogue => ({
    code, nomRegistre, nom, famille: "partenariat", role, fichier, variables: ["prenom"], valeurs: [],
    conditionsDeFait: [sujet, "Expéditeur authentifié, sans Reply-To différent ; aucun n° de commande, aucun signal, aucun litige ni menace lus, aucune pièce jointe", "Premier message du fil ou nouvelle demande d’une suite ; jamais deux fois le même modèle dans un dossier ; fil non repris par l’équipe", "Aucune donnée de commande révélée, aucune date, aucun seuil, aucune promesse"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres, attenteDe,
  })),
  // --- FACTURE-1201 (2026-12-01, décision n° 20 de Simon) : T170, code du routeur (core/route/types.ts MODELES), hors CODES_NOUVEAUX comme T150. Plage T170 à T179 : facture.
  // Ombre seule (MODELES_OMBRE_SEULE) : la réponse ne part que du geste « n° de TVA », après l'écriture réussie de l'attribut `vat_number` (orderUpdate). ---
  {
    code: "T170", nomRegistre: "FACTURE_TVA_AJOUTEE", nom: "Facture : n° de TVA ajouté à la commande", famille: "commande", role: "reponse", fichier: "client-facture-tva-ajoutee.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Commande ancrée par la voie 1, expéditeur authentifié, commande non annulée", "Le message demande seulement d’ajouter un n° de TVA intracommunautaire (vocabulaire fermé), un seul n° de forme valide (clé française contrôlée) ; un SIRET, un SIREN, deux n°, une adresse ou une raison sociale : l’équipe", "Premier message du fil, ou réponse à la demande d’informations T92", "Aucun `vat_number` différent déjà dans la commande ; la réponse part seulement après l’écriture réussie du geste « n° de TVA » (orderUpdate, un seul appel relu)", "Le n° de TVA n’est jamais répété dans la réponse ni gardé en base ; route du jour : exception (ombre seule)"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  // --- MODELES-MANQUANTS-1202 (2026-12-02, décisions 28 à 30 de Simon) : T180 à T182, codes du routeur (core/route/types.ts MODELES), hors CODES_NOUVEAUX comme
  // T150. Plage T180 à T189. Ombre seule (MODELES_OMBRE_SEULE). F9 (ticket de retour) : code nouveau depuis F9-TICKET-RETOUR-1202 (plus haut, après F7). ---
  {
    code: "T180", nomRegistre: "ANNULATION_TROP_TARD_RETOUR", nom: "Annulation trop tardive : retour demandé, remboursement à réception", famille: "commande", role: "attente", fichier: "client-annulation-trop-tard-retour.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["A et B lisent annulation ; mêmes gardes que T13 (colisée depuis au plus 1 jour ouvré, ou en route avec un mouvement récent daté, tous les colis dans ces états, vocabulaire fermé)", "Identité par la voie 1, 2 ou 3 ; ni remboursement ni retour déjà faits ; aucune demande d’argent écrite", "Une modification garde T13 ; le remboursement reste le geste de l’équipe au retour du colis (décision 28)"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_retour_colis", attenteDe: "evenement",
  },
  {
    code: "T181", nomRegistre: "COLIS_NON_RETIRE_REEXPEDITION", nom: "Colis non retiré revenu : réexpédition au choix", famille: "livraison", role: "question", fichier: "client-colis-non-retire-reexpedition.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Retour Futurlog annoncé pour la commande (GetReturns, retours_futurlog, lu par le passage)", "Le message dit un colis non retiré ou renvoyé à l’expéditeur (lexique fermé) ; A et B lisent suivi, point relais ou non-réception ; premier message", "Identité par la voie 1, 2 ou 3 ; ni remboursement, ni retour Shopify, ni article remboursé ; aucune demande d’argent écrite, aucun signalement", "Tarifs 5,99 € (point relais) et 7,99 € (domicile) de la page publique des retours, à vérifier (décision 29) ; le choix de la cliente et la facture de réacheminement vont à l’équipe"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_choix", attenteDe: "cliente",
  },
  {
    code: "T182", nomRegistre: "ERREUR_ENSEIGNE", nom: "Numéro d’une autre enseigne", famille: "commande", role: "reponse", fichier: "client-erreur-enseigne.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Une référence de commande d’une autre forme qu’un n° Brow.X, écrite après une ancre de commande ; aucun n° Brow.X lu ni connu en base", "Historique Shopify de l’expéditrice lu et vide ; premier message ; expéditeur authentifié, sans Reply-To différent", "Aucun mot « brow », aucun signalement ni urgence ; aucune donnée de commande révélée"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  // --- ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02, décision 47 de Simon) : T183, code du routeur, ombre seule (MODELES_OMBRE_SEULE). ---
  {
    code: "T183", nomRegistre: "ARTICLE_MANQUANT_SANS_NUMERO", nom: "Article manquant sans numéro : numéro, pièces et attestations", famille: "reclamation", role: "question", fichier: "client-article-manquant-sans-numero.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["A et B lisent erreur de préparation avec un sous-type d’article manquant ; aucun n° de commande écrit, connu en base ni non ancré (aucune commande retenue par l’adresse e-mail)", "Mêmes gardes que la demande de précision T9 : premier message, expéditeur authentifié sans Reply-To différent, ni santé, ni argent, ni urgence, vocabulaire fermé", "Remplace T9 `numero_commande` puis T4 : un seul message qui demande le n°, les photos et les deux attestations"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "attente_numero", attenteDe: "cliente",
  },
  // --- SUIVI-SANS-LIEN-1202 (2026-12-02, complément de la décision 49 de Simon, lecture de l'assistant) : T184 à T187, codes du routeur, ombre seule (MODELES_OMBRE_SEULE). ---
  {
    code: "T184", nomRegistre: "COLIS_EN_ACHEMINEMENT_SANS_LIEN", nom: "Colis en cours d’acheminement : sans lien de suivi", famille: "livraison", role: "reponse", fichier: "client-colis-en-acheminement-sans-lien.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Mêmes conditions que T11 (état 40, 55 ou 60 à mouvement récent, tous les colis dans ce groupe, identité par la voie 1, 2 ou 3, aucun mot d’argent, aucun mot de délai)", "Futurlog ne donne aucun lien de suivi, ou un lien non conforme (core/route/lien-suivi.ts)", "Aucun suivi lu chez le transporteur, ou un suivi lu en route ; nom du transporteur et n° de suivi du colis cités seulement quand Futurlog les donne ; aucune date"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T185", nomRegistre: "COLIS_POINT_RELAIS_SANS_LIEN", nom: "Colis disponible au point relais : sans lien de suivi", famille: "livraison", role: "reponse", fichier: "client-colis-point-relais-sans-lien.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Mêmes conditions que T12 (état 70, tous les colis à 70, identité par la voie 1, 2 ou 3, aucun mot d’argent, aucun retrait en difficulté)", "Futurlog ne donne aucun lien de suivi, ou un lien non conforme (core/route/lien-suivi.ts)", "Aucun suivi lu chez le transporteur, ou un suivi lu au point relais ; nom du transporteur et n° de suivi du colis cités seulement quand Futurlog les donne ; aucune date"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T186", nomRegistre: "COLIS_INDIQUE_LIVRE_SANS_LIEN", nom: "Colis indiqué livré : sans lien de suivi", famille: "livraison", role: "reponse", fichier: "client-colis-indique-livre-sans-lien.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Mêmes conditions que T150 hors le lien (suivi_colis, commande et tous les colis à l’état 90, identité par la voie 1, 2 ou 3, ni remboursement ni retour, aucun mot de non-réception, d’argent ni de signalement, vocabulaire fermé de T150)", "Futurlog ne donne aucun lien de suivi, ou un lien non conforme (core/route/lien-suivi.ts)", "Aucun suivi lu chez le transporteur, ou un suivi lu « livré » ; le texte dit que le transporteur indique la livraison, sans l’affirmer comme prouvée ; aucune date"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T187", nomRegistre: "COLIS_PRIS_EN_CHARGE", nom: "Colis pris en charge par le transporteur : sans mouvement ni date", famille: "livraison", role: "reponse", fichier: "client-colis-pris-en-charge.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Suivi de colis, état 40, 55 ou 60 sans historique de mouvement exploitable (historique absent, mouvement ni récent ni prouvé immobile) ; tous les colis dans ce groupe ; identité par la voie 1, 2 ou 3", "Aucun mot d’argent ni de délai ; aucun suivi lu qui dise autre chose que « en route » ; la règle « colis immobile » garde la priorité quand elle s’applique avec ses preuves", "Dit seulement que le colis est remis au transporteur et pris en charge : jamais qu’il avance ni depuis quand, aucune date, aucune réclamation ; lien de suivi seulement s’il est conforme"],
    statut: "actif_ombre", manques: [], feuVertEquipe: false, etapeApres: "close", attenteDe: "aucune",
  },
  // --- REPONSES-TYPES-1223 (2026-12-23) : T190 à T194, cinq réponses types sans chemin automatique (ni routeur, ni fiche du moteur, ni relance) : l’équipe les
  // envoie elle-même et la voie C les lit comme modèles proches. Textes non écrits par Brow.X, à relire. Plage T190 à T199. ---
  {
    code: "T190", nomRegistre: "PRODUIT_CASSE_PHOTO_RECUE", nom: "Produit cassé : photo reçue, étiquette et carton demandés", famille: "reclamation", role: "question", fichier: "client-produit-casse-photo-recue.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Produit arrivé abîmé, photo du produit déjà reçue (dossiers d’origine 825 et 834)", "L’étiquette ou le numéro de lot et le carton reçu manquent encore", "Envoi par une personne de l’équipe ; la cliente doit ensuite envoyer les photos"],
    statut: "feu_vert", manques: ["aucun chemin automatique : envoi par une personne de l’équipe seulement", "texte écrit sans Brow.X, à relire"], feuVertEquipe: true, etapeApres: "attente_pieces", attenteDe: "cliente",
  },
  {
    code: "T191", nomRegistre: "RETOURS_PARTIELS", nom: "Deux retours : un reçu, un autre attendu", famille: "remboursement", role: "attente", fichier: "client-retours-partiels.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Deux colis de retour annoncés, un seul arrivé à l’entrepôt, vérifié par l’équipe (dossier d’origine 468)", "Aucune date ni aucun montant", "Envoi par une personne de l’équipe ; la demande reste à l’équipe"],
    statut: "feu_vert", manques: ["aucun chemin automatique : envoi par une personne de l’équipe seulement", "texte écrit sans Brow.X, à relire"], feuVertEquipe: true, etapeApres: "equipe", attenteDe: "equipe",
  },
  {
    code: "T192", nomRegistre: "POINT_RELAIS_INTROUVABLE", nom: "Point relais : colis introuvable sur place", famille: "livraison", role: "attente", fichier: "client-point-relais-introuvable.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Le suivi indique le colis disponible et le point relais ne le trouve pas (dossier d’origine 823)", "La vérification auprès du logisticien est faite par l’équipe", "Envoi par une personne de l’équipe ; la demande reste à l’équipe"],
    statut: "feu_vert", manques: ["aucun chemin automatique : envoi par une personne de l’équipe seulement", "texte écrit sans Brow.X, à relire"], feuVertEquipe: true, etapeApres: "equipe", attenteDe: "equipe",
  },
  {
    code: "T193", nomRegistre: "PAGE_RETOUR_COMMANDE_ABSENTE", nom: "Page de retour : commande non trouvée", famille: "remboursement", role: "attente", fichier: "client-page-retour-commande-absente.fr.md",
    variables: ["prenom",  "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["La page de retour ne retrouve pas la commande (dossiers d’origine 815 et 817)", "La demande de retour est traitée par l’équipe, par e-mail", "Envoi par une personne de l’équipe ; la demande reste à l’équipe"],
    statut: "feu_vert", manques: ["aucun chemin automatique : envoi par une personne de l’équipe seulement", "texte écrit sans Brow.X, à relire"], feuVertEquipe: true, etapeApres: "equipe", attenteDe: "equipe",
  },
  {
    code: "T194", nomRegistre: "REMBOURSEMENT_CHOISI", nom: "Choix du remboursement pris en compte", famille: "remboursement", role: "attente", fichier: "client-remboursement-choisi.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["La cliente a écrit qu’elle choisit le remboursement (dossier d’origine 796)", "Aucun montant : il est vérifié et décidé par une personne", "Envoi par une personne de l’équipe ; la demande reste à l’équipe"],
    statut: "feu_vert", manques: ["aucun chemin automatique : envoi par une personne de l’équipe seulement", "texte écrit sans Brow.X, à relire"], feuVertEquipe: true, etapeApres: "equipe", attenteDe: "equipe",
  },
  // --- REPONSES-GESTES-1225 (2026-12-25) : T196 à T199, réponses types d'une action faite par une personne, proposées dans « À confirmer » (le remboursement a déjà la sienne, T41). Aucun chemin automatique ; jamais lues par la voie C
  // (core/modeles-proches.ts) : elles disent une action faite. Textes à relire par Brow.X (T196 reprend le sien). ---
  {
    code: "T196", nomRegistre: "RENVOI_ANNONCE", nom: "Renvoi du produit annoncé", famille: "reclamation", role: "reponse", fichier: "client-renvoi-annonce.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Le renvoi est décidé par une personne et le produit est disponible", "Envoi par une personne de l’équipe ; aucune date"],
    statut: "feu_vert", manques: ["aucun chemin automatique : envoi par une personne de l’équipe seulement", "texte à relire par Brow.X"], feuVertEquipe: true, etapeApres: "attente_expedition", attenteDe: "evenement",
  },
  {
    code: "T197", nomRegistre: "FACTURE_JOINTE", nom: "Facture en pièce jointe", famille: "commande", role: "reponse", fichier: "client-facture-jointe.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["La facture est cochée dans « Joindre une facture, une attestation ou un document »", "Envoi par une personne de l’équipe"],
    statut: "feu_vert", manques: ["aucun chemin automatique : envoi par une personne de l’équipe seulement", "texte à relire par Brow.X"], feuVertEquipe: true, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T198", nomRegistre: "ADRESSE_MODIFIEE", nom: "Adresse de livraison modifiée", famille: "commande", role: "confirmation", fichier: "client-adresse-modifiee.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Changement d’adresse ou de point relais fait par une personne, dans Shopify et chez Futurlog", "Envoi par une personne de l’équipe ; aucune date"],
    statut: "feu_vert", manques: ["aucun chemin automatique : envoi par une personne de l’équipe seulement", "texte à relire par Brow.X"], feuVertEquipe: true, etapeApres: "close", attenteDe: "aucune",
  },
  {
    code: "T199", nomRegistre: "ANNULATION_FAITE", nom: "Commande annulée", famille: "commande", role: "confirmation", fichier: "client-annulation-faite.fr.md",
    variables: ["prenom", "numero_commande"],
    valeurs: [],
    conditionsDeFait: ["Commande annulée par une personne, dans Shopify et chez Futurlog", "Aucun montant ni remboursement annoncé comme fait : « Remboursement effectué » le confirme ensuite", "Envoi par une personne de l’équipe"],
    statut: "feu_vert", manques: ["aucun chemin automatique : envoi par une personne de l’équipe seulement", "texte à relire par Brow.X"], feuVertEquipe: true, etapeApres: "attente_feu_vert", attenteDe: "equipe",
  },
  // --- PRODUIT-MANQUANT-1228 : texte de Brow.X, envoyé par le service à la place de T4 quand un article manque (core/modeles.ts rendreArticleManquant). ---
  {
    code: "T200", nomRegistre: "ARTICLE_MANQUANT_JUSTIFICATIFS", nom: "Article manquant : photos et attestation demandées", famille: "reclamation", role: "question", fichier: "client-article-manquant-justificatifs.fr.md",
    variables: ["prenom"],
    valeurs: [],
    conditionsDeFait: ["Les deux lectures disent « erreur de préparation », article manquant", "Conditions de T4 : commande reconnue, colis entre les mains de la cliente, aucun document déjà demandé", "Attestation de non-détention jointe par le code"],
    statut: "feu_vert", manques: [], feuVertEquipe: true, etapeApres: "attente_pieces", attenteDe: "cliente",
  },
];

// Codes nouveaux (hors routeur) : T14, F6, F7, F9 (F9-TICKET-RETOUR-1202), T23 à T85 sauf T66. T18 à T22 et T66 (lot conversation L2, D-C4) sont des codes du routeur
// (core/route/types.ts MODELES) ; le registre hors dépôt h9/catalogue.json garde T66 parmi les nouveaux (écart à reporter par son propriétaire).
export const CODES_NOUVEAUX = ["T23", "T25", "T26", "T27", "T28", "T29", "T30", "T31", "T32", "T33", "T34", "T35", "T36", "T37", "T39", "T40", "T41", "T42", "T43", "T44", "T45", "T46", "T47", "T48", "T49", "T50", "T51", "T52", "T53", "T54", "T55", "T56", "T57", "T58", "T59", "T60", "T61", "T62", "T63", "T64", "T65", "T67", "T68", "T69", "T70", "T71", "T14", "T72", "T73", "T74", "T75", "T76", "T77", "T78", "T79", "T80", "T81", "T82", "T83", "T84", "T85", "F6", "F7", "F9", "T86", "T91", "T92", "T93", "T94", "T95", "T96", "T98", "T100", "T99", "T101", "T110", "T111", "T112", "T113", "T114", "T115", "T116", "T120", "T121", "T122", "T123", "T124", "T125", "T126", "T127", "T128", "T140", "T141", "T142", "T143", "T190", "T191", "T192", "T193", "T194", "T196", "T197", "T198", "T199", "T200"] as const;
export type CodeNouveau = (typeof CODES_NOUVEAUX)[number];

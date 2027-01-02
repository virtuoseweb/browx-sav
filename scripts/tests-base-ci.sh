#!/usr/bin/env bash
# Tests sur base réelle (CI et poste local) : chaque fichier de test qui lit une variable *_TEST_DATABASE_URL tourne sur sa propre base neuve,
# migrée par store/migrer.ts (ils ne partagent pas une base : plusieurs vident leurs tables). Sans cette étape leurs blocs base sautent sans le dire.
# Usage : scripts/tests-base-ci.sh
# Environnement :
#   CI_PG_ADMIN_URL  connexion d'administration, base « postgres » (défaut : postgres://postgres:postgres@localhost:5432/postgres) ;
#                    l'hôte doit être localhost ou 127.0.0.1 (règle d'URL locale des specs), l'URL doit porter un « utilisateur@ ».
#   CI_PG_PREFIXE    préfixe des bases jetables (défaut : ci_base) ; toute base de ce nom est supprimée puis recréée, n'en donner aucune qui existe.
# Les bases se créent et se suppriment par scripts/base-jetable.mjs (paquet « postgres » de la racine) : aucun client psql ni createdb requis.
# Échoue si un fichier échoue, si application/lib/contrats-chiffres.spec.ts est absent de la liste, si un fichier de la liste n'a pas de plancher dans plancher_de
# ou passe moins que lui, ou si le total des tests passés tombe sous MIN_TOTAL. Un describe sauté n'entre pas dans « skipped » : seul le nombre de pass protège.
# Planchers mesurés le 2026-11-21 sur Postgres.app 18 : 99 fichiers, 1717 tests passés (intégration de la vague 2 de l'autonomie de bout en bout, suite complète rejouée : lots C, A1, A2, B, E, L4, L5 et H0 ; jobs/parcours/{futurlog 17, gestes 14, information 23 dont P1 AF sorti du todo, socle 24, validations 8}, jobs/parcours/rebond, fichier neuf, 6 ; store/rebonds, fichier neuf, 5 ; store/conversations-levee, fichier neuf, 4 ; store/suivi-reclamation 5 ; store/reglages 54 ; store/validations 20 ; jobs/passage 196 ; avant elle, 95 fichiers, 1632 tests passés, plus les 9 du lot L5 et les 15 du lot A2 ; lot A2, réponse de Futurlog et « Réclamation réglée » : jobs/parcours/futurlog +5, exception à lire, formule « résolue » réglée et clôture depuis la réponse, clic réel et clôture depuis le clic ; enquetes +3 ; reglages +2, formules réservées à l'administration ; suivi-reclamation, fichier neuf, 3, dont `mailsALire` de la fiche ; droits-reglages-actions +1, phrases saisies une par ligne par l'action serveur ; passage +1, formules illisibles ; lot L5, branchement de la conversation : jobs/parcours/conversation +8, P1b D, P4 F et sa suite, P11 sans objet, relance T27 envoyée par l'exécuteur, même cliente dans le même fil ou un autre fil avant l'envoi, ticket F1 relu ; socle +1, invariant 10 strict ; lot L4, base et job d'échéance : conversations +4, relance réelle planifiée sous relance_cliente, fin d'attente après elle, ligne à traiter P10 ; conversations-branchement +4, réservation et production d'une relance, conversation du fil et réclamations ouvertes, reprise transmise ; revue des lots L2, L3 et de l'intégration : jobs/parcours/socle +4, invariant 3 jamais rejoué, invariant 10 par journaux, grep de la CI suivant SUITES_PARCOURS ; information +3, BASE tirée d'une information créée et repli T15, échéance P10 sans réponse ; conversation +1, P11 après T2 en sortie sûre, après T11 ; futurlog +2, F1 ouvert sans nouvelle à J+31 et J+90 ; intégration des lots d'autonomie de bout en bout : jobs/parcours/{socle 11, information 15, gestes 3, conversation 5, futurlog 5, validations 5}, fichiers neufs, les todo ne comptent pas ; application/lib/liste-verifier-rendu, fichier neuf, 4 ; passage +2, main injectable ; simule-base +1 ; connaissance-boite (jobs) +1 ; revue des lots juge et ingestion : connaissance-boite (jobs) +5, entrée corrigée relue sans doublon, conversation introuvable dépassée par le curseur (aussi par le vrai connecteur, 404), santé d'un message plus ancien, réglage coupé en cours de tournée ; juge-lignes +1, version des cartes sur les cibles de la mesure ; simule-verifier +1, câblage de la page par lireSimuleesDeLaVue ; réponses passées de l'équipe, H12 h, lot K9 : connaissance-boite (jobs), fichier neuf, réglage coupé, arrêt d'urgence, à blanc, fixtures piégées, envois connus et brouillons, doublons, candidates, fil illisible, quota, curseur au même instant, main par le vrai connecteur ; reglages +2, connaissance_boite_active réservé à l'administration ; juge de l'ombre, suites JUGE-A-VERIFIER et JUGE-DEPARTAGE-VERSION : simule-verifier, fichier neuf, filtre « À vérifier » par les cibles de la mesure ; juge-lignes +1, égalité exacte de juge_le ; revue du juge de l'ombre v2 : juge-lignes +3, deux fils d'un même dossier, fiche réelle rattachée à la décision la plus proche, séquence J2, J3, J2 lue partout à la version courante ; simule-base +2, règle lue dans la décision et la simulation, premiers arrêts par dossier ; juge-ombre (jobs), fichier neuf, arrêt d'urgence lu en premier par le vrai main ; juge de l'ombre v2, H12 e : migration-0057, fichier neuf, colonnes v2, contraintes et retour arrière ; juge-lignes, fichier neuf, geste et fiche rattachés par instant, antériorité par commande, issue de la base, huit colonnes écrites ; reglages +2, juge_actif réservé à l'administration ; vérification de la page Réglages : gestes-executeur +1, deux fiches sans annulation du service sur un même fil, rien ne part seul ; revue de la page Réglages et du périmètre du remboursement : migration-0056, fichier neuf, fiche figée sur la conversation de la décision ; gestes-executeur +3 ; droits-reglages-actions, « Baisser » d'une limite par l'équipe puis relever refusé ; page Réglages refaite : droits-reglages-actions +1, formulaire posté par ancre et retour vers la section ; H13, périmètre du remboursement réglé : gestes-executeur +3, fiche sans annulation du service des deux côtés du réglage par doublures puis par le vrai branchement et un fetch bouchonné, deux fils, réconciliation ; revue de H13, fin : gestes-executeur +2, plafond de la même cliente sur 90 jours avec un renvoi créé à la main, n° de renvoi déjà noté sur une autre fiche refusé ; droits-reglages-actions +1, carte de la réponse tirée de la base lue par les vrais chargeurs, rédactions de l'ombre au plafond du jour ; H13, fin, réponse tirée de la base en automatique (K8) : reponse-base-auto, fichier neuf, BASE à la place de T15, configuration de production sans appel ni requête, conditions manquantes, un compteur par passage, plafond du jour sous verrou entre deux passages, annulations à l'envoi avec exception, gardes sur le texte masqué, ligne BASE tenant lieu de ligne d'une décision T15 ; migration-0055, fichier neuf, index uniques, doublon nommé, CHECK des étapes élargi à BASE, retour arrière ; ombre-humain +1, plafond du jour réglé ; reglages +1, plafonds de la base réglables ; H13, fin, renvoi de bout en bout : gestes-executeur +9, constat, clic, un seul orderCreate, T47 puis T48, automatique sous ses trois plafonds, issue inconnue jamais rejouée, renvoi créé à la main relu, non transmis signalé une fois, configuration de production sans écriture ; gestes +6, préparation, réservation sous verrou et plafonds comptés, passages concurrents, n° donné à la main ; droits-geste +2, constat de renvoi et n° donné par les actions serveur ; migration-0054, fichier neuf ; vérification de H13 : gestes-executeur +4, plafond dépassé rendu à une personne ou en attente du clic, somme du jour passagère, « Je valide » en automatique sous la porte automatique, mode de la fiche lu par le vrai chargeur ; revue de H13 : gestes-executeur +5, refus relu rendu à une personne, processus coupé pendant refundCreate et orderCancel, adresse automatique en attente, réconciliation sans écriture dehors en configuration de production, issue « fait » détaillée ; droits-geste +1, « Je reprends la main » par l'action serveur ; droits-remboursement +1, « Je valide » d'une fiche remboursée par le service ; droits-reglages-actions +1, automatique non disponible ; reglages +1 ; H13, lot A : droits-reglages-actions, fichier neuf, positions, plafonds (saisie en euros), preuves et arrêt de sûreté des actions par l'action serveur de /reglages avec le panneau ; droits-geste +1, fiche née en automatique confirmée sous la porte « à confirmer » ; H13, lot X : gestes-executeur +13, chaîne d'annulation et remboursement en confirmé puis automatique, plafonds, positions coupées et arrêt, issues inconnues jamais rejouées, effet de bord et VOIDED, passages concurrents, préparation réelle, configuration de production au niveau HTTP ; H13, lot R : gestes-executeur +2, configuration de production sans appel et fiche automatique cliquée ; migration-0053, fichier neuf, montée, contraintes et retour arrière ; remboursements +4, rattachement, réservation, plafond du jour et contraintes du remboursement par le service ; reglages +3, positions, plafonds, preuves et panneau renforcé ; gestes +1, clic sur une fiche automatique ; revue adverse des lots D et F de H12 b : gestes-executeur +4, réponse annulée avec exception après un message, T58 sans transporteur ou code inconnu jamais rendue ; gestes +2, constat « Futurlog a fait » d'une adresse fermé, « À vérifier » clos par une personne ; H12 b, lot F : droits-geste, fichier neuf, clics des actions par les actions serveur et passage lancé sur GitHub fictif ; gestes +4, constat, nombre à confirmer et fiche née d'une annulation ; H12 b, lots D, E et G : gestes-executeur, fichier neuf, exécuteur des actions confirmées ; conversations-branchement +1, sujet d'événement D10 ; journal-jour +1, actions dans le journal du jour ; ombre-humain +1, fiche d'action simulée ; passage +1, fichiers des actions dans la version ; H12 b, lots A à C : gestes, fichier neuf, migration 0052 et clics conditionnels ; reglages +3, clés de geste et automatique refusé ; revue adverse et parcours du lot V : journal-jour +1, une confirmation n'est pas une relecture ; valeur-vide-base +2, T76 montant refusé dans le texte et T85 retiré ; connaissance-recherche +1, titre de produit en majuscules sans fausse fuite ; valeurs-relecture +1, redirection vers une autre origine ; lot V, valeurs proposées : valeurs et valeurs-relecture, fichiers neufs, migration 0051 ; journal-jour +1, valeurs dans le journal du jour ; revue adverse du lot K : migration-0050 +4, ligne par clic, fiche rétablie, conflit de version et double clic, recherche par début de mot ; droits-connaissance, deux personnes et double clic dans le même test ; lot K, « Ce que le service sait » : migration-0050 +1, candidates relues par id ; connaissance-fiches, connaissance-recherche et droits-connaissance, fichiers neufs ; ombre-humain (jobs) +7, réponse tirée de la base en ombre par la vraie lecture ; appels-ia, colonne recherches_web ; revue adverse du lot D : droits-remboursement +1, somme gardée inconnue dite « non relu » ; lot D, tranche 7, lectures manquantes : remboursements +4, relecture à la validation et à « Je l'ai fait », migration 0049 et son retour arrière ; droits-remboursement +2, relecture par les actions sur Shopify fictif ; ombre-humain +1, fiche simulée avec les montants lus ; revue adverse du lot C : attentes-coherence +1, filtre « Demandes non réglées » ; suivi-cliente +2, phrase de l'onglet absente et feuille de styles des fiches ; lot C, écrans de l'équipe : attentes-coherence, fichier neuf, une définition de l'attente de la cliente ; apercu-equipe-base, fichier neuf, aperçu de l'équipe et retours au texte d'origine ; levee-ticket-base, fichier neuf, migration 0048 et son retour arrière ; rattachements, fichier neuf ; suivi-cliente, fichier neuf, vue client ; remboursements +3, migration 0047, validation annulée et fiche sans objet ; droits-remboursement +2 ; enquetes +1, dernier e-mail par ticket ; revue adverse du lot B : remboursements +4, fiche ouverte à J+31, lien d'Aujourd'hui, borne des essais, déjà remboursé en partie ; lot B, tranche 5, fiche de feu vert du remboursement : remboursements +13, fichier neuf, migration 0046 ; droits-remboursement +7, fichier neuf, gestes par les actions serveur ; ombre-humain +1, fiche simulée par le vrai stockage ; journal-jour +1, fiches dans le rapport ; revue adverse du lot A : conversations +4, fin d'attente après une relance d'ombre ; ombre-humain +1, délais illisibles ; lot A : conversations +1, G6-ENVOIS-LUS ; vue-client-base +1, G13-LECTURES ; valeur-vide-base, fichier neuf, VALEUR-VIDE-BASE ; revue adverse du branchement 3b et 3c : conversations-branchement +5, réclamation ticket par ticket, ticket ambigu ou prevu, réservation libérée, réservations concurrentes ; demandes-base +1, G13 dans la liste ; journal-jour : deux réclamations ticket par ticket, même nombre ; suites des tranches 3b et 3c : conversations-branchement +16, fichier neuf, migration 0045, producteur d'envoi en transaction, sujet unique, lecture d'une réponse, mail Futurlog résolu, ATTENTE-FUTURLOG-TICKET-CLOTURE à J+31 et J+90, échéances sous interrupteur ; reglages +2, délai de relance et interrupteur des échéances réservé dans les deux sens ; revue adverse des tranches 3b et 3c : conversations +10, réclamation tenue à part, G6 et G7 sur tout le demandeur, gel à deux connexions, retour arrière après une simulation chaînée, journal par demande ; tranches 3b et 3c : conversations +13, fichier neuf, migration 0044, job d'échéance, gel, G13 ; migration-0043 +1, « Valider » refusé sur un modèle à compléter ; revue adverse de la tranche 3a : migration-0043 +1, valeur effacée refusée par le magasin ; ombre-humain +2, étape « valeur à renseigner » par executerOmbre et codes incomplets par la vraie lecture ; tranche 3a, catalogue H10 et H11 : migration-0043 +6 ; revue adverse de la tranche 4 : journal-jour +6 ; tranche 4, rapport quotidien : journal-jour +4 ; revue adverse de la tranche 2 : ombre-humain +2, plafond mensuel du moteur par la vraie lecture ; lot 3 tranche 2 : migration-0041-0042 +6, ombre-humain +3, reglages +2 ; revue de la tranche 1 : simule-base +1, passage rehaussé à 190 ; simule-base +6, ombre-humain +9, migration-0040 +2, lot 3 tranche 1, rejeu chaîné ; validations +1, revue adverse du 2026-11-17, tour 2, commande relue dans Shopify avant le ticket F2 ou F3 ; validations +8, revue adverse du 2026-11-17, ticket F2 sous garde par le vrai module d'écriture ; validations +10, migration 0038, validation humaine F2 et F3 et fiche de l'application ; passage +10, lot 8, pièce non demandée lue, G4 ; revue-simulations +2, lot 6, écarts de T16 et T18 ; chiffres-sav-lecture +1, revue du lot 5, réponse d'attente hors des faits du service ; aujourdhui +27 et demandes-base +1, lot 5, « répondu seule » et demande d'une réponse d'attente sur base ; revue-simulations +2, lot 1 du 2026-11-16, migration 0036 et avis T13 à T18 ; demandes-base +2, lot L0 ; simule-base +7, lot L3 et décisions orphelines ; simule-base +11, lot 0 et sa revue adverse ; revue-simulations +4, ombre-humain +10, lots L0 et L2 et leur revue ; passage +1, lot L1), 0 sauté (MIN_TOTAL = total mesuré, 1656 ; la somme des planchers est inférieure tant que certains fichiers gardent un plancher plus bas que leur mesure). Les remonter à chaque ajout de tests, jamais les baisser sans raison. Lot V2 (T64, 2026-11-21) : 99 fichiers, 1755 tests passés ; jobs/parcours/validations.test.ts 24 (P3-T64), jobs/gestes-executeur.test.ts 64, application/lib/droits-reglages-actions.spec.ts 8. Lot V5 (gestes, 2026-11-21) : 99 fichiers, 1781 tests passés ; jobs/parcours/validations.test.ts 26 (P4b et P5b sortis du todo), jobs/parcours/gestes.test.ts 15 (P5 A sorti du todo), jobs/parcours/conversation.test.ts 24 (P11 F sorti du todo), jobs/gestes-executeur.test.ts 73 (remerciement seul, marqueur d'adresse, préparation impossible), store/journal-jour.test.ts 15. Lot V4 (moteur en position réglée, 2026-11-21) : 99 fichiers, 1767 tests passés ; jobs/parcours/conversation.test.ts 23 (P1b D réécrit, P1b F sorti du todo), jobs/parcours/information.test.ts 35 (P9b, N moteur coupé après la planification dont la ligne BASE née du moteur, B brouillon T21 ouvert puis fermé), application/lib/droits-reglages-actions.spec.ts 9. Intégration de la vague 3 (2026-11-21, suite complète rejouée) : 101 fichiers, 1836 tests passés, somme des planchers = MIN_TOTAL ; fichiers neufs store/constats-lus.test.ts 20 et store/migration-0058.test.ts 7 ; jobs/parcours/{conversation 29, futurlog 21, gestes 16, information 37, rebond 9, socle 29, validations 41}, plus aucun todo. Corrections des revues de la vague 3 (2026-11-21, suite complète rejouée) : 102 fichiers, 1859 tests passés, somme des planchers = MIN_TOTAL ; fichier neuf jobs/porte-t66.test.ts 4 (porteT66 sur le vrai dépôt) ; jobs/parcours/{conversation 33, gestes 19, socle 31, validations 45} ; jobs/gestes-executeur.test.ts 78 ; store/constats-lus.test.ts 21. Lot S4 (2026-11-22) : jobs/jamais-deux-reponses-freres.test.ts 37 (S4 sorti du todo : fil repris par l'équipe rattaché par le vrai passage, n° cité, témoin d'une autre cliente), MIN_TOTAL 1864. Corrections de la vérification (2026-11-21, suite complète rejouée) : 102 fichiers, 1861 tests passés, somme des planchers = MIN_TOTAL ; jobs/porte-t66.test.ts 5 (texte de T66 validé, relu à l'envoi : reponse_reclamation_non_validee) ; jobs/parcours/conversation.test.ts 34 (T66 planifiée puis texte retiré). Intégration de la vague 4 (2026-11-22, suite complète rejouée, préfixe v4c) : 103 fichiers, 1894 tests passés, somme des planchers = MIN_TOTAL = 1894 ; jobs/ombre-humain.test.ts 71 (tri par id, réglage posé par changerReglage), jobs/gestes-executeur.test.ts 87 (T13 annulée avec geste_trop_tard quand la porte se referme, conflit avec une T13 du routeur, F6 levé annulation_trop_tard), jobs/parcours/gestes.test.ts 25 (clôture à J+31 après T13). Lot f7 (V5-F7-NON-LEVE, 2026-11-22, suite complète rejouée, préfixe v5_f7_) : 104 fichiers, 1915 tests passés, somme des planchers = MIN_TOTAL = 1915 ; jobs/gestes-executeur.test.ts 91 (F7 levé adresse_faite et adresse_trop_tard, seul le F7 de la commande du geste), jobs/parcours/gestes.test.ts 33 (adresse en tout automatique, dossiers clos à J+31), store/suivi-reclamation.test.ts 6 (F7 sans geste levé par le clic). Lot reprise (S4-HUMAIN-SANS-NUMERO-DECISION, 2026-11-22, préfixe v5_reprise_) : jobs/jamais-deux-reponses-freres.test.ts 42 (fil repris sans n° : réponse automatique de la même cliente retenue, témoin d'une autre cliente, n° cité, hors fenêtre, lecture SQL), somme des planchers = MIN_TOTAL = 1920. Vérification de la vague 4 (2026-11-22, suite complète rejouée, préfixe v4t) : 103 fichiers, 1898 tests passés, somme des planchers = MIN_TOTAL = 1898 ; jobs/gestes-executeur.test.ts 88 (T13 planifiée puis passage hors envoi, mutant mode_passage tué), jobs/parcours/gestes.test.ts 28 (D1 trop tard jusqu'à J+31, dossier clos, demande « À vous »). Corrections de la vague 5 (2026-11-22, préfixe v5x) : store/suivi-reclamation.test.ts 8 (F7 dont le geste d'adresse est en cours : refus geste_en_cours), jobs/parcours/gestes.test.ts 34 (clic refusé par le vrai harnais), jobs/jamais-deux-reponses-freres.test.ts 46 (fil repris sans n° rattaché au même dossier : réponse retenue), jobs/parcours/ombre-reponses.test.ts 12 (relecture de A et B retirée du rejeu, référence du passage), somme des planchers = MIN_TOTAL = 1931. Lot mesures réelles (2026-11-22, préfixe mr) : jobs/observations-colis-base.test.ts 3 (fichier neuf, upsert groupé de etat_avant_vu_le), store/migration-0060.test.ts 6 (fichier neuf), jobs/passage.test.ts 198 (livreeLe borné, T64 par la borne), somme des planchers = MIN_TOTAL = 1942. Corrections de la revue adverse (2026-11-22, préfixe mesx) : jobs/observations-colis-base.test.ts 4 (livree_vue_le posée à la première entrée en 90, jamais réécrite au retour), store/migration-0060.test.ts 6 (deux colonnes), somme des planchers = MIN_TOTAL = 1943. Lot L1-LEVEE-RECLAMATION (2026-11-22, préfixe l1lev) : jobs/gestes-executeur.test.ts 94 (F7 sans objet levé adresse_sans_objet, F6 d'une annulation repris jamais levé), store/gestes.test.ts 30 (repris direct), store/suivi-reclamation.test.ts 10 (mails consommés par le service), somme des planchers = MIN_TOTAL = 1950. Intégration de la vague 6 (2026-11-22, préfixe v6x) : jobs/gestes-executeur.test.ts 95 (reprise pendant l'attente de Futurlog laissée au clic pour F7 et F6, annulation sans objet après orderCancel levée annulation_sans_objet), store/gestes.test.ts 31 (repris direct d'une annulation lève son F6 seul, renvoi rien), store/constats-lus.test.ts 22 (F1 jamais consommé par un constat lu, mail traité compté sur la fiche), store/suivi-reclamation.test.ts 11 (F6 réglable sous garde du geste d'annulation), somme des planchers = MIN_TOTAL = 1960. Intégration de la vague 7 (2026-11-22, préfixe v7x) : store/suivi-reclamation.test.ts 15 (F2 sous garde du renvoi, renvoi d'un autre dossier sans effet, clic pendant le verrou du constat lu refusé, dossier au renvoi réel ouvert jamais clos à l'inactivité), somme des planchers = MIN_TOTAL = 1964. Flux manquants, interrupteurs par flux et portail MyFuturLog (2026-11-23, suite complète rejouée, préfixe ig) : 111 fichiers, 1992 tests passés, somme des planchers = MIN_TOTAL = 1992 ; fichiers neufs application/lib/droits-marche-flux.spec.ts 3, jobs/portail-futurlog.test.ts 5, jobs/dus-moteur-nouveau.test.ts 1, store/migration-0061.test.ts 8, store/tickets-portail.test.ts 6 ; jobs/parcours/information.test.ts 41 (T21 ouvert par défaut puis fermé par l'équipe, T71 envoyé une fois) ; store/reglages.test.ts 55. Suite du produit défectueux (PRODUIT-DEFECTUEUX-SUITE, 2026-11-23, préfixe pd) : 112 fichiers, 2012 tests passés, somme des planchers = MIN_TOTAL = 2012 ; fichier neuf jobs/parcours/produit-defectueux.test.ts 18 (photos conformes jusqu'à la fiche produit_endommage, défaut non visible, santé, remboursement coupé, seconde photo, même commande sur un autre fil, T16 sans réponse : une seule relance T24 puis l'équipe, T51 envoyée avec le pays relu puis annulée pays changé) ; jobs/portail-futurlog.test.ts 7 (actif par défaut, sans identifiants sans appel, marchand découvert). Remboursement par règle (PD-REMBOURSEMENT-AUTO, 2026-11-23, préfixe ra) : 112 fichiers, 2022 tests passés, somme des planchers = MIN_TOTAL = 2022 ; jobs/gestes-executeur.test.ts 96 (produit endommagé, un seul refundCreate au prix de la ligne par fetch bouchonné, T63, mode de la fiche par le vrai chargeur) ; jobs/parcours/produit-defectueux.test.ts 27 (remboursé puis T63, périmètre par défaut, à confirmer, limite absente, plafond dépassé, deux articles, flux coupé, demande d'argent entre T16 et photos).
# Voie C (2026-11-23, préfixe vc, suite complète rejouée) : 114 fichiers, 2055 tests passés (fichiers neufs store/migration-0062.test.ts 11 et jobs/parcours/redaction.test.ts 13, treize situations en ombre ; jobs/ombre-humain.test.ts 78).
# Actions A, premier clic vaut preuve (2026-11-23, préfixe aa, fichiers ciblés seulement, suite complète non rejouée ; MIN_TOTAL 2092 = 2073 + 19 des planchers relevés) : jobs/gestes-executeur.test.ts 102, fichiers neufs jobs/parcours/premier-clic.test.ts 6 et jobs/parcours/reponse-futurlog.test.ts 7.
# Suites S0 à S3 (2026-11-23, préfixe su, suite complète rejouée) : 116 fichiers, 2073 tests passés, somme des planchers = MIN_TOTAL = 2073 (fichiers neufs store/migration-0063.test.ts 6 et jobs/parcours/suites.test.ts 12 ; jobs/parcours/socle.test.ts 31).
# Moteur en dernier recours, lot 1 (2026-11-23, préfixe rc_ci_recours, suite complète rejouée : 120 fichiers, 2107 tests passés = MIN_TOTAL) : fichiers neufs store/migration-0064.test.ts 4 et jobs/parcours/recours.test.ts 5 ; jobs/ombre-humain.test.ts 84 (recours par la vraie lecture, rejeu complet et sa garde de production, marque hors réglages).
# Accusé, préséance, rejeu R1 et portail (2026-11-23, préfixe ag, suite complète rejouée : 121 fichiers, 2112 tests passés = MIN_TOTAL ; migrations 0065 et 0066 appliquées sur chaque base) : fichier neuf store/migration-0066.test.ts 2 ; jobs/ombre-humain.test.ts 86 (état Futurlog à la date borné par l'état d'avant vu) ; jobs/portail-futurlog.test.ts 8 (relecture après 0066, pages au-delà du total annoncé).
# Faits de la demande (2026-11-23, préfixe fd, suite complète rejouée : 122 fichiers, 2115 tests passés = MIN_TOTAL) : fichier neuf store/migration-0067.test.ts 2 ; jobs/identite-passage.test.ts 5 (commande retrouvée par e-mail du corps, n° de suivi et téléphone de signature, aucune valeur écrite).
# Suivi du service, lot S1 (2026-11-23, préfixe s1, suite complète rejouée : 123 fichiers, 2120 tests passés = MIN_TOTAL) : fichier neuf application/lib/suivi-base.spec.ts 5.
# Rejeu par fil entier, lots R2 et R3 (2026-11-23, préfixe r23b, suite complète rejouée : 125 fichiers, 2138 tests passés = MIN_TOTAL ; migration 0068 appliquée sur chaque base) : fichiers neufs scripts/rapport-rejeu-fil.test.ts 9 (verdicts par le vrai juge, contrôle, service muet jamais vert, vrai stockage) et store/migration-0068.test.ts 9.
# Suivi du service, lot S2 (2026-11-23, préfixe s2, fichiers ciblés seulement, suite complète non rejouée ; MIN_TOTAL 2132 = 2120 + 12) : fichiers neufs store/consignes.test.ts 8 et store/migration-0069.test.ts 3 ; application/lib/avis-action.spec.ts 6 (correction écrite par l'action, refus sans texte dans l'adresse).
# Fusion R2, R3 et S2 : MIN_TOTAL 2150 = 2138 + 12.
# Voie C et base élargies en ombre (2026-11-24, préfixe vc, suite complète rejouée : 127 fichiers, 2181 tests passés = MIN_TOTAL) : jobs/ombre-humain.test.ts 117.
# Signalements et plafonds levés (2026-11-24, préfixe pa, suite complète rejouée) : jobs/ombre-humain.test.ts 123 (+6, describe des signalements), jobs/parcours/redaction.test.ts 14
# (+1, remboursement levé) ; MIN_TOTAL 2188 = 2181 + 7.
# Gardes de la voie C et base élargie (VOIEC-GARDES-REF7, 2026-11-24, préfixe vg, suite complète rejouée) : jobs/ombre-humain.test.ts 132 (+9 : sept cas de bout en bout,
# places réservées aux fiches de l'équipe, livraison sur le vrai stockage), jobs/parcours/redaction.test.ts 15 (+1, deux demandes et langue étrangère ouvertes) ; MIN_TOTAL 2198 = 2188 + 10.
# Seconde écriture de la voie C (VOIEC-SECONDE-1124, 2026-11-24, NON REJOUÉ sur base : planchers relevés par calcul) : jobs/ombre-humain.test.ts 133 (+1, accusé seul
# d'une plainte restée en exception, sans base) ; MIN_TOTAL 2199 = 2198 + 1.
# Abstention par cause et pièce lue (VOIEC-ABSTENTION-1124, 2026-11-24, NON REJOUÉ sur base : planchers relevés par calcul) : jobs/ombre-humain.test.ts 135
# (+2, pièce lue en voie C sans exclusion dure, pièce d'identité gardée) ; MIN_TOTAL 2201 = 2199 + 2.
# Candidates élargies aux fiches générales (KB-CANDIDATES-1126, 2026-11-26, fichiers ciblés seulement, suite complète non rejouée) : fichier neuf
# store/connaissance-candidates.test.ts 4 ; MIN_TOTAL 2249 = 2245 + 4.
# Correction du rejeu (REJEU-AUTOCORRECTION-1126, 2026-11-26, fichiers ciblés seulement, suite complète non rejouée) : fichier neuf scripts/correction-rejeu.test.ts 8 ;
# jobs/ombre-humain.test.ts 136 (+1, rejeu restreint) ; store/ombre-humain.test.ts 31 (+1, cibles restreintes aux non verts) ; MIN_TOTAL 2259 = 2249 + 10.
# Second passage (contrôle enseigné, gabarit à marqueurs, creux remplacé en place) : scripts/correction-rejeu.test.ts 11 ; MIN_TOTAL 2262 = 2259 + 3.
# Troisième passage (seconde écriture, juge de la correction, intention absente par cause) : scripts/correction-rejeu.test.ts 14 ; MIN_TOTAL 2265 = 2262 + 3.
# Quatrième passage (migration 0075, faits de rédaction à la date écrits par l'ombre et lus par la correction) : fichier neuf store/migration-0075.test.ts 3 ;
# scripts/correction-rejeu.test.ts 15 ; jobs/ombre-humain.test.ts 137 ; MIN_TOTAL 2270 = 2265 + 5.
# Relance des réclamations Futurlog (RELANCE-FUTURLOG-1130, décision de Brow.X du 2026-11-30) : fichiers neufs store/migration-0076.test.ts 3 et
# store/relances-futurlog.test.ts 6 ; store/reglages.test.ts 57 (+1, réglages de relance réservés à l'administration) ; jobs/parcours/futurlog.test.ts 23
# (+2, relance F8 par le vrai passage, dimanche soir puis quatre jours après) ; store/migration-0043.test.ts 8 (124 codes avec F8) ; MIN_TOTAL 2286 = mesure.
# Santé par les fiches validées (SANTE-1201, 2026-12-01) : fichier neuf store/connaissance-sante.test.ts 4 ; jobs/ombre-humain.test.ts 139 (mesure, dont
# réaction, œil et grossesse par le vrai stockage) ; MIN_TOTAL 2292 = mesure sur 137 fichiers.
set -u

# Numéro de TVA (FACTURE-1201, 2026-12-01) : fichiers neufs store/migration-0077.test.ts 3 et jobs/gestes-tva.test.ts 12 ; store/gestes.test.ts 32 (+1) ; store/migration-0043.test.ts 8 (131 codes avec T170) ; MIN_TOTAL 2309 = mesure sur 139 fichiers (suite complète rejouée).
# Stocks et colis revenus (STOCKS-RETOURS-1202, 2026-12-02) : fichiers neufs store/migration-0079.test.ts 3, store/logistique.test.ts 7,
# jobs/parcours/retours-stocks.test.ts 3 et application/lib/logistique-rendu.spec.ts 3 ; plancher manquant de store/migration-0078.test.ts posé (3) ;
# MIN_TOTAL 2333 = mesure sur 144 fichiers (suite complète rejouée, préfixe sr_ci), avec deux rouges préexistants identiques sur HEAD 09b08ff :
# scripts/correction-rejeu.test.ts 17 sur 18 et store/connaissance-sante.test.ts 3 sur 4.
# RETOURS-FICHE-1202 (2026-12-02) : store/logistique.test.ts 9 (+2 : lecture par commandes sans base, n° normalisés sur base), application/lib/logistique-rendu.spec.ts 4 (+1) ; MIN_TOTAL 2335 + 3 = 2338.
# SUIVI-COLIS-1202 (2026-12-02) : jobs/passage.test.ts 209 (+9 : suivi lu chez le transporteur par le vrai passage, porte, plafond, pannes, décisions enregistrées) ;
# MIN_TOTAL 2347 = mesure sur 144 fichiers (suite complète rejouée, préfixe sc1202, aucun rouge).
# MODELES-MANQUANTS-1202 (2026-12-02) : jobs/passage.test.ts 211 (+2 : formulaire sans catégorie lu comme un e-mail libre, retour Futurlog relevé puis T181) ; MIN_TOTAL 2347 + 2 = 2349.
# F9-TICKET-RETOUR-1202 (2026-12-02) : fichiers neufs jobs/gestes-retour.test.ts 12 (préparation, ticket F9 puis T180, P1, alerte du colis revenu) et store/migration-0080.test.ts 3 ; MIN_TOTAL 2349 + 15 = 2364.
# NOMS-PRODUITS-SKU-1202 (2026-12-02) : fichiers neufs store/variantes-shopify.test.ts 6 et store/migration-0081.test.ts 3 ; application/lib/logistique-rendu.spec.ts 5 (+1) ; MIN_TOTAL 2364 + 10 = 2374 (suite complète rejouée sur 148 fichiers, préfixe sku1202 : 2373 passés dont jobs/parcours/retours-stocks.test.ts 2 sur 3, garde de source du câblage des lecteurs mise à jour puis rejouée seule sur base neuve : 3 sur 3).
# COLIS-BLOQUE-RUPTURE-1202 (2026-12-02) : jobs/passage.test.ts 214 (+3 : fait « stock du produit » posé par le vrai passage, T38 en ombre seule ; ligne C du suivi lu et T7 départagée, jamais en envoi), store/logistique.test.ts 10 (+1 : stockDuProduit sur base) ; MIN_TOTAL 2374 + 4 = 2378.
# APPRENTISSAGE-EQUIPE-1203 (2026-12-03) : jobs/connaissance-boite.test.ts 29 (+9 : question notée, fil d'argent, accusés et modèles du service, sélection) ; MIN_TOTAL 2378 + 9 = 2387 = mesure (suite complète rejouée, préfixe app1203, 148 fichiers, aucun rouge).
# REPRISE-APRES-DEMANDE-1203 (2026-12-03) : fichier neuf jobs/parcours/reprise-t9.test.ts 18 (réponse à T9 relue sur le chemin réel : ombre, envoi, gardes, parité) ; MIN_TOTAL 2387 + 18 = 2405.
# Revue du lot (2026-12-03) : reprise-t9 18 -> 24 (gardes avant A et B, identité, préparation du jour, état du dossier, configuration par défaut) ; MIN_TOTAL 2405 + 6 = 2411.
# PIECE-JOINTE-OMBRE-PERSISTANCE (2026-12-03) : jobs/ombre-humain.test.ts 143 (+4 : ligne du rejeu complet par le vrai routeur, câblage), scripts/rapport-rejeu-fil.test.ts 10 (+1, section photo), store/simulations-texte.test.ts 12 (+2, contraintes et chemin réel sur la base) ; MIN_TOTAL 2411 + 7 = 2418.
# SUITE-AUTRE-OMBRE-1203 (2026-12-03) : +7 (cause d'une suite `autre`, levée en ombre seule, règle marquée de la ligne d'ombre).
# CRM-FICHE-EMPREINTE-RELIEE (2026-12-03) : fichier neuf store/empreintes-reliees-base.test.ts 3 (adresses reliées par le client Shopify, nom seul, deux clients) ; MIN_TOTAL 2425 + 3 = 2428.
# TRADUCTION-1215 (2026-12-15) : fichier neuf store/traductions.test.ts 3 (traduction à la collecte avec son coût, chiffre changé jamais gardé, purge à 30 jours) ; MIN_TOTAL 2442 + 3 = 2445.
# ETIQ-FICHE-1218 (2026-12-18) : fichier neuf store/migration-0093.test.ts 6 (étiquette d'une information, candidates, historique, refus) ; MIN_TOTAL 2448 + 6 = 2454 (CI du 2026-12-18 : 2468 passés).
# FIL-FUTURLOG-1218 (2026-12-18) : fichier neuf jobs/tickets-manuels.test.ts 4 (porte, échec, ambigu jamais rejoué, annulation) ; jobs/portail-futurlog.test.ts 9 (fil gardé et rattrapé) ; MIN_TOTAL 2454 + 5 = 2459.
# POURQUOI-LAISSEES-1219 (2026-12-19) : fichier neuf store/causes-laissees.test.ts 6 (sans plancher, la CI échouait) ; jobs/ombre-humain.test.ts 151 ; store/reponses-pretes.test.ts 6 ; MIN_TOTAL 2485 (CI du 2026-12-19 : 2485 passés).
# RELANCE-NOUVEAU-FIL-1219 (2026-12-19) : fichier neuf store/equipe-ailleurs.test.ts 3 (équipe dernière autrice d'un autre fil du demandeur) ; MIN_TOTAL 2485 + 3 = 2488.
# Soirée du 2026-12-19 (PR 49) : fichiers neufs application/lib/droits-rembourser-equipe.spec.ts 6, application/lib/non-expediees-rendu.spec.ts 7, jobs/commandes-non-expediees.test.ts 17, store/remboursements-equipe.test.ts 9 ; MIN_TOTAL + 39.
# FACTURE-AUTO-1221 et suites de la réunion (2026-12-21) : fichier neuf jobs/factures.test.ts 12 ; application/lib/demandes-base.spec.ts +2 (attente de la cliente, notes) ; MIN_TOTAL 2537 + 14 = 2551.
# REGLEES-JUSTES-1222 (2026-12-22) : store/regler-demandes.test.ts 4 (clore, rouvrir, compteurs de bout en bout) ; MIN_TOTAL 2551 + 3 = 2554.
# EMAILS-AUTO-1222 (2026-12-22) : jobs/factures.test.ts 12 devient jobs/emails-auto.test.ts 26 ; fichier neuf application/lib/droits-emails-auto.spec.ts 5 ; MIN_TOTAL 2554 + 14 + 5 = 2573.
# SUITE-FUTURLOG-1222 (2026-12-22) : fichier neuf jobs/parcours/suite-futurlog.test.ts 7 ; plancher de jobs/parcours/redaction-envoi.test.ts relevé à 13 (mesuré) ; MIN_TOTAL 2573 + 7 = 2580.
# LITIGES-FUTURLOG-1222 (2026-12-22) : fichiers neufs store/litiges.test.ts 10, application/lib/litiges-rendu.spec.ts 8, application/lib/droits-litiges.spec.ts 5 ; MIN_TOTAL 2580 + 23 = 2603.
# LITIGES-SUIVI-1223 : application/lib/litiges-rendu.spec.ts 13 (+5), application/lib/droits-litiges.spec.ts 6 (+1) ; MIN_TOTAL 2660 + 6 = 2666.
# RETOURS-REUNION-1223 : jobs/dernier-auteur.test.ts 7 (+1, « Actualiser » et réponse remplacée) ; MIN_TOTAL 2666 + 1 = 2667.
# SPAM-REMONTE-1223 : fichier neuf store/spam.test.ts 2 ; MIN_TOTAL 2667 + 2 = 2669.
# COLIS-IMMOBILE-1223 et SUITE-PORTAIL-1223 : fichiers neufs store/tickets-commande.test.ts 4 et jobs/parcours/suite-portail.test.ts 9 ; jobs/passage.test.ts 218 mesuré (+1) ;
# MIN_TOTAL 2669 + 14 = 2683.
# DOCUMENTS-IA-1223 : fichier neuf jobs/parcours/documents-ia.test.ts 15 (attestation jointe par la voie C, contrôlée au retour, F3 sans clic, une seule nouvelle demande, article manquant sans n°) ; MIN_TOTAL 2683 + 15 = 2698.
# QUESTION-EN-PLUS-1223, FICHIER-NON-RECU-1223 : jobs/parcours/documents-ia.test.ts 15 -> 17, deux cas de plus dans jobs/parcours/redaction-envoi.test.ts ; MIN_TOTAL 2698 + 4 = 2702.
# SUITES-JAMAIS-DEUX-REPONSES, SUITES-RESERVATION-REELLE : fichier neuf jobs/parcours/suites-envoi.test.ts 8, un cas de plus dans jobs/parcours/redaction-envoi.test.ts ; MIN_TOTAL 2702 + 9 = 2711.
# SYNTHESE-TOURNEE-1224 : fichier neuf application/lib/synthese-base.spec.ts 4 ; MIN_TOTAL 2711 + 4 = 2715.
# CLOTURE-SATISFAITE-1225 : fichier neuf jobs/cloture-satisfaite.test.ts 4 ; réponse liée à un remboursement et cliente qui écrit, jobs/gestes-executeur.test.ts + 1 ; MIN_TOTAL 2738 + 5 = 2743.
# PRODUIT-MANQUANT-1228 : jobs/parcours/documents-ia.test.ts 18 (+1, la réponse type de l'équipe part mot pour mot) ; MIN_TOTAL 2743 + 1 = 2744.
# DOCUMENTS-EQUIPE-1228 : fichier neuf jobs/documents-equipe.test.ts 7 (fichier libre, guide et document de la liste, du clic à l'envoi ; pièce ajoutée dans Gmail refusée) ; MIN_TOTAL 2744 + 7 = 2751.
# RENVOI-ARTICLES-1228 : fichier neuf store/brouillons-renvoi.test.ts 4 ; jobs/gestes-executeur.test.ts 119 (+7), application/lib/droits-geste.spec.ts 16 (+3), store/gestes.test.ts 33 (+1) ; MIN_TOTAL 2751 + 15 = 2766 (fichiers ciblés, suite complète non rejouée).
# Alertes du renvoi au clic (RENVOI-ARTICLES-1228) : application/lib/droits-geste.spec.ts 17 (+1) ; MIN_TOTAL 2766 + 1 = 2767.
# SUIVI-RECONNU-1230 : jobs/parcours/redaction-envoi.test.ts 82 (+2) ; MIN_TOTAL 2813 + 2 = 2815.
# LANGUE-CLIENTE-1230 : jobs/parcours/redaction-envoi.test.ts 89 (+7 mesurés, dont 6 parcours de traduction), store/traductions.test.ts 4 (+1) ; MIN_TOTAL 2815 + 8 = 2823.
# SUIVI-CONTREDIT-1230 : jobs/parcours/redaction-envoi.test.ts 90 (+1) ; MIN_TOTAL 2823 + 1 = 2824.
# AVIS-PIECES-1225 : fichier neuf jobs/avis-pieces.test.ts 4 ; MIN_TOTAL 2824 + 4 = 2828.
MIN_TOTAL=2828
# Plancher de tests passés PAR FICHIER, un pour chaque fichier trouvé (mesure du 2026-11-16, Postgres.app 18) ; un fichier sans plancher fait échouer le script.
# Ajouter un fichier sur base = ajouter sa ligne ici (le message d'échec donne le nombre mesuré) et remonter MIN_TOTAL.
plancher_de() {
  case "$1" in
    application/lib/agent-sav.spec.ts) echo 57 ;;
    application/lib/suivi-base.spec.ts) echo 5 ;;
    store/fils-gardes.test.ts) echo 9 ;;
    jobs/avis-pieces.test.ts) echo 4 ;; # AVIS-PIECES-1225
    store/lectures-gardees.test.ts) echo 3 ;;
    store/regler-demandes.test.ts) echo 4 ;;
    store/relance-portail.test.ts) echo 2 ;; # RELANCE-PORTAIL-1225
    application/lib/aujourdhui.spec.ts) echo 27 ;;
    application/lib/chiffres-sav-lecture.spec.ts) echo 23 ;;
    application/lib/contrats-chiffres.spec.ts) echo 54 ;;
    application/lib/echanges-base.spec.ts) echo 8 ;;
    application/lib/avis-action.spec.ts) echo 6 ;;
    application/lib/categorie-jamais-perdue.spec.ts) echo 4 ;;
    application/lib/demandes-base.spec.ts) echo 18 ;;
    application/lib/etiquettes.spec.ts) echo 5 ;; # ETIQUETTES-1225
    application/lib/droits-geste.spec.ts) echo 17 ;;
    application/lib/droits-marche-flux.spec.ts) echo 3 ;;
    application/lib/droits-reglages-actions.spec.ts) echo 10 ;;
    application/lib/droits-remboursement.spec.ts) echo 15 ;;
    application/lib/droits-rembourser-equipe.spec.ts) echo 6 ;;
    application/lib/non-expediees-rendu.spec.ts) echo 7 ;;
    application/lib/droits-connaissance.spec.ts) echo 5 ;;
    application/lib/attentes-coherence.spec.ts) echo 4 ;;
    application/lib/apercu-equipe-base.spec.ts) echo 2 ;;
    application/lib/levee-ticket-base.spec.ts) echo 4 ;;
    application/lib/rattachements.spec.ts) echo 3 ;;
    application/lib/suivi-cliente.spec.ts) echo 7 ;;
    application/lib/demandes-clientes-base.spec.ts) echo 15 ;;
    application/lib/demandes-date-reponse.spec.ts) echo 5 ;;
    application/lib/enquete-lue.spec.ts) echo 5 ;;
    application/lib/exceptions-traitees.spec.ts) echo 4 ;;
    application/lib/lecture-directe.spec.ts) echo 74 ;;
    application/lib/modeles-cartes.spec.ts) echo 2 ;;
    application/lib/simule-base.spec.ts) echo 28 ;;
    application/lib/simule-verifier.spec.ts) echo 5 ;;
    application/lib/liste-verifier-rendu.spec.ts) echo 4 ;;
    application/lib/suite-exception.spec.ts) echo 3 ;;
    application/lib/ventes-agregees.spec.ts) echo 15 ;;
    application/lib/valeur-vide-base.spec.ts) echo 3 ;;
    jobs/commandes-non-expediees.test.ts) echo 17 ;;
    jobs/dernier-auteur.test.ts) echo 7 ;;
    jobs/ecartes.test.ts) echo 2 ;;
    jobs/identite-passage.test.ts) echo 5 ;;
    jobs/jamais-deux-reponses-freres.test.ts) echo 48 ;;
    jobs/jamais-deux-reponses.test.ts) echo 19 ;;
    jobs/main-fil.test.ts) echo 12 ;;
    jobs/juge-ombre.test.ts) echo 6 ;;
    jobs/observations-colis-base.test.ts) echo 4 ;;
    application/lib/mesure-fil-base.spec.ts) echo 4 ;;
    jobs/marketing.test.ts) echo 21 ;;
    application/lib/marketing-contenu-base.spec.ts) echo 9 ;;
    application/lib/desinscription.spec.ts) echo 5 ;;
    jobs/ombre-humain.test.ts) echo 151 ;;
    jobs/cloture-satisfaite.test.ts) echo 4 ;; # CLOTURE-SATISFAITE-1225
    jobs/emails-auto.test.ts) echo 27 ;;
    application/lib/droits-emails-auto.spec.ts) echo 5 ;;
    store/litiges.test.ts) echo 10 ;;
    store/brouillons-renvoi.test.ts) echo 4 ;;
    application/lib/litiges-rendu.spec.ts) echo 13 ;;
    application/lib/droits-litiges.spec.ts) echo 6 ;;
    application/lib/progression-base.spec.ts) echo 4 ;;
    jobs/gestes-executeur.test.ts) echo 119 ;;
    jobs/gestes-tva.test.ts) echo 12 ;;
    jobs/reponse-base-auto.test.ts) echo 9 ;;
    jobs/connaissance-fiches.test.ts) echo 6 ;;
    jobs/connaissance-recherche.test.ts) echo 6 ;;
    jobs/connaissance-boite.test.ts) echo 29 ;;
    jobs/valeurs-relecture.test.ts) echo 8 ;;
    jobs/passage.test.ts) echo 220 ;;
    jobs/porte-t66.test.ts) echo 5 ;;
    jobs/portail-futurlog.test.ts) echo 9 ;;
    jobs/tickets-manuels.test.ts) echo 8 ;;
    jobs/dus-moteur-nouveau.test.ts) echo 2 ;;
    jobs/parcours/conversation.test.ts) echo 34 ;;
    jobs/parcours/documents-ia.test.ts) echo 18 ;;
    jobs/parcours/futurlog.test.ts) echo 23 ;;
    jobs/parcours/gestes.test.ts) echo 38 ;;
    jobs/parcours/premier-clic.test.ts) echo 6 ;;
    jobs/parcours/reponse-futurlog.test.ts) echo 7 ;;
    jobs/parcours/information.test.ts) echo 41 ;;
    jobs/parcours/ombre-reponses.test.ts) echo 12 ;;
    jobs/parcours/produit-defectueux.test.ts) echo 27 ;;
    jobs/parcours/rebond.test.ts) echo 9 ;;
    jobs/parcours/recours.test.ts) echo 5 ;;
    jobs/parcours/redaction.test.ts) echo 18 ;;
    jobs/parcours/redaction-envoi.test.ts) echo 90 ;;
    jobs/parcours/suite-futurlog.test.ts) echo 7 ;;
    jobs/parcours/reprise-t9.test.ts) echo 24 ;;
    jobs/parcours/suites.test.ts) echo 12 ;;
    jobs/parcours/suites-envoi.test.ts) echo 8 ;;
    jobs/parcours/socle.test.ts) echo 31 ;;
    jobs/parcours/validations.test.ts) echo 45 ;;
    jobs/rattacher-clients.test.ts) echo 3 ;;
    jobs/rattraper-categories.test.ts) echo 9 ;;
    jobs/ventes-actualiser.test.ts) echo 17 ;;
    jobs/ventes-catalogue.test.ts) echo 3 ;;
    jobs/ventes-histo.test.ts) echo 33 ;;
    jobs/ventes-isolement.test.ts) echo 25 ;;
    jobs/ventes.test.ts) echo 42 ;;
    jobs/documents-equipe.test.ts) echo 7 ;;
    jobs/verrou-planifie.test.ts) echo 3 ;;
    scripts/rapport-rejeu-fil.test.ts) echo 10 ;;
    scripts/correction-rejeu.test.ts) echo 15 ;;
    scripts/rattraper-dates-messages.test.ts) echo 4 ;;
    store/agent.test.ts) echo 7 ;;
    store/alertes-futurlog.test.ts) echo 4 ;;
    store/appels-ia.test.ts) echo 19 ;;
    store/campagnes.test.ts) echo 17 ;;
    store/campagnes-suggestions.test.ts) echo 3 ;;
    store/campagnes-reclamations.test.ts) echo 8 ;;
    store/categories.test.ts) echo 22 ;;
    store/chiffres-reglages.test.ts) echo 30 ;;
    store/connaissance-candidates.test.ts) echo 4 ;;
    store/connaissance-sante.test.ts) echo 4 ;;
    store/consignes.test.ts) echo 8 ;;
    store/conversations.test.ts) echo 32 ;;
    store/conversations-branchement.test.ts) echo 26 ;;
    store/conversations-levee.test.ts) echo 4 ;;
    store/empreintes-reliees-base.test.ts) echo 3 ;;
    store/enquetes.test.ts) echo 14 ;;
    store/journal-jour.test.ts) echo 15 ;;
    application/lib/synthese-base.spec.ts) echo 4 ;;
    store/valeurs.test.ts) echo 11 ;;
    store/envois-manuels.test.ts) echo 14 ;;
    store/gestes.test.ts) echo 33 ;;
    store/migration-0040.test.ts) echo 2 ;;
    store/migration-0041-0042.test.ts) echo 6 ;;
    store/migration-0043.test.ts) echo 8 ;;
    store/migration-0050.test.ts) echo 21 ;;
    store/migration-0053.test.ts) echo 8 ;;
    store/migration-0054.test.ts) echo 7 ;;
    store/migration-0055.test.ts) echo 7 ;;
    store/migration-0056.test.ts) echo 5 ;;
    store/migration-0057.test.ts) echo 9 ;;
    store/migration-0058.test.ts) echo 7 ;;
    store/migration-0059.test.ts) echo 6 ;;
    store/migration-0060.test.ts) echo 6 ;;
    store/migration-0061.test.ts) echo 8 ;;
    store/migration-0062.test.ts) echo 12 ;;
    store/migration-0063.test.ts) echo 6 ;;
    store/migration-0064.test.ts) echo 4 ;;
    store/migration-0066.test.ts) echo 2 ;;
    store/migration-0067.test.ts) echo 2 ;;
    store/migration-0068.test.ts) echo 9 ;;
    store/migration-0069.test.ts) echo 3 ;;
    store/migration-0075.test.ts) echo 3 ;;
    store/migration-0076.test.ts) echo 3 ;;
    store/migration-0077.test.ts) echo 3 ;;
    store/migration-0078.test.ts) echo 3 ;;
    store/migration-0079.test.ts) echo 3 ;;
    store/migration-0080.test.ts) echo 3 ;;
    store/migration-0081.test.ts) echo 3 ;;
    store/migration-0093.test.ts) echo 6 ;;
    store/variantes-shopify.test.ts) echo 6 ;;
    jobs/gestes-retour.test.ts) echo 12 ;;
    store/logistique.test.ts) echo 10 ;;
    jobs/parcours/retours-stocks.test.ts) echo 3 ;;
    application/lib/logistique-rendu.spec.ts) echo 5 ;;
    store/relances-futurlog.test.ts) echo 6 ;;
    store/constats-lus.test.ts) echo 22 ;;
    store/juge-lignes.test.ts) echo 10 ;;
    store/ombre-humain.test.ts) echo 31 ;;
    store/propositions.test.ts) echo 12 ;;
    store/reponses-pretes.test.ts) echo 6 ;;
    store/causes-laissees.test.ts) echo 7 ;;
    store/equipe-ailleurs.test.ts) echo 3 ;;
    store/rebonds.test.ts) echo 5 ;;
    store/tickets-portail.test.ts) echo 6 ;;
    store/traductions.test.ts) echo 4 ;;
    store/reglages.test.ts) echo 57 ;;
    store/relance-fil.test.ts) echo 7 ;;
    store/remboursements.test.ts) echo 29 ;;
    store/remboursements-equipe.test.ts) echo 9 ;;
    store/reponses-equipe.test.ts) echo 8 ;;
    store/revue-simulations.test.ts) echo 38 ;;
    store/simulations-texte.test.ts) echo 12 ;;
    store/sous-categories.test.ts) echo 9 ;;
    store/spam.test.ts) echo 2 ;;
    store/tickets-commande.test.ts) echo 4 ;;
    jobs/parcours/suite-portail.test.ts) echo 9 ;;
    jobs/parcours/une-reponse-par-demande.test.ts) echo 10 ;;
    store/suivi-reclamation.test.ts) echo 15 ;;
    store/traitement.test.ts) echo 14 ;;
    store/validations.test.ts) echo 20 ;;
    store/ventes-lectures.test.ts) echo 13 ;;
    store/ventes.test.ts) echo 33 ;;
    store/vue-client-base.test.ts) echo 3 ;;
    *) echo "" ;;
  esac
}
ADMIN=${CI_PG_ADMIN_URL:-postgres://postgres:postgres@localhost:5432/postgres}
PREFIXE=${CI_PG_PREFIXE:-ci_base}
RACINE=$(cd "$(dirname "$0")/.." && pwd)
cd "$RACINE" || exit 2

case "$ADMIN" in
  postgres://*@localhost[:/]*|postgres://*@127.0.0.1[:/]*|postgresql://*@localhost[:/]*|postgresql://*@127.0.0.1[:/]*) ;;
  *) echo "CI_PG_ADMIN_URL doit viser localhost ou 127.0.0.1 avec un utilisateur" >&2; exit 2 ;;
esac
# Même serveur, autre base : on remplace le nom après le dernier « / ».
url_de() { printf '%s/%s' "${ADMIN%/*}" "$1"; }

base_jetable() { node scripts/base-jetable.mjs "$1" "$ADMIN" "$2"; }

JOURNAL=$(mktemp -d)
BASE_COURANTE=""
# Sortie normale, échec ou signal : la base en cours est supprimée (une base orpheline survivrait sinon à un script interrompu).
nettoyer() { [ -z "$BASE_COURANTE" ] || base_jetable supprimer "$BASE_COURANTE" || true; rm -rf "$JOURNAL"; }
trap nettoyer EXIT
trap 'exit 130' INT TERM

DOSSIERS=(core connectors jobs store scripts eval application/lib application/components)
for d in "${DOSSIERS[@]}"; do [ -d "$d" ] || { echo "dossier attendu absent : $d" >&2; exit 2; }; done
FICHIERS=()
# grep sortie 1 = aucun fichier (traité plus bas) ; 2 = erreur de lecture, qui n'est plus masquée.
trouves=$(grep -rlE "[A-Z0-9_]+_TEST_DATABASE_URL" "${DOSSIERS[@]}" --include='*.test.ts' --include='*.spec.ts' --include='*.test.tsx' --include='*.spec.tsx' --exclude-dir=node_modules --exclude-dir=.next); g=$?
[ "$g" -le 1 ] || { echo "grep des fichiers sur base en erreur (code $g)" >&2; exit 2; }
while IFS= read -r ligne; do [ -z "$ligne" ] || FICHIERS+=("$ligne"); done < <(printf '%s\n' "$trouves" | sort)
[ "${#FICHIERS[@]}" -gt 0 ] || { echo "aucun fichier de test sur base trouvé" >&2; exit 2; }

printf '%s\n' "${FICHIERS[@]}" | grep -qx 'application/lib/contrats-chiffres.spec.ts' || { echo "ÉCHEC : application/lib/contrats-chiffres.spec.ts absent de la liste des fichiers sur base" >&2; exit 2; }

rc=0
n=0
total=0
for f in "${FICHIERS[@]}"; do
  n=$((n + 1))
  base="${PREFIXE}_$n"
  BASE_COURANTE=$base
  base_jetable creer "$base" || exit 2
  u=$(url_de "$base")
  DATABASE_URL=$u node store/migrer.ts > "$JOURNAL/migration.log" 2>&1 || { echo "migration en échec pour $f"; cat "$JOURNAL/migration.log"; exit 2; }
  # Toutes les variables *_TEST_DATABASE_URL que lit ce fichier pointent vers sa base.
  vars=$(grep -ohE '[A-Z0-9_]+_TEST_DATABASE_URL' "$f" | sort -u)
  envs=()
  for v in $vars; do envs+=("$v=$u"); done
  env "${envs[@]}" node --test "$f" > "$JOURNAL/$n.log" 2>&1
  r=$?
  passes=$(grep -E '^ℹ pass ' "$JOURNAL/$n.log" | awk '{print $3}')
  sautes=$(grep -E '^ℹ skipped ' "$JOURNAL/$n.log" | awk '{print $3}')
  todos=$(grep -E '^ℹ todo ' "$JOURNAL/$n.log" | awk '{print $3}')
  echo "$f : rc=$r pass=${passes:-?} skipped=${sautes:-?} todo=${todos:-0}"
  # Un parcours à todo (jobs/parcours/*, suites CONVERSATION, FUTURLOG, VALIDATIONS, GESTES, INVARIANTS, SUITES_PARCOURS de jobs/parcours/harnais.test.ts) qui passe au vert : Node le rend « ✔ … # SUITE » sans échec.
  if grep -qE '^\s*✔ .* # (CONVERSATION|FUTURLOG|VALIDATIONS|GESTES|INVARIANTS)$' "$JOURNAL/$n.log"; then
    echo "ÉCHEC : $f : todo devenu vert : retirer le todo et monter le plancher"
    grep -E '^\s*✔ .* # (CONVERSATION|FUTURLOG|VALIDATIONS|GESTES|INVARIANTS)$' "$JOURNAL/$n.log" | head -5
    rc=1
  fi
  if [ "$r" -ne 0 ]; then
    grep -E '^\s*✖' "$JOURNAL/$n.log" | head -10
    # Le détail des assertions (valeur attendue et reçue) : sans lui, un rouge de CI ne se diagnostique pas (CI-INSTABLES-1203).
    sed -n '/^✖ failing tests:/,$p' "$JOURNAL/$n.log" | grep -vE '^\s+at ' | head -60
    rc=1
  fi
  total=$((total + ${passes:-0}))
  min=$(plancher_de "$f")
  if [ -z "$min" ]; then
    echo "ÉCHEC : $f n'a pas de plancher dans plancher_de (mesuré : ${passes:-?} tests passés) ; en ajouter un"
    rc=1
  elif [ "${passes:-0}" -lt "$min" ]; then
    echo "ÉCHEC : $f passe ${passes:-0} tests, au moins $min attendus (blocs base sautés ?)"
    rc=1
  fi
  base_jetable supprimer "$base" || rc=1
  BASE_COURANTE=""
done

echo "total=$total pass (plancher $MIN_TOTAL) sur $n fichiers"
if [ "$total" -lt "$MIN_TOTAL" ]; then
  echo "ÉCHEC : $total tests passés au total, au moins $MIN_TOTAL attendus"
  rc=1
fi
echo "rc=$rc"
exit $rc

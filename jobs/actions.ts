// Module d'écriture unique (docs/application.md phase 3, docs/routage.md §4 bis, C1, C2, C10, C14, C16, §6) : SEUL module autorisé à
// écrire dehors (liste blanche, jobs/passage.test.ts) : messages.send de Gmail (connectors/gmail-envoi.ts) et CreateSupportRequest de
// Futurlog (connectors/futurlog-support.ts), plus drafts.delete du brouillon d'un envoi manuel une fois le message parti (connectors/
// gmail-brouillons.ts, supprimerBrouillonManuel : un brouillon dont To est la boîte, relu avant, jamais un message). Ni le passage ni le
// mode brouillon n'envoient rien eux-mêmes.
// Trois temps, tous sous le verrou du passage :
//  1. Planification, à la décision (apresDecision) : mode effectif `envoi` (store/db.ts, modeEffectif), message non bloqué, jamais en
//     rejeu : une ligne envois `planifie` (au_plus_tot = sortie.envoiAuPlusTot), rien n'est écrit dehors. Un ticket F1 est ouvert avant
//     son e-mail T2 (succès : pas d'Error et n° présent ; ambigu, refusé : aucun e-mail, jamais de rejeu).
//  2. Exécution (executerDus), au début d'un passage non rejeu puis après les décisions : chaque `planifie` échu, T1 d'abord puis par
//     échéance, au plus `plafond_envois_passage` envois réels par passage (C14, A0 : le reste attend, sans compteur). Juste avant
//     l'appel : âge de la ligne (au plus ENVOI_PERIME_JOURS après son échéance), réglages relus (arrêt, envoi_actif, mode du flux,
//     disjoncteur : 2 reports au plus, puis annulation et exception, C1 repli A), fenêtre à l'instant même (C2), fil relu (C4 : un
//     message arrivé après la décision annule l'envoi), destinataire relu et contrôlé, prénom relu (son empreinte doit être celle de la
//     décision) ; puis la ligne passe `prevu` (C16, avant l'appel). Un 429 ou une limite de débit de Google n'a rien envoyé (Simon,
//     2026-11-11) : la ligne redevient `planifie` (aucun report C1), on attend le Retry-After (sinon l'attente de quota de
//     connectors/gmail.ts) et on réessaie dans le même passage, REESSAIS_ENVOI_MAX attentes au plus pour tout le passage ; toujours refusé, ou limite quotidienne
//     (pas d'attente) : le passage coupe ses envois, la ligne et les suivantes restent `planifie` pour le passage suivant (jobs/veille.ts alerte
//     au-delà d'un jour ouvré).
//  3. Réconciliation (reconcilier), au début du passage : un envoi `prevu` ou `ambigu` dont notre Message-ID est dans le fil devient
//     `envoye` ; sinon il reste `ambigu` (compté comme parti, jamais renvoyé). Un ticket `prevu` (processus coupé pendant l'appel
//     Futurlog) devient `ambigu` avec une exception urgente. Une décision d'envoi effectif d'un passage en échec sans ligne ni exception
//     (processus tué entre la décision et la planification) reçoit l'exception `decision:<id>`.
// Le plafond vit ici, pas dans le routeur : plafondParPassage reste null dans l'Entree (jobs/entree.ts), le rang du fil n'étant pas le
// rang d'envoi. Base : identifiants, codes, empreintes ; le prénom n'est jamais gardé, il est relu dans Shopify à l'envoi.
// Toute issue non nominale (annulation, refus, envoi ambigu, ticket sans e-mail, ligne non replanifiée) écrit AU MOMENT MÊME une exception
// du fil : une décision `exception` à la clé `envoi:<Message-ID>`, `ticket:<id>:<décision>` ou `decision:<id>` (decisionException), sans
// toucher la décision d'origine ni l'état du fil. Une clé par épisode : une ligne reprise garde son id mais change de Message-ID (un ticket
// repris change de décision), donc la nouvelle exception ne remplace jamais l'ancienne. L'issue d'un envoi ou d'un ticket et son exception
// s'écrivent dans une seule transaction. Seules exceptions à la règle : `nouveau_message`, que le message arrivé fait revoir au passage suivant, et
// le refus de limite de Gmail, qui laisse la ligne `planifie` (rien n'est parti, elle repart au passage suivant ; jobs/veille.ts alerte si elle attend).
// Journal : id de fil haché, codes courts.
// Gestes de H12 b (lot D, conception `h12/ecritures.md` §6, §8) : `traiterGestes`, au début de tout passage non rejeu (après les envois manuels) et
// après les décisions, fait avancer les gestes RÉELS confirmés par une personne (store/gestes.ts) : réglages relus (arrêt, position du geste ; repassé
// à « Coupé », un geste non commencé redevient à confirmer), porte de sa réponse (core/gestes.ts porteReponseGeste : fermée, AUCUN geste), faits relus
// juste avant l'appel (fil dans Gmail et en base, suivi Futurlog, commande Shopify ; core/gestes.ts gestePermis), intention écrite avant l'appel (ticket
// `prevu` et n° sur le geste, une transaction), UN appel, issue, exception et réponse planifiée dans une transaction ; une issue inconnue rend le geste
// `ambigu`, jamais rejoué. Appels construits : les tickets F6 et F7 (CreateSupportRequest). H13, lot R : une étape Shopify sans sa preuve du premier
// appel (réglage) passe à une personne (`sans_preuve`) ; avec la preuve, orderCancel et orderCreate attendent le lot X (`executeur_non_construit`) ;
// voie CancelOrder retirée (forme non documentée). Les réponses d'un geste (codes nouveaux : T54, T58) ne
// passent jamais par executerDus (dus() les exclut) : traiterGestes les envoie par executerUn sous la porte du geste, avec le sujet de leur événement
// quand l'e-mail précédent l'annonçait (D10, core/conversation.ts sujetDeSuite).
// Envois manuels (lot L6, docs/application.md §3) : un message écrit dans l'application par un membre de l'équipe n'est pas envoyé par
// l'application ; il est gardé dans un brouillon Gmail marqué (connectors/gmail-brouillons.ts, LIGNE_MANUEL) et enregistré comme intention
// (table envois_manuels, jamais le texte). `traiterManuels`, au début de tout passage non rejeu QUEL QUE SOIT son mode, après la
// réconciliation des envois et avant les envois automatiques : réconcilie les lignes `prevu` ou `ambigu`, clôt les lignes orphelines
// (`brouillon_prevu` sans brouillon), puis envoie chaque ligne `planifie`, les plus anciennes d'abord, avec les mêmes contrôles qu'un envoi
// automatique (brouillon relu, fil relu, destinataire, fenêtre C2, plafond C14 partagé) sauf ceux des décisions automatiques : mode du
// passage, mode du flux, disjoncteur (un message manuel est une décision humaine, hors flux) ; `envoi_manuel_actif` et l'arrêt s'appliquent.
// `prevu` avant l'appel (C16) ; jamais de renvoi d'une issue ambiguë. Exception du fil à la clé `manuel:<Message-ID>`, motifs `manuel_<raison>`.
// Courrier interne (4e section, diffusion) : alertes et récapitulatif vers l'équipe, par le même module, jamais vers un client.
// Modèles (lot L5a) : le contenu est relu à chaque rendu par la source `modeles` (version active en base, sinon fichier : store/modeles.ts),
// à la planification comme juste avant l'envoi ; une version en base invalide lève ErreurModele (rendu impossible, comme un fichier
// invalide), jamais un repli vers le fichier. L'empreinte du contenu rendu est posée avec l'intention `prevu` (envois.modele_empreinte).
import { estCodeNouveau, fichierDuModele, fichierMessage, lirePiece, refuserAPersonnaliser, rendreArticleManquant, rendreMessageDe, rendreNouveauDe, rendreTicketDe, sourceFichiers, ErreurModele } from '../core/modeles.ts';
import type { CodeNouveau } from '../core/catalogue-modeles.ts';
import { CLES_GESTES, PREPARE_PAR_CONSTAT_LU, PREPARE_PAR_SERVICE, articlesManquants, articlesRenvoyes, conclureRenvoi, constatDuSuivi, etapeInitiale, etapeSuivante, gestePermis, horsCommande, leveeDuGesteConclu, lignesDuRenvoi, variantesDuBrouillon, nomTransporteur, porteReponseGeste, positionDeValeur, preparationReelle, preuveAPoser, renvoiMainConforme, reponseDuRenvoi } from '../core/gestes.ts';
import type { ConstatGeste, DetailClos, EtapeGeste, EtatGeste, FaitsFuturlogGeste, FaitsShopifyGeste, FilRelu, IssueEtape, LigneRenvoi, PlafondsGeste, PorteReponse, PositionGeste, PositionFiche, PreuvePremierAppel, Preuves, Suite, TypeGeste } from '../core/gestes.ts';
import { poserPreuveDuPremierClic } from '../store/reglages.ts';
import { numeroDuFait, paragrapheCommandeSeule } from '../core/commande-seule.ts';
import { CODE_REDACTION, FICHIER_REDACTION, FLUX_REDACTION, annonceUneSuite, codeRedactionDe, corpsRedaction, estAnnonceLivraison, estCodeRedaction, estComplement, estNonRetire, estRedactionDeReprise, estReponseType, estSuiteFuturlog, filsRelusDe, paragrapheSuivi, redactionEnvoyable, reponseTardive, suiviAJoindre } from '../core/redaction.ts';
import type { LigneRedactionLue } from '../core/redaction.ts';
import { FAIT_DELAI_PASSE, FLUX_DU_DOCUMENT, REGLE_F3_PIECES_LUES, codeDuDocument, paragrapheDocument, piecesDuDocument, reponseTypeDuDocument, sansDejaRecu } from '../core/documents-ia.ts';
import type { CodeDocument } from '../core/documents-ia.ts';
import { lireRedactionParId, planifierLigneRedaction, reglagesRedactionEnvoi } from '../store/redaction-envoi.ts';
import type { IssuePreuveClic } from '../store/reglages.ts';
import { CLE_RELANCE_CLIENTE, CLE_REPONSE_RECLAMATION, deuxPositionsDeValeur } from '../core/gestes-positions.ts';
import { estCodeRelance } from '../core/conversation.ts';
import { CLES_PREUVES, CLE_DISJONCTEUR_GESTES, CLE_GESTE_REMBOURSEMENT, CLE_REMBOURSEMENT_PERIMETRE, disjoncteurGestesOuvert, perimetreRemboursementDeValeur, plafondActionDeValeur, plafondRemboursementDeValeur, preuveDeValeur, SANS_PLAFOND } from '../core/gestes-positions.ts';
import type { PerimetreRemboursement, PlafondRemboursement } from '../core/gestes-positions.ts';
import { annulationReserveeAUnePersonne, gesteAConfirmerDeDecision, gesteDeDecision, ficheDeDecision, MOTIF_PHOTOS_DEFAUT_VISIBLES, renvoiDeDecision } from '../core/preparation.ts';
import { apresAnnulation, cheminRemboursement, CONFIRMATION_DE_REGLE, euros, FLUX_DE_REGLE, ficheDansLePerimetre, montantPropose, montantShopify, montantsPourFiche, REFUS_PLAFOND_DURABLES, REGLE_EQUIPE, remboursementPermis, suiteReponse } from '../core/remboursement.ts';
import type { CheminRemboursement } from '../core/remboursement.ts';
import type { LectureMontants, MontantsLus, RefusRemboursement, RegleRemboursement } from '../core/remboursement.ts';
import { ErreurArgumentEcriture, annulerCommande, centimesDe, chercherRenvoi, creerBrouillon, creerRenvoi, lireCommandeGeste, lireRemboursement, lireVariantesRenvoi, lireResultatAnnulation, poserTva, rembourser, tvaPresente } from '../connectors/shopify-ecriture.ts';
import { extraireTva, tvaCanonique } from '../core/tva.ts';
import type { AdresseLue, AnnulationLancee, CommandeGeste, DemandeBrouillon, DemandeRemboursement, DemandeRenvoi, DemandeTva, IssueEcriture, RemboursementRelu, ResultatAnnulation, VarianteRelue } from '../connectors/shopify-ecriture.ts';
import { brouillonDeLaCommande, brouillonsAFaire, brouillonsCoupes, issueBrouillon, reserverBrouillon, tableBrouillonsPresente } from '../store/brouillons-renvoi.ts';
import type { BrouillonRenvoi, IssueDuBrouillon } from '../store/brouillons-renvoi.ts';
import {
  avancerGeste, debutJourParis, gestesAExecuter, gestesDesFils, intentionGeste, leverTicketsDuGeste, noterResultatIntention, preparerGesteReel, rejeterRenvoiMain, rendreGesteAConfirmer, reserverIntentionGeste,
  reserverIntentionRenvoi, reserverTicketGeste, resultatIntention, ticketDuGeste,
} from '../store/gestes.ts';
import type { GesteAExecuter, IssueCreation as IssueCreationGeste, ReservationRenvoi, ReservationTicketGeste } from '../store/gestes.ts';
import { retourAnnonce, variantesDesReferences } from '../store/logistique.ts';
import { creerFiche, ficheDuGeste, ficheSansGesteDuFil, fichesARembourser, fichesFaitesSansReponse, fichesRembourseEnCours, issueRemboursementService, rattacherFicheAnnulation, rendreFicheAUnePersonne, reserverRemboursement, sommeServiceDuJour } from '../store/remboursements.ts';
import type { FicheAExecuter, IssueRattachement, IssueReservation, IssueService } from '../store/remboursements.ts';
import { decisions, passages, tickets as tableTickets } from '../store/schema.ts';
import { gestes as tableGestes } from '../store/schema-gestes.ts';
import { and, eq, sql } from 'drizzle-orm';
import type { PieceJointe, Rendu, SourceModeles } from '../core/modeles.ts';
import { ENLEVEMENT_AU_PLUS_TARD_MIN, envoiPermis, prochainEnvoiManuel, memeJourParis, minutesDansLaJournee, partiesParis } from '../core/route/calendrier.ts';
import { questionHorsT7 } from '../core/question-en-plus.ts';
import { BROUILLONS_BROWX, MESSAGES_ATTENTE, brouillonFerme } from '../core/route/types.ts';
import type { CodeAction, CodeMessage, TicketsCommande } from '../core/route/types.ts';
import { lienSuiviConforme } from '../core/route/lien-suivi.ts';
import { ficheDemandeLePays } from '../core/route/catalogue.ts';
import { nomDuPays } from '../core/route/sources.ts';
import { hmac } from '../core/hachage.ts';
import { piecesDuManuel } from './pieces-manuel.ts';
import { empreinteTexte, lireBrouillon, sansNosBrouillons, supprimerBrouillonManuel, texteDuManuel } from '../connectors/gmail-brouillons.ts';
import type { BrouillonLu } from '../connectors/gmail-brouillons.ts';
import { envoyerCourrier, envoyerAuto, envoyerMarketing, envoyerMessage, nouveauMessageId, trouverEnvoi } from '../connectors/gmail-envoi.ts';
import { marquerFilLu } from '../connectors/gmail-lu.ts';
import { sortirDuSpam } from '../connectors/gmail-spam.ts';
import type { ConfigEnvoi, Courrier, CourrierAuto, CourrierMarketing, DemandeEnvoi } from '../connectors/gmail-envoi.ts';
import { ErreurGmail, accessToken, estLimiteDeDebitEnvoi, estQuotaJournalier, getAttachment, getThread, reessais } from '../connectors/gmail.ts';
import type { FilGmail } from '../connectors/gmail.ts';
import { creerTicket, repondreTicket } from '../connectors/futurlog-support.ts';
import type { DemandeTicket, PieceTicket } from '../connectors/futurlog-support.ts';
import { TAILLE_MAX_OCTETS, formatDe, trierPieces } from '../core/lecture-pieces.ts';
import { ticketsDesCommandes } from '../store/tickets-commande.ts';
import { RELANCES_PORTAIL_PAR_PASSAGE, relancePortail } from '../core/relance-portail.ts';
import { demanderRelancePortail, ticketsEnAttente } from '../store/relance-portail.ts';
import { PROPOSITION_CHOIX } from '../core/choix-cliente.ts';
import { promessesARelire } from '../store/promesses.ts';
import { demanderTicketManuel } from '../store/tickets-manuels.ts';
import { AUTEUR_TICKET_SERVICE, ETATS_PARTIS, texteTicketService, ticketDuService } from '../core/ticket-service.ts';
import type { TicketService } from '../core/ticket-service.ts';
import { AUTEUR_SERVICE, ecrireValidationDuService, nomGenere, validationDuFil, validationIntacteVerrouillee, validerPieces } from '../store/validations.ts';
import type { LigneValidation, ValidationLue } from '../store/validations.ts';
import { clesSuivies, entreesSuivies } from '../core/renvoi.ts';
import { ErreurAuthFuturlog, ErreurFuturlog, indexerParNumero, lireExpeditions } from '../connectors/futurlog.ts';
import type { ConfigFuturlog, ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { ErreurAuthShopify, FENETRE_JOURS, commandeParNom, montantsDeCommande, obtenirJeton } from '../connectors/shopify.ts';
import type { ConfigShopify } from '../connectors/shopify.ts';
import { cleErreurLecture, estFormulaire, estRebond, estReponseAutomatique, hacherId, parserFormulaire } from '../eval/extract.ts';
import { destinataireDe } from '../connectors/gmail-adresses.ts';
import {
  erreurCourte, fluxDeDecision, hacherDemandeur, violationUnique, lirePlafondEnvois, reglagesAvantEcriture, requeteAnnulerEnvoi, requeteEnvoisAReconcilier,
  requeteEnvoisDus, requeteDecisionsSansLigne, requeteIssueEnvoi, requeteIssueTicket, requeteMarquerPrevu, requetePlanifierEnvoi, requeteRendrePlanifie, requeteReporterEnvoi, requeteReserverTicket, requeteTicketsAReconcilier, requeteTicketsCreesSansEmail,
  enregistrerDecision, ecrireDecision, envoisDuFil, etatDuFil, etatFilVerrouille, lireReglagesAlertes, reclamationsOuvertes, requeteAlertesAEnvoyer, requeteReclamerAlertes, requeteRendreAlertes,
} from '../store/db.ts';
import type { AlerteLue, DecisionEntree, Db, IssueEnvoi, IssueTicket, LigneEnvoi, ReglagesAlertes, ReglagesEcriture } from '../store/db.ts';
import { MANUEL_ORPHELIN_MINUTES, requeteAnnulerParPassage, requeteManuelEnAttenteDuFil, requeteCloreOrpheline, requeteIssueManuel, requeteManuelsAReconcilier, requeteManuelsOrphelins, requeteManuelsPlanifies, requeteMarquerManuelPrevu, requetePiecesAdmises, requeteRendrePlanifieManuel } from '../store/envois-manuels.ts';
import type { FicheAttendue, PieceAdmise } from '../store/envois-manuels.ts';
import type { IssueManuel } from '../store/envois-manuels.ts';
import { faitsFreresDeLEnvoi, faitsFreresDuManuel, filsReprisSansNumero, motifFreres } from '../store/relance-fil.ts';
import type { FaitsFreres } from '../store/relance-fil.ts';
import { echeancesOuvertes, gelerSiConversation, libererEnvoi, lireConversation, produireEnvoi, produireTicket, reserverEnvoi } from '../store/conversations.ts';
import type { RefusReservation } from '../store/conversations.ts';
import { appliquerConstatsLus } from '../store/constats-lus.ts';
import type { BilanConstatsLus } from '../store/constats-lus.ts';
import { suivreReclamationsLivrees } from '../store/suivi-reclamation.ts';
import { CODES_RELANCES, FLUX_DU_TICKET_RELANCE, relanceDue } from '../core/relance-futurlog.ts';
import type { Piste, ReglagesRelance } from '../core/relance-futurlog.ts';
import { exceptionUnique, faitsRelanceDuTicket, issueRelance, lireReglagesRelance, relancesAReconcilier, reserverRelance, ticketsARelancer } from '../store/relances-futurlog.ts';
import type { ContexteLecture, DemandeReservation, FaitsTicketRelance, IssueRelance, ReservationRelance } from '../store/relances-futurlog.ts';
import { validationsDossier } from '../store/schema.ts';
import { VARIANTE_MANQUANT, VARIANTE_SANS_DELAI, attestationsSures } from '../core/route/pieces.ts';
import { dateLivraisonCitable } from '../core/suivi-transporteur.ts';
import type { ExpeditionGardee, IssueReclamationCampagne, ModePassage, StatutEnvoi, StatutEnvoiManuel } from '../store/schema.ts';
import { MOTIF_ANCRE_RECLAMATION, REGLE_RECLAMATION_CAMPAGNE, intentionsAFaire, reclamationDejaOuverte, requeteIssueIntention, reserverReclamationCampagne } from '../store/campagnes-reclamations.ts';
import type { IntentionReclamation } from '../store/campagnes-reclamations.ts';
import { envoyerTicketsManuels } from './tickets-manuels.ts';
import { lireModeCron, reglagesEnvoiManuel, reglagesOuverts, requeteParametre } from '../store/db.ts';
import type { ReglagesEnvoiManuel } from '../store/db.ts';
import { controlerFilManuel, sansBrouillons } from './envoi-manuel.ts';
import { relireFreres } from './freres-gmail.ts';
import type { SigneFrere } from './freres-gmail.ts';
import { analyserFil, aucuneActionHorsRouteur, deLEquipe, deNotreCoteBrut, dernierRemerciementSeul, derniereDate, dernierMotDeLEquipeLu, estAdresseBrowX, estNotreEnvoi, etatFuturlog, exceptionHorsRouteur, joursOuvresDepuis, joursOuvresDepuisDate, nosEnvois, texteDuMessage, texteOuObjet } from './entree.ts';
import { traductionEnvoiReelle } from './traduction-envoi.ts';
import type { TraductionEnvoi } from './traduction-envoi.ts';
import { langueDeReponse } from '../core/langue-envoi.ts';
import type { LangueEnvoi } from '../core/langue-envoi.ts';
import { COMMANDE_EN_PREPARATION_MAX_JO, ETATS_COLIS_TROP_TARD, IMMOBILE_N_JO, RECENT_N_JO } from '../core/route.ts';
import { numeroDuCas, rendreTicketSimule, variablesMessage } from './brouillons.ts';
import type { ContexteDecision } from './passage.ts';
import { FLUX } from '../core/flux.ts';
import { brouillonsOuverts, codesValides, couperMoteurEnvoi, fluxCoupes, manqueParLignesOuvert, moteurEnvoiOuvert, renvoiSurManqueOuvert, sourceModelesReelle } from '../store/modeles.ts';
import { compteurBase, corpsReponseBase, empreinteEntrees, gardesEnvoiBase, sujetReserveEquipe, traiterParLaBase } from '../core/connaissance-reponse.ts';
import type { CandidateBase, CompteurBase, DepotBase } from '../core/connaissance-reponse.ts';
import { MODELE_REPONSE_BASE } from '../core/connaissance-reponse.ts';
import { appelsReponseBaseDuJour, depotBase, dossierDeDecision, lirePlafondsBase, lirePositionGeste, planifierLigneBase, relireReponseBaseAuto } from '../store/connaissance.ts';
import { enregistrerAppel, lireCouts } from '../store/appels-ia.ts';
import { annulationSansReserve, jugerAnnulation, MODELE_ANNULATION } from '../core/annulation-sure.ts';
import type { ClassifyOptions } from '../core/classify.ts';
import { obstacleAnnulationAuto } from '../store/annulation-auto.ts';
import type { ObstacleAnnulation } from '../store/annulation-auto.ts';
import { nomsDesFormules, stripQuoted } from '../core/anonymize.ts';
import { correctionComplete, documentPourLAdresse, documentsDesFaits, paragrapheFacture } from '../core/facture-service.ts';
import type { DocumentsAEnvoyer } from '../core/facture-service.ts';
import { construireDocument } from '../core/facture.ts';
import type { CommandeDocument, CorrectionFacture, ModeFactures } from '../core/facture.ts';
import { lireCorrectionIa, MODELE_FACTURE_IA } from '../core/facture-ia.ts';
import { dessinerDocument } from '../core/facture-pdf.ts';
import { commandePourDocument, notesDeCommande } from '../connectors/shopify-facture.ts';
import { modeFactures } from '../store/factures.ts';
import type { ClientEnquete } from '../core/enquete.ts';
import { createHash } from 'node:crypto';

const JOUR_MS = 86_400_000;
// NOM-DU-FORMULAIRE-1231 (demande 977) : un formulaire arrive au nom de la boutique (« Brow.X Professionnel ») ; pris pour celui de la cliente, il refusait à l'envoi toute réponse
// qui nomme la marque, déjà acceptée par la rédaction et le juge. Même règle que jobs/entree.ts nomAffichage.
const nomEnTete = (m: FilGmail['messages'][number]): string | null => (estFormulaire(m) ? null : m.de.nom);

// Tickets que ce module ouvre (CreateSupportRequest) : F1 (colis immobile, puis T2), F2 (erreur de préparation, puis T5) et F3 (livré non reçu, puis
// T8), ces deux derniers seulement après une validation humaine du dossier (migration 0038). Au plus un par décision (le routeur n'en pose qu'un).
// F6 et F7 (H12 b) : tickets d'un geste confirmé, ouverts par traiterGestes seul (DepotGestes.reserverTicket), jamais tirés des actions d'une décision.
export type CodeTicketExecute = 'F1' | 'F2' | 'F3';
export const TICKETS_EXECUTES: readonly CodeTicketExecute[] = ['F1', 'F2', 'F3'];
export const ticketDe = (actions: readonly CodeAction[]): CodeTicketExecute | null => TICKETS_EXECUTES.find((t) => actions.includes(t)) ?? null;
// Lot L14 (constat CR2) : une ligne réconciliée est datée de l'heure RÉELLE du message retrouvé dans Gmail (internalDate), jamais de l'instant de la
// réconciliation (sinon une réponse partie à 8 h 05, réconciliée à 14 h, bloquerait à tort une cliente qui a récrit à 8 h 20). Date absente
// (internalDate manquant : 0 au décodage) : undefined, la base prend now() (comme avant).
export const heureReelle = (date: number): Date | undefined => (Number.isFinite(date) && date > 0 ? new Date(date) : undefined);
const NON_COMMUNIQUE = 'non communiquée par le suivi'; // DOCUMENTS-IA-1223 : date ou signature que le suivi ne donne pas (jamais inventée dans le ticket F3)
const FENETRE_RECONCILIATION_JOURS = 60; // comme la fenêtre de lecture des envois (R4)
export const REPORTS_MAX = 2; // C1, repli A : « 2 fois au plus, puis exception » ; le 3e report devient une annulation et une exception
export const REESSAIS_ENVOI_MAX = 2; // attentes (donc nouveaux essais) pour tout le passage, toutes lignes confondues : le job GitHub est tué à 20 minutes
export const ENVOI_PERIME_JOURS = 3; // au-delà (automatique : à partir de au_plus_tot ; manuelle : de sa création), une ligne planifie n'est plus envoyée : annulée, exception (manuelle : comme l'automatique, Simon, 2026-11-12 ; automatique : durée à trancher, docs/application.md §3)

const estBrouillon = (code: string): boolean => (BROUILLONS_BROWX as readonly string[]).includes(code);

export interface LigneDue {
  id: number;
  filId: string;
  messageGmail: string;
  codeMessage: CodeMessage;
  modele: string;
  messageId: string;
  commande: string | null;
  demandeurHache: string | null;
  auPlusTot: Date;
  transporteur: string | null;
  colis: number | null;
  route: string;
  actions: CodeAction[]; // actions de la décision : F1 = un ticket Futurlog est déjà ouvert quand l'e-mail T2 ne part pas
  variante: string | null;
  moteur?: boolean; // lot V4 : décision choisie par le moteur de conversation (decisions.variante = VARIANTE_MOTEUR), soumise à `moteur_envoi` relu à l'envoi
  prenomPresent: boolean;
  prenomHache: string | null;
  reports: number;
  creeLe: Date; // planification de la ligne, dans le passage de la décision (remise à now() à la reprise) : instant de décision de la garde de T11 (gardeTemporelle)
  // K8 (H13, fin) : ligne `BASE`, réponse tirée de la base relue par son id juste avant l'envoi, et dossier de la décision ; absents hors `BASE`.
  reponseBaseId?: number | null;
  dossierId?: number | null;
  redactionId?: number | null; // REDACTION-ENVOI-1220 : ligne `REDACTION`, gabarit de la voie C relu par son id juste avant l'envoi ; absent hors `REDACTION`
  // Lot L5 : code de la décision source (store/db.ts requeteEnvoisDus) ; une relance (T24, T27, core/conversation.ts estCodeRelance) prend le flux de sa
  // question. Absent : celui de la ligne.
  codeDecision?: string | null;
  documentQuestion?: CodeDocument | null; // DOCUMENTS-IA-1223 : relance d'une réponse de l'IA avec document
  langue?: string | null; // LANGUE-CLIENTE-1230 : langue lue par le classifieur (decisions.langue)
}

export interface LigneAReconcilier {
  id: number;
  filId: string;
  statut: StatutEnvoi;
  messageId: string;
  actions: CodeAction[];
  codeMessage: string; // réponse d'attente retrouvée envoyée : son exception (exceptionAttente)
  redactionId?: number | null; // ATTENTE-IA-1222 : réponse de l'IA, son texte dit si elle fait attendre
  demandeurHache: string | null;
}

// Exception du fil, au moment de l'issue : une décision `exception` à la clé `cle` (rejouable sans doublon).
export interface ExceptionEnvoi {
  cle: string;
  filId: string;
  motif: string;
  regle: string;
  urgente: boolean;
  demandeurHache: string | null;
}

// Même forme qu'une sortie du routeur (exceptionHorsRouteur) ; n° extraits vides : l'exception n'alimente ni R4 ni R11 f.
export function decisionException(e: ExceptionEnvoi, passageId: number, versionRouteur: string): DecisionEntree {
  return {
    passageId, filId: e.filId, messageGmail: e.cle, versionRouteur, sortie: { ...exceptionHorsRouteur(e.motif, e.regle), urgente: e.urgente },
    A: null, B: null, tokens: null, demandeurHache: e.demandeurHache, numerosExtraits: [],
  };
}

// Accès à la base (jobs/actions.ts n'écrit que par là) ; implémenté par depotReel, remplacé par un faux dans les tests.
export interface DepotEcriture {
  planifier(l: LigneEnvoi): Promise<number | null>; // null : une ligne du fil et du modèle existe, non reprenable
  dus(maintenant: Date): Promise<LigneDue[]>;
  reglages(flux: string): Promise<ReglagesEcriture>; // relus à chaque appel, jamais gardés
  nosDuFil(filId: string): Promise<{ messageIds: string[]; gmailIds: string[]; attente?: string[] }>; // attente : réponses d'attente (MESSAGES_ATTENTE)
  // Lot L6 : une ligne d'envoi manuel (brouillon_prevu, planifie, prevu) attend sur le fil : true ; lot L7a : seule une ligne `ambigu` (peut-être
  // partie) : 'ambigu' ; aucune : false ; absent : non.
  manuelEnAttente?(filId: string): Promise<boolean | 'ambigu'>;
  // Lot L12, lot L14 : faits des fils frères de la ligne (store/relance-fil.ts, faitsFreresDeLEnvoi : ids, réponses en cours, réponse partie après
  // `depuis`, date du message de la cliente) ; la règle est motifFreres. null : ligne inconnue. Toujours posé par depotReel ; absent : aucun frère.
  faitsFreres?(id: number, depuis: Date): Promise<FaitsFreres | null>;
  // S4-HUMAIN-SANS-NUMERO-DECISION : fils de la même cliente repris par l'équipe sans n° (décision `fil_humain`) depuis `depuis`, rattachés ou non au dossier de ce fil
  // (store/relance-fil.ts, filsReprisSansNumero ; une seule ancre, corrections de la vague 5). Toujours posé par depotReel ; absent : aucun.
  filsReprisSansNumero?(id: number, depuis: Date): Promise<string[]>;
  // Lot L15 : état du fil relu EN BASE juste avant un ticket ou un envoi automatique (l'équipe a pu prendre la main depuis l'application, sans écrire
  // dans Gmail) ; `HUMAIN` annule avec l'exception `envoi_annule_fil_repris`. null : fil inconnu. Toujours posé par depotReel ; absent : non lu.
  etatFil?(filId: string): Promise<string | null>;
  // modeleEmpreinte : contenu du modèle rendu. CONVERSATION-PRODUCTEUR-ENVOI : dans la même transaction, l'envoi est réservé dans la conversation de son
  // dossier (store/conversations.ts reserverEnvoi) ; un refus (conversation gelée, deux questions de suite, sujet déjà pris) ne marque rien et est rendu.
  // suite (D10) : réponse d'un geste, clé de son événement (store/conversations.ts reserverEnvoi) ; absente : sujet du message, comme avant.
  marquerPrevu(id: number, empreinte: string, modeleEmpreinte?: string, suite?: { evenement: string }): Promise<boolean | RefusReservation>;
  rendrePlanifie(id: number): Promise<void>; // refus certain de Google avant tout envoi : `prevu` redevient `planifie`, sans report
  annuler(id: number, detail: string): Promise<void>;
  annulerEtException(id: number, detail: string, e: ExceptionEnvoi): Promise<void>; // une seule transaction
  reporter(id: number): Promise<number>; // report dû à C1 : rend le nombre de reports de la ligne, celui-ci compris
  exception(e: ExceptionEnvoi): Promise<void>;
  issue(id: number, issue: IssueEnvoi, depuis?: readonly StatutEnvoi[]): Promise<void>;
  issueEtException(id: number, issue: IssueEnvoi, e: ExceptionEnvoi, depuis?: readonly StatutEnvoi[]): Promise<void>; // une seule transaction
  aReconcilier(depuis: Date): Promise<LigneAReconcilier[]>;
  // TRAITEES-JUSTES-1225 : réponses de l'IA parties sans retour à l'équipe, dernières de leur demande (store/promesses.ts). Absente : rien n'est rattrapé.
  promessesARelire?(): Promise<{ messageId: string; filId: string; demandeurHache: string | null; codeMessage: string; redactionId: number }[]>;
  // modeleEmpreinte : contenu du ticket rendu. Revue adverse du 2026-11-17 : une seule transaction refuse la réservation si le fil est HUMAIN en base
  // ('fil_repris', tout code) ou si la validation relue (F2, F3) n'est plus `validee` avec le même contenu ('validation_retiree') ; null : ligne
  // (commande, code) déjà là hors `echec`. DOCUMENTS-IA-1223 : validation du service (`id` 0, F3) écrite dans la même transaction que la ligne du ticket ;
  // refusée si l'équipe a déjà validé ou annulé une validation de ce dossier ('validation_retiree').
  reserverTicket(l: {
    passageId: number; decisionId: number; commande: string; codeAction: CodeTicketExecute; modeleEmpreinte: string; filId: string; validation: ValidationLue | null;
  }): Promise<number | null | 'fil_repris' | 'validation_retiree'>;
  // F2, F3 (migration 0038) : validation humaine en cours du fil (store/validations.ts, validationDuFil), relue juste avant le ticket. Toujours posé
  // par depotReel ; absent : aucune validation, donc aucun ticket F2 ni F3.
  validation?(filId: string): Promise<ValidationLue | null>;
  // COLIS-IMMOBILE-1223 : tickets Futurlog de la commande, ceux de l'équipe compris, relus juste avant d'ouvrir F1 (store/tickets-commande.ts). Toujours posée par depotReel.
  ticketsDeLaCommande?(commande: string): Promise<TicketsCommande>;
  issueTicket(id: number, issue: IssueTicket): Promise<void>;
  ticketsAReconcilier(): Promise<{ id: number; filId: string; decisionId: number; demandeurHache: string | null }[]>; // tickets `prevu`
  ticketsCreesSansEmail(): Promise<{ id: number; filId: string; decisionId: number; demandeurHache: string | null }[]>; // tickets `cree` sans ligne envois ni exception
  decisionsSansLigne(depuis: Date): Promise<{ id: number; filId: string; route: string; codeMessage: string | null; demandeurHache: string | null }[]>; // décisions d'envoi sans ligne ni exception
  issueTicketEtException(id: number, issue: IssueTicket, e: ExceptionEnvoi): Promise<void>; // une seule transaction
  // Lot L5 (D-C6, H8) : porte d'une relance de la cliente relue juste avant l'intention : `echeances_actives`, position de `relance_cliente` et version validée du code.
  // Toujours posée par depotReel ; absente : relance refusée (fermé par défaut).
  porteRelance?(code: string): Promise<null | 'relance_coupee' | 'relance_non_validee'>;
  // Lot L5 (D-C4, défaut 6) : porte de T66 relue juste avant l'intention : position de `reponse_reclamation_en_cours` et réclamation de la commande
  // (store/db.ts reclamationsOuvertes, hors cette ligne), puis texte de T66 validé. Toujours posée par depotReel ; absente : T66 refusée.
  porteT66?(id: number, commande: string | null): Promise<null | 'reponse_reclamation_coupee' | 'reclamation_close' | 'reclamation_mail_futurlog_recu' | 'reclamation_deja_repondue' | 'reponse_reclamation_non_validee'>;
  // Lot V4 : positions relues à chaque appel : `moteur_envoi` (avec `moteur_actif`) et brouillons de Brow.X ouverts (`brouillons_ouverts`). Toujours posée par
  // depotReel ; absente : tout fermé (aucun choix du moteur ne part, aucun brouillon ne part).
  portesMoteur?(): Promise<{ moteurEnvoi: boolean; brouillonsOuverts: readonly string[] }>;
  // Moteur partout (2026-11-23), disjoncteur du moteur : repasse `moteur_envoi` en `ombre` (un arrêt, jamais une ouverture). Absent : rien (tests d'avant).
  disjoncterMoteur?(): Promise<void>;
}

export interface OutilsEcriture {
  lireFil(filId: string): Promise<FilGmail>; // sans nos brouillons de test
  envoyer(d: DemandeEnvoi): Promise<{ id: string; threadId: string | null }>;
  // Commande Shopify relue à l'exécution, une lecture par ligne : prénom (le routeur l'a déjà jugé sûr : prenom_present) et date de création
  // (garde d'âge de T10 rejouée, gardeTemporelle) ; null : commande absente.
  // Revue du lot 5 : pour T13, faits relus à l'instant (annulée, remboursée, retour, statut d'expédition ; mêmes définitions que jobs/entree.ts).
  commandeShopify(commande: string): Promise<CommandeRelue | null>;
  suivi(commande: string): Promise<SuiviRelu | null>; // suivi Futurlog relu à l'exécution (T10 à T13, T16) ; null : commande absente (suiviDe)
  creerTicket(d: DemandeTicket): Promise<{ ticket: string; logId: number | null }>;
  // Relance d'un ticket ouvert (ReplySupportRequest, décision de Brow.X du 2026-11-30, relancerFuturlog). Absent : aucune relance réelle (comptée).
  // `pieces` (PIECES-FUTURLOG-1225) : preuves jointes à la réponse.
  repondreTicket?(ticket: string, message: string, pieces?: PieceTicket[]): Promise<{ logId: number | null }>;
  // F2, F3 : contenu d'une pièce validée, relu dans Gmail juste avant le ticket (attachments.get, GET seul, borné à `max` octets). Absent : la
  // pièce est illisible, aucun ticket.
  lirePiece?(messageId: string, attachmentId: string, max: number): Promise<Uint8Array>;
  // FACTURE-SERVICE-0101 : commande relue pour ses documents, et informations de facturation que la cliente écrit (IA, chaque valeur retrouvée dans son message). Absents : aucun document.
  documentCommande?(commande: string): Promise<CommandeDocument | null>;
  correctionFacture?(texte: string): Promise<CorrectionFacture | null>;
  horloge(): Date; // l'instant même, jamais celui du début du passage
  attendre(ms: number): Promise<void>; // attente d'un quota Gmail avant un nouvel essai d'envoi
}

// Ligne d'envoi manuel `planifie` (store/envois-manuels.ts) : jamais le texte, qui vit dans le brouillon `brouillonId`.
export interface LigneManuelle {
  id: number;
  filId: string;
  messageGmail: string; // message client auquel on répond, lu par l'application à l'écriture
  demandeurHache: string; // destinataire attendu
  brouillonId: string | null;
  empreinte: string; // HMAC à clé du texte sans la ligne marqueur
  messageId: string; // Message-ID choisi par nous, avant l'appel (C16)
  creeLe: Date;
  campagneId?: number | null; // lot L15 : ligne d'une campagne (envoi groupé) : garde la fenêtre et les jours ouvrés ; null ou absent : message de dossier
  apresMessage?: string | null; // SUITE-EQUIPE-1221 : message de suite ; dernier message du fil à l'écriture
  filAmbigu?: boolean; // revue L7a : le fil a une autre ligne `ambigu` (ligne planifiée avant L7a) : annulée, jamais envoyée
  fiche?: FicheAttendue | null; // REMBOURSER-ET-PREVENIR-1225 : fiche de remboursement que cette réponse attend
}

export interface LigneManuelleAReconcilier {
  id: number;
  filId: string;
  statut: StatutEnvoiManuel;
  messageId: string;
  demandeurHache: string;
}

// Accès à la base pour les envois manuels ; implémenté par depotManuelReel, remplacé par un faux dans les tests.
export interface DepotManuel {
  reglages(): Promise<ReglagesEnvoiManuel>; // relus à chaque appel, jamais gardés
  planifies(): Promise<LigneManuelle[]>; // `planifie`, les plus anciens d'abord
  marquerPrevu(id: number): Promise<boolean>; // C16 : avant l'appel ; false : la ligne n'est plus `planifie` (annulée par l'équipe)
  rendrePlanifie(id: number): Promise<void>; // refus de limite de débit : rien n'est parti
  annulerEtException(id: number, detail: string, e: ExceptionEnvoi): Promise<void>; // une seule transaction
  issue(id: number, issue: IssueManuel, depuis?: readonly StatutEnvoiManuel[]): Promise<void>;
  issueEtException(id: number, issue: IssueManuel, e: ExceptionEnvoi, depuis?: readonly StatutEnvoiManuel[]): Promise<void>; // une seule transaction
  aReconcilier(depuis: Date): Promise<LigneManuelleAReconcilier[]>; // `prevu` et `ambigu`
  orphelins(avant: Date): Promise<{ id: number; filId: string; messageId: string; demandeurHache: string }[]>; // `brouillon_prevu` jamais liée à un brouillon
  cloreOrpheline(id: number, e: ExceptionEnvoi): Promise<void>; // `echec` (ambigu:intention_sans_resultat) et exception, une seule transaction
  // Lot L12, lot L14 : faits des fils frères de la ligne (store/relance-fil.ts, faitsFreresDuManuel). Toujours posé par depotManuelReel ; absent : aucun frère.
  faitsFreres?(id: number, depuis: Date): Promise<FaitsFreres | null>;
  pieces?(id: number): Promise<PieceAdmise[]>; // DOCUMENTS-EQUIPE-1228 : fichiers choisis par l'équipe pour cette ligne ; absent : aucun
}

export interface OutilsManuel {
  lireBrouillon(id: string): Promise<BrouillonLu | null>; // drafts.get ; null : absent
  supprimerBrouillon(id: string, empreinte: string): Promise<'supprime' | 'absent'>; // drafts.delete après relecture (gmail-brouillons.ts)
  lirePiece?(messageId: string, attachmentId: string, max: number): Promise<Uint8Array>; // FACTURES-1219 : documents joints par l'application
}

export interface OptionsEcriture {
  depot: DepotEcriture;
  outils: OutilsEcriture;
  boite: string;
  plafond: number; // C14 : envois réels (envoyes ou ambigus) par passage
  passageMode: 'ombre' | 'brouillon' | 'envoi'; // plafond du passage : sous un passage hors envoi, rien n'est exécuté
  journal?: (ligne: string) => void;
  modeles?: SourceModeles; // branchement réel : store/modeles.ts (base, sinon fichier) ; absent : fichiers seuls
  manuel?: { depot: DepotManuel; outils: OutilsManuel }; // envois manuels (lot L6) ; absent : `traiterManuels` ne fait rien (le branchement réel le pose toujours)
  // Gestes de H12 b (lot D) ; absent : traiterGestes ne fait rien (le branchement réel le pose toujours). H13 : les preuves du premier appel sont des
  // réglages relus avec la position (DepotGestes.reglages), plus jamais une option.
  gestes?: { depot: DepotGestes; outils: OutilsGestes; passageId: number };
  // ANNULATION-AUTO-1228 : derniers contrôles d'une annulation sans clic. `permise` à la préparation (obstacles en base, puis relecture par l'IA : core/annulation-sure.ts), `obstacle`
  // juste avant la demande à Futurlog. Absent (passage d'une seule conversation, tests d'avant) : un clic.
  annulationSansClic?: {
    permise(d: { commande: string; filId: string; messages: readonly string[]; strict: boolean }): Promise<'permise' | ObstacleAnnulation | 'doute' | 'en_echec'>;
    obstacle(d: { commande: string; filId: string; depuisDecision?: number }): Promise<ObstacleAnnulation | null>;
  };
  // K8 (H13, fin, §3.2) : réponse tirée de la base en position automatique, à la place de T15. Absent (tests d'avant) : rien n'est tenté, T15 part
  // comme avant (compte `base_auto_absent`). Le branchement réel (ecritureReelle) le pose avec le client Claude du service, ou null sans clé.
  reponseBase?: { depot: DepotBase & DepotBaseAuto; client: ClientEnquete | null };
  // REDACTION-ENVOI-1220 : envoi d'un gabarit de la voie C (ligne `REDACTION`) ; absent (tests d'avant) : rien n'est planifié, la demande reste à l'équipe.
  redaction?: DepotRedactionEnvoi;
  // LANGUE-CLIENTE-1230 : réponse automatique traduite dans la langue de la cliente ; absent (tests d'avant) : tout part en français.
  traduction?: TraductionEnvoi;
  // Relances des réclamations Futurlog (décision de Brow.X du 2026-11-30) ; absent (tests d'avant) : relancerFuturlog ne fait rien.
  relances?: DepotRelances;
  // Réclamations des campagnes `message` (L9, voie B, 2026-12-15) ; absent (tests d'avant) : reclamationsCampagnes ne fait rien.
  campagnes?: DepotReclamationsCampagne;
  // FIL-FUTURLOG-1218 : messages écrits à Futurlog par l'équipe depuis le dossier (jobs/tickets-manuels.ts) ; absent : traiterTicketsManuels ne fait rien.
  ticketsManuels?: Db;
}

// Accès à la base des réclamations de campagne (store/campagnes-reclamations.ts) ; implémenté par depotReclamationsCampagneReel, remplacé par un faux dans les tests.
export interface DepotReclamationsCampagne {
  modeCron(): Promise<ModePassage>; // relu à chaque usage ; illisible : la lecture lève (jamais une position supposée)
  aFaire(): Promise<IntentionReclamation[]>;
  dejaOuverte(commande: string): Promise<boolean>;
  // Ancre, ligne tickets `prevu` et intention `reservee`, une transaction (le dépôt pose le passage) ; 'pris' : intention déjà traitée.
  reserver(i: IntentionReclamation, modeleEmpreinte: string): Promise<number | 'deja_ouverte' | 'pris'>;
  issue(id: number, issue: Exclude<IssueReclamationCampagne, 'reservee'>): Promise<boolean>; // écrite une fois ; vrai si écrite
}

// Accès à la base des relances Futurlog (store/relances-futurlog.ts) ; implémenté par depotRelancesReel, remplacé par un faux dans les tests.
export interface DepotRelances {
  reglages(): Promise<ReglagesRelance>; // relus à chaque usage
  candidats(): Promise<number[]>;
  faits(id: number, c: ContexteLecture): Promise<FaitsTicketRelance | null>;
  reserver(id: number, d: Omit<DemandeReservation, 'passageId'>): Promise<ReservationRelance>; // le dépôt pose le passage
  issue(id: number, i: IssueRelance, e?: ExceptionEnvoi): Promise<void>; // issue et exception dans une transaction
  aReconcilier(): Promise<{ id: number; ticketId: number; rang: number; filId: string; demandeurHache: string | null }[]>;
  exceptionUnique(e: ExceptionEnvoi): Promise<boolean>; // écrite une fois par clé
  variablesF2(dossierId: number): Promise<Record<string, string> | null>; // variables saisies à la validation F2 (relance F4)
}

// Plafonds lus pour la réponse automatique tirée de la base : `reponse_base_auto_max_jour` (absent ou retiré : null, rien d'automatique) et les deux
// réglages de la base (absents : 5 et 30). Une valeur illisible lève (aucun appel).
export interface PlafondsBaseAuto { autoMaxJour: number | null; parPassage: number; parJour: number }
export interface DepotBaseAuto {
  position(): Promise<PositionGeste>; // geste_reponse_base relu (illisible : coupé)
  plafonds(): Promise<PlafondsBaseAuto>;
  plafondIa(): Promise<'aucun' | 'ok' | 'quatre_vingts' | 'atteint'>; // plafond mensuel de dépense IA (store/appels-ia.ts lireCouts)
  appelsJour(): Promise<number>; // appels de la base du jour, tout chemin (store/connaissance.ts appelsReponseBaseDuJour)
  dossier(decisionId: number): Promise<number | null>;
  // Ligne `BASE` (store/connaissance.ts planifierLigneBase) : sous verrou, `plafond` au-delà du plafond du jour, null si le message a déjà sa réponse.
  planifierBase(l: LigneEnvoi & { reponseBaseId: number }, plafondJour: number): Promise<number | 'plafond' | null>;
  relire(id: number): Promise<{
    ligne: { chemin: string; jeu: string; issue: string; simulee: boolean; dossierId: number | null; gabarit: string | null; entrees: number[] | null; empreinteEntrees: string | null } | null;
    informations: CandidateBase[]; candidates: number[];
  }>;
}

// REDACTION-ENVOI-1220 (Brow.X, 2026-12-20 : « en fall back avec escalation ») : la voie C a rédigé, pendant le passage réel, un gabarit envoyable pour une
// exception que rien n'a traitée. Position (`redaction_envoi`) et plafond du jour relus à chaque usage (illisibles : fermé) ; la ligne `redactions` relue par
// son id à la planification et juste avant l'envoi.
export interface DepotRedactionEnvoi {
  modeFactures?(): Promise<ModeFactures>; // FACTURE-SERVICE-0101 : réglage `factures_mode`
  reglages(): Promise<{ ouvert: boolean; maxJour: number }>;
  relire(id: number): Promise<LigneRedactionLue | null>;
  // Ligne `REDACTION` (store/redaction-envoi.ts planifierLigneRedaction) : sous verrou, `plafond` au-delà du plafond du jour, null si déjà planifiée.
  planifier(l: Omit<LigneEnvoi, 'codeMessage' | 'modele'> & { redactionId: number }, plafondJour: number, code?: string, relues?: readonly string[]): Promise<number | 'plafond' | null>; // `relues` : UNE-REPONSE-PAR-DEMANDE-1229
}

// --- Gestes de H12 b (lot D) ---
export interface ReglagesGeste {
  position: PositionGeste | null; // null : valeur illisible en base (traitée comme coupée, compte à part)
  arret: boolean; // interrupteur_arret
  envoiManuelActif: boolean; // envoi_manuel_actif
  envoiActif: boolean; // envoi_actif
  disjoncteurGestes: boolean; // disjoncteur_gestes ouvert (H13, correction 10) ; illisible : ouvert
  preuves: Preuves; // preuve_* (H13) ; illisible : non acquise
  plafondJour: number | null; // gestes_max_par_jour (renvoi : renvois_max_par_jour), H13 ; absent ou illisible : null = rien d'automatique
  // H13, fin : les trois plafonds du renvoi (nombre et valeur du jour, même demandeur sur 90 jours), relus à l'intention ; null : non posés (annulation, adresse).
  plafondsRenvoi: PlafondsGeste;
  // Revue de la vague 3 : `manque_prouve_par_lignes` et `renvoi_sur_manque_lignes` ouverts (store/modeles.ts), relus à l'intention d'un renvoi automatique préparé par le service
  // (T64) ; fermé ou illisible : false. Toujours posé par depotGestesReel (vrai hors renvoi : sans objet).
  manqueRenvoiOuvert: boolean;
  modeCron: 'ombre' | 'brouillon' | 'envoi' | null; // mode_cron (préparation réelle seulement hors ombre, correction 5) ; illisible : null = aucune préparation
}
// Réglages du remboursement par le service (H13 §5), relus juste avant chaque fiche ; illisible : coupé, non acquis, aucun plafond.
export interface ReglagesRemboursement {
  position: PositionGeste | null;
  arret: boolean;
  envoiManuelActif: boolean;
  envoiActif: boolean;
  disjoncteurGestes: boolean;
  preuve: boolean; // preuve_refundcreate
  plafondUnite: PlafondRemboursement; // remboursement_auto_max_centimes (`sans_plafond` : aucune limite, posée par l'administration)
  plafondJour: PlafondRemboursement; // remboursement_auto_max_jour_centimes
  versionApi: string | null; // passages.version_api_shopify relue sur la ligne du passage (correction 7), jamais l'environnement
  perimetre: PerimetreRemboursement; // remboursement_perimetre (H13) ; illisible : le défaut étroit (annulations du service)
  // Flux coupés par leur interrupteur (`marche_<flux>`, écran des flux) ; illisible : tous coupés. Une fiche dont la règle appartient à un flux coupé
  // (core/remboursement.ts FLUX_DE_REGLE) n'est jamais remboursée par le service. Absent (doublure) : aucun flux coupé.
  fluxCoupes?: readonly string[];
}
// Issue d'une étape, écrite en UNE transaction : ligne ticket, état du geste, exception du fil, réponse planifiée. Rend vrai si le geste a changé
// (faux : il n'était plus à l'état relu ; le ticket et l'exception sont écrits quand même, la réponse non).
export interface IssueGeste {
  geste: { id: number; etat: EtatGeste; etape: EtapeGeste | null };
  // constatService : constat lu par le service dans le suivi (H13, correction 6) ; commandeRenvoi : n° du renvoi relu dans Shopify (H13, fin).
  apres: Suite & { constatService?: ConstatGeste; commandeRenvoi?: string };
  ticket?: { id: number; issue: IssueTicket };
  exception?: ExceptionEnvoi;
  reponse?: LigneEnvoi;
  // Revue de la vague 4 : exception écrite dans la même transaction si la réponse ne se planifie pas (une ligne du même fil et du même code, non reprenable,
  // existe déjà : T13 du routeur partie, prévue ou ambiguë). Jamais deux réponses, jamais un geste sans suite visible.
  exceptionSiNonPlanifiee?: ExceptionEnvoi;
}
export interface ReponseGesteDue {
  ligne: LigneDue; // codeMessage : un code nouveau (T54, T58), hors de CodeMessage ; rendu par rendreNouveauDe
  // null : aucun geste réel du fil. H13, fin : constat, position, n° et lignes du renvoi (variables de T47 et T48, calculées à l'envoi).
  geste: {
    id: number; type: TypeGeste; confirmePar: string | null; constatPar: string | null; constat?: string | null; position?: PositionFiche;
    commandeRenvoi?: string | null; lignes?: LigneRenvoi[] | null; preparePar?: string | null;
  } | null;
}
export interface DepotGestes {
  aExecuter(): Promise<GesteAExecuter[]>;
  reglages(type: TypeGeste): Promise<ReglagesGeste>; // relus juste avant chaque geste, jamais gardés
  conversationGelee(dossierId: number): Promise<boolean>;
  rendreAConfirmer(id: number, etapeInitiale: EtapeGeste, sansClic?: boolean): Promise<boolean>;
  reserverTicket(g: { id: number; etape: EtapeGeste; filId: string }, ligne: { decisionId: number; commande: string; codeAction: 'F6' | 'F7' | 'F9'; modeleEmpreinte: string }): Promise<ReservationTicketGeste>;
  // F9-TICKET-RETOUR-1202 : un retour de la commande est déjà annoncé chez Futurlog (`retours_futurlog`, relevé des passages). Absente (doublure) : non relu, le
  // geste « retour » est clos sans appel (`retour_non_relu`), jamais un ticket sur une lecture manquante.
  retourAnnonce?(commande: string): Promise<boolean>;
  ticket(id: number): Promise<{ statut: string; ticketFuturlog: string | null } | null>;
  issue(i: IssueGeste): Promise<boolean>;
  reponsesDues(maintenant: Date): Promise<ReponseGesteDue[]>;
  // --- H13, lot X ---
  // Fiche réelle préparée depuis une décision (§4.1) : dossier de la décision relu ; position `auto` bornée par le plafond du jour sous verrou.
  preparer(g: { decisionId: number; filId: string; messageGmail: string; commande: string; type: TypeGeste; voie: GesteAExecuter['voie']; empreinteAdresse?: string | null; paysGarde?: string | null;
    lignes?: readonly LigneRenvoi[]; prepare?: { par: string; le: Date } },
    position: 'confirme' | 'auto', plafond: number | null, maintenant: Date): Promise<(IssueCreationGeste & { position: 'confirme' | 'auto'; motifAttente: string | null }) | 'sans_dossier'>;
  preparerFiche(f: { decisionId: number; commande: string; regle: RegleRemboursement; montants: MontantsLus }): Promise<'creee' | 'existe' | 'sans_dossier'>;
  reserverIntention(g: { id: number; etape: EtapeGeste; commande: string }, appel: 'ordercancel' | 'ordercreate' | 'orderupdate'): Promise<boolean>; // avant l'appel
  noterResultat(gesteId: number, appel: 'ordercancel' | 'ordercreate' | 'orderupdate', resultat: string): Promise<void>;
  resultat(gesteId: number, appel: 'ordercancel' | 'ordercreate' | 'orderupdate'): Promise<string | null>;
  intention(gesteId: number, appel: 'ordercancel' | 'ordercreate' | 'orderupdate'): Promise<{ resultat: string | null; creeLe: Date } | null>; // réconciliation (revue de H13)
  // H13, fin : plafonds du renvoi relus à l'intention sous verrou (store/gestes.ts reserverIntentionRenvoi) ; n° d'un renvoi créé à la main rejeté avec
  // son exception, dans une transaction.
  reserverIntentionRenvoi(g: { id: number; commande: string; demandeurHache: string | null; clic: boolean }, plafonds: PlafondsGeste, valeurCentimes: number | null): Promise<ReservationRenvoi>;
  rejeterRenvoiMain(id: number, numero: string, exception: ExceptionEnvoi): Promise<boolean>;
  // RENVOI-ARTICLES-1228 : identifiants Shopify des références du relevé des variantes ; brouillons de renvoi demandés par l'équipe (store/brouillons-renvoi.ts).
  variantesDesReferences(skus: readonly string[]): Promise<number[]>;
  brouillons: {
    deLaCommande(commande: string): Promise<boolean>; // un brouillon peut encore devenir un colis
    aFaire(): Promise<BrouillonRenvoi[]>;
    couper(): Promise<number>;
    reserver(id: number): Promise<boolean>; // avant l'appel
    issue(id: number, i: IssueDuBrouillon): Promise<void>;
  };
  rattacherFiche(f: { dossierId: number; commande: string; gesteId: number; montants: MontantsLus }): Promise<IssueRattachement>; // propre transaction (correction 2)
  reglagesRemboursement(): Promise<ReglagesRemboursement>;
  fichesARembourser(): Promise<FicheAExecuter[]>;
  fichesSansReponse(): Promise<FicheAExecuter[]>;
  ficheDuGeste(gesteId: number): Promise<FicheAExecuter | null>;
  ficheSansGesteDuFil(filId: string, code: 'T53' | 'T63'): Promise<FicheAExecuter | null>; // T53 ou T63 d'une fiche sans geste remboursée par le service (périmètre réglé, H13)
  sommeDuJour(maintenant: Date): Promise<number>;
  // `decisionConversation` : conversation sûre d'une fiche sans annulation du service, figée à la réservation (migration 0056) ; null sinon.
  reserverRemboursement(id: number, plafondJour: number | null, maintenant: Date, decisionConversation: number | null): Promise<IssueReservation>;
  // Issue de refundCreate (une transaction) et exception du fil.
  issueRemboursement(id: number, i: IssueService, depuis: 'rembourse_en_cours' | 'ambigu', exception?: ExceptionEnvoi): Promise<boolean>;
  // Revue de H13 : refus de la relecture qui ne passera pas seul : la fiche est marquée (jamais reprise par le service) et l'exception écrite, ensemble.
  // Exception absente : demande de l'équipe sans conversation sûre (la fiche rendue se lit sur la page des remboursements, sans exception de fil).
  rendreAUnePersonne(id: number, detail: string, exception?: ExceptionEnvoi): Promise<boolean>;
  fichesEnCours(): Promise<FicheAExecuter[]>; // `rembourse_en_cours`, lues par la réconciliation
  planifierReponse(l: LigneEnvoi): Promise<void>;
  // Lot B (h12/auto-futurlog.md D-F2 a) : colis livré pendant une réclamation F1 (store/suivi-reclamation.ts suivreReclamationsLivrees) : levée sans
  // e-mail sous `suivi_reclamation_livre` = `lever`, sinon une exception. Toujours posée par depotGestesReel ; absente : rien.
  suivreReclamations?(): Promise<{ leves: number; exceptions: number }>;
  // Lot V3a (h12/auto-validations.md D-V3a) : constats lus dans les e-mails de Futurlog (store/constats-lus.ts appliquerConstatsLus) : renvoi préparé ou constat d'adresse posé par le
  // service à la place d'une personne, sous `constat_lu_futurlog` = `oui` et `mode_cron` = `envoi` ; sinon exception `mail_futurlog_a_lire`. Toujours posée par depotGestesReel ; absente : rien.
  appliquerConstatsLus?(): Promise<BilanConstatsLus>;
  // Premier clic vaut preuve (Simon, 2026-11-23) : preuve du premier appel posée après un appel décidé par un clic, réussi et relu conforme (store/reglages.ts
  // poserPreuveDuPremierClic : `oui` sur une clé absente seulement, journal avec l'auteur du clic).
  poserPreuve(preuve: PreuvePremierAppel, auteur: string): Promise<IssuePreuveClic>;
}
export interface OutilsGestes {
  commande(numero: string): Promise<CommandeGeste | null>; // lecture Shopify du geste (connectors/shopify-ecriture.ts lireCommandeGeste)
  // H13, lot X. Lectures : montants d'une commande (fiche de remboursement), résultat d'un job d'annulation, relecture avant refundCreate.
  montants(numero: string): Promise<LectureMontants | null>;
  resultatAnnulation(resultat: string): Promise<ResultatAnnulation | null>;
  remboursementRelu(numero: string): Promise<RemboursementRelu | null>;
  // Écritures (un POST chacune, jamais reprises) : orderCancel, refundCreate.
  annuler(a: { orderId: string; geste: number }): Promise<IssueEcriture<AnnulationLancee>>;
  rembourser(d: DemandeRemboursement): Promise<IssueEcriture<{ refundId: string | null }>>;
  // H13, fin : renvoi déjà créé pour ce geste (source et étiquette `sav-geste-<id>`, lecture) ; orderCreate (un POST, jamais repris).
  chercherRenvoi(geste: number): Promise<string | null>;
  creerRenvoi(d: DemandeRenvoi): Promise<IssueEcriture<{ id: string; numero: string }>>;
  renvoisNotes?(numero: string): Promise<string[]>; // RENVOI-NOTE-0101 : commandes de la même cliente dont la note cite celle-ci (« Renvoi de la 19122 »), lecture
  // RENVOI-ARTICLES-1228 : articles hors de la commande relus par leur variante (lecture) ; draftOrderCreate (un POST, jamais repris : rien n'est expédié).
  variantes(ids: readonly number[]): Promise<VarianteRelue[]>;
  creerBrouillon(d: DemandeBrouillon): Promise<IssueEcriture<{ id: string }>>;
  // FACTURE-1201 : orderUpdate du SEUL attribut `vat_number` (un POST, jamais repris).
  poserTva(d: DemandeTva): Promise<IssueEcriture<{ pose: boolean }>>;
}

// Réponses d'un geste : modèle, clic qui vaut « texte vu » (§8.8 : le clic du geste pour T54, le constat pour T58) et événement de suite (D10).
interface ReponseDeGeste { code: CodeNouveau | 'T13' | 'T170' | 'T180'; vu: 'confirme' | 'constat' | 'remboursement' | 'renvoi'; evenement: (geste: number) => string | null }
const REPONSES_GESTE: Readonly<Record<string, ReponseDeGeste>> = {
  'ticket_f6:accepte': { code: 'T54', vu: 'confirme', evenement: (id) => `modification_confirmee:${id}` }, // SUITE-GESTE-1228
  'attente_constat_f7:futurlog_fait': { code: 'T58', vu: 'constat', evenement: (id) => `modification_confirmee:${id}` },
  // F9-TICKET-RETOUR-1202 (décision 28) : T180 annonce le retour du colis ; elle ne part qu'APRÈS le ticket F9 accepté (le texte s'appuie sur ce ticket).
  'ticket_f9:accepte': { code: 'T180', vu: 'confirme', evenement: (id) => `modification_confirmee:${id}` },
};
// T53 (H13, H12-T53-PLANIFICATION) : annulation remboursée ; elle part sur le fil du geste d'annulation lié à la fiche, sous la porte du remboursement
// (« texte vu » : la fiche validée par une personne, ou « Je l'ai fait dans Shopify ») ; montant = hausse relue, jamais le montant proposé.
const REPONSE_T53: ReponseDeGeste = { code: 'T53', vu: 'remboursement', evenement: (id) => `feu_vert:${id}` };
// T63 (PD-REMBOURSEMENT-AUTO, 2026-11-23) : produit endommagé remboursé par le service (fiche sans geste, conversation sûre) ; même porte, même montant
// (hausse relue) et même suite que T53, jamais T53 (« annulée » serait faux). Toujours lue sur la fiche du fil, jamais sur un geste d'annulation.
const REPONSE_T63: ReponseDeGeste = { code: 'T63', vu: 'remboursement', evenement: (id) => `feu_vert:${id}` };
// T47 et T48 (H13, fin) : renvoi créé, renvoi expédié. « Texte vu » : le clic « Créer le renvoi » sur la fiche qui montre T47, ou le n° d'un renvoi créé à
// la main (`renvoi_cree_main`, la fiche montre T47 avec le champ) ; sinon la porte automatique. Variables calculées à l'envoi (envoyerReponsesGestes).
const REPONSES_RENVOI: readonly [string, ReponseDeGeste & { type: TypeGeste }][] = [
  ['T47', { code: 'T47', vu: 'renvoi', evenement: (id) => `renvoi_cree:${id}`, type: 'renvoi' }],
  ['T64', { code: 'T64', vu: 'renvoi', evenement: (id) => `renvoi_cree:${id}`, type: 'renvoi' }], // lot V2 : même suite que T47, pour le renvoi préparé par le service
  ['T48', { code: 'T48', vu: 'renvoi', evenement: (id) => `renvoi_expedie:${id}`, type: 'renvoi' }],
];
// T13 « trop tard » après F6 (V5-T13-TROP-TARD, h12/auto-validations.md D-V5) : T13 est un code du routeur (CodeMessage), pas un code nouveau ; sa ligne de geste se
// reconnaît à la décision qui la porte (celle du geste, jamais une décision T13 du routeur). Jamais de « texte vu » : la fiche ne montre pas ce texte, donc seule la
// position automatique de l'annulation l'envoie (porteDe(..., false)) ; suite annoncée par T54 : événement `trop_tard:<geste>` (migration 0059).
const REPONSE_T13_TROP_TARD: ReponseDeGeste & { type: TypeGeste } = { code: 'T13', vu: 'constat', evenement: (id) => `trop_tard:${id}`, type: 'annulation' };
// T170 (FACTURE-1201) : n° de TVA ajouté à la commande. Code du routeur, mais JAMAIS planifié par lui (MODELES_OMBRE_SEULE : route du jour = exception) : toute ligne
// T170 est la réponse du geste « tva », envoyée par envoyerReponsesGestes seulement, sous la porte du geste et après l'écriture réussie (ou le n° déjà posé).
const REPONSE_T170: ReponseDeGeste & { type: TypeGeste } = { code: 'T170', vu: 'confirme', evenement: () => null, type: 'tva' };
export const estT170DeGeste = (l: { codeMessage: string }): boolean => l.codeMessage === 'T170';
// T180 (F9-TICKET-RETOUR-1202) : code du routeur en ombre seule (MODELES_OMBRE_SEULE) comme T170 ; toute ligne T180 est la réponse du geste « retour », planifiée
// avec l'issue du ticket F9 accepté, jamais par le routeur : exclue des envois du routeur, envoyée par envoyerReponsesGestes sous la porte du geste.
export const estT180DeGeste = (l: { codeMessage: string }): boolean => l.codeMessage === 'T180';
export const estT13DeGeste = (l: { codeMessage: string; codeDecision?: string | null }): boolean => l.codeMessage === 'T13' && l.codeDecision !== 'T13';
// Flux manquants (Simon, 2026-11-22) : choix du moteur sur un code nouveau du catalogue (T33, T36…) : la décision porte elle-même ce code
// (codeDecision = code de la ligne), sa provenance est le moteur. Ni une réponse de geste (préparée par une autre décision) ni une relance : la ligne passe
// par executerUn (flux de son code, porte moteur_envoi relue), jamais par traiterGestes (sinon reponse_sans_geste).
// Disjoncteur du moteur : motifs d'annulation qui disent que les faits relus avant l'envoi contredisent le choix (core/moteur.ts, jobs/actions.ts suiviPermis).
export const MOTIFS_DISJONCTEUR_MOTEUR: readonly string[] = ['etat_change', 'lien_suivi_change'];
export const estChoixMoteurNouveau = (l: { codeMessage: string; codeDecision?: string | null; moteur?: boolean }): boolean =>
  l.moteur === true && estCodeNouveau(l.codeMessage) && !estCodeRelance(l.codeMessage) && l.codeDecision === l.codeMessage;
const REPONSE_PAR_CODE: ReadonlyMap<string, ReponseDeGeste & { type: TypeGeste }> = new Map([
  ['T54', { ...REPONSES_GESTE['ticket_f6:accepte']!, type: 'annulation' as const }],
  ['T58', { ...REPONSES_GESTE['attente_constat_f7:futurlog_fait']!, type: 'adresse' as const }],
  ['T53', { ...REPONSE_T53, type: 'annulation' as const }],
  ['T63', { ...REPONSE_T63, type: 'annulation' as const }],
  ['T13', REPONSE_T13_TROP_TARD],
  ['T170', REPONSE_T170],
  ['T180', { ...REPONSES_GESTE['ticket_f9:accepte']!, type: 'retour' as const }],
  ...REPONSES_RENVOI,
]);

// Adresse relue dans Shopify : empreinte HMAC à clé (jamais l'adresse en base) et ligne du ticket F7 (en mémoire seulement).
const CHAMPS_ADRESSE = ['address1', 'address2', 'zip', 'city', 'provinceCode', 'countryCode', 'company', 'firstName', 'lastName', 'phone'] as const;
export function empreinteAdresse(a: AdresseLue): string {
  return hmac(JSON.stringify(CHAMPS_ADRESSE.map((c) => (a[c] ?? '').trim().replace(/\s+/g, ' ').toLowerCase())));
}
export function ligneAdresse(a: AdresseLue): string {
  const nom = [a.firstName, a.lastName].filter((x) => x !== null && x.trim() !== '').join(' ');
  return [nom, a.company, a.address1, a.address2, [a.zip, a.city].filter((x) => x !== null && x.trim() !== '').join(' '), a.provinceCode, a.countryCode]
    .map((x) => (x ?? '').replace(/[\s{}[\]]+/g, ' ').trim()).filter((x) => x !== '').join(', ');
}

export interface CommandeRelue {
  prenom: string | null;
  creeeLe: string | null;
  annulee: boolean; // cancelledAt non nul
  remboursement: boolean; // montant remboursé > 0
  retourExistant: boolean; // un retour Shopify, quel que soit son statut
  articleRembourse: boolean; // une ligne dont des unités sont remboursées ou retirées (T16, revue du lot 6 ; même définition que le routeur)
  statutExpedition: string; // displayFulfillmentStatus (C9 : « colisée » suppose UNFULFILLED)
  pays?: string | null; // shippingAddress.countryCodeV2 relu (T51, SOURCE-PAYS-ENVOI) ; jamais gardé en base
}

// --- Suivi relu à l'exécution (T10 à T13 ; lot 3 du 2026-11-16, docs/routage.md §10 q.37 ; T13 : revue du lot 5) ---
// La base ne garde ni le lien de suivi ni l'état : ils sont relus dans Futurlog (GetShipments, lecture seule) juste avant le rendu, ce qui
// revérifie aussi l'état (un colis passé à 90 entre la décision et l'envoi). Arbitrage : relire plutôt que stocker le lien (aucune migration,
// et un lien stocké ne dirait rien de l'état du jour).
export interface SuiviRelu {
  etats: number[]; // état de la commande puis de chaque colis, à l'échelle de etatFuturlog (35 lu 30, 50 lu 55), comme le routeur
  colise: boolean;
  colis: { numeroSuivi: string | null; url: string | null; dateExpedition: string | null; transporteur?: string | null }[]; // dateExpedition : ShippingDate (garde de T11 à l'état 40) ; transporteur : CarrierCode (T58)
  renvoi?: true; // RENVOI-SUIVI-1223 : ces colis sont ceux d'un renvoi (`#19387BIS`), pas ceux de la commande d'origine
}

// Entrées Futurlog d'un n° : null si la commande est absente, a plusieurs entrées ou un code illisible (etatFuturlog, règle du routeur, R14 a).
export function suiviDe(expeditions: ExpeditionFuturlog[] | undefined): SuiviRelu | null {
  const f = etatFuturlog(expeditions);
  if (f === null) return null;
  return { etats: [f.etat, ...f.etatsColis], colise: f.colise, colis: expeditions![0]!.colis.map((c) => ({ numeroSuivi: c.numeroSuivi, url: c.urlSuivi, dateExpedition: c.dateExpedition, transporteur: c.transporteur })) };
}

// Le suivi relu permet-il encore le modèle décidé ? Mêmes ensembles que le routeur (§3.1 lignes A, B, point relais) : T10 commande 1 ou 25,
// ou 30 sans aucun colis, jamais colisée, tous les états dans {1, 25, 30} ; T11 au moins un colis, tous dans {40, 55, 60} ; T12 au moins un
// colis, tous à 70 (un tableau vide ne vaut jamais « tous »). Puis, pour T11 et T12, le lien relu doit être conforme (core/route/lien-suivi.ts).
// T13 (revue du lot 5) : mêmes ensembles que le routeur (ETATS_COLIS_TROP_TARD, importée) : au moins un colis, tous les états dans {30, 40, 55, 60},
// et 30 seulement colisée (30 non colisée : un ticket Futurlog annule encore, T13 serait faux). Aucun lien : T13 n'en a pas. Un état 6 (annulée) sort.
// T16 (revue du lot 6) : comme le routeur, la commande et au moins un colis, tous à 90 (livrés) ; aucun lien.
// T19 (lot 12, délai de livraison) relit les mêmes faits que T11.
// T150 (SUIVI-LIVRE-1126) : comme le routeur, la commande et au moins un colis, tous à 90 (livrés), puis le lien relu conforme (comme T12).
// SUIVI-SANS-LIEN-OUVERTURE (2026-12-03) : T184 (T11 sans lien), T185 (T12 sans lien), T186 (T150 sans lien) relisent les mêmes états que leur voisine, mais la règle du
// lien est INVERSE : le lien relu doit toujours manquer ou être non conforme ; un lien devenu conforme (Futurlog l'a donné depuis la décision) refuse l'envoi
// (`lien_suivi_change`), la voisine avec lien est alors la bonne réponse. T187 (états 40, 55, 60 sans historique de mouvement) : mêmes états que T11, le lien
// n'est jamais une raison de refuser (rendu seulement s'il est conforme, comme T1 et T2) ; le « sans historique » se garde à part (gardeTemporelle, colisSansDate).
type CodeSuiviRelu = 'T10' | 'T11' | 'T12' | 'T13' | 'T16' | 'T19' | 'T150' | 'T184' | 'T185' | 'T186' | 'T187';
export const CODES_SUIVI_SANS_LIEN: readonly string[] = ['T184', 'T185', 'T186']; // lien relu : doit manquer ou être non conforme
const ETATS_SUIVI: Record<CodeSuiviRelu, readonly number[]> = {
  T10: [1, 25, 30], T11: [40, 55, 60], T19: [40, 55, 60], T12: [70], T13: ETATS_COLIS_TROP_TARD, T16: [90], T150: [90],
  T184: [40, 55, 60], T185: [70], T186: [90], T187: [40, 55, 60],
};
// Codes dont l'exécuteur relit le suivi Futurlog avant l'envoi (liste unique : la relecture et suiviPermis ne se désaccordent pas).
export const CODES_SUIVI_RELU: readonly string[] = Object.keys(ETATS_SUIVI);
const estCodeSuiviRelu = (c: string): c is CodeSuiviRelu => CODES_SUIVI_RELU.includes(c);
export function suiviPermis(code: CodeSuiviRelu, s: SuiviRelu | null): { ok: true; lien: string | null } | { ok: false; motif: 'etat_change' | 'lien_suivi_change' } {
  if (s === null || s.etats.length === 0 || !s.etats.every((e) => ETATS_SUIVI[code].includes(e))) return { ok: false, motif: 'etat_change' };
  if (code === 'T13') return s.etats.length >= 2 && (s.etats[0] !== 30 || s.colise) ? { ok: true, lien: null } : { ok: false, motif: 'etat_change' };
  if (code === 'T16') return s.etats.length >= 2 ? { ok: true, lien: null } : { ok: false, motif: 'etat_change' }; // au moins un colis, tous à 90
  if (code === 'T10') {
    const etat = s.etats[0]!;
    const permis = !s.colise && ([1, 25].includes(etat) || (etat === 30 && s.colis.length === 0));
    return permis ? { ok: true, lien: null } : { ok: false, motif: 'etat_change' };
  }
  if (s.colis.length === 0) return { ok: false, motif: 'etat_change' };
  const lien = lienSuiviConforme(s.colis);
  // T184 à T186 : la règle inverse. Un lien conforme relu refuse (la variante avec lien dit la même chose et donne le lien) ; sans lien conforme, rien à rendre.
  if (CODES_SUIVI_SANS_LIEN.includes(code)) return lien.ok ? { ok: false, motif: 'lien_suivi_change' } : { ok: true, lien: null };
  // T187 : le lien conforme est rendu s'il existe, jamais une cause de refus.
  if (code === 'T187') return { ok: true, lien: lien.ok ? lien.lien : null };
  return lien.ok ? { ok: true, lien: lien.lien } : { ok: false, motif: 'lien_suivi_change' };
}

// Gardes temporelles de la décision rejouées à l'instant de l'envoi (revue du lot 3, 2026-11-16) : le routeur les juge à la décision, mais la ligne
// peut partir des jours plus tard (message trop récent au passage de 19 h 30, puis le lendemain 11 h ; lectures en échec jusqu'à ENVOI_PERIME_JOURS). Mêmes seuils
// et mêmes calculs que le routeur (core/route.ts, jobs/entree.ts), à l'instant `maintenant`. Rend le motif d'annulation, ou null.
//  - T10 : au plus COMMANDE_EN_PREPARATION_MAX_JO jour ouvré depuis la création Shopify relue ; date absente ou illisible : annulation.
//  - T11 à l'état 40 (état minimal relu) : moins de RECENT_N_JO jours ouvrés depuis la ShippingDate la plus récente relue ; sans date : annulation.
//  - T11 à 55 ou 60 : l'âge se compte depuis notre première vue de l'état (etatDepuis, en base), que Futurlog ne redonne pas. Le compte en jours
//    ouvrés est additif (âge à l'envoi = âge à la décision + jours ouvrés entre la décision et l'envoi) et la décision exigeait un âge au plus
//    RECENT_N_JO - 1 : l'envoi n'est donc sûr que si aucun jour ouvré ne sépare la décision de l'envoi. Sinon annulation (fermé : une décision du
//    vendredi exécutée le lundi va à l'équipe, même si le mouvement était du jour).
//  - T13 (revue du lot 5), sur l'état RELU : à 40, au plus IMMOBILE_N_JO jours ouvrés depuis la ShippingDate la plus récente (même seuil que la ligne
//    C du routeur ; sans date : annulation) ; colisée (30), 55 ou 60 : l'âge (colisage, première vue de l'état) se compte en base, Futurlog ne le
//    redonne pas : même raisonnement additif que T11, aucun jour ouvré entre la décision et l'envoi. Motif `trop_tard_a_revoir`.
//  - T184 : comme T11 (mouvement récent). T187 : voir le bloc ci-dessous (aucune date apparue à 40, aucun jour ouvré écoulé à 55 et 60).
export function gardeTemporelle(
  code: CodeMessage, suivi: SuiviRelu | null, creeeLe: string | null, decideLe: Date, maintenant: Date,
): 'commande_en_preparation_en_retard' | 'mouvement_plus_recent' | 'trop_tard_a_revoir' | null {
  if (code === 'T13') {
    if (suivi === null || suivi.etats.length === 0) return 'trop_tard_a_revoir';
    if (suivi.etats[0] === 40) {
      const age = joursOuvresDepuisDate(derniereDate(suivi.colis.map((c) => c.dateExpedition)), maintenant);
      return age === null || age > IMMOBILE_N_JO ? 'trop_tard_a_revoir' : null;
    }
    return joursOuvresDepuis(decideLe, maintenant) === 0 ? null : 'trop_tard_a_revoir';
  }
  if (code === 'T10') {
    const age = joursOuvresDepuisDate(creeeLe, maintenant);
    return age === null || age > COMMANDE_EN_PREPARATION_MAX_JO ? 'commande_en_preparation_en_retard' : null;
  }
  // T187 (SUIVI-SANS-LIEN-OUVERTURE) : décidée « sans historique de mouvement ». À 40, l'historique relu est la ShippingDate (même source que le routeur) : une date
  // apparue depuis la décision refuse. À 55 ou 60 il ne se relit pas dans Futurlog (nos observations, etatDepuis, vivent en base) : même raisonnement additif que
  // T11, aucun jour ouvré entre la décision et l'envoi, sinon une observation a pu naître depuis. Motif `mouvement_plus_recent` (le tableau du mouvement a changé).
  if (code === 'T187') {
    if (suivi === null || suivi.etats.length === 0) return 'mouvement_plus_recent';
    if (suivi.etats[0] === 40) return derniereDate(suivi.colis.map((c) => c.dateExpedition)) === null ? null : 'mouvement_plus_recent';
    return joursOuvresDepuis(decideLe, maintenant) === 0 ? null : 'mouvement_plus_recent';
  }
  // T184 (T11 sans lien) garde la garde de mouvement récent de T11 : sans elle, « en cours d'acheminement » partirait sur un mouvement devenu ancien.
  if (code === 'T11' || code === 'T19' || code === 'T184') {
    if (suivi === null || suivi.etats.length === 0) return 'mouvement_plus_recent';
    const age = suivi.etats[0] === 40
      ? joursOuvresDepuisDate(derniereDate(suivi.colis.map((c) => c.dateExpedition)), maintenant)
      : joursOuvresDepuis(decideLe, maintenant) === 0 ? 0 : null;
    return age === null || age >= RECENT_N_JO ? 'mouvement_plus_recent' : null;
  }
  return null;
}

// Mode envoi de bout en bout (store/db.ts, reglagesOuverts) : défini à côté de reglagesAvantEcriture, lu aussi par la fiche de validation.
export { reglagesOuverts };

// C14 : T1 d'abord (l'enlèvement ne attend pas), puis par échéance, puis par id.
export function ordreEnvois(lignes: LigneDue[]): LigneDue[] {
  const rang = (l: LigneDue): number => (l.codeMessage === 'T1' ? 0 : 1);
  return [...lignes].sort((a, b) => rang(a) - rang(b) || a.auPlusTot.getTime() - b.auPlusTot.getTime() || a.id - b.id);
}

const arretGmail = (e: unknown): boolean => e instanceof ErreurGmail && (e.statut === 401 || e.statut === 403);
const arretFuturlog = (e: unknown): boolean => e instanceof ErreurAuthFuturlog;

export interface Ecriture {
  comptes: Record<string, number>;
  apresDecision(c: ContexteDecision): Promise<void>;
  reconcilier(): Promise<void>;
  // Revue de H13 : écritures des actions laissées en cours par un passage mort (aussi appelée par reconcilier) ; au début d'un passage, sous le verrou.
  reconcilierGestes?(): Promise<void>;
  traiterManuels(): Promise<void>; // envois manuels : tout passage non rejeu, quel que soit son mode (lot L6)
  // Réclamations Futurlog des campagnes `message` à case cochée (L9, voie B) : passage `manuels` seulement (jobs/passage.ts executerManuelsSeuls).
  reclamationsCampagnes?(): Promise<void>;
  // FIL-FUTURLOG-1218 : messages de l'équipe à Futurlog (nouveau ticket ou réponse), sous la porte des envois de l'équipe ; tout passage non rejeu.
  traiterTicketsManuels?(): Promise<void>;
  traiterGestes(p?: { apresDecisions?: boolean }): Promise<void>; // `apresDecisions` : fin d'un passage, seul moment d'une annulation sans clic ; gestes de H12 b et leurs réponses : tout passage non rejeu, au début et après les décisions (lot D)
  // Lot L5 (défaut 2) : `relances: false` au début du passage : une relance de la cliente ne part qu'après les décisions du passage (fin), jamais avant
  // qu'un message arrivé entre-temps soit décidé. Absent : toutes les lignes dues.
  executerDus(o?: { relances?: boolean; fil?: string }): Promise<void>; // `fil` : les envois dus de cette seule conversation (passage `fil`)
  // Relances des réclamations Futurlog (décision de Brow.X du 2026-11-30, core/relance-futurlog.ts) : après les décisions du passage (e-mails et portail
  // relus), jamais en rejeu, ni pour un fil ou une campagne. `mailsLus` : lecture Gmail du passage complète ; `depuis` : début du passage.
  relancerFuturlog?(o: { mailsLus: boolean; depuis: Date }): Promise<void>;
  lireMontants?(numero: string): Promise<LectureMontants | null>; // REMBOURSEMENT-PREPARE-1222 (lecture seule, store/remboursement-annonce.ts)
}

// Relecture du fil d'un geste confirmé (`apres` : messages postérieurs au message du geste, hors nos envois ; null : message introuvable, fermé comme un
// message arrivé après). Un accusé de réception automatique de la boutique (estAccuseAutomatique) n'est ni un message de la cliente ni une réponse de
// l'équipe : il n'arrête rien (directive de Simon, 2026-11-23).
export function messagesApresGeste(apres: readonly FilGmail['messages'][number][] | null, boite: string): Pick<FilRelu, 'messageClienteApres' | 'reponseEquipeApres'> {
  return {
    messageClienteApres: apres === null || apres.some((m) => !deNotreCoteBrut(m, boite)),
    reponseEquipeApres: apres !== null && apres.some((m) => deLEquipe(m, boite)),
  };
}

// Relecture du noyau d'une réclamation (noyauTicket) : refus nommés, sans appel. Pour une décision, les motifs d'avant l'extraction du noyau.
type RefusRelecture = 'commande_illisible' | 'commande_deja_traitee' | 'suivi_illisible' | 'etat_change';
const MOTIF_RELECTURE_DECISION: Readonly<Record<RefusRelecture, string>> = {
  commande_illisible: 'ticket_commande_illisible', commande_deja_traitee: 'ticket_commande_deja_traitee', suivi_illisible: 'ticket_suivi_illisible', etat_change: 'ticket_etat_change',
};
const R_CAMPAGNE = REGLE_RECLAMATION_CAMPAGNE;

// État de référence d'une réclamation de campagne : les entrées Futurlog gardées en base au clic (etats_futurlog, réduites : ni lien ni lignes de produits),
// remises dans la forme lue par suiviDe et rendreTicketSimule. null : aucun état gardé (la relecture refuse : `etat_change`).
export function expeditionsDeReference(commande: string, reference: readonly ExpeditionGardee[] | null): ExpeditionFuturlog[] | undefined {
  if (reference === null) return undefined;
  return reference.map((e) => ({
    numero: commande, etat: e.etat, codeEtat: e.codeEtat, lignesCommande: null,
    colis: e.colis.map((c) => ({ transporteur: c.transporteur, numeroSuivi: c.numeroSuivi, urlSuivi: null, dateExpedition: c.dateExpedition, etat: c.etat, codeEtat: c.codeEtat, lignes: null })),
  }));
}

export function creerEcriture(o: OptionsEcriture): Ecriture {
  const journal = o.journal ?? console.log;
  const modeles = o.modeles ?? sourceFichiers;
  // Lot V4 : positions du moteur et des brouillons, relues à chaque usage (jamais gardées en mémoire entre deux lignes) ; absentes : tout fermé.
  const portesMoteur = async (): Promise<{ moteurEnvoi: boolean; brouillonsOuverts: readonly string[] }> =>
    (await o.depot.portesMoteur?.()) ?? { moteurEnvoi: false, brouillonsOuverts: [] };
  const comptes: Record<string, number> = {};
  const compter = (cle: string): void => {
    comptes[cle] = (comptes[cle] ?? 0) + 1;
  };
  let reels = 0; // envois réels de ce passage (envoyes) ; un refus sûr ne compte pas, une issue ambiguë coupe le passage (`coupe`)
  let coupe = false; // interrupteur ou issue ambiguë : plus aucun envoi dans ce passage
  let attentesQuota = 0; // attentes de quota déjà faites par ce passage (REESSAIS_ENVOI_MAX au plus, pas par ligne)
  const reportes = new Set<number>(); // lignes déjà reportées (C1) par ce passage : executerDus tourne deux fois, un seul report
  let levees = 0; // exceptions écrites par ce module : `planifier` ne double pas celle d'une décision qui en a déjà une
  let compteurDeBase: CompteurBase | null = null; // K8 : un seul compteur pour tout le passage (plafond par passage, disjoncteur à 3 échecs), créé à la première T15

  // Exception du fil au moment de l'issue (décision `exception`, store/db.ts enregistrerDecision) ; compte `exception_<motif>`.
  async function lever(e: Omit<ExceptionEnvoi, 'urgente' | 'demandeurHache' | 'regle'> & Partial<Pick<ExceptionEnvoi, 'urgente' | 'demandeurHache' | 'regle'>>): Promise<void> {
    await o.depot.exception({ regle: '§6', urgente: false, demandeurHache: null, ...e });
    levees++;
    compter('exception_envoi');
  }
  // Exception d'une ligne d'envoi (une par épisode : le Message-ID change à chaque planification). Une ligne sans e-mail : si la décision
  // ouvrait un ticket F1 (T2), il est déjà créé, rien ne le suit : urgente, à faire à la main. `parti` : l'e-mail est peut-être parti
  // (issue ambiguë), il ne faut surtout pas le refaire à la main : ce motif reste, urgent sur une ligne F1 (le ticket est ouvert).
  const exceptionLigne = (
    l: Pick<LigneDue, 'id' | 'filId' | 'actions' | 'messageId'> & { demandeurHache?: string | null }, motif: string, regle?: string, parti = false,
  ): ExceptionEnvoi => {
    const ticket = ticketDe(l.actions) !== null; // F1, F2 ou F3 : le ticket est déjà ouvert quand l'e-mail ne part pas
    const base = { cle: `envoi:${l.messageId}`, filId: l.filId, demandeurHache: l.demandeurHache ?? null, regle: regle ?? '§6' };
    return ticket && !parti ? { ...base, motif: 'ticket_ouvert_email_a_faire', urgente: true } : { ...base, motif, urgente: ticket };
  };

  // Réponse d'attente partie (MESSAGES_ATTENTE, lot 5, 2026-11-16) : le modèle dit « notre équipe reviendra vers vous », la demande reste à l'équipe.
  // L'exception s'écrit dans la MÊME transaction que l'issue `envoye` : sinon le dossier sortirait de la file alors que personne n'a répondu. Clé
  // `attente:<Message-ID>` (store/tableau.ts, PREFIXES_EXECUTEUR), une par envoi ; jamais urgente. L'équipe répond depuis l'application
  // (jobs/envoi-manuel.ts, controlerFilManuel : cet envoi ne refuse pas sa réponse).
  // ATTENTE-IA-1222 : de même pour une réponse de l'IA qui annonce une vérification ou un geste (core/redaction.ts annonceUneSuite, texte relu par son id) ;
  // illisible : tenue pour une attente (la demande reste visible, jamais une promesse sans personne).
  // QUESTION-EN-PLUS-1223 : de même pour T7 quand la cliente pose aussi une question à laquelle T7 ne répond pas (`ecrit` : ses messages, relus dans le fil).
  const estAttente = async (l: { codeMessage: string; redactionId?: number | null }, ecrit: () => string): Promise<boolean> => {
    if ((MESSAGES_ATTENTE as readonly string[]).includes(l.codeMessage)) return true;
    if (l.codeMessage === 'T7') return questionHorsT7(ecrit());
    if (!estCodeRedaction(l.codeMessage)) return false;
    const r = l.redactionId == null || o.redaction === undefined ? null : await o.redaction.relire(l.redactionId).catch(() => null);
    return r === null || annonceUneSuite(r);
  };
  // Ses messages depuis notre dernier e-mail, jusqu'à celui auquel nous répondons (`avant` : rang de notre réponse dans le fil, ou sa fin).
  const ecritParLaCliente = (fil: FilGmail, avant: number): string => {
    const lus: string[] = [];
    for (let k = avant - 1; k >= 0 && !deNotreCoteBrut(fil.messages[k]!, o.boite); k--) lus.unshift(texteDuMessage(fil.messages[k]!, o.boite).texte);
    return lus.join('\n\n');
  };
  const exceptionAttente = (l: { messageId: string; filId: string; demandeurHache: string | null; codeMessage: string }): ExceptionEnvoi => ({
    cle: `attente:${l.messageId}`, filId: l.filId, motif: 'reponse_attente_suite_equipe', urgente: false,
    regle: l.codeMessage === 'T7' ? '§3.1 livré non reçu, question en plus (QUESTION-EN-PLUS-1223)' : '§3.1 réponse d\'attente (2026-11-16)',
    demandeurHache: l.demandeurHache,
  });

  // --- 1. Planification ---

  // F1 d'abord (docs/routage.md §5.3 T2 + F1, §6) : ligne tickets `prevu` avant l'appel, une par commande et code ; rend l'id de la ligne
  // seulement si le ticket est créé avec un n° lisible (sinon null). Ambigu : aucun e-mail, jamais de rejeu. Refus sûr : aucun e-mail.
  // Sans e-mail, la décision reste une route d'envoi : l'exception du fil le dit tout de suite (jamais un silence).
  async function ticketSansEmail(c: ContexteDecision, compte: string, o2: { cle?: string; motif?: string; urgente?: boolean } = {}): Promise<null> {
    compter(compte);
    await lever({ cle: o2.cle ?? `decision:${c.decisionId}`, filId: c.filId, motif: o2.motif ?? compte, urgente: o2.urgente ?? false, demandeurHache: c.demandeurHache });
    return null;
  }
  // Ticket créé et rien ne le suit (e-mail non replanifiable, écriture en base en échec) : urgente, à faire à la main. Une clé par épisode
  // du ticket : un ticket `echec` repris par une autre décision a une autre clé, la première exception reste.
  const ticketOuvertSansEmail = (c: ContexteDecision, ticket: number): Promise<void> =>
    lever({ cle: `ticket:${ticket}:${c.decisionId}`, filId: c.filId, motif: 'ticket_ouvert_email_a_faire', urgente: true, demandeurHache: c.demandeurHache });
  // Exception écrite au mieux avant de relancer l'erreur d'origine : si la base est coupée, l'écriture échoue aussi et seul le compte reste.
  const auMieux = (ecrire: Promise<void>): Promise<void> => {
    levees++; // tentée : `planifier` n'en ajoute pas une seconde pour la même décision
    return ecrire.catch(() => compter('exception_non_ecrite'));
  };

  // F2, F3 (migration 0038) : ticket d'un dossier validé par l'équipe. Tout est relu ici, juste avant l'appel, jamais pris de la décision seule :
  //  - la validation du fil (store/validations.ts) : présente, du même code, sans ticket hors `echec` ; sa commande est celle du ticket (un n° retenu
  //    par le routeur qui en diffère : exception, jamais le ticket sur une autre commande) ;
  //  - le fil, relu dans Gmail : le message décidé est celui que l'équipe a vu à la validation, et rien n'est arrivé après lui (un message de la
  //    cliente, de l'équipe ou de nous périme la validation) ;
  //  - F3 : la commande et chacun de ses colis à l'état 90 (livré), relus dans Futurlog (suiviPermis, mêmes ensembles que T16) ;
  //  - F2 et F3 : la commande relue dans Shopify en dernier (ni absente, ni annulée, ni remboursée, ni retour, ni article remboursé) ;
  //  - le rendu : valeurs saisies par l'équipe, texte du message cité (F2) relu dans le fil, transporteur et n° de suivi du colis unique (F3) ;
  //  - chaque pièce : retrouvée dans son message par son rang MIME, relue dans Gmail, de la même taille et du même format (signature du contenu)
  //    qu'à la validation, 5 Mo au plus. Absente, illisible ou changée : aucun ticket.
  // Rend le contenu du ticket, ou le motif de l'exception (rien n'est écrit chez Futurlog).
  async function preparerTicketValide(c: ContexteDecision, code: 'F2' | 'F3'): Promise<{ commande: string; rendu: Rendu; pieces: PieceTicket[]; validation: ValidationLue } | { motif: string }> {
    const ecrite = o.depot.validation === undefined ? null : await o.depot.validation(c.filId);
    const v = ecrite === null && code === 'F3' ? await validationDuService(c) : ecrite;
    if (v === null || v.codeAction !== code) return { motif: 'ticket_sans_validation' };
    if (v.dejaTicket) return { motif: 'ticket_deja_ligne' };
    const retenu = c.sortie.diagnostic.numeroRetenu;
    if (retenu !== null && retenu !== v.commande) return { motif: 'ticket_commande_differente' };
    if (c.messageGmail !== v.messageVu) return { motif: 'validation_perimee' };
    let fil: FilGmail;
    try {
      fil = await o.outils.lireFil(c.filId);
    } catch (e) {
      if (arretGmail(e)) throw e;
      return { motif: 'ticket_fil_illisible' };
    }
    const i = fil.messages.findIndex((m) => m.id === v.messageVu);
    if (i < 0 || i < fil.messages.length - 1) return { motif: 'validation_perimee' };
    const colis = c.expeditions.at(-1)?.colis ?? [];
    if (code === 'F3') {
      let suivi: SuiviRelu | null;
      try {
        suivi = await o.outils.suivi(v.commande);
      } catch (e) {
        if (arretFuturlog(e)) throw e;
        return { motif: 'ticket_suivi_illisible' };
      }
      if (!suiviPermis('T16', suivi).ok || (v.auteur === AUTEUR_SERVICE && suivi?.renvoi === true)) return { motif: 'ticket_etat_change' };
    }
    let rendu: Rendu;
    try {
      const md = await modeles(code); // lecture en base en échec : relancée (planification_en_echec)
      const cite = code === 'F2' ? fil.messages.find((m) => m.id === v.messageCite)?.texte : undefined;
      if (code === 'F2' && (cite === undefined || cite.trim() === '')) return { motif: 'ticket_message_cite_absent' };
      const seul = colis.length === 1 ? colis[0]! : null;
      rendu = rendreTicketDe(code, md, code === 'F2'
        ? { ...v.variables, numero_commande: v.commande, message_client: cite!.trim() }
        : { ...v.variables, numero_commande: v.commande, transporteur: seul?.transporteur, numero_suivi: seul?.numeroSuivi });
    } catch (e) {
      if (!(e instanceof ErreurModele)) throw e;
      return { motif: 'ticket_rendu_impossible' };
    }
    const pieces: PieceTicket[] = [];
    for (const p of v.pieces) {
      const m = fil.messages.find((x) => x.id === p.message);
      const pj = m?.pieces?.find((x) => x.cle === p.partie);
      if (m === undefined || pj === undefined || pj.attachmentId === null || pj.emailJoint) return { motif: 'piece_absente' };
      if (o.outils.lirePiece === undefined) return { motif: 'piece_illisible' };
      let octets: Uint8Array;
      try {
        octets = await o.outils.lirePiece(m.id, pj.attachmentId, TAILLE_MAX_OCTETS);
      } catch (e) {
        if (arretGmail(e)) throw e;
        return { motif: 'piece_illisible' };
      }
      if (octets.byteLength !== p.taille || octets.byteLength > TAILLE_MAX_OCTETS || formatDe(octets) !== p.format) return { motif: 'piece_changee' };
      pieces.push({ nom: p.fichier, contenu: octets });
    }
    // Revue adverse du 2026-11-17 : le fil est relu APRÈS le téléchargement (jusqu'à 3 × 5 Mo) ; un message arrivé pendant (cliente, ou équipe dans
    // Gmail) périme la validation. La validation et l'état HUMAIN posé depuis l'application sont relus dans la réservation même (depotReel).
    try {
      fil = await o.outils.lireFil(c.filId);
    } catch (e) {
      if (arretGmail(e)) throw e;
      return { motif: 'ticket_fil_illisible' };
    }
    if (fil.messages.at(-1)?.id !== v.messageVu) return { motif: 'validation_perimee' };
    // Revue adverse du 2026-11-17, tour 2 : la commande est relue dans Shopify juste avant l'écriture, comme pour T13 et T16. Absente, annulée,
    // remboursée, avec un retour (quel que soit son statut) ou un article remboursé : l'équipe a déjà traité la commande, aucun ticket
    // (`ticket_commande_deja_traitee`). Lecture en échec : aucun ticket (`ticket_commande_illisible`) ; un refus d'accès est relancé. Rien n'est
    // réservé : aucune ligne ticket, la validation n'est pas consommée (store/validations.test.ts).
    let lue: CommandeRelue | null;
    try {
      lue = await o.outils.commandeShopify(v.commande);
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      return { motif: 'ticket_commande_illisible' };
    }
    if (lue === null || lue.annulee || lue.remboursement || lue.retourExistant || lue.articleRembourse) return { motif: 'ticket_commande_deja_traitee' };
    return { commande: v.commande, rendu, pieces, validation: v };
  }

  // DOCUMENTS-IA-1223 (Simon, 2026-12-23 : « vérifier qu'il soit complété avant de faire les actions, je veux plus d'autonomie ») : F3 sans clic, seulement quand la décision
  // porte l'attestation demandée, sûre (core/route/pieces.ts attestationsSures, rejoué ici) : formulaire du transporteur, rempli, daté, signé, au nom ou au n° attendu. Elle seule
  // part chez Futurlog, jamais une pièce d'identité ni une attestation ratée. Date et signature : celles du suivi du transporteur, sinon dites non communiquées. Rend une validation PRÊTE (id 0), écrite en base avec la
  // réservation du ticket (`reserverTicket`, une transaction) : une relecture ou une réservation qui échoue ne laisse aucune validation derrière elle.
  async function validationDuService(c: ContexteDecision): Promise<ValidationLue | null> {
    const lecture = c.entree?.pieces;
    const commande = c.sortie.diagnostic.numeroRetenu;
    if (o.outils.lirePiece === undefined || c.sortie.regle !== REGLE_F3_PIECES_LUES) return null;
    if (lecture === undefined || commande === null || c.piecesDecrites === undefined || c.commande?.renvoi === true) return null;
    const { aLire } = trierPieces(c.piecesDecrites);
    const pieces: LigneValidation['pieces'] = [];
    for (const l of attestationsSures(lecture, c.commande?.carrierCode ?? null)) {
      const d = aLire[l.rang - 1];
      if (d === undefined || d.attachmentId === null) return null;
      let octets: Uint8Array;
      try {
        octets = await o.outils.lirePiece(d.messageId, d.attachmentId, TAILLE_MAX_OCTETS);
      } catch (e) {
        if (arretGmail(e)) throw e;
        return null;
      }
      const format = formatDe(octets);
      if (format !== 'jpeg' && format !== 'png' && format !== 'pdf') return null; // formats admis par Futurlog
      const rang = pieces.length + 1;
      pieces.push({ message: d.messageId, partie: d.cle, rang, format, fichier: nomGenere(rang, format), taille: octets.byteLength });
    }
    if (validerPieces(pieces) !== null) return null;
    return {
      id: 0, dossierId: 0, filId: c.filId, codeAction: 'F3', commande, auteur: AUTEUR_SERVICE, messageVu: c.messageGmail, messageCite: null, pieces, creeLe: o.outils.horloge(), dejaTicket: false,
      variables: { date_livraison: dateLivraisonCitable(c.commande?.suiviTransporteur, o.outils.horloge()) ?? NON_COMMUNIQUE, signature_livraison: NON_COMMUNIQUE },
    };
  }

  async function ouvrirTicket(code: CodeTicketExecute, c: ContexteDecision, flux: string): Promise<number | null> {
    let commande: string;
    let r: { rendu: Rendu } | { erreur: string };
    let pieces: PieceTicket[] = [];
    let validation: ValidationLue | null = null;
    if (code === 'F1') {
      const n = numeroDuCas(c);
      if (n === null) return ticketSansEmail(c, 'ticket_sans_commande');
      commande = n;
      try {
        r = rendreTicketSimule('F1', commande, c.expeditions, await modeles('F1')); // lecture en base en échec : relancée (planification_en_echec)
      } catch (e) {
        if (!(e instanceof ErreurModele)) throw e;
        r = { erreur: e.detail };
      }
    } else {
      const p = await preparerTicketValide(c, code);
      if ('motif' in p) return ticketSansEmail(c, p.motif);
      ({ commande, pieces, validation } = p);
      r = { rendu: p.rendu };
    }
    if ('erreur' in r) return ticketSansEmail(c, 'ticket_rendu_impossible');
    if (!reglagesOuverts(await o.depot.reglages(flux))) return ticketSansEmail(c, 'ticket_reglages_fermes');
    // COLIS-IMMOBILE-1223 : l'équipe a pu ouvrir le ticket entre la décision et l'appel ; jamais un second pour la même commande. T2 n'est pas envoyée, l'équipe est prévenue.
    const existant = code === 'F1' || validation?.auteur === AUTEUR_SERVICE ? await o.depot.ticketsDeLaCommande?.(commande) ?? 'aucun' : 'aucun';
    // F3 du service : une réclamation déjà résolue, même ancienne, en appelle à une personne (relecture du 2026-12-23).
    if (existant !== 'aucun' && !(code === 'F1' && existant === 'ancien')) return ticketSansEmail(c, existant === 'inconnu' ? 'ticket_releve_non_lu' : 'ticket_futurlog_existant');
    // Relecture d'exécution du ticket F1 (invariant « relecture avant chaque appel », lot L5) : la décision a lu la commande et le suivi à l'analyse, avant
    // le classement ; juste avant la réservation, la commande est relue dans Shopify et le suivi dans Futurlog (noyauTicket), comparé à l'état DÉCIDÉ.
    // Mêmes motifs qu'avant l'extraction du noyau (L9, voie B) : `ticket_commande_deja_traitee`, `ticket_etat_change`, lectures en échec.
    const n = await noyauTicket({
      code, commande, rendu: r.rendu, pieces, filId: c.filId,
      relecture: code === 'F1' ? { etats: suiviDe(c.expeditions.length === 0 ? undefined : c.expeditions)?.etats ?? null } : null,
      reserver: async () => {
        const reserve = await o.depot.reserverTicket({
          passageId: c.passageId, decisionId: c.decisionId, commande, codeAction: code, modeleEmpreinte: r.rendu.empreinteModele, filId: c.filId, validation,
        });
        if (validation?.id === 0 && typeof reserve === 'number') compter('ticket_valide_par_service');
        return reserve;
      },
      exception: (id, sur) => ({
        cle: `ticket:${id}:${c.decisionId}`, filId: c.filId, motif: sur ? 'ticket_refuse' : 'ecriture_futurlog_ambigue', regle: '§6', urgente: !sur, demandeurHache: c.demandeurHache,
      }),
      issueEnEchec: (id) => ticketOuvertSansEmail(c, id),
    });
    if ('refus' in n) return ticketSansEmail(c, MOTIF_RELECTURE_DECISION[n.refus]);
    // Mêmes motifs que les gardes d'avant la relecture : l'équipe a pris la main, ou annulé (ou refait) la validation, pendant la relecture.
    if ('reservation' in n) {
      if (n.reservation === 'fil_repris') return ticketSansEmail(c, 'envoi_annule_fil_repris');
      if (n.reservation === 'validation_retiree') return ticketSansEmail(c, 'ticket_sans_validation');
      return ticketSansEmail(c, 'ticket_deja_ligne');
    }
    return n.issue === 'cree' ? n.id : null;
  }

  // --- Noyau d'une réclamation Futurlog (L9, voie B, décision de Brow.X du 2026-12-15) ---
  // Partagé par les décisions (ouvrirTicket) et les campagnes `message` (reclamationsCampagnes), sans rien lire d'une décision :
  //  1. relecture (F1 seulement) : la commande relue dans Shopify (une lecture par appel, jamais en cache ; absente, annulée, remboursée ou avec un retour,
  //     mêmes faits que T13 : `commande_deja_traitee`), puis le suivi relu dans Futurlog, comparé à l'état de référence de l'appelant (état décidé, ou état
  //     gardé en base au clic de la campagne ; absent : `etat_change`). Lecture en échec : refus nommé, un refus d'accès est relancé. Rien n'est réservé.
  //  2. réservation par l'appelant (ligne tickets `prevu` AVANT l'appel) ; un refus de réservation est rendu tel quel ;
  //  3. UN appel. Refus sûr : rien n'est créé (`echec`) ; tout le reste (coupure, 5xx, réponse sans n°, erreur inconnue) : `ambigu`, jamais rejoué. Issue et
  //     exception (clé de l'appelant) dans la même transaction : un ticket `ambigu` sans exception ne serait jamais repris ; si elle échoue, le ticket reste
  //     `prevu` et la réconciliation le reprend. Écrite avant de relancer un refus d'accès ;
  //  4. `cree` : issue écrite ; en échec, le ticket existe chez Futurlog mais sa ligne reste `prevu` : l'appelant le signale tout de suite, l'erreur est relancée.
  async function noyauTicket<R>(x: {
    code: CodeTicketExecute; commande: string; rendu: Rendu; pieces: PieceTicket[]; filId: string;
    relecture: { etats: readonly number[] | null } | null;
    reserver(): Promise<number | R>;
    exception(id: number, sur: boolean): ExceptionEnvoi;
    issueEnEchec(id: number): Promise<void>;
  }): Promise<{ refus: RefusRelecture } | { reservation: R } | { id: number; issue: 'cree' | 'echec' | 'ambigu' }> {
    if (x.relecture !== null) {
      let lue: CommandeRelue | null;
      let suivi: SuiviRelu | null;
      try {
        lue = await o.outils.commandeShopify(x.commande);
      } catch (e) {
        if (e instanceof ErreurAuthShopify) throw e;
        return { refus: 'commande_illisible' };
      }
      if (lue === null || lue.annulee || lue.remboursement || lue.retourExistant) return { refus: 'commande_deja_traitee' };
      try {
        suivi = await o.outils.suivi(x.commande);
      } catch (e) {
        if (e instanceof ErreurAuthFuturlog) throw e;
        return { refus: 'suivi_illisible' };
      }
      // RENVOI-SUIVI-1223 : commande renvoyée depuis, la réclamation parlerait du premier colis avec l'état du second.
      if (suivi === null || suivi.renvoi === true || x.relecture.etats === null || suivi.etats.join(',') !== x.relecture.etats.join(',')) return { refus: 'etat_change' };
    }
    const id = await x.reserver();
    if (typeof id !== 'number') return { reservation: id };
    let cree: { ticket: string; logId: number | null };
    try {
      cree = await o.outils.creerTicket({ sujet: x.rendu.objet ?? '', message: x.rendu.corps, commande: x.commande, pieces: x.pieces });
    } catch (e) {
      const sur = e instanceof ErreurFuturlog && e.code !== 'ticket_ambigu';
      const detail = `${sur ? 'refus' : 'ambigu'}:${e instanceof ErreurFuturlog ? e.code : erreurCourte(e)}`.slice(0, 200);
      await o.depot.issueTicketEtException(id, { statut: sur ? 'echec' : 'ambigu', detail, logId: e instanceof ErreurFuturlog && e.logId !== null ? String(e.logId) : null }, x.exception(id, sur));
      compter(sur ? 'ticket_echec' : 'ticket_ambigu');
      compter('exception_envoi');
      levees++;
      journal(`fil ${hacherId(x.filId)} : ticket ${x.code} sans e-mail (${detail})`);
      if (arretFuturlog(e)) throw e;
      return { id, issue: sur ? 'echec' : 'ambigu' };
    }
    try {
      await o.depot.issueTicket(id, { statut: 'cree', ticketFuturlog: cree.ticket, logId: cree.logId === null ? null : String(cree.logId) });
    } catch (e) {
      await auMieux(x.issueEnEchec(id));
      throw e;
    }
    compter('ticket_cree');
    return { id, issue: 'cree' };
  }

  // Réclamations des campagnes `message` à case cochée (L9, voie B, décision de Brow.X du 2026-12-15 ; store/campagnes-reclamations.ts). Passage `manuels`,
  // après la réconciliation. Pour chaque intention écrite au clic, dans l'ordre :
  //  - réclamation F1 déjà là pour la commande (hors `echec`) : `deja_ouverte`, aucun appel (jamais deux F1 pour une commande) ;
  //  - porte : interrupteur levé (sinon arrêt, rien n'est consommé), puis `mode_cron` = envoi ET flux 1 ouvert (reglagesOuverts) ; sinon `simulee`, comptée, aucune
  //    lecture ni appel. Le passage `manuels` est ouvert en ombre : sa piste (passageMode) n'est JAMAIS lue ici ;
  //  - rendu du F1 (n° de commande, colis unique de l'état de référence) ; impossible : `rendu_impossible` ;
  //  - noyau : relecture Shopify et Futurlog contre l'état de référence, porte relue juste avant la réservation (changée : l'intention reste à faire), réservation
  //    ancrée (store/campagnes-reclamations.ts), UN appel ; refus sûr ou issue inconnue : exception à la clé de la cible, jamais rejouée.
  async function reclamationsCampagnes(): Promise<void> {
    const k = o.campagnes;
    if (k === undefined) return;
    const porte = async (): Promise<'arret' | 'reelle' | 'simulee'> => {
      const re = await o.depot.reglages('flux_1');
      if (re.arret) return 'arret';
      return (await k.modeCron()) === 'envoi' && reglagesOuverts(re) ? 'reelle' : 'simulee';
    };
    const finir = async (i: IntentionReclamation, issue: Exclude<IssueReclamationCampagne, 'reservee'>): Promise<void> => {
      if (await k.issue(i.id, issue)) compter(`campagne_reclamation_${issue}`);
      journal(`fil ${hacherId(i.filId)} : réclamation de la campagne ${i.campagneId} : ${issue}`);
    };
    for (const i of await k.aFaire()) {
      if (await k.dejaOuverte(i.commande)) {
        await finir(i, 'deja_ouverte');
        continue;
      }
      const p = await porte();
      if (p === 'arret') return void compter('campagne_reclamation_arret');
      if (p === 'simulee') {
        await finir(i, 'simulee');
        continue;
      }
      const reference = expeditionsDeReference(i.commande, i.reference);
      const etatsReference = suiviDe(reference)?.etats ?? null;
      // Aucun état gardé au clic, ou plusieurs entrées (reliquat) : rien à comparer, comme un état décidé absent (`etat_change`), sans lecture.
      if (etatsReference === null) {
        await finir(i, 'etat_change');
        continue;
      }
      let rendu: Rendu;
      try {
        const r = rendreTicketSimule('F1', i.commande, reference ?? [], await modeles('F1'));
        if ('erreur' in r) {
          await finir(i, 'rendu_impossible');
          continue;
        }
        rendu = r.rendu;
      } catch (e) {
        if (!(e instanceof ErreurModele)) throw e;
        await finir(i, 'rendu_impossible');
        continue;
      }
      const cle = `campagne:${i.campagneId}:${i.filId}`;
      const n = await noyauTicket<'deja_ouverte' | 'pris' | 'porte_changee'>({
        code: 'F1', commande: i.commande, rendu, pieces: [], filId: i.filId,
        relecture: { etats: etatsReference },
        reserver: async () => ((await porte()) === 'reelle' ? k.reserver(i, rendu.empreinteModele) : 'porte_changee'),
        exception: (_id, sur) => ({
          cle, filId: i.filId, motif: sur ? 'ticket_refuse' : 'ecriture_futurlog_ambigue', regle: R_CAMPAGNE, urgente: !sur, demandeurHache: i.demandeurHache,
        }),
        issueEnEchec: () => lever({ cle, filId: i.filId, motif: 'ecriture_futurlog_ambigue', regle: R_CAMPAGNE, urgente: true, demandeurHache: i.demandeurHache }),
      });
      if ('refus' in n) await finir(i, n.refus);
      else if ('reservation' in n) compter(`campagne_reclamation_${n.reservation}`);
      else {
        compter(`campagne_reclamation_ticket_${n.issue}`);
        journal(`fil ${hacherId(i.filId)} : réclamation de la campagne ${i.campagneId} : ticket ${n.issue}`);
      }
    }
  }

  // Toute erreur avant la ligne (réglages ou réservation du ticket illisibles, rendu, base) : la décision est écrite et le fil ne sera pas
  // relu (deja_decide), donc sans exception la cliente n'aurait ni réponse ni signal. Écrite au mieux, puis l'erreur d'origine est relancée.
  async function planifier(c: ContexteDecision): Promise<void> {
    if (c.mode !== 'envoi') return;
    if (c.rejeu) {
      compter('envoi_refuse_rejeu'); // un rejeu relit le passé : il n'écrit jamais dehors
      return;
    }
    const avant = levees;
    try {
      await planifierDecision(c);
    } catch (e) {
      if (levees === avant) await auMieux(lever({ cle: `decision:${c.decisionId}`, filId: c.filId, motif: 'planification_en_echec', demandeurHache: c.demandeurHache }));
      throw e;
    }
  }

  // K8 (H13, fin, §3.2 b) : réponse tirée de la base à la place de T15, en position automatique seulement, après toutes les gardes de la décision.
  // Chaque refus est compté `base_auto_<raison>` et laisse T15 partir comme avant ; une réponse `ok` rend l'id de sa ligne reponses_base et le
  // plafond du jour de l'automatique. Jamais les deux : une ligne par message (index envois_une_reponse_produit, migration 0055).
  async function tenterBase(c: ContexteDecision): Promise<{ reponseBaseId: number; plafondJour: number } | null> {
    const non = (raison: string): null => { compter(`base_auto_${raison}`); return null; };
    const rb = o.reponseBase;
    if (rb === undefined) return non('absent');
    const d = rb.depot;
    if ((await d.position()) !== 'auto') return non('position');
    if (rb.client === null) return non('sans_client');
    const ia = await d.plafondIa().catch(() => null); // illisible : comme aucun plafond
    if (ia !== 'ok' && ia !== 'quatre_vingts') return non('plafond_ia');
    let p: PlafondsBaseAuto;
    try {
      p = await d.plafonds();
    } catch {
      return non('plafonds_illisibles');
    }
    if (p.autoMaxJour === null) return non('sans_plafond');
    if (compteurDeBase === null) compteurDeBase = compteurBase(p.parPassage, await d.appelsJour(), p.parJour);
    else Object.assign(compteurDeBase, { plafond: p.parPassage, plafondJour: p.parJour }); // relus à chaque tentative, jamais gardés
    const e = c.entree;
    if (e === null || e.messages.length === 0) return non('sans_message');
    // Premier message (K8-AUTHENTIFICATION, partie 1) : un seul message de la cliente, aucun envoi sur le fil ; identité (partie 2) : demandeur haché.
    const premierMessage = e.messages.length === 1 && e.fil.messagesSortants === 0;
    if (c.demandeurHache === null) return non('demandeur_non_verifie');
    const texte = stripQuoted(e.messages[0]!.texte);
    if (sujetReserveEquipe(texte) !== null) return non('sujet_reserve');
    const dossierId = await d.dossier(c.decisionId);
    if (dossierId === null) return non('sans_dossier');
    const s = c.sortie;
    const noms = [e.expediteur.nomAffichage, ...nomsDesFormules(texte)].filter((n): n is string => typeof n === 'string' && n !== '');
    const r = await traiterParLaBase(d, rb.client, {
      chemin: 'passage', jeu: 'auto', message: { objet: e.objet, texte }, noms, dossierId,
      admissibilite: { chemin: 'passage', codeMessage: s.codeMessage, motif: s.motif, urgente: s.urgente, etape: s.diagnostic.etape ?? null, reprise: s.diagnostic.reprise !== undefined, texte, premierMessage },
    }, compteurDeBase, compter);
    if (r.etat !== 'ecrit') return null; // compté par traiterParLaBase (base_inadmissible_*, base_plafond*, base_disjoncteur)
    if (r.issue !== 'ok' || r.gabarit == null || r.ligneId === undefined) return non(`issue_${r.issue ?? 'inconnue'}`);
    return { reponseBaseId: r.ligneId, plafondJour: Math.min(p.autoMaxJour, p.parJour) };
  }

  // REDACTION-ENVOI-1220 : gabarit de la voie C retenu par le passage réel pour une exception (c.redaction). Chaque refus est compté
  // `redaction_envoi_<raison>` et ne planifie rien : la décision reste l'exception, à l'équipe (escalade). Planifiée, la ligne retire l'exception de
  // « à traiter » (la ligne d'envoi vaut suite, lue par la vue de l'équipe) ; annulée plus tard, elle y revient, avec l'exception de l'annulation.
  async function planifierRedaction(c: ContexteDecision, { id: redactionId, commande, ticket }: NonNullable<ContexteDecision['redaction']>): Promise<void> {
    const non = (raison: string): void => compter(`redaction_envoi_${raison}`);
    const rd = o.redaction;
    if (rd === undefined) return non('absent');
    const s = c.sortie;
    if (s.route !== 'exception' || s.routeAujourdhui !== 'exception') return non('route');
    const r = await rd.reglages();
    if (!r.ouvert) return non('position');
    if (c.demandeurHache === null) return non('demandeur_non_verifie');
    const l = await rd.relire(redactionId);
    if (l === null || l.filId !== c.filId) return non('ligne_refusee');
    // ESCALIER-REDACTION-1222 : seule une rédaction de reprise (fil repris par l'équipe, la cliente attend) passe le gel ; Gmail est relu avant l'envoi.
    if ((await o.depot.etatFil?.(c.filId)) === 'HUMAIN' && !estRedactionDeReprise(l)) return non('fil_repris');
    const refus = redactionEnvoyable(l);
    if (refus !== null) return non(`refuse_${refus}`);
    // COMMANDE-DATEE-1227 (demande 394) : la commande trouvée par l'adresse n'est jamais celle de la ligne, et l'ancien n° retenu par la décision non plus : l'état relu serait le sien.
    const numero = numeroDuFait(l.faitsCites) !== null ? null : commande ?? numeroDuCas(c) ?? null; // COMMANDE-CONVERSATION-1223 : la commande des faits remis à l'IA d'abord (elle seule porte le texte et le suivi)
    if (corpsRedaction(l.gabarit!, null, numero, []) === null) return non('rendu');
    const ligne = {
      passageId: c.passageId, decisionId: c.decisionId, filId: c.filId, messageGmail: c.messageGmail, messageId: nouveauMessageId(o.boite), demandeurHache: c.demandeurHache,
      commande: numero, auPlusTot: o.outils.horloge(), transporteur: null, colis: null, prenomHache: null, redactionId,
    };
    // TICKET-SERVICE-1225 : la réponse annonce ce ticket : il s'écrit AVANT elle. Refusé (ticket ouvert entre-temps, capture absente), rien ne part, l'équipe le sait.
    if (ticket !== undefined) {
      const issue = await ouvrirTicketService(c, ticket).catch(() => 'en_echec');
      compter(`ticket_service_${ticket.motif}_${issue}`);
      if (issue !== 'planifie') {
        await auMieux(lever({ cle: `ticket:service:${c.messageGmail}`, filId: c.filId, motif: 'ticket_service_impossible', regle: 'TICKET-SERVICE-1225', demandeurHache: c.demandeurHache }));
        return non('ticket');
      }
    }
    let id: number | 'plafond' | null;
    try {
      id = await rd.planifier(ligne, r.maxJour, codeRedactionDe(l), filsRelusDe(l));
    } catch (e) {
      await auMieux(lever({ cle: `decision:${c.decisionId}`, filId: c.filId, motif: 'planification_en_echec', demandeurHache: c.demandeurHache }));
      throw e;
    }
    if (id === 'plafond') return non('plafond_jour');
    if (id === null) return non('non_replanifie');
    compter('envoi_planifie_redaction');
  }

  async function ticketDePreuvePour(filId: string): Promise<boolean> {
    if (o.ticketsManuels === undefined) return false;
    const l = await o.ticketsManuels.execute(sql`select 1 from tickets_manuels t join dossiers_fils df on df.dossier_id = t.dossier_id where df.fil_id = ${filId} and t.auteur = ${AUTEUR_TICKET_SERVICE}
      and t.ticket_cible is null and (t.sujet like '%Erreur de préparation' or t.sujet like '%Produit endommagé à la réception') limit 1`);
    return (l as unknown as unknown[]).length > 0;
  }

  function preuveDesJustificatifs(c: ContexteDecision): TicketService | null {
    const e = c.entree;
    return e == null ? null : ticketDuService({ entree: e, numero: c.sortie.diagnostic.numeroRetenu, intentions: [e.A?.intention, e.B?.intention], maintenant: o.outils.horloge() });
  }

  async function ouvrirTicketService(c: ContexteDecision, t: TicketService): Promise<string> {
    const db = o.ticketsManuels;
    if (db === undefined) return 'absent';
    const [d] = await db.select({ dossierId: decisions.dossierId }).from(decisions).where(eq(decisions.id, c.decisionId)).limit(1);
    if (d?.dossierId == null) return 'sans_dossier';
    // Relu juste avant d'écrire : l'équipe a pu ouvrir un ticket pendant le passage.
    const etat = (await ticketsDesCommandes(db, [t.commande], o.outils.horloge()))[t.commande];
    if (etat !== 'aucun' && etat !== 'ancien') return 'deja_ouvert';
    const decrites = [...(c.piecesDecrites ?? []), ...(c.piecesEnLigneDecrites ?? [])];
    // `preuve` : les seules pièces lues et reconnues, par leur rang dans la lecture (core/lecture-pieces.ts trierPieces, même ordre).
    const choisies = t.motif === 'relais' ? decrites.filter((p) => p.attachmentId !== null && !p.emailJoint) : t.motif === 'preuve' ? (t.rangs ?? []).flatMap((r) => trierPieces(decrites).aLire[r - 1] ?? []) : [];
    const pieces = choisies.map((p) => ({ filId: c.filId, messageGmail: p.messageId, partie: p.cle }));
    if (t.motif === 'preuve' && (pieces.length === 0 || pieces.length !== t.rangs?.length)) return 'preuve_absente';
    if (t.motif === 'relais' && pieces.length !== 1) return 'capture_absente'; // le point choisi n'est que dans la capture
    const r = await demanderTicketManuel(db, { dossierId: d.dossierId, auteur: AUTEUR_TICKET_SERVICE, commande: t.commande, ...texteTicketService(t), pieces });
    return r.ok ? 'planifie' : r.code;
  }

  async function planifierDecision(c: ContexteDecision): Promise<void> {
    if (c.redaction !== undefined) return planifierRedaction(c, c.redaction);
    const s = c.sortie;
    const code = s.codeMessage;
    // Moteur de conversation : seul un `moteur_choix` est planifié, et seulement si `moteur_envoi` (relu ici) vaut encore `envoi` ; toute autre étape `moteur_*`
    // (passer à l'équipe, erreur, valeur à renseigner, ombre) n'est jamais planifiée, quelles que soient la route du jour et la date d'envoi.
    const estMoteur = s.diagnostic.etape.startsWith('moteur_');
    if (estMoteur && (s.diagnostic.etape !== 'moteur_choix' || !(await portesMoteur()).moteurEnvoi)) {
      compter('envoi_refuse_moteur');
      return;
    }
    // Brouillon de Brow.X (T19 à T22) fermé : jamais planifié, avant la route du jour (le routeur a déjà mis la sienne en exception ; ceci rattrape un
    // réglage changé entre la décision et la planification). Une décision dont la route du jour envoie ne reste jamais sans suite : l'équipe le sait.
    if (code !== null && estBrouillon(code) && brouillonFerme(code, (await portesMoteur()).brouillonsOuverts)) {
      compter('envoi_refuse_brouillon_ferme');
      if (s.routeAujourdhui === s.route) await lever({ cle: `decision:${c.decisionId}`, filId: c.filId, motif: 'envoi_refuse_brouillon_ferme', demandeurHache: c.demandeurHache });
      return;
    }
    // Une décision bloquée aujourd'hui (routeAujourdhui différente de la route : T2, T4, T9, liste fermée du routeur) n'est jamais envoyée ; le routeur reste seule source.
    // Rupture 9 (D-F6) : F3 seul s'ouvre sans message (core/route.ts) ; toute autre décision sans code n'ouvre rien.
    if ((code === null && ticketDe(s.actions) !== 'F3') || s.routeAujourdhui !== s.route || s.envoiAuPlusTot === null) return;
    const flux = fluxDeDecision(s);
    if (flux === null) return;
    // Le rendu est essayé dès la décision : une variable manquante ou une pièce refusée n'est jamais planifiée.
    // Flux manquants : un choix du moteur sur un code nouveau se rend par rendreNouveauDe (marqueur {A_RENSEIGNER:…} restant : refusé, jamais planifié).
    const nouveau = code !== null && estMoteur && estCodeNouveau(code);
    if (code !== null) try {
      const rendu = nouveau
        ? rendreNouveauDe(code as unknown as CodeNouveau, await modeles(code as unknown as CodeNouveau), {
          prenom: variablesMessage(c).prenom ?? null, numero_commande: variablesMessage(c).numero_commande ?? null, pays_livraison: nomDuPays(c.commande?.pays),
        })
        : rendreMessageDe(code, await modeles(code), variablesMessage(c));
      rendu.pieces.forEach(lirePiece);
      // Marqueur « à personnaliser » encore dans le texte (Simon, 2026-11-23) : jamais planifié en envoi réel, exception nommée (l'ombre l'a compté).
      refuserAPersonnaliser(rendu);
    } catch (e) {
      if (!(e instanceof ErreurModele)) throw e;
      if (e.code === 'a_personnaliser') {
        compter('envoi_non_planifie_a_personnaliser');
        await lever({ cle: `decision:${c.decisionId}`, filId: c.filId, motif: 'envoi_non_planifie_a_personnaliser', demandeurHache: c.demandeurHache });
        return;
      }
      compter('envoi_non_planifie_rendu');
      await lever({ cle: `decision:${c.decisionId}`, filId: c.filId, motif: 'envoi_non_planifie_rendu', demandeurHache: c.demandeurHache });
      return;
    }
    // Fermé par défaut, avant d'écrire chez Futurlog : sans demandeur haché, l'envoi serait annulé à l'exécution (destinataire_non_verifie).
    const codeTicket = ticketDe(s.actions);
    if (codeTicket !== null && c.demandeurHache === null) {
      await ticketSansEmail(c, 'envoi_non_planifie_demandeur', { motif: 'demandeur_non_verifie' });
      return;
    }
    // Lot L15 : l'équipe a pris la main depuis l'application entre la décision et sa planification : ni ticket ni e-mail, exception nommée.
    if ((await o.depot.etatFil?.(c.filId)) === 'HUMAIN') {
      compter('envoi_annule_fil_repris');
      await lever({ cle: `decision:${c.decisionId}`, filId: c.filId, motif: 'envoi_annule_fil_repris', demandeurHache: c.demandeurHache });
      return;
    }
    // PREUVES-FUTURLOG-1225 : justificatifs demandés, revenus et lus conformes, sans fiche de l'équipe : le service transmet lui-même les pièces (texte fixe, ni SKU ni
    // quantité devinés), puis T5 l'annonce. Une fiche validée par l'équipe garde le modèle F2.
    const preuve = codeTicket === 'F2' && (await o.depot.validation?.(c.filId) ?? null) === null ? preuveDesJustificatifs(c) : null;
    if (preuve !== null) {
      const issue = await ouvrirTicketService(c, preuve).catch(() => 'en_echec');
      compter(`ticket_service_preuve_${issue}`);
      if (issue !== 'planifie') return void await ticketSansEmail(c, 'ticket_service_impossible');
    }
    const ticket = codeTicket === null || preuve !== null ? null : await ouvrirTicket(codeTicket, c, flux);
    if (codeTicket !== null && preuve === null && ticket === null) return;
    // F3 seul : le ticket est la seule écriture ; T8 attend la décision de Futurlog (store/db.ts requeteTicketsCreesSansEmail ne l'attend plus).
    if (code === null) return void compter('ticket_sans_message');
    let id: number | null;
    // K8 : pour T15, une réponse tirée de la base peut prendre la place de la réponse d'attente ; sa ligne `BASE`, ou T15 (plafond du jour atteint).
    const base = code === 'T15' && ticket === null ? await tenterBase(c) : null;
    if (base !== null) {
      let b: number | 'plafond' | null;
      try {
        b = await o.reponseBase!.depot.planifierBase({
          passageId: c.passageId, decisionId: c.decisionId, filId: c.filId, messageGmail: c.messageGmail, codeMessage: code, modele: 'reponse_base',
          messageId: nouveauMessageId(o.boite), demandeurHache: c.demandeurHache, commande: numeroDuCas(c), auPlusTot: new Date(s.envoiAuPlusTot),
          transporteur: null, colis: null, prenomHache: s.prenom === null ? null : hmac(s.prenom.trim()), reponseBaseId: base.reponseBaseId,
        }, base.plafondJour);
      } catch (e) {
        await auMieux(lever({ cle: `decision:${c.decisionId}`, filId: c.filId, motif: 'planification_en_echec', demandeurHache: c.demandeurHache }));
        throw e;
      }
      if (typeof b === 'number') return void compter('envoi_planifie_base');
      if (b === null) {
        // Le message a déjà sa réponse (index envois_une_reponse_produit) : aucune T15 ne suivra, l'équipe le sait.
        compter('envoi_non_replanifie');
        await lever({ cle: `decision:${c.decisionId}`, filId: c.filId, motif: 'envoi_non_replanifie', regle: 'C10', demandeurHache: c.demandeurHache });
        return;
      }
      compter('base_auto_plafond_jour'); // plafond du jour de l'automatique : la réponse d'attente part comme avant
    }
    try {
      id = await o.depot.planifier({
        passageId: c.passageId, decisionId: c.decisionId, filId: c.filId, messageGmail: c.messageGmail, codeMessage: code, modele: nouveau ? fichierDuModele(code as unknown as CodeNouveau) : fichierMessage(code),
        messageId: nouveauMessageId(o.boite), demandeurHache: c.demandeurHache, commande: numeroDuCas(c), auPlusTot: new Date(s.envoiAuPlusTot),
        transporteur: c.commande?.carrierCode ?? null, colis: c.commande?.etatsColis.length ?? null,
        prenomHache: s.prenom === null ? null : hmac(s.prenom.trim()),
      });
    } catch (e) {
      // La décision est écrite et le fil ne sera pas relu (deja_decide) : sans exception, la cliente n'aurait ni réponse ni signal.
      await auMieux(ticket === null
        ? lever({ cle: `decision:${c.decisionId}`, filId: c.filId, motif: 'planification_en_echec', demandeurHache: c.demandeurHache })
        : ticketOuvertSansEmail(c, ticket));
      throw e;
    }
    compter(id === null ? 'envoi_non_replanifie' : 'envoi_planifie');
    if (id !== null) return;
    // Ligne (fil, modèle) non reprenable : aucun e-mail ne suivra. Avec un ticket F1 déjà ouvert, c'est « e-mail à faire », urgente.
    if (ticket !== null) await ticketOuvertSansEmail(c, ticket);
    else await lever({ cle: `decision:${c.decisionId}`, filId: c.filId, motif: 'envoi_non_replanifie', regle: 'C10', demandeurHache: c.demandeurHache });
  }

  // --- 2. Exécution ---

  async function issueAvecException(l: Pick<LigneDue, 'id'>, issue: IssueEnvoi, e: ExceptionEnvoi, depuis?: readonly StatutEnvoi[]): Promise<void> {
    await o.depot.issueEtException(l.id, issue, e, depuis);
    compter('exception_envoi');
  }

  // Limite de débit ou quota de Google (Simon, 2026-11-11) : refus certain, rien n'est parti ; la ligne redevient planifie (rendre). Un
  // Retry-After au-delà de l'attente de quota annonce une reprise à l'heure (limite d'envoi quotidienne de Google, en 429) : jamais attendu.
  // Rend 'reessayer' (attente faite, REESSAIS_ENVOI_MAX au plus pour tout le passage) ou 'coupe' (limite quotidienne, ou encore refusé :
  // le passage coupe ses envois, la ligne et les suivantes repartent au passage suivant).
  async function limiteGmail(e: unknown, filId: string, code: string, rendre: () => Promise<void>): Promise<'reessayer' | 'coupe'> {
    await rendre();
    const attente = (e as ErreurGmail).attenteMs ?? reessais.attenteQuotaMs;
    const quotidien = estQuotaJournalier(e) || attente > reessais.attenteQuotaMs;
    if (quotidien || attentesQuota >= REESSAIS_ENVOI_MAX) {
      coupe = true;
      compter(quotidien ? 'envoi_quota_journalier' : 'envoi_quota_epuise');
      journal(`fil ${hacherId(filId)} : envoi ${code} refusé par la limite de Gmail, passage coupé (${erreurCourte(e)})`);
      return 'coupe';
    }
    attentesQuota++;
    compter('envoi_quota_attente');
    await o.outils.attendre(attente);
    return 'reessayer';
  }

  // Frères relus dans Gmail (jobs/freres-gmail.ts) : rend le signe trouvé (ou null), ou 'attendre' si une lecture a échoué (la ligne attend ;
  // refus d'accès : levé). Un frère introuvable (404) est compté (`autre_fil_introuvable`) et journalisé, jamais attendu.
  async function freresDansGmail(fils: readonly string[], depuis: Date, filId: string, prefixe: 'envoi' | 'manuel'): Promise<SigneFrere | null | 'attendre'> {
    const r = await relireFreres(fils, depuis.getTime(), o.boite, (id) => o.outils.lireFil(id));
    for (let i = 0; i < r.introuvables; i++) compter('autre_fil_introuvable');
    if (r.introuvables > 0) journal(`fil ${hacherId(filId)} : ${r.introuvables} fil(s) frère(s) introuvable(s) dans Gmail (404), ignoré(s)`);
    if (r.issue === 'echec') {
      if (arretGmail(r.erreur)) throw r.erreur;
      compter(`${prefixe}_lecture_autre_fil_en_echec`);
      journal(`fil ${hacherId(filId)} : relecture d'un fil frère en échec (${cleErreurLecture(r.erreur)})`);
      return 'attendre';
    }
    return r.signe;
  }

  // K8 (H13, fin, §3.2 c) : rendu d'une ligne `BASE`, tout relu à l'instant, jamais un texte gardé sur la ligne `envois` : la réponse par son id
  // (chemin passage, jeu auto, issue ok, même dossier), ses informations toujours candidates du jeu auto avec la même empreinte, les gardes du filtre
  // rejouées (gardesEnvoiBase), le sujet du message relu, puis le prénom sûr et la signature. Rend le motif d'annulation, ou le rendu.
  async function rendreBase(l: LigneDue, prenom: string | null, message: FilGmail['messages'][number]): Promise<Rendu | string> {
    const rb = o.reponseBase;
    if (rb === undefined || l.reponseBaseId == null) return 'sans_reponse';
    const lu = await rb.depot.relire(l.reponseBaseId);
    const r = lu.ligne;
    if (r === null || r.chemin !== 'passage' || r.jeu !== 'auto' || r.issue !== 'ok' || r.simulee || r.gabarit === null || r.dossierId === null || r.dossierId !== l.dossierId) return 'ligne_refusee';
    const entrees = r.entrees ?? [];
    if (entrees.length === 0 || lu.informations.length !== entrees.length || entrees.some((id) => !lu.candidates.includes(id))
      || r.empreinteEntrees !== empreinteEntrees(lu.informations)) return 'perimee';
    const texte = stripQuoted(message.texte);
    const noms = [prenom, nomEnTete(message), ...nomsDesFormules(texte)];
    if (gardesEnvoiBase(r.gabarit, lu.informations, (await rb.depot.titres()).map((t) => t.titre), noms).length > 0) return 'filtre';
    if (sujetReserveEquipe(texte) !== null) return 'sujet_reserve';
    const corps = corpsReponseBase(r.gabarit, prenom);
    if (corps === null) return 'variable';
    return { code: 'T15', fichier: 'reponse_base', empreinteModele: createHash('sha256').update(r.gabarit).digest('hex'), objet: null, corps, pieces: [] };
  }

  // REDACTION-ENVOI-1220 : rendu d'une ligne `REDACTION`, tout relu à l'instant (jamais un texte gardé sur la ligne `envois`) : la rédaction par son id (même
  // fil, issue `ok`, juge `accepte` sans code, gabarit sans marqueur), le filtre de la voie C rejoué, le prénom relu et la signature. Rend le motif, ou le rendu.
  // SUIVI-REPONSE-IA-1222 : rédaction d'une question de suivi (fait `suivi_joint`) : état et lien relus dans Futurlog à cet instant, ajoutés par le code. Futurlog
  // illisible : `null`, la ligne attend le passage suivant (comme T11) ; lien ou état devenus impossibles à dire : l'équipe reprend.
  async function rendreRedaction(l: LigneDue, prenom: string | null, message: FilGmail['messages'][number]): Promise<Rendu | string | null> {
    const rd = o.redaction;
    if (rd === undefined || l.redactionId == null) return 'sans_redaction';
    const r = await rd.relire(l.redactionId);
    if (r === null || r.filId !== l.filId) return 'ligne_refusee';
    const refus = redactionEnvoyable(r);
    // Refus de la ligne relue : liste fermée de motifs (`issue_<x>` regroupés en `issue`), chacun avec son mot d'équipe (application/lib/motifs-executeur.ts).
    if (refus !== null) return refus.startsWith('issue_') ? 'issue' : refus;
    const texte = stripQuoted(message.texte);
    let suivi: string | null = null;
    if (suiviAJoindre(r)) {
      // ETAT-SANS-NUMERO-1225 : la seule commande de l'adresse, portée par la rédaction, jamais par la ligne d'envoi.
      const seule = numeroDuFait(r.faitsCites);
      const numero = seule ?? l.commande;
      if (numero === null) return 'suivi';
      let s: SuiviRelu | null;
      try {
        s = await o.outils.suivi(numero);
        if (seule !== null) {
          const lue = await o.outils.commandeShopify(seule);
          if (lue === null || lue.annulee || lue.remboursement || lue.retourExistant || lue.articleRembourse || s?.renvoi === true) return 'suivi';
        }
      } catch (e) {
        if (e instanceof ErreurAuthFuturlog || e instanceof ErreurAuthShopify) throw e;
        compter('envoi_lecture_suivi_en_echec'); // reste planifie
        journal(`fil ${hacherId(l.filId)} : relecture du suivi en échec (${cleErreurLecture(e)})`);
        return null;
      }
      const lien = lienSuiviConforme(s?.colis);
      // LIVRAISON-APRES-REPONSE-1222 : l'annonce de livraison ne part que si chaque colis est livré à cet instant.
      const livre = s !== null && s.etats.length > 1 && s.etats.slice(1).every((e) => e === 90);
      suivi = s === null || !lien.ok || (estAnnonceLivraison(r) && !livre) ? null : paragrapheSuivi(s.etats, lien.lien);
      if (suivi === null) return 'suivi';
      if (seule !== null) suivi = paragrapheCommandeSeule(seule, suivi);
      compter('redaction_suivi_joint');
    }
    // DOCUMENTS-IA-1223 : le document choisi par le code part avec la réponse, faits relus à cet instant : tous les colis livrés, commande non traitée dans Shopify,
    // aucun ticket Futurlog. Lecture impossible ou relevé des tickets trop ancien : la ligne attend le passage suivant ; faits changés : l'équipe reprend.
    let document: string | null = null;
    let pieces: PieceJointe[] = [];
    const code = codeDuDocument(r.faitsCites);
    if (code === 'T183') { // sans n° : aucune commande à relire, les deux attestations vierges de T4
      pieces = piecesDuDocument(code, null, 0, r.faitsCites ?? []);
      document = paragrapheDocument(r.faitsCites ?? []);
      compter('redaction_document_joint_T183');
    } else if (code !== null) {
      if (l.commande === null) return 'document';
      let s: SuiviRelu | null;
      let lue: CommandeRelue | null;
      try {
        s = await o.outils.suivi(l.commande);
        lue = await o.outils.commandeShopify(l.commande);
      } catch (e) {
        if (e instanceof ErreurAuthFuturlog || e instanceof ErreurAuthShopify) throw e;
        compter('envoi_lecture_document_en_echec'); // reste planifie
        journal(`fil ${hacherId(l.filId)} : relecture avant le document en échec (${cleErreurLecture(e)})`);
        return null;
      }
      const tickets = await o.depot.ticketsDeLaCommande?.(l.commande) ?? 'aucun';
      if (tickets === 'inconnu') {
        compter('envoi_document_tickets_non_relus'); // reste planifie
        return null;
      }
      // RECU-AVANT-LE-RELEVE-1225 : justificatifs d'une erreur (T4) : la cliente a ses produits en main, Futurlog peut encore dire « en route » (826).
      const enMain = code === 'T4' ? s !== null && s.etats.length > 0 && s.etats.every((x) => ETATS_PARTIS.includes(x)) : suiviPermis('T16', s).ok;
      // PRODUIT-MANQUANT-1228 : l'erreur porte sur le colis renvoyé ; un ticket du premier colis n'empêche pas de la documenter (core/documents-ia.ts, même règle).
      // Un renvoi encore en route (créé depuis la décision, par exemple) est déjà la solution : rien ne part.
      const renvoiDocumente = code === 'T4' && s?.renvoi === true && s.etats.length > 0 && s.etats.every((x) => x === 90);
      if ((tickets !== 'aucun' && !renvoiDocumente) || s === null || (s.renvoi === true && !renvoiDocumente) || !enMain) return 'document';
      if (lue === null || lue.annulee || lue.remboursement || lue.retourExistant || lue.articleRembourse) return 'document';
      const transporteurs = new Set(s.colis.map((x) => x.transporteur ?? null));
      try {
        pieces = piecesDuDocument(code, transporteurs.size === 1 ? [...transporteurs][0]! : null, s.colis.length, r.faitsCites ?? []);
      } catch (e) {
        if (!(e instanceof ErreurModele)) throw e;
        return 'document';
      }
      document = paragrapheDocument(r.faitsCites ?? []);
      if (document === null) return 'document';
      compter(`redaction_document_joint_${code}`);
    }
    // COLIS-NON-RETIRE-1228 : T181 active, la commande relue à cet instant ; remboursée, retournée ou refaite depuis : l'équipe reprend.
    if (estNonRetire(r)) {
      if (l.commande === null) return 'document';
      let lue: CommandeRelue | null;
      let s: SuiviRelu | null;
      try {
        lue = await o.outils.commandeShopify(l.commande);
        s = await o.outils.suivi(l.commande);
      } catch (e) {
        if (e instanceof ErreurAuthFuturlog || e instanceof ErreurAuthShopify) throw e;
        compter('envoi_lecture_document_en_echec'); // reste planifie
        journal(`fil ${hacherId(l.filId)} : relecture du colis non retiré en échec (${cleErreurLecture(e)})`);
        return null;
      }
      if (lue === null || lue.pays !== 'FR' || lue.annulee || lue.remboursement || lue.retourExistant || lue.articleRembourse || s?.renvoi === true) return 'document';
      const t = rendreMessageDe('T181', await modeles('T181'), { prenom, numero_commande: l.commande, variante: null, transporteur: null, colis: 0, lien_suivi: null });
      refuserAPersonnaliser(t);
      compter('redaction_reponse_type_T181');
      return { code: CODE_REDACTION as unknown as Rendu['code'], fichier: t.fichier, empreinteModele: t.empreinteModele, objet: null, corps: t.corps, pieces };
    }
    // FACTURE-SERVICE-0101 : le PDF est refait maintenant, depuis la commande relue ; il ne part qu'à l'adresse de cette commande.
    const factures = documentsDesFaits(r.faitsCites);
    if (factures !== null) {
      const doc = await documentsFacture(factures, l, message);
      if (doc === null || typeof doc === 'string') return doc;
      const corps = corpsRedaction(r.gabarit!, prenom, l.commande, [prenom, nomEnTete(message), ...nomsDesFormules(texte)], null, paragrapheFacture(factures));
      if (corps === null) return 'rendu';
      return { code: CODE_REDACTION as unknown as Rendu['code'], fichier: FICHIER_REDACTION, empreinteModele: createHash('sha256').update(r.gabarit!).digest('hex'), objet: null, corps, pieces: [], documents: doc };
    }
    // PRODUIT-MANQUANT-1228 : la réponse type active, lue à cet instant (l'équipe la modifie dans l'application), à la place du texte de l'IA.
    const type = estReponseType(r) ? reponseTypeDuDocument(r.faitsCites ?? []) : null;
    if (estReponseType(r) && type === null) return 'document';
    if (type !== null) {
      const texteType = type === 'T200' ? rendreArticleManquant(await modeles('T200'), prenom)
        : rendreMessageDe(type, await modeles(type), { prenom, numero_commande: l.commande, variante: null, transporteur: null, colis: 0, lien_suivi: null });
      refuserAPersonnaliser(texteType);
      compter(`redaction_reponse_type_${type}`);
      return { code: CODE_REDACTION as unknown as Rendu['code'], fichier: texteType.fichier, empreinteModele: texteType.empreinteModele, objet: null, corps: sansDejaRecu(texteType.corps, r.faitsCites ?? []), pieces };
    }
    if (document === null && (r.faitsCites ?? []).includes('choix_propose')) { document = PROPOSITION_CHOIX; compter('redaction_choix_propose'); } // CHOIX-CLIENTE-1225
    const corps = corpsRedaction(r.gabarit!, prenom, l.commande, [prenom, nomEnTete(message), ...nomsDesFormules(texte)], suivi, document,
      !estAnnonceLivraison(r) && !estComplement(r) && !estSuiteFuturlog(r) && reponseTardive(r, l.commande, o.outils.horloge().getTime() - message.date));
    if (corps === null) return 'rendu';
    return { code: CODE_REDACTION as unknown as Rendu['code'], fichier: FICHIER_REDACTION, empreinteModele: createHash('sha256').update(r.gabarit!).digest('hex'), objet: null, corps, pieces };
  }

  // PDF des documents demandés, ou le motif de l'annulation ; null : Shopify ou l'IA ne répond pas, la ligne attend le passage suivant. La correction n'est relevée qu'une fois par
  // ligne dans ce passage (la ligne est relue après la traduction) et n'est gardée nulle part.
  const corrections = new Map<number, CorrectionFacture | null>();
  async function documentsFacture(d: DocumentsAEnvoyer, l: LigneDue, message: FilGmail['messages'][number]): Promise<NonNullable<Rendu['documents']> | string | null> {
    if (o.outils.documentCommande === undefined || !reglagesOuverts(await o.depot.reglages('facture'))) return 'facture';
    const adresse = (estFormulaire(message) ? message.repondreA?.adresse ?? '' : message.de.adresse).trim();
    const texte = stripQuoted(estFormulaire(message) ? parserFormulaire(message.texte)?.message ?? '' : message.texte);
    let correction: CorrectionFacture | null = null;
    try {
      if (d.famille === 'corrigee') {
        if (o.outils.correctionFacture === undefined) return 'facture';
        if (!corrections.has(l.id)) corrections.set(l.id, await o.outils.correctionFacture(texte));
        correction = corrections.get(l.id)!;
        if (correction === null || !correctionComplete(texte, correction, d.commandes)) return 'facture';
      }
      const mode = await o.redaction?.modeFactures?.() ?? 'simple';
      const documents: NonNullable<Rendu['documents']> = [];
      for (const n of d.commandes) {
        const c = await o.outils.documentCommande(n);
        if (!documentPourLAdresse(c, adresse, d.famille)) return 'facture';
        for (const rang of d.famille === 'avoir' ? c.remboursements.map((_, i) => i + 1) : [undefined]) {
          const doc = construireDocument(c, d.famille === 'avoir' ? 'avoir' : 'facture', { correction, mode, ...(rang === undefined ? {} : { rang }), maintenant: o.outils.horloge() });
          documents.push({ nom: doc.nomFichier, type: 'application/pdf', contenu: await dessinerDocument(doc) });
        }
      }
      compter(`facture_service_${d.famille}`);
      return documents;
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      corrections.delete(l.id);
      compter('facture_service_en_echec');
      journal(`fil ${hacherId(l.filId)} : facture en échec (${cleErreurLecture(e)})`);
      return null; // reste planifie
    }
  }

  // LANGUE-CLIENTE-1230 : texte traduit de cette ligne, ou null (en français). L'appel d'IA dure : 'relire' reprend la ligne entière (fil, destinataire, suivi, réglages) et le résultat,
  // gardé pour ce passage, sert alors sans nouvel appel. Refus d'une garde ou de la relecture, panne : null, la réponse part en français, jamais retenue. Deux appels au plus par ligne
  // (le texte peut changer à la relecture : état du colis).
  const traduits = new Map<string, string | null>();
  const essaisTraduction = new Map<number, number>();
  async function corpsTraduit(t: TraductionEnvoi, l: LigneDue, corps: string, langue: LangueEnvoi, flux: string): Promise<string | null | 'relire'> {
    if (!(await t.ouverte().catch(() => false)) || !reglagesOuverts(await o.depot.reglages(flux))) return null; // envoi coupé : la ligne attend plus bas, rien n'est payé
    const cle = `${l.id}\n${langue}\n${corps}`;
    const deja = traduits.get(cle);
    if (deja !== undefined) return deja;
    const n = essaisTraduction.get(l.id) ?? 0;
    if (n >= 2) return null;
    essaisTraduction.set(l.id, n + 1);
    const r = await t.traduire(corps, langue).catch(() => ({ refus: 'en_echec' }));
    const texte = 'texte' in r ? r.texte : null;
    traduits.set(cle, texte);
    compter(texte !== null ? `envoi_traduit_${langue}` : `envoi_non_traduit_${'refus' in r ? r.refus : 'vide'}`);
    return 'relire';
  }

  // `geste` (H12 b, lot D) : réponse d'un geste (code nouveau, rendu par rendreNouveauDe), sous la porte du geste (core/gestes.ts porteReponseGeste) à
  // la place des réglages d'un flux, avec la clé de son événement (D10). Tous les autres contrôles restent : fenêtre, fil relu, destinataire, prénom,
  // frères, réservation de la conversation, intention avant l'appel.
  async function executerUn(l: LigneDue, instant: Date, geste?: { code: CodeNouveau | 'T13' | 'T170' | 'T180'; evenement: string | null; porte: () => Promise<PorteReponse>; variables?: Record<string, string>; siFermee?: ExceptionEnvoi }): Promise<void> {
    const code = l.codeMessage;
    const estBase = (code as string) === 'BASE'; // K8 : réponse tirée de la base, relue par son id ci-dessous
    const estRedaction = estCodeRedaction(code as string); // REDACTION-ENVOI-1220 (`REDACTION:<id>` : reprise) : gabarit de la voie C, relu par son id ci-dessous
    // LIVRAISON-APRES-REPONSE-1222 : annonce de livraison : la cliente a déjà eu sa réponse, une annonce annulée ne demande rien à l'équipe (aucune exception).
    const estAnnonce = estRedaction && l.redactionId != null && estAnnonceLivraison(await o.redaction?.relire(l.redactionId));
    // Annulation sans envoi : exception du fil, sauf `nouveau_message` d'une ligne du routeur (le message arrivé fait revoir le fil au passage suivant).
    // La réponse d'un geste n'est reprise par aucune décision (le geste est déjà fait dehors) : toujours avec exception (revue du lot D, S2 et S3).
    // L'annulation et son exception s'écrivent dans une seule transaction : une annulation sans exception ne serait jamais reprise.
    const annuler = async (detail: string): Promise<void> => {
      // Une ligne `BASE` lève toujours une exception (K8) : la T15 ne suivra pas, la question reviendrait à personne.
      if (estAnnonce || (geste === undefined && !estBase && !estRedaction && detail === 'nouveau_message' && ticketDe(l.actions) === null)) await o.depot.annuler(l.id, detail);
      else {
        // Lot V5 (P4b) : la ligne d'un geste hérite des actions de la décision qui l'a préparé (F1 du T2) ; ce ticket n'est pas celui de CET e-mail,
        // l'exception reste celle du motif (jamais « ticket ouvert, e-mail à faire »).
        await o.depot.annulerEtException(l.id, detail, exceptionLigne(geste === undefined && !estRedaction ? l : { ...l, actions: [] }, detail === 't1_apres_enlevement' ? detail : `envoi_annule_${detail}`));
        compter('exception_envoi');
      }
      compter('envoi_annule');
      journal(`fil ${hacherId(l.filId)} : envoi ${code} annulé (${detail})`);
      // Disjoncteur du moteur (moteur partout, 2026-11-23) : un choix du moteur que la relecture d'avant l'envoi contredit (état ou lien changés depuis
      // la décision) coupe tout envoi du moteur : `moteur_envoi` repasse en `ombre`. Réouverture : administration seule (Réglages, panneau).
      if (l.moteur === true && MOTIFS_DISJONCTEUR_MOTEUR.includes(detail) && o.depot.disjoncterMoteur !== undefined) {
        try {
          await o.depot.disjoncterMoteur();
          compter('moteur_disjoncte');
          journal(`moteur : envois du moteur coupés (moteur_envoi en ombre) après une relecture contraire (${detail})`);
        } catch (e) {
          compter('moteur_disjoncteur_en_echec');
          journal(`moteur : coupure des envois du moteur en échec (${cleErreurLecture(e)})`);
        }
      }
    };
    // Lot L5 (D-C6) : relance de la cliente (T24, T27), planifiée par le job d'échéance et copiée de sa question : flux de la question (code de la
    // décision source), rendu par rendreNouveauDe, porte relue avant l'intention, réservation qui rejoue l'échéance sous le verrou (reserverRelance).
    const relance = geste === undefined && estCodeRelance(code);
    const fluxDocument = relance && l.documentQuestion != null ? FLUX_DU_DOCUMENT[l.documentQuestion] : null;
    const flux = fluxDocument ?? (estBase ? 'question_produit' : estRedaction ? FLUX_REDACTION : geste === undefined ? fluxDeDecision({ route: l.route, codeMessage: relance ? (l.codeDecision ?? null) as CodeMessage | null : code }) : null);
    if (geste === undefined && flux === null) return annuler('flux_inconnu');
    // Une ligne trop ancienne ne part plus (arrêt prolongé, réglages rouverts des semaines plus tard) : l'échéance date de la décision.
    if (instant.getTime() - l.auPlusTot.getTime() > ENVOI_PERIME_JOURS * JOUR_MS) return annuler('envoi_perime');
    // Report dû à C1 (repli A) : REPORTS_MAX au plus, puis annulation et exception ; la ligne reste planifie entre-temps.
    const reporter = async (raison: string): Promise<void> => {
      // Deux appels de executerDus par passage (début, puis après les décisions) : un seul report par ligne et par passage.
      if (reportes.has(l.id)) return void compter(`envoi_report_${raison}`);
      if (l.reports >= REPORTS_MAX) return annuler(`reports_${raison}`);
      reportes.add(l.id);
      await o.depot.reporter(l.id);
      compter(`envoi_report_${raison}`);
    };
    // Fil relu (C4) : un message client ou humain arrivé après la décision annule l'envoi ; mêmes filtres qu'à l'analyse du fil
    // (jobs/entree.ts, analyserFil) : nos envois et les réponses automatiques ne comptent pas, un rebond annule avec exception.
    let fil: FilGmail;
    try {
      fil = await o.outils.lireFil(l.filId);
    } catch (e) {
      if (arretGmail(e)) throw e;
      compter('envoi_lecture_fil_en_echec'); // reste planifie : relu au passage suivant
      journal(`fil ${hacherId(l.filId)} : relecture en échec (${cleErreurLecture(e)})`);
      return;
    }
    const i = fil.messages.findIndex((m) => m.id === l.messageGmail);
    if (i < 0) return annuler('message_introuvable');
    const message = fil.messages[i]!;
    const nos = nosEnvois(await o.depot.nosDuFil(l.filId));
    const depuis = fil.messages.slice(i + 1).filter((m) => !estNotreEnvoi(m, nos));
    // L'équipe d'abord, comme analyserFil (deLEquipe) : un message de l'équipe, même automatique (absence d'un collègue), rend le fil humain. Un accusé
    // de réception automatique de la boutique (estAccuseAutomatique) n'en est pas un : il n'annule rien (directive de Simon, 2026-11-23) ; un vrai
    // message de la cliente arrivé avec lui annule toujours, plus bas (analyserFil ne prend jamais l'accusé pour son dernier message).
    // SUITE-FUTURLOG-1222 : la suite d'une réponse de Futurlog a lu ce que l'équipe avait écrit avant sa planification ; seul un message écrit après l'annule.
    const suiteFuturlog = estRedaction && l.redactionId != null && estSuiteFuturlog(await o.redaction?.relire(l.redactionId));
    if (depuis.some((m) => deLEquipe(m, o.boite) && (!suiteFuturlog || new Date(m.date).getTime() > l.creeLe.getTime()))) return annuler('nouveau_message');
    // Lot V5 (décision 13) : la réponse d'un geste (le geste est déjà fait dehors, rien ne la rend caduque qu'un vrai message) répond au DERNIER message de la cliente
    // quand chacun de ses messages postérieurs est un remerciement seul (jobs/entree.ts dernierRemerciementSeul) ; sinon le message décidé reste la cible et
    // tout autre message annule (`nouveau_message`). Une ligne du routeur garde la règle d'avant : le message arrivé fait revoir le fil.
    const repondu = (geste === undefined ? null : dernierRemerciementSeul(depuis, o.boite)) ?? message;
    // Destinataire relu dans le fil : jamais notre boîte, un no-reply ni une adresse invalide, et le même demandeur que la décision.
    let destinataire: string;
    try {
      destinataire = destinataireDe(repondu, o.boite, estFormulaire(repondu), (a) => estAdresseBrowX(a, o.boite));
    } catch (e) {
      return annuler(`destinataire_refuse:${e instanceof ErreurGmail ? e.code : 'inconnu'}`);
    }
    // Fermé par défaut : sans demandeur haché (formulaire sans Reply-To), l'adresse du dernier message n'est comparée à aucune identité.
    if (l.demandeurHache === null) return annuler('destinataire_non_verifie');
    if (hacherDemandeur(destinataire) !== l.demandeurHache) return annuler('destinataire_change');
    // Le reste, par analyserFil lui-même (réponses automatiques, notifications, Futurlog et listes écartées tant qu'un autre message client
    // existe) : un dernier message client autre que celui décidé annule sans exception, et le passage suivant relit le fil (autre dernier
    // message : jamais deja_decide). Un fil écarté ou illisible à l'analyse est refermé avec exception (jamais une annulation muette).
    const analyse = analyserFil(fil, o.boite, nos);
    if (analyse.type !== 'retenu') return annuler(`fil_${analyse.raison}`);
    if (analyse.fil.dernierMessage !== repondu.id) return annuler('nouveau_message');
    // Un rebond (il porte souvent Auto-Submitted) : annulation avec exception, le client n'aura pas de réponse. Un vrai message du client passe devant.
    if (depuis.some((m) => estRebond(m))) return annuler('rebond');
    const idClient = repondu.entetes['message-id']?.trim();
    if (!idClient) return annuler('message_id_client_absent');
    // Rendu : le prénom n'est pas en base, il est relu dans Shopify (le routeur l'a jugé sûr, prenom_present).
    let rendu: Rendu;
    let pieces: DemandeEnvoi['pieces'];
    let creeeLe: string | null = null; // création Shopify relue (T10), jugée après l'horloge (gardeTemporelle)
    let suivi: SuiviRelu | null = null; // suivi Futurlog relu (T10 à T13)
    let statutShopify: string | null = null; // statut d'expédition Shopify relu (T13, C9)
    try {
      let prenom: string | null = null;
      let paysLivraison: string | null = null; // T51 : pays relu dans la même lecture (SOURCE-PAYS-ENVOI), nom de la table fermée
      const avecPays = estChoixMoteurNouveau(l) && ficheDemandeLePays(code);
      // Une seule lecture Shopify par ligne : le prénom si la décision en a un, la date de création pour T10, les faits de T13 et de T16, le pays de T51.
      if (l.prenomPresent || avecPays || code === 'T10' || code === 'T13' || code === 'T16' || code === 'T150' || code === 'T170' || code === 'T180') {
        let lue: Awaited<ReturnType<OutilsEcriture['commandeShopify']>>;
        try {
          lue = l.commande === null ? null : await o.outils.commandeShopify(l.commande);
        } catch (e) {
          if (e instanceof ErreurAuthShopify) throw e;
          compter('envoi_lecture_commande_en_echec'); // reste planifie
          return;
        }
        prenom = lue?.prenom ?? null;
        creeeLe = lue?.creeeLe ?? null;
        paysLivraison = nomDuPays(lue?.pays);
        // Pays hors de la table fermée à l'instant (adresse changée depuis la décision, commande absente) : jamais « à destination de » faux.
        if (avecPays && paysLivraison === null) return annuler('rendu:pays_change');
        // T13 (revue du lot 5) : commande absente, annulée, remboursée ou avec un retour depuis la décision : « plus en mesure de l'annuler » serait
        // faux (même règle que le routeur, commande_deja_traitee et commande_annulee). Échec fermé.
        if (code === 'T13' && (lue === null || lue.annulee || lue.remboursement || lue.retourExistant)) return annuler('commande_deja_traitee');
        // T16 (revue du lot 6) : une commande remboursée, avec un retour ou un article remboursé depuis la décision (ou absente, annulée) : demander des
        // photos serait faux, l'équipe a déjà tranché. Mêmes définitions que le routeur (commande_deja_traitee). Échec fermé.
        if (code === 'T16' && (lue === null || lue.annulee || lue.remboursement || lue.retourExistant || lue.articleRembourse)) return annuler('commande_deja_traitee');
        // T150 (SUIVI-LIVRE-1126) : mêmes faits que le routeur (ni remboursement, ni retour, ni article remboursé) ; « indiquée comme livrée » d'une
        // commande remboursée depuis la décision serait faux. Échec fermé.
        if (code === 'T150' && (lue === null || lue.annulee || lue.remboursement || lue.retourExistant || lue.articleRembourse)) return annuler('commande_deja_traitee');
        // T180 (F9-TICKET-RETOUR-1202) : commande annulée ou remboursée depuis la demande de retour : « plus en mesure de l'annuler » ou « nous procéderons au
        // remboursement » serait faux. Échec fermé, l'équipe répond.
        if (code === 'T180' && (lue === null || lue.annulee || lue.remboursement)) return annuler('commande_deja_traitee');
        if (code === 'T13') statutShopify = lue!.statutExpedition;
      }
      // T180 (F9-TICKET-RETOUR-1202) : la ligne du geste (ligneReponse) ne porte pas l'empreinte du prénom jugé sûr par le routeur ; le prénom relu n'est donc
      // jamais écrit : salutation de repli (« Bonjour, »), jamais une annulation `prenom_change` d'une réponse due après un ticket déjà créé.
      if (geste !== undefined && geste.code === 'T180' && l.prenomHache === null) prenom = null;
      else if (l.prenomPresent) {
        if (prenom === null || prenom.trim() === '') return annuler('prenom_illisible');
        // Le prénom relu doit être celui que le routeur a jugé sûr (R13 d : filtres chiffres, @, mots commerciaux, présence dans le texte).
        if (l.prenomHache === null || hmac(prenom.trim()) !== l.prenomHache) return annuler('prenom_change');
      }
      // T10 à T12, T150, T184 à T187 (CODES_SUIVI_RELU) : suivi relu dans Futurlog (suiviPermis). Lecture en échec : la ligne reste planifie (relue au passage suivant), un refus
      // d'accès est relancé ; état ou lien changés : annulation avec exception, jamais un texte faux.
      let lienSuivi: string | null = null;
      if (estCodeSuiviRelu(code)) {
        if (l.commande === null) return annuler('etat_change');
        try {
          suivi = await o.outils.suivi(l.commande);
        } catch (e) {
          if (e instanceof ErreurAuthFuturlog) throw e;
          compter('envoi_lecture_suivi_en_echec'); // reste planifie
          journal(`fil ${hacherId(l.filId)} : relecture du suivi en échec (${cleErreurLecture(e)})`);
          return;
        }
        const permis = suiviPermis(code, suivi);
        if (!permis.ok) return annuler(permis.motif);
        // T13 colisée relue : Shopify doit être UNFULFILLED (C9, comme le routeur) ; sinon Futurlog et Shopify se contredisent.
        if (code === 'T13' && suivi!.etats[0] === 30 && statutShopify !== 'UNFULFILLED') return annuler('etat_change');
        lienSuivi = permis.lien;
      }
      // T1 et T2 (réunion Brow.X du 2026-11-30) : le lien de suivi conforme s'ajoute au texte s'il existe ; jamais une raison de bloquer. Lecture en échec
      // (hors accès refusé), commande absente ou lien non conforme : le message part comme avant, sans le paragraphe. Aucun contrôle d'état ici : celui
      // des lignes A2 et C reste celui du routeur.
      if ((code === 'T1' || code === 'T2') && l.commande !== null) {
        try {
          const s = await o.outils.suivi(l.commande);
          const lien = lienSuiviConforme(s?.colis);
          lienSuivi = lien.ok ? lien.lien : null;
        } catch (e) {
          if (e instanceof ErreurAuthFuturlog) throw e;
          lienSuivi = null;
        }
      }
      // Contenu actif relu à l'instant (une version enregistrée depuis la décision part) ; base en échec : relancée, la ligne reste planifie.
      // Réponse d'un geste : le CarrierCode gardé sur la ligne est traduit par la table fixe (core/gestes.ts nomTransporteur) ; T58 sans nom connu
      // (aucun colis à l'état 1, code inconnu) n'est jamais rendue : annulation avec exception, jamais le code brut à la cliente.
      const transporteurNomme = geste === undefined ? null : nomTransporteur(l.transporteur);
      if (geste !== undefined && geste.code === 'T58' && transporteurNomme === null) return annuler('rendu:transporteur_inconnu');
      if (geste !== undefined && (geste.code === 'T53' || geste.code === 'T63') && geste.variables?.montant_rembourse === undefined) return annuler('rendu:montant_inconnu');
      // H13, fin : T47 et T48 jamais rendues sans le n° du renvoi (ni T47 sans ses articles, ni T48 sans un lien de suivi conforme).
      if (geste !== undefined && (geste.code === 'T47' || geste.code === 'T48' || geste.code === 'T64') && geste.variables?.numero_commande_renvoi === undefined) return annuler('rendu:renvoi_inconnu');
      if (geste !== undefined && geste.code === 'T47' && geste.variables?.articles_renvoyes === undefined) return annuler('rendu:articles_inconnus');
      if (geste !== undefined && geste.code === 'T64' && geste.variables?.articles_manquants === undefined) return annuler('rendu:articles_inconnus');
      if (geste !== undefined && geste.code === 'T48' && geste.variables?.lien_suivi === undefined) return annuler('rendu:lien_suivi_change');
      if (estBase) {
        const b = await rendreBase(l, prenom, message);
        if (typeof b === 'string') return annuler(`base_${b}`);
        rendu = b;
      } else if (estRedaction) {
        const b = await rendreRedaction(l, prenom, message);
        if (b === null) return;
        if (typeof b === 'string') return annuler(`redaction_${b}`);
        rendu = b;
      } else rendu = geste !== undefined && (geste.code === 'T13' || geste.code === 'T170' || geste.code === 'T180')
        ? rendreMessageDe(geste.code, await modeles(geste.code), { prenom, numero_commande: l.commande, variante: null, transporteur: null, colis: 0, lien_suivi: null })
        : geste !== undefined && geste.code !== 'T13' && geste.code !== 'T170' && geste.code !== 'T180'
        ? rendreNouveauDe(geste.code, await modeles(geste.code), { prenom, numero_commande: l.commande, transporteur: transporteurNomme, ...geste.variables })
        : relance ? rendreNouveauDe(code as unknown as CodeNouveau, await modeles(code as unknown as CodeNouveau), { prenom, numero_commande: l.commande }) // défaut 7
        // Flux manquants : choix du moteur sur un code nouveau, texte actif relu, prénom relu dans Shopify ; un marqueur restant refuse le rendu.
        : estChoixMoteurNouveau(l) ? rendreNouveauDe(code as unknown as CodeNouveau, await modeles(code as unknown as CodeNouveau), { prenom, numero_commande: l.commande, pays_livraison: paysLivraison })
        : code === 'T4' && l.variante?.startsWith(VARIANTE_MANQUANT) === true ? rendreArticleManquant(await modeles('T200'), prenom) // PRODUIT-MANQUANT-1228
        : rendreMessageDe(code, await modeles(code), {
          prenom, numero_commande: l.commande, variante: l.variante, transporteur: l.transporteur, colis: l.colis ?? 0, lien_suivi: lienSuivi,
        });
      if (code === 'T4' && l.variante?.endsWith(VARIANTE_SANS_DELAI) === true) rendu = { ...rendu, corps: sansDejaRecu(rendu.corps, [FAIT_DELAI_PASSE]) }; // PRODUIT-MANQUANT-1228 : délai passé, non écrit
      // CHOIX-CLIENTE-1225 : T5 après un ticket ouvert par le service : la même proposition, juste avant la formule de fin.
      if (code === 'T5' && geste === undefined && await ticketDePreuvePour(l.filId)) {
        const fin = rendu.corps.search(/\n+Bien cordialement/);
        if (fin > 0) { rendu = { ...rendu, corps: `${rendu.corps.slice(0, fin)}\n\n${PROPOSITION_CHOIX}${rendu.corps.slice(fin)}` }; compter('t5_choix_propose'); }
      }
      // Texte actif relu à l'instant : un marqueur « à personnaliser » remis depuis la planification n'est jamais envoyé (rendu:a_personnaliser).
      refuserAPersonnaliser(rendu);
      pieces = [...rendu.pieces.map((p) => ({ nom: p.nom, type: p.type, contenu: lirePiece(p) })), ...(rendu.documents ?? [])];
    } catch (e) {
      if (!(e instanceof ErreurModele)) throw e;
      return annuler(`rendu:${e.detail}`);
    }
    // LANGUE-CLIENTE-1230 : tout est écrit et contrôlé en français ; la traduction vient en dernier, avant les relectures. La réponse d'un geste reste en français : une personne l'a
    // lue et validée ainsi. Hors de la fenêtre d'envoi, la ligne attend : rien n'est traduit.
    const corpsFrancais = rendu.corps;
    const langue = geste !== undefined || o.traduction === undefined ? null
      : langueDeReponse(l.langue, texteOuObjet(analyse.fil), fil.messages.filter((m) => !deNotreCoteBrut(m, o.boite)).map((m) => stripQuoted(m.texte)).join('\n'));
    if (langue !== null && envoiPermis(o.outils.horloge(), new Date(repondu.date), code === 'T1')) {
      const t = await corpsTraduit(o.traduction!, l, rendu.corps, langue, flux!);
      if (t === 'relire') return executerUn(l, instant);
      if (t !== null) rendu = { ...rendu, corps: t };
    }
    // Juste avant l'appel : réglages relus, puis l'instant même (C1, C2). Rien d'autre ne sépare ces contrôles de l'intention. Un refus de
    // débit de Google (rien n'est parti) reprend la ligne entière après l'attente : fil, destinataire, réglages et fenêtre relus à chaque essai.
    if (geste !== undefined) {
      // Réponse d'un geste : sa porte seule (arrêt, position, envoi manuel et clic qui a vu le texte, ou automatique mesuré) ; fermée, la ligne attend
      // (péremption : ENVOI_PERIME_JOURS, puis annulation et exception).
      const p = await geste.porte();
      if (!p.ouverte) {
        if (p.motif === 'arret') coupe = true;
        // Revue de la vague 4 : une réponse sans « texte vu » (T13 d'un geste) ne repartira que si la porte se rouvre seule ; fermée pour un autre motif que
        // l'arrêt ou un passage hors envoi, elle est annulée avec l'exception du geste, tout de suite (jamais l'attente muette jusqu'à envoi_perime).
        if (geste.siFermee !== undefined && p.motif !== 'arret' && p.motif !== 'mode_passage') {
          await o.depot.annulerEtException(l.id, `porte_${p.motif}`, geste.siFermee);
          compter('exception_envoi');
          compter('envoi_annule');
          journal(`fil ${hacherId(l.filId)} : envoi ${code} annulé (porte_${p.motif})`);
          return;
        }
        return void compter(`reponse_geste_porte_${p.motif}`);
      }
    } else {
      const r = await o.depot.reglages(flux!);
      if (r.arret) {
        coupe = true;
        return reporter('interrupteur');
      }
      if (!r.envoiActif) return reporter('envoi_inactif');
      // Flux coupé par son interrupteur (écran des flux) entre la planification et l'envoi : annulation avec exception, jamais une attente muette.
      if (r.fluxCoupe === true) return annuler('flux_coupe');
      if (r.modeFlux !== 'envoi') return reporter('mode_flux');
      if (r.disjoncteurOuvert) return reporter('disjoncteur');
      // K8 : position de la réponse tirée de la base relue juste avant l'intention ; redescendue, annulation avec exception (aucune T15 ne suivra).
      if (estBase && (await o.reponseBase?.depot.position()) !== 'auto') return annuler('base_position');
      // REDACTION-ENVOI-1220 : `redaction_envoi` relu juste avant l'intention ; redescendu en `ombre` (ou illisible) : annulation avec exception.
      if (estRedaction && (await o.redaction?.reglages())?.ouvert !== true) return annuler('redaction_position');
      // Lot V4 : choix du moteur (`moteur_envoi`, avec `moteur_actif`) et brouillon de Brow.X (`brouillons_ouverts`) relus ici, juste avant l'intention : couper ou retirer
      // arrête aussi une ligne déjà planifiée. Un modèle du routeur (T15 d'attente compris) n'est jamais soumis à `moteur_envoi`.
      // Une ligne BASE née d'un choix du moteur (K8 : elle tient lieu de la T15 du moteur) garde la provenance de sa décision : `moteur_envoi` coupé l'arrête aussi.
      if (!relance && !estRedaction && (l.moteur === true || (!estBase && estBrouillon(code)))) {
        const portes = await portesMoteur();
        if (l.moteur === true && !portes.moteurEnvoi) return annuler('moteur_coupe');
        if (brouillonFerme(code, portes.brouillonsOuverts)) return annuler('brouillon_ferme');
      }
      // Lot L5 : relance et T66 sous leur porte relue ici (position, version validée ; réclamation encore ouverte, sans mail de Futurlog ni autre T66).
      // Refusée : annulation avec exception, la ligne `prevu` de l'échéance reste (l'équipe reprend à la seconde échéance), jamais un second essai.
      if (relance) {
        const m = o.depot.porteRelance === undefined ? 'relance_coupee' : await o.depot.porteRelance(code);
        if (m !== null) return annuler(m);
      }
      if (code === 'T66') {
        const m = o.depot.porteT66 === undefined ? 'reponse_reclamation_coupee' : await o.depot.porteT66(l.id, l.commande);
        if (m !== null) return annuler(m);
      }
    }
    // Lot L15 : état du fil relu en base, avant la fenêtre : l'équipe a pu prendre la main depuis l'application (rien dans Gmail), la ligne hors
    // fenêtre ne doit pas attendre. Annulation avec exception `envoi_annule_fil_repris`, jamais en silence (sur une ligne F1, exceptionLigne la dit
    // « ticket ouvert, e-mail à faire », urgente).
    // ESCALIER-REDACTION-1222 : une rédaction de reprise passe (relue par son id) ; la relecture de Gmail plus haut a déjà annulé si l'équipe a écrit depuis.
    if ((await o.depot.etatFil?.(l.filId)) === 'HUMAIN' && !(estRedaction && l.redactionId != null && estRedactionDeReprise(await o.redaction?.relire(l.redactionId)))) return annuler('fil_repris');
    const maintenant = o.outils.horloge();
    // T10, T11, T13 : gardes d'âge de la décision rejouées à l'instant même (gardeTemporelle) ; l'âge ne fait que croître, l'annulation est définitive.
    const tardif = gardeTemporelle(code, suivi, creeeLe, l.creeLe, maintenant);
    if (tardif !== null) return annuler(tardif);
    // T1 : jamais après 16 h 30, ni un autre jour que sa décision (l'enlèvement est passé : « aujourd'hui » serait faux).
    if (code === 'T1' && (!memeJourParis(maintenant, l.auPlusTot) || minutesDansLaJournee(maintenant) > ENLEVEMENT_AU_PLUS_TARD_MIN)) return annuler('t1_apres_enlevement');
    if (!envoiPermis(maintenant, new Date(repondu.date), code === 'T1')) return void compter('envoi_report_fenetre'); // A0, sans compteur
    // Jamais deux réponses (lot L6) : une ligne d'envoi manuel en attente sur le fil passe avant. Si elle part, ce message-ci est annulé au passage
    // suivant (le fil est devenu humain) ; si elle est annulée ou refusée, celui-ci repart. Lu juste avant l'intention. Lot L7a : une ligne `ambigu`
    // (peut-être partie) bloque de même, jusqu'à sa réconciliation ou sa levée par l'équipe (compte distinct).
    const manuel = await o.depot.manuelEnAttente?.(l.filId);
    if (manuel === 'ambigu') return void compter('envoi_manuel_incertain');
    if (manuel) return void compter('envoi_manuel_en_attente');
    // Lot L12, L14 : jamais deux réponses au niveau du DOSSIER (principe en tête de store/relance-fil.ts ; garde `automatique`). Un message de
    // l'équipe en attente ou parti sur un fil frère l'emporte (le geste humain passe avant l'automatique), comme un envoi frère prévu, ambigu ou
    // parti après le message de la cliente (ancre = date de ce message, jamais la décision) : annulation AVEC exception, jamais `nouveau_message`
    // (rien ne ferait revoir ce fil). Puis les frères relus dans Gmail (jobs/freres-gmail.ts) : une réponse de l'équipe tapée dans Gmail après ce
    // message annule de même, un brouillon de l'équipe aussi (motif distinct) ; un frère supprimé dans Gmail (404) ne compte pas (compte
    // `autre_fil_introuvable`) ; autre lecture en échec : la ligne reste planifie (relue au passage suivant).
    const depuisClient = new Date(message.date);
    const faits = await o.depot.faitsFreres?.(l.id, depuisClient);
    const motifFrere = faits ? motifFreres(faits, 'automatique') : null;
    if (motifFrere !== null) return annuler(motifFrere);
    const dansGmail = await freresDansGmail(faits?.fils ?? [], depuisClient, l.filId, 'envoi');
    if (dansGmail === 'attendre') return;
    if (dansGmail !== null) return annuler(dansGmail);
    // S4-HUMAIN-SANS-NUMERO-DECISION (décision par délégation, docs/decisions-delegation.md) : un fil repris par l'équipe sans n°, rattaché ou non au dossier de ce fil
    // (lot S4 ; la règle du dossier ne compte que les réponses postérieures au message de la cliente), l'équipe a répondu à cette cliente : si un tel fil de la MÊME cliente (même demandeur) a reçu un message de l'équipe dans la fenêtre
    // des envois récents (FENETRE_JOURS, celle de R4), la réponse automatique est retenue et rendue à l'équipe, motif propre. Un brouillon seul de l'équipe retient aussi (motif du brouillon).
    // Frère introuvable (404) : ignoré ; autre lecture en échec : la ligne attend (relue au passage suivant).
    const depuisFenetre = new Date(maintenant.getTime() - FENETRE_JOURS * JOUR_MS);
    // AUTRES-CONVERSATIONS-1223 : une rédaction qui a relu une de ces conversations connaît ce que l'équipe y a écrit AVANT le message de la cliente ; celle-là ne la retient
    // que par une réponse écrite depuis. Toute autre conversation reprise, jamais relue, retient comme avant.
    const redigee = estRedaction && l.redactionId != null ? await o.redaction?.relire(l.redactionId) : null;
    const relus = new Set(filsRelusDe(redigee));
    // EQUIPE-ICI-APRES-1224 : une reprise a lu ce que l'équipe a écrit dans CETTE conversation. Ce que l'équipe a écrit ailleurs avant ce dernier mot est dépassé
    // (890 : une réponse d'il y a cinq semaines retenait l'envoi) ; seul un message ou un brouillon écrit ailleurs depuis retient encore.
    const dernierMotIci = estRedactionDeReprise(redigee) ? dernierMotDeLEquipeLu(fil, o.boite, nos, depuisClient.getTime()) : null;
    const depuisAilleurs = new Date(Math.max(depuisFenetre.getTime(), dernierMotIci ?? 0));
    const reprisSansNumero = await o.depot.filsReprisSansNumero?.(l.id, depuisFenetre) ?? [];
    const dansNonRelus = await freresDansGmail(reprisSansNumero.filter((x) => !relus.has(x)), depuisAilleurs, l.filId, 'envoi');
    const dansReprise = dansNonRelus ?? await freresDansGmail(reprisSansNumero.filter((x) => relus.has(x)), depuisClient, l.filId, 'envoi');
    if (dansReprise === 'attendre') return;
    if (dansReprise === 'reponse_deja_partie_autre_fil') return annuler('reponse_equipe_autre_conversation');
    // S4-REPRISE-BROUILLON-SEUL-NON-PROUVE (décision par délégation, docs/decisions-delegation.md) : un fil repris par un brouillon seul de l'équipe est décidé `fil_humain`
    // (le brouillon est de la boîte SAV) ; l'équipe prépare déjà une réponse à cette cliente : même retenue, motif du brouillon de l'équipe (comme sur un fil du dossier).
    if (dansReprise === 'brouillon_equipe_autre_fil') return annuler('brouillon_equipe_autre_fil');
    // C16 : l'intention est écrite AVANT l'appel, avec la réservation de la conversation ; un refus de la conversation annule avec exception
    // (`envoi_annule_conversation_<refus>`), la ligne étant restée `planifie`.
    // LANGUE-CLIENTE-1230 : le français de ce qui part traduit est gardé, sinon la réponse part en français. Partie en français, elle n'est jamais cherchée en mémoire
    // (store/traductions.ts nosReponsesEnFrancais) : un texte gardé à un essai d'avant ne la remplace pas.
    if (langue !== null && rendu.corps !== corpsFrancais && !(await o.traduction!.memoriser(l.messageId, langue, corpsFrancais).catch(() => false))) {
      rendu = { ...rendu, corps: corpsFrancais };
      compter('envoi_non_traduit_non_garde');
    }
    const prevu = await o.depot.marquerPrevu(l.id, empreinteTexte(rendu.corps), rendu.empreinteModele, geste?.evenement ? { evenement: geste.evenement } : undefined);
    if (prevu === false) return void compter('envoi_deja_pris');
    if (prevu !== true) return annuler(`conversation_${prevu.replace(/^conversation_/, '')}`);
    let envoye: { id: string };
    try {
      envoye = await o.outils.envoyer({
        filId: l.filId, destinataire, messageId: l.messageId, messageIdClient: idClient, objetOrigine: repondu.objet, texte: rendu.corps, pieces,
      });
    } catch (e) {
      // Limite de débit ou quota de Google (Simon, 2026-11-11) : refus certain, rien n'est parti. La ligne redevient planifie (ni échec ni report C1).
      // Débit : attente puis nouvel essai, REESSAIS_ENVOI_MAX au plus ; encore refusé, ou limite quotidienne (attendre n'y change rien) :
      // le passage coupe ses envois, la ligne et les suivantes repartent au passage suivant, les plus anciennes d'abord.
      if (estQuotaJournalier(e) || estLimiteDeDebitEnvoi(e)) {
        if (await limiteGmail(e, l.filId, code, () => o.depot.rendrePlanifie(l.id)) === 'coupe') return;
        return executerUn(l, instant, geste); // tout est relu : fil, destinataire, réglages, fenêtre
      }
      const sur = e instanceof ErreurGmail && e.code !== 'envoi_ambigu'; // refus de Google (4xx) ou refus avant l'appel : rien n'est parti
      const detail = `${sur ? 'refus' : 'ambigu'}:${e instanceof ErreurGmail ? e.code : erreurCourte(e)}`.slice(0, 200);
      if (!sur) coupe = true; // partie sans réponse sûre, anomalie : plus aucun envoi dans ce passage (R15 c), le plafond n'a plus lieu de compter
      // Issue et exception dans la même transaction : l'issue ne s'écrit jamais sans son exception (la ligne resterait `prevu`, reprise
      // par la réconciliation). L'exception est écrite avant de relancer un refus d'accès.
      await issueAvecException(l, { statut: sur ? 'echec' : 'ambigu', detail }, sur ? exceptionLigne(l, 'envoi_refuse') : exceptionLigne(l, 'ecriture_ambigue_jamais_de_renvoi', '§6 Gmail ambigu', true));
      journal(`fil ${hacherId(l.filId)} : envoi ${code} ${sur ? 'refusé' : 'ambigu, jamais renvoyé'} (${detail})`);
      compter(sur ? 'envoi_echec' : 'envoi_ambigu');
      if (sur && arretGmail(e)) throw e;
      return;
    }
    if (await estAttente(l, () => ecritParLaCliente(fil, i + 1))) await issueAvecException(l, { statut: 'envoye', gmailMessageId: envoye.id }, exceptionAttente(l));
    else await o.depot.issue(l.id, { statut: 'envoye', gmailMessageId: envoye.id });
    reels++;
    compter('envoi_envoye');
    return;
  }

  async function executerDus(x: { relances?: boolean; fil?: string } = {}): Promise<void> {
    if (o.passageMode !== 'envoi') {
      compter('envoi_non_execute_mode');
      return;
    }
    const instant = o.outils.horloge();
    for (const l of ordreEnvois(await o.depot.dus(instant))) {
      if (coupe) break;
      if (x.fil !== undefined && l.filId !== x.fil) continue;
      // Défaut 2 : une relance attend les décisions du passage (envois dus de fin) ; au début, elle reste due.
      if (x.relances === false && estCodeRelance(l.codeMessage)) {
        compter('relance_attend_les_decisions');
        continue;
      }
      if (reels >= o.plafond) {
        compter('envoi_plafond_atteint'); // C14, A0 : le reste attend le passage suivant, sans compteur
        break;
      }
      await executerUn(l, instant);
    }
  }

  // --- 3 bis. Envois manuels (lot L6) ---

  // Exception du fil d'une ligne manuelle : clé `manuel:<Message-ID>` (unique par ligne), motif court `manuel_<raison>`.
  const exceptionManuelle = (l: Pick<LigneManuelle, 'filId' | 'messageId' | 'demandeurHache'>, raison: string, urgente = false, regle = '§6 envoi manuel'): ExceptionEnvoi =>
    ({ cle: `manuel:${l.messageId}`, filId: l.filId, motif: `manuel_${raison.split(':')[0]}`, regle, urgente, demandeurHache: l.demandeurHache });

  // BROUILLON-PREVENIR-1222 : le brouillon Gmail de l'équipe n'arrête plus la réponse écrite dans l'application ; une campagne le respecte encore.
  const filDuManuel = (l: LigneManuelle, fil: FilGmail): FilGmail => (l.campagneId == null ? sansBrouillons(fil) : fil);
  async function executerUnManuel(m: NonNullable<OptionsEcriture['manuel']>, l: LigneManuelle, instant: Date): Promise<void> {
    // Annulation sans envoi : toujours avec exception (l'équipe relit, le message qu'elle a écrit ne part pas), dans une seule transaction.
    const annuler = async (detail: string): Promise<void> => {
      await m.depot.annulerEtException(l.id, detail, exceptionManuelle(l, detail));
      compter('exception_envoi');
      compter('manuel_annule');
      journal(`fil ${hacherId(l.filId)} : envoi manuel annulé (${detail})`);
    };
    // Arrêt et réglage relus ; jamais le mode du passage, le mode du flux ni le disjoncteur (décisions automatiques seulement).
    const ouvert = async (): Promise<boolean> => {
      const r = await m.depot.reglages();
      if (r.arret) {
        coupe = true;
        compter('manuel_arret');
        return false;
      }
      if (!r.actif) compter('manuel_envoi_coupe');
      return r.actif;
    };
    const veillerFilCoupe = async (): Promise<void> => {
      let fil: FilGmail;
      try {
        fil = await o.outils.lireFil(l.filId);
      } catch (e) {
        if (arretGmail(e)) throw e;
        compter('manuel_lecture_fil_en_echec');
        return;
      }
      const c = controlerFilManuel(filDuManuel(l, fil), o.boite, nosEnvois(await o.depot.nosDuFil(l.filId)), l.demandeurHache, l.messageGmail, l.apresMessage ?? null);
      if (!c.ok && (c.raison === 'nouveau_message' || c.raison === 'reponse_deja_partie')) await annuler(c.raison);
    };
    // Un message du même fil est d'issue incertaine (ligne `ambigu`) : jamais deux réponses ; ligne planifiée avant L7a, qui refuse désormais d'en créer.
    if (l.filAmbigu === true) return annuler('fil_ambigu');
    // Une ligne trop ancienne ne part plus (envoi manuel coupé pendant des jours, puis rouvert) : l'équipe relit.
    if (instant.getTime() - l.creeLe.getTime() > ENVOI_PERIME_JOURS * JOUR_MS) return annuler('envoi_perime');
    // REMBOURSER-ET-PREVENIR-1225 : la réponse annonce un remboursement ; elle attend qu'il soit fait et relu au même montant (core/remboursement.ts suiteReponse).
    if (l.fiche != null) {
      const suite = suiteReponse(l.fiche);
      if (suite === 'attendre') {
        // La cliente écrit pendant l'attente (« finalement, un échange ») : le routeur ne décide pas ce fil tant que la ligne existe ; elle est annulée, l'équipe relit.
        compter('manuel_attend_remboursement');
        return veillerFilCoupe();
      }
      if (suite === 'remboursement_abandonne') return annuler('remboursement_abandonne');
      if (suite === 'remboursement_non_relu') return annuler('remboursement_non_relu');
      if (suite === 'remboursement_different') return annuler('remboursement_different');
    }
    if (!(await ouvert())) {
      // Envoi manuel COUPÉ (pas l'arrêt) : la ligne attend, mais le routeur ne décide pas ce fil tant qu'elle existe (filsManuels). Un nouveau message
      // de la cliente ne doit donc pas rester sans signal jusqu'à la péremption : le fil est relu, et si quelque chose est arrivé, la ligne est
      // annulée avec exception (l'équipe relit). Lecture en échec : la ligne attend.
      if (!coupe) await veillerFilCoupe();
      return;
    }
    // Le texte est relu dans le brouillon : présent, marqueur, un seul destinataire (la boîte), sans copie, rangé dans le fil, texte inchangé.
    if (l.brouillonId === null) return annuler('brouillon_absent');
    let brouillon: BrouillonLu | null;
    try {
      brouillon = await m.outils.lireBrouillon(l.brouillonId);
    } catch (e) {
      if (arretGmail(e)) throw e;
      compter('manuel_lecture_brouillon_en_echec'); // reste planifie : relu au passage suivant
      journal(`fil ${hacherId(l.filId)} : lecture du brouillon manuel en échec (${cleErreurLecture(e)})`);
      return;
    }
    if (brouillon === null) return annuler('brouillon_absent');
    const texte = texteDuManuel(brouillon);
    if (texte === null) return annuler('brouillon_sans_marqueur');
    if (brouillon.a.length !== 1 || brouillon.a[0]!.adresse !== o.boite.toLowerCase() || brouillon.entetes.cc || brouillon.entetes.bcc) return annuler('brouillon_destinataire');
    if (brouillon.threadId !== l.filId) return annuler('brouillon_hors_fil');
    if (empreinteTexte(texte) !== l.empreinte) return annuler('brouillon_modifie');
    // FACTURES-1219, DOCUMENTS-EQUIPE-1228 : documents de l'application et fichiers choisis par l'équipe, repris tels quels ; toute autre pièce refuse.
    const documents = await piecesDuManuel(brouillon, m.outils.lirePiece, brouillon.pieces?.length ? await m.depot.pieces?.(l.id) : []);
    if (!documents.ok && documents.raison === 'brouillon_piece_inconnue') return annuler('brouillon_piece_inconnue');
    if (!documents.ok) return annuler('brouillon_piece_illisible');
    // Fil relu (C4), destinataire relu et même demandeur, rebond, réponse automatique : mêmes contrôles que executerUn (jobs/envoi-manuel.ts).
    let fil: FilGmail;
    try {
      fil = await o.outils.lireFil(l.filId);
    } catch (e) {
      if (arretGmail(e)) throw e;
      compter('manuel_lecture_fil_en_echec'); // reste planifie
      journal(`fil ${hacherId(l.filId)} : relecture en échec (${cleErreurLecture(e)})`);
      return;
    }
    const c = controlerFilManuel(filDuManuel(l, fil), o.boite, nosEnvois(await o.depot.nosDuFil(l.filId)), l.demandeurHache, l.messageGmail, l.apresMessage ?? null);
    if (!c.ok) return annuler(c.raison);
    // Lot L15 (Simon, 2026-11-13) : le message qu'un membre de l'équipe écrit depuis un dossier part dès que possible, sans fenêtre d'envoi ni âge
    // minimal (core/route/calendrier.ts, prochainEnvoiManuel). Une CAMPAGNE (envoi groupé, ligne avec campagne_id) garde la fenêtre (C2), comme
    // avant, sans compteur de report (A0) ; l'envoi automatique garde les siens.
    const maintenantManuel = o.outils.horloge();
    const partiraLe = l.campagneId == null ? prochainEnvoiManuel(maintenantManuel) : null;
    if (partiraLe === null ? !envoiPermis(maintenantManuel, new Date(c.message.date), false) : partiraLe.getTime() > maintenantManuel.getTime()) return void compter('manuel_report_fenetre');
    // Juste avant l'appel : réglages relus, puis l'intention (C16) AVANT messages.send.
    if (!(await ouvert())) return;
    // Lot L12, L14 : jamais deux réponses au niveau du dossier (principe en tête de store/relance-fil.ts ; garde `manuel_passage`). Le geste humain
    // l'emporte sur un envoi automatique frère encore `planifie` : ce message part (traiterManuels passe avant executerDus) et executerUn annule
    // ensuite l'automatique avec exception. Refus, avec exception, quand l'autre réponse est peut-être déjà partie (automatique ou manuelle frère
    // prevu, ambigu, ou partie après le message de la cliente, c.message.date). Puis, VRAIE DERNIÈRE BARRIÈRE (du temps passe entre la demande et
    // l'envoi), les frères relus dans Gmail : une réponse de l'équipe tapée dans Gmail annule (son brouillon
    // aussi, pour une campagne seulement : BROUILLON-PREVENIR-1222) ; lecture en échec : la ligne attend.
    // SUITE-EQUIPE-1221 : pour un message de suite, « depuis » est le dernier message que l'équipe avait sous les yeux, pas celui de la cliente.
    const ancre = l.apresMessage ? fil.messages.find((x) => x.id === l.apresMessage) : undefined;
    const depuisClient = new Date(ancre?.date ?? c.message.date);
    const faits = await m.depot.faitsFreres?.(l.id, depuisClient);
    const motifFrere = faits ? motifFreres(faits, 'manuel_passage') : null;
    if (motifFrere !== null) return annuler(motifFrere);
    const dansGmail = await freresDansGmail(faits?.fils ?? [], depuisClient, l.filId, 'manuel');
    if (dansGmail === 'attendre') return;
    if (dansGmail !== null && (l.campagneId != null || dansGmail !== 'brouillon_equipe_autre_fil')) return annuler(dansGmail);
    if (!(await m.depot.marquerPrevu(l.id))) return void compter('manuel_deja_pris');
    let envoye: { id: string };
    try {
      envoye = await o.outils.envoyer({
        filId: l.filId, destinataire: c.destinataire, messageId: l.messageId, messageIdClient: c.idClient, objetOrigine: c.message.objet, texte, pieces: documents.pieces,
      });
    } catch (e) {
      if (estQuotaJournalier(e) || estLimiteDeDebitEnvoi(e)) {
        if (await limiteGmail(e, l.filId, 'manuel', () => m.depot.rendrePlanifie(l.id)) === 'coupe') return;
        return executerUnManuel(m, l, instant); // tout est relu : brouillon, fil, destinataire, réglages, fenêtre
      }
      const sur = e instanceof ErreurGmail && e.code !== 'envoi_ambigu'; // refus de Google (4xx) ou refus avant l'appel : rien n'est parti
      const detail = `${sur ? 'refus' : 'ambigu'}:${e instanceof ErreurGmail ? e.code : erreurCourte(e)}`.slice(0, 200);
      if (!sur) coupe = true; // partie sans réponse sûre : plus aucun envoi dans ce passage
      await m.depot.issueEtException(
        l.id, { statut: sur ? 'echec' : 'ambigu', detail },
        sur ? exceptionManuelle(l, 'envoi_refuse') : exceptionManuelle(l, 'ecriture_ambigue_jamais_de_renvoi', true, '§6 Gmail ambigu'),
      );
      compter('exception_envoi');
      compter(sur ? 'manuel_echec' : 'manuel_ambigu');
      journal(`fil ${hacherId(l.filId)} : envoi manuel ${sur ? 'refusé' : 'ambigu, jamais renvoyé'} (${detail})`);
      if (sur && arretGmail(e)) throw e;
      return;
    }
    await m.depot.issue(l.id, { statut: 'envoye', gmailMessageId: envoye.id });
    reels++;
    compter('manuel_envoye');
    // Le message est parti : le brouillon n'a plus d'objet. Échec de suppression : inoffensif (To = la boîte, filtré, jamais envoyé d'ici).
    try {
      await m.outils.supprimerBrouillon(l.brouillonId, l.empreinte);
      compter('manuel_brouillon_supprime');
    } catch {
      compter('manuel_brouillon_non_supprime');
    }
  }

  // Réconciliation des lignes manuelles puis clôture des orphelines, puis envoi des `planifie` : au début de tout passage non rejeu.
  async function traiterManuels(): Promise<void> {
    const m = o.manuel;
    if (m === undefined) return;
    const maintenant = o.outils.horloge();
    for (const l of await m.depot.aReconcilier(new Date(maintenant.getTime() - FENETRE_RECONCILIATION_JOURS * JOUR_MS))) {
      let fil: FilGmail;
      try {
        fil = await o.outils.lireFil(l.filId);
      } catch (e) {
        if (arretGmail(e)) throw e;
        compter('manuel_reconciliation_lecture_en_echec');
        continue;
      }
      const trouve = trouverEnvoi(fil, l.messageId);
      if (trouve !== null) {
        await m.depot.issue(l.id, { statut: 'envoye', detail: 'reconcilie', gmailMessageId: trouve.id, envoyeLe: heureReelle(trouve.date) }, ['prevu', 'ambigu']);
        compter('manuel_reconcilie');
      } else if (l.statut === 'prevu') {
        // Intention sans résultat (processus coupé) : parti peut-être, jamais renvoyé.
        await m.depot.issueEtException(l.id, { statut: 'ambigu', detail: 'intention_sans_resultat' }, exceptionManuelle(l, 'ecriture_ambigue_jamais_de_renvoi', true, '§6 processus coupé'), ['prevu']);
        compter('exception_envoi');
        compter('manuel_prevu_sans_resultat');
      } else compter('manuel_ambigu_non_retrouve');
    }
    // `brouillon_prevu` jamais liée à un brouillon (l'application est morte entre l'intention et drafts.create) : sans cette clôture, l'index
    // unique bloquerait le fil pour toujours. Un brouillon éventuel est inoffensif (To = la boîte, filtré, jamais envoyé).
    for (const l of await m.depot.orphelins(new Date(maintenant.getTime() - MANUEL_ORPHELIN_MINUTES * 60_000))) {
      await m.depot.cloreOrpheline(l.id, exceptionManuelle(l, 'creation_sans_resultat', false, '§6 processus coupé'));
      compter('exception_envoi');
      compter('manuel_orphelin_clos');
    }
    const instant = o.outils.horloge();
    for (const l of await m.depot.planifies()) {
      if (coupe) break;
      if (reels >= o.plafond) {
        compter('manuel_plafond_atteint'); // C14 partagé avec les envois automatiques : le reste attend le passage suivant
        break;
      }
      await executerUnManuel(m, l, instant);
    }
  }

  // --- 3 ter. Gestes de H12 b (lot D) ---

  type Gestes = NonNullable<OptionsEcriture['gestes']>;
  // H13, fin (§2.3 g) : un renvoi sans aucun envoi chez Futurlog deux jours ouvrés après sa création est signalé une fois à l'équipe.
  const RENVOI_NON_TRANSMIS_JO = 2;
  const exceptionGeste = (g: Pick<GesteAExecuter, 'id' | 'filId' | 'demandeurHache'>, motif: string, urgente = false): ExceptionEnvoi => ({
    cle: `geste:${g.id}:${motif}`, filId: g.filId, motif: `geste_${motif}`, regle: '§8 H12 b', urgente, demandeurHache: g.demandeurHache,
  });
  // H13 : porte unique, disjoncteur des actions relu (réglage `disjoncteur_gestes`), jamais tenu ouvert en dur. Fiche cliquée par une personne (`vu`) :
  // porte « à confirmer », même en position automatique (lib/gestes-ecran.ts clicPermis juge pareil le clic).
  const porteDe = (r: ReglagesGeste, vu: boolean): PorteReponse => porteReponseGeste(r.position === 'auto' && vu ? 'confirme' : r.position ?? 'coupe', {
    arret: r.arret, envoiManuelActif: r.envoiManuelActif, envoiActif: r.envoiActif, modePassage: o.passageMode, disjoncteurOuvert: r.disjoncteurGestes,
  }, vu);

  // Ligne `envois` d'une réponse de geste : même forme qu'une ligne du routeur ; le code (nouveau) est hors de CodeMessage, la colonne n'a pas de CHECK.
  const ligneReponse = (g: GesteAExecuter, code: CodeNouveau | 'T13' | 'T170' | 'T180', transporteur: string | null, passageId: number): LigneEnvoi => ({
    passageId, decisionId: g.decisionId, filId: g.filId, messageGmail: g.messageGmail, codeMessage: code as unknown as CodeMessage, modele: fichierDuModele(code),
    messageId: nouveauMessageId(o.boite), demandeurHache: g.demandeurHache, commande: g.commande, auPlusTot: o.outils.horloge(), transporteur, colis: null, prenomHache: null,
  });
  // V5-T13-TROP-TARD : « trop tard » chez Futurlog après la demande d'annulation F6. T13 est planifiée seulement si la porte de l'annulation est ouverte à
  // l'instant (position automatique, envoi réel, arrêt levé…) ET si le suivi relu l'admet (30 colisée, 40, 55, 60 : suiviPermis, comme le routeur) ; sinon
  // l'exception d'aujourd'hui, une seule fois (jamais les deux). Aucune ligne `envois` quand la porte est fermée.
  const portePourTropTard = (r: ReglagesGeste): boolean => porteDe(r, false).ouverte;
  const reponseTropTard = (g: Gestes, geste: GesteAExecuter, r: ReglagesGeste, s: SuiviRelu | null): { reponse: LigneEnvoi; exceptionSiNonPlanifiee: ExceptionEnvoi } | null =>
    geste.type === 'annulation' && portePourTropTard(r) && s !== null && suiviPermis('T13', s).ok
      ? { reponse: ligneReponse(geste, 'T13', null, g.passageId), exceptionSiNonPlanifiee: exceptionGeste(geste, 'trop_tard') } : null;

  // Faits relus juste avant l'appel (§8.2) : fil (Gmail, état en base, conversation), suivi Futurlog, commande Shopify. null : une lecture a échoué, le
  // geste attend le passage suivant ; un refus d'accès est relancé. 'introuvable' : commande absente de Shopify.
  async function relireGeste(g: Gestes, geste: GesteAExecuter): Promise<{ fil: FilRelu; futurlog: FaitsFuturlogGeste; shopify: FaitsShopifyGeste; commande: CommandeGeste; texte: string | null; renvoyee: boolean } | null | 'introuvable'> {
    let fil: FilGmail;
    try {
      fil = await o.outils.lireFil(geste.filId);
    } catch (e) {
      if (arretGmail(e)) throw e;
      compter('geste_lecture_fil_en_echec');
      return null;
    }
    const i = fil.messages.findIndex((m) => m.id === geste.messageGmail);
    const nos = nosEnvois(await o.depot.nosDuFil(geste.filId));
    const apres = i < 0 ? null : fil.messages.slice(i + 1).filter((m) => !estNotreEnvoi(m, nos));
    const filRelu: FilRelu = {
      ...messagesApresGeste(apres, o.boite),
      humain: (await o.depot.etatFil?.(geste.filId)) === 'HUMAIN',
      gele: await g.depot.conversationGelee(geste.dossierId),
    };
    // FACTURE-1201 : le geste « tva » ne dépend pas de Futurlog (jamais de lecture du suivi) ; le texte du message est relu avec le fil, EN MÉMOIRE seulement : la
    // valeur du n° de TVA n'en sort que vers l'appel Shopify.
    let texte: string | null = null;
    if (geste.type === 'tva') {
      const analyse = analyserFil(fil, o.boite, nos);
      texte = analyse.type === 'retenu' && analyse.fil.dernierMessage === geste.messageGmail ? analyse.fil.messages.map((m) => m.texte).join('\n') : null;
    }
    let suivi: SuiviRelu | null = null;
    try {
      if (geste.type !== 'tva') suivi = await o.outils.suivi(geste.commande);
    } catch (e) {
      if (e instanceof ErreurAuthFuturlog) throw e;
      compter('geste_lecture_suivi_en_echec');
      return null;
    }
    let commande: CommandeGeste | null;
    try {
      commande = await g.outils.commande(geste.commande);
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      compter('geste_lecture_commande_en_echec');
      return null;
    }
    if (commande === null) return 'introuvable';
    const deja = commande.dejaRembourse !== null && Number(commande.dejaRembourse) > 0;
    return {
      fil: filRelu,
      futurlog: suivi === null ? { etat: null, colis: false } : { etat: suivi.etats[0] ?? null, colis: suivi.colise || suivi.colis.length > 0 },
      shopify: {
        annulee: commande.annulee, expedition: commande.expedition, financier: commande.financier, rembourse: deja || commande.dejaRembourse === null,
        retour: commande.retours.some((r) => r !== 'CANCELED' && r !== 'DECLINED'),
      },
      commande,
      texte,
      renvoyee: suivi?.renvoi === true, // RENVOI-SUIVI-1223 : `#19387BIS`
    };
  }

  // Premier clic vaut preuve (Simon, 2026-11-23) : après un appel décidé par le clic d'une personne, réussi et relu conforme, la preuve du premier appel est
  // posée avec l'auteur du clic. Sans auteur (aucun clic) : rien. Une erreur d'écriture n'annule rien de ce qui est fait : la preuve reste absente, le clic
  // suivant refera un premier appel.
  async function poserPreuveDuClic(g: Gestes, preuve: PreuvePremierAppel, auteur: string | null): Promise<void> {
    if (auteur === null) return;
    try {
      const i = await g.depot.poserPreuve(preuve, auteur);
      compter(`preuve_${preuve}_${i}`);
      if (i === 'posee') journal(`preuve du premier appel ${preuve} posée au clic d'une personne`);
    } catch {
      compter(`preuve_${preuve}_non_posee`);
    }
  }
  async function issueGeste(g: Gestes, geste: GesteAExecuter, i: Omit<IssueGeste, 'geste'>): Promise<void> {
    const change = await g.depot.issue({ ...i, geste: { id: geste.id, etat: geste.etat, etape: geste.etape } });
    if (i.exception !== undefined) {
      levees++;
      compter('exception_envoi');
    }
    compter(change ? `geste_${i.apres.etat}` : 'geste_deja_avance');
  }
  // Écart relu ou chemin fermé : le geste se clôt `sans_objet` (code court), l'équipe est prévenue par une exception du fil ; rien n'est appelé.
  const clore = (g: Gestes, geste: GesteAExecuter, motif: DetailClos, urgente = false): Promise<void> => {
    journal(`geste ${geste.id} (fil ${hacherId(geste.filId)}) : rien n'est fait (${motif})`);
    return issueGeste(g, geste, { apres: { etat: 'sans_objet', etape: null, detail: motif }, exception: exceptionGeste(geste, motif, urgente) });
  };

  // Ticket F6, F7 ou F9 : rendu, réservation (ticket `prevu` et n° sur le geste, une transaction) AVANT l'appel, UN appel, issue dans une transaction.
  // F9 (F9-TICKET-RETOUR-1202) : le n° de commande seul, comme F6 ; un seul ticket F9 par commande (tickets_commande_code, `deja_ligne`).
  async function ticketDuGesteAppel(g: Gestes, geste: GesteAExecuter, etape: 'ticket_f6' | 'ticket_f7' | 'ticket_f9', adresse: AdresseLue | null): Promise<void> {
    const code = etape === 'ticket_f6' ? 'F6' : etape === 'ticket_f7' ? 'F7' : 'F9';
    let rendu: Rendu;
    try {
      const n = geste.commande.replace(/^#/, '');
      // L'adresse relue dans Shopify n'existe qu'ici, en mémoire : elle part dans le ticket, jamais en base ni au journal.
      rendu = rendreNouveauDe(code, await modeles(code), code === 'F7' ? { order_number: n, adresse_livraison: adresse === null ? null : ligneAdresse(adresse) } : { order_number: n });
    } catch (e) {
      if (!(e instanceof ErreurModele)) throw e;
      return clore(g, geste, 'ticket_rendu_impossible');
    }
    const id = await g.depot.reserverTicket({ id: geste.id, etape, filId: geste.filId }, { decisionId: geste.decisionId, commande: geste.commande, codeAction: code, modeleEmpreinte: rendu.empreinteModele });
    if (id === 'pris') return void compter('geste_deja_pris');
    if (id === 'fil_repris') return clore(g, geste, 'fil_humain');
    if (id === 'deja_ligne') return clore(g, geste, 'ticket_deja_ligne');
    let cree: { ticket: string; logId: number | null };
    try {
      cree = await o.outils.creerTicket({ sujet: rendu.objet ?? '', message: rendu.corps, commande: geste.commande, pieces: [] });
    } catch (e) {
      // Refus sûr : rien n'est créé. Tout le reste : issue inconnue, le geste devient `ambigu`, jamais rejoué (une personne vérifie).
      const sur = e instanceof ErreurFuturlog && e.code !== 'ticket_ambigu';
      const detail = `${sur ? 'refus' : 'ambigu'}:${e instanceof ErreurFuturlog ? e.code : erreurCourte(e)}`.slice(0, 200);
      await issueGeste(g, geste, {
        apres: etapeSuivante(etape, sur ? 'refuse_sur' : 'ambigu'),
        ticket: { id, issue: { statut: sur ? 'echec' : 'ambigu', detail, logId: e instanceof ErreurFuturlog && e.logId !== null ? String(e.logId) : null } },
        exception: exceptionGeste(geste, sur ? 'ticket_refuse' : 'ticket_ambigu', !sur),
      });
      compter(sur ? 'geste_ticket_echec' : 'geste_ticket_ambigu');
      journal(`geste ${geste.id} (fil ${hacherId(geste.filId)}) : ticket ${code} ${sur ? 'refusé' : 'ambigu, jamais rejoué'} (${detail})`);
      if (arretFuturlog(e)) throw e;
      return;
    }
    const suite = etapeSuivante(etape, 'accepte');
    const reponse = REPONSES_GESTE[`${etape}:accepte`];
    try {
      await issueGeste(g, geste, {
        apres: suite, ticket: { id, issue: { statut: 'cree', ticketFuturlog: cree.ticket, logId: cree.logId === null ? null : String(cree.logId) } },
        ...(reponse === undefined ? {} : { reponse: ligneReponse(geste, reponse.code, null, g.passageId) }),
      });
    } catch (e) {
      // Le ticket existe chez Futurlog mais rien ne l'écrit : l'équipe le sait tout de suite (jamais un silence), puis l'erreur est relancée.
      await auMieux(lever({ cle: `geste:${geste.id}:ticket_ouvert`, filId: geste.filId, motif: 'geste_ticket_ouvert_suite_a_faire', urgente: true, demandeurHache: geste.demandeurHache }));
      throw e;
    }
    compter(`geste_ticket_${code}_cree`);
  }

  async function avancerUnGeste(g: Gestes, geste: GesteAExecuter): Promise<void> {
    // 1. Réglages relus à l'instant (§8.8) : arrêt (aucun geste, les fiches attendent), puis position du geste.
    const r = await g.depot.reglages(geste.type);
    if (r.arret) {
      coupe = true;
      return void compter('geste_arret');
    }
    if (r.position === null || r.position === 'coupe') {
      // Repassé à « Coupé » : un geste confirmé qui n'a rien commencé redevient à confirmer ; commencé, il attend (jamais défait à moitié).
      const initiale = etapeInitiale(geste.type, geste.voie);
      if (geste.etat === 'confirme' && geste.etape === initiale && await g.depot.rendreAConfirmer(geste.id, initiale)) return void compter('geste_rendu_a_confirmer');
      return void compter(r.position === null ? 'geste_position_illisible' : 'geste_position_coupee');
    }
    const etape = geste.etape;
    if (etape === null) return void compter('geste_sans_etape');
    // 2 bis. H13, correction 6 : annulation demandée à Futurlog, aucun constat d'une personne : le suivi relu décide seul (état 6 : annulée ; colis ou
    // état 35 et plus : trop tard) ; sinon on attend. Un refus écrit en texte libre reste un constat d'une personne (« Futurlog dit que c'est trop tard »).
    if (geste.etat === 'attente_futurlog' && geste.constat === null) {
      if (etape !== 'attente_constat_f6') return void compter('geste_attente_futurlog');
      let s: SuiviRelu | null;
      try {
        s = await o.outils.suivi(geste.commande);
      } catch (e) {
        if (e instanceof ErreurAuthFuturlog) throw e;
        return void compter('geste_lecture_suivi_en_echec');
      }
      const constat = s === null ? null : constatDuSuivi({ etat: s.etats[0] ?? null, colis: s.colise || s.colis.length > 0 });
      if (constat === null) return void compter('geste_attente_futurlog');
      const suite = etapeSuivante(etape, constat);
      compter(`geste_constat_suivi_${constat}`);
      const t13 = suite.etat === 'trop_tard' ? reponseTropTard(g, geste, r, s) : null;
      if (t13 !== null) compter('geste_trop_tard_t13_planifiee');
      return issueGeste(g, geste, {
        apres: constat === 'futurlog_trop_tard' ? { ...suite, constatService: constat } : suite,
        ...(suite.etat === 'trop_tard' ? (t13 !== null ? t13 : { exception: exceptionGeste(geste, 'trop_tard') }) : {}),
      });
    }
    // 2. Constat d'une personne sur la réponse de Futurlog (FORMULES vide) : aucune écriture dehors, la suite et sa réponse planifiée.
    if (geste.etat === 'attente_futurlog') {
      const issue = geste.constat as IssueEtape;
      let suite: Suite;
      try {
        suite = etapeSuivante(etape, issue);
      } catch {
        return void compter('geste_constat_sans_sens');
      }
      const reponse = REPONSES_GESTE[`${etape}:${issue}`];
      let transporteur: string | null = null;
      if (reponse !== undefined) {
        // T58 : `{transporteur}` est le CarrierCode du colis relu, traduit à l'envoi (nomTransporteur) ; aucun colis (état 1) ou code inconnu : la réponse
        // attend le transporteur (attente_transporteur, relue à chaque passage).
        try {
          transporteur = transporteurUnique(await o.outils.suivi(geste.commande));
        } catch (e) {
          if (e instanceof ErreurAuthFuturlog) throw e;
          return void compter('geste_lecture_suivi_en_echec');
        }
      }
      // H13 : « Futurlog a fait le changement » mène à l'attente du transporteur ; connu dès le constat (un seul code relu, traduit par la table fixe) :
      // fait et T58 rendue en entier ; sinon la fiche attend, sans réponse, et le passage relit le suivi (attente_transporteur ci-dessous).
      if (suite.etape === 'attente_transporteur') {
        if (transporteur === null || nomTransporteur(transporteur) === null) return issueGeste(g, geste, { apres: suite });
        suite = etapeSuivante('attente_transporteur', 'transporteur_connu');
      }
      // V5-T13-TROP-TARD : « Futurlog dit que c'est trop tard » cliqué par une personne : T13 sous la même porte, le suivi relu seulement si la porte est ouverte.
      let t13: { reponse: LigneEnvoi; exceptionSiNonPlanifiee: ExceptionEnvoi } | null = null;
      if (suite.etat === 'trop_tard' && etape === 'attente_constat_f6' && portePourTropTard(r)) {
        try {
          t13 = reponseTropTard(g, geste, r, await o.outils.suivi(geste.commande));
        } catch (e) {
          if (e instanceof ErreurAuthFuturlog) throw e;
          return void compter('geste_lecture_suivi_en_echec');
        }
        if (t13 !== null) compter('geste_trop_tard_t13_planifiee');
      }
      return issueGeste(g, geste, {
        apres: suite,
        ...(suite.etat === 'trop_tard' && t13 === null ? { exception: exceptionGeste(geste, 'trop_tard') } : {}),
        ...(t13 !== null ? t13 : {}),
        ...(reponse === undefined ? {} : { reponse: ligneReponse(geste, reponse.code, transporteur, g.passageId) }),
      });
    }
    // 3. Ticket déjà réservé par un passage précédent (coupé pendant l'appel) : sa ligne tranche, jamais un second appel.
    if ((etape === 'ticket_f6' || etape === 'ticket_f7' || etape === 'ticket_f9') && geste.ticketId !== null) {
      const t = await g.depot.ticket(geste.ticketId);
      const issue: IssueEtape = t?.statut === 'cree' ? 'accepte' : t?.statut === 'echec' ? 'refuse_sur' : 'ambigu';
      const reponse = issue === 'accepte' ? REPONSES_GESTE[`${etape}:accepte`] : undefined;
      return issueGeste(g, geste, {
        apres: etapeSuivante(etape, issue),
        ...(issue === 'accepte' ? {} : { exception: exceptionGeste(geste, issue === 'ambigu' ? 'ticket_ambigu' : 'ticket_refuse', issue === 'ambigu') }),
        ...(reponse === undefined ? {} : { reponse: ligneReponse(geste, reponse.code, null, g.passageId) }),
      });
    }
    // 3 bis. Étapes de relecture (H13) : aucun appel neuf, seulement des lectures ; l'issue s'écrit comme une autre.
    if (etape === 'annulation_shopify_main') return relireAnnulationMain(g, geste);
    if (etape === 'ordercancel_job') return relireJobAnnulation(g, geste);
    if (etape === 'attente_transporteur') return relireTransporteur(g, geste);
    // H13, fin : renvoi créé à la main (n° relu dans Shopify), puis attente de son expédition (suivi relu, T48).
    if (etape === 'renvoi_shopify_main') return relireRenvoiMain(g, geste);
    if (etape === 'attente_expedition_renvoi') return relireExpeditionRenvoi(g, geste);
    // 4. Porte (§8.8) : fermée, AUCUN geste (jamais une commande touchée sans que la cliente puisse être prévenue) ; la fiche attend.
    // Automatique sans clic (H13) : admis sous le plafond du jour à sa préparation (store/gestes.ts preparerGesteReel, compté sous verrou) ; plafond
    // retiré depuis : la fiche attend un clic. Renvoi (H13, fin) : ses trois plafonds sont relus à l'intention (reserverIntentionRenvoi), sous verrou.
    if (geste.type !== 'renvoi' && r.position === 'auto' && geste.confirmePar === null && r.plafondJour === null) return void compter('geste_attente_plafond_vide');
    const porte = porteDe(r, geste.confirmePar !== null);
    if (!porte.ouverte) return void compter(`geste_porte_${porte.motif}`);
    // FACTURE-1201 : jamais d'orderUpdate hors d'un passage en envoi (ni ombre, ni brouillon, ni rejeu), même cliqué : la fiche attend le prochain passage en envoi.
    if (etape === 'orderupdate' && o.passageMode !== 'envoi') return void compter('geste_tva_mode_passage');
    // 4 bis. Revue de H13 : orderCancel (ou orderCreate, H13 fin) déjà réservé (intention écrite) : jamais relu ni rappelé ici. Sans cette garde, la
    // commande annulée par l'appel d'un passage mort serait relue « déjà annulée » (le renvoi créé, « déjà fait ») et la fiche close sans objet, sans
    // remboursement ni T47 ; la réconciliation tranche (reconcilierGestes).
    if (etape === 'ordercancel_apres_f6' && (await g.depot.intention(geste.id, 'ordercancel')) !== null) return void compter('geste_deja_pris');
    if (etape === 'ordercreate' && (await g.depot.intention(geste.id, 'ordercreate')) !== null) return void compter('geste_deja_pris');
    if (etape === 'orderupdate' && (await g.depot.intention(geste.id, 'orderupdate')) !== null) return void compter('geste_deja_pris');
    // ANNULATION-AUTO-1228 : sans clic, la demande à Futurlog attend la fin des décisions d'un passage (conversations et tickets relus), puis repasse les obstacles. L'un d'eux : la fiche
    // attend un clic, et l'équipe est prévenue (aucune réponse n'est partie à la cliente).
    if (etape === 'ticket_f6' && geste.confirmePar === null) {
      if (!apresDecisions) return void compter('geste_annulation_attend_les_decisions');
      const obstacle = await o.annulationSansClic?.obstacle({ commande: geste.commande, filId: geste.filId }).catch(() => 'en_echec' as const);
      if (obstacle !== null) {
        compter(`geste_annulation_${obstacle ?? 'sans_controle'}`);
        if (await g.depot.rendreAConfirmer(geste.id, 'ticket_f6', true)) await lever(exceptionGeste(geste, 'annulation_a_confirmer'));
        return;
      }
    }
    // Futurlog a annulé, reste Shopify, et personne n'a cliqué : la cliente a écrit depuis, ou l'équipe tient la conversation : une personne annule dans Shopify, prévenue.
    if (etape === 'ordercancel_apres_f6' && geste.confirmePar === null && geste.type === 'annulation' && r.preuves.ordercancel) {
      if (!apresDecisions) return void compter('geste_annulation_attend_les_decisions');
      const obstacle = await o.annulationSansClic?.obstacle({ commande: geste.commande, filId: geste.filId, depuisDecision: geste.decisionId }).catch(() => 'en_echec' as const);
      if (obstacle !== null) {
        compter(`geste_annulation_shopify_${obstacle ?? 'sans_controle'}`);
        return issueGeste(g, geste, { apres: etapeSuivante(etape, 'sans_preuve'), exception: exceptionGeste(geste, 'annulation_a_confirmer') });
      }
    }
    // 5. Faits relus juste avant l'appel (§8.2), puis la règle pure.
    const faits = await relireGeste(g, geste);
    if (faits === null) return;
    if (faits === 'introuvable') return clore(g, geste, 'commande_introuvable');
    const a = faits.commande.adresse;
    // Renvoi (H13, fin, §2.3 b) : lignes demandées relues contre l'origine (variante, quantité restante, déjà remboursé, stock, valeur) ; renvoi déjà créé
    // cherché par sa source (`sav-geste-<id>`). Recherche sûre : aucune intention n'existe (garde ci-dessus), donc aucun renvoi de ce geste ne peut exister.
    let renvoi: { lignes: { variante: string; quantite: number }[]; valeurCentimes: number | null; relu: NonNullable<Parameters<typeof gestePermis>[0]['renvoi']> } | null = null;
    if (etape === 'ordercreate') {
      // RENVOI-ARTICLES-1228 : articles qu'une personne a ajoutés à la commande, ou brouillon de renvoi déjà demandé pour elle : jamais sans son clic.
      const ajoutes = horsCommande(geste.lignes ?? [], faits.commande.lignes);
      const parPersonne = geste.preparePar !== null && geste.preparePar !== PREPARE_PAR_SERVICE && geste.preparePar !== PREPARE_PAR_CONSTAT_LU;
      if (geste.confirmePar === null && ((parPersonne && ajoutes.length > 0) || (await g.depot.brouillons.deLaCommande(geste.commande)))) {
        await g.depot.rendreAConfirmer(geste.id, 'ordercreate');
        return void compter('geste_renvoi_attente_clic');
      }
      // RENVOI-NOTE-0101 (mesure du 2026-12-31 : 21 des 28 litiges reconnus par Futurlog, sans remboursement, avaient déjà leur renvoi, créé à la main et noté dans Shopify) : sans clic, un renvoi
      // déjà noté rend la fiche à une personne, qui voit la note ; lecture en échec : la fiche attend.
      if (geste.confirmePar === null && g.outils.renvoisNotes !== undefined) {
        let notes: string[];
        try {
          notes = await g.outils.renvoisNotes(geste.commande);
        } catch (e) {
          if (e instanceof ErreurAuthShopify) throw e;
          return void compter('geste_lecture_renvoi_en_echec');
        }
        if (notes.length > 0) {
          await g.depot.rendreAConfirmer(geste.id, 'ordercreate');
          return void compter('geste_renvoi_deja_note');
        }
      }
      const ajouts = geste.confirmePar === null ? [] : await articlesAjoutes(g, ajoutes);
      if (ajouts === null) return;
      const l = lignesDuRenvoi(geste.lignes ?? [], faits.commande.lignes, ajouts);
      if (!l.ok) return clore(g, geste, 'lignes_hors_commande');
      let trouve: string | null;
      try {
        trouve = await g.outils.chercherRenvoi(geste.id);
      } catch (e) {
        if (e instanceof ErreurAuthShopify) throw e;
        return void compter('geste_lecture_renvoi_en_echec');
      }
      renvoi = { lignes: l.lignes, valeurCentimes: l.valeurCentimes, relu: { stockSuffisant: l.stockSuffisant, renvoiTrouve: trouve !== null, rechercheSure: true, lignesRemboursees: l.lignesRemboursees, dejaRenvoyee: faits.renvoyee } };
    }
    // FACTURE-1201 : le n° de TVA est re-extrait du message relu (un seul candidat valide), comparé à l'attribut relu ; la valeur reste en mémoire.
    const valeurTva = etape === 'orderupdate' && faits.texte !== null ? extraireTva(faits.texte) : null;
    // F9-TICKET-RETOUR-1202 : retour déjà annoncé chez Futurlog relu en base juste avant l'appel ; lecture en échec : le geste attend le passage suivant.
    let retourAnnonce: boolean | undefined;
    if (etape === 'ticket_f9' && g.depot.retourAnnonce !== undefined) {
      try {
        retourAnnonce = await g.depot.retourAnnonce(geste.commande);
      } catch {
        return void compter('geste_lecture_retour_en_echec');
      }
    }
    const tva = etape === 'orderupdate' ? tvaRelue(faits.commande, valeurTva) : undefined;
    const permis = gestePermis({
      type: geste.type, etape, porte, fil: faits.fil, futurlog: faits.futurlog, shopify: faits.shopify,
      ...(tva === undefined ? {} : { tva }),
      ...(retourAnnonce === undefined ? {} : { retourAnnonce }),
      ...(geste.type === 'adresse' ? {
        adresse: { empreinteGardee: geste.empreinteAdresse, empreinteRelue: a === null ? null : empreinteAdresse(a), paysGarde: geste.paysGarde, paysRelu: a?.countryCode ?? null },
      } : {}),
      ...(renvoi === null ? {} : { renvoi: renvoi.relu }),
      preuves: r.preuves,
      clicHumain: geste.confirmePar !== null, // premier clic vaut preuve : une fiche cliquée appelle même sans preuve posée
    });
    // Preuve du premier appel absente, sans clic (H13, position automatique) : l'étape Shopify passe à une personne, rien n'est appelé.
    if (!permis.permis) {
      const motif = permis.motif;
      // FACTURE-1201 : sans preuve du premier appel et sans clic, le n° de TVA attend (aucune étape faite à la main) ; déjà posé à l'identique : rien à écrire, la réponse part.
      if (etape === 'orderupdate' && motif === 'sans_preuve') return void compter('geste_tva_attente_preuve');
      if (etape === 'orderupdate' && motif === 'tva_deja_identique') {
        compter('geste_tva_deja_pose');
        return issueGeste(g, geste, { apres: etapeSuivante('orderupdate', 'deja_pose'), reponse: ligneReponse(geste, 'T170', null, g.passageId) });
      }
      if (motif === 'sans_preuve') return issueGeste(g, geste, { apres: etapeSuivante(etape, 'sans_preuve') });
      // Revue de H13 (suite H13-ADRESSE-AUTO-ATTENTE) : changement d'adresse en automatique, sans clic : la nouvelle adresse n'est pas encore saisie dans
      // Shopify ; la fiche attend (relue à chaque passage) au lieu d'être close. Cliquée par une personne (« c'est saisi »), l'écart clôt comme avant.
      // Lot V5 : le marqueur `saisie_adresse_attendue` est écrit une fois, avec UNE exception (clé du geste) : l'équipe sait qu'une adresse attend sa saisie, et le
      // Journal du jour la compte (store/journal-jour.ts adressesASaisir). Aux passages suivants, ni marqueur ni exception : la fiche attend, relue à chaque passage.
      if (motif === 'adresse_inchangee' && r.position === 'auto' && geste.confirmePar === null) {
        if (geste.detail === 'saisie_adresse_attendue') return void compter('geste_attente_saisie_adresse');
        compter('geste_attente_saisie_adresse');
        return issueGeste(g, geste, { apres: { etape: geste.etape, etat: geste.etat, detail: 'saisie_adresse_attendue' }, exception: exceptionGeste(geste, 'saisie_adresse_attendue') });
      }
      return motif === 'porte_fermee' ? void compter('geste_porte_fermee') : clore(g, geste, motif);
    }
    // 6. Un appel : ticket F6 ou F7, orderCancel, orderCreate.
    if (etape === 'ticket_f6' || etape === 'ticket_f7' || etape === 'ticket_f9') return ticketDuGesteAppel(g, geste, etape, a);
    if (etape === 'ordercancel_apres_f6') return annulerDansShopify(g, geste, faits.commande);
    if (etape === 'ordercreate' && renvoi !== null) return creerRenvoiDansShopify(g, geste, r, faits.commande, renvoi);
    if (etape === 'orderupdate' && valeurTva?.ok === true) return poserTvaDansShopify(g, geste, r, faits.commande, valeurTva.valeur);
    return void compter('geste_attente');
  }

  // FACTURE-1201 (décision n° 20 de Simon, 2026-12-01) : orderUpdate du SEUL attribut `vat_number`. `tvaRelue` : l'attribut relu, et le message (un seul candidat valide).
  const tvaRelue = (c: CommandeGeste, v: ReturnType<typeof extraireTva> | null): { attribut: 'absente' | 'identique' | 'differente'; message: 'unique' | 'autre' } => {
    const presente = tvaPresente(c.attributs);
    return {
      message: v?.ok === true ? 'unique' : 'autre',
      attribut: presente === null ? 'absente' : v?.ok === true && tvaCanonique(presente) === v.valeur ? 'identique' : 'differente',
    };
  };
  // Issue inconnue ou intention sans résultat : la commande est relue. Le n° voulu y figure : écrit (jamais rappelé). Sinon l'issue reste inconnue.
  async function tvaPoseeApresRelecture(g: Gestes, geste: GesteAExecuter): Promise<'oui' | 'non' | 'illisible'> {
    const faits = await relireGeste(g, geste);
    if (faits === null || faits === 'introuvable' || faits.texte === null) return 'illisible';
    const v = extraireTva(faits.texte);
    if (!v.ok) return 'illisible';
    const presente = tvaPresente(faits.commande.attributs);
    return presente !== null && tvaCanonique(presente) === v.valeur ? 'oui' : 'non';
  }
  // Intention `geste:<id>:orderupdate` écrite AVANT l'appel ; UN appel (jamais repris) ; issue. Accepté (ou ambigu réglé par la relecture) : le geste est fait, T170
  // planifiée dans la même transaction. Refus sûr : échec et exception. Issue inconnue non réglée : `ambigu`, exception urgente. Aucune valeur dans une base, un journal ou un détail.
  async function poserTvaDansShopify(g: Gestes, geste: GesteAExecuter, r: ReglagesGeste, commande: CommandeGeste, valeur: string): Promise<void> {
    if (!(await g.depot.reserverIntention({ id: geste.id, etape: 'orderupdate', commande: geste.commande }, 'orderupdate'))) return void compter('geste_deja_pris');
    let issue: IssueEcriture<{ pose: boolean }>;
    try {
      issue = await g.outils.poserTva({ orderId: commande.id, attributs: commande.attributs, valeur });
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      issue = e instanceof ErreurArgumentEcriture ? { issue: 'refuse', code: e.code } : { issue: 'ambigu', code: erreurCourte(e).slice(0, 60) };
    }
    if (issue.issue === 'ambigu' && (await tvaPoseeApresRelecture(g, geste)) === 'oui') {
      compter('geste_tva_reglee_par_relecture');
      issue = { issue: 'ok', valeur: { pose: true } };
    }
    if (issue.issue === 'ok') {
      await g.depot.noterResultat(geste.id, 'orderupdate', 'ok');
      compter('geste_tva_posee');
      // Premier clic vaut preuve : la mutation relit l'attribut dans sa réponse (poserTva), sinon l'issue est ambiguë ; un clic réussi pose la preuve.
      if (preuveAPoser('orderupdate', r.preuves, geste.confirmePar !== null) !== null) await poserPreuveDuClic(g, 'orderupdate', geste.confirmePar);
      return issueGeste(g, geste, { apres: etapeSuivante('orderupdate', 'accepte'), reponse: ligneReponse(geste, 'T170', null, g.passageId) });
    }
    await g.depot.noterResultat(geste.id, 'orderupdate', issue.issue === 'refuse' ? 'refuse' : 'ambigu');
    compter(issue.issue === 'refuse' ? 'geste_tva_refusee' : 'geste_tva_ambigue');
    journal(`geste ${geste.id} (fil ${hacherId(geste.filId)}) : orderUpdate du n° de TVA ${issue.issue === 'refuse' ? 'refusé' : 'ambigu, jamais rejoué'} (${issue.code})`);
    return issueGeste(g, geste, {
      apres: etapeSuivante('orderupdate', issue.issue === 'refuse' ? 'refuse_sur' : 'ambigu'),
      exception: exceptionGeste(geste, issue.issue === 'refuse' ? 'orderupdate_refuse' : 'orderupdate_ambigu', issue.issue !== 'refuse'),
    });
  }

  // RENVOI-ARTICLES-1228 : articles hors de la commande d'origine, retrouvés par le relevé des variantes puis relus dans Shopify (référence, stock, prix) ;
  // null : lecture en échec, la fiche attend le passage suivant.
  async function articlesAjoutes(g: Gestes, skus: readonly string[]): Promise<VarianteRelue[] | null> {
    if (skus.length === 0) return [];
    try {
      const ids = await g.depot.variantesDesReferences(skus);
      return ids.length === 0 ? [] : await g.outils.variantes(ids);
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      compter('geste_lecture_variantes_en_echec');
      return null;
    }
  }

  // RENVOI-ARTICLES-1228 : brouillons demandés par l'équipe. Même porte qu'un geste cliqué (réglage du renvoi, pause, envois depuis l'application). Commande et
  // articles relus, demande réservée AVANT l'unique appel, issue écrite ; issue inconnue : `ambigu`, jamais rejouée. Rien n'est expédié ni écrit à la cliente.
  async function traiterBrouillonsRenvoi(g: Gestes): Promise<void> {
    for (let i = await g.depot.brouillons.couper(); i > 0; i--) compter('brouillon_renvoi_coupe');
    const demandes = await g.depot.brouillons.aFaire();
    if (demandes.length === 0) return;
    const porte = porteDe(await g.depot.reglages('renvoi'), true);
    if (!porte.ouverte) return void compter(`brouillon_renvoi_porte_${porte.motif}`);
    for (const b of demandes) {
      let commande: CommandeGeste | null;
      try {
        commande = await g.outils.commande(b.commande);
      } catch (e) {
        if (e instanceof ErreurAuthShopify) throw e;
        compter('geste_lecture_commande_en_echec');
        continue;
      }
      const ajouts = commande === null ? [] : await articlesAjoutes(g, horsCommande(b.lignes, commande.lignes));
      if (ajouts === null) continue;
      const lignes = commande === null ? null : variantesDuBrouillon(b.lignes, commande.lignes, ajouts);
      if (commande === null || lignes === null) {
        await g.depot.brouillons.issue(b.id, { etat: 'refuse', code: commande === null ? 'commande_introuvable' : 'article_introuvable' });
        compter('brouillon_renvoi_refuse');
        continue;
      }
      if (!(await g.depot.brouillons.reserver(b.id))) continue;
      let issue: IssueEcriture<{ id: string }>;
      try {
        issue = await g.outils.creerBrouillon({
          brouillon: b.id, origine: b.commande, client: commande.client, lignes, adresse: commande.adresse,
          modeLivraison: commande.modesLivraison?.[0]?.title ?? null, attributs: commande.attributs,
        });
      } catch (e) {
        if (e instanceof ErreurAuthShopify) { // jeton refusé avant l'appel : rien n'est créé
          await g.depot.brouillons.issue(b.id, { etat: 'refuse', code: 'acces_shopify' });
          throw e;
        }
        issue = e instanceof ErreurArgumentEcriture ? { issue: 'refuse', code: e.code } : { issue: 'ambigu', code: erreurCourte(e).slice(0, 60) };
      }
      await g.depot.brouillons.issue(b.id, issue.issue === 'ok' ? { etat: 'cree', brouillonShopify: issue.valeur.id } : { etat: issue.issue, code: issue.code });
      compter(`brouillon_renvoi_${issue.issue === 'ok' ? 'cree' : issue.issue}`);
      if (issue.issue !== 'ok') journal(`brouillon de renvoi ${b.id} : draftOrderCreate ${issue.issue === 'refuse' ? 'refusé' : 'ambigu, jamais rejoué'} (${issue.code})`);
    }
  }

  // orderCreate (H13, fin, §2.3 c à e) : plafonds relus à l'intention sous verrou (automatique sans clic refusé : la fiche revient à confirmer avec son
  // motif, aucune intention) ; intention `geste:<id>:ordercreate` écrite AVANT l'appel ; UN appel ; issue. Accepté : n° gardé sur l'intention et le
  // geste, attente de l'expédition, T47 planifiée. Refus sûr : échec et exception (« créez le renvoi dans Shopify ») ; issue inconnue : `ambigu`, jamais
  // rejouée, exception urgente (« cherchez-le dans Shopify »).
  async function creerRenvoiDansShopify(
    g: Gestes, geste: GesteAExecuter, r: ReglagesGeste, commande: CommandeGeste, renvoi: { lignes: { variante: string; quantite: number }[]; valeurCentimes: number | null },
  ): Promise<void> {
    if (commande.adresse === null || commande.adresse.countryCode === null || commande.modesLivraison === null || commande.modesLivraison.length === 0) {
      return clore(g, geste, 'renvoi_non_relu');
    }
    // Revue de la vague 3 : un renvoi du service (T64) sans clic suppose le manque prouvé par les lignes ; l'un des deux réglages coupé depuis la préparation
    // (fiche qui attendait : porte, lecture Shopify en échec), la fiche revient à confirmer, aucune intention. Un clic d'une personne décide à sa place.
    if (geste.preparePar === PREPARE_PAR_SERVICE && geste.confirmePar === null && !r.manqueRenvoiOuvert) {
      await g.depot.rendreAConfirmer(geste.id, 'ordercreate');
      return void compter('geste_renvoi_attente_manque_ferme');
    }
    const reservation = await g.depot.reserverIntentionRenvoi(
      { id: geste.id, commande: geste.commande, demandeurHache: geste.demandeurHache, clic: geste.confirmePar !== null }, r.plafondsRenvoi, renvoi.valeurCentimes,
    );
    if (reservation.issue === 'pris') return void compter('geste_deja_pris');
    if (reservation.issue === 'attente') return void compter(`geste_renvoi_attente_${reservation.motif}`);
    let issue: IssueEcriture<{ id: string; numero: string }>;
    try {
      issue = await g.outils.creerRenvoi({
        geste: geste.id, origine: geste.commande, client: commande.client, lignes: renvoi.lignes, adresse: commande.adresse,
        modesLivraison: commande.modesLivraison, attributs: commande.attributs,
      });
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      issue = e instanceof ErreurArgumentEcriture ? { issue: 'refuse', code: e.code } : { issue: 'ambigu', code: erreurCourte(e).slice(0, 60) };
    }
    if (issue.issue === 'ok') {
      await g.depot.noterResultat(geste.id, 'ordercreate', issue.valeur.numero);
      compter('geste_renvoi_cree');
      // Premier clic vaut preuve : premier orderCreate décidé par un clic, preuve absente ; le renvoi créé est relu (même contrôle qu'un renvoi donné par une
      // personne : existe, non annulé, 0,00, même client, articles). Conforme : preuve posée. Écart ou lecture en échec : AUCUNE preuve, rien rejoué, geste
      // `ambigu` avec son n°, exception urgente, aucune T47 (une personne vérifie le renvoi dans Shopify).
      if (preuveAPoser('ordercreate', r.preuves, geste.confirmePar !== null) !== null) {
        const numero = issue.valeur.numero;
        let ecart: string | null;
        try {
          const cree = await g.outils.commande(numero);
          ecart = renvoiMainConforme({ numero: commande.numero, client: commande.client },
            cree === null ? null : { numero: cree.numero, annulee: cree.annulee, totalPaye: cree.totalPaye, client: cree.client, skus: (cree.lignes ?? []).map((l) => l.sku) },
            geste.lignes ?? []);
        } catch (e) {
          if (e instanceof ErreurAuthShopify) throw e;
          ecart = 'lecture';
        }
        if (ecart !== null) {
          compter(`geste_renvoi_relu_${ecart}`);
          journal(`geste ${geste.id} (fil ${hacherId(geste.filId)}) : premier orderCreate relu non conforme (${ecart}), preuve non posée, jamais rejoué`);
          return issueGeste(g, geste, {
            apres: { etape: null, etat: 'ambigu', detail: 'ordercreate_ambigu', commandeRenvoi: numero }, exception: exceptionGeste(geste, 'renvoi_relu_non_conforme', true),
          });
        }
        await poserPreuveDuClic(g, 'ordercreate', geste.confirmePar);
      }
      return issueGeste(g, geste, { apres: { ...etapeSuivante('ordercreate', 'accepte'), commandeRenvoi: issue.valeur.numero }, reponse: ligneReponse(geste, reponseDuRenvoi(geste), null, g.passageId) });
    }
    await g.depot.noterResultat(geste.id, 'ordercreate', issue.issue === 'refuse' ? 'refuse' : 'ambigu');
    compter(issue.issue === 'refuse' ? 'geste_renvoi_refuse' : 'geste_renvoi_ambigu');
    journal(`geste ${geste.id} (fil ${hacherId(geste.filId)}) : orderCreate ${issue.issue === 'refuse' ? 'refusé' : 'ambigu, jamais rejoué'} (${issue.code})`);
    return issueGeste(g, geste, {
      apres: etapeSuivante('ordercreate', issue.issue === 'refuse' ? 'refuse_sur' : 'ambigu'),
      exception: exceptionGeste(geste, issue.issue === 'refuse' ? 'ordercreate_refuse' : 'ordercreate_ambigu', issue.issue !== 'refuse'),
    });
  }

  // Renvoi créé dans Shopify par une personne (preuve d'orderCreate absente, §2.3 f) : le n° donné est relu dans Shopify (core/gestes.ts renvoiMainConforme :
  // existe, non annulé, total 0,00, même client que l'origine relue, chaque SKU) ; conforme : attente de l'expédition et T47 ; écart : n° et constat
  // effacés (la fiche redemande le n°), exception qui dit l'écart.
  async function relireRenvoiMain(g: Gestes, geste: GesteAExecuter): Promise<void> {
    const numero = geste.commandeRenvoi;
    if (geste.constat !== 'renvoi_cree_main' || numero === null) return void compter('geste_attente_renvoi_main');
    let origine: CommandeGeste | null;
    let cree: CommandeGeste | null;
    try {
      origine = await g.outils.commande(geste.commande);
      cree = await g.outils.commande(numero);
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      return void compter('geste_lecture_commande_en_echec');
    }
    if (origine === null) return clore(g, geste, 'commande_introuvable');
    const ecart = renvoiMainConforme({ numero: origine.numero, client: origine.client },
      cree === null ? null : { numero: cree.numero, annulee: cree.annulee, totalPaye: cree.totalPaye, client: cree.client, skus: (cree.lignes ?? []).map((l) => l.sku) },
      geste.lignes ?? []);
    if (ecart !== null) {
      compter(`geste_renvoi_main_${ecart}`);
      if (await g.depot.rejeterRenvoiMain(geste.id, numero, exceptionGeste(geste, `renvoi_main_non_conforme_${ecart}`))) {
        levees++;
        compter('exception_envoi');
      }
      return;
    }
    return issueGeste(g, geste, { apres: etapeSuivante('renvoi_shopify_main', 'renvoi_cree'), reponse: ligneReponse(geste, reponseDuRenvoi(geste), null, g.passageId) });
  }

  // Attente de l'expédition du renvoi (§2.3 g) : suivi Futurlog du n° de renvoi relu à chaque passage ; état 40 ou plus avec un lien de suivi conforme :
  // fait et T48 planifiée. Aucun envoi deux jours ouvrés après l'intention (ou le n° donné par une personne) : UNE exception, la fiche attend toujours.
  async function relireExpeditionRenvoi(g: Gestes, geste: GesteAExecuter): Promise<void> {
    const numero = geste.commandeRenvoi;
    if (numero === null) return void compter('geste_attente_expedition_renvoi');
    let s: SuiviRelu | null;
    try {
      s = await o.outils.suivi(numero);
    } catch (e) {
      if (e instanceof ErreurAuthFuturlog) throw e;
      return void compter('geste_lecture_suivi_en_echec');
    }
    if (s !== null && s.etats.some((e) => e >= 40) && lienSuiviConforme(s.colis).ok) {
      return issueGeste(g, geste, { apres: etapeSuivante('attente_expedition_renvoi', 'renvoi_expedie'), reponse: ligneReponse(geste, 'T48', null, g.passageId) });
    }
    if (geste.detail !== 'renvoi_non_transmis' && (s === null || s.etats.length === 0)) {
      const depuis = geste.constat === 'renvoi_cree_main' ? geste.constatLe : (await g.depot.intention(geste.id, 'ordercreate'))?.creeLe ?? null;
      if (depuis !== null && joursOuvresDepuis(depuis, o.outils.horloge()) >= RENVOI_NON_TRANSMIS_JO) {
        compter('geste_renvoi_non_transmis');
        return issueGeste(g, geste, {
          apres: { etape: 'attente_expedition_renvoi', etat: 'confirme', detail: 'renvoi_non_transmis' }, exception: exceptionGeste(geste, 'renvoi_non_transmis'),
        });
      }
    }
    return void compter('geste_attente_expedition_renvoi');
  }

  // Code transporteur d'un suivi relu : un seul CarrierCode parmi les colis, sinon null.
  const transporteurUnique = (s: SuiviRelu | null): string | null => {
    const codes = [...new Set((s?.colis ?? []).map((c) => c.transporteur ?? null).filter((c): c is string => c !== null))];
    return codes.length === 1 ? codes[0]! : null;
  };

  // orderCancel (H13 §4.2 étape 6) : intention `geste:<id>:ordercancel` écrite AVANT l'appel (un second passage ne la reprend jamais), UN appel, issue.
  // Accepté : le résultat du job est gardé sur l'intention et relu tout de suite ; refus sûr : échec et exception (« annulez dans Shopify, sans
  // rembourser ») ; issue inconnue : `ambigu`, jamais rejouée, exception urgente.
  async function annulerDansShopify(g: Gestes, geste: GesteAExecuter, commande: CommandeGeste): Promise<void> {
    if (!(await g.depot.reserverIntention({ id: geste.id, etape: 'ordercancel_apres_f6', commande: geste.commande }, 'ordercancel'))) return void compter('geste_deja_pris');
    let r: IssueEcriture<AnnulationLancee>;
    try {
      r = await g.outils.annuler({ orderId: commande.id, geste: geste.id });
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      // Argument refusé avant l'appel (rien n'est parti) ; toute autre erreur : issue inconnue.
      r = e instanceof ErreurArgumentEcriture ? { issue: 'refuse', code: e.code } : { issue: 'ambigu', code: erreurCourte(e).slice(0, 60) };
    }
    if (r.issue === 'ok') {
      await g.depot.noterResultat(geste.id, 'ordercancel', r.valeur.resultat);
      await issueGeste(g, geste, { apres: etapeSuivante('ordercancel_apres_f6', 'accepte') });
      compter('geste_ordercancel_lance');
      return relireJobAnnulation(g, { ...geste, etape: 'ordercancel_job' });
    }
    await g.depot.noterResultat(geste.id, 'ordercancel', r.issue === 'refuse' ? 'refuse' : 'ambigu');
    compter(r.issue === 'refuse' ? 'geste_ordercancel_refuse' : 'geste_ordercancel_ambigu');
    journal(`geste ${geste.id} (fil ${hacherId(geste.filId)}) : orderCancel ${r.issue === 'refuse' ? 'refusé' : 'ambigu, jamais rejoué'} (${r.code})`);
    return issueGeste(g, geste, {
      apres: etapeSuivante('ordercancel_apres_f6', r.issue === 'refuse' ? 'refuse_sur' : 'ambigu'),
      exception: exceptionGeste(geste, r.issue === 'refuse' ? 'ordercancel_refuse' : 'ordercancel_ambigu', r.issue !== 'refuse'),
    });
  }

  // Job d'annulation relu (§4.2 étape 6) : en cours, on relit au passage suivant (jamais un second orderCancel) ; échec : `echec` et exception ;
  // réussi : faits d'argent relus (annulerConclue).
  async function relireJobAnnulation(g: Gestes, geste: GesteAExecuter): Promise<void> {
    const gid = await g.depot.resultat(geste.id, 'ordercancel');
    if (gid === null || !gid.startsWith('gid://')) return void compter('geste_job_sans_resultat');
    let lu: ResultatAnnulation | null;
    try {
      lu = await g.outils.resultatAnnulation(gid);
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      return void compter('geste_lecture_job_en_echec');
    }
    if (lu === null || !lu.fini || lu.statut === 'STARTED' || lu.statut === null) return void compter('geste_job_en_cours');
    if (lu.statut === 'FAILED' || lu.annulee !== true) {
      return issueGeste(g, geste, { apres: etapeSuivante('ordercancel_job', 'job_echec'), exception: exceptionGeste(geste, 'ordercancel_echec', true) });
    }
    return annulationConclue(g, geste, 'job_fini');
  }

  // Annulation faite dans Shopify par une personne (preuve absente) : le passage relit cancelledAt ; annulée : mêmes contrôles d'argent.
  async function relireAnnulationMain(g: Gestes, geste: GesteAExecuter): Promise<void> {
    let c: CommandeGeste | null;
    try {
      c = await g.outils.commande(geste.commande);
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      return void compter('geste_lecture_commande_en_echec');
    }
    if (c === null || !c.annulee) return void compter('geste_attente_annulation_shopify');
    return annulationConclue(g, geste, 'shopify_annule', c);
  }

  // Annulation conclue dans Shopify (H13 §4.2 étapes 7 et 8, corrections 2 et 3). L'issue « fait » s'écrit d'abord, dans SA transaction. Puis :
  //  - une somme remboursée relue (> 0) : l'annulation a remboursé par effet de bord, exception urgente, aucune fiche, aucune T53 ;
  //  - paiement seulement autorisé, libéré (VOIDED) : rien à rembourser, exception (l'équipe répond), aucune fiche ;
  //  - payé : la fiche réelle de la commande est rattachée (requalifiée, liée ou créée) dans une SECONDE transaction ; un conflit lève une exception,
  //    jamais un retour en arrière de l'issue. Remboursement coupé : aucune fiche, exception « remboursement à faire ».
  async function annulationConclue(g: Gestes, geste: GesteAExecuter, issue: 'job_fini' | 'shopify_annule', relue?: CommandeGeste): Promise<void> {
    let c: CommandeGeste | null = relue ?? null;
    if (c === null) {
      try {
        c = await g.outils.commande(geste.commande);
      } catch (e) {
        if (e instanceof ErreurAuthShopify) throw e;
        return void compter('geste_lecture_commande_en_echec'); // le job reste à relire : rien n'est perdu
      }
    }
    if (c === null) return void compter('geste_lecture_commande_en_echec');
    const etape = issue === 'job_fini' ? 'ordercancel_job' : 'annulation_shopify_main';
    const deja = centimesDe(c.dejaRembourse);
    const suite = apresAnnulation(c.financier);
    const motif = deja === null || deja > 0 ? 'rembourse_par_annulation' : suite === 'paiement_libere' ? 'paiement_libere' : suite === 'equipe' ? 'statut_financier_inattendu' : null;
    // Premier clic vaut preuve : orderCancel fait par le SERVICE (job relu), commande relue annulée sans rien remboursé (payée, ou paiement libéré) : la preuve
    // d'orderCancel sans remboursement est posée avec l'auteur du clic. Une annulation faite à la main (`shopify_annule`) ou un écart d'argent ne pose rien.
    if (issue === 'job_fini' && c.annulee && (motif === null || motif === 'paiement_libere')) await poserPreuveDuClic(g, 'ordercancel', geste.confirmePar);
    // Revue H13 (M8) : l'issue « fait » porte ce qui suit l'annulation (`detail`), pour que la fiche dise vrai : remboursé par effet de bord,
    // paiement libéré, statut inattendu, ou remboursement à faire à la main (position coupée, lue AVANT d'écrire l'issue).
    if (motif !== null) {
      compter(`geste_annulation_${motif}`);
      return issueGeste(g, geste, { apres: { ...etapeSuivante(etape, issue), detail: motif }, exception: exceptionGeste(geste, motif, motif === 'rembourse_par_annulation') });
    }
    const rr = await g.depot.reglagesRemboursement();
    if (rr.position === null || rr.position === 'coupe') {
      await issueGeste(g, geste, { apres: { ...etapeSuivante(etape, issue), detail: 'remboursement_a_faire' } });
      compter('geste_annulation_remboursement_coupe');
      return lever({ ...exceptionGeste(geste, 'remboursement_a_faire'), urgente: false });
    }
    await issueGeste(g, geste, { apres: etapeSuivante(etape, issue) });
    let lecture: LectureMontants | null = null;
    try {
      lecture = await g.outils.montants(geste.commande);
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      compter('geste_lecture_montants_en_echec'); // la fiche naît sans montant ferme (manques écrits), une personne le fixe
    }
    const rattache = await g.depot.rattacherFiche({ dossierId: geste.dossierId, commande: geste.commande, gesteId: geste.id, montants: montantsPourFiche(lecture, 0) });
    if ('conflit' in rattache) {
      compter(`geste_fiche_${rattache.conflit}`);
      return lever({ ...exceptionGeste(geste, `fiche_${rattache.conflit}`), urgente: true });
    }
    compter(`geste_fiche_${rattache.issue}`);
  }

  // Attente du transporteur (H13, V8) : colis remis (40 ou plus) avant T58 : plus lieu d'être, l'équipe ; un seul code connu : fait et T58 planifiée.
  async function relireTransporteur(g: Gestes, geste: GesteAExecuter): Promise<void> {
    let s: SuiviRelu | null;
    try {
      s = await o.outils.suivi(geste.commande);
    } catch (e) {
      if (e instanceof ErreurAuthFuturlog) throw e;
      return void compter('geste_lecture_suivi_en_echec');
    }
    if (s !== null && s.etats.some((e) => e >= 40)) {
      return issueGeste(g, geste, { apres: etapeSuivante('attente_transporteur', 'colis_parti'), exception: exceptionGeste(geste, 'colis_parti') });
    }
    const code = transporteurUnique(s);
    if (code === null || nomTransporteur(code) === null) return void compter('geste_attente_transporteur');
    return issueGeste(g, geste, { apres: etapeSuivante('attente_transporteur', 'transporteur_connu'), reponse: ligneReponse(geste, 'T58', code, g.passageId) });
  }

  // --- Remboursement par le service (H13 §5.3) ---
  // Porte de T53 d'abord (jamais d'argent rendu sans pouvoir le dire à la cliente), puis relecture Shopify juste avant, règle pure
  // (core/remboursement.ts remboursementPermis), intention sous verrou du jour (store/remboursements.ts reserverRemboursement : `rembourse_en_cours`,
  // clé d'idempotence), UN appel refundCreate, issue. `ambigu` : jamais rejoué, relu au passage suivant (hausse de totalRefundedSet égale au montant :
  // faite). Périmètre réglé (H13, `remboursement_perimetre`, core/remboursement.ts ficheDansLePerimetre) : par défaut, seulement une fiche née d'une
  // annulation du service ; en valeur large, toute fiche dont la règle donne un montant, si sa conversation est sûre (store/remboursements.ts
  // FIL_DE_FICHE : un seul fil, une décision) ; sans elle, jamais : rien ne dirait à la cliente que l'argent est rendu, une personne la traite.
  // Vérification de H13 (constat 2) : UNE règle avec la fiche (core/remboursement.ts cheminRemboursement) ; en automatique, « Je valide » ne referme
  // jamais la porte automatique ouverte (avant : la fiche cliquée passait par « à confirmer », fermée sans envois depuis l'application, et restait là).
  const cheminDe = (r: ReglagesRemboursement, vu: boolean): CheminRemboursement => cheminRemboursement(r.position, vu, {
    arret: r.arret, envoiManuelActif: r.envoiManuelActif, envoiActif: r.envoiActif, modePassage: o.passageMode, disjoncteurOuvert: r.disjoncteurGestes,
  });
  const porteRemboursement = (r: ReglagesRemboursement, vu: boolean): PorteReponse => {
    const c = cheminDe(r, vu);
    return c.ouverte ? { ouverte: true } : c;
  };
  const exceptionFiche = (f: FicheAExecuter, motif: string, urgente = false): ExceptionEnvoi => ({
    // Préfixe connu de store/tableau.ts (PREFIXES_EXECUTEUR) : l'exception de la fiche suit son geste.
    cle: `geste:${f.gesteId ?? `fiche${f.id}`}:remboursement_${motif}`, filId: f.filId!, motif: `remboursement_${motif}`, regle: '§5 H13', urgente, demandeurHache: f.demandeurHache,
  });

  // Refus de core/remboursement.ts remboursementPermis lus dans les faits (relecture Shopify) ou dans la fiche : jamais levés par un passage suivant.
  const REFUS_RENDUS_A_UNE_PERSONNE: ReadonlySet<RefusRemboursement> = new Set<RefusRemboursement>([
    'regle_non_executable', 'montant_absent', 'non_annulee', 'non_payee', 'non_remboursable', 'devise', 'deja_rembourse', 'montant_change', 'plusieurs_paiements',
    'commande_annulee', 'depasse_le_reste',
  ]);
  // Demande de l'équipe (core/remboursement.ts REGLE_EQUIPE) : aucune confirmation à la cliente, donc aucune conversation exigée ; l'exception d'une
  // fiche rendue ou d'une issue inconnue n'est écrite que si la fiche a une conversation sûre (sinon elle se lit sur la page des remboursements).
  const exceptionSiFil = (f: FicheAExecuter, motif: string, urgente = false): ExceptionEnvoi | undefined => (f.filId === null ? undefined : exceptionFiche(f, motif, urgente));

  async function relireRemboursement(g: Gestes, f: FicheAExecuter): Promise<RemboursementRelu | null> {
    try {
      return await g.outils.remboursementRelu(f.commande);
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      compter('remboursement_lecture_en_echec');
      return null;
    }
  }

  async function rembourserUne(g: Gestes, r: ReglagesRemboursement, f: FicheAExecuter): Promise<void> {
    // Périmètre réglé, lu AVANT toute lecture dehors (la même règle juge encore dans remboursementPermis) ; une issue inconnue est toujours relue.
    if (f.etat !== 'ambigu' && !ficheDansLePerimetre(r.perimetre, f)) return void compter('remboursement_hors_annulation_du_service');
    // Interrupteur du flux de la règle (produit endommagé : flux produit_defectueux) : coupé, le service ne rembourse pas ; la fiche attend (une personne
    // peut la rembourser dans Shopify). Une issue inconnue reste relue : la relecture n'écrit rien dehors.
    const fluxDeLaRegle = FLUX_DE_REGLE[f.regle];
    if (f.etat !== 'ambigu' && fluxDeLaRegle !== undefined && (r.fluxCoupes ?? []).includes(fluxDeLaRegle)) return void compter('remboursement_flux_coupe');
    // Issue inconnue d'un passage précédent : relue, jamais rejouée. Avant le test de la conversation : la relecture n'en a pas besoin, et la
    // conversation d'une fiche réservée est figée à la réservation (migration 0056), un second fil rattaché ensuite ne la rend plus muette.
    if (f.etat === 'ambigu') {
      const relu = await relireRemboursement(g, f);
      const hausse = relu === null || relu.dejaRembourseCentimes === null || f.dejaRembourseCentimes === null ? null : relu.dejaRembourseCentimes - f.dejaRembourseCentimes;
      if (hausse === null || hausse <= 0 || hausse !== f.montantProposeCentimes) return void compter('remboursement_ambigu_non_tranche');
      await g.depot.issueRemboursement(f.id, { statut: 'fait', refundId: null, differenceCentimes: hausse }, 'ambigu');
      return void compter('remboursement_ambigu_relu_fait');
    }
    const equipe = f.regle === REGLE_EQUIPE;
    if (f.filId === null && !equipe) return void compter('remboursement_sans_conversation_sure');
    // Demande de l'équipe : seulement en position réglée « à confirmer » (jamais par la porte automatique, même cliquée) ; le clic est jugé plus bas.
    if (equipe && r.position !== 'confirme') return void compter('remboursement_equipe_hors_confirme');
    const vu = f.valideePar !== null; // « Je valide » sur une fiche qui montrait T53 : le clic de la position « confirmé »
    const chemin = cheminDe(r, vu);
    if (!chemin.ouverte) return void compter(`remboursement_porte_${chemin.motif}`);
    const relu = await relireRemboursement(g, f);
    if (relu === null) return void compter('remboursement_commande_introuvable');
    // Règle de ligne (produit endommagé) : le montant est recalculé juste avant l'appel, par la même règle qu'à la création de la fiche, sur les montants
    // relus dans Shopify (jamais sur le message de la cliente) ; lecture en échec : aucun appel, la fiche est relue au passage suivant.
    let montantRecalculeCentimes: number | null = null;
    if (f.regle !== 'annulation_avant_expedition' && !equipe) {
      let lecture: LectureMontants | null;
      try {
        lecture = await g.outils.montants(f.commande);
      } catch (e) {
        if (e instanceof ErreurAuthShopify) throw e;
        return void compter('remboursement_lecture_montants_en_echec');
      }
      if (lecture === null) return void compter('remboursement_commande_introuvable');
      montantRecalculeCentimes = montantPropose(f.regle, montantsPourFiche(lecture, f.dejaRembourseCentimes)).centimes;
    }
    const position = chemin.position;
    const permis = remboursementPermis({
      position, perimetre: r.perimetre, preuve: r.preuve, versionApi: r.versionApi, clicDonne: vu,
      fiche: {
        regle: f.regle, etat: f.etat, montantProposeCentimes: f.montantProposeCentimes, manques: f.manques, dejaRembourseCentimes: f.dejaRembourseCentimes,
        gesteId: f.gesteId, gesteFait: f.gesteFait,
      },
      relu: {
        annulee: relu.annulee, statutFinancier: relu.statutFinancier, remboursable: relu.remboursable, devisePaiement: relu.devisePaiement,
        dejaRembourseCentimes: relu.dejaRembourseCentimes, suggereCentimes: relu.suggereCentimes, transactions: relu.transactions, montantRecalculeCentimes,
      },
      plafonds: { parRemboursementCentimes: r.plafondUnite, parJourCentimes: r.plafondJour },
      sommeDuJourCentimes: await g.depot.sommeDuJour(o.outils.horloge()),
    });
    if (!permis.permis) {
      // Revue de H13 : un refus lu dans les faits (ou une fiche sans montant ferme) ne passera pas seul : la fiche revient à une personne, avec une
      // exception, et le service ne la reprend plus (jamais d'argent dû oublié en silence). Les autres refus (clic attendu, plafond, porte) : elle attend.
      if (REFUS_RENDUS_A_UNE_PERSONNE.has(permis.code)) {
        compter(`remboursement_${permis.code}`);
        if (await g.depot.rendreAUnePersonne(f.id, `a_la_main_${permis.code}`, exceptionSiFil(f, permis.code, true))) compter('remboursement_rendu_a_une_personne');
        return;
      }
      // Vérification de H13 (constat 1) : plafond absent, ou montant au-dessus d'un plafond (par remboursement ou du jour à lui seul) : la fiche ne
      // passera jamais seule. Non cliquée et « Je valide » permis (porte « à confirmer » ouverte) : elle attend ce clic, la fiche le dit
      // (`service_au_clic`) ; sinon elle revient à une personne, avec une exception urgente. Seule la somme du jour qui déborde attend demain.
      if (REFUS_PLAFOND_DURABLES.has(permis.code)) {
        compter(`remboursement_${permis.code}`);
        const auClic = cheminDe(r, true);
        if (!vu && auClic.ouverte && auClic.position === 'confirme') return void compter('remboursement_attend_le_clic');
        if (await g.depot.rendreAUnePersonne(f.id, `a_la_main_${permis.code}`, exceptionSiFil(f, permis.code, true))) compter('remboursement_rendu_a_une_personne');
        return;
      }
      return void compter(`remboursement_${permis.code}`);
    }
    // Intention : sous verrou du jour, la somme engagée est relue (faites + en cours + ambiguës) ; plafond du jour seulement en automatique.
    const res = await g.depot.reserverRemboursement(f.id, position === 'auto' && r.plafondJour !== SANS_PLAFOND ? r.plafondJour : null, o.outils.horloge(), f.gesteId === null ? f.decisionId : null);
    if (!res.ok) return void compter(`remboursement_${res.code}`);
    let issue: IssueEcriture<{ refundId: string | null }>;
    try {
      issue = await g.outils.rembourser({ orderId: relu.id, fiche: f.id, cle: res.cle, montant: montantShopify(permis.centimes), gateway: permis.gateway, parentId: permis.parentId });
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      issue = e instanceof ErreurArgumentEcriture ? { issue: 'refuse', code: e.code } : { issue: 'ambigu', code: 'erreur_inconnue' };
    }
    const code = (x: string): string => x.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 60) || 'inconnu';
    if (issue.issue === 'refuse') {
      await g.depot.issueRemboursement(f.id, { statut: 'refuse', detail: code(`refus_${issue.code}`) }, 'rembourse_en_cours', exceptionSiFil(f, 'refuse'));
      return void compter('remboursement_refuse');
    }
    if (issue.issue === 'ambigu') {
      await g.depot.issueRemboursement(f.id, { statut: 'ambigu', detail: code(`ambigu_${issue.code}`) }, 'rembourse_en_cours', exceptionSiFil(f, 'ambigu', true));
      journal(`remboursement fiche ${f.id} : issue inconnue, jamais rejouée`);
      return void compter('remboursement_ambigu');
    }
    // Accepté : la hausse relue fait foi (jamais le montant proposé) ; illisible : ambigu, relue au passage suivant.
    const apres = await relireRemboursement(g, f);
    const hausse = apres === null || apres.dejaRembourseCentimes === null || f.dejaRembourseCentimes === null ? null : apres.dejaRembourseCentimes - f.dejaRembourseCentimes;
    if (hausse === null || hausse <= 0) {
      await g.depot.issueRemboursement(f.id, { statut: 'ambigu', detail: 'relecture_absente' }, 'rembourse_en_cours', exceptionSiFil(f, 'relecture_absente', true));
      return void compter('remboursement_ambigu');
    }
    await g.depot.issueRemboursement(f.id, { statut: 'fait', refundId: issue.valeur.refundId, differenceCentimes: hausse }, 'rembourse_en_cours',
      hausse === permis.centimes ? undefined : exceptionSiFil(f, 'montant_different', true));
    compter('remboursement_fait');
    // Premier clic vaut preuve : remboursement fait au clic « Je valide » sans preuve posée, hausse relue égale au montant : preuve de refundCreate posée.
    // Jamais par une demande de l'équipe : son montant est saisi par une personne, il ne prouve pas le remboursement d'une règle du service (la preuve
    // ouvrirait l'automatique aux autres fiches).
    if (!r.preuve && !equipe && hausse === permis.centimes) await poserPreuveDuClic(g, 'refundcreate', f.valideePar);
  }

  async function traiterRemboursements(g: Gestes): Promise<void> {
    const fiches = await g.depot.fichesARembourser();
    if (fiches.length > 0) {
      const r = await g.depot.reglagesRemboursement();
      if (r.arret) {
        coupe = true;
        return void compter('remboursement_arret');
      }
      if (r.position !== null && r.position !== 'coupe') {
        for (const f of fiches) {
          if (coupe) break;
          await rembourserUne(g, r, f);
        }
      } else compter('remboursement_position_coupee');
    }
    // T53 (H12-T53-PLANIFICATION) : une fiche née d'une annulation du service, faite (par une personne ou le service) avec une hausse relue, et
    // aucune T53 sur le fil : la réponse est planifiée ; elle part sous la porte du remboursement (envoyerReponsesGestes).
    // PD-REMBOURSEMENT-AUTO : la confirmation suit la règle (T53 pour une annulation, T63 pour un produit endommagé), jamais un texte faux.
    for (const f of await g.depot.fichesSansReponse()) {
      const confirmation = CONFIRMATION_DE_REGLE[f.regle];
      if (f.filId === null || f.decisionId === null || f.messageGmail === null || confirmation === undefined) continue;
      await g.depot.planifierReponse({
        passageId: g.passageId, decisionId: f.decisionId, filId: f.filId, messageGmail: f.messageGmail, codeMessage: confirmation as unknown as CodeMessage,
        modele: fichierDuModele(confirmation), messageId: nouveauMessageId(o.boite), demandeurHache: f.demandeurHache, commande: f.commande, auPlusTot: o.outils.horloge(),
        transporteur: null, colis: null, prenomHache: null,
      });
      compter(`reponse_${confirmation.toLowerCase()}_planifiee`);
    }
  }

  // Réponse planifiée d'un geste : envoyée par executerUn sous la porte du geste, relue à l'instant (position, arrêt, envoi manuel, clic vu).
  async function envoyerReponsesGestes(g: Gestes): Promise<void> {
    const instant = o.outils.horloge();
    for (const { ligne, geste } of await g.depot.reponsesDues(instant)) {
      if (coupe) break;
      if (reels >= o.plafond) {
        compter('reponse_geste_plafond_atteint');
        break;
      }
      const d = REPONSE_PAR_CODE.get(ligne.codeMessage);
      // T53 ou T63 d'une fiche sans geste (périmètre réglé, H13) : la fiche remboursée par le service dont ce fil est la conversation sûre. T63 n'est
      // jamais lue sur un geste d'annulation du fil (une annulation se confirme par T53).
      const confirmationSeule = d?.vu === 'remboursement' && (d.code === 'T53' || d.code === 'T63') && (geste === null || d.code === 'T63') ? d.code : null;
      const ficheSeule = confirmationSeule === null ? null : await g.depot.ficheSansGesteDuFil(ligne.filId, confirmationSeule);
      if (ficheSeule === null && d?.code === 'T63') {
        await o.depot.annulerEtException(ligne.id, 'reponse_sans_geste', exceptionLigne({ ...ligne, actions: [] }, 'envoi_annule_reponse_sans_geste'));
        compter('exception_envoi');
        compter('reponse_geste_sans_geste');
        continue;
      }
      if (ficheSeule !== null) {
        const f = ficheSeule;
        const montant = f.etat === 'faite' && f.differenceRelueCentimes !== null && f.differenceRelueCentimes > 0 ? euros(f.differenceRelueCentimes) : undefined;
        const vu = !f.faiteParService || f.valideePar !== null;
        await executerUn(ligne, instant, {
          code: d!.code, evenement: d!.evenement(f.id), porte: async () => porteRemboursement(await g.depot.reglagesRemboursement(), vu),
          ...(montant === undefined ? {} : { variables: { montant_rembourse: montant } }),
        });
        continue;
      }
      if (d === undefined || geste === null || geste.type !== d.type) {
        await o.depot.annulerEtException(ligne.id, 'reponse_sans_geste', exceptionLigne({ ...ligne, actions: [] }, 'envoi_annule_reponse_sans_geste'));
        compter('exception_envoi');
        compter('reponse_geste_sans_geste');
        continue;
      }
      if (d.vu === 'remboursement') {
        // T53 : montant = hausse relue de la fiche liée ; porte du remboursement (texte vu : fiche validée, ou « Je l'ai fait » d'une personne).
        const f = await g.depot.ficheDuGeste(geste.id);
        const montant = f?.etat === 'faite' && f.differenceRelueCentimes !== null && f.differenceRelueCentimes > 0 ? euros(f.differenceRelueCentimes) : undefined;
        const vu = f !== null && (!f.faiteParService || f.valideePar !== null);
        await executerUn(ligne, instant, {
          code: d.code, evenement: d.evenement(f?.id ?? geste.id), porte: async () => porteRemboursement(await g.depot.reglagesRemboursement(), vu),
          ...(montant === undefined ? {} : { variables: { montant_rembourse: montant } }),
        });
        continue;
      }
      if (d.vu === 'renvoi') {
        // Lot V2 : T47 et T64 ne se remplacent jamais (le renvoi du service répond par T64, celui d'une personne par T47) ; T48 suit les deux.
        if ((d.code === 'T47' || d.code === 'T64') && d.code !== reponseDuRenvoi({ preparePar: geste.preparePar ?? null })) {
          await o.depot.annulerEtException(ligne.id, 'reponse_sans_geste', exceptionLigne({ ...ligne, actions: [] }, 'envoi_annule_reponse_sans_geste'));
          compter('exception_envoi');
          compter('reponse_geste_sans_geste');
          continue;
        }
        // T47, T64 et T48 (H13, fin) : n° du renvoi gardé sur le geste ; T47 : phrase fixe des articles (jamais un nom de produit) ; T48 : lien de suivi du renvoi
        // relu à l'instant (même règle que T11). « Texte vu » : le clic « Créer le renvoi », ou le n° d'un renvoi créé à la main.
        const variables: Record<string, string> = {};
        if (geste.commandeRenvoi !== null && geste.commandeRenvoi !== undefined) variables.numero_commande_renvoi = geste.commandeRenvoi;
        if (d.code === 'T47' && geste.lignes !== null && geste.lignes !== undefined && geste.lignes.length > 0) variables.articles_renvoyes = articlesRenvoyes(geste.lignes);
        if (d.code === 'T64' && geste.lignes !== null && geste.lignes !== undefined && geste.lignes.length > 0) variables.articles_manquants = articlesManquants(geste.lignes);
        if (d.code === 'T48' && variables.numero_commande_renvoi !== undefined) {
          let s: SuiviRelu | null;
          try {
            s = await o.outils.suivi(variables.numero_commande_renvoi);
          } catch (e) {
            if (e instanceof ErreurAuthFuturlog) throw e;
            compter('geste_lecture_suivi_en_echec');
            continue; // la ligne reste planifiée, relue au passage suivant
          }
          const lien = lienSuiviConforme(s?.colis);
          if (lien.ok && lien.lien !== null) variables.lien_suivi = lien.lien;
        }
        const vuRenvoi = geste.confirmePar !== null || geste.constat === 'renvoi_cree_main';
        await executerUn(ligne, instant, { code: d.code, evenement: d.evenement(geste.id), porte: async () => porteDe(await g.depot.reglages('renvoi'), vuRenvoi), variables });
        continue;
      }
      if (d.code === 'T13') {
        // V5-T13-TROP-TARD : jamais de « texte vu » (la fiche ne montre pas ce texte) ; la porte de l'annulation, relue ici, décide seule (automatique mesuré).
        await executerUn(ligne, instant, {
          code: d.code, evenement: d.evenement(geste.id), porte: async () => porteDe(await g.depot.reglages(geste.type), false),
          siFermee: exceptionGeste({ id: geste.id, filId: ligne.filId, demandeurHache: ligne.demandeurHache }, 'trop_tard'),
        });
        continue;
      }
      const vu = d.vu === 'confirme' ? geste.confirmePar !== null : geste.constatPar !== null;
      await executerUn(ligne, instant, { code: d.code, evenement: d.evenement(geste.id), porte: async () => porteDe(await g.depot.reglages(geste.type), vu) });
    }
  }

  // REMBOURSER-ET-PREVENIR-1225 : le remboursement vient d'être fait dans ce passage : la réponse que la personne a vue au clic part tout de suite (traiterManuels, plus tôt, l'a
  // laissée attendre). Mêmes contrôles et même plafond que toute réponse de l'équipe.
  async function envoyerApresRemboursement(): Promise<void> {
    const m = o.manuel;
    if (m === undefined) return;
    const instant = o.outils.horloge();
    for (const l of await m.depot.planifies()) {
      if (coupe || reels >= o.plafond) break;
      if (l.fiche != null && suiteReponse(l.fiche) === 'envoyer') await executerUnManuel(m, l, instant);
    }
  }

  let apresDecisions = false;
  async function traiterGestes(p: { apresDecisions?: boolean } = {}): Promise<void> {
    apresDecisions = p.apresDecisions === true;
    const g = o.gestes;
    if (g === undefined) return;
    // Lot B : réclamations dont le colis est livré, avant les gestes (aucune écriture dehors : levée interne ou exception).
    const suivi = await g.depot.suivreReclamations?.();
    if (suivi !== undefined) {
      for (let i = 0; i < suivi.leves; i++) compter('reclamation_levee_etat');
      for (let i = 0; i < suivi.exceptions; i++) compter('reclamation_colis_livre_equipe');
    }
    // Lot V3a : constats lus de Futurlog, avant les gestes (un constat d'adresse posé ici est avancé dans ce même passage ; un renvoi préparé en `auto` aussi).
    const lus = await g.depot.appliquerConstatsLus?.();
    if (lus !== undefined) {
      for (const [nom, n] of [['renvoi_prepare', lus.renvois], ['adresse_constatee', lus.adresses], ['exception', lus.exceptions], ['ferme', lus.fermes], ['en_echec', lus.echecs]] as const) {
        for (let i = 0; i < n; i++) compter(`constat_lu_${nom}`);
      }
    }
    for (const geste of await g.depot.aExecuter()) {
      if (coupe) break;
      await avancerUnGeste(g, geste);
    }
    if (!coupe) await traiterBrouillonsRenvoi(g);
    if (!coupe) await traiterRemboursements(g);
    if (!coupe) await envoyerApresRemboursement();
    if (!coupe) await envoyerReponsesGestes(g);
  }

  // --- Préparation réelle depuis une décision (H13 §4.1, corrections 5 et 9) ---
  // Jamais en rejeu, jamais en ombre (mode_cron relu en base, pas le mode effectif de la décision) : en ombre, seules les fiches simulées de l'ombre
  // naissent. Annulation ou adresse (core/preparation.ts gesteDeDecision, la même conclusion que l'ombre) : position relue ; coupée : rien ;
  // automatique : bornée par le plafond du jour (store/gestes.ts preparerGesteReel). Remboursement conclu dû : fiche réelle à valider si sa position
  // n'est pas coupée. Aucune écriture dehors : seules des lectures (adresse, montants).
  async function preparerRenvoiAConfirmer(g: NonNullable<typeof o.gestes>, c: ContexteDecision, p: { commande: string; lignes: LigneRenvoi[] }): Promise<void> {
    const r = await g.depot.reglages('renvoi');
    if (r.modeCron === null || !preparationReelle(r.modeCron)) return void compter('preparation_ombre');
    if (r.position === null || r.position === 'coupe') return void compter('preparation_position_coupee');
    const lignes = conclureRenvoi({ constat: 'futurlog_reconnait_erreur', renvoiApresPerte: false, lignes: p.lignes });
    if ('aucun' in lignes) return void compter(`preparation_renvoi_propose_${lignes.aucun}`);
    const res = await g.depot.preparer({
      decisionId: c.decisionId, filId: c.filId, messageGmail: c.messageGmail, commande: p.commande, type: 'renvoi', voie: 'ordercreate',
      lignes: lignes.lignes, prepare: { par: PREPARE_PAR_SERVICE, le: o.outils.horloge() },
    }, 'confirme', r.plafondJour, o.outils.horloge());
    compter(res === 'sans_dossier' ? 'preparation_sans_dossier' : `preparation_renvoi_propose_${res.issue}`);
  }

  // ANNULATION-AUTO-1228 (Simon, 2026-12-28) : sans clic seulement APRÈS une première annulation réussie avec un clic (preuve d'orderCancel posée), sous le plafond du jour, sans ticket sur
  // la commande. `strict` : conclue par le vocabulaire fermé du routeur ; sinon l'IA relit les messages, et au moindre doute la fiche attend un clic.
  async function positionAnnulation(c: ContexteDecision, d: Pick<ContexteDecision, 'entree' | 'sortie'>, commande: string, strict: boolean, r: ReglagesGeste): Promise<'confirme' | 'auto'> {
    if (r.position !== 'auto') return 'confirme';
    if (r.plafondJour === null) return strict ? 'auto' : 'confirme'; // sans plafond, la fiche naît à confirmer et le dit (preparerGesteReel, `plafond_vide`)
    if (!r.preuves.ordercancel) {
      compter('annulation_auto_attend_premier_clic');
      return 'confirme';
    }
    // Fermée à cet instant (arrêt, envoi coupé, disjoncteur des actions, passage hors envoi) : la fiche naît à confirmer et la réponse d'attente part, jamais un silence.
    if (!porteDe(r, false).ouverte || d.entree === null || c.laisseALEquipe === true || annulationReserveeAUnePersonne(d.entree, d.sortie)) {
      compter('annulation_auto_a_une_personne');
      return 'confirme';
    }
    const avis = await o.annulationSansClic?.permise({ commande, filId: c.filId, messages: d.entree.messages.map((m) => m.texte), strict }).catch(() => 'en_echec' as const) ?? 'en_echec';
    compter(`annulation_auto_${avis}`);
    return avis === 'permise' ? 'auto' : 'confirme';
  }

  // Rend vrai si une annulation est née sans clic : sa réponse (T54) part avec le ticket, aucune autre ne doit partir pour ce message.
  async function preparer(c: ContexteDecision): Promise<boolean> {
    const etat = { annulationAuto: false };
    await preparerFiches(c, etat);
    return etat.annulationAuto;
  }
  async function preparerFiches(c: ContexteDecision, etat: { annulationAuto: boolean }): Promise<void> {
    const g = o.gestes;
    if (g === undefined || c.rejeu) return;
    // REPRISE-APRES-DEMANDE-1203 : une décision remplacée par la reprise après T9 en ombre prépare ce que la décision du jour aurait préparé, jamais ce que la
    // reprise a calculé (sa route n'est qu'une mesure).
    const d = c.preparationDuJour ?? c;
    if (c.preparationDuJour !== undefined) compter('preparation_decision_du_jour');
    try {
      const conclu = d.intentions === undefined ? null : gesteDeDecision(d.entree, d.sortie, d.intentions.A, d.intentions.B);
      const fd = ficheDeDecision(d.entree, d.sortie);
      const rd = renvoiDeDecision(d.entree, d.sortie); // lot V2 : manque prouvé par les lignes, le routeur a décidé `article_manquant_renvoi`
      // GESTES-REELS-1225 : rien de conclu par le routeur : fiche à confirmer si les faits la prouvent (jamais automatique, même si la position l'est).
      const pd = conclu !== null || fd !== null || rd !== null || d.intentions === undefined ? null : gesteAConfirmerDeDecision(d.entree, d.sortie, d.intentions.A, d.intentions.B);
      if (pd?.type === 'renvoi') return await preparerRenvoiAConfirmer(g, c, pd);
      // Conversation que l'équipe tient déjà : le clic serait toujours refusé à la relecture (`fil_humain`). Aucune fiche, la demande lui reste.
      if (pd !== null && (pd.type === 'annulation' || pd.type === 'retour') && (await o.depot.etatFil?.(c.filId)) === 'HUMAIN') return void compter('preparation_conversation_reprise');
      const gd = conclu ?? (pd === null ? null : { commande: pd.commande, type: pd.type, voie: pd.voie });
      if (gd === null && fd === null && rd === null) return;
      const r = await g.depot.reglages(gd?.type ?? (rd === null ? 'annulation' : 'renvoi'));
      if (r.modeCron === null || !preparationReelle(r.modeCron)) return void compter('preparation_ombre');
      if (rd !== null) {
        // La décision n'a ni réponse ni action : un renvoi qui ne naît pas ne doit pas disparaître en silence (exception de l'équipe, une par message).
        const sansRenvoi = async (motif: string): Promise<void> => {
          compter(`preparation_renvoi_manque_${motif}`);
          await lever({ cle: `geste:manque:${c.messageGmail}`, filId: c.filId, motif: `geste_renvoi_manque_${motif}`, regle: '§8 D-V2', demandeurHache: c.demandeurHache });
        };
        const lignes = conclureRenvoi({ constat: 'futurlog_reconnait_erreur', renvoiApresPerte: false, lignes: rd.lignes });
        if (r.position === null || r.position === 'coupe') await sansRenvoi('position_coupee');
        else if ('aucun' in lignes) await sansRenvoi(lignes.aucun);
        else {
          const res = await g.depot.preparer({
            decisionId: c.decisionId, filId: c.filId, messageGmail: c.messageGmail, commande: rd.commande, type: 'renvoi', voie: 'ordercreate',
            lignes: lignes.lignes, prepare: { par: PREPARE_PAR_SERVICE, le: o.outils.horloge() },
          }, r.position, r.plafondJour, o.outils.horloge());
          if (res === 'sans_dossier') await sansRenvoi('sans_dossier');
          else if (res.issue === 'existe') await sansRenvoi('deja_ouvert');
          else compter(`preparation_renvoi_${res.issue}${res.motifAttente === null ? '' : `_${res.motifAttente}`}`);
        }
      } else if (gd !== null && r.position !== null && r.position !== 'coupe') {
        let adresse: { empreinteAdresse: string | null; paysGarde: string | null } = { empreinteAdresse: null, paysGarde: null };
        // Lot V5 : une préparation qui ne peut pas naître (adresse illisible, dossier absent) ne reste pas un simple compteur : une exception du message, une
        // seule (clé du message), dit à l'équipe que rien n'est préparé. La décision n'a ni réponse ni action pour cette demande.
        const impossible = async (raison: string): Promise<void> => {
          compter(`preparation_impossible_${gd.type}_${raison}`);
          await lever({ cle: `geste:preparation:${c.messageGmail}`, filId: c.filId, motif: `preparation_impossible_${gd.type}`, regle: '§8 H13 V5', demandeurHache: c.demandeurHache });
        };
        if (gd.type === 'adresse') {
          const cmd = await g.outils.commande(gd.commande);
          if (cmd === null || cmd.adresse === null) {
            compter('preparation_adresse_illisible');
            return impossible('adresse_illisible');
          }
          adresse = { empreinteAdresse: empreinteAdresse(cmd.adresse), paysGarde: /^[A-Z]{2}$/.test(cmd.adresse.countryCode ?? '') ? cmd.adresse.countryCode : null };
        }
        const position = gd.type === 'annulation' ? await positionAnnulation(c, d, gd.commande, pd === null, r) : pd === null ? r.position : 'confirme';
        const res = await g.depot.preparer({ decisionId: c.decisionId, filId: c.filId, messageGmail: c.messageGmail, commande: gd.commande, type: gd.type, voie: gd.voie, ...adresse },
          position, r.plafondJour, o.outils.horloge());
        if (gd.type === 'annulation' && res !== 'sans_dossier' && res.issue === 'creee' && res.position === 'auto') etat.annulationAuto = true;
        compter(res === 'sans_dossier' ? 'preparation_sans_dossier' : `preparation_${gd.type}_${res.issue}${res.motifAttente === null ? '' : `_${res.motifAttente}`}`);
        if (res === 'sans_dossier') await impossible('sans_dossier');
      } else if (gd !== null) compter('preparation_position_coupee');
      if (fd !== null) {
        // PRODUIT-DEFECTUEUX-SUITE : la décision des photos conformes n'a ni réponse ni exception ; une fiche qui ne naît pas (position coupée, dossier
        // absent, fiche déjà ouverte) ne doit pas disparaître en silence : une exception de l'équipe, une par message.
        const photos = d.sortie.motif === MOTIF_PHOTOS_DEFAUT_VISIBLES;
        const sansFiche = async (raison: string): Promise<void> => {
          compter(`preparation_fiche_produit_endommage_${raison}`);
          await lever({ cle: `fiche:photos:${c.messageGmail}`, filId: c.filId, motif: 'fiche_produit_endommage_impossible', regle: '§8 H13, série 4 (produit endommagé)', demandeurHache: c.demandeurHache });
        };
        const rr = await g.depot.reglagesRemboursement();
        if (rr.position === null || rr.position === 'coupe') {
          compter('preparation_remboursement_coupe');
          return photos ? sansFiche('position_coupee') : undefined;
        }
        let lecture: LectureMontants | null = null;
        try {
          lecture = await g.outils.montants(fd.commande);
        } catch (e) {
          if (e instanceof ErreurAuthShopify) throw e;
          compter('preparation_montants_en_echec');
        }
        const res = await g.depot.preparerFiche({ decisionId: c.decisionId, commande: fd.commande, regle: fd.regle, montants: montantsPourFiche(lecture, fd.montants.dejaRembourse ?? null) });
        compter(`preparation_remboursement_${res}`);
        if (photos && res !== 'creee') await sansFiche(res);
      }
    } catch (e) {
      if (e instanceof ErreurAuthShopify) throw e;
      compter('preparation_en_echec');
      journal(`fil ${hacherId(c.filId)} : préparation en échec (${erreurCourte(e)})`);
    }
  }

  // --- 3. Réconciliation ---

  async function reconcilier(): Promise<void> {
    const depuis = new Date(o.outils.horloge().getTime() - FENETRE_RECONCILIATION_JOURS * JOUR_MS);
    // TRAITEES-JUSTES-1225 (765, 826 : « l'équipe vérifie ce point », écrit avant que la règle existe) : une promesse déjà partie revient à l'équipe, y compris quand
    // annonceUneSuite apprend une nouvelle phrase. Une fois par envoi (clé `attente:<Message-ID>`), aucun e-mail.
    for (const l of await o.depot.promessesARelire?.() ?? []) {
      const r = await o.redaction?.relire(l.redactionId).catch(() => null);
      if (r == null || !annonceUneSuite(r)) continue;
      await auMieux(lever(exceptionAttente(l)));
      compter('promesse_rattrapee');
    }
    for (const l of await o.depot.aReconcilier(depuis)) {
      let fil: FilGmail;
      try {
        fil = await o.outils.lireFil(l.filId);
      } catch (e) {
        if (arretGmail(e)) throw e;
        compter('envoi_reconciliation_lecture_en_echec');
        continue;
      }
      const trouve = trouverEnvoi(fil, l.messageId);
      if (trouve !== null) {
        const issue: IssueEnvoi = { statut: 'envoye', detail: 'reconcilie', gmailMessageId: trouve.id, envoyeLe: heureReelle(trouve.date) };
        const rang = fil.messages.findIndex((m) => m.id === trouve.id);
        if (await estAttente(l, () => ecritParLaCliente(fil, rang < 0 ? fil.messages.length : rang))) await issueAvecException(l, issue, exceptionAttente(l), ['prevu', 'ambigu']);
        else await o.depot.issue(l.id, issue, ['prevu', 'ambigu']);
        compter('envoi_reconcilie');
      } else if (l.statut === 'prevu') {
        // Intention sans résultat (processus coupé) : parti peut-être, jamais renvoyé.
        await issueAvecException(l, { statut: 'ambigu', detail: 'intention_sans_resultat' }, exceptionLigne(l, 'ecriture_ambigue_jamais_de_renvoi', '§6 processus coupé', true), ['prevu']);
        compter('envoi_prevu_sans_resultat');
      } else compter('envoi_ambigu_non_retrouve');
    }
    // Tickets `prevu` : le passage est mort pendant l'appel Futurlog (le verrou prouve qu'aucun autre ne tourne). Le ticket est peut-être
    // ouvert : ambigu, jamais rejoué, exception urgente (le routeur lit déjà `ambigu` : ecriture_futurlog_ambigue au prochain message).
    for (const t of await o.depot.ticketsAReconcilier()) {
      await o.depot.issueTicketEtException(t.id, { statut: 'ambigu', detail: 'intention_sans_resultat' }, {
        cle: `ticket:${t.id}:${t.decisionId}:reconcilie`, filId: t.filId, motif: 'ecriture_futurlog_ambigue', regle: '§6 processus coupé', urgente: true, demandeurHache: t.demandeurHache,
      });
      compter('ticket_prevu_sans_resultat');
      compter('exception_envoi');
    }
    // Tickets `cree` d'un passage antérieur dont la décision n'a ni ligne envois ni exception : le processus est mort entre l'issue du
    // ticket et la planification de son e-mail, ou l'exception du catch n'a pu s'écrire. Même clé que ticketOuvertSansEmail : une fois
    // l'exception écrite, le ticket sort de la requête.
    for (const t of await o.depot.ticketsCreesSansEmail()) {
      await lever({ cle: `ticket:${t.id}:${t.decisionId}`, filId: t.filId, motif: 'ticket_ouvert_email_a_faire', regle: '§6 processus coupé', urgente: true, demandeurHache: t.demandeurHache });
      compter('ticket_cree_sans_email');
    }
    // Décisions d'envoi effectif d'un passage `interrompu` ou clos en échec `exception_non_ecrite` (jamais réussi : passage.ts, clotureDuPassage)
    // sans ligne envois ni exception : le processus est mort entre la décision et sa planification, ou l'exception de `planifier` n'a pu
    // s'écrire. Le mode du flux est relu (la décision n'en garde pas la trace) : un flux sorti de l'envoi n'a rien à envoyer. Même clé que
    // `planifier` : l'exception écrite, la décision sort de la requête.
    for (const d of await o.depot.decisionsSansLigne(depuis)) {
      const flux = fluxDeDecision({ route: d.route, codeMessage: d.codeMessage });
      if (flux === null || (await o.depot.reglages(flux)).modeFlux !== 'envoi') continue;
      await lever({ cle: `decision:${d.id}`, filId: d.filId, motif: 'planification_interrompue', regle: '§6 processus coupé', demandeurHache: d.demandeurHache });
      compter('decision_sans_ligne');
    }
    await reconcilierGestes();
  }

  // Revue de H13 : écritures Shopify d'un processus coupé (job tué, délai du planificateur) entre la réservation et l'issue. Appelé au DÉBUT d'un passage,
  // sous le verrou : aucun autre passage ne tourne, donc tout ce qui est encore « en cours » a été laissé par un passage mort. Jamais un second appel :
  //  - intention orderCancel sans issue écrite sur le geste : résultat noté (gid) : la suite reprend par la relecture du job ; refus noté : échec ;
  //    rien de noté (l'appel est peut-être parti) : `ambigu`, exception urgente, une personne vérifie dans Shopify ;
  //  - fiche `rembourse_en_cours` : `ambigu` (intention_sans_resultat), exception urgente ; la relecture de totalRefundedSet (hausse égale au montant :
  //    faite, puis T53) tranche au passage suivant, sans jamais rappeler refundCreate.
  async function reconcilierGestes(): Promise<void> {
    const g = o.gestes;
    if (g === undefined) return;
    for (const geste of await g.depot.aExecuter()) {
      if (geste.etat !== 'confirme' || geste.etape !== 'ordercancel_apres_f6') continue;
      const i = await g.depot.intention(geste.id, 'ordercancel');
      if (i === null) continue;
      if (i.resultat !== null && i.resultat.startsWith('gid://')) {
        await issueGeste(g, geste, { apres: etapeSuivante('ordercancel_apres_f6', 'accepte') });
        compter('geste_ordercancel_reconcilie_lance');
        continue;
      }
      const refuse = i.resultat === 'refuse';
      if (i.resultat === null) await g.depot.noterResultat(geste.id, 'ordercancel', 'ambigu');
      await issueGeste(g, geste, {
        apres: etapeSuivante('ordercancel_apres_f6', refuse ? 'refuse_sur' : 'ambigu'),
        exception: exceptionGeste(geste, refuse ? 'ordercancel_refuse' : 'ordercancel_ambigu', !refuse),
      });
      compter(refuse ? 'geste_ordercancel_reconcilie_refuse' : 'geste_ordercancel_sans_resultat');
    }
    // H13, fin : intention orderCreate sans issue écrite sur le geste (processus coupé) : n° noté, ou renvoi retrouvé par sa source (un fait positif,
    // sûr) : accepté, attente de l'expédition, T47 ; refus noté : échec ; rien trouvé : `ambigu`, exception urgente, jamais rejoué.
    for (const geste of await g.depot.aExecuter()) {
      if (geste.etat !== 'confirme' || geste.etape !== 'ordercreate') continue;
      const i = await g.depot.intention(geste.id, 'ordercreate');
      if (i === null) continue;
      let numero = i.resultat !== null && /^#\d{4,7}$/.test(i.resultat) ? i.resultat : null;
      if (numero === null && i.resultat === null) {
        try {
          numero = await g.outils.chercherRenvoi(geste.id);
        } catch (e) {
          if (e instanceof ErreurAuthShopify) throw e;
          compter('geste_lecture_renvoi_en_echec');
          continue; // relu à la réconciliation suivante ; l'exécuteur ne rappelle jamais (garde d'intention)
        }
        if (numero !== null) await g.depot.noterResultat(geste.id, 'ordercreate', numero);
      }
      if (numero !== null) {
        await issueGeste(g, geste, { apres: { ...etapeSuivante('ordercreate', 'accepte'), commandeRenvoi: numero }, reponse: ligneReponse(geste, reponseDuRenvoi(geste), null, g.passageId) });
        compter('geste_renvoi_reconcilie_trouve');
        continue;
      }
      const refuse = i.resultat === 'refuse';
      if (i.resultat === null) await g.depot.noterResultat(geste.id, 'ordercreate', 'ambigu');
      await issueGeste(g, geste, {
        apres: etapeSuivante('ordercreate', refuse ? 'refuse_sur' : 'ambigu'),
        exception: exceptionGeste(geste, refuse ? 'ordercreate_refuse' : 'ordercreate_ambigu', !refuse),
      });
      compter(refuse ? 'geste_renvoi_reconcilie_refuse' : 'geste_renvoi_sans_resultat');
    }
    // FACTURE-1201 : intention orderUpdate sans issue écrite (processus coupé) : résultat noté `ok` : accepté ; `refuse` : échec ; rien de noté : la commande est relue,
    // le n° voulu y figure (accepté) ou non (`ambigu`, exception urgente) ; jamais un second appel.
    for (const geste of await g.depot.aExecuter()) {
      if (geste.etat !== 'confirme' || geste.etape !== 'orderupdate') continue;
      const i = await g.depot.intention(geste.id, 'orderupdate');
      if (i === null) continue;
      let pose = i.resultat === 'ok';
      if (i.resultat === null || i.resultat === 'ambigu') {
        const relu = await tvaPoseeApresRelecture(g, geste);
        if (relu === 'illisible') {
          compter('geste_tva_relecture_en_echec');
          continue; // relue à la réconciliation suivante
        }
        pose = relu === 'oui';
        if (i.resultat === null) await g.depot.noterResultat(geste.id, 'orderupdate', pose ? 'ok' : 'ambigu');
      }
      if (pose) {
        await issueGeste(g, geste, { apres: etapeSuivante('orderupdate', 'accepte'), reponse: ligneReponse(geste, 'T170', null, g.passageId) });
        compter('geste_tva_reconcilie_posee');
        continue;
      }
      const refuse = i.resultat === 'refuse';
      await issueGeste(g, geste, {
        apres: etapeSuivante('orderupdate', refuse ? 'refuse_sur' : 'ambigu'),
        exception: exceptionGeste(geste, refuse ? 'orderupdate_refuse' : 'orderupdate_ambigu', !refuse),
      });
      compter(refuse ? 'geste_tva_reconcilie_refusee' : 'geste_tva_sans_resultat');
    }
    for (const f of await g.depot.fichesEnCours()) {
      // Conversation figée à la réservation (migration 0056) : toujours connue d'une fiche réservée depuis ; sans elle (réservée avant 0056), la fiche est
      // tout de même rendue ambiguë pour être relue, sans exception (qui demande une conversation).
      if (await g.depot.issueRemboursement(f.id, { statut: 'ambigu', detail: 'intention_sans_resultat' }, 'rembourse_en_cours', f.filId === null ? undefined : exceptionFiche(f, 'ambigu', true))) {
        compter('remboursement_en_cours_sans_resultat');
      }
    }
  }

  // --- 5. Relances des réclamations Futurlog (décision de Brow.X, réunion du 2026-11-30, qui remplace H10 c) ---
  // « Relance tous les 4 jours, autant de fois que nécessaire » : la règle est core/relance-futurlog.ts (relanceDue). Pour chaque ticket F1, F2, F3 `cree` :
  //  - interrupteur d'arrêt : rien du tout ; `relance_futurlog_active` coupé (ou illisible) : rien ;
  //  - piste : réelle seulement si le passage est en envoi et les réglages du flux du ticket ouverts (envoi_actif, mode du flux, disjoncteur fermé, flux
  //    en marche, reglagesOuverts) ; sinon simulée (ombre : ligne `simulee` visible dans le dossier, aucun appel) ;
  //  - rendu du modèle (F8, F4, F5) avec les faits relus (n° de suivi relu dans Futurlog pour F8, saisie de la validation F2 pour F4) ;
  //  - réglages relus juste avant, puis réservation sous verrou du ticket (faits relus, règle rejouée, ligne au rang de la règle, clé unique) ;
  //  - un appel ReplySupportRequest ; issue et exception dans une transaction ; issue inconnue `ambigu`, jamais rejouée, urgente.
  // Plafond atteint : exception « réclamation sans réponse après N relances », une fois, plus aucun appel. Comptes `relances_futurlog_*`.
  const R_REGLE = 'Relance Futurlog (Brow.X, 2026-11-30)';
  const exceptionRelance = (f: Pick<FaitsTicketRelance, 'id' | 'filId' | 'demandeurHache'>, suffixe: string, motif: string, urgente: boolean): ExceptionEnvoi => ({
    cle: `ticket:${f.id}:${suffixe}`, filId: f.filId, motif, regle: R_REGLE, urgente, demandeurHache: f.demandeurHache,
  });
  const jjmmaaaa = (d: Date): string => {
    const p = partiesParis(d);
    return `${String(p.jour).padStart(2, '0')}/${String(p.mois).padStart(2, '0')}/${p.annee}`;
  };
  // Variables du modèle de relance, ou le motif qui l'empêche (rien n'est inventé : une valeur absente arrête la relance).
  async function variablesRelance(f: FaitsTicketRelance, r: DepotRelances): Promise<Record<string, string> | { manque: 'rendu_impossible' | 'suivi_illisible' }> {
    const base = { numero_commande: f.commande, numero_ticket: f.ticketFuturlog! };
    if (f.codeAction === 'F3') return base;
    if (f.codeAction === 'F2') {
      const v = await r.variablesF2(f.dossierId);
      if (v === null || !v.sku || !v.produit_et_quantite_recus || !v.produit_et_quantite_commandes) return { manque: 'rendu_impossible' };
      return { numero_commande: f.commande, sku: v.sku, probleme_constate: v.produit_et_quantite_recus, attendu: v.produit_et_quantite_commandes, date_premiere_demande: jjmmaaaa(f.creeLe) };
    }
    let suivi: SuiviRelu | null;
    try {
      suivi = await o.outils.suivi(f.commande);
    } catch (e) {
      if (arretFuturlog(e)) throw e;
      return { manque: 'suivi_illisible' };
    }
    // RENVOI-SUIVI-1223 : le ticket F1 porte sur le premier colis ; commande renvoyée depuis, le n° relu serait celui du renvoi : une personne relance, ou clôt.
    const n = suivi?.renvoi !== true && suivi?.colis.length === 1 ? suivi.colis[0]!.numeroSuivi : null;
    return n === null || n === undefined || n.trim() === '' ? { manque: 'rendu_impossible' } : { ...base, numero_suivi: n };
  }
  async function pisteDuTicket(f: FaitsTicketRelance): Promise<Piste | 'arret'> {
    const re = await o.depot.reglages(FLUX_DU_TICKET_RELANCE[f.codeAction]);
    if (re.arret) return 'arret';
    return o.passageMode === 'envoi' && reglagesOuverts(re) ? 'reelle' : 'simulee';
  }
  // RELANCE-PORTAIL-1225 : tous les tickets que Futurlog doit faire avancer, relevés à ce passage. Mêmes réglages que la relance des réclamations du service.
  async function relancerPortail(depuis: Date): Promise<void> {
    const db = o.ticketsManuels;
    if (db === undefined || o.outils.repondreTicket === undefined) return;
    const manuel = await reglagesEnvoiManuel(db);
    if (manuel.arret || !manuel.actif || !reglagesOuverts(await o.depot.reglages('flux_1'))) return void compter('relances_portail_coupees');
    const reglages = await lireReglagesRelance(db);
    let n = 0;
    for (const t of await ticketsEnAttente(db, depuis)) {
      const v = relancePortail(t, reglages, o.outils.horloge());
      if (!v.relancer) { compter(`relances_portail_${v.motif}`); continue; }
      if (n >= RELANCES_PORTAIL_PAR_PASSAGE) { compter('relances_portail_reportees'); continue; }
      if (await demanderRelancePortail(db, t)) { n += 1; compter('relances_portail'); }
    }
    if (n > 0) await traiterTicketsManuels();
  }

  async function relancerFuturlog(x: { mailsLus: boolean; depuis: Date }): Promise<void> {
    await relancerPortail(x.depuis).catch((e: unknown) => { if (arretFuturlog(e)) throw e; compter('relances_portail_en_echec'); });
    const r = o.relances;
    if (r === undefined) return;
    // Relances `prevu` d'un passage mort : `ambigu`, jamais rejouées, exception urgente (l'équipe vérifie dans MyFuturLog).
    for (const l of await r.aReconcilier()) {
      await r.issue(l.id, { statut: 'ambigu', detail: 'ambigu:intention_sans_resultat', logId: null, le: o.outils.horloge() },
        exceptionRelance({ id: l.ticketId, filId: l.filId, demandeurHache: l.demandeurHache }, `relance:${l.rang}`, 'relance_futurlog_ambigue', true));
      compter('relances_futurlog_ambigues');
    }
    if (!(await r.reglages()).active) return void compter('relances_futurlog_coupee');
    for (const id of await r.candidats()) {
      const contexte = (): ContexteLecture => ({ mailsLus: x.mailsLus, depuis: x.depuis, maintenant: o.outils.horloge() });
      const f = await r.faits(id, contexte());
      if (f === null) continue;
      const piste = await pisteDuTicket(f);
      if (piste === 'arret') return void compter('relances_futurlog_arret');
      const reglages = await r.reglages();
      const v = relanceDue(f, reglages, piste, o.outils.horloge());
      if (!v.relancer) {
        compter(`relances_futurlog_${v.motif}`);
        // Plafond de sûreté : la réclamation revient à l'équipe, une fois par épisode (nombre de relances faites dans la clé).
        if (v.motif === 'plafond' && await r.exceptionUnique(exceptionRelance(f, `relance_plafond:${v.rang - 1}`, 'relance_futurlog_sans_reponse', false))) compter('relances_futurlog_plafond_signale');
        continue;
      }
      const code = CODES_RELANCES[f.codeAction];
      const vars = await variablesRelance(f, r);
      let rendu: Rendu | null = null;
      if (!('manque' in vars)) {
        try {
          rendu = rendreTicketDe(code, await modeles(code), vars);
        } catch (e) {
          if (!(e instanceof ErreurModele)) throw e;
        }
      }
      if (rendu === null) {
        const motif = 'manque' in vars ? vars.manque : 'rendu_impossible';
        compter(`relances_futurlog_${motif}`);
        // Réelle : l'équipe relance elle-même (une exception par rang) ; un suivi illisible est réessayé au passage suivant. Simulée : compte seul.
        if (piste === 'reelle' && motif === 'rendu_impossible') await r.exceptionUnique(exceptionRelance(f, `relance_rendu:${v.rang}`, 'relance_futurlog_rendu_impossible', false));
        continue;
      }
      if (piste === 'reelle' && o.outils.repondreTicket === undefined) {
        compter('relances_futurlog_sans_outil');
        continue;
      }
      // Relecture juste avant l'écriture : réglages (arrêt, piste, interrupteur et délais), puis faits et règle sous verrou dans la réservation.
      const piste2 = await pisteDuTicket(f);
      if (piste2 === 'arret') return void compter('relances_futurlog_arret');
      if (piste2 !== piste) {
        compter('relances_futurlog_reglage_change');
        continue;
      }
      const res = await r.reserver(id, { ...contexte(), piste, reglages: await r.reglages(), codeModele: code, modeleEmpreinte: rendu.empreinteModele });
      if (res.issue === 'pris') {
        compter('relances_futurlog_deja_prise');
        continue;
      }
      if (res.issue === 'refus') {
        compter(`relances_futurlog_${res.verdict?.relancer === false ? res.verdict.motif : 'ticket_hors_champ'}`);
        continue;
      }
      if (piste === 'simulee') {
        compter('relances_futurlog_simulees');
        journal(`fil ${hacherId(f.filId)} : relance ${code} simulée (rang ${res.rang})`);
        continue;
      }
      try {
        const { logId } = await o.outils.repondreTicket!(f.ticketFuturlog!, rendu.corps);
        await r.issue(res.id, { statut: 'envoyee', detail: null, logId: logId === null ? null : String(logId), le: o.outils.horloge() });
        compter('relances_futurlog_envoyees');
      } catch (e) {
        // Refus sûr (ticket clos, demande refusée) : rien n'est parti ; tout le reste : issue inconnue, jamais rejouée, urgente.
        const sur = e instanceof ErreurFuturlog && e.code !== 'ticket_ambigu';
        const detail = `${sur ? 'refus' : 'ambigu'}:${e instanceof ErreurFuturlog ? e.code : erreurCourte(e)}`.slice(0, 200);
        await r.issue(res.id, { statut: sur ? 'echec' : 'ambigu', detail, logId: e instanceof ErreurFuturlog && e.logId !== null ? String(e.logId) : null, le: o.outils.horloge() },
          exceptionRelance(f, `relance:${res.rang}`, sur ? 'relance_futurlog_refusee' : 'relance_futurlog_ambigue', !sur));
        compter(sur ? 'relances_futurlog_refusees' : 'relances_futurlog_ambigues');
        journal(`fil ${hacherId(f.filId)} : relance ${code} sans issue sûre (${detail})`);
        if (arretFuturlog(e)) throw e;
      }
    }
  }

  // TICKET-SERVICE-1225 : la cliente a lu que nous le demandons à notre logisticien ; un refus ou une issue inconnue ne reste pas un simple compteur.
  async function signalerTicketDuService(t: { id: number; auteur: string }): Promise<void> {
    if (t.auteur !== AUTEUR_TICKET_SERVICE || o.ticketsManuels === undefined) return;
    const [f] = await o.ticketsManuels.execute(sql`select f.id as fil from tickets_manuels t join dossiers_fils df on df.dossier_id = t.dossier_id join fils f on f.id = df.fil_id
      where t.id = ${t.id} order by f.dernier_message_le desc nulls last limit 1`) as unknown as { fil: string }[];
    if (f !== undefined) await auMieux(lever({ cle: `ticket:service:${t.id}`, filId: f.fil, motif: 'ticket_service_impossible', regle: 'TICKET-SERVICE-1225', demandeurHache: null }));
  }

  async function traiterTicketsManuels(): Promise<void> {
    if (o.ticketsManuels === undefined) return;
    const repondre = o.outils.repondreTicket;
    const outils = repondre === undefined ? null : {
      creerTicket: (d: DemandeTicket) => o.outils.creerTicket(d), repondreTicket: (t: string, m: string, pieces: PieceTicket[]) => repondre(t, m, pieces),
      lireFil: (id: string) => o.outils.lireFil(id), ...(o.outils.lirePiece === undefined ? {} : { lirePiece: o.outils.lirePiece }),
    };
    for (const [k, n] of Object.entries(await envoyerTicketsManuels(o.ticketsManuels, outils, journal, signalerTicketDuService))) comptes[k] = (comptes[k] ?? 0) + n;
  }

  return {
    comptes, reconcilier, reconcilierGestes, traiterManuels, traiterGestes, executerDus, relancerFuturlog, reclamationsCampagnes, traiterTicketsManuels,
    ...(o.gestes === undefined ? {} : { lireMontants: (numero: string) => o.gestes!.outils.montants(numero) }),
    async apresDecision(c) {
      // ANNULATION-AUTO-1228 : « nous étudions votre demande » et « nous transmettons votre annulation » ne partent pas tous les deux. Fiche d'abord, pour une annulation seulement.
      if (c.redaction !== undefined && c.intentions?.A === 'annulation' && c.intentions.B === 'annulation') {
        if (await preparer(c)) return compter('reponse_laissee_a_l_annulation');
        return planifier(c);
      }
      await planifier(c);
      await preparer(c);
    },
  };
}

// --- Branchement réel ---

// Violation de l'index unique (dossier, sujet) de 0045, lue sur l'erreur du pilote ou sur sa cause (enveloppe de drizzle).
function conflitDeSujet(e: unknown): boolean {
  for (let x: unknown = e, i = 0; x !== null && typeof x === 'object' && i < 3; x = (x as { cause?: unknown }).cause, i++) {
    const o = x as { code?: unknown; constraint_name?: unknown };
    if (o.code === '23505' && o.constraint_name === 'etapes_conversation_sujet_unique') return true;
  }
  return false;
}

class ReservationSansTicket extends Error {}

export function depotReel(db: Db, passageId: number, versionRouteur: string): DepotEcriture {
  return {
    async planifier(l) {
      try {
        const [r] = await requetePlanifierEnvoi(db, l);
        return r?.id ?? null;
      } catch (e) {
        // K8 : le message a déjà sa réponse tirée de la base (index envois_une_reponse_produit, migration 0055) : comme une ligne non reprenable.
        if (violationUnique(e, 'envois_une_reponse_produit')) return null;
        throw e;
      }
    },
    // Réponses d'un geste (codes nouveaux, H12 b) exclues : traiterGestes seul les envoie, sous la porte du geste (executerUn les annulerait, flux_inconnu).
    async dus(maintenant) {
      // Lot L5 : les relances de la cliente (T24, T27, codes nouveaux) passent par executerUn (flux de leur question, porteRelance).
      // Flux manquants : un choix du moteur sur un code nouveau (estChoixMoteurNouveau) passe aussi par executerUn.
      return (await requeteEnvoisDus(db, maintenant)).filter((l) => (!estCodeNouveau(l.codeMessage) || estCodeRelance(l.codeMessage) || estChoixMoteurNouveau(l)) && !estT13DeGeste(l) && !estT170DeGeste(l) && !estT180DeGeste(l)).map((l) => ({ ...l, auPlusTot: l.auPlusTot! })) as LigneDue[];
    },
    reglages: (flux) => reglagesAvantEcriture(db, flux),
    async nosDuFil(filId) {
      return (await envoisDuFil(db, filId)).nos;
    },
    async manuelEnAttente(filId) {
      const lignes = await requeteManuelEnAttenteDuFil(db, filId);
      return lignes.some((r) => r.statut !== 'ambigu') ? true : lignes.length > 0 ? 'ambigu' : false;
    },
    faitsFreres: (id, depuis) => faitsFreresDeLEnvoi(db, id, depuis),
    filsReprisSansNumero: (id, depuis) => filsReprisSansNumero(db, id, depuis),
    async etatFil(filId) {
      return (await etatDuFil(db, filId))?.etat ?? null;
    },
    // Intention et réservation de la conversation dans une seule transaction : un refus annule aussi l'intention (la ligne reste `planifie`).
    async marquerPrevu(id, empreinte, modeleEmpreinte, suite) {
      const REFUS = Symbol('refus');
      let refus: RefusReservation | null = null;
      try {
        return await db.transaction(async (tx) => {
          if ((await requeteMarquerPrevu(tx, id, empreinte, modeleEmpreinte)).length === 0) return false;
          refus = await reserverEnvoi(tx, id, new Date(), suite);
          if (refus !== null) throw REFUS;
          return true;
        });
      } catch (e) {
        if (e === REFUS && refus !== null) return refus;
        // Deux écrivains d'envois sans conversation (FOR UPDATE ne verrouille rien) : l'index unique de 0045 refuse le second, c'est le même refus.
        if (conflitDeSujet(e)) return 'sujet_pris';
        throw e;
      }
    },
    async rendrePlanifie(id) {
      await db.transaction(async (tx) => {
        if ((await requeteRendrePlanifie(tx, id)).length > 0) await libererEnvoi(tx, id);
      });
    },
    async annuler(id, detail) {
      await requeteAnnulerEnvoi(db, id, detail);
    },
    async annulerEtException(id, detail, e) {
      await db.transaction(async (tx) => {
        await requeteAnnulerEnvoi(tx, id, detail);
        await ecrireDecision(tx, decisionException(e, passageId, versionRouteur));
      });
    },
    async reporter(id) {
      const [r] = await requeteReporterEnvoi(db, id);
      return r?.reports ?? 0;
    },
    async exception(e) {
      await enregistrerDecision(db, decisionException(e, passageId, versionRouteur));
    },
    // CONVERSATION-PRODUCTEUR-ENVOI : l'issue et la conversation dans une seule transaction. `envoye` (envoi direct ou réconcilié) produit l'état ;
    // `echec` (refus sûr) libère la réservation ; `ambigu` la garde. Une issue qui ne change pas la ligne ne produit rien.
    async issue(id, issue, depuis) {
      await db.transaction(async (tx) => {
        if ((await requeteIssueEnvoi(tx, id, issue, depuis)).length > 0) await conversationApresIssue(tx, id, issue);
      });
    },
    async issueEtException(id, issue, e, depuis) {
      await db.transaction(async (tx) => {
        if ((await requeteIssueEnvoi(tx, id, issue, depuis)).length > 0) await conversationApresIssue(tx, id, issue);
        await ecrireDecision(tx, decisionException(e, passageId, versionRouteur));
      });
    },
    aReconcilier: (depuis) => requeteEnvoisAReconcilier(db, depuis),
    promessesARelire: () => promessesARelire(db),
    async ticketsAReconcilier() {
      return requeteTicketsAReconcilier(db);
    },
    async ticketsCreesSansEmail() {
      return requeteTicketsCreesSansEmail(db, passageId);
    },
    decisionsSansLigne: (depuis) => requeteDecisionsSansLigne(db, passageId, depuis),
    async issueTicketEtException(id, issue, e) {
      await db.transaction(async (tx) => {
        await requeteIssueTicket(tx, id, issue);
        await ecrireDecision(tx, decisionException(e, passageId, versionRouteur));
      });
    },
    // Lot L5 : portes relues à l'appel (valeur inconnue d'un réglage : la lecture lève, jamais une position supposée).
    async porteRelance(code) {
      // Revue de l'intégration (2026-11-21, auto-conversation.md §3) : une relance réelle demande aussi `echeances_actives` = oui, relu ici : coupé
      // entre la planification et l'envoi, la ligne planifiée est annulée (jamais envoyée au passage suivant).
      if (!(await echeancesOuvertes(db))) return 'relance_coupee';
      const [p] = await requeteParametre(db, CLE_RELANCE_CLIENTE);
      if (deuxPositionsDeValeur(CLE_RELANCE_CLIENTE, p?.valeur ?? null) !== 'auto') return 'relance_coupee';
      return (await codesValides(db)).has(code) ? null : 'relance_non_validee';
    },
    // Lot V4 : `moteur_envoi` avec `moteur_actif`, et brouillons ouverts, relus à l'appel ; valeur illisible : fermé (jamais une position supposée ouverte).
    async portesMoteur() {
      return { moteurEnvoi: await moteurEnvoiOuvert(db), brouillonsOuverts: await brouillonsOuverts(db) };
    },
    async disjoncterMoteur() {
      await couperMoteurEnvoi(db);
    },
    ticketsDeLaCommande: async (commande) => (await ticketsDesCommandes(db, [commande], new Date()))[commande] ?? 'inconnu',
    async porteT66(id, commande) {
      const [p] = await requeteParametre(db, CLE_REPONSE_RECLAMATION);
      if (deuxPositionsDeValeur(CLE_REPONSE_RECLAMATION, p?.valeur ?? null) !== 'auto') return 'reponse_reclamation_coupee';
      // Le panneau Réglages promet « rien ne part tant que le texte n'est pas validé » : T66 comme la relance (porteRelance), relu ici, retiré entre la
      // planification et l'envoi : refusé.
      if (!(await codesValides(db)).has('T66')) return 'reponse_reclamation_non_validee';
      const r = commande === null ? undefined : (await reclamationsOuvertes(db, [commande], id))[commande];
      if (r === undefined) return 'reclamation_close';
      if (r.mailDepuis) return 'reclamation_mail_futurlog_recu';
      return r.t66Envoye ? 'reclamation_deja_repondue' : null;
    },
    // Une transaction, verrous dans un ordre fixe : le fil (comme prendreLaMain), puis la validation (comme annulerValidation), puis la ligne ticket.
    // Un geste de l'équipe validé avant est vu ; un geste qui arrive pendant attend la fin de la réservation, puis voit le ticket `prevu`. Reste
    // la fenêtre entre cette réservation et l'appel Futurlog (tasks/todo.md, VALIDATION-FENETRE-APPEL).
    async reserverTicket({ filId, validation, ...ligne }) {
      const duService = validation?.id === 0;
      return db.transaction(async (tx) => {
        if ((await etatFilVerrouille(tx, filId)) === 'HUMAIN') return 'fil_repris' as const;
        if (duService) {
          const { id: _pret, dossierId: _dossier, auteur: _auteur, creeLe: _le, dejaTicket: _ticket, ...l } = validation;
          if (!(await ecrireValidationDuService(tx, ligne.decisionId, l))) return 'validation_retiree' as const;
        } else if (ligne.codeAction !== 'F1' && (validation === null || !(await validationIntacteVerrouillee(tx, validation)))) return 'validation_retiree' as const;
        const [r] = await requeteReserverTicket(tx, ligne);
        if (r === undefined && duService) throw new ReservationSansTicket(); // la validation du service est défaite avec la transaction
        return r?.id ?? null;
      }).catch((e: unknown) => {
        if (e instanceof ReservationSansTicket) return null;
        throw e;
      });
    },
    validation: (filId) => validationDuFil(db, filId),
    // Ticket créé : la réclamation est notée dans la conversation du dossier, dans la même transaction (store/conversations.ts produireTicket).
    async issueTicket(id, issue) {
      await db.transaction(async (tx) => {
        await requeteIssueTicket(tx, id, issue);
        if (issue.statut === 'cree') await produireTicket(tx, id, new Date());
      });
    },
  };
}

async function conversationApresIssue(tx: Parameters<Parameters<Db['transaction']>[0]>[0], id: number, issue: IssueEnvoi): Promise<void> {
  if (issue.statut === 'envoye') await produireEnvoi(tx, id, issue.envoyeLe ?? new Date());
  else if (issue.statut === 'echec') await libererEnvoi(tx, id);
}

// Envois manuels : requêtes de store/envois-manuels.ts ; issue et exception dans une seule transaction (comme depotReel).
export function depotManuelReel(db: Db, passageId: number, versionRouteur: string): DepotManuel {
  return {
    reglages: () => reglagesEnvoiManuel(db),
    async planifies() {
      return (await requeteManuelsPlanifies(db)) as LigneManuelle[];
    },
    async marquerPrevu(id) {
      return (await requeteMarquerManuelPrevu(db, id)).length > 0;
    },
    async rendrePlanifie(id) {
      await requeteRendrePlanifieManuel(db, id);
    },
    // L'exception ne s'écrit que si la ligne a vraiment changé (UPDATE gardé par statut) : une ligne que l'équipe a annulée entre-temps ne laisse
    // pas d'alerte sur un message retiré exprès.
    async annulerEtException(id, detail, e) {
      await db.transaction(async (tx) => {
        if ((await requeteAnnulerParPassage(tx, id, detail)).length > 0) await ecrireDecision(tx, decisionException(e, passageId, versionRouteur));
      });
    },
    // Message de l'équipe parti : la conversation existante du dossier est gelée dans la même transaction (aucune relance après une réponse humaine).
    async issue(id, issue, depuis) {
      await db.transaction(async (tx) => {
        const [l] = await requeteIssueManuel(tx, id, issue, depuis);
        if (l !== undefined && issue.statut === 'envoye') await gelerSiConversation(tx, l.filId);
      });
    },
    async issueEtException(id, issue, e, depuis) {
      await db.transaction(async (tx) => {
        if ((await requeteIssueManuel(tx, id, issue, depuis)).length > 0) await ecrireDecision(tx, decisionException(e, passageId, versionRouteur));
      });
    },
    aReconcilier: (depuis) => requeteManuelsAReconcilier(db, depuis),
    orphelins: (avant) => requeteManuelsOrphelins(db, avant),
    faitsFreres: (id, depuis) => faitsFreresDuManuel(db, id, depuis),
    pieces: (id) => requetePiecesAdmises(db, id),
    async cloreOrpheline(id, e) {
      await db.transaction(async (tx) => {
        if ((await requeteCloreOrpheline(tx, id)).length > 0) await ecrireDecision(tx, decisionException(e, passageId, versionRouteur));
      });
    },
  };
}

// Gestes de H12 b (lot D) : store/gestes.ts seul touche la table ; l'issue d'une étape (ticket, geste, exception, réponse) s'écrit dans UNE transaction.
export function depotGestesReel(db: Db, passageId: number, versionRouteur: string): DepotGestes {
  return {
    suivreReclamations: () => suivreReclamationsLivrees(db, { passageId, versionRouteur }),
    appliquerConstatsLus: () => appliquerConstatsLus(db, { passageId, versionRouteur }),
    poserPreuve: (preuve, auteur) => poserPreuveDuPremierClic(db, preuve, auteur),
    aExecuter: () => gestesAExecuter(db),
    async reglages(type) {
      const [p] = await requeteParametre(db, CLES_GESTES[type]);
      let position: PositionGeste | null;
      try {
        position = positionDeValeur(CLES_GESTES[type], p?.valeur ?? null);
      } catch {
        position = null; // valeur illisible : aucun geste (jamais une valeur devinée)
      }
      const m = await reglagesEnvoiManuel(db);
      const [e] = await requeteParametre(db, 'envoi_actif');
      // Disjoncteur des actions et preuves du premier appel (H13) : une valeur illisible arrête (disjoncteur ouvert, preuve non acquise).
      const lu = async <T>(cle: string, f: (v: string | null) => T, sinon: T): Promise<T> => {
        try {
          return f((await requeteParametre(db, cle))[0]?.valeur ?? null);
        } catch {
          return sinon;
        }
      };
      const disjoncteurGestes = await lu(CLE_DISJONCTEUR_GESTES, disjoncteurGestesOuvert, true);
      const preuves = {
        ordercancel: await lu(CLES_PREUVES.ordercancel, preuveDeValeur, false),
        ordercreate: await lu(CLES_PREUVES.ordercreate, preuveDeValeur, false),
        refundcreate: await lu(CLES_PREUVES.refundcreate, preuveDeValeur, false),
        orderupdate: await lu(CLES_PREUVES.orderupdate, preuveDeValeur, false),
      };
      const clePlafond = type === 'renvoi' ? 'renvois_max_par_jour' : 'gestes_max_par_jour';
      const plafondJour = await lu(clePlafond, (v) => plafondActionDeValeur(clePlafond, v), null);
      // H13, fin (§5.1) : les trois plafonds du renvoi ; absent ou illisible : null (un renvoi automatique attend alors un clic).
      const plafond = (cle: string) => (type === 'renvoi' ? lu(cle, (v) => plafondActionDeValeur(cle, v), null) : Promise.resolve(null));
      const plafondsRenvoi = {
        parJour: type === 'renvoi' ? plafondJour : null, valeurParJourCentimes: await plafond('renvois_valeur_max_jour_centimes'),
        parDemandeur90Jours: await plafond('renvois_max_par_demandeur_90_jours'),
      };
      let modeCron: ReglagesGeste['modeCron'];
      try {
        modeCron = await lireModeCron(db);
      } catch {
        modeCron = null; // illisible : aucune préparation réelle
      }
      const manqueRenvoiOuvert = type !== 'renvoi' || ((await manqueParLignesOuvert(db)) && (await renvoiSurManqueOuvert(db)));
      return { position, arret: m.arret, envoiManuelActif: m.actif, envoiActif: e?.valeur === 'oui', disjoncteurGestes, preuves, plafondJour, plafondsRenvoi, manqueRenvoiOuvert, modeCron };
    },
    async conversationGelee(dossierId) {
      return (await lireConversation(db, dossierId))?.etat.gelee ?? false;
    },
    rendreAConfirmer: (id, initiale, sansClic) => rendreGesteAConfirmer(db, id, initiale, undefined, sansClic),
    reserverTicket: (g, ligne) => reserverTicketGeste(db, g, { ...ligne, passageId }),
    retourAnnonce: (commande) => retourAnnonce(db, commande),
    ticket: (id) => ticketDuGeste(db, id),
    async issue(i) {
      return db.transaction(async (tx) => {
        if (i.ticket !== undefined) {
          await requeteIssueTicket(tx, i.ticket.id, i.ticket.issue);
          if (i.ticket.issue.statut === 'cree') await produireTicket(tx, i.ticket.id, new Date());
        }
        const change = await avancerGeste(tx, i.geste.id, i.geste, i.apres, new Date());
        // Lot V5 (P5-F6) : une annulation faite (cancelledAt relu) règle le ticket F6 qui l'a demandée ; sans cette levée, le ticket restait `cree` pour toujours
        // (réclamation ouverte, dossier jamais clos à J+31). Seul le F6 de la commande du geste, dans la même transaction que l'issue ; aucun appel dehors.
        if (change) {
          const [ge] = await tx.select({ type: tableGestes.type, dossierId: tableGestes.dossierId, commande: tableGestes.commande }).from(tableGestes).where(eq(tableGestes.id, i.geste.id));
          // V5-F7-NON-LEVE (décision par délégation) : le F7 d'un geste d'adresse conclu (`fait` : T58 planifiée ; `trop_tard`) se lève de la même façon, avec son propre détail.
          // F7-SANS-OBJET-NON-LEVE (lot L1) et corrections de la vague 6 (idem) : un geste conclu `sans_objet` lève son ticket seulement depuis une étape qui suit la réponse
          // « fait » de Futurlog (étape relue AVANT l'issue, `i.geste.etape`) ; avant, le ticket reste ouvert pour le clic. Règle unique : core/gestes.ts leveeDuGesteConclu.
          const levee = ge === undefined ? null : leveeDuGesteConclu(ge.type as TypeGeste, i.apres.etat, i.geste.etape);
          if (ge !== undefined && levee !== null) await leverTicketsDuGeste(tx, ge, levee.code, levee.detail, new Date());
        }
        if (i.exception !== undefined) await ecrireDecision(tx, decisionException(i.exception, passageId, versionRouteur));
        if (change && i.reponse !== undefined) {
          const planifiee = await requetePlanifierEnvoi(tx, i.reponse);
          if (planifiee.length === 0 && i.exceptionSiNonPlanifiee !== undefined) await ecrireDecision(tx, decisionException(i.exceptionSiNonPlanifiee, passageId, versionRouteur));
        }
        return change;
      });
    },
    async reponsesDues(maintenant) {
      // Une relance (code nouveau) n'est pas la réponse d'un geste : sans ce filtre, elle serait annulée `reponse_sans_geste` avec une exception.
      // Un choix du moteur sur un code nouveau n'est pas non plus la réponse d'un geste (estChoixMoteurNouveau : executerUn le porte).
      const lignes = (await requeteEnvoisDus(db, maintenant)).filter((l) => (estCodeNouveau(l.codeMessage) && !estCodeRelance(l.codeMessage) && !estChoixMoteurNouveau(l)) || estT13DeGeste(l) || estT170DeGeste(l) || estT180DeGeste(l)).map((l) => ({ ...l, auPlusTot: l.auPlusTot! })) as LigneDue[];
      const gestes = await gestesDesFils(db, [...new Set(lignes.map((l) => l.filId))]);
      return lignes.map((ligne) => {
        const type = REPONSE_PAR_CODE.get(ligne.codeMessage)?.type;
        const g = gestes.find((x) => x.filId === ligne.filId && x.type === type);
        return {
          ligne, geste: g === undefined ? null : {
            id: g.id, type: g.type, confirmePar: g.confirmePar, constatPar: g.constatPar, constat: g.constat, position: g.position, commandeRenvoi: g.commandeRenvoi, lignes: g.lignes, preparePar: g.preparePar,
          },
        };
      });
    },
    // --- H13, lot X ---
    async preparer(g, position, plafond, maintenant) {
      const [d] = await db.select({ dossierId: decisions.dossierId }).from(decisions).where(eq(decisions.id, g.decisionId)).limit(1);
      if (d?.dossierId === null || d?.dossierId === undefined) return 'sans_dossier';
      const { decisionId, ...reste } = g;
      return preparerGesteReel(db, { ...reste, decisionId, dossierId: d.dossierId }, position, plafond, maintenant);
    },
    async preparerFiche(f) {
      const [d] = await db.select({ dossierId: decisions.dossierId }).from(decisions).where(eq(decisions.id, f.decisionId)).limit(1);
      if (d?.dossierId === null || d?.dossierId === undefined) return 'sans_dossier';
      return (await creerFiche(db, { dossierId: d.dossierId, commande: f.commande, regle: f.regle, simulee: false, montants: f.montants })).issue;
    },
    reserverIntention: (g, appel) => reserverIntentionGeste(db, g, appel, passageId),
    noterResultat: (id, appel, resultat) => noterResultatIntention(db, id, appel, resultat, new Date()),
    resultat: (id, appel) => resultatIntention(db, id, appel),
    intention: (id, appel) => intentionGeste(db, id, appel),
    reserverIntentionRenvoi: (g, plafonds, valeur) => reserverIntentionRenvoi(db, g, plafonds, valeur, passageId, new Date()),
    async rejeterRenvoiMain(id, numero, exception) {
      return db.transaction(async (tx) => {
        const change = await rejeterRenvoiMain(tx, id, numero);
        if (change) await ecrireDecision(tx, decisionException(exception, passageId, versionRouteur));
        return change;
      });
    },
    variantesDesReferences: (skus) => variantesDesReferences(db, skus),
    brouillons: {
      deLaCommande: async (commande) => (await brouillonDeLaCommande(db, commande)) !== null,
      aFaire: () => brouillonsAFaire(db),
      couper: async () => ((await tableBrouillonsPresente(db)) ? brouillonsCoupes(db, new Date()) : 0),
      reserver: (id) => reserverBrouillon(db, id, new Date()),
      issue: (id, i) => issueBrouillon(db, id, i),
    },
    rattacherFiche: (f) => rattacherFicheAnnulation(db, f),
    async reglagesRemboursement() {
      const lu = async <T>(cle: string, f: (v: string | null) => T, sinon: T): Promise<T> => {
        try {
          return f((await requeteParametre(db, cle))[0]?.valeur ?? null);
        } catch {
          return sinon;
        }
      };
      const position = await lu(CLE_GESTE_REMBOURSEMENT, (v) => positionDeValeur(CLE_GESTE_REMBOURSEMENT, v), null);
      const m = await reglagesEnvoiManuel(db);
      const [e] = await requeteParametre(db, 'envoi_actif');
      const [p] = await db.select({ v: passages.versionApiShopify }).from(passages).where(eq(passages.id, passageId)).limit(1);
      return {
        position, arret: m.arret, envoiManuelActif: m.actif, envoiActif: e?.valeur === 'oui',
        disjoncteurGestes: await lu(CLE_DISJONCTEUR_GESTES, disjoncteurGestesOuvert, true),
        preuve: await lu(CLES_PREUVES.refundcreate, preuveDeValeur, false),
        plafondUnite: await lu('remboursement_auto_max_centimes', (v) => plafondRemboursementDeValeur('remboursement_auto_max_centimes', v), null),
        plafondJour: await lu('remboursement_auto_max_jour_centimes', (v) => plafondRemboursementDeValeur('remboursement_auto_max_jour_centimes', v), null),
        versionApi: p?.v ?? null,
        perimetre: await lu(CLE_REMBOURSEMENT_PERIMETRE, perimetreRemboursementDeValeur, 'annulations_du_service' as PerimetreRemboursement),
        fluxCoupes: await fluxCoupes(db).catch(() => [...FLUX]),
      };
    },
    fichesARembourser: () => fichesARembourser(db),
    fichesSansReponse: () => fichesFaitesSansReponse(db),
    ficheDuGeste: (id) => ficheDuGeste(db, id),
    ficheSansGesteDuFil: (filId, code) => ficheSansGesteDuFil(db, filId, code),
    sommeDuJour: (maintenant) => sommeServiceDuJour(db, debutJourParis(maintenant)),
    reserverRemboursement: (id, plafondJour, maintenant, decisionConversation) => reserverRemboursement(db, {
      id, plafondJourCentimes: plafondJour, debutJour: debutJourParis(maintenant), maintenant, decisionConversation,
    }),
    async issueRemboursement(id, i, depuis, exception) {
      return db.transaction(async (tx) => {
        const change = await issueRemboursementService(tx, id, i, new Date(), depuis);
        if (exception !== undefined) await ecrireDecision(tx, decisionException(exception, passageId, versionRouteur));
        return change;
      });
    },
    async rendreAUnePersonne(id, detail, exception) {
      return db.transaction(async (tx) => {
        const change = await rendreFicheAUnePersonne(tx, id, detail);
        if (change && exception !== undefined) await ecrireDecision(tx, decisionException(exception, passageId, versionRouteur));
        return change;
      });
    },
    fichesEnCours: () => fichesRembourseEnCours(db),
    async planifierReponse(l) {
      await requetePlanifierEnvoi(db, l);
    },
  };
}

// Relances Futurlog (décision de Brow.X du 2026-11-30) : dépôt réel, store/relances-futurlog.ts ; exceptions au format de l'exécuteur (decisionException).
export function depotRelancesReel(db: Db, passageId: number, versionRouteur: string): DepotRelances {
  return {
    reglages: () => lireReglagesRelance(db),
    candidats: () => ticketsARelancer(db),
    faits: (id, c) => faitsRelanceDuTicket(db, id, c),
    reserver: (id, d) => reserverRelance(db, id, { ...d, passageId }),
    issue: (id, i, e) => issueRelance(db, id, i, e === undefined ? undefined : decisionException(e, passageId, versionRouteur)),
    aReconcilier: () => relancesAReconcilier(db, passageId),
    exceptionUnique: (e) => exceptionUnique(db, decisionException(e, passageId, versionRouteur)),
    async variablesF2(dossierId) {
      const [v] = await db.select({ variables: validationsDossier.variables }).from(validationsDossier)
        .where(and(eq(validationsDossier.dossierId, dossierId), eq(validationsDossier.codeAction, 'F2')));
      return v?.variables ?? null;
    },
  };
}

export interface AccesEcriture {
  boite: string;
  refreshToken: string;
  clientId: string;
  clientSecret: string;
  futurlog: ConfigFuturlog;
  shopify: ConfigShopify;
}

// Lecteur du suivi de l'exécuteur : GetShipments lu au plus une fois par passage (fenêtre de 60 jours, comme le passage), indexé par numéro
// normalisé (« #15400 », la clé de passage.ts : numeroRetenu) ; une lecture en échec est oubliée, l'essai suivant relit. Exporté pour le test.
export function lecteurSuivi(lire: () => Promise<ExpeditionFuturlog[]>): (commande: string) => Promise<SuiviRelu | null> {
  let expeditions: Promise<Map<string, ExpeditionFuturlog[]>> | null = null;
  return async (commande) => {
    expeditions ??= lire().then(indexerParNumero, (e: unknown) => {
      expeditions = null;
      throw e;
    });
    const index = await expeditions;
    const suivi = suiviDe(entreesSuivies(index)(commande)); // RENVOI-SUIVI-1223 : même colis que la décision
    return suivi !== null && clesSuivies(index)(commande) !== commande ? { ...suivi, renvoi: true } : suivi;
  };
}

// Plafond relu en base au début du passage : valeur invalide, erreur, jamais un plafond supposé (store/db.ts, plafondDeValeur).
// K8 (H13, fin) : dépôt réel de la réponse automatique tirée de la base (store/connaissance.ts) ; chaque lecture est faite à l'appel, jamais gardée.
export function depotBaseAutoReel(db: Db, passageId: number): DepotBase & DepotBaseAuto {
  return {
    ...depotBase(db, (jetons) => enregistrerAppel(db, { usage: 'reponse_base', modele: MODELE_REPONSE_BASE, jetons, passageId })),
    position: () => lirePositionGeste(db),
    async plafonds() {
      const auto = (await requeteParametre(db, CLE_BASE_AUTO_MAX_JOUR))[0]?.valeur ?? null;
      return { autoMaxJour: plafondActionDeValeur(CLE_BASE_AUTO_MAX_JOUR, auto), ...(await lirePlafondsBase(db)) };
    },
    plafondIa: async () => (await lireCouts(db, new Date())).etat,
    appelsJour: () => appelsReponseBaseDuJour(db, new Date()),
    dossier: (id) => dossierDeDecision(db, id),
    planifierBase: (l, plafondJour) => planifierLigneBase(db, l, plafondJour, new Date()),
    relire: (id) => relireReponseBaseAuto(db, id),
  };
}
const CLE_BASE_AUTO_MAX_JOUR = 'reponse_base_auto_max_jour';

// REDACTION-ENVOI-1220 : dépôt réel de l'envoi de la voie C (store/redaction-envoi.ts) ; chaque lecture est faite à l'appel, jamais gardée.
export function depotRedactionEnvoiReel(db: Db): DepotRedactionEnvoi {
  return {
    reglages: () => reglagesRedactionEnvoi(db),
    relire: (id) => lireRedactionParId(db, id),
    modeFactures: () => modeFactures(db),
    planifier: (l, plafondJour, code, relues) => planifierLigneRedaction(db, l, plafondJour, new Date(), code, relues),
  };
}

// Connecteurs d'écriture du passage (H0.1) : tout ce qui sort du service, composé une fois par connecteursReels ; un faux les remplace dans les
// parcours de bout en bout (jobs/parcours), les dépôts restent ceux de la base.
export interface ConnecteursEcriture {
  ecriture: OutilsEcriture;
  gestes: OutilsGestes;
  manuel: OutilsManuel;
  boite: string; // adresse de la boîte SAV, expéditrice des envois
  versionApiShopify: string;
}

// Commande Shopify relue avant un envoi (OutilsEcriture.commandeShopify) : conversion de la commande lue, exportée pour les faux des parcours.
export function commandeRelueDe(c: NonNullable<Awaited<ReturnType<typeof commandeParNom>>>): CommandeRelue {
  return {
    prenom: c.prenom, creeeLe: c.creeeLe, annulee: c.annuleeLe !== null, remboursement: c.remboursement, retourExistant: c.statutsRetours.length > 0,
    articleRembourse: c.articleRembourse, statutExpedition: c.statutExpedition, pays: c.pays ?? null,
  };
}

export async function connecteursReels(a: AccesEcriture): Promise<ConnecteursEcriture> {
  const token = await accessToken(a.refreshToken, a.clientId, a.clientSecret);
  let jeton: string | null = null;
  const jetonShopify = async (): Promise<string> => (jeton ??= (await obtenirJeton(a.shopify)).jeton);
  return {
    boite: a.boite,
    versionApiShopify: a.shopify.version,
    // Gestes de H12 b : Shopify relu par connectors/shopify-ecriture.ts.
    gestes: {
      async commande(numero) {
        return lireCommandeGeste(a.shopify, await jetonShopify(), numero);
      },
      async montants(numero) {
        return montantsDeCommande(a.shopify, await jetonShopify(), numero, { essais: 2 });
      },
      async resultatAnnulation(resultat) {
        return lireResultatAnnulation(a.shopify, await jetonShopify(), resultat);
      },
      async remboursementRelu(numero) {
        return lireRemboursement(a.shopify, await jetonShopify(), numero);
      },
      async annuler(x) {
        return annulerCommande(a.shopify, await jetonShopify(), x);
      },
      async rembourser(d) {
        return rembourser(a.shopify, await jetonShopify(), d);
      },
      async chercherRenvoi(geste) {
        return chercherRenvoi(a.shopify, await jetonShopify(), geste);
      },
      async creerRenvoi(d) {
        return creerRenvoi(a.shopify, await jetonShopify(), d);
      },
      async renvoisNotes(numero) {
        return (await notesDeCommande(a.shopify, await jetonShopify(), numero))?.renvois ?? [];
      },
      async variantes(ids) {
        return lireVariantesRenvoi(a.shopify, await jetonShopify(), ids);
      },
      async creerBrouillon(d) {
        return creerBrouillon(a.shopify, await jetonShopify(), d);
      },
      async poserTva(d) {
        return poserTva(a.shopify, await jetonShopify(), d);
      },
    },
    manuel: {
      lireBrouillon: (id) => lireBrouillon({ token, boite: a.boite }, id),
      supprimerBrouillon: (id, empreinte) => supprimerBrouillonManuel({ token, boite: a.boite }, id, empreinte),
      lirePiece: (messageId, attachmentId, max) => getAttachment(token, messageId, attachmentId, max),
    },
    ecriture: {
      lireFil: (id) => getThread(token, id).then(sansNosBrouillons),
      // Réunion du 21/12 : une conversation à laquelle le service ou l'équipe vient de répondre n'est plus « non lue » dans Gmail. Après l'envoi réussi
      // seulement, et sans effet sur son issue : un échec du marquage est tu (l'envoi est fait, jamais rejoué).
      envoyer: async (d) => {
        const r = await envoyerMessage({ token, boite: a.boite }, d);
        await marquerFilLu(token, r.threadId ?? d.filId).catch(() => console.error('gmail_lu_echec envoi'));
        return r;
      },
      async commandeShopify(commande) {
        jeton ??= (await obtenirJeton(a.shopify)).jeton;
        const c = await commandeParNom(a.shopify, jeton, commande);
        return c === null ? null : commandeRelueDe(c);
      },
      async documentCommande(commande) {
        jeton ??= (await obtenirJeton(a.shopify)).jeton;
        return commandePourDocument(a.shopify, jeton, commande);
      },
      suivi: lecteurSuivi(() => lireExpeditions(a.futurlog, new Date(Date.now() - FENETRE_JOURS * JOUR_MS))),
      creerTicket: (d) => creerTicket(a.futurlog, d),
      repondreTicket: (ticket, message, pieces) => repondreTicket(a.futurlog, ticket, message, pieces),
      lirePiece: (messageId, attachmentId, max) => getAttachment(token, messageId, attachmentId, max),
      horloge: () => new Date(),
      attendre: (ms) => new Promise((r) => setTimeout(r, ms)),
    },
  };
}

// FACTURE-SERVICE-0101 : informations de facturation relevées dans le message, chaque valeur retrouvée telle quelle par le code (core/facture-ia.ts). Budget atteint ou lecture en échec : null.
export function correctionFactureReelle(db: Db, client: ClientEnquete, passageId: number): NonNullable<OutilsEcriture['correctionFacture']> {
  return async (texte) => {
    if ((await lireCouts(db, new Date())).etat === 'atteint') return null;
    const r = await lireCorrectionIa(client, texte);
    await enregistrerAppel(db, { usage: 'enquete', modele: MODELE_FACTURE_IA, jetons: r.usage, passageId }).catch(() => false);
    return r.issue === 'ok' ? r.correction : null;
  };
}

// ANNULATION-AUTO-1228 : obstacles en base d'abord (gratuits), puis l'IA relit les messages quand le vocabulaire fermé du routeur n'a pas conclu ; sans client ou budget atteint : un clic.
export function annulationSansClicReelle(db: Db, client: ClientEnquete | null, passageId: number, appel?: ClassifyOptions): NonNullable<OptionsEcriture['annulationSansClic']> {
  return {
    async permise(d) {
      const obstacle = await obstacleAnnulationAuto(db, { ...d, avantEnvoi: false }, new Date());
      if (obstacle !== null) return obstacle;
      if (d.strict) return 'permise';
      if (client === null || (await lireCouts(db, new Date())).etat === 'atteint') return 'en_echec';
      const l = await jugerAnnulation(client, d, appel);
      await enregistrerAppel(db, { usage: 'suite', modele: MODELE_ANNULATION, jetons: l.usage, passageId }).catch(() => false);
      return !l.ok ? 'en_echec' : annulationSansReserve(l.sortie) ? 'permise' : 'doute';
    },
    obstacle: (d) => obstacleAnnulationAuto(db, { ...d, avantEnvoi: true }, new Date()),
  };
}

// Écriture du passage sur des connecteurs donnés, avec les dépôts réels de la base (H0.1).
export async function ecritureSurConnecteurs(
  db: Db, c: ConnecteursEcriture, passageMode: OptionsEcriture['passageMode'], passage: { passageId: number; versionRouteur: string; uneConversation?: boolean }, journal?: (ligne: string) => void,
  reponseBase?: ClientEnquete | null,
): Promise<Ecriture> {
  // Version d'API Shopify du passage (correction 7) : écrite sur la ligne du passage, relue par la règle du remboursement (versionApiPermise).
  if (/^\d{4}-\d{2}$/.test(c.versionApiShopify)) await db.update(passages).set({ versionApiShopify: c.versionApiShopify }).where(eq(passages.id, passage.passageId));
  return creerEcriture({
    depot: depotReel(db, passage.passageId, passage.versionRouteur), boite: c.boite, plafond: await lirePlafondEnvois(db), passageMode, journal,
    modeles: sourceModelesReelle(db),
    reponseBase: { depot: depotBaseAutoReel(db, passage.passageId), client: reponseBase ?? null },
    redaction: depotRedactionEnvoiReel(db),
    traduction: traductionEnvoiReelle(db, reponseBase ?? null, passage.passageId),
    // Gestes de H12 b : preuves du premier appel relues avec la position (réglages, H13).
    gestes: { depot: depotGestesReel(db, passage.passageId, passage.versionRouteur), passageId: passage.passageId, outils: c.gestes },
    manuel: { depot: depotManuelReel(db, passage.passageId, passage.versionRouteur), outils: c.manuel },
    relances: depotRelancesReel(db, passage.passageId, passage.versionRouteur),
    campagnes: depotReclamationsCampagneReel(db, passage.passageId, passage.versionRouteur),
    ticketsManuels: db,
    ...(passage.uneConversation === true ? {} : { annulationSansClic: annulationSansClicReelle(db, reponseBase ?? null, passage.passageId) }),
    outils: { ...c.ecriture, ...(c.ecriture.documentCommande === undefined || reponseBase == null ? {} : { correctionFacture: correctionFactureReelle(db, reponseBase, passage.passageId) }) },
  });
}

// Réclamations des campagnes `message` (store/campagnes-reclamations.ts) : lectures et écritures à l'appel, jamais gardées ; l'ancre est une décision
// `aucune_action` de l'exécuteur (MOTIF_ANCRE_RECLAMATION), écrite dans la transaction de la réservation.
export function depotReclamationsCampagneReel(db: Db, passageId: number, versionRouteur: string): DepotReclamationsCampagne {
  return {
    modeCron: () => lireModeCron(db),
    aFaire: () => intentionsAFaire(db),
    dejaOuverte: (commande) => reclamationDejaOuverte(db, commande),
    reserver: (i, modeleEmpreinte) => reserverReclamationCampagne(db, i, {
      passageId, versionRouteur, modeleEmpreinte, sortieAncre: aucuneActionHorsRouteur(MOTIF_ANCRE_RECLAMATION, REGLE_RECLAMATION_CAMPAGNE),
    }),
    issue: async (id, issue) => (await requeteIssueIntention(db, id, issue, passageId)).length > 0,
  };
}

// SPAM-REMONTE-1223 : seule écriture du passage hors de cet exécuteur, une étiquette (jobs/spam.ts, réglage `spam_remonte`, jamais en passage d'essai).
export const sortirSpamReel = (token: string, messageId: string): Promise<void> => sortirDuSpam(token, messageId);

// `reponseBase` (K8) : client Claude du service pour la réponse tirée de la base ; absent ou null : rien n'est tenté (T15 comme avant).
export async function ecritureReelle(
  db: Db, a: AccesEcriture, passageMode: OptionsEcriture['passageMode'], passage: { passageId: number; versionRouteur: string; uneConversation?: boolean }, journal?: (ligne: string) => void,
  reponseBase?: ClientEnquete | null,
): Promise<Ecriture> {
  return ecritureSurConnecteurs(db, await connecteursReels(a), passageMode, passage, journal, reponseBase);
}

// --- 4. Diffusion : alertes et récapitulatif (docs/application.md phase 4) ---
// E-mail texte de la boîte SAV vers `alertes_destinataires`, seulement si `alertes_actives` = oui (absent = coupé, liste vide = aucun
// envoi) : sinon l'alerte reste dans la table `alertes` (et dans GITHUB_STEP_SUMMARY chez l'appelant). Les réglages sont relus à chaque
// diffusion et jamais devinés. Écriture avant appel comme pour un envoi client : `envoyee_le` est posé AVANT l'appel, remis à null
// seulement sur un refus sûr de Google (4xx, jeton refusé), jamais sur une issue ambiguë (jamais renvoyée). Aucun jeton Gmail n'est
// demandé tant que l'envoi est coupé. Contenu : types, flux, codes et comptes, jamais de donnée client.
export const ALERTE_ENVOI_JOURS = 2; // une alerte plus ancienne ne part plus (e-mail coupé pendant des jours, puis rouvert) : à trancher par Simon

export interface DepotDiffusion {
  reglages(): Promise<ReglagesAlertes>;
  aEnvoyer(depuis: Date): Promise<AlerteLue[]>;
  reclamer(ids: number[]): Promise<number[]>; // ids effectivement réclamés (jamais deux envois pour la même alerte)
  rendre(ids: number[]): Promise<void>;
}

export interface OutilsDiffusion {
  envoyer(c: Courrier): Promise<void>; // le jeton Gmail n'est demandé qu'ici
  horloge(): Date;
}

export type IssueDiffusion = 'coupe' | 'sans_destinataire' | 'rien' | 'envoye' | 'refuse' | 'ambigu';

const LIBELLE_ALERTE: Readonly<Record<AlerteLue['type'], string>> = {
  disjoncteur_ouvert: 'Disjoncteur ouvert automatiquement',
  disjoncteur_ouvert_manuel: 'Disjoncteur ouvert à la main',
  disjoncteur_ferme: 'Disjoncteur refermé',
  passage_manquant: 'Passage manquant',
  controle_en_echec: 'Contrôle du disjoncteur en échec',
  envoi_en_attente: 'Envoi en attente depuis plus d\'un jour ouvré',
  valeur_perimee: 'Valeur proposée suspendue : source publique changée ou illisible',
  portail_futurlog_en_echec: 'Lecture des tickets Futurlog sur le portail MyFuturLog en échec (le passage continue)',
};

const deuxChiffres = (n: number): string => String(n).padStart(2, '0');

// Date et heure de Paris (« 11/11 16 h 20 ») : l'équipe lit l'heure de Paris, jamais l'UTC.
export function dateParis(instant: Date): string {
  const p = partiesParis(instant);
  return `${deuxChiffres(p.jour)}/${deuxChiffres(p.mois)} ${deuxChiffres(p.heure)} h ${deuxChiffres(p.minute)}`;
}

export function composerAlertes(alertes: AlerteLue[]): { objet: string; texte: string } {
  const objet = alertes.length === 1 ? `[SAV Brow.X] ${LIBELLE_ALERTE[alertes[0]!.type]}` : `[SAV Brow.X] ${alertes.length} alertes`;
  const lignes = alertes.map((a) => `- ${dateParis(a.creeLe)} : ${LIBELLE_ALERTE[a.type]} (${a.flux ?? 'tous les flux'}) : ${a.detail}`);
  return { objet, texte: ['Alertes du service SAV Brow.X.', '', ...lignes, '', 'Elles restent dans le journal des alertes.', ''].join('\n') };
}

// Une tentative, jamais deux : `ids` = alertes que CETTE exécution a réclamées avant l'appel (vide pour le récapitulatif). Ne lève jamais :
// une alerte qui ne part pas ne doit pas faire échouer l'appelant (passage, veille) ; la ligne reste en base.
async function tenter(
  d: DepotDiffusion, o: OutilsDiffusion, destinataires: string[], c: { objet: string; texte: string }, ids: number[], journal: (l: string) => void,
): Promise<IssueDiffusion> {
  try {
    await o.envoyer({ ...c, destinataires });
    return 'envoye';
  } catch (e) {
    const sur = e instanceof ErreurGmail && e.code !== 'envoi_ambigu';
    journal(`courrier interne ${sur ? 'refusé' : 'ambigu, jamais renvoyé'} (${erreurCourte(e)})`);
    if (!sur) return 'ambigu';
    if (ids.length > 0) await d.rendre(ids); // seulement les nôtres : une alerte prise par une autre exécution (envoi peut-être ambigu) n'est jamais rendue
    return 'refuse';
  }
}

export async function diffuserAlertes(d: DepotDiffusion, o: OutilsDiffusion, journal: (l: string) => void = console.log): Promise<IssueDiffusion> {
  const r = await d.reglages();
  if (!r.actives) return 'coupe';
  if (r.destinataires.length === 0) return 'sans_destinataire';
  const aEnvoyer = await d.aEnvoyer(new Date(o.horloge().getTime() - ALERTE_ENVOI_JOURS * JOUR_MS));
  if (aEnvoyer.length === 0) return 'rien';
  // Le passage et la veille peuvent diffuser en même temps : seules les alertes réellement réclamées par cette exécution sont envoyées.
  const reclamees = new Set(await d.reclamer(aEnvoyer.map((a) => a.id)));
  const prises = aEnvoyer.filter((a) => reclamees.has(a.id));
  if (prises.length === 0) return 'rien';
  return tenter(d, o, r.destinataires, composerAlertes(prises), prises.map((a) => a.id), journal);
}

// Le récapitulatif quotidien : même porte, même module ; rien n'est réclamé en base (un relancement du jour renvoie le même texte).
export async function diffuserRecapitulatif(
  d: DepotDiffusion, o: OutilsDiffusion, c: { objet: string; texte: string }, journal: (l: string) => void = console.log,
): Promise<IssueDiffusion> {
  const r = await d.reglages();
  if (!r.actives) return 'coupe';
  if (r.destinataires.length === 0) return 'sans_destinataire';
  return tenter(d, o, r.destinataires, c, [], journal);
}

export interface AccesDiffusion {
  boite: string;
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}

// Accès Gmail lus dans l'environnement ; null si l'un manque (la diffusion ne l'exige que si l'envoi est ouvert : refus sûr sinon).
export function accesDiffusion(env: Record<string, string | undefined>): AccesDiffusion | null {
  const v = (k: string): string => env[k]?.trim() ?? '';
  const a = { boite: v('SAV_MAILBOX'), refreshToken: v('GOOGLE_REFRESH_TOKEN'), clientId: v('GOOGLE_CLIENT_ID'), clientSecret: v('GOOGLE_CLIENT_SECRET') };
  return Object.values(a).some((x) => x === '' || x.startsWith('REMPLACER_')) ? null : a;
}

// Diffusion sur un envoi donné, avec le dépôt réel de la base (H0.1) ; diffusionReelle la compose avec le vrai envoi Gmail.
export function diffusionSur(db: Db, envoyer: OutilsDiffusion['envoyer']): { depot: DepotDiffusion; outils: OutilsDiffusion } {
  return {
    depot: {
      reglages: () => lireReglagesAlertes(db),
      aEnvoyer: async (depuis) => (await requeteAlertesAEnvoyer(db, depuis)) as AlerteLue[],
      async reclamer(ids) {
        return (await requeteReclamerAlertes(db, ids)).map((r) => r.id);
      },
      async rendre(ids) {
        await requeteRendreAlertes(db, ids);
      },
    },
    outils: { envoyer, horloge: () => new Date() },
  };
}

export function diffusionReelle(db: Db, acces: AccesDiffusion | null): { depot: DepotDiffusion; outils: OutilsDiffusion } {
  let token: string | null = null;
  return diffusionSur(db, async (c) => {
    // Avant l'appel : rien n'est parti, donc refus sûr (ErreurGmail non ambiguë), les alertes restent à envoyer.
    if (acces === null) throw new ErreurGmail(0, 'accès Gmail absents', 'acces_absents');
    try {
      token ??= await accessToken(acces.refreshToken, acces.clientId, acces.clientSecret);
    } catch (e) {
      throw e instanceof ErreurGmail ? e : new ErreurGmail(0, 'jeton Gmail illisible', 'jeton_en_echec');
    }
    await envoyerCourrier({ token, boite: acces.boite }, c);
  });
}

// Module Marketing (lot M1, 2026-11-24) : seul passage vers l'envoi d'un e-mail marketing (le module d'envoi n'est importé que par ce fichier,
// connectors/gmail-envoi.test.ts). Appelé par jobs/marketing.ts seulement, une fois la ligne réservée `en_cours` ; jamais réessayé ici.
export type { ConfigEnvoi, CourrierMarketing };
export const expedierMarketing = (c: ConfigEnvoi, d: CourrierMarketing): Promise<{ id: string; threadId: string | null }> => envoyerMarketing(c, d);

// E-mails automatiques d'un évènement de commande (EMAILS-AUTO-1222) : appelé par jobs/emails-auto.ts seulement, une fois l'envoi réservé `en_cours` ;
// jamais réessayé ici. Point de passage unique : c'est ici qu'un autre fournisseur d'e-mails (Amazon SES…) remplacera Gmail, sans toucher au reste.
export type { CourrierAuto };
export const expedierAuto = (c: ConfigEnvoi, d: CourrierAuto): Promise<{ id: string; threadId: string | null }> => envoyerAuto(c, d);

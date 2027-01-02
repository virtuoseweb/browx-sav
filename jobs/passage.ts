// Un passage du service : `node jobs/passage.ts [--force] [--mode ombre|brouillon|envoi|planifie|manuels|courant|fil|campagne] [--fil <id>] [--campagne <id>] [--rejeu <jours>]` (variables dans
// l'environnement, voir VARIABLES).
// Lit Gmail, Futurlog et Shopify, classe (A et B), route (core/route.ts) et enregistre la décision en base. Le mode du passage
// (manuel, ou `mode_cron` en base pour le cron, `courant` et `fil`) est un plafond : chaque décision suit le plus bas du passage et de `mode_<flux>`
// (absent = ombre ; route hors flux : ombre). En ombre, rien n'est écrit chez un client ni chez Futurlog, sauf un message manuel de l'équipe
// (lot L6) : écrit dans l'application, gardé dans un brouillon Gmail marqué, il part au début de tout passage non rejeu, quel que soit son mode
// (jobs/actions.ts, traiterManuels) ; c'est une décision humaine, hors flux, que ni le mode ni le disjoncteur ne plafonnent. En brouillon effectif,
// jobs/brouillons.ts pose un brouillon Gmail adressé à la boîte SAV elle-même et enregistre les tickets Futurlog simulés, sans appel
// Futurlog. En envoi effectif, jobs/actions.ts planifie puis envoie (jamais en rejeu). Seul courrier qui part quel que soit le mode :
// en fin de passage non rejeu, le disjoncteur est calculé (jobs/disjoncteur.ts) et les alertes en attente sont envoyées à
// `alertes_destinataires` par jobs/actions.ts, si `alertes_actives` = oui (absent = coupé) ; jamais à un client.
// Rejeu (manuel, jamais le cron) : chaque fil des <jours> derniers jours est coupé avant la première réponse de l'équipe
// (couperAvantReponse) et décidé comme au message de la cliente, sans lire ni écrire l'état stocké (lireRejeu, executerPassage).
// L'absence d'écriture tient au code, pas aux accès : le jeton Shopify et le refresh token Gmail ont des portées d'écriture.
// Journaux : comptes, routes, motifs du routeur et identifiants hachés seulement ; jamais de texte client, d'e-mail ni de nom.
// Mode `manuels` (lancé par l'application après un message de l'équipe, jamais en rejeu) : même verrou, même clôture, mais rien d'autre que la
// réconciliation et les envois manuels (executerManuelsSeuls) : ni liste de fils, ni routage, ni classifieur, ni curseur, ni état Futurlog, ni
// envoi automatique. Ligne `passages` en mode ombre, compte `manuels_seulement` = 1, hors filtre horaire. Il ne décide aucun fil : les fils
// nouveaux de la boîte restent pour le passage planifié.
// Mode `courant` (lot L7a, bouton « Lancer le passage maintenant » de l'application) : le passage dans le mode en vigueur, lu en base comme le cron
// (`mode_cron`, ombre si absent, plafonné flux par flux), mais forcé (hors filtre horaire, jamais bloqué par le créneau déjà réussi) et non planifié
// (`passages.planifie` faux : il ne bloque pas le planifié suivant). Il décide les fils dans le mode où le planifié les aurait décidés : aucun fil
// consommé en ombre puis perdu pour l'envoi.
// Mode `fil` (lot L7a, « Relancer le flux » d'un dossier) : `--fil <id Gmail>` (ou PASSAGE_FIL), 16 caractères hexadécimaux. Même verrou, interrupteur
// et migrations ; ligne `passages` marquée `fil_seulement` = 1 dès l'ouverture ; ce seul fil est lu (aucune liste, aucun curseur écrit, aucun autre
// fil touché : ni réconciliation, ni envois manuels, ni envois dus), puis décidé de nouveau dans le mode en vigueur, son `deja_decide` ignoré, sous
// la version `<version>+fil:<n° du passage>` (une décision de plus pour le même message, traçable). Refusé (compte `relance_refusee_<motif>`) si une
// réponse est en cours, d'issue inconnue ou déjà partie (jobs/relance-fil.ts). L'envoi qu'il planifie part au passage suivant.
// Mode `campagne` (lot L9, campagne SAV `relance`) : `--campagne <id>` (ou PASSAGE_CAMPAGNE), entier. Comme `fil`, mais sur les cibles de la campagne
// encore sans issue (store/campagnes.ts), et seulement elles : même verrou (attente), interrupteur, migrations ; ligne `passages` marquée
// `campagne_seulement` = 1 dès l'ouverture ; chaque cible relancée par le chemin de `fil` (mêmes refus), son issue écrite ; aucun curseur.
// Code de sortie : 0 passage réussi ou rien à faire (hors créneau, créneau déjà réussi, interrupteur, verrou tenu pour `manuels` et les lancements
// manuels ombre, brouillon, envoi) ; 1 configuration, système ou lecture en échec, et verrou encore tenu au bout de l'attente pour le planifié,
// `courant`, `fil` et `campagne` (lot L12 : un créneau perdu n'est jamais un succès muet ; prendreVerrouDuPassage).
import { entreeDeLaCommandeDatee, indiceContraire, numeroDeLaCommandeSeule } from '../core/commande-seule.ts';
import type { CommandeSeule } from '../core/commande-seule.ts';
import { echeancesOuvertes } from '../store/conversations.ts';
import { BORNES_PORTAIL, BORNES_PORTAIL_FIL, configPortailDeEnv, releverPortail } from './portail-futurlog.ts';
import { depotLogistiqueReel, exceptionColisRevenu, lecteursReels, releverRetoursEtStocks } from './retours-stocks.ts';
import type { LecteursLogistique } from './retours-stocks.ts';
import { jouerEcheances } from './echeances.ts';
import type { PassageEcheances } from './echeances.ts';
import { lireReponse } from '../core/conversation.ts';
import type { EtatConversation } from '../core/conversation.ts';
import { createHash } from 'node:crypto';
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { eq, inArray, sql as sqlBrut } from 'drizzle-orm';
import { classifieurA, classifieurB } from '../core/classifieurs.ts';
import { classifieurSuite } from '../core/suite-classifieur.ts';
import type { EntreeSuite } from '../core/suite-classifieur.ts';
import { causeLevee, lectureDeSuite } from '../core/suite.ts';
import type { LectureSuite, SortieClassifieurSuite } from '../core/suite.ts';
import { stripQuoted } from '../core/anonymize.ts';
import { nouveauMessageId } from '../connectors/gmail-adresses.ts';
import { attenteRepetee, codeRedactionDe, compteurRedaction, corpsRedaction, echangesAilleurs, EN_TETE_AILLEURS, EN_TETE_MEME_DEMANDE, entreeDeReprise, etatDesRetours, suffixeFilsRelus, FLUX_REDACTION, MOTIFS_REPRISE, motifDeReprise, ditParLaCliente, numerosDeLaDemande, PREFIXE_REPRISE, PREFIXE_SUITE_FUTURLOG, preparerReprise, redactionEnvoyable, redigerSuiteFuturlog, remboursementAnnonce, remboursementAnnonceSansPort, traiterRedaction } from '../core/redaction.ts';
import { appelsRedactionDuJour, depotRedaction, lireReglagesRedaction, tablesRedactionPresentes } from '../store/redactions.ts';
import { annoncerLivraisons } from '../store/livraison-annoncee.ts';
import { deposerComplement } from '../store/complement-document.ts';
import { complementADemander } from '../core/documents-ia.ts';
import type { ChoixRecu } from '../core/choix-cliente.ts';
import { preparerChoix } from '../store/choix-cliente.ts';
import { preparerRemboursementAnnonce } from '../store/remboursement-annonce.ts';
import type { AnnonceRemboursement } from '../store/remboursement-annonce.ts';
import { blocFichesRedaction, cibleSuiteFuturlog, demandeOuverte, lireRedactionDeSimulation, planifierLigneRedaction, reglagesRedactionEnvoi, ticketsASuivre } from '../store/redaction-envoi.ts';
import type { CibleSuiteFuturlog, DemandeOuverte, TicketASuivre } from '../store/redaction-envoi.ts';
import { ditLivre, ditNonRecu, ditRecu, ditUneNouvelle, nouvellesDuTicket } from '../core/suite-portail.ts';
import { blocModelesProches, indexerModeles } from '../core/modeles-proches.ts';
import type { EntreeA, EntreeB, ResultatClassifieur, ResultatStructure, UsageClassifieur } from '../core/classifieurs.ts';
import { exigerCleHachage } from '../core/hachage.ts';
import { MOTIF_MERCI, REGLE_DOUBLON_PLANIFIE, categorieCanonique, categorieCompatible, faitsPourRecours, router, sousRaisons } from '../core/route.ts';
import { controlerFaitsIA } from '../core/faits.ts';
import type { Fait } from '../core/faits.ts';
import { creneauDeLInstant, memeJourParis, partiesParis } from '../core/route/calendrier.ts';
import type { NomPassage } from '../core/route/calendrier.ts';
import { formaterNumero } from '../core/route/numero.ts';
import { clesSuivies, commandeDeBase, entreesSuivies } from '../core/renvoi.ts';
import type { AutreCommande, CommandeLue, Entree, EtatFil, Sortie, SortieClassifieur } from '../core/route/types.ts';
import { ErreurGmail, accessToken, getAttachment, getMessage, getThread, getThreadAvecSpam, listThreads, listerMessages } from '../connectors/gmail.ts';
import { PAGES_SPAM, PAR_PAGE_SPAM, REQUETE_SPAM, SPAM_REPONSE_MAX_MS, remonterSpam } from './spam.ts';
import type { DepotSpam, GmailSpam } from './spam.ts';
import { PAR_PAGE_ALERTES, REQUETE_ALERTES, releverAlertes } from './alertes-futurlog.ts';
import type { DepotAlertes, GmailAlertes } from './alertes-futurlog.ts';
import { depotSpam } from '../store/spam.ts';
import type { FilGmail, FilListe } from '../connectors/gmail.ts';
import { ErreurAuthFuturlog, indexerParNumero, lireErreursCommandes, lireExpeditions } from '../connectors/futurlog.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { ErreurAuthShopify, ErreurShopify, FENETRE_JOURS, clientParNomExact, clientParTelephone, clientsDesCommandes, commandeParNom, commandesDuClient, montantsDeCommande, obtenirJeton, suiviDeCommande } from '../connectors/shopify.ts';
import type { CommandeShopify, MontantsShopify, SuiviShopify } from '../connectors/shopify.ts';
import { lireSuiviColisPrive, NUMERO_COLIS_PRIVE } from '../connectors/colis-prive-suivi.ts';
import type { LectureColisPrive } from '../connectors/colis-prive-suivi.ts';
import { faitDeSuivi } from '../core/suivi-transporteur.ts';
import { executerEnquetes } from '../core/enquete.ts';
import { executerSousCategories } from '../core/sous-categorie.ts';
import { budgetNeuf, lirePiecesDuFil, MODELE_PIECES, MODELE_PIECES_RECOURS, TAILLE_MAX_OCTETS, trierPieces } from '../core/lecture-pieces.ts';
import { sansNumeroFiscal } from '../core/facture-service.ts';
import { COMMANDES_PROPOSEES_MAX, commandeDesPieces, lireNumeroSurPiece } from '../core/numero-piece.ts';
import type { LectureNumero } from '../core/numero-piece.ts';
import { budgetMoteurNeuf, choisirModele, deciderMoteur, moteurActif } from '../core/moteur.ts';
import { CATALOGUE } from '../core/route/catalogue.ts';
import type { BudgetMoteur, ChoisirModele, ChoixMoteur, ParametresDecision } from '../core/moteur.ts';
import { DECISIONS_RECOURS, choisirRecours, deciderRecours } from '../core/recours.ts';
import { appliquerConsigne, cleFine, consignesApplicables, contexteDeCas, jugementsProches } from '../core/consignes-equipe.ts';
import type { ConsigneActive, ExempleGarde } from '../core/consignes-equipe.ts';
import { appliquerEtiquette } from '../core/etiquettes.ts';
import type { PositionEtiquette } from '../core/etiquettes.ts';
import { consigneLue, pieceLueAccusable } from '../core/exclusions-dures.ts';
import { traiterSignalement } from '../core/signalement.ts';
import type { BudgetRecours, ChoisirRecours, SortieRecours } from '../core/recours.ts';
import type { DepsPieces, AppelPiece, BudgetPieces, ClientPieces, DescriptionPiece } from '../core/lecture-pieces.ts';
import { contexteDesPieces, contexteLecture, REGLE_LECTURE_RECOURS } from '../core/route/pieces.ts';
import type { CodesPiece, LecturePieces } from '../core/route/pieces.ts';
import type { CandidatSousCategorie } from '../core/sous-categorie.ts';
import { estIntentionADetailler, motifADetaillerSiLisible } from '../core/sous-categorie-codes.ts';
import type { ClientEnquete, MessageClient, OptionsEnquete, OutilsEnquete } from '../core/enquete.ts';
import { nomsDesFormules } from '../core/anonymize.ts';
import { executerPropositions } from '../core/proposition.ts';
import type { OptionsProposition } from '../core/proposition.ts';
import { SANS_REGLAGE } from '../core/futurlog-mail.ts';
import type { ReglagesMailFuturlog } from '../core/futurlog-mail.ts';
import { depotEnqueteReel, lireReglagesFuturlog, rattacherMailFuturlog } from '../store/enquetes.ts';
import { depotSousCategoriesReel } from '../store/sous-categories.ts';
import { appelsMoteurDuJour, enregistrerAppel, journaliserCoutsDuPassage, lireCouts } from '../store/appels-ia.ts';
import { garderAvis } from '../store/avis-pieces.ts';
import { ajouterComptesAuPassage, depotPropositionReel, propositionActive } from '../store/propositions.ts';
import { executerReponsesPretes } from '../core/reponse-prete.ts';
import type { DepotReponsesPretes } from '../core/reponse-prete.ts';
import type { TicketService } from '../core/ticket-service.ts';
import { ticketServicePermis } from '../store/ticket-service.ts';
import { transmettrePreuves } from './preuves-futurlog.ts';
import type { OutilsPreuves } from './preuves-futurlog.ts';
import { conversationGardee, demandesAPreparer, echangesFuturlogDuDossier, ecrireReponsePrete, pratiqueEquipe, reponsesEquipePourExemples, reponsesTypesActives } from '../store/reponses-pretes.ts';
import { contenuActif } from '../store/modeles.ts';
import { CODES_MODELE, estCodeModele, estCodeNouveau, estCodeTicket, estTicketNouveau, fichierDuModele, lireMd } from '../core/modeles.ts';
import type { IssueRattachement } from '../store/enquetes.ts';
import { createClient } from '../eval/classify-run.ts';
import { cleErreurLecture, hacherId, mapLimite } from '../eval/extract.ts';
import {
  clorePassage as clorePassageDuMagasin, compterEchec, derniereDemandeDuFil, deverrouiller, demarrerPassage, noterEtape, enregistrerDecision, envoisDuFil, envoisRecents, ecrireEtatFil, erreurCourte,
  etatDuFil, fusionnerObservation, hacherDemandeur, lireCurseur, lireInterrupteur, lireModeCron, lireModesFlux, modeEffectif, numerosDuDemandeur, ouvrir,
  conversationsReprises, equipeDerniereAilleurs, reclamationsOuvertes, requeteAutreCas, requetePassagesPlanifies, ticketF1, verrouiller, reglagesEnvoiManuel,
  reglagesAvantEcriture, reglagesOuverts,
} from '../store/db.ts';
import type { BilanPassage, Db, EtapePassage, DecisionEntree, DemandeDuFil, EnvoiLu, EnvoisDuFil, EtatDuFil, Observation, TicketF1, VueColis } from '../store/db.ts';
import { garderFils } from '../store/fils-gardes.ts';
import { nosReponsesEnFrancais } from '../store/traductions.ts';
import { lectureAvecReprise } from '../store/reprises-api.ts';
import { MOTIFS_EQUIPE } from '../store/categories.ts';
import { conversationDuFil, enregistrerEtRattacher } from '../store/dossiers.ts';
import type { ContexteRattachement } from '../store/dossiers.ts';
import { colisRevenu, retoursDesCommandes, stockDuProduit } from '../store/logistique.ts';
import { retourNonRetire } from '../core/colis-non-retire.ts';
import { fichesValidees, titresProduits } from '../store/connaissance.ts';
import { produitsNommes } from '../core/produits-nommes.ts';
import { etatStockProduit, INCONNU, produitUnique } from '../core/stock-produit.ts';
import type { LigneStockProduit, StockProduit } from '../core/stock-produit.ts';
import { motsDeReprise } from '../core/route/lexiques.ts';
import type { RetourDeCommande } from '../store/logistique.ts';
import { NOMS_MAX_PAR_PASSAGE, identifierClient, pistesDesFaits } from './identite.ts';
import type { IdentiteClient, SourcesIdentite } from './identite.ts';
import { garderEtatsFuturlog, lignesEtatsFuturlog, requeteEtatsFuturlog } from '../store/etats-futurlog.ts';
import type { LigneEtatFuturlog } from '../store/etats-futurlog.ts';
import { garderErreurs, garderMemoireAlertes, lireMemoireAlertes } from '../store/alertes-futurlog.ts';
import { appliquerMigrations } from '../store/migrer.ts';
import { codesIncomplets, codesValides, empreinteConfiguration, lireReglagesDuRouteur } from '../store/modeles.ts';
import type { ReglagesRouteur } from '../store/modeles.ts';
import { MESSAGE_FIL_VIDE, MODES_PASSAGE, ecartes as ecartesTable, envois as envoisTable, observationsColis } from '../store/schema.ts';
import type { AuteurMessage, ModePassage, StatutEnvoiManuel } from '../store/schema.ts';
import {
  SANS_ETAT_STOCKE, SUFFIXE_REJEU, analyserFil, auteurDuDernierMessage, autreCommande, calculerDoublons, commandeLue, construireEntree, couperAvantReponse,
  deuxJoursOuvresAvant, elusDesDoublons, commandeAttendueSimulee, envoiSimule, etatStockeDeSimule, repriseParSuite, exceptionHorsRouteur, faitsModifiablesLus, ECHANGES_MAX, groupesDoublons, historiqueDesEnvois, lireMailFuturlog, nosEnvois, filsVraimentLus, echangesDuFil, numerosDesEchanges, texteDuLogisticien, deLEquipe, rebondApresNotreEnvoi,
  attendLaPrecision, numerosCites, objetClassifieur, origineDeLaDemande, texteClassifieur, texteClassifieurAvecOrigine, texteOuObjet, texteUnite, vueDeExpeditions, ombreFormulaire,
} from './entree.ts';
import type { CandidatDoublon, DemandeLue, Ecart, EtatSimule, EtatStocke, FilAnalyse, MailFuturlog, PaireObservation, ParametresEntree } from './entree.ts';
import { brouillonsReels, sansNosBrouillons } from './brouillons.ts';
import { decisionException, diffuserAlertes, diffusionReelle, ecritureReelle, sortirSpamReel } from './actions.ts';
import { requeteFilsManuelsEnAttente } from '../store/envois-manuels.ts';
import { ID_CAMPAGNE, ecrireIssuesPassage, requeteCiblesARelancer, requeteTypeCampagne } from '../store/campagnes.ts';
import { lireBlocagesRelance } from '../store/relance-fil.ts';
import { ticketsDesCommandes } from '../store/tickets-commande.ts';
import { FLUX_DU_TICKET, validationDuFil } from '../store/validations.ts';
import type { ValidationLue } from '../store/validations.ts';
import { ecrireExceptionRebond } from '../store/rebonds.ts';
import { RELECTURE_JOURS, RELECTURE_MAX, REPRISE_MAX, SUFFIXE_REPRISE, ecrireDernierAuteur, filsARelire, filsReprisEnAttente, nosEnvoisDuFil } from '../store/dernier-auteur.ts';
import type { BlocagesRelance } from '../store/relance-fil.ts';
import { FIL_GMAIL, motifRefusRelance, reponseApresDernierMessage } from './relance-fil.ts';
import { controleAvantEnvoi, controlesDeFin, depotDisjoncteurReel } from './disjoncteur.ts';
import type { Ecriture } from './actions.ts';

export const PLAFOND_FILS = 500; // PLAFONDS-LEVES (2026-11-24, ancien : 60). // fils lus par passage : borne le coût des classifieurs (≈ 11 fils par jour ouvré en M1)
export const CONCURRENCE = 3;
// Passages de suite en échec pour un même fil avant l'exception lecture_impossible : le fil cesse alors de bloquer le curseur.
export const ECHECS_MAX = 3;
const RECOUVREMENT_MS = 3_600_000; // le curseur Gmail repart une heure plus tôt (indexation tardive) ; les décisions sont dédoublonnées
const JOUR_MS = 86_400_000;
// RELANCE-NOUVEAU-FIL-1219 : fenêtre où une réponse de l'équipe dans un autre fil du même demandeur fait d'un fil neuf qui cite la boutique une relance.
export const JOURS_RELANCE_SUIVIE = 30;
const CONVERSATIONS_RELUES_MAX = 2; // AUTRES-CONVERSATIONS-1223 : relectures Gmail par message
const CLE_CURSEUR = 'gmail';

// --- Configuration ---

// Noms de .env.example utilisés par le passage, plus DATABASE_URL. SHOPIFY_ADMIN_API_TOKEN n'est pas lu (le jeton vient
// de client_credentials, connectors/shopify.ts) : le workflow ne le passe pas. Les réglages (section 5) ne servent pas au passage.
export const VARIABLES = [
  'DATABASE_URL', 'FUTURLOG_API_BASE_URL', 'FUTURLOG_MERCHANT_CODE', 'FUTURLOG_LOGIN', 'FUTURLOG_API_KEY', 'SAV_MAILBOX',
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'ANTHROPIC_API_KEY', 'SHOPIFY_STORE_HANDLE',
  'SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET', 'SHOPIFY_API_VERSION', 'SAV_CLE_HACHAGE',
] as const;
export type Config = Record<(typeof VARIABLES)[number], string>;

// Variable absente, vide ou encore au modèle (REMPLACER_) : erreur qui ne cite que les noms, jamais une valeur.
export function lireConfig(env: Record<string, string | undefined>): Config {
  const manquantes = VARIABLES.filter((k) => !env[k]?.trim() || env[k]!.trim().startsWith('REMPLACER_'));
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  return Object.fromEntries(VARIABLES.map((k) => [k, env[k]!.trim()])) as Config;
}

// Mode du passage : `--mode x`, `--mode=x` ou PASSAGE_MODE (entrée du workflow manuel, vide = absent) ; ombre par défaut. Le passage
// planifié (cron GitHub, ou déclencheur externe qui lance le workflow avec le mode `planifie`) ignore ces sources : 'cron', mode lu en base
// (`mode_cron`) par modeDuPassage, après le verrou et l'interrupteur ; il garde le filtre horaire.
export type ChoixMode = ModePassage | 'cron' | 'manuels' | 'courant' | 'fil' | 'campagne';

export function lireMode(argv: string[], env: Record<string, string | undefined>): ChoixMode {
  if (env.GITHUB_EVENT_NAME === 'schedule') return 'cron';
  const i = argv.indexOf('--mode');
  const valeur = (i >= 0 ? argv[i + 1] : argv.find((a) => a.startsWith('--mode='))?.slice(7)) ?? (env.PASSAGE_MODE || 'ombre');
  if (valeur === 'planifie') return 'cron';
  if (valeur === 'manuels' || valeur === 'courant' || valeur === 'fil' || valeur === 'campagne') return valeur;
  if (!(MODES_PASSAGE as readonly string[]).includes(valeur)) throw new Error('mode inconnu (ombre, brouillon, envoi, planifie, manuels, courant, fil ou campagne)');
  return valeur as ModePassage;
}

// Cron, `courant` et `fil` : `mode_cron` en base, absent = ombre (store/db.ts, modeDeValeur) ; lancement manuel ombre, brouillon, envoi : aucune lecture.
export async function modeDuPassage(choix: ChoixMode, lireModeCron: () => Promise<ModePassage>): Promise<ModePassage> {
  if (choix === 'cron' || choix === 'courant' || choix === 'fil' || choix === 'campagne') return await lireModeCron();
  return choix === 'manuels' ? 'ombre' : choix; // manuels : la ligne `passages` est enregistrée en ombre
}

// Lancés par l'application (manuels, courant, fil) : tout de suite, hors filtre horaire. Planifié : le cron ou `planifie`, jamais forcé (un
// lancement forcé ne bloque pas le créneau du planifié et n'est pas bloqué par lui). Fonction appelée par main.
export const LANCES_PAR_APPLICATION: readonly ChoixMode[] = ['manuels', 'courant', 'fil', 'campagne'];
export function cadrageDuLancement(choix: ChoixMode, argv: string[], env: Record<string, string | undefined>): { force: boolean; planifie: boolean } {
  const force = argv.includes('--force') || env.PASSAGE_FORCE === 'true' || LANCES_PAR_APPLICATION.includes(choix);
  return { force, planifie: choix === 'cron' && !force };
}

// Fil du mode `fil` : `--fil x`, `--fil=x` ou PASSAGE_FIL (entrée du workflow, vide = absent). Exigé et validé en mode `fil` (16 caractères
// hexadécimaux, comme l'application), refusé dans tout autre mode (jamais un fil choisi en silence par un autre passage).
export function lireFilCible(argv: string[], env: Record<string, string | undefined>, choix: ChoixMode): string | null {
  const i = argv.indexOf('--fil');
  const valeur = (i >= 0 ? argv[i + 1] : argv.find((a) => a.startsWith('--fil='))?.slice(6)) ?? (env.PASSAGE_FIL || null);
  if (choix !== 'fil') {
    if (valeur !== null) throw new Error('fil : réservé au mode fil');
    return null;
  }
  if (valeur === null || !FIL_GMAIL.test(valeur)) throw new Error('fil : identifiant Gmail de 16 caractères hexadécimaux attendu');
  return valeur;
}

// Campagne du mode `campagne` (lot L9) : `--campagne x`, `--campagne=x` ou PASSAGE_CAMPAGNE (entrée du workflow, vide = absent). Exigée et entière
// (1 à 9 chiffres, comme l'application) en mode `campagne`, refusée dans tout autre mode.
export function lireCampagneCible(argv: string[], env: Record<string, string | undefined>, choix: ChoixMode): number | null {
  const i = argv.indexOf('--campagne');
  const valeur = (i >= 0 ? argv[i + 1] : argv.find((a) => a.startsWith('--campagne='))?.slice(11)) ?? (env.PASSAGE_CAMPAGNE || null);
  if (choix !== 'campagne') {
    if (valeur !== null) throw new Error('campagne : réservé au mode campagne');
    return null;
  }
  if (valeur === null || !ID_CAMPAGNE.test(valeur)) throw new Error('campagne : identifiant entier attendu');
  return Number(valeur);
}

// Étapes du passage selon son choix (fonction appelée par main) : `debut` au début (envois du mode envoi, ou envois manuels seuls), `dusApres` après
// les décisions, `curseur` écrit à la clôture, `marqueur` posé sur la ligne `passages` dès son ouverture. Le passage `fil` ne touche aucun autre fil ;
// en envoi, il contrôle d'abord le disjoncteur (`controle`, critères de classification recalculés) : sa décision peut ouvrir un ticket F1 tout de suite.
export interface PlanDuPassage {
  debut: 'envoi' | 'manuels' | 'controle' | 'rien';
  dusApres: boolean;
  curseur: boolean;
  marqueur: Record<string, number> | undefined;
}
export function planDuPassage(choix: ChoixMode, mode: ModePassage, rejeu: number | null): PlanDuPassage {
  // Rejeu : aucune écriture dehors ; ses comptes (`rejeu`) sont posés par main comme avant (marqueur à l'ouverture : hors de ce lot).
  if (rejeu !== null) return { debut: 'rien', dusApres: false, curseur: false, marqueur: undefined };
  if (choix === 'fil') return { debut: mode === 'envoi' ? 'controle' : 'rien', dusApres: false, curseur: false, marqueur: { fil_seulement: 1 } };
  if (choix === 'campagne') return { debut: mode === 'envoi' ? 'controle' : 'rien', dusApres: false, curseur: false, marqueur: { campagne_seulement: 1 } };
  return { debut: mode === 'envoi' ? 'envoi' : 'manuels', dusApres: mode === 'envoi', curseur: true, marqueur: undefined };
}

// Rejeu : `--rejeu N` ou `--rejeu=N`, N jours de 1 à 30 ; null sans l'option. Refusé au passage planifié (cron ou mode `planifie`),
// en ombre comme en brouillon : le rejeu se lance à la main.
export function lireRejeu(argv: string[], env: Record<string, string | undefined>): number | null {
  const i = argv.indexOf('--rejeu');
  const egal = argv.find((a) => a.startsWith('--rejeu='));
  if (i < 0 && egal === undefined) return null;
  const mode = lireMode(argv, env);
  if (mode === 'cron') throw new Error('rejeu : refusé au cron planifié');
  if (mode === 'manuels' || mode === 'courant' || mode === 'fil' || mode === 'campagne') throw new Error(`rejeu : refusé au passage ${mode}`);
  const valeur = i >= 0 ? argv[i + 1] : egal!.slice(8);
  if (valeur === undefined || !/^[1-9]\d?$/.test(valeur) || Number(valeur) > REJEU_MAX_JOURS) {
    throw new Error(`rejeu : nombre de jours entier de 1 à ${REJEU_MAX_JOURS} attendu`);
  }
  return Number(valeur);
}

// --- Créneau de Paris ---

// Le cron GitHub est en UTC : deux crons par créneau (9 h et 10 h UTC pour 11 h, 17 h 30 et 18 h 30 UTC pour 19 h 30) ; seul celui qui tombe
// à 11 h ou de 19 h 00 à 20 h 30 exclu (dimanche à vendredi), heure de Paris, fait le passage. Le samedi : aucun
// créneau. Les jours fériés ne bloquent pas (R15 b). Source unique : core/route/calendrier.ts, creneauDeLInstant.
export function creneauParis(instant: Date): NomPassage | null {
  return creneauDeLInstant(instant);
}

// Un passage planifié ne repasse pas dans un créneau où un passage planifié a déjà réussi (même jour de Paris, même créneau) : le
// déclencheur externe (11 h 07) et le cron GitHub de secours se suivent dans la même heure, et le verrou seul laisse passer le second
// dès que le premier a fini ; chaque passage remet à zéro le plafond (C14) et les reports (C1) et relance les envois après un ambigu
// (R15 c). `debuts` : débuts des passages planifiés réussis récents. Un lancement manuel (force) ne passe pas par ici.
// Fenêtre de lecture des passages planifiés réussis : le créneau est du jour même, deux jours couvrent tout fuseau et tout retard.
export const debutFenetrePlanifies = (maintenant: Date): Date => new Date(maintenant.getTime() - 2 * JOUR_MS);

export function creneauDejaPasse(debuts: Date[], maintenant: Date): boolean {
  const creneau = creneauParis(maintenant);
  return creneau !== null && debuts.some((d) => memeJourParis(d, maintenant) && creneauParis(d) === creneau);
}

// --- Version du routeur ---

// Empreinte des fichiers qui décident : routeur et lexiques, prompts et appel des classifieurs, décodage Gmail et filtre de nos
// brouillons, lectures Shopify et Futurlog (champs de la commande et des envois, regroupement par n°), extraction (formulaire,
// exclusions), retrait des citations, construction de l'entrée, lectures en base (n° connus, cas enregistrés, observations) et
// passage. Une
// décision rejouée avec un autre code n'écrase pas l'ancienne (store/schema.ts, unicité message et version).
export const FICHIERS_DECISIFS = [
  'core/route.ts', 'core/classifieurs.ts', 'core/classify.ts', 'core/anonymize.ts', 'eval/extract.ts', 'connectors/gmail.ts',
  'connectors/gmail-brouillons.ts', 'connectors/shopify.ts', 'connectors/futurlog.ts', 'store/db.ts', 'jobs/entree.ts',
  'jobs/passage.ts', 'core/lecture-pieces.ts',
];
export const REJEU_MAX_JOURS = 30;

// Les fichiers décisifs sont les racines : la version couvre aussi tout module local qu'ils importent, de proche en proche
// (core/hachage.ts, core/intents.ts…), pour qu'aucun fichier lu par une décision n'échappe à l'empreinte.
export function fichiersDeVersion(racine: URL = new URL('../', import.meta.url)): string[] {
  const vus = new Set<string>();
  const aLire = [
    ...FICHIERS_DECISIFS,
    ...readdirSync(new URL('core/route/', racine)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => `core/route/${f}`),
  ];
  while (aLire.length > 0) {
    const f = aLire.pop()!;
    if (vus.has(f)) continue;
    vus.add(f);
    const source = readFileSync(new URL(f, racine), 'utf8');
    for (const m of source.matchAll(/from '(\.{1,2}\/[^']+\.ts)'/g)) {
      const cible = new URL(m[1]!, new URL(f, racine)).href.slice(racine.href.length);
      if (!cible.endsWith('.test.ts')) aLire.push(cible);
    }
  }
  return [...vus].sort();
}

// `configuration` (lot L5a) : empreinte des modèles effectifs (version active en base, sinon fichier) et des réglages de mode des flux
// (store/modeles.ts, empreinteConfiguration) : changer un modèle ou un mode change la version enregistrée avec les décisions. Absente : les
// fichiers seuls (tests, rapport).
export function versionDuRouteur(racine: URL = new URL('../', import.meta.url), configuration?: string): string {
  const h = createHash('sha256');
  for (const f of fichiersDeVersion(racine)) h.update(f).update(readFileSync(new URL(f, racine)));
  if (configuration !== undefined) h.update('configuration').update(configuration);
  return `routeur-${h.digest('hex').slice(0, 12)}`;
}

// --- Dépendances (injectées pour les tests) ---

export interface Sources extends SourcesIdentite {
  listerFils(requete: string): Promise<FilListe[]>; // id et historyId de chaque fil listé
  lireFil(id: string): Promise<FilGmail>;
  // SPAM-REMONTE-1223 (jobs/spam.ts) : Spam de la boîte. Optionnel, avec Stockage.spam : absent, le Spam n'est ni lu ni écrit.
  spam?: GmailSpam;
  alertes?: GmailAlertes; // ALERTES-FUTURLOG-1224 (jobs/alertes-futurlog.ts), avec Stockage.alertes : absent, rien n'est relevé
  lireExpeditions(depuis: Date): Promise<ExpeditionFuturlog[]>;
  // GetOrderErrors (R10, lecture seule) : n° des commandes en erreur ; null = lecture impossible ou forme inconnue. Absent : null (prudent).
  lireErreursCommandes?(): Promise<ReadonlySet<string> | null>;
  commandeParNom(nom: string): Promise<CommandeShopify | null>;
  commandesDuClient(email: string, maintenant: Date): Promise<CommandeShopify[]>;
  classifierA(e: EntreeA): Promise<ResultatClassifieur>;
  classifierB(e: EntreeB): Promise<ResultatClassifieur>;
  // Lot suites (S2) : type d'une suite que la règle ne tranche pas (core/suite-classifieur.ts). Absent : la suite se route comme avant (réglage coupé pour ce
  // fil), jamais une lecture supposée.
  classifierSuite?(e: EntreeSuite): Promise<ResultatStructure<SortieClassifieurSuite>>;
  // Lot IA-2 : statut d'expédition et suivis d'une commande pour l'enquête (connectors/shopify.ts, suiviDeCommande). Optionnel : absent, le
  // fait Shopify de l'enquête vaut « indisponible ». Une seule requête, sans réessai, coupée par `signal` (délai de l'enquête).
  suiviDeCommande?(numero: string, signal: AbortSignal): Promise<SuiviShopify | null>;
  // Lot D (REMBOURSEMENT-MONTANTS-LUS) : montants d'une commande pour une fiche de remboursement simulée (connectors/shopify.ts montantsDeCommande), lus
  // par l'ombre seule (jobs/ombre-humain.ts montantsDeFiche, budget par exécution). Optionnel : absent, la fiche naît sans montant ferme.
  montantsDeCommande?(numero: string): Promise<MontantsShopify | null>;
  // Moteur de conversation (lot 3, tranche 2, core/moteur.ts) : choix d'un modèle parmi les admissibles, appelé seulement si ParametresPassage.moteur
  // est passé (jamais par main : seule l'ombre le passe). Absent : aucune reprise possible.
  choisirModele?: ChoisirModele;
  // Moteur en dernier recours (lot 1, core/recours.ts) : appelé seulement si ParametresPassage.recours est passé (jamais par main : seule l'ombre le passe).
  choisirRecours?: ChoisirRecours;
  // Lecture des pièces par l'IA (core/lecture-pieces.ts) : contenu d'une pièce (Gmail, GET seul, borné à `max` octets) et client Claude. Optionnels :
  // absents, une pièce à lire devient pieces_non_lues (raison `arret`), jamais une décision sans lecture.
  lirePiece?(messageId: string, attachmentId: string, max: number): Promise<Uint8Array>;
  clientPieces?: ClientPieces;
  // SUIVI-COLIS-1202 (décisions 42 et 46) : page publique Colis Privé d'un n° de suivi (connectors/colis-prive-suivi.ts), lue sous la porte de
  // suiviTransporteurUtile, au plus PLAFOND_SUIVI_TRANSPORTEUR fois par passage. Rend une issue, ne lève jamais. Absente : jamais lue.
  lireSuiviColisPrive?(numeroSuivi: string, lien?: string | null): Promise<LectureColisPrive>;
}

// SUIVI-COLIS-1202 : pages Colis Privé lues au plus par passage (≈ 20 demandes par jour sur deux passages, une sur deux de suivi ; chaque lecture est
// bornée par DELAI_COLIS_PRIVE_MS). Au-delà : compté `suivi_transporteur_colis_prive_plafond`, le dossier est routé sans le fait (comme avant).
export const PLAFOND_SUIVI_TRANSPORTEUR = 15;
const INTENTIONS_SUIVI_TRANSPORTEUR: readonly string[] = ['suivi_colis', 'point_relais', 'livre_non_recu'];

// Décision 42 : l'état du colis ne se relit que pour un dossier où il compte : intention de suivi, de point relais ou de non-réception lue par A ou B,
// ou réclamation Futurlog ouverte pour ce n° (dossier qui évolue). Jamais pour une question simple (information, fiche).
export function suiviTransporteurUtile(intentions: readonly (string | null | undefined)[], reclamationOuverte: boolean): boolean {
  return reclamationOuverte || intentions.some((i) => i != null && INTENTIONS_SUIVI_TRANSPORTEUR.includes(i));
}

// N° de suivi Colis Privé d'une commande : un seul colis, son lien Futurlog sur colisprive.com (le lien que la cliente clique), n° de forme stricte.
// Plusieurs colis, autre transporteur ou lien illisible : null (aucune lecture ; décision 46 : aucun lecteur pour les autres transporteurs).
export function numeroColisPrive(c: Pick<CommandeLue, 'colisSuivi'>): string | null {
  const colis = c.colisSuivi ?? [];
  if (colis.length !== 1) return null;
  const { numeroSuivi, url } = colis[0]!;
  if (numeroSuivi === null || url === null || !NUMERO_COLIS_PRIVE.test(numeroSuivi.trim())) return null;
  try {
    return new URL(url.trim()).hostname === 'colisprive.com' ? numeroSuivi.trim() : null;
  } catch {
    return null;
  }
}

// UNE-REPONSE-PAR-DEMANDE-1229 : ce que la rédaction lit en plus (`echanges`, du plus ancien au plus récent), les conversations vraiment relues, et une nouvelle de Futurlog à dire.
export interface MemeDemande { echanges: string; fils: string[]; nouvelle: boolean }
const SUITES_PORTAIL_MAX = 10; // SUITE-PORTAIL-1223 : suites écrites par passage, le reste au suivant
export interface Stockage {
  spam?: DepotSpam; // SPAM-REMONTE-1223 (store/spam.ts)
  alertes?: DepotAlertes; // ALERTES-FUTURLOG-1224 (store/alertes-futurlog.ts)
  etatDuFil(filId: string): Promise<EtatDuFil | null>;
  ecrireEtat(filId: string, etat: EtatFil, dernierMessage: string, historyId: string | null): Promise<void>;
  compterEchec(filId: string): Promise<number>; // nouveau total des échecs de suite du fil
  numerosDuDemandeur(hache: string, depuis: Date, saufMessage: string): Promise<string[]>; // R4
  autreCasSurCommande(filId: string, numero: string, depuis: Date): Promise<boolean>; // R11 f
  observer(vues: VueColis[], instant: Date): Promise<Map<string, PaireObservation>>;
  // Dernier état Futurlog de chaque commande lue, pour l'application (store/etats-futurlog.ts) ; jamais en rejeu. Optionnel : un faux
  // stockage de test sans lui n'écrit rien (stockageReel l'a toujours).
  garderEtatsFuturlog?(lignes: LigneEtatFuturlog[]): Promise<number>;
  // Envois et tickets réels (store/db.ts) : C11, C16 par fil ; R4 et doublon 7 jours par demandeur ou commande ; ticket F1.
  envoisDuFil(filId: string): Promise<EnvoisDuFil>;
  envoisRecents(hache: string | null, commandes: string[], depuis: Date, filId: string, citees: string[]): Promise<EnvoiLu[]>; // `planifie` compte par (demandeur, n° cité), sauf la ligne du fil `filId`
  ticketF1(commandes: string[]): Promise<TicketF1>;
  // Lot L16 : un fil écarté avant le routeur (vide, notre adresse, rebond, réponse automatique) est gardé dans `ecartes` pour la File, jamais
  // comme une décision ; idempotent (fil, message). Jamais en rejeu. Optionnel : un faux stockage de test sans lui n'écrit rien.
  ecarter?(e: { passageId: number; filId: string; messageGmail: string; raison: Ecart }): Promise<void>;
  // Blocages « jamais deux réponses » du fil (store/relance-fil.ts), lus par le passage `fil` seulement ; absent en mode `fil` : refus (fermé par défaut).
  blocagesRelance?(filId: string): Promise<BlocagesRelance>;
  // Migration 0038 : validation humaine en cours du fil (store/validations.ts), jamais en rejeu. Optionnel : un faux stockage sans elle n'en lit aucune.
  validationDuFil?(filId: string): Promise<ValidationLue | null>;
  // Lot L5 (L5-PASSAGE-STOCKE, D-C1, D-C4, D-C8) : conversation du dossier courant du fil (store/dossiers.ts conversationDuFil : attente de la cliente et
  // commande, repos) et réclamations F1, F2, F3 ouvertes par n° (store/db.ts reclamationsOuvertes). Jamais en rejeu. Optionnels : un faux stockage sans
  // eux ne lit ni attente ni réclamation (routeur d'avant).
  conversationDuFil?(filId: string): Promise<EtatStocke['conversation']>;
  // REPRISE-APRES-DEMANDE-1203 : dernière T9 partie dans le fil (store/db.ts derniereDemandeDuFil : identifiants, message décidé, variante). Jamais en rejeu.
  // Optionnel : un faux stockage sans elle ne relit aucune demande (réponse à T9 routée comme avant, fil NOUVEAU).
  derniereDemandeDuFil?(filId: string, message: string): Promise<DemandeDuFil | null>;
  reclamationsOuvertes?(commandes: string[]): Promise<NonNullable<EtatStocke['reclamations']>>;
  // COLIS-IMMOBILE-1223 : tickets Futurlog de chaque commande, ceux de l'équipe compris (store/tickets-commande.ts). Jamais en rejeu. Optionnel : absent, la ligne C reste celle d'avant.
  ticketsDesCommandes?(commandes: string[]): Promise<NonNullable<EtatStocke['ticketsFuturlog']>>;
  // RELANCE-NOUVEAU-FIL-1219 (R11 a) : l'équipe est la dernière autrice d'un autre fil du même demandeur depuis `depuis` (store/db.ts
  // equipeDerniereAilleurs). Lu seulement pour un fil neuf qui cite un message de la boutique, jamais en rejeu. Optionnel : un faux stockage sans lui ne
  // pose rien (routeur d'avant).
  equipeDerniereAilleurs?(hache: string, filId: string, depuis: Date): Promise<boolean>;
  // AUTRES-CONVERSATIONS-1223 : conversations de la même cliente reprises par l'équipe (store/db.ts conversationsReprises), relues pour la rédaction seule.
  conversationsReprises?(hache: string, filId: string, depuis: Date, cite: boolean, limite: number): Promise<string[]>;
  // MODELES-MANQUANTS-1202 (point 2, décision 29) : retours Futurlog relevés (store/logistique.ts retoursDesCommandes, table retours_futurlog), lus pour poser
  // CommandeLue.colisRetourne. Jamais en rejeu (le relevé est celui d'aujourd'hui). Optionnel : un faux stockage sans lui ne pose rien (routeur d'avant).
  retoursDesCommandes?(numeros: readonly string[]): Promise<Map<string, RetourDeCommande[]>>;
  // COLIS-BLOQUE-RUPTURE-1202 (décision 37) : titres des fiches produit de la base de connaissance (store/connaissance.ts titresProduits) et stock d'un produit
  // (store/logistique.ts stockDuProduit), lus pour poser Contexte.stockProduit d'une question de disponibilité. Jamais en rejeu. Optionnels : absents, rien n'est posé.
  titresProduits?(): Promise<{ produitId: number; titre: string }[]>;
  stockDuProduit?(produitId: number): Promise<LigneStockProduit[]>;
  // id de la décision ; écrit l'état du fil, remet ses échecs à 0 et rattache la décision à un dossier (store/dossiers.ts), le tout dans une
  // transaction ; sauf etat null (rejeu : ni état du fil ni dossier)
  enregistrer(d: DecisionEntree, etat: EtatFil | null, rattachement: ContexteRattachement): Promise<number>;
  // Lot IA-2 : rattache un e-mail Futurlog lu (authentifié, n° de ticket unique dans le corps) au dossier de son ticket (store/enquetes.ts).
  // Jamais en rejeu. Optionnel : un faux stockage de test sans lui ne rattache rien.
  // Lot A2 : `ctx` porte le passage et la version de l'exception `mail_futurlog_a_lire` (écrite par le magasin pour tout mail neuf autre que `recue`).
  rattacherMailFuturlog?(m: Extract<MailFuturlog, { type: 'lu' }>, ctx: { passageId: number; versionRouteur: string; compter?: (nom: string) => void }): Promise<IssueRattachement>;
  cibleSuiteFuturlog?(messageGmail: string): Promise<CibleSuiteFuturlog | null>; // SUITE-FUTURLOG-1222 (store/redaction-envoi.ts)
  demandeOuverte?(q: { hache: string; commande: string; filId: string; depuis: Date; limite: number }, maintenant: Date): Promise<DemandeOuverte>; // UNE-REPONSE-PAR-DEMANDE-1229
  ticketsASuivre?(maintenant: Date): Promise<TicketASuivre[]>; // SUITE-PORTAIL-1223 : réponses de Futurlog lues au portail (store/redaction-envoi.ts)
  // Lot A2 : formules et séparateur des e-mails Futurlog réglés (store/enquetes.ts lireReglagesFuturlog), lus au début du passage. Jamais en rejeu.
  // Absent : aucun réglage (tout mail lu est `autre`, donc à lire par l'équipe).
  reglagesFuturlog?(): Promise<ReglagesMailFuturlog>;
  // Lot E1 (store/dernier-auteur.ts) : envois connus du fil (service et application), auteur du dernier message écrit après les décisions (mise à
  // jour seule), et fils d'une liste `in:sent` à relire (au plus `limite`). Jamais en rejeu. Optionnels : un faux stockage sans eux n'écrit rien.
  nosEnvoisDuFil?(filId: string): Promise<{ messageIds: string[]; gmailIds: string[] }>;
  ecrireDernierAuteur?(filId: string, auteur: AuteurMessage, le: Date | null): Promise<void>;
  // Lot E (store/rebonds.ts) : exception `adresse_client_invalide` d'un rebond reçu après notre envoi, une par id de rebond. Jamais en rejeu. Optionnel.
  exceptionRebond?(d: { filId: string; rebond: string; passageId: number; versionRouteur: string }): Promise<'ecrite' | 'deja'>;
  filsARelire?(candidats: readonly FilListe[], limite: number, maintenant: Date): Promise<string[]>;
  // ESCALIER-REDACTION-1222 (store/dernier-auteur.ts filsReprisEnAttente) : fils repris par l'équipe où la cliente attend une réponse. Optionnel.
  filsReprisEnAttente?(limite: number, maintenant: Date, demande?: readonly string[]): Promise<string[]>;
}

// Point d'extension appelé après chaque décision enregistrée ; implémenté pour le mode brouillon par jobs/brouillons.ts.
export interface ContexteDecision {
  passageId: number;
  mode: ModePassage; // mode effectif de la décision : le plus bas du passage et de son flux, brouillon au plus si bloquée (modeEffectif)
  filId: string;
  messageGmail: string;
  decisionId: number;
  rejeu: boolean; // décision d'un rejeu : jamais d'écriture dehors (jobs/actions.ts refuse)
  demandeurHache: string | null; // hacherDemandeur du demandeur ; null : formulaire sans Reply-To, ou fil illisible
  // null : exception décidée sans le routeur (lecture_impossible, formulaire_non_conforme) ou qui remplace sa sortie
  // (doublon_non_authentifie)
  entree: Entree | null;
  sortie: Sortie;
  // DOCUMENTS-IA-1223 : pièces du message décidé, décrites (jamais leur nom) : la validation du service pour F3 y retrouve les pièces lues (`entree.pieces`) par leur rang.
  piecesDecrites?: DescriptionPiece[];
  piecesEnLigneDecrites?: DescriptionPiece[]; // images collées dans le message (demande 882 : la capture du point relais en était une)
  commande: CommandeLue | null; // commande du n° retenu, telle que lue dans le passage
  expeditions: ExpeditionFuturlog[]; // entrées Futurlog du n° retenu dans la relecture du passage
  // Intentions lues par les classifieurs A et B (H13, lot X : préparation réelle d'une fiche d'action, A = B exigé par core/gestes.ts conclureGeste) ;
  // absentes : aucune fiche (jamais une intention supposée).
  intentions?: { A: string | null; B: string | null };
  // REPRISE-APRES-DEMANDE-1203 : décision remplacée par la reprise après T9 en ombre (`suite_envoi` fermé) : jobs/actions.ts prépare gestes, fiches et renvois
  // sur la décision du jour (gesteDeDecision, ficheDeDecision et renvoiDeDecision lisent la route calculée, pas la route du jour) : la reprise ne prépare rien.
  preparationDuJour?: DecisionDuJour;
  // REDACTION-ENVOI-1220 : gabarit de la voie C envoyable, rédigé pendant ce passage réel pour cette exception (ligne `redactions`) ; jobs/actions.ts le
  // planifie (ligne `REDACTION`) au lieu de rien. Absent : l'exception reste à l'équipe.
  redaction?: RedactionRetenue;
  laisseALEquipe?: boolean; // correction de l'équipe « laisser à l'équipe » sur ce cas (AVIS-REEL-1220) : rien ne part sans clic
}
// COMMANDE-CONVERSATION-1223 : `commande` = commande des faits remis au rédacteur (n° retenu par le routeur, sinon écrit dans la conversation et relu).
export interface RedactionRetenue { id: number; commande?: string; ticket?: TicketService } // `ticket` : TICKET-SERVICE-1225, à ouvrir avec la réponse
// REPRISE-APRES-DEMANDE-1203 : la décision du jour qu'une reprise en ombre a remplacée dans la ligne de décision (mesure) ; tout effet en reste tiré.
export interface DecisionDuJour { entree: Entree; sortie: Sortie; intentions: { A: string | null; B: string | null } }

// Arrêt du passage : authentification ou droit refusés par un système, ou erreur fatale d'un classifieur (clé, modèle).
export class ErreurArret extends Error {
  code: string;
  constructor(code: string) {
    super(`arrêt du passage (${code})`);
    this.name = 'ErreurArret';
    this.code = code;
  }
}

export function estArret(e: unknown): boolean {
  return (
    e instanceof ErreurArret || e instanceof ErreurAuthFuturlog || e instanceof ErreurAuthShopify ||
    (e instanceof ErreurGmail && (e.statut === 400 || e.statut === 401 || e.statut === 403))
  );
}

// Erreurs Shopify dues à la donnée et non au système : l'argument vient d'un e-mail client, ou l'historique est trop long.
const estDonneeShopify = (e: unknown): boolean =>
  e instanceof ErreurShopify && !(e instanceof ErreurAuthShopify) && (e.code === 'argument_invalide' || e.code === 'lecture_partielle');

// --- Exécution ---

export interface ParametresPassage {
  boite: string;
  maintenant: Date;
  curseur: string | null; // dernier curseur Gmail réussi (ISO)
  passageId: number;
  passage: NomPassage | null;
  versionRouteur: string;
  etape?: (e: EtapePassage) => Promise<void>; // écran de progression de l'application (0086) ; absent : rien n'est noté
  mode?: ModePassage; // plafond du passage, ombre par défaut
  modesFlux?: Record<string, ModePassage>; // mode_<flux> lus en base (lireModesFlux) ; flux absent : ombre
  rejeu?: number | null; // jours du rejeu (lireRejeu) ; null ou absent : passage ordinaire
  // Rejeu chaîné (lot 3, tranche 1), lus SEULEMENT si `rejeu` n'est pas null : état que le service aurait laissé après le rang précédent du fil (null : rang 1,
  // fil lu comme avant) ; `faitsLus` reçoit, pour chaque décision, si elle a lu un fait modifiable (faitsModifiablesLus). Un passage réel les ignore.
  etatSimule?: EtatSimule | null;
  // S0 (lot suites, 2026-11-23) : n° cités par la cliente AVANT la suite simulée (jobs/ombre-rangs.ts `anterieurs`), rendus comme ses n° connus (R4), ce
  // qu'un passage réel lit en base (numerosDuDemandeur). Lu seulement en rejeu ; absent : aucun.
  numerosConnusRejeu?: string[];
  // REPRISE-EQUIPE-1218 : réponse de l'équipe qui précède la suite simulée (jobs/ombre-rangs.ts `reponseEquipe`), donnée au recours. Lue seulement en rejeu.
  reponseEquipeRejeu?: string;
  faitsLus?: (filId: string, lus: boolean) => void;
  // Moteur de conversation : posé par l'ombre (jobs/ombre-humain.ts : `ombre` vrai, jamais d'envoi) et, lot V4, par main seulement sous `moteur_actif` ET
  // `moteur_envoi` = `envoi` (moteurDuPassage : `ombre` faux, `envoi` vrai). Absent : le routeur rend les sorties d'avant la tranche (Entree.moteurActif absent), aucun appel.
  // `valides` : codes validés (porte H8) ; `ombre` : un code non validé reste admissible (route du jour : exception) ; `envoi` : un choix validé et ouvert reçoit une
  // date d'envoi (jobs/actions.ts le relit avant de le planifier et avant l'envoi) ; `budget` : partagé par l'exécution (plafond, arrêt).
  // `appris` (voie C, lot R5) : fiches des modèles appris actifs, posées par l'ombre seule ; jamais une route du jour (core/moteur.ts).
  moteur?: { valides: ReadonlySet<string>; incomplets?: ReadonlySet<string>; ombre: boolean; envoi?: boolean; budget: BudgetMoteur; ecrireAppel?: (r: ResultatStructure<ChoixMoteur>) => Promise<unknown>; appris?: ParametresDecision['appris'] };
  // Moteur en dernier recours (lot 1, EN OMBRE, core/recours.ts) : posé par l'ombre seule (jobs/ombre-humain.ts), JAMAIS par main (test de source,
  // jobs/passage-recours.test.ts). Absent : Entree.constatRecours n'est pas posé (parité stricte des sorties), aucun appel. Tenté sur une exception
  // après le moteur, un appel d'IA au plus par message ; la route du jour reste `exception`. `ombre` : fil_humain n'exclut pas (rejeu coupé avant l'équipe).
  recours?: { valides: ReadonlySet<string>; ombre: boolean; budget: BudgetRecours; ecrireAppel?: (r: ResultatStructure<SortieRecours>) => Promise<unknown>; motifsSouples?: readonly string[]; appris?: ParametresDecision['appris'] };
  // SUITE-AUTRE-OMBRE-1203 (lecture de l'assistant, à confirmer par Simon) : posé par l'ombre seule (jobs/ombre-humain.ts), JAMAIS par main (test de source,
  // jobs/passage-suite-autre.test.ts). Vrai : une suite `autre` lue par l'IA pour une cause sûre (core/suite.ts CAUSES_AUTRE_LEVEES) porte LectureSuite.leveeOmbre,
  // et le routeur la route comme une nouvelle demande à l'étape reponse_apres_modele, route du jour l'exception. Absent : sorties d'avant, à l'identique.
  suiteAutreOmbre?: true;
  // Corrections de l'équipe (CONSIGNES-OMBRE-1215, core/consignes-equipe.ts), EN OMBRE : posées par l'ombre seule (jobs/ombre-humain.ts), JAMAIS par main
  // (test de source). Appliquées en dernier, avant les signalements, sur la clé de codes du cas (motif, lectures A et B) ; route du jour l'exception.
  // APPRENTISSAGE-FIN-1215 : appliquées sur la clé FINE (avec le contexte du cas) ; `jugements` (toutes les corrections et exemples) donne au recours
  // les jugements de l'équipe sur des cas proches.
  consignes?: { actives: ReadonlyMap<string, ConsigneActive>; valides: ReadonlySet<string>; jugements?: { consignes: readonly ConsigneActive[]; exemples: readonly ExempleGarde[] } };
  // Étiquettes de l'équipe par sujet (ETIQUETTES-1215, core/etiquettes.ts), EN OMBRE : posées par l'ombre seule (jobs/ombre-humain.ts), JAMAIS par main
  // (test de source, core/etiquettes.test.ts). Après les corrections, avant les signalements : « à valider » ou « équipe » rend la demande à l'équipe.
  etiquettes?: ReadonlyMap<string, PositionEtiquette>;
  apresDecision?: (c: ContexteDecision) => Promise<void>;
  // Réponse tirée de la base de connaissance, EN OMBRE (H12 d, conception `connaissance.md` §5.4) : posée par l'ombre seule (jobs/ombre-humain.ts,
  // interrupteur connaissance_ombre_active), JAMAIS par main (test de source, jobs/passage-connaissance.test.ts). Appelée après le moteur, AVANT le recours
  // (préséance base, recours, voie C : Simon, 2026-11-23), avec la sortie du moteur, qu'elle ne modifie jamais (ni route, ni étape) ; son résultat va dans sa
  // propre table. Rend vrai quand la base a proposé une réponse (le recours et la voie C ne sont alors pas tentés). Une panne est comptée, jamais levée.
  // Seule exception (SANTE-1201) : `signaler`, réponse d'une fiche santé de prudence `reaction`, rend la sortie urgente, route du jour l'exception (ni route ni étape).
  connaissance?: (c: { filId: string; sortie: Readonly<Sortie>; entree?: Readonly<Entree>; message: { objet: string; texte: string }; noms: string[] }) => Promise<boolean | 'signaler' | void>;
  // Voie C (2026-11-23, core/redaction.ts), EN OMBRE : posée par l'ombre seule (jobs/ombre-humain.ts, `redaction_ombre_active`), JAMAIS par main (test de
  // source, jobs/ombre-redaction.test.ts). Appelée en dernier (préséance base, recours, voie C), seulement si la base n'a rien proposé, avec copies de la
  // sortie d'AVANT le recours, de celle d'APRÈS (`apres` : la voie C juge elle-même la décision du recours, core/redaction.ts preparerRedaction) et de
  // l'entrée, qu'elle ne modifie jamais ; son résultat va dans ses propres tables (redactions, modeles_appris). Une panne est comptée, jamais levée.
  redaction?: (c: { filId: string; sortie: Readonly<Sortie>; apres: Readonly<Sortie>; entree: Readonly<Entree>; message: { objet: string; texte: string }; noms: string[] }) => Promise<void>;
  // REDACTION-ENVOI-1220 (Brow.X, 2026-12-20 : « en fall back avec escalation ») : voie C du passage RÉEL, posée par main seulement sous
  // `redaction_envoi` = `envoi` (redactionEnvoiDuPassage ; jamais en rejeu ni en campagne, jamais avec `redaction`). Tentée au même point que la voie C de
  // l'ombre, sur une exception que ni la base ni le recours n'ont traitée ; rend l'id de la ligne `redactions` si le gabarit est envoyable
  // (core/redaction.ts redactionEnvoyable), sinon null. Une panne est comptée, jamais levée ; la décision reste l'exception dans tous les cas.
  // ESCALIER-REDACTION-1222 : `echanges` posé, fil repris par l'équipe où la cliente attend une réponse (messages d'avant, en mémoire seulement).
  redactionEnvoi?: (c: { filId: string; rang: number; sortie: Readonly<Sortie>; apres: Readonly<Sortie>; entree: Readonly<Entree>; message: { objet: string; texte: string }; noms: string[]; compter: (cle: string) => void; commandeSeule?: CommandeSeule | 'ailleurs'; commandePiece?: string; suiviReconnu?: boolean; echanges?: string; numerosAvant?: string[]; filsRelus?: string[]; memeDemande?: MemeDemande }) => Promise<RedactionRetenue | null>;
  // DOCUMENTS-IA-1223 : attestation demandée, revenue incomplète (core/documents-ia.ts complementADemander) : dépose la nouvelle demande à texte fixe, une par
  // conversation (store/complement-document.ts) ; null : déjà faite, l'équipe reprend. Mêmes conditions que `redactionEnvoi`.
  complementDocument?: (c: { filId: string; faits: string[] }) => Promise<number | null>;
  // SUITE-FUTURLOG-1222 (Brow.X, 2026-12-22) : suite à la cliente après une réponse de Futurlog au ticket de son dossier, sous les mêmes conditions que
  // `redactionEnvoi` (passage réel, `redaction_envoi` = `envoi`) : rédaction (voie C, échanges du fil + réponse du logisticien), contrôle, juge, puis
  // planification de la ligne `REDACTION:<id>` (jobs/actions.ts l'envoie comme toute rédaction). Gardes du fil vérifiées avant par le passage.
  transmettrePreuves?: (o: OutilsPreuves, maintenant: Date) => Promise<void>; // PREUVES-FUTURLOG-1225 : passage réel, messages à Futurlog ouverts
  suiteFuturlog?: (c: { cible: CibleSuiteFuturlog; messageGmail: string; message: { objet: string; texte: string }; echanges: string; noms: string[]; compter: (cle: string) => void;
    ecritDepuis?: () => Promise<string | null> }) => Promise<void>; // relu juste avant de planifier : l'équipe ou la cliente a pu écrire pendant la rédaction
  // Fils qui ont un envoi manuel en attente (lot L6, store/envois-manuels.ts), lus APRÈS le traitement des envois manuels du passage : le routeur
  // ne les décide pas dans ce passage (jamais deux réponses), et le curseur ne dépasse pas leur dernier message (un fil dont la ligne est ensuite
  // annulée est relu au passage suivant, jamais perdu). Absent ou vide : aucun fil sauté (toujours absent en rejeu). Lot L7a : la valeur est le statut
  // de la ligne ; une ligne `ambigu` (peut-être partie) bloque aussi, compte `message_manuel_incertain` (filsBloques).
  filsManuels?: ReadonlyMap<string, StatutEnvoiManuel>;
  // Mode `fil` (lot L7a) : ce seul fil, sans liste ni lecture incrémentale, décidé de nouveau (deja_decide ignoré) sous une version `+fil:<passageId>`.
  fil?: string | null;
  // Mode `campagne` (lot L9) : les cibles d'une campagne `relance`, chacune par le chemin de `fil` ; le bilan porte l'issue de chaque cible.
  fils?: readonly string[] | null;
  plafond?: number;
  concurrence?: number;
  journal?: (ligne: string) => void;
  // Lot IA-2 : enquête des dossiers en exception (core/enquete.ts, executerEnquetes), jamais en rejeu ni dans les modes `fil` et `campagne`.
  // executerPassage ne l'appelle pas : il la prépare (BilanExecution.enquete) et main la lance APRÈS les envois dus (enqueterApresEnvois), pour
  // qu'un appel lent à Claude ne retarde aucun envoi. Ses comptes rejoignent ceux du passage ; son échec ne fait jamais échouer le passage.
  // Lot IA-5 : `noms` = prénom et nom réels connus pour un fil lu dans ce passage (nom d'affichage, prénoms Shopify, formules du texte), en
  // mémoire seulement, pour le filtre du proposeur (core/proposition.ts) ; jamais stockés ni envoyés au modèle.
  enquetes?: (outils: OutilsDuPassage) => Promise<Record<string, number>>;
  // Relevé des tickets au portail MyFuturLog (jobs/portail-futurlog.ts releverPortail, actif par défaut, sans appel sans identifiants) : appelé après les lectures Futurlog, avant les
  // décisions, jamais en rejeu ni pour un fil ou une campagne ; ses comptes rejoignent ceux du passage ; il ne lève jamais.
  portail?: () => Promise<Record<string, number>>;
  // Sous-catégorie de « Autre » (vue seulement, core/sous-categorie.ts) : les décisions du passage sans intention de SAV (fil repris par l'équipe,
  // hors périmètre, autre SAV) avec le texte lu dans ce passage, en mémoire seulement. Comme `enquetes` : préparée par executerPassage, lancée par
  // main APRÈS les envois dus (BilanExecution.sousCategories), jamais en rejeu ni en mode `fil` ou `campagne` ; ses comptes rejoignent ceux du
  // passage et son échec ne le fait jamais échouer.
  sousCategories?: (candidats: CandidatSousCategorie[]) => Promise<Record<string, number>>;
  // Lecture des pièces jointes par l'IA (Réglages, `lecture_pieces_active`, lu une fois par passage par main) : absente, coupée (routeur d'avant).
  // Ouverte : une pièce que le flux demande est lue SOUS le verrou, dans la boucle de décision (la lecture change la décision : écart assumé à
  // proposerApresVerrou), puis le fil est routé de nouveau. `ecrireAppel` : une ligne appels_ia par appel (usage `pieces`), jamais levé.
  // `cache` et `budget` : ombre, partagés par toutes les simulations d'une exécution (codes par pièce ; plafonds et arrêt sur erreur fatale par
  // exécution, jamais par simulation). Absent : un budget neuf par passage.
  // `plafond`, `budgetMs` (PIECES-RECOURS-OUVERTES) : plafond d'appels du budget et durée depuis son premier appel ; absents : PIECES_MAX_PAR_PASSAGE et
  // BUDGET_PASSAGE_MS (core/lecture-pieces.ts), ceux de main. L'ombre pose les siens (jobs/ombre-humain.ts), son budget valant pour toute l'exécution.
  lecturePieces?: { active: boolean; ecrireAppel?: (a: AppelPiece) => Promise<boolean>; cache?: Map<string, CodesPiece>; avis?: DepsPieces['avis']; budget?: BudgetPieces; plafond?: number; budgetMs?: number };
  // Lot L5 (L5-PASSAGE-STOCKE) : réglages `reponse_reclamation_en_cours` et `cloture_sur_remerciement` (core/gestes-positions.ts), lus une fois par passage
  // par main, transmis au routeur (route du jour de T66 et de la clôture sur remerciement). Absents : coupés (routeur d'avant).
  reglagesReponses?: { reponseReclamation: boolean; clotureFormule: boolean };
  // Lot R10b (`manque_prouve_par_lignes`, lu une fois par passage par main, il entre dans l'empreinte) : vrai, une ligne commandée absente des colis de
  // Futurlog vaut erreur de préparation (jobs/entree.ts commandeLue). Absent : fermé (l'article reçu reste égal à la ligne commandée, routeur d'avant).
  manqueParLignes?: boolean;
  // Lot V2 (`renvoi_sur_manque_lignes` avec `geste_renvoi` non coupé, store/modeles.ts renvoiSurManqueOuvert, lu une fois par passage par main, il entre dans
  // l'empreinte) : vrai, un manque prouvé par les lignes mène au renvoi puis à T64 (core/route.ts, Contexte.renvoiSurManque). Absent : fermé, T4 comme avant.
  renvoiSurManque?: boolean;
  // Lot V4 (`brouillons_ouverts`, store/modeles.ts brouillonsOuverts, lu une fois par passage par main, il entre dans l'empreinte) : codes de T19 à T22 ouverts
  // (Contexte.brouillonsOuverts, core/route.ts). Absent : tous fermés.
  brouillonsOuverts?: readonly string[];
  // Flux manquants et parcours autonomes (Simon, 2026-11-22) : flux coupés, suite sans validation, valeurs renseignées (ParametresEntree.parcours), lus une fois par
  // passage par main (store/modeles.ts lireReglagesDuRouteur), dans l'empreinte. Absent : contexte d'avant.
  parcours?: ParametresEntree['parcours'];
}
// Les réglages de décision lus (store/modeles.ts lireReglagesDuRouteur) rendus en paramètres de executerPassage : UNE définition pour main et pour l'ombre (R10B-OMBRE-REGLAGE),
// pour que l'ombre route comme le passage. `moteurEnvoi` n'y figure pas : il règle le moteur propre à chacun (moteurDuPassage ici, `ombre` vrai sans date pour l'ombre).
export function parametresDesReglages(r: ReglagesRouteur): Pick<ParametresPassage, 'reglagesReponses' | 'manqueParLignes' | 'renvoiSurManque' | 'brouillonsOuverts' | 'parcours'> {
  return {
    reglagesReponses: r.reglagesReponses, manqueParLignes: r.manqueParLignes, renvoiSurManque: r.renvoiSurManque, brouillonsOuverts: r.brouillonsOuverts,
    parcours: { fluxCoupes: r.fluxCoupes ?? [], suitePiecesSansValidation: r.suitePiecesSansValidation === true, valeursRenseignees: r.valeursRenseignees ?? {}, ...((r.leveesMoteur ?? []).length > 0 ? { leveesMoteur: r.leveesMoteur } : {}), ...(r.retourCoupe === true ? { retourCoupe: true } : {}), ...(r.suite ? { suite: r.suite } : {}) },
  };
}
// Lot V4 : moteur du passage réel. Lu une fois par passage par main : `moteurEnvoi` = `moteur_actif` oui ET `moteur_envoi` `envoi` (store/modeles.ts moteurEnvoiOuvert).
// Fermé : aucun moteur (routeur d'avant, aucun appel). Ouvert : l'IA choisit parmi les modèles validés (`ombre` faux), le choix reçoit une date d'envoi (`envoi` vrai).
// Le plafond mensuel atteint laisse le moteur ouvert mais sans appel (budget `plafondMensuelAtteint`, compté `moteur_plafond_routage`) : le routeur d'avant décide.
export function moteurDuPassage(
  r: { moteurEnvoi: boolean; valides: ReadonlySet<string>; incomplets?: ReadonlySet<string>; plafondMensuelAtteint: boolean; appelsJour?: number },
  ecrireAppel?: (x: ResultatStructure<ChoixMoteur>) => Promise<unknown>,
  budget: BudgetMoteur = budgetMoteurNeuf(r.plafondMensuelAtteint, r.appelsJour),
): ParametresPassage['moteur'] | undefined {
  if (!r.moteurEnvoi) return undefined;
  return { valides: r.valides, ...(r.incomplets ? { incomplets: r.incomplets } : {}), ombre: false, envoi: true, budget, ...(ecrireAppel ? { ecrireAppel } : {}) };
}
export type OutilsDuPassage = Omit<OutilsEnquete, 'client'> & { noms: (filId: string) => string[] };

export interface BilanExecution {
  reussi: boolean; // aucun fil en échec ni reporté : le curseur peut avancer
  curseur: string;
  comptes: Record<string, number>;
  issues?: Map<string, string>; // mode `campagne` seulement : issue de chaque cible (compte d'un fil ignoré, `decide_<route>` ; aucune sur un échec de lecture passager)
  enquete?: () => Promise<Record<string, number>>; // lot IA-2 : enquête préparée, lancée par enqueterApresEnvois après les envois
  sousCategories?: () => Promise<Record<string, number>>; // sous-catégories de « Autre » préparées, lancées par classerApresEnvois
}

// Lot suites : ce que la préparation a lu de la suite, reposé au routage final.
function parcoursSansSuite(p: NonNullable<ParametresEntree['parcours']>): NonNullable<ParametresEntree['parcours']> {
  const { suite: _retire, ...reste } = p;
  return reste;
}
// REPRISE-APRES-DEMANDE-1203 : la demande T9 relue à la préparation suit l'étape suite jusqu'au routage final (construireEntree ne la lit que sous elle).
function suiteDeBase(b: Pick<ParametresEntree, 'lectureSuite' | 'parcours' | 'demande'>): { lectureSuite?: LectureSuite; sansSuite?: true; demande?: ParametresEntree['demande'] } {
  const demande = b.demande === undefined ? {} : { demande: b.demande };
  if (b.lectureSuite !== undefined) return { lectureSuite: b.lectureSuite, ...demande };
  return b.parcours !== undefined && b.parcours.suite === undefined ? { sansSuite: true } : demande;
}
type Prepare =
  | { type: 'ignore'; compte: string; dejaCompte?: boolean } // dejaCompte : compte déjà posé (pieces_reportees, par la lecture des pièces)
  | { type: 'echec'; id: string; f: FilAnalyse | null }
  | { type: 'decide'; f: FilAnalyse; sortie: Sortie; entree: Entree | null; A?: SortieClassifieur | null; B?: SortieClassifieur | null; tokens?: { entree: number; sortie: number } }
  | {
      type: 'classe'; f: FilAnalyse; rang: number; A: SortieClassifieur | null; B: SortieClassifieur | null;
      tokens: { entree: number; sortie: number }; lectures: Lectures; connus: string[]; stocke: EtatStocke;
      pieces?: LecturePieces; // pièce non demandée lue sans veto (G4) : codes reposés sur l'entrée du routage avec doublons, jamais relus
      lectureSuite?: LectureSuite; // lot suites : type lu une fois à la préparation, reposé au routage final (jamais un second appel)
      sansSuite?: true; // lot suites : la lecture a échoué ou manque, le fil est routé sans l'étape suite jusqu'au bout
      demande?: ParametresEntree['demande']; // REPRISE-APRES-DEMANDE-1203 : demande T9 relue à la préparation, reposée au routage final
      repriseOmbre?: DemandeLue; // REPRISE-APRES-DEMANDE-1203 : demande T9 relue, `suite_envoi` fermé : jouée au routage final si la route du jour est l'exception
      seule?: CommandeLue; // RENVOI-PROPOSE-1219 : seule commande de l'expéditrice (rejeu), reposée sur l'entrée du routage final (commandeSeuleDuClient)
    };

interface Lectures {
  commandes: Record<string, CommandeLue>;
  autres: AutreCommande[];
  historique: CommandeShopify[];
  autresLues: boolean;
  cites: string[];
}

// Fils bloqués par une ligne manuelle (requeteFilsManuelsEnAttente) : une ligne en attente l'emporte sur une ligne `ambigu` pour nommer le compte.
export function filsBloques(lignes: readonly { filId: string; statut: StatutEnvoiManuel }[]): Map<string, StatutEnvoiManuel> {
  const m = new Map<string, StatutEnvoiManuel>();
  for (const l of lignes) if (!m.has(l.filId) || m.get(l.filId) === 'ambigu') m.set(l.filId, l.statut);
  return m;
}

// Version des décisions du passage `fil` : une décision de plus pour le même message (unicité message et version), datée par son passage.
export const versionRelance = (version: string, passageId: number): string => `${version}+fil:${passageId}`;

const entrants = (u: UsageClassifieur): number => u.inputTokens + u.cacheCreationTokens + u.cacheReadTokens;

// Second fil rattaché à l'envoi `planifie` d'un autre fil (R4, Simon, 2026-11-11) : il rejoint le dossier de ce fil, comme l'élu d'un doublon
// du même passage (la clé (demandeur, commande) ne le trouverait pas sans n°). Même filtre que le routeur (core/route.ts) : moins de 7 jours,
// `planifie`, même intention que ce fil, jamais une T9. La plus ancienne ligne retenue fait foi.
export function filDeLaLignePlanifiee(sortie: Sortie, entree: Entree | null): string | null {
  if (sortie.regle !== REGLE_DOUBLON_PLANIFIE || entree === null) return null;
  const intention = entree.A?.intention ?? null;
  const lignes = entree.historiqueEnvois.filter(
    (h) => h.ilYaJours < 7 && h.planifie === true && h.filId !== undefined && h.modele !== 'T9' && h.intention === intention,
  );
  return lignes.sort((a, b) => b.ilYaJours - a.ilYaJours)[0]?.filId ?? null;
}

// Ordre de lecture des fils : Gmail les liste du plus récent au plus ancien ; au-delà du plafond, les plus anciens passent
// d'abord et le curseur s'arrête au dernier message lu, pour que le passage suivant reprenne les autres.
export function choisirFils(ids: string[], plafond: number): { retenus: string[]; plafondAtteint: boolean } {
  return ids.length > plafond ? { retenus: ids.slice(-plafond), plafondAtteint: true } : { retenus: ids, plafondAtteint: false };
}

export async function executerPassage(sources: Sources, stockage: Stockage, p: ParametresPassage): Promise<BilanExecution> {
  const { maintenant } = p;
  const fenetre = new Date(maintenant.getTime() - FENETRE_JOURS * JOUR_MS); // 60 jours : R4, R6, R11 f, R14 a
  const journal = p.journal ?? console.log;
  const comptes: Record<string, number> = {};
  const compter = (cle: string, n = 1): void => {
    comptes[cle] = (comptes[cle] ?? 0) + n;
  };
  const compterJetons = (nom: 'A' | 'B' | 'suite', u: UsageClassifieur): void => {
    for (const [nature, n] of [['entree', u.inputTokens], ['cache_ecriture', u.cacheCreationTokens], ['cache_lecture', u.cacheReadTokens], ['sortie', u.outputTokens]] as const) {
      if (n > 0) compter(`jetons_${nom}_${nature}`, n);
    }
  };
  // Lot suites (S2, 2026-11-23) : `suite_a_classer` (motif interne du routeur, jamais une décision) demande le type de la suite au classifieur de suite,
  // une fois par fil ; la sortie vérifiée (core/suite.ts suiteDeLIa) est posée sur l'entrée (lectureSuite) et le fil est routé de nouveau. Sans
  // classifieur, ou sur un échec définitif : le fil est routé sans l'étape suite (sorties d'avant à l'identique, aucune lecture supposée). Panne
  // passagère : 'reporte' (relu au passage suivant). Erreur fatale : arrêt du passage, comme A et B.
  async function routerAvecSuite(entree: Entree, sortie: Sortie, f: FilAnalyse, routerFn: (e: Entree) => Sortie): Promise<{ entree: Entree; sortie: Sortie } | 'reporte'> {
    const derrierePiece = suiteDerrierePiece(sortie);
    if (sortie.motif !== 'suite_a_classer' && !derrierePiece) return { entree, sortie };
    // SUITE-PIECE-OMBRE-1215 : derrière une pièce, un échec ou une suite restée à classer rend la sortie d'avant (contexte intact), jamais sansSuite.
    const sansSuite = derrierePiece ? (): { entree: Entree; sortie: Sortie } => ({ entree, sortie }) : (): { entree: Entree; sortie: Sortie } => {
      const { suite: _retire, ...contexte } = entree.contexte;
      const e2: Entree = { ...entree, contexte };
      return { entree: e2, sortie: routerFn(e2) };
    };
    if (sources.classifierSuite === undefined) {
      compter('suite_sans_classifieur');
      return sansSuite();
    }
    const texte = stripQuoted(entree.messages.map((m) => m.texte).join('\n'));
    const etat = entree.fil.etat;
    const attendu: EntreeSuite['contexte']['attendu'] = etat.includes('NUMERO') ? 'numero' : etat.includes('PIECE') ? 'pieces' : etat.includes('PRECISION') ? 'precision'
      : entree.fil.modeleDejaEnvoye !== null ? 'reponse' : 'aucun';
    const r = await sources.classifierSuite({ objet: objetClassifieur(f), texte, contexte: { dernierModele: entree.fil.modeleDejaEnvoye, attendu } });
    compter('appels_classifieur_suite');
    compterJetons('suite', r.usage);
    if (!r.ok) {
      if (r.erreur.fatale) throw new ErreurArret(`classifieur_suite_${r.erreur.motif}`);
      if (r.erreur.transitoire) return 'reporte';
      compter(`echec_classifieur_suite_${r.erreur.motif}`);
      return sansSuite();
    }
    // SUITE-AUTRE-OMBRE-1203 : la cause d'un `autre` est portée (mesure) et comptée ; la levée n'est marquée que par l'ombre (p.suiteAutreOmbre, jamais main).
    const lue = lectureDeSuite(r.sortie, texte);
    const lectureSuite: LectureSuite = {
      type: lue.type, source: 'ia', ...(lue.cause === null ? {} : { cause: lue.cause }),
      ...(p.suiteAutreOmbre === true && causeLevee(lue.cause) ? { leveeOmbre: true as const } : {}),
    };
    compter(`suite_lue_${lectureSuite.type}`);
    if (lue.cause !== null) compter(`suite_autre_${lue.cause}`);
    // POURQUOI-1216 : ce que l'IA a lu derrière un `autre` (type et confiance, codes fermés du schéma) : dit quelle garde lever, sans texte client.
    if (lue.cause !== null) compter(`suite_ia_${r.sortie.type}_${r.sortie.confiance}`);
    const e2: Entree = { ...entree, lectureSuite };
    const s2 = routerFn(e2);
    return s2.motif === 'suite_a_classer' || suiteDerrierePiece(s2) ? sansSuite() : { entree: e2, sortie: s2 };
  }
  // SUITE-PIECE-OMBRE-1215 (ombre seule, sous p.suiteAutreOmbre que main ne pose jamais) : une suite arrivée avec une pièce non demandée sortait en
  // piece_jointe_inattendue (ou pieces_a_lire) avec le texte resté `suite_a_classer` : le classifieur de suite n'était jamais appelé (121 cas en
  // 30 jours, ombre du 2026-12-15). Ici la suite est lue comme toute suite, puis le fil est routé de nouveau ; la garde de la pièce reste entière.
  function suiteDerrierePiece(s: Sortie): boolean {
    return p.suiteAutreOmbre === true && (s.motif === 'piece_jointe_inattendue' || s.motif === 'pieces_a_lire') && s.diagnostic.texteInattendu?.motif === 'suite_a_classer';
  }
  // Rejeu : version distincte (un passage ordinaire du même message ne la remplace pas), ni état du fil, ni échecs, ni R4 ni
  // R11 f, ni envois ni tickets lus en base (SANS_ETAT_STOCKE) ; Futurlog, Shopify et maintenant restent ceux d'aujourd'hui
  // (docs/architecture.md §12).
  const rejeu = p.rejeu ?? null;
  // Modes `fil` et `campagne` : jamais avec un rejeu (main le refuse ; ici, fermé par défaut). `cibles` : les seuls fils lus, sans liste.
  const campagne = rejeu === null && p.fils != null;
  const cibles: readonly string[] | null = rejeu !== null ? null : p.fils ?? (p.fil != null ? [p.fil] : null);
  const redactionsRetenues = new Map<string, RedactionRetenue>(); // REDACTION-ENVOI-1220 : fil -> ligne `redactions` envoyable, lue par decider
  const laisses = new Set<string>(); // conversations d'un cas que l'équipe a demandé de lui laisser
  const issues = new Map<string, string>();
  const versionRouteur = rejeu !== null ? `${p.versionRouteur}${SUFFIXE_REJEU}` : cibles !== null ? versionRelance(p.versionRouteur, p.passageId) : p.versionRouteur;
  if (rejeu !== null) {
    compter('rejeu');
    compter('jours', rejeu);
  }
  if (cibles !== null) compter(campagne ? 'campagne_seulement' : 'fil_seulement');
  // Lot IA-2 : e-mails Futurlog vus à la lecture des fils (avant toute analyse : un e-mail Zendesk marqué réponse automatique est écarté
  // par analyserFil), rattachés après les décisions. Jamais en rejeu. Le fil lui-même suit son chemin habituel (exclusion, jamais de réponse).
  const mailsFuturlog = new Map<string, MailFuturlog>();
  // SUITE-FUTURLOG-1222 : texte des e-mails Futurlog lus, en mémoire pour la suite à la cliente (jamais gardé), et lecture du fil sans cette capture.
  const textesFuturlog = new Map<string, string>();
  let lireFilBrut = sources.lireFil;
  if (rejeu === null) {
    // Lot A2 : réglages lus une fois, avant toute lecture de fil. Illisibles (ou en échec) : compté, et lecture sans réglage (tout mail va à l'équipe).
    let reglagesMails: ReglagesMailFuturlog = SANS_REGLAGE;
    if (stockage.reglagesFuturlog) {
      try {
        reglagesMails = await stockage.reglagesFuturlog();
      } catch {
        compter('reglages_futurlog_illisibles');
      }
    }
    const lireOrigine = sources.lireFil;
    lireFilBrut = lireOrigine;
    sources = {
      ...sources,
      async lireFil(id: string) {
        const lu = await lireOrigine(id);
        for (const m of lu.messages) {
          const x = lireMailFuturlog(m, reglagesMails);
          if (x !== null) mailsFuturlog.set(m.id, x);
          if (x?.type === 'lu') textesFuturlog.set(m.id, texteDuLogisticien(m.texte, reglagesMails.separateur));
        }
        return lu;
      },
    };
  }

  // Futurlog relu sur la fenêtre des autres commandes (60 jours) : contient toute commande citée de moins de 60 jours (R14 a).
  // Chaque commande lue est observée, pour dater les changements d'état (immobilité, colisage) d'un passage à l'autre.
  await p.etape?.('colis');
  const expeditions = await sources.lireExpeditions(fenetre);
  const index = indexerParNumero(expeditions);
  const suivie = clesSuivies(index); // RENVOI-SUIVI-1223 : la commande, ou son dernier renvoi
  const entrees = entreesSuivies(index); // … et ce que Futurlog en dit
  const erreurs = sources.lireErreursCommandes ? await sources.lireErreursCommandes() : null;
  const vues = [...index].map(([n, liste]) => vueDeExpeditions(n, liste)).filter((v): v is VueColis => v !== null);
  const observations = await stockage.observer(vues, maintenant);
  compter('commandes_futurlog', index.size);
  // État gardé pour l'application, à partir de la même lecture (aucun appel de plus). Un échec ne fait pas échouer le passage : compté
  // seulement (l'application montre alors l'état du passage précédent, daté). Le rejeu n'écrit rien.
  if (rejeu === null && stockage.garderEtatsFuturlog) {
    try {
      await stockage.garderEtatsFuturlog(lignesEtatsFuturlog(index, maintenant));
    } catch {
      compter('etats_futurlog_en_echec');
    }
  }
  // Relevé du portail MyFuturLog : après les lectures Futurlog, avant les décisions (le routeur et la porte de T66 lisent son signal « Futurlog a
  // répondu », store/db.ts mailDepuis). Jamais en rejeu, ni pour un fil ou une campagne. Une panne est comptée par le relevé, jamais levée.
  // COLIS-IMMOBILE-1223 : pour un seul fil (« Actualiser »), les derniers tickets seulement (BORNES_PORTAIL_FIL) : le routeur doit savoir si l'équipe vient d'en ouvrir un.
  if (rejeu === null && (cibles === null || (p.fil ?? null) !== null) && p.portail) for (const [cle, n] of Object.entries(await p.portail())) compter(cle, n);

  const depuis = rejeu !== null ? new Date(maintenant.getTime() - rejeu * JOUR_MS)
    : p.curseur !== null ? new Date(new Date(p.curseur).getTime() - RECOUVREMENT_MS) : deuxJoursOuvresAvant(maintenant);
  await p.etape?.('emails');
  // SPAM-REMONTE-1223 : avant la liste, les e-mails de clientes tombés dans le Spam en sont sortis et lus par CE passage (hors curseur : reçus avant lui).
  // Jamais en rejeu, ni pour un fil ou une campagne. En ombre, comptés seulement. Ne lève jamais.
  const spam = rejeu === null && cibles === null && sources.spam && stockage.spam
    ? await remonterSpam({
      gmail: sources.spam, depot: stockage.spam, boite: p.boite, maintenant, ombre: (p.mode ?? 'ombre') === 'ombre', compter,
      commandesDuClient: (email) => sources.commandesDuClient(email, maintenant), commandeParNom: (n) => sources.commandeParNom(n),
    })
    : null;
  // Modes `fil` et `campagne` : aucune liste ; seuls les fils cibles sont lus.
  const listes = cibles !== null ? [] : await sources.listerFils(`in:inbox after:${Math.floor(depuis.getTime() / 1000)}`);
  const lusHistoryIds = new Map<string, string | null>(); // celui de la lecture complète : le seul qui est gardé
  // Lecture incrémentale (Simon, 2026-11-11) : un fil dont le historyId de la liste est celui gardé à sa dernière lecture complète, et déjà décidé
  // (un dernier message gardé), n'a pas changé : il n'est pas relu et ne compte pas dans le plafond (le curseur ne s'arrêterait jamais
  // sur lui). Tout autre cas est lu comme avant : historyId absent ou différent (nouveau message, réponse de l'équipe, notre envoi),
  // fil jamais décidé, échec ou plafond (aucun état écrit). Une erreur de lecture de l'état ne fait pas échouer le passage : le fil est lu.
  // Le rejeu ne lit ni n'écrit l'état.
  let ids = cibles !== null ? [...cibles] : listes.map((l) => l.id);
  if (rejeu === null && cibles === null) {
    const aLire: string[] = [];
    for (const l of listes) {
      let garde: EtatDuFil | null = null;
      if (l.historyId !== null) {
        try {
          garde = await stockage.etatDuFil(l.id);
        } catch {
          garde = null; // état illisible : le fil est lu, le passage continue
        }
      }
      if (l.historyId !== null && garde !== null && garde.historyId != null && garde.historyId === l.historyId && garde.dernierMessage !== null) compter('deja_decide_sans_lecture');
      else aLire.push(l.id);
    }
    ids = aLire;
  }
  const plafond = p.plafond ?? PLAFOND_FILS;
  const { retenus, plafondAtteint } = choisirFils(ids, plafond);
  compter('fils_listes', listes.length);
  compter('fils_retenus', retenus.length);
  if (plafondAtteint) compter('plafond_atteint');
  const remontes = new Set((spam?.aLire ?? []).filter((id) => !retenus.includes(id))); // comme les relus : ne déplacent jamais le curseur
  // Lot E1 : une réponse tapée dans Gmail ne crée qu'un message SENT (sans INBOX) ; la liste ci-dessus ne revoit pas ce fil quand le message de la
  // cliente est plus ancien que `depuis` ou que l'équipe a archivé le fil. Seconde liste `in:sent` sur RELECTURE_JOURS (pas depuis le curseur :
  // un fil laissé au-delà du budget reste listé), puis relecture d'au plus RELECTURE_MAX fils connus d'une demande ouverte dont le historyId a
  // changé, dans le plafond du passage. Ces fils passent par le chemin ordinaire (deja_decide : HUMAIN et historyId gardés) ; ils ne déplacent
  // jamais le curseur (ni dernierLu ni plusAncienManuel) et leur lecture en échec n'est qu'un compte. Un échec de cette liste est compté, sans
  // faire échouer le passage. Jamais en rejeu ni dans les modes `fil` et `campagne`.
  const relus = new Set<string>();
  const budget = Math.min(RELECTURE_MAX, plafond - retenus.length - remontes.size);
  if (rejeu === null && cibles === null && stockage.filsARelire && budget > 0) {
    try {
      const listes2 = await sources.listerFils(`in:sent after:${Math.floor((maintenant.getTime() - RELECTURE_JOURS * JOUR_MS) / 1000)}`);
      const dejaListes = new Set([...listes.map((l) => l.id), ...remontes]);
      compter('fils_listes_envoyes', listes2.length);
      for (const id of await stockage.filsARelire(listes2.filter((l) => !dejaListes.has(l.id)), budget, maintenant)) relus.add(id);
    } catch (e) {
      if (estArret(e)) throw e;
      compter('relecture_en_echec');
    }
    if (relus.size > 0) compter('relecture_reponse_equipe', relus.size);
  }
  // ESCALIER-REDACTION-1222 (Brow.X, 2026-12-22) : dossiers où l'équipe est intervenue et où la cliente attend encore une réponse, relus à chaque passage
  // réel quand la rédaction peut partir seule (redactionEnvoi) ; décidés de nouveau (deja_decide ignoré) sous la version `…+reprise`, une fois par
  // message de la cliente. Ils ne déplacent jamais le curseur ; leur lecture en échec n'est qu'un compte.
  const reprises = new Set<string>();
  const filSeul = cibles !== null && !campagne;
  if (rejeu === null && filSeul && p.redactionEnvoi !== undefined && stockage.filsReprisEnAttente) {
    // ACTUALISER-TRAITE-1223 : « Actualiser » sur une conversation où la cliente attend : même reprise que le passage ordinaire, pour elle seule.
    for (const id of await stockage.filsReprisEnAttente(cibles!.length, maintenant, cibles!)) reprises.add(id);
  }
  if (rejeu === null && cibles === null && p.redactionEnvoi !== undefined && stockage.filsReprisEnAttente) {
    try {
      const deja = new Set([...retenus, ...relus, ...remontes]);
      for (const id of await stockage.filsReprisEnAttente(Math.min(REPRISE_MAX, Math.max(0, plafond - retenus.length - relus.size)), maintenant)) if (!deja.has(id)) reprises.add(id);
    } catch (e) {
      if (estArret(e)) throw e;
      compter('reprise_liste_en_echec');
    }
    if (reprises.size > 0) compter('reprise_fils_relus', reprises.size);
  }
  // Échanges d'avant d'un fil repris par l'équipe (ESCALIER-REDACTION-1222), en mémoire seulement, remis à la rédaction.
  const numerosReprise = new Map<string, string[]>(); // COMMANDE-CONVERSATION-1223 : n° de commande écrits plus haut dans ces fils
  const numerosDuFil = new Map<string, string[]>(); // RATTACHEMENT-CONVERSATION-1223 : n° écrits dans tout le fil repris par l'équipe, nos messages compris
  const echangesReprise = new Map<string, string>();
  const filsRelus = new Map<string, string[]>(); // AUTRES-CONVERSATIONS-1223 : conversations d'où viennent les échanges, quand ce n'est pas celle du message
  const ouvertesParNous = new Set<string>(); // HORS-SAV-1223 : conversations dont le premier message est de notre boîte
  const decidesEnReprise = new Set<string>();
  const aPreparer = [...new Set([...remontes, ...retenus, ...relus, ...reprises])];
  let dernierLu = 0;
  let plusAncienManuel = Infinity; // dernier message du plus ancien fil sauté pour un envoi manuel en attente : le curseur s'arrête avant

  // Historique Shopify du demandeur lu une fois par fil ; les n° ajoutés par A et B ne relisent que leurs commandes.
  async function lire(f: FilAnalyse, numeros: string[], deja: Lectures | null): Promise<Lectures> {
    let historique = deja?.historique ?? [];
    let autresLues = deja?.autresLues ?? false;
    if (deja === null && f.demandeur !== '') {
      try {
        historique = await sources.commandesDuClient(f.demandeur, maintenant);
        autresLues = true;
      } catch (e) {
        if (!estDonneeShopify(e)) throw e;
      }
    }
    const commandes: Lectures['commandes'] = { ...deja?.commandes };
    for (const numero of numeros) {
      let s: CommandeShopify | null = null;
      try {
        s = await sources.commandeParNom(numero);
      } catch (e) {
        if (!estDonneeShopify(e)) throw e;
      }
      if (s === null) continue; // introuvable : le routeur sort en exception numero_introuvable s'il retient ce n°
      const casEnregistre = rejeu === null && await stockage.autreCasSurCommande(f.filId, numero, fenetre);
      commandes[numero] = commandeLue({
        numero, shopify: s, expeditions: entrees(numero), erreurs, manqueParLignes: p.manqueParLignes === true, observation: observations.get(suivie(numero)) ?? null, premierMessageLe: f.messages[0]?.recuLe ?? null, demandeur: f.demandeur,
        autresLues, casEnregistre, maintenant,
      });
    }
    const cites = new Set([...numeros, ...(deja?.cites ?? [])]);
    const autres = historique.filter((c) => !cites.has(c.numero)).map((c) => autreCommande(c, entrees(c.numero), maintenant));
    return { commandes, autres, historique, autresLues, cites: [...cites] };
  }

  // ETAT-SANS-NUMERO-1225 : la seule commande de l'adresse, relue pour l'état seul ; ni la décision ni les faits de la rédaction ne la voient. Shopify en panne : rédigé sans elle.
  // UNE-REPONSE-PAR-DEMANDE-1229 (demande 934) : la cliente écrit de nouveau pour la même commande. Ses autres conversations de cette demande et la réponse de Futurlog que personne
  // ne lui a encore dite sont remises à l'IA, qui écrit une seule réponse informée ; celle qui attendait ailleurs lui cède (store/redaction-envoi.ts planifierLigneRedaction).
  // Seulement si l'e-mail de la commande, relu dans Shopify, est celui de la conversation : le ticket n'est rattaché que par le n° de commande. Null : rien de plus à savoir.
  async function memeDemande(f: FilAnalyse, sortie: Readonly<Sortie>, entree: Readonly<Entree>, echanges?: string): Promise<MemeDemande | null> {
    const numero = sortie.diagnostic.numeroRetenu;
    if (stockage.demandeOuverte === undefined || numero === null || !f.expediteur.authentifie || f.expediteur.replyToDifferent) return null;
    try {
      const commande = commandeDeBase(numero);
      const hache = hacherDemandeur(f.demandeur);
      if (hache === null) return null;
      const d = await stockage.demandeOuverte({ hache, commande, filId: f.filId, depuis: new Date(maintenant.getTime() - FENETRE_JOURS * JOUR_MS), limite: CONVERSATIONS_RELUES_MAX }, maintenant);
      if (d.fils.length === 0 && d.tickets.length === 0) return null;
      const s = await sources.commandeParNom(commande);
      if (s === null || s.email === null || s.email !== f.demandeur) return null;
      const lus = await Promise.all([f.filId, ...d.fils].map(async (id) => ({ fil: { ...await lireFilBrut(id), id }, nos: (await stockage.envoisDuFil(id)).nos })));
      const autres = lus.slice(1);
      const debut = Math.min(f.recuLe, ...f.messages.map((m) => Date.parse(m.recuLe)).filter(Number.isFinite));
      const nos = nosEnvois({ messageIds: autres.flatMap((x) => x.nos?.messageIds ?? []), gmailIds: autres.flatMap((x) => x.nos?.gmailIds ?? []) });
      const messages = autres.flatMap((x) => x.fil.messages).sort((x, y) => x.date - y.date);
      // Des échanges d'une autre commande gardent leur en-tête (ils ne disent rien de celle-ci) : seule la nouvelle de Futurlog s'y ajoute.
      const avant = echanges !== undefined && echangesAilleurs(echanges) ? null : echangesDuFil({ messages }, p.boite, nos, debut, stripQuoted);
      // Relue : son tout dernier message, et le dernier écrit de notre côté, ont été remis (jobs/entree.ts echangesDuFil n'en garde que les plus récents d'avant celui-ci) :
      // une conversation où la cliente a écrit depuis n'est pas relue.
      const remis = new Set(messages.filter((m) => m.date < debut).slice(-ECHANGES_MAX));
      const relues = avant === null ? [] : autres.filter(({ fil }) => {
        const siens = [...fil.messages].sort((x, y) => x.date - y.date);
        return siens.length > 0 && [siens.at(-1), siens.filter((m) => deLEquipe(m, p.boite)).at(-1)].every((m) => m === undefined || remis.has(m));
      }).map((x) => x.fil.id);
      // Ce que nous avons écrit à la cliente depuis la réponse de Futurlog la lui a déjà dite, ou une personne en a décidé autrement.
      const dernierDeNous = Math.max(0, d.derniereReponse?.getTime() ?? 0, ...lus.flatMap((x) => x.fil.messages).filter((m) => deLEquipe(m, p.boite) && !m.labelIds.includes('DRAFT')).map((m) => m.date));
      const dites = `${texteUnite(f)}\n${avant ?? ''}\n${echanges ?? ''}`;
      // La réponse la plus récente décide : si elle attend l'équipe ou parle d'argent, même sur un autre ticket, rien n'est dit. Une commande livrée, annulée, ou qu'elle dit avoir reçue, non plus :
      // l'état relu dit mieux qu'une nouvelle d'il y a deux jours.
      const etat = entree.commandes[numero]?.etat ?? null;
      const lues = d.tickets.filter((t) => t.commande !== null && commandeDeBase(t.commande) === commande)
        .map((t) => ({ t, messages: t.messages.filter((m) => m.le.getTime() > dernierDeNous) })).filter((x) => x.messages.length > 0)
        .map(({ t, messages: siens }) => ({ le: Math.max(...siens.map((m) => m.le.getTime())), n: nouvellesDuTicket(siens, commande, t.nonRecu) })).sort((x, y) => x.le - y.le);
      const derniere = lues.at(-1)?.n;
      const candidate = etat === 90 || etat === 6 || derniere === 'equipe' || derniere === 'interne' || ditRecu(texteUnite(f)) ? null
        : lues.map((x) => x.n).filter((n) => typeof n !== 'string').sort((x, y) => x.le.getTime() - y.le.getTime()).at(-1) ?? null; // la nouvelle la plus récente, pas le ticket
      const nouvelle = candidate !== null && ditLivre(candidate.texte) && ditNonRecu(dites) ? null : candidate;
      if (avant === null && nouvelle === null) return null;
      compter(nouvelle === null ? 'meme_demande_relue' : 'meme_demande_nouvelle_futurlog');
      const blocs = [...(avant === null ? [] : [`${EN_TETE_MEME_DEMANDE}\n\n${avant}`]), ...(echanges === undefined ? [] : [echanges]), ...(nouvelle === null ? [] : [`Logisticien : ${nouvelle.texte}`])];
      return { echanges: blocs.join('\n\n'), fils: relues, nouvelle: nouvelle !== null };
    } catch (e) {
      if (estArret(e)) throw e;
      compter('meme_demande_en_echec'); // illisible : rédigé sans, comme avant ; la garde de l'envoi garde une seule réponse
      return null;
    }
  }

  // NUMERO-SUR-PIECE-0101 (demande 994) : aucun n° écrit, une pièce lisible : l'IA dit laquelle de SES commandes y figure (core/numero-piece.ts, liste fermée). La commande est relue,
  // avec son état, pour la rédaction seule ; la décision ne la voit pas. Panne, doute ou deux commandes : comme avant.
  async function commandeSurPiece(f: FilAnalyse, e: Entree, lectures: Lectures): Promise<{ numero: string; entree: Entree } | null> {
    const { lirePiece, clientPieces } = sources;
    const commandes = [...new Set(lectures.historique.map((c) => c.numero))].filter((n) => /^#\d{4,7}$/.test(n)).slice(0, COMMANDES_PROPOSEES_MAX);
    const { aLire } = trierPieces([...(f.piecesDecrites ?? []), ...(f.piecesEnLigneDecrites ?? []).filter((x) => (x.taille ?? 0) > 15_000)]);
    if (!lectureOuverte || lirePiece === undefined || clientPieces === undefined || commandes.length === 0 || aLire.length === 0) return null;
    if (e.expediteur.authentifie !== true || e.expediteur.replyToDifferent) return null;
    try {
      const lues: LectureNumero[] = [];
      for (const x of aLire.slice(0, 5)) {
        const r = await lireNumeroSurPiece(clientPieces, await lirePiece(x.messageId, x.attachmentId!, TAILLE_MAX_OCTETS), commandes);
        await p.lecturePieces?.ecrireAppel?.({ modele: MODELE_PIECES, jetons: r.usage });
        lues.push(r.lecture);
      }
      const numero = commandeDesPieces(lues);
      compter(numero === null ? 'numero_piece_aucun' : 'numero_piece_trouve');
      if (numero === null) return null;
      const l = await lire(f, [numero], lectures);
      return l.commandes[numero] === undefined ? null : { numero, entree: { ...e, commandes: l.commandes, autresCommandes: l.autres } };
    } catch (err) {
      if (estArret(err)) throw err;
      compter('numero_piece_en_echec');
      return null;
    }
  }
  async function commandeSeuleRelue(f: FilAnalyse, e: Entree, lectures: Lectures, echanges?: string): Promise<CommandeSeule | 'ailleurs' | null> {
    const numero = numeroDeLaCommandeSeule(e);
    if (numero === null) return null;
    try {
      const commande = (await lire(f, [numero], lectures)).commandes[numero];
      if (commande === undefined) return null;
      const creeeLe = e.autresCommandes.find((a) => a.numero === numero)?.creeeLe ?? null;
      const ecrit = `${f.objet}\n${ditParLaCliente(echanges)}\n${texteUnite(f)}`;
      if (indiceContraire(e.A?.intention === 'facture' && e.B?.intention === 'facture' ? sansNumeroFiscal(ecrit) : ecrit, [f.demandeur, p.boite], commande, creeeLe)) {
        compter('redaction_commande_seule_indice_contraire');
        return 'ailleurs';
      }
      return { numero, commande };
    } catch (err) {
      if (estArret(err)) throw err;
      compter('redaction_commande_seule_en_echec');
      return null;
    }
  }

  // SUIVI-RECONNU-1230 (dossier 965) : n° de suivi écrit par la cliente, celui d'un colis d'une seule commande : la rédaction ne lui demande plus son n°.
  const suiviReconnu = (f: FilAnalyse): boolean => pistesDesFaits([...(f.faits ?? []), ...(faitsIA.get(f.filId) ?? [])], expeditions).commandeDuSuivi != null;

  let arrete = false; // après un arrêt, les autres fils en cours ne lancent plus aucune lecture
  // Lecture des pièces par l'IA : posée sur chaque entrée quand l'interrupteur est ouvert (lu une fois par passage), absente sinon.
  const lectureOuverte = p.lecturePieces?.active === true;
  await p.etape?.('lecture');
  // Constat du recours demandé au routeur (ombre seule : ParametresPassage.recours n'est jamais posé par main).
  const constatDemande = p.recours !== undefined && sources.choisirRecours !== undefined;
  // MOINS-A-L-EQUIPE-1222 (passage réel, `redaction_envoi` ouvert) : une pièce non demandée derrière un texte en exception arrêtait le fil ici, avant la voie C
  // (8 demandes sur 8 depuis l'ouverture des envois). Le constat est demandé sur la lecture seule, la pièce est lue, la route du jour reste l'exception.
  const redactionReelle = p.redactionEnvoi !== undefined && p.redaction === undefined && rejeu === null && !campagne;
  const constatPiece = constatDemande || redactionReelle;
  // Réponse de la cliente à une réponse du service : rédigée avec les échanges d'avant, sous `suite_envoi` = `envoi` seulement (décision de Simon).
  const suiteRedigee = redactionReelle && p.parcours?.suite?.envoi === 'envoi';
  const avecLecture = (e: Entree): Entree => (lectureOuverte ? { ...e, lecturePieces: true } : e);
  const budgetPieces = p.lecturePieces?.budget ?? budgetNeuf();
  const lecturePiecesDeps: DepsLecturePassage = {
    budget: budgetPieces, compter, ...(sources.lirePiece ? { lireOctets: sources.lirePiece } : {}), ...(sources.clientPieces ? { client: sources.clientPieces } : {}),
    ...(p.lecturePieces?.ecrireAppel ? { ecrireAppel: p.lecturePieces.ecrireAppel } : {}), ...(p.lecturePieces?.cache ? { cache: p.lecturePieces.cache } : {}),
    ...(p.lecturePieces?.avis ? { avis: p.lecturePieces.avis } : {}),
    ...(p.lecturePieces?.plafond === undefined ? {} : { plafond: p.lecturePieces.plafond }), ...(p.lecturePieces?.budgetMs === undefined ? {} : { budgetMs: p.lecturePieces.budgetMs }),
  };
  // Lectures de pièces non demandées faites pendant la préparation (G4) : une à la fois, pour que le plafond et le budget du passage (lus puis
  // incrémentés par lirePiecesDuFil autour d'un appel) ne soient jamais dépassés par des fils préparés en parallèle.
  let filePieces: Promise<unknown> = Promise.resolve();
  const lireEnSerie = <T>(lire: () => Promise<T>): Promise<T> => {
    const r = filePieces.then(lire);
    filePieces = r.catch(() => undefined);
    return r;
  };
  const auteurs = new Map<string, ReturnType<typeof auteurDuDernierMessage>>(); // lot E1 : par fil lu
  const candidatsSousCategories: CandidatSousCategorie[] = []; // décisions du passage à détailler, remplies par decider
  const identites = new Map<string, IdentiteClient>(); // identité de la cliente, par fil (absent : rien de sûr)
  const faitsIA = new Map<string, Fait[]>(); // faits de A retenus par le contrôle, par fil, en mémoire seulement
  // Lot « faits de la demande » : chemins de rattachement (jobs/identite.ts) ; les commandes d'une adresse citée passent par la même lecture que l'historique.
  // Mesure d'ombre (avant/après du lot) : demande sans n° cité dont une seule commande est retrouvée, par chemin ; plusieurs : aucune n'est choisie.
  const compterRetrouvee = (identite: IdentiteClient, cites: string[]): void => {
    if (cites.length > 0) return;
    const n = identite.commandesRetrouvees.length;
    if (n === 1) compter(`commande_retrouvee_${identite.retrouvePar}`);
    else if (n > 1) compter('commandes_retrouvees_plusieurs');
  };
  const sourcesIdentite: SourcesIdentite = { ...sources, commandesParEmail: (email) => sources.commandesDuClient(email, maintenant) };
  const budgetNoms = { restant: NOMS_MAX_PAR_PASSAGE };
  const clientsConnus = new Map<string, boolean | null>(); // lot L16 : par fil, lu par decider (absent : décision sans lecture, null)
  // REPRISE-APRES-DEMANDE-1203 : demande T9 du fil relue (base, puis fil Gmail) ; comptée (lue ou écartée), jamais journalisée en texte.
  async function relireDemande(f: FilAnalyse, fil: FilGmail, duFil: EnvoisDuFil, lireEnBase: (filId: string, message: string) => Promise<DemandeDuFil | null>) {
    const enBase = await lireEnBase(f.filId, f.dernierMessage);
    // Une seule reprise : une décision du fil prise après la T9 sur un autre message que celui-ci (la réponse déjà lue) arrête la relecture.
    if (enBase !== null && enBase.decisionsApres > 0) {
      compter('reprise_t9_deja_faite');
      return null;
    }
    const lue = enBase === null ? null : origineDeLaDemande(fil, p.boite, nosEnvois(duFil.nos), enBase);
    const retenue = lue !== null && lue.demandeur !== '' && lue.demandeur === f.demandeur ? lue : null;
    compter(retenue === null ? 'reprise_t9_non_relue' : 'reprise_t9_relue');
    return retenue;
  }
  // REPRISE-APRES-DEMANDE-1203 : la reprise jouée en ombre au routage final. A et B classent le message d'origine plus la réponse (une paire d'appels de plus,
  // comptée), les n° de la demande et de A et B sont lus, puis le routeur décide sur la demande relue. null (décision du jour gardée) : A ou B en
  // échec, lecture de suite ou de pièces demandée, ou une route du jour qui ne serait pas l'exception.
  async function repriseEnOmbre(
    f: FilAnalyse, d: DemandeLue, lectures: Lectures,
    construire: (a: SortieClassifieur | null, b: SortieClassifieur | null, l: Lectures, demande: ParametresEntree['demande']) => Promise<Entree>,
  ): Promise<{ entree: Entree; sortie: Sortie; A: SortieClassifieur; B: SortieClassifieur; tokens: { entree: number; sortie: number } } | null> {
    const texte = texteClassifieurAvecOrigine(f, d.origine);
    const objet = objetClassifieur(f);
    const [rA, rB] = await Promise.all([sources.classifierA({ objet, texte }), sources.classifierB({ objet, texte, categorie: f.categorie })]);
    compter('appels_classifieur', 2);
    for (const [nom, r] of [['A', rA], ['B', rB]] as const) compterJetons(nom, r.usage);
    for (const r of [rA, rB]) if (!r.ok && r.erreur.fatale) throw new ErreurArret(`classifieur_${r.erreur.motif}`);
    if (!rA.ok || !rB.ok) return null;
    const demande = { variante: d.variante, origine: d.origine };
    let lu = lectures;
    const nouveaux = [...new Set([...d.numeros, ...numerosCites(f, rA.sortie, rB.sortie)])].filter((n) => !lu.cites.includes(n));
    if (nouveaux.length > 0) lu = await lire(f, nouveaux, lu);
    // Aucune relecture du n° retenu (au contraire du premier routage, sans A ni B) : R5 n'en retient un que si A ou B le rend, et il est déjà lu ci-dessus.
    const entree = await construire(rA.sortie, rB.sortie, lu, demande);
    // L'entrée construite doit être la précision attendue (attendLaPrecision dans construireEntree) : sinon le routeur déciderait en NOUVEAU ou VALIDE_HUMAIN
    // avec des A et B qui ont lu l'origine. Jamais atteint après la garde du routage final (même fonction) : filet, compté.
    if (entree.fil.etat !== 'EN_ATTENTE_PRECISION') {
      compter('reprise_t9_hors_attente');
      return null;
    }
    const sortie = router(entree);
    if (sortie.motif === 'suite_a_classer' || sortie.motif === 'pieces_a_lire' || sortie.routeAujourdhui !== 'exception') return null;
    const tokens = { entree: entrants(rA.usage) + entrants(rB.usage), sortie: rA.usage.outputTokens + rB.usage.outputTokens };
    return { entree, sortie, A: rA.sortie, B: rB.sortie, tokens };
  }
  // CONVERSATIONS-MEME-PASSAGE-1230 (demande 966) : la cliente écrit, l'équipe lui répond dans Gmail, elle réécrit dans une conversation neuve, le tout entre deux passages. La base
  // ne connaît alors aucune des deux : la première n'était pas relue, et la garde S4 retenait la réponse. Les conversations du passage lui-même sont donc lues aussi, sous les
  // conditions de conversationsReprises (même cliente, reprise par l'équipe, aucun n° cité). Chaque conversation n'est lue qu'une fois : preparer reprend la même lecture.
  const lecturesDuPassage = new Map<string, Promise<FilGmail>>();
  const lireUneFois = (id: string): Promise<FilGmail> => {
    const deja = lecturesDuPassage.get(id) ?? sources.lireFil(id);
    lecturesDuPassage.set(id, deja);
    return deja;
  };
  let reprisLus: Promise<{ id: string; demandeur: string; le: number }[]> | null = null;
  const reprisDuPassage = (): Promise<{ id: string; demandeur: string; le: number }[]> => reprisLus ??= mapLimite(aPreparer, p.concurrence ?? CONCURRENCE, async (id) => {
    if (arrete) return [];
    try {
      const fil = await lireUneFois(id);
      const a = analyserFil(fil, p.boite, nosEnvois((await stockage.envoisDuFil(id)).nos));
      if (a.type === 'ecarte' || !a.fil.humain || numerosCites(a.fil, null, null).length > 0) return [];
      return [{ id, demandeur: a.fil.demandeur, le: Math.max(...fil.messages.map((m) => m.date)) }];
    } catch (e) {
      if (estArret(e)) throw e;
      return []; // illisible : preparer la compte, et la garde S4 de l'envoi reste
    }
  }).then((x) => x.flat().sort((y, z) => z.le - y.le));
  async function preparer(id: string, rang: number): Promise<Prepare> {
    if (arrete) return { type: 'ignore', compte: 'non_lu_apres_arret' };
    let f: FilAnalyse | null = null;
    try {
      const lu = await lireUneFois(id);
      lusHistoryIds.set(id, lu.historyId ?? null); // celui de la lecture complète, cohérent avec les messages lus (jamais celui de la liste)
      if (!relus.has(id) && !reprises.has(id) && !remontes.has(id)) for (const m of lu.messages) dernierLu = Math.max(dernierLu, m.date); // un fil relu ne déplace jamais le curseur
      const fil = rejeu === null ? lu : couperAvantReponse(lu, p.boite);
      // Envois du fil lus avant l'analyse : un message sortant qui porte notre Message-ID n'est pas une reprise humaine (§2 étape 2).
      const duFil = rejeu === null ? await stockage.envoisDuFil(id) : null;
      // Lot E1 : auteur du dernier message, écrit après les décisions. Les envois manuels comptent ici comme envois connus, mais pas dans `nos`
      // d'analyserFil (le routage reste celui d'avant). Une lecture en échec n'écrit rien : la dernière valeur connue reste.
      // Lot E (rupture 15) : l'ensemble fusionné (automatiques et manuels) sert aussi à reconnaître un rebond reçu après notre envoi (deja_decide).
      let nosFusionne: ReturnType<typeof nosEnvois> | null = null;
      if (rejeu === null && stockage.nosEnvoisDuFil && (stockage.ecrireDernierAuteur || stockage.exceptionRebond)) {
        try {
          const connus = await stockage.nosEnvoisDuFil(id);
          nosFusionne = nosEnvois({ messageIds: [...(duFil?.nos.messageIds ?? []), ...connus.messageIds], gmailIds: [...(duFil?.nos.gmailIds ?? []), ...connus.gmailIds] });
          if (stockage.ecrireDernierAuteur) auteurs.set(id, auteurDuDernierMessage(lu, p.boite, nosFusionne));
        } catch (e) {
          if (estArret(e)) throw e;
          compter('dernier_auteur_en_echec');
        }
      }
      const a = analyserFil(fil, p.boite, nosEnvois(duFil?.nos ?? null));
      if (a.type === 'ecarte') {
        if (rejeu === null && stockage.ecarter) {
          await stockage.ecarter({ passageId: p.passageId, filId: id, messageGmail: fil.messages.at(-1)?.id ?? MESSAGE_FIL_VIDE, raison: a.raison });
        }
        return { type: 'ignore', compte: `ecarte_${a.raison}` };
      }
      f = a.fil;
      // Rejeu chaîné : le fil d'un rang > 1 est lu sans les messages de l'équipe, donc sans nos envois ; ceux que le service aurait faits viennent de l'état.
      // S0 : le fil d'un rang > 1 est la suite seule (jobs/ombre-rangs.ts), sans aucun message de l'équipe : c'est une réponse dans le fil, comme au passage réel.
      if (rejeu !== null && p.etatSimule != null) f = { ...f, messagesSortants: p.etatSimule.messagesSortants, ...(f.canal === 'email' ? { canal: 'reponse_dans_fil' as const } : {}) };
      // Mode `fil` : jamais deux réponses. Refus nommé avant toute autre lecture (blocages en base, et notre envoi déjà dans le fil après le dernier
      // message de la cliente) ; puis la décision déjà prise sur ce message est ignorée (re-décision).
      if (cibles !== null) {
        if (!stockage.blocagesRelance) return { type: 'ignore', compte: 'relance_refusee_controle_absent' };
        const motif = motifRefusRelance(await stockage.blocagesRelance(f.filId), reponseApresDernierMessage(lu, f.dernierMessage, nosEnvois(duFil?.nos ?? null)));
        if (motif !== null) return { type: 'ignore', compte: `relance_refusee_${motif}` };
      }
      const stocke = rejeu === null ? await stockage.etatDuFil(f.filId) : null;
      // Lot L15 : l'équipe a pris la main depuis l'application (état HUMAIN en base, rien dans Gmail) : le routeur le voit comme un fil humain.
      if (stocke?.etat === 'HUMAIN' && !f.humain) f = { ...f, humain: true };
      if (rejeu === null && f.humain) numerosDuFil.set(f.filId, numerosDesEchanges(lu, Number.POSITIVE_INFINITY, stripQuoted));
      // DEJA-REPONDU-1223 : analyserFil retient le dernier message de la cliente même quand nous avons écrit après lui. Une reprise s'arrête alors ici, sans décision
      // (une re-décision remettait la demande « À vous de répondre ») ; un message neuf garde sa décision, sans rédaction (l'exécuteur l'annulerait : `nouveau_message`).
      const dejaRepondu = rejeu === null && ['equipe', 'service'].includes(auteurDuDernierMessage(lu, p.boite, nosFusionne ?? nosEnvois(duFil?.nos ?? null)).auteur);
      if (dejaRepondu && reprises.has(id)) return { type: 'ignore', compte: 'reprise_deja_repondue' };
      // ESCALIER-REDACTION-1222 : fil repris par l'équipe où la cliente a écrit en dernier : ses échanges d'avant.
      if (rejeu === null && (cibles === null || reprises.has(id) || (filSeul && stocke?.dernierMessage !== f.dernierMessage)) && !dejaRepondu && p.redactionEnvoi !== undefined && (stocke?.etat === 'HUMAIN' || f.humain || (suiteRedigee && f.messagesSortants > 0))) {
        const debut = Math.min(f.recuLe, ...f.messages.map((m) => Date.parse(m.recuLe)).filter(Number.isFinite));
        const ech = echangesDuFil(lu, p.boite, nosEnvois(duFil?.nos ?? null), debut, stripQuoted); // envois de l'application : « Équipe »
        if (ech !== null) {
          echangesReprise.set(f.filId, ech);
          numerosReprise.set(f.filId, numerosDesEchanges(lu, debut, stripQuoted));
          if (lu.messages[0] !== undefined && deLEquipe(lu.messages[0], p.boite)) ouvertesParNous.add(f.filId);
        }
      }
      if (reprises.has(id) && (stocke?.etat === 'HUMAIN' || f.humain) && stocke?.dernierMessage === f.dernierMessage && !echangesReprise.has(f.filId)) return { type: 'ignore', compte: 'reprise_sans_echanges' };
      if (cibles === null && stocke?.dernierMessage === f.dernierMessage && !reprises.has(id)) {
        // L'équipe a répondu après la décision (même dernier message client) : le fil devient HUMAIN.
        // Le historyId a changé sans nouveau message client (notre envoi, une réponse automatique) : celui de la lecture est gardé pour ne plus relire.
        const historyId = lusHistoryIds.get(id) ?? null;
        const humain = f.humain && stocke.etat !== 'HUMAIN';
        if (humain || (historyId !== null && stocke.historyId !== historyId)) await stockage.ecrireEtat(f.filId, humain ? 'HUMAIN' : stocke.etat, f.dernierMessage, historyId);
        // Lot E : un rebond reçu après notre envoi ne change pas le dernier message de la cliente, donc le fil est « déjà décidé » ; il revient
        // pourtant à l'équipe (exception, jamais de réponse). Idempotent par id de rebond (store/rebonds.ts).
        if (nosFusionne !== null && stockage.exceptionRebond) {
          const rebond = rebondApresNotreEnvoi(lu, nosFusionne, p.boite);
          if (rebond !== null) compter(`rebond_${await stockage.exceptionRebond({ filId: f.filId, rebond, passageId: p.passageId, versionRouteur })}`);
        }
        return { type: 'ignore', compte: 'deja_decide' };
      }
      // Envoi manuel en attente sur ce fil, ou d'issue inconnue (lot L7a) : la décision attend (le fil sera relu, le curseur ne le dépasse pas).
      const manuel = p.filsManuels?.get(f.filId);
      if (manuel !== undefined) {
        if (!relus.has(id) && !reprises.has(id) && !remontes.has(id)) plusAncienManuel = Math.min(plusAncienManuel, f.recuLe);
        return { type: 'ignore', compte: manuel === 'ambigu' ? 'message_manuel_incertain' : 'message_manuel_en_attente' };
      }
      if (f.formulaireIllisible) compter('formulaire_illisible');
      // Lot « faits de la demande » : signaux du formulaire, comptés (aucune valeur journalisée).
      if (f.formulaireLu?.ecartEmail === true) compter('formulaire_email_ecart');
      if (f.formulaireLu?.boucheTrou === true) compter('formulaire_numero_bouche_trou');
      // Libellé inconnu ou catégorie absente (§2 étape 1, V1) : compté. Libellé inconnu : exception avant toute lecture, sans classifieur (le parseur
      // fusionnerait la ligne inconnue dans le champ précédent, jusqu'à la recopier dans l'unité).
      // MODELES-MANQUANTS-1202 (point 9, décisions 35 et 41 de Simon du 2026-12-02) : catégorie absente seule : le formulaire est lu comme un e-mail libre
      // (catégorie nulle, champ n° et message lus par parserFormulaire), routé en entier ; la route du jour reste l'exception (decider, ombre seule).
      if (f.formulaireNonConforme) compter(`sousraison_formulaire_non_conforme_${f.causeFormulaire ?? 'inconnue'}`);
      if (f.formulaireNonConforme && f.causeFormulaire !== 'categorie_absente') return { type: 'decide', f, sortie: exceptionHorsRouteur('formulaire_non_conforme', '§2 étape 1, V1'), entree: null };
      const hache = hacherDemandeur(f.demandeur);
      const connus = rejeu !== null ? [...(p.numerosConnusRejeu ?? [])] : hache === null ? [] : await stockage.numerosDuDemandeur(hache, fenetre, f.dernierMessage);
      // Migration 0038 : validation de l'équipe, retenue seulement si elle porte sur le message décidé (message_vu) ; un message plus récent la périme
      // et le fil est décidé comme tout autre. Sa commande est lue (le routeur relit son état, F3 exige 90, et le prénom de T5 ou T8).
      const lueValidation = rejeu === null && stockage.validationDuFil ? await stockage.validationDuFil(f.filId) : null;
      const validation = lueValidation !== null && lueValidation.messageVu === f.dernierMessage ? lueValidation : null;
      // REPRISE-APRES-DEMANDE-1203 : réponse à notre T9, sous l'étape suite seulement (`parcours.suite`, suite_active) : la demande est relue en base (variante,
      // message décidé) et son message d'origine dans le fil Gmail (origineDeLaDemande), écrit par la même expéditrice que la réponse. Rien n'est écrit.
      // Le n° éventuel du message d'origine est lu comme un n° cité (le routeur lit l'unité d'origine plus la réponse).
      // Route du jour inchangée tant que `suite_envoi` est fermé : la décision du jour se calcule comme avant (réponse seule, fil NOUVEAU) ; la reprise n'est jouée
      // qu'au routage final, et seulement quand la route du jour est déjà l'exception (repriseEnOmbre). `suite_envoi` à `envoi` : la reprise décide d'emblée.
      // Lot L5 : conversation du dossier du fil, lue avant le routage (jamais en rejeu) ; la commande d'une attente (T4, T7) est lue comme un n° cité.
      // Lue avant la demande T9 : la reprise exige l'attente T9 de cette conversation (attendLaPrecision, la même fonction que construireEntree).
      const conversation = rejeu === null && stockage.conversationDuFil ? await stockage.conversationDuFil(f.filId) : null;
      const relue = rejeu === null && duFil !== null && stockage.derniereDemandeDuFil &&
        attendLaPrecision(f, { validation, conversation, modeleDejaEnvoye: duFil.dernierEnvoye }, p.parcours)
        ? await relireDemande(f, fil, duFil, stockage.derniereDemandeDuFil) : null;
      const demande = relue !== null && p.parcours?.suite?.envoi === 'envoi' ? relue : null;
      const repriseOmbre = relue !== null && demande === null ? relue : null;
      // R4 : un seul n° connu devient le n° retenu d'un fil qui n'en cite pas (core/route.ts) ; il est lu. Plusieurs : exception.
      const cites = demande === null ? numerosCites(f, null, null) : [...new Set([...numerosCites(f, null, null), ...demande.numeros])];
      // ATTENTE-SIMULEE-COMMANDE-1219 : en rejeu, la commande de l'attente simulée (demande de pièces du rang d'avant) est lue de la même façon.
      const deLAttente = conversation?.attente?.commande ?? (rejeu !== null ? commandeAttendueSimulee(p.etatSimule) : null);
      const aLire0 = connus.length === 1 && !cites.includes(connus[0]!) ? [...cites, connus[0]!] : cites;
      const aLire = deLAttente === null || aLire0.includes(deLAttente) ? aLire0 : [...aLire0, deLAttente];
      let lectures = await lire(f, validation === null || aLire.includes(validation.commande) ? aLire : [...aLire, validation.commande], null);
      // Lot L16 : client connu (commandes du demandeur trouvées), nouveau (aucune), ou null (Shopify indisponible, demandeur illisible).
      clientsConnus.set(f.filId, lectures.autresLues ? lectures.historique.length > 0 : null);
      // Identité de la cliente (client Shopify, commandes retrouvées) : écrite avec la décision, jamais lue par le routeur ni par les étapes suivantes.
      if (rejeu === null) {
        const identite = await identifierClient(sourcesIdentite, f, lectures.historique, lectures.autresLues, lectures.cites, estArret, budgetNoms, pistesDesFaits(f.faits ?? [], expeditions));
        if (identite !== null) {
          identites.set(f.filId, identite);
          compterRetrouvee(identite, lectures.cites);
        }
      }
      // Un envoi à l'issue inconnue décide à l'étape 2, sans classifieur (C16).
      // C14 non alimenté ici (plafondParPassage null, voulu) : le rang du fil compte les fils écartés, déjà décidés ou en exception, et
      // un T1 reporté au-delà du plafond deviendrait une exception sans brouillon. Le plafond (store/db.ts, lirePlafondEnvois) vit dans
      // jobs/actions.ts, sur les envois réels du passage, T1 d'abord, brouillons exclus (docs/routage.md R15 c).
      // RENVOI-PROPOSE-1219 : en rejeu seulement, sans n° à lire, la seule commande de l'historique déjà lu créée avant le message, pour la préparation
      // simulée d'un renvoi ou d'une adresse (jamais dans `commandes`, jamais lue par le routeur : COMMANDE-PRESUMEE-1219, mesurée puis retirée). Aucune lecture de plus.
      const seule = rejeu !== null && aLire.length === 0 ? commandeSeuleAvant(lectures.historique, f.messages[0]?.recuLe ?? null) : null;
      // Mesure (rejeu, sans n° à lire) : commandes de l'historique créées avant le message (aucune, une seule, plusieurs), en comptes seulement.
      if (rejeu !== null && aLire.length === 0) {
        const t0 = Date.parse(f.messages[0]?.recuLe ?? '');
        const n = Number.isNaN(t0) ? 0 : lectures.historique.filter((c) => Date.parse(c.creeeLe) < t0).length;
        compter(`commande_seule_historique_${n === 0 ? 'aucune' : n === 1 ? 'une' : 'plusieurs'}`);
      }
      // RELANCE-NOUVEAU-FIL-1219 : un fil neuf qui cite un message de la boutique, d'une cliente à qui l'équipe a écrit en dernier dans un autre fil sous
      // JOURS_RELANCE_SUIVIE jours, est une relance d'un dossier suivi (R11 a) : le routeur la remet à l'équipe. Une lecture en base, pour ces fils seuls.
      let equipeAilleurs: { equipeAilleurs?: boolean; spamAncien?: boolean } = {};
      if (duFil !== null && f.citeBoutique === true) {
        compter('relance_fil_cite_boutique');
        if (hache !== null && stockage.equipeDerniereAilleurs) {
          const ailleurs = await stockage.equipeDerniereAilleurs(hache, f.filId, new Date(maintenant.getTime() - JOURS_RELANCE_SUIVIE * JOUR_MS));
          if (ailleurs) compter('relance_fil_equipe_ailleurs');
          equipeAilleurs = { equipeAilleurs: ailleurs };
        }
      }
      // SPAM-REMONTE-1223 : un message resté des jours dans le Spam se montre à l'équipe, réponse préparée ; aucune ne part seule avec tant de retard (la cliente a pu
      // réécrire ailleurs, ou être servie autrement).
      const spamAncien = remontes.has(f.filId) && maintenant.getTime() - f.recuLe > SPAM_REPONSE_MAX_MS;
      if (spamAncien) {
        equipeAilleurs = { ...equipeAilleurs, spamAncien: true };
        compter('spam_ancien');
      }
      // AUTRES-CONVERSATIONS-1223 : la cliente écrit dans une conversation neuve alors que l'équipe lui a déjà répondu dans une autre. La réponse automatique était
      // retenue à l'envoi (S4, `reponse_equipe_autre_conversation`) et la demande rendue à l'équipe : ses échanges d'avant sont relus, et l'IA répond avec eux.
      if (duFil !== null && redactionReelle && (cibles === null || filSeul) && !dejaRepondu && hache !== null && !f.humain && f.messagesSortants === 0 && stockage.conversationsReprises && !spamAncien) {
        const debut = Math.min(f.recuLe, ...f.messages.map((m) => Date.parse(m.recuLe)).filter(Number.isFinite));
        try {
          const autres: FilGmail[] = [];
          const depuis = new Date(maintenant.getTime() - (f.citeBoutique === true ? JOURS_RELANCE_SUIVIE : FENETRE_JOURS) * JOUR_MS);
          const { filId, demandeur } = f;
          const duPassage = (await reprisDuPassage()).filter((x) => x.id !== filId && x.demandeur === demandeur && x.le > depuis.getTime()).map((x) => x.id);
          const enBase = await stockage.conversationsReprises(hache, f.filId, depuis, f.citeBoutique === true, CONVERSATIONS_RELUES_MAX);
          for (const autre of [...new Set([...duPassage, ...enBase])].slice(0, CONVERSATIONS_RELUES_MAX)) {
            autres.push({ ...await (duPassage.includes(autre) ? lireUneFois(autre) : sources.lireFil(autre)), id: autre });
          }
          const messages = autres.flatMap((x) => x.messages).sort((x, y) => x.date - y.date);
          const ech = echangesDuFil({ messages }, p.boite, nosEnvois(null), debut, stripQuoted);
          if (ech !== null && /^Équipe : /m.test(ech)) {
            echangesReprise.set(f.filId, `${EN_TETE_AILLEURS}\n\n${ech}`);
            filsRelus.set(f.filId, filsVraimentLus(autres, p.boite, debut, stripQuoted));
            equipeAilleurs = { equipeAilleurs: true };
            compter('autre_conversation_relue');
          }
        } catch (e) {
          if (estArret(e)) throw e;
          compter('autre_conversation_en_echec'); // illisible : la garde S4 de l'envoi reste, comme avant
        }
      }
      const avant: EtatStocke = duFil === null ? (p.etatSimule != null ? etatStockeDeSimule(p.etatSimule, maintenant, aLire) : SANS_ETAT_STOCKE) // duFil n'est null qu'en rejeu (ligne 664)
        : {
          ...SANS_ETAT_STOCKE, modeleDejaEnvoye: duFil.dernierEnvoye, envoiTente: duFil.tente,
          validation: validation === null ? null : { dossier: FLUX_DU_TICKET[validation.codeAction], numero: validation.commande, dejaTicket: validation.dejaTicket },
          // Lot L5 : réclamations ouvertes des n° cités et connus (la réponse sous T2 ne cite souvent aucun n° : `reponse_apres_modele` se décide au premier
          // routage, sans A ni B, sur cet état), relues après A et B sur tous les n° lus.
          conversation, reclamations: stockage.reclamationsOuvertes ? await stockage.reclamationsOuvertes(aLire) : {},
          ...equipeAilleurs,
        };
      const commandeSeuleDuClient = seule === null ? undefined : commandeLue({
        numero: seule.numero, shopify: seule, expeditions: entrees(seule.numero), erreurs, manqueParLignes: p.manqueParLignes === true, observation: observations.get(suivie(seule.numero)) ?? null,
        premierMessageLe: f.messages[0]?.recuLe ?? null, demandeur: f.demandeur, autresLues: lectures.autresLues, casEnregistre: false, maintenant,
      });
      let base: Omit<ParametresEntree, 'A' | 'B' | 'doublons' | 'stocke'> = {
        ...(commandeSeuleDuClient === undefined ? {} : { commandeSeuleDuClient }),
        fil: f, maintenant, passage: p.passage, rang, commandes: lectures.commandes, autresCommandes: lectures.autres, historiqueLu: lectures.autresLues, numerosConnusBase: connus,
        ...(p.reglagesReponses === undefined ? {} : { reglages: p.reglagesReponses }), ...(p.renvoiSurManque === true ? { renvoiSurManque: true } : {}),
        ...(p.brouillonsOuverts === undefined ? {} : { brouillonsOuverts: p.brouillonsOuverts }),
        ...(p.parcours === undefined ? {} : { parcours: p.parcours }),
        ...(demande === null ? {} : { demande: { variante: demande.variante, origine: demande.origine } }),
      };
      // Premier routage sans classifieur : exclusion, fil humain, texte trop court… décident avant A et B, sans coût.
      let entreeSans = avecLecture(construireEntree({ ...base, A: null, B: null, doublons: { autresFils: 0, elu: true }, stocke: avant }));
      let sans = premierRoutage(entreeSans);
      // Lot L5 (D-C2) : en attente du n° (T6), le n° donné en réponse (nu, R3 : « c'est la 15400 ») n'est pas un n° cité au sens strict ; le n° que le
      // routeur retient est lu ici, puis le fil est routé de nouveau (sinon numero_introuvable). Seulement dans cet état : ailleurs, rien ne change.
      const retenu = sans.diagnostic.numeroRetenu;
      if (entreeSans.fil.etat === 'EN_ATTENTE_NUMERO_COMMANDE' && retenu !== null && !lectures.cites.includes(retenu)) {
        lectures = await lire(f, [retenu], lectures);
        base = { ...base, commandes: lectures.commandes, autresCommandes: lectures.autres };
        entreeSans = avecLecture(construireEntree({ ...base, A: null, B: null, doublons: { autresFils: 0, elu: true }, stocke: avant }));
        sans = premierRoutage(entreeSans);
      }
      // Lot suites : type de la suite lu (une fois), porté par `base` jusqu'au routage final.
      if (sans.motif === 'suite_a_classer' || suiteDerrierePiece(sans)) {
        const lu = await routerAvecSuite(entreeSans, sans, f, premierRoutage);
        if (lu === 'reporte') return { type: 'ignore', compte: 'suite_reportee' };
        ({ entree: entreeSans, sortie: sans } = lu);
        if (entreeSans.lectureSuite !== undefined) base = { ...base, lectureSuite: entreeSans.lectureSuite };
        else if (entreeSans.contexte.suite === undefined && base.parcours !== undefined) {
          const { suite: _retire, ...parcours } = base.parcours;
          base = { ...base, parcours };
        }
      }
      // Exception : pièce non demandée (R2.2, mesure), même arrêtée avant la classification (« Merci », « voir photo », moins de 3 mots) : A et B lisent
      // son texte comme celui de tout autre fil, sinon le fil resterait « non comparable » en ombre (docs/routage.md, 3 ter).
      // ESCALIER-REDACTION-1222 : un fil repris par l'équipe dont la cliente attend une réponse est lu par A et B (la rédaction en a besoin).
      const repriseLue = MOTIFS_REPRISE.has(sans.motif) && echangesReprise.has(f.filId);
      if (sans.diagnostic.sansClassifieur && sans.motif !== 'piece_jointe_inattendue' && !repriseLue) return { type: 'decide', f, sortie: sans, entree: entreeSans };
      // Appel de A et B, une fois chacun : comptes, jetons, erreur fatale, panne passagère (relu au passage suivant), échec définitif (la décision
      // dit classification_absente, ou garde piece_jointe_inattendue). Le texte transmis ne contient aucun nom de pièce (texteClassifieur).
      // REPRISE-APRES-DEMANDE-1203 (dérogation de R1, docs/routage.md) : en réponse à T9, A et B classent le message d'origine plus la réponse, comme le routeur.
      const texte = texteClassifieurAvecOrigine(f, entreeSans.fil.etat === 'EN_ATTENTE_PRECISION' ? entreeSans.fil.messageOrigine : null);
      const objet = objetClassifieur(f);
      const [rA, rB] = await Promise.all([
        sources.classifierA({ objet, texte }),
        sources.classifierB({ objet, texte, categorie: f.categorie }),
      ]);
      compter('appels_classifieur', 2);
      // Jetons facturés par classifieur (A et B Haiku depuis TRI-B-HAIKU-1129, B Sonnet avant) et par nature, échecs compris : coût exact (eval/classify-run.ts coutDesComptes).
      for (const [nom, r] of [['A', rA], ['B', rB]] as const) compterJetons(nom, r.usage);
      for (const r of [rA, rB]) if (!r.ok && r.erreur.fatale) throw new ErreurArret(`classifieur_${r.erreur.motif}`);
      // Panne passagère : aucune décision, le fil sera relu au passage suivant (le curseur n'avance pas).
      if ((!rA.ok && rA.erreur.transitoire) || (!rB.ok && rB.erreur.transitoire)) return { type: 'ignore', compte: 'classification_reportee' };
      // Échec définitif (refus, tronqué, JSON ou schéma invalide, après un nouvel essai) : la décision dira classification_absente, le compte dit pourquoi (hors schéma : suffixe = champ fautif).
      for (const [nom, r] of [['A', rA], ['B', rB]] as const) if (!r.ok) compter(`echec_classifieur_${nom}_${r.erreur.motif}${r.erreur.champ ? `_${r.erreur.champ}` : ''}`);
      const A = rA.ok ? rA.sortie : null;
      const B = rB.ok ? rB.sortie : null;
      // Lot « faits de la demande » : la catégorie du formulaire est un indice, l'intention lue l'emporte ; l'écart est compté (garde du §3.2 inchangée).
      if (A !== null && f.canal === 'formulaire' && f.categorie !== null && categorieCompatible(f.categorie, A.intention) === false) compter('categorie_formulaire_ecart');
      // Faits rendus par A (Haiku, même appel), contrôlés contre le texte de l'unité et la lecture déterministe (second avis) : comptes seulement.
      const controle = controlerFaitsIA(A?.faits, f.messages.map((m) => m.texte), f.faits ?? []);
      faitsIA.set(f.filId, controle.retenus);
      if (controle.retenus.length > 0) compter('faits_ia_retenus', controle.retenus.length);
      if (controle.rejetes > 0) compter('faits_ia_rejetes', controle.rejetes);
      if (A?.faits !== undefined && controle.ecarts > 0) compter('faits_ia_ecart', controle.ecarts); // second avis seulement quand A a rendu le champ
      // Faits de l'IA qui ouvrent un chemin que le code n'avait pas : une seconde recherche, seulement si la première n'a rien rattaché (budget partagé).
      if (rejeu === null && !identites.has(f.filId) && controle.retenus.length > 0) {
        const avantIA = pistesDesFaits(f.faits ?? [], expeditions);
        const avecIA = pistesDesFaits([...(f.faits ?? []), ...controle.retenus], expeditions);
        if (JSON.stringify(avantIA) !== JSON.stringify(avecIA)) {
          const identite = await identifierClient(sourcesIdentite, f, lectures.historique, lectures.autresLues, lectures.cites, estArret, budgetNoms, avecIA);
          if (identite !== null) {
            identites.set(f.filId, identite);
            compter('identite_par_faits_ia');
            compterRetrouvee(identite, lectures.cites);
          }
        }
      }
      const nouveaux = numerosCites(f, A, B).filter((n) => !lectures.cites.includes(n));
      if (nouveaux.length > 0) lectures = await lire(f, nouveaux, lectures);
      const tokens = {
        entree: entrants(rA.usage) + entrants(rB.usage),
        sortie: rA.usage.outputTokens + rB.usage.outputTokens,
      };
      // Commandes complètes après A et B : historique des envois (demandeur ou commande) et tickets F1 lus maintenant.
      let apres = avant;
      // Rejeu (OMBRE-T66-RELECTURE-AB, corrections de la vague 5) : la réclamation F1 simulée reste celle de `avant`, lue sur les n° du texte (aLire). Le n° retenu
      // vient du texte (un n° de A absent du texte sort en ecart_numero_schema_code) ; un n° de B seul ne doit pas la retirer (deux n° : aucune réclamation),
      // alors que le passage garde celle du n° retenu.
      if (duFil !== null) {
        const numeros = [...new Set([...lectures.cites, ...connus])].sort();
        const ticket = await stockage.ticketF1(numeros);
        apres = {
          ...avant, historiqueEnvois: historiqueDesEnvois(await stockage.envoisRecents(hache, numeros, fenetre, f.filId, numerosCites(f, A, B)), maintenant),
          ticketF1: ticket.etat, ticketF1Ouvert: ticket.ouvert,
          ...(stockage.reclamationsOuvertes ? { reclamations: await stockage.reclamationsOuvertes([...new Set([...numeros, ...aLire])].sort()) } : {}),
          ...(stockage.ticketsDesCommandes ? { ticketsFuturlog: await stockage.ticketsDesCommandes([...new Set([...numeros, ...aLire])].sort()) } : {}),
        };
      }
      // Pièce que le flux n'a pas demandée (R2.2) : A et B ont lu le TEXTE. Hors voie G4 (lecture coupée, texte hors codes ouvrables, veto de la
      // pièce lue), le fil est décidé ici, hors `classe` : il n'entre ni dans les candidats, ni dans les élus, ni dans les citations des doublons
      // (une décision d'un autre fil ne change pas) ; la sortie est piece_jointe_inattendue, sa sous-raison dit ce que le texte aurait donné.
      if (sans.motif === 'piece_jointe_inattendue') {
        const entreeTexte0 = avecLecture(construireEntree({
          ...base, commandes: lectures.commandes, autresCommandes: lectures.autres, A, B, doublons: { autresFils: 0, elu: true }, stocke: apres,
        }));
        // PIECES-SANS-OBJET (2026-11-23) : recours posé (ombre seule, jamais main) : le constat est demandé dès ici, pour que la pièce derrière un texte en
        // exception à faits soit lue (Haiku) et, lue sans objet, que le fil entre dans `classe` (moteur, base, recours). Sans recours : l'entrée d'avant.
        const entreeTexte = constatPiece ? { ...entreeTexte0, constatRecours: true } : entreeTexte0;
        // Seul le diagnostic du texte (route et motif que le texte aurait donnés, A et B lus) est repris du second routage : route, motif, règle,
        // urgence et actions restent celles du premier (A et B non lus). L'urgence R9 relit les commandes, dont celles que les n° de A et B ont fait
        // lire : une commande à l'état 1 venue du n° de A rendrait la décision urgente alors que la mesure compare à la version d'avant.
        let lue = router(entreeTexte);
        let entreeLue = entreeTexte;
        // MOINS-A-L-EQUIPE-1222 : texte menant à un modèle que la pièce ferme (hors CODES_OUVRABLES_PIECE) : lue quand même pour la voie C ; le veto `code`
        // du routeur garde l'exception, aucun modèle ne part.
        if (redactionReelle && lectureOuverte && lue.motif === 'piece_jointe_inattendue' && lue.diagnostic.sousRaisonPieces === 'non_tentee_code_hors_liste') {
          lue = { ...lue, motif: 'pieces_a_lire', regle: REGLE_LECTURE_RECOURS };
        }
        // G4 (Simon, 2026-11-16) : lecture ouverte et texte menant à un code de CODES_OUVRABLES_PIECE (le routeur rend alors pieces_a_lire) : la
        // pièce est lue ICI, avant les doublons, une lecture à la fois (plafond et budget du passage partagés : mapLimite prépare plusieurs fils
        // en parallèle). Panne passagère : le fil est reporté, aucune décision. Veto (piece_jointe_inattendue veto_<code>, consigne_ia) : décidé
        // hors classe, comme avant (aucun écart sur les autres fils). Aucun veto : le fil entre dans `classe` avec ses codes, donc dans les
        // doublons, les élus et les citations (sans cela, deux fils frères d'une même cliente, l'un avec une capture, l'autre sans, recevraient
        // chacun un modèle) ; il y est routé de nouveau avec les doublons, et la pièce n'y est jamais relue.
        if (lue.motif === 'pieces_a_lire') {
          const r = await lireEnSerie(() => routerAvecPieces(entreeTexte, lue, f!.piecesDecrites ?? [], lecturePiecesDeps, f!.piecesEnLigneDecrites ?? []));
          if (r === null) return { type: 'ignore', compte: 'pieces_reportees', dejaCompte: true };
          // PIECES-RECOURS-OUVERTES : sans fait (exception d'avant le constat), le marqueur du diagnostic vaut (core/exclusions-dures.ts pieceLueSansObjet).
          const faitsLus = faitsPourRecours(r.sortie);
          const sansObjet = r.sortie.motif === 'piece_jointe_inattendue' && (faitsLus === null ? r.sortie.diagnostic.pieceNeutre === true : faitsLus.pieceNeutre === true);
          // VOIEC-PIECE-LUE (ombre seule : constat demandé, recours posé) : pièce LUE fermée par un veto de contradiction, de type ou de défaut
          // (core/exclusions-dures.ts pieceLueAccusable) : le fil entre aussi dans `classe`, pour que la voie C puisse écrire un accusé ; le routeur
          // y rend la même exception (route du jour inchangée), le recours et la base restent fermés par l'exclusion dure. En réel : rien ne change.
          // ESCALIER-REDACTION-1222 (Brow.X, 2026-12-16 : « même si pièce jointe non demandée cela doit pas bloquer ») : aussi en passage réel quand la rédaction
          // peut partir seule (redactionEnvoi) : la voie C accuse réception de la pièce lue et répond au texte ; la route du jour reste l'exception.
          const accusable = constatPiece && r.entree.pieces !== undefined && pieceLueAccusable(r.entree, r.sortie) !== null;
          if (r.entree.pieces !== undefined && ((r.sortie.motif !== 'piece_jointe_inattendue' && r.sortie.motif !== 'consigne_ia') || sansObjet || accusable)) {
            return { type: 'classe', f, rang, A, B, tokens, lectures, connus, stocke: apres, pieces: r.entree.pieces, ...suiteDeBase(base), ...(repriseOmbre === null ? {} : { repriseOmbre }), ...(commandeSeuleDuClient === undefined ? {} : { seule: commandeSeuleDuClient }) };
          }
          ({ entree: entreeLue, sortie: lue } = r);
        }
        // P3b (D-C10, lot L5) : premier message d'erreur de préparation avec de vraies pièces jointes : le routeur du texte ouvre la fiche de validation
        // (pieces_rattachees, n° retenu, aucune réponse) ; la décision est la sienne, A et B lus. Une personne juge les photos (G4).
        if (lue.motif === 'pieces_rattachees') return { type: 'decide', f, sortie: lue, entree: entreeLue, A, B, tokens };
        // DEMARCHAGE-PRODUIT-1231 : l'offre d'un fournisseur avec sa photo ; la décision est celle du texte.
        if (lue.motif === 'demarchage_sans_reponse') return { type: 'decide', f, sortie: lue, entree: entreeLue, A, B, tokens };
        // Consigne lue dans la pièce : la sortie du routeur (consigne_ia, urgence d'avant A et B) ; sinon piece_jointe_inattendue, avec la sous-raison
        // de la lecture s'il y en a une (veto_<code>).
        const sortie: Sortie = lue.motif === 'consigne_ia' ? { ...lue, urgente: sans.urgente } : {
          ...sans,
          diagnostic: {
            ...sans.diagnostic, sansClassifieur: lue.diagnostic.sansClassifieur,
            ...(lue.diagnostic.texteInattendu === undefined ? {} : { texteInattendu: lue.diagnostic.texteInattendu }),
            ...(lue.diagnostic.sousRaisonPieces === undefined ? {} : { sousRaisonPieces: lue.diagnostic.sousRaisonPieces }),
          },
        };
        // Lectures écrites seulement si le texte a donné quelque chose de fiable (porte de classification franchie) : sinon A et B (preuve absente, consigne,
        // langue…) ne sont pas conservés, l'écran et les mesures par intention ne montrent rien. Les jetons restent comptés (coût réel).
        const lu = lue.diagnostic.texteInattendu?.lu === true;
        return { type: 'decide', f, sortie, entree: entreeLue, A: lu ? A : null, B: lu ? B : null, tokens };
      }
      return { type: 'classe', f, rang, A, B, tokens, lectures, connus, stocke: apres, ...suiteDeBase(base), ...(repriseOmbre === null ? {} : { repriseOmbre }), ...(commandeSeuleDuClient === undefined ? {} : { seule: commandeSeuleDuClient }) };
    } catch (e) {
      if (estArret(e)) {
        arrete = true;
        throw e;
      }
      journal(`fil ${hacherId(id)} : lecture en échec (${cleErreurLecture(e)})`);
      // Lot E1 : relecture facultative, son échec n'est ni un échec du passage ni une décision lecture_impossible. Comme un fil listé illisible,
      // son auteur devient inconnu (la demande revient « À vous ») ; relevé maintenant, il passe en fin d'ordre de relecture.
      if (relus.has(id)) {
        auteurs.set(id, { auteur: 'inconnu', le: null });
        return { type: 'ignore', compte: 'relecture_lecture_en_echec' };
      }
      if (reprises.has(id)) return { type: 'ignore', compte: 'reprise_lecture_en_echec' };
      // Fil listé pour un nouveau message mais illisible : son auteur est inconnu dès maintenant (la demande revient « À vous »).
      if (rejeu === null && cibles === null) auteurs.set(id, { auteur: 'inconnu', le: null });
      return { type: 'echec', id, f };
    }
  }

  const prepares = await mapLimite(aPreparer.map((id, i) => ({ id, rang: i + 1 })), p.concurrence ?? CONCURRENCE, (x) => preparer(x.id, x.rang));
  // Issue d'un fil ignoré : son compte (mapLimite rend les résultats dans l'ordre des fils retenus).
  prepares.forEach((x, i) => {
    if (x.type === 'ignore') issues.set(aPreparer[i]!, x.compte);
  });
  const classes = prepares.filter((x): x is Extract<Prepare, { type: 'classe' }> => x.type === 'classe');
  const candidats = new Map<string, CandidatDoublon>(classes.map((x) => [x.f.filId, {
    filId: x.f.filId, demandeur: x.f.demandeur, numero: x.A?.numero ? formaterNumero(x.A.numero) : null, intention: x.A?.intention ?? null,
    authentifie: x.f.expediteur.authentifie, recuLe: x.f.recuLe,
  }]));
  const doublons = calculerDoublons([...candidats.values()]);
  const groupes = groupesDoublons([...candidats.values()]);
  // Dossiers : un doublon rejoint le dossier de l'élu de son groupe, qui doit donc être décidé avant lui (boucle de décision ci-dessous).
  const elus = elusDesDoublons([...candidats.values()]);
  // R11 f et R4 dans le passage : les décisions du passage ne sont écrites qu'après toutes les lectures. Un n° cité par un
  // autre fil du passage (hors exclusion, hors doublon du même groupe) est un cas enregistré ; s'il vient du même demandeur,
  // c'est aussi un n° connu.
  const citations = prepares.flatMap((x) =>
    x.type === 'classe' ? [{ f: x.f, cle: groupes.get(x.f.filId) ?? null, numeros: numerosCites(x.f, x.A, x.B) }]
    : x.type === 'decide' && !x.sortie.motif.startsWith('exclusion_') ? [{ f: x.f, cle: null, numeros: numerosCites(x.f, null, null) }]
    : []);

  // N° de rattachement confirmé : la commande relue dans Shopify porte l'adresse de l'expéditrice authentifiée. Sinon, ou lecture en échec : null (compté), la
  // demande reste sans commande plutôt que de porter celle d'une autre personne.
  async function numeroConfirme(f: FilAnalyse, numero: string, cle: string): Promise<string | null> {
    if (!f.expediteur.authentifie || f.expediteur.replyToDifferent || f.demandeur === '') return null;
    try {
      const c = await sources.commandeParNom(numero);
      const confirme = c !== null && c.email !== null && c.email === f.demandeur;
      compter(confirme ? cle : `${cle}_non_confirme`);
      return confirme ? numero : null;
    } catch (e) {
      if (estArret(e)) throw e;
      compter(`${cle}_en_echec`);
      return null;
    }
  }

  // Une seule décision par fil : enregistrée, comptée, journalisée, puis passée au point d'extension. etat : état écrit pour
  // le fil, celui du fil lu par défaut.
  async function decider(
    id: string, f: FilAnalyse | null, sortieRouteur: Sortie, entree: Entree | null, A: SortieClassifieur | null, B: SortieClassifieur | null,
    tokens: { entree: number; sortie: number } | null, etatLu: EtatFil = f?.humain ? 'HUMAIN' : 'NOUVEAU',
    jour: DecisionDuJour | null = null, // REPRISE-APRES-DEMANDE-1203 : non null : décision remplacée par la reprise en ombre (état du dossier et préparation du jour)
  ): Promise<void> {
    let sortie = sortieRouteur;
    // MODELES-MANQUANTS-1202 (point 9) : formulaire sans catégorie, routé comme un e-mail libre en ombre seule : la route du jour reste l'exception
    // (l'équipe le lit comme avant), la route simulée est celle du routeur. Une sortie déjà en exception ou sans action ne change pas.
    if (ombreFormulaire(f) && sortie.routeAujourdhui !== 'exception' && sortie.routeAujourdhui !== 'aucune_action') {
      sortie = { ...sortie, routeAujourdhui: 'exception' };
      compter('formulaire_categorie_absente_ombre');
    }
    const etat = rejeu === null ? etatLu : null;
    // Fil illisible : id du message inconnu, clé de remplacement unique par épisode (un fil de nouveau illisible plus tard
    // n'entre pas en conflit avec l'ancienne décision).
    const messageGmail = f?.dernierMessage ?? `fil:${id}:${p.passageId}`;
    // Pièce non demandée : les n° de A et B (lus sur le texte pour la mesure) ne sont pas écrits ; R4 relit cette colonne (store/db.ts) et un
    // passage suivant ne doit pas changer de route.
    const sansAB = sortie.motif === 'piece_jointe_inattendue';
    const numerosExtraits = f === null ? [] : [...new Set([...sortie.diagnostic.numerosStricts.map(formaterNumero), ...numerosCites(f, sansAB ? null : A, sansAB ? null : B)])].sort();
    // Rejeu chaîné : dit avant l'écriture de la ligne si la décision a lu un fait modifiable (l'ombre en tire `faits_non_dates`).
    if (rejeu !== null) p.faitsLus?.(id, entree !== null && faitsModifiablesLus(entree));
    // Lot S4 : un fil repris par l'équipe (MOTIFS_EQUIPE : fil_humain, adresse Brow.X du demandeur) est décidé avant le calcul du n° retenu : sans n° dans sa décision, il ouvrirait un dossier à part et ne serait
    // jamais le frère du fil de la même commande, dont la réponse partirait malgré celle de l'équipe. Son dossier se choisit sur le n° qu'il cite seul, sinon sur
    // le seul n° connu de la cliente (R4 : base, et fils de ce passage cités par la même cliente). Plusieurs n°, ou aucun : un dossier à part, comme avant.
    // RATTACHEMENT-CONVERSATION-1223 (863) : elle ne réécrit pas son n° dans une conversation en cours ; le seul n° écrit dans le fil (elle, l'équipe ou l'objet) passe
    // avant les n° connus. Sans lui, le ticket Futurlog de cette commande n'était rattaché à aucune demande et sa réponse n'atteignait jamais la cliente. Lu large (un
    // code postal, le n° d'une autre personne) : gardé seulement si la commande relue dans Shopify porte l'adresse de l'expéditrice authentifiée ; sinon, comme avant.
    let numeroDeRattachement: string | null = null;
    if (f !== null && rejeu === null && (MOTIFS_EQUIPE.includes(sortie.motif) || (sortie.motif === MOTIF_MERCI && etatLu === 'HUMAIN')) && sortie.diagnostic.numeroRetenu === null && f.demandeur !== '') {
      const cites = numerosCites(f, null, null);
      const connus = [...new Set([...(entree?.numerosConnusBase ?? []), ...citations.filter((o) => o.f.filId !== id && o.f.demandeur === f.demandeur).flatMap((o) => o.numeros)])];
      const duFil = numerosDeLaDemande(f.objet, texteUnite(f), numerosDuFil.get(id) ?? []);
      const ecrit = cites.length === 0 && duFil.source === 'conversation' && duFil.numeros.length === 1 ? await numeroConfirme(f, duFil.numeros[0]!, 'rattachement_fil') : null;
      numeroDeRattachement = cites.length === 1 ? cites[0]! : cites.length > 0 ? null : ecrit ?? (connus.length === 1 ? connus[0]! : null);
    } else if (f !== null && rejeu === null && sortie.route === 'exception' && sortie.diagnostic.numeroRetenu === null && numerosExtraits.length === 1) {
      // NUMERO-ECRIT-1224 (842, 880) : une exception ne retient pas le n° que la cliente a écrit (pièce jointe, plusieurs sujets, lectures divergentes, Spam). Sa demande
      // restait sans commande : ni suivi ni colis dans la fiche, et la réponse préparée lui redemandait son n°. Même confirmation que ci-dessus ; la décision ne change pas.
      numeroDeRattachement = await numeroConfirme(f, numerosExtraits[0]!, 'rattachement_ecrit');
    }
    const decisionId = await stockage.enregistrer(
      {
        passageId: p.passageId, filId: id, messageGmail, versionRouteur: decidesEnReprise.has(id) || reprises.has(id) ? `${versionRouteur}${SUFFIXE_REPRISE}` : versionRouteur, sortie, A, B, tokens,
        demandeurHache: f === null ? null : hacherDemandeur(f.demandeur), numerosExtraits, entree,
      },
      etat,
      // État du dossier : celui que le routeur a vu (AUTO après un envoi du fil), pas celui, plus pauvre, écrit pour le fil.
      {
        maintenant, eluFilId: elus.get(id) ?? filDeLaLignePlanifiee(sortie, entree), etatDossier: jour?.entree.fil.etat ?? entree?.fil.etat ?? etatLu,
        numeroDeRattachement,
        historyId: f === null || rejeu !== null ? null : lusHistoryIds.get(id) ?? null, clientConnu: clientsConnus.get(id) ?? null,
        identite: identites.get(id) ?? null,
        categorieFormulaire: f !== null && f.canal === 'formulaire' ? categorieCanonique(f.categorie) : null,
        // LECTURE-REPONSE-BRANCHEMENT : le message lu dans l'état de la conversation de son dossier (store/conversations.ts lireReponseEnBase), jamais
        // en rejeu (etat null : stockage.enregistrer n'écrit que la décision, ni dossier ni conversation) ; le texte reste en mémoire. Langue du
        // classifieur A (sinon B) : G14, une formule hors du français ne clôt jamais.
        ...(f === null ? {} : {
          // D-C2 (lot L5) : reprise après l'attente du n° (T6) : le routeur a vu l'attente (EN_ATTENTE_NUMERO_COMMANDE, tirée de la conversation par
          // jobs/entree.ts etatDAttente) et la route du jour envoie (envoiSimule, comme l'ombre). La conversation repart sans attente, T7 peut suivre.
          reponse: {
            lire: (c: EtatConversation) => lireReponse(c, { texte: texteUnite(f), pieces: f.piecesJointes }), langue: A?.langue ?? B?.langue ?? null, le: new Date(f.recuLe),
            // REPRISE-APRES-DEMANDE-1203 : même reprise après la réponse à T9 relue (EN_ATTENTE_PRECISION, posé par construireEntree sous la suite seule) quand
            // la route du jour envoie (`suite_envoi` = envoi) : l'attente de T9 se termine, le modèle de la reprise (T4, T16) peut poser sa question.
            reprise: ((entree?.fil.etat === 'EN_ATTENTE_NUMERO_COMMANDE' || entree?.fil.etat === 'EN_ATTENTE_PRECISION') && envoiSimule(sortie)) || repriseParSuite(sortie),
          },
        }),
      },
    );
    compter('decisions');
    issues.set(id, `decide_${sortie.route}`);
    if (sortie.regle === REGLE_DOUBLON_PLANIFIE) compter('doublon_planifie_rattache'); // mesure de la règle A1 (Simon, 2026-11-11)
    // Lot IA-1 C : sous-raisons des exceptions (preuve, masque, pièce, codes fermés ; jamais de texte client).
    if (entree !== null && sortie.route === 'exception') for (const code of sousRaisons(entree, sortie)) compter(`sousraison_${sortie.motif}_${code}`);
    // G4 (2026-11-16) : pièce non demandée lue sans veto, la route du texte passe (mesure du passage ; le code du texte se lit dans la décision).
    if (sortie.diagnostic.sousRaisonPieces === 'inattendues_neutres') compter('pieces_inattendues_neutres');
    compter(`route_${sortie.route}`);
    compter(`aujourdhui_${sortie.routeAujourdhui}`);
    // Lecture du texte (2026-11-15) : messages lus sous un en-tête de la boutique, masques exemptés dans l'original cité (comptes seulement).
    if (f !== null && f.lecture.sousEnteteBoutique > 0) compter('lecture_sous_entete_boutique', f.lecture.sousEnteteBoutique);
    if (f !== null && f.lecture.masquesDansOriginal > 0) compter('lecture_masques_dans_original', f.lecture.masquesDansOriginal);
    // Sous-catégorie de « Autre » : fil repris par l'équipe (aucun classifieur n'a tourné), hors périmètre ou autre SAV ; le texte reste en mémoire.
    // Veto de lecture (texte masqué, écriture non latine) sur un texte lisible : le motif dit pourquoi l'équipe reprend, pas le sujet ; le sujet
    // vient du contenu (2026-11-15, P5), le motif reste dans la décision ; de même pour « moins de 3 mots » d'un texte récupéré sous un en-tête
    // de la boutique (P1). Jamais avec un masque sans place (règle de style : un texte caché par classe paraît visible à la conversion) : ce fil
    // n'est transmis à aucun LLM, ni ici ni au rattrapage (scripts/rattraper-categories.ts). Le texte masqué lui-même n'est jamais transmis.
    if (f !== null && rejeu === null && cibles === null && p.sousCategories && !sortie.motif.startsWith('exclusion_')
      && (sortie.motif === 'fil_humain' || (sortie.motif !== 'piece_jointe_inattendue' && estIntentionADetailler(A?.intention ?? B?.intention ?? null))
        || (!f.masqueSansPlace && motifADetaillerSiLisible(sortie.motif, texteUnite(f), f.lecture.sousEnteteBoutique > 0)))) {
      candidatsSousCategories.push({ decisionId, objet: objetClassifieur(f), texte: texteClassifieur(f) });
    }
    if (tokens) {
      compter('tokens_entree', tokens.entree);
      compter('tokens_sortie', tokens.sortie);
    }
    journal(`fil ${hacherId(id)} : ${sortie.route} (${sortie.motif})`);
    if (!p.apresDecision) return;
    // N° du cas : celui retenu par le routeur, sinon celui du dossier validé (F2, F3 : jobs/brouillons.ts, numeroDuCas) ; commande et suivi de ce n°.
    const numero = sortie.diagnostic.numeroRetenu ?? entree?.fil.numeroDossier ?? null;
    // REDACTION-ENVOI-1220 : une exception à gabarit retenu prend le mode de son flux (`question_produit`, celui de la voie C) : le plus bas du passage et
    // de ce flux ; une exception sans gabarit garde le sien (ombre).
    const redaction = redactionsRetenues.get(id);
    redactionsRetenues.delete(id);
    const avecRedaction = redaction === undefined ? {} : {
      mode: MODES_PASSAGE[Math.min(MODES_PASSAGE.indexOf(p.mode ?? 'ombre'), MODES_PASSAGE.indexOf(p.modesFlux?.[FLUX_REDACTION] ?? 'ombre'))]!, redaction,
    };
    try {
      await p.apresDecision({
        passageId: p.passageId, mode: modeEffectif(p.mode ?? 'ombre', sortie, p.modesFlux ?? {}), filId: id, messageGmail, decisionId, entree, sortie, ...avecRedaction,
        ...(f?.piecesDecrites === undefined ? {} : { piecesDecrites: f.piecesDecrites }), ...(f?.piecesEnLigneDecrites === undefined ? {} : { piecesEnLigneDecrites: f.piecesEnLigneDecrites }), rejeu: rejeu !== null, demandeurHache: f === null ? null : hacherDemandeur(f.demandeur),
        commande: numero === null ? null : entree?.commandes[numero] ?? null, expeditions: numero === null ? [] : entrees(numero) ?? [],
        intentions: { A: A?.intention ?? null, B: B?.intention ?? null },
        ...(jour === null ? {} : { preparationDuJour: jour }), ...(laisses.has(id) ? { laisseALEquipe: true } : {}),
      });
    } catch (e) {
      if (estArret(e)) throw e;
      // La décision est enregistrée : un rejeu ne rappellerait pas l'extension (deja_decide), le curseur avance quand même.
      compter('apres_decision_en_echec');
      journal(`fil ${hacherId(id)} : après décision en échec (${cleErreurLecture(e)})`);
    }
  }

  // Échec de lecture ou de routage : le fil bloque le curseur, sauf au ECHECS_MAX-ième passage de suite, où il devient
  // l'exception lecture_impossible (l'équipe le reprend) et sort du calcul de réussite. Fil illisible (f null) : son état
  // stocké est gardé, un fil HUMAIN n'est jamais rétrogradé.
  // Rejeu : aucun échec écrit, le fil compte seulement en erreur_lecture.
  // Campagne : un échec passager ne pose AUCUNE issue ; la cible reste à relancer (prochain passage `campagne`), comme un fil ordinaire est
  // relu tant que ECHECS_MAX n'est pas atteint. Le cas définitif (lecture_impossible) est décidé, donc son issue est `decide_exception`.
  async function echouer(id: string, f: FilAnalyse | null): Promise<void> {
    if (rejeu !== null || (await stockage.compterEchec(id)) < ECHECS_MAX) {
      compter('erreur_lecture');
      return;
    }
    compter('lecture_impossible');
    const etat = f === null ? (await stockage.etatDuFil(id))?.etat : undefined;
    await decider(id, f, exceptionHorsRouteur('lecture_impossible', `§2 étape 6 : ${ECHECS_MAX} passages en échec de suite`), null, null, null, null, etat);
  }

  // SUIVI-COLIS-1202 : fait « suivi transporteur » posé sur les commandes d'un dossier où l'état compte (suiviTransporteurUtile). Le fait Shopify (UPS) est
  // déjà lu avec la commande ; sinon la page Colis Privé du colis unique, une fois par n° et par passage, sous le plafond. Une panne, une page sans ligne ou
  // le plafond ne posent qu'un compteur `suivi_transporteur_<source>_<issue>` : jamais un échec du passage, jamais une exception nouvelle.
  const suivisDuPassage = new Map<string, LectureColisPrive>();
  let lecturesSuivi = 0;
  async function avecSuiviTransporteur(A: SortieClassifieur | null, B: SortieClassifieur | null, stocke: EtatStocke, commandes: Record<string, CommandeLue>): Promise<Record<string, CommandeLue>> {
    const sortie: Record<string, CommandeLue> = {};
    for (const [n, c] of Object.entries(commandes)) {
      sortie[n] = c;
      if (!suiviTransporteurUtile([A?.intention, B?.intention], stocke.reclamations?.[n] !== undefined)) continue;
      if (c.suiviTransporteur != null) {
        compter(`suivi_transporteur_${c.suiviTransporteur.source}_lu`);
        if (c.suiviTransporteur.etape === 'inconnu') compter(`suivi_transporteur_${c.suiviTransporteur.source}_etape_inconnue`);
        continue;
      }
      const numeroSuivi = numeroColisPrive(c);
      if (numeroSuivi === null || sources.lireSuiviColisPrive === undefined) continue;
      let lu = suivisDuPassage.get(numeroSuivi);
      if (lu === undefined) {
        if (lecturesSuivi >= PLAFOND_SUIVI_TRANSPORTEUR) {
          compter('suivi_transporteur_colis_prive_plafond');
          continue;
        }
        lecturesSuivi++;
        try {
          lu = await sources.lireSuiviColisPrive(numeroSuivi, c.colisSuivi?.[0]?.url ?? null);
        } catch {
          lu = { issue: 'reseau' };
        }
        suivisDuPassage.set(numeroSuivi, lu);
        compter(`suivi_transporteur_colis_prive_${lu.issue}`);
      }
      const fait = lu.issue === 'lu' ? faitDeSuivi('colis_prive', lu.evenements) : null;
      if (fait?.etape === 'inconnu') compter('suivi_transporteur_colis_prive_etape_inconnue');
      sortie[n] = { ...c, suiviTransporteur: fait };
    }
    return sortie;
  }

  // MODELES-MANQUANTS-1202 (point 2) : fait « retour Futurlog annoncé » posé sur les commandes d'un dossier de suivi, de point relais ou de non-réception
  // (mêmes intentions que suiviTransporteurUtile, sans réclamation), jamais en rejeu : le plus récent annoncé avant le passage. Une panne ne pose qu'un
  // compteur `colis_retourne_lecture_en_echec` (jamais un échec du passage) ; lu : `colis_retourne_lu` ou `colis_retourne_absent`.
  async function avecColisRetourne(A: SortieClassifieur | null, B: SortieClassifieur | null, commandes: Record<string, CommandeLue>): Promise<Record<string, CommandeLue>> {
    const numeros = Object.keys(commandes);
    if (rejeu !== null || stockage.retoursDesCommandes === undefined || numeros.length === 0 || !suiviTransporteurUtile([A?.intention, B?.intention], false)) return commandes;
    let lus: Map<string, RetourDeCommande[]>;
    try {
      lus = await stockage.retoursDesCommandes(numeros);
    } catch {
      compter('colis_retourne_lecture_en_echec');
      return commandes;
    }
    const sortie: Record<string, CommandeLue> = {};
    for (const [n, c] of Object.entries(commandes)) {
      const r = (lus.get(n) ?? []).filter((x) => x.annonceLe.getTime() <= maintenant.getTime())[0];
      compter(r === undefined ? 'colis_retourne_absent' : 'colis_retourne_lu');
      sortie[n] = { ...c, colisRetourne: r === undefined ? null : { revenuLe: r.revenuLe === null ? null : r.revenuLe.toISOString() } };
    }
    return sortie;
  }

  // COLIS-BLOQUE-RUPTURE-1202 (décision 37 ; décision 42 : une question simple ne relit que ce qui lui sert) : fait « stock du produit » posé au contexte pour
  // une question de disponibilité seulement (sujet `sujet_disponibilite` lu dans le message, A ou B autre_sav), jamais en rejeu (le stock est celui
  // d'aujourd'hui). Produit identifié comme par la base de connaissance (produitsNommes sur les titres des fiches) : exactement un, sinon inconnu.
  // Une panne ne pose que `inconnu` et un compteur, jamais un échec du passage. Compteurs `stock_produit_<etat>`.
  let titresDuPassage: { produitId: number; titre: string }[] | null = null;
  async function avecStockProduit(A: SortieClassifieur | null, B: SortieClassifieur | null, e: Entree): Promise<Entree> {
    if (rejeu !== null || stockage.titresProduits === undefined || stockage.stockDuProduit === undefined) return e;
    if (A?.intention !== 'autre_sav' && B?.intention !== 'autre_sav') return e;
    const texte = [e.objet, ...e.messages.map((m) => m.texte)].join('\n');
    if (!motsDeReprise(texte).includes('sujet_disponibilite')) return e;
    let fait: StockProduit;
    try {
      titresDuPassage ??= await stockage.titresProduits();
      const produit = produitUnique(produitsNommes(texte, titresDuPassage));
      fait = produit === null ? INCONNU : etatStockProduit(await stockage.stockDuProduit(produit), maintenant);
      if (produit === null) compter('stock_produit_non_identifie');
    } catch {
      compter('stock_produit_lecture_en_echec');
      fait = INCONNU;
    }
    compter(`stock_produit_${fait.etat}`);
    return { ...e, contexte: { ...e.contexte, stockProduit: fait } };
  }

  // Les doublons après leur élu (stable pour le reste) : le dossier de l'élu existe quand ils le rejoignent.
  const ordre = [...prepares.filter((x) => !(x.type === 'classe' && elus.has(x.f.filId))), ...prepares.filter((x) => x.type === 'classe' && elus.has(x.f.filId))];
  for (const x of ordre) {
    if (x.type === 'ignore') {
      if (x.dejaCompte !== true) compter(x.compte);
      continue;
    }
    if (x.type === 'echec') {
      await echouer(x.id, x.f);
      continue;
    }
    if (x.type === 'decide') {
      // Fil en attente des pièces demandées : la branche est atteinte sans classifieur, la lecture s'y fait donc aussi (R2.2).
      const lu = x.entree === null ? { entree: null, sortie: x.sortie } : await routerAvecPieces(x.entree, x.sortie, x.f.piecesDecrites ?? [], lecturePiecesDeps, x.f.piecesEnLigneDecrites ?? []);
      if (lu === null) {
        issues.set(x.f.filId, 'pieces_reportees');
        continue;
      }
      if (p.complementDocument !== undefined && lu.entree !== null && rejeu === null && !campagne) {
        const faits = complementADemander(lu.entree, lu.sortie);
        if (faits !== null) {
          try {
            const id = await p.complementDocument({ filId: x.f.filId, faits });
            compter(id === null ? 'complement_document_deja_demande' : 'complement_document_demande');
            if (id !== null) redactionsRetenues.set(x.f.filId, { id, ...(lu.entree.fil.numeroDossier === null ? {} : { commande: lu.entree.fil.numeroDossier }) });
          } catch (e) {
            if (estArret(e)) throw e;
            compter('complement_document_en_echec');
          }
        }
      }
      await decider(x.f.filId, x.f, lu.sortie, lu.entree, x.A ?? null, x.B ?? null, x.tokens ?? null);
      continue;
    }
    // R11 e, R13 b : un fil non authentifié ne gagne jamais l'élection face à un fil authentifié (calculerDoublons) ; dans un
    // groupe de doublons, il est routé comme un fil seul pour que l'urgence R9 soit lue (annulation à l'état 1, santé), puis sa
    // sortie devient l'exception doublon_non_authentifie : aucun envoi, aucune action, l'urgence du routeur gardée.
    const nonAuthentifie = doublons.get(x.f.filId)!.autresFils > 0 && !x.f.expediteur.authentifie;
    let entree: Entree;
    let sortie: Sortie;
    let A = x.A;
    let B = x.B;
    let tokens = x.tokens;
    let jour: DecisionDuJour | null = null; // REPRISE-APRES-DEMANDE-1203 : décision du jour remplacée par la reprise en ombre (état du dossier, préparation)
    try {
      const cle = groupes.get(x.f.filId) ?? null;
      const autres = citations.filter((o) => o.f.filId !== x.f.filId && (cle === null || o.cle !== cle));
      const duDemandeur = x.f.demandeur === '' ? [] : autres.filter((o) => o.f.demandeur === x.f.demandeur).flatMap((o) => o.numeros);
      // Entrée du routage final pour ces lectures de A et B (REPRISE-APRES-DEMANDE-1203 : une seconde fois, en ombre, avec la demande T9 relue).
      const entreeFinale = async (a: SortieClassifieur | null, b: SortieClassifieur | null, lectures: Lectures, demande: ParametresEntree['demande']): Promise<Entree> => {
        const commandes = await avecColisRetourne(a, b, await avecSuiviTransporteur(a, b, x.stocke, Object.fromEntries(Object.entries(lectures.commandes).map(([n, c]) =>
          [n, autres.some((o) => o.numeros.includes(n)) ? { ...c, casEnregistre: true } : c]))));
        // RENVOI-PROPOSE-1219 : la seule commande de l'expéditrice suit jusqu'à l'entrée finale (elle n'était posée que sur l'entrée d'avant A et B), avec les
        // mêmes lectures (suivi du transporteur, colis retourné) que les commandes citées.
        const seule = x.seule === undefined ? undefined
          : Object.values(await avecColisRetourne(a, b, await avecSuiviTransporteur(a, b, x.stocke, { [x.seule.numero]: x.seule })))[0];
        let e = avecLecture(construireEntree({
          ...(seule === undefined ? {} : { commandeSeuleDuClient: seule }),
          fil: x.f, maintenant, passage: p.passage, rang: x.rang, A: a, B: b, commandes, autresCommandes: lectures.autres, historiqueLu: lectures.autresLues,
          doublons: nonAuthentifie ? { autresFils: 0, elu: true } : doublons.get(x.f.filId)!,
          numerosConnusBase: [...new Set([...x.connus, ...duDemandeur])].sort(), stocke: x.stocke,
          ...(p.reglagesReponses === undefined ? {} : { reglages: p.reglagesReponses }), ...(p.renvoiSurManque === true ? { renvoiSurManque: true } : {}),
          ...(p.brouillonsOuverts === undefined ? {} : { brouillonsOuverts: p.brouillonsOuverts }),
          ...(p.parcours === undefined ? {} : { parcours: x.sansSuite ? parcoursSansSuite(p.parcours) : p.parcours }),
          ...(x.lectureSuite === undefined ? {} : { lectureSuite: x.lectureSuite }),
          ...(demande === undefined ? {} : { demande }),
        }));
        if (x.pieces !== undefined) e = { ...e, pieces: x.pieces }; // G4 : codes lus à la préparation, jamais relus
        e = await avecStockProduit(a, b, e); // COLIS-BLOQUE-RUPTURE-1202
        // Moteur (lot 3, tranche 2) : interrupteur et budget lus au routage final seulement ; absent, l'entrée d'avant (aucune clé posée).
        // Budget épuisé ici : l'ombre s'arrête avant (jobs/ombre-humain.ts) ; si cela arrivait, compté, jamais silencieux.
        if (p.moteur !== undefined && sources.choisirModele !== undefined) {
          if (moteurActif(true, p.moteur.budget)) e = { ...e, moteurActif: true };
          else compter('moteur_plafond_routage');
        }
        if (p.recours !== undefined && sources.choisirRecours !== undefined) e = { ...e, constatRecours: true };
        return e;
      };
      entree = await entreeFinale(x.A, x.B, x.lectures, x.demande);
      sortie = router(entree);
      // REPRISE-APRES-DEMANDE-1203 : réponse à T9, `suite_envoi` fermé. La décision du jour est celle d'avant ; elle n'est remplacée par la reprise que si sa route
      // du jour est déjà l'exception (l'équipe lit dans les deux cas : rien ne change pour la cliente) et que la reprise garde l'exception pour route du jour.
      // Gardes AVANT l'appel de A et B (aucun coût sinon) : les mêmes que l'entrée du routeur (attendLaPrecision : attente T9, aucune validation, étape suite,
      // expéditeur authentifié), lecture de suite réussie (sansSuite : le fil est routé sans l'étape suite), ni doublon non authentifié, ni pièce lue.
      if (x.repriseOmbre !== undefined) {
        const admise = !nonAuthentifie && x.pieces === undefined && x.sansSuite !== true && sortie.routeAujourdhui === 'exception' && attendLaPrecision(x.f, x.stocke, p.parcours);
        const r = admise ? await repriseEnOmbre(x.f, x.repriseOmbre, x.lectures, entreeFinale) : null;
        if (r === null) compter('reprise_t9_route_du_jour_gardee');
        else {
          jour = { entree, sortie, intentions: { A: A?.intention ?? null, B: B?.intention ?? null } };
          ({ entree, sortie, A, B } = r);
          tokens = tokens === null ? r.tokens : { entree: tokens.entree + r.tokens.entree, sortie: tokens.sortie + r.tokens.sortie };
          compter('reprise_t9_ombre');
        }
      }
      // Lot suites : une suite non lue à la préparation (rare : la branche n'était pas atteinte sans A et B) est lue ici, une fois.
      if (sortie.motif === 'suite_a_classer' || suiteDerrierePiece(sortie)) {
        const lu = await routerAvecSuite(entree, sortie, x.f, router);
        if (lu === 'reporte') {
          issues.set(x.f.filId, 'suite_reportee');
          compter('suite_reportee');
          continue;
        }
        ({ entree, sortie } = lu);
      }
    } catch (e) {
      if (estArret(e)) throw e;
      journal(`fil ${hacherId(x.f.filId)} : routage en échec (${cleErreurLecture(e)})`);
      await echouer(x.f.filId, x.f);
      continue;
    }
    // Lecture des pièces (R2.2, 2026-11-15) : pieces_a_lire n'est jamais une décision. Les pièces du fil sont lues (plafonds, coûts), puis le fil
    // est routé une troisième fois avec les codes ; une panne passagère reporte le fil (aucune décision, le curseur n'avance pas).
    if (!nonAuthentifie) {
      const lu = await routerAvecPieces(entree, sortie, x.f.piecesDecrites ?? [], lecturePiecesDeps, x.f.piecesEnLigneDecrites ?? []);
      if (lu === null) {
        issues.set(x.f.filId, 'pieces_reportees');
        continue;
      }
      ({ entree, sortie } = lu);
    } else if (sortie.motif === 'pieces_a_lire') sortie = repliPiecesALire(entree);
    // Reprise (diagnostic.reprise, toutes les gardes passées) : le moteur choisit un modèle admissible ou rend la main. Jamais pour un doublon non
    // authentifié (sa sortie est remplacée plus bas).
    if (!nonAuthentifie && p.moteur !== undefined && sources.choisirModele !== undefined && (sortie.diagnostic.reprise !== undefined || sortie.diagnostic.repriseQuestionProduit !== undefined)) {
      const m = p.moteur;
      sortie = await deciderMoteur({
        sortie, entree, message: { objet: objetClassifieur(x.f), texte: texteClassifieur(x.f) }, valides: m.valides, ombre: m.ombre, envoi: m.envoi === true, budget: m.budget, ...(m.incomplets ? { incomplets: m.incomplets } : {}),
        ...(m.appris === undefined ? {} : { appris: m.appris }),
        choisir: sources.choisirModele, compter, ...(m.ecrireAppel ? { ecrireAppel: m.ecrireAppel } : {}),
      });
    }
    // Préséance quand le moteur n'a rien d'admissible (Simon, 2026-11-23) : base de connaissance, puis dernier recours, puis voie C. La base lit la sortie du
    // moteur ; si elle propose une réponse, ni recours ni voie C. Le recours ne décide que sur une exception restée sans modèle (exclusions dures avant
    // tout appel). La voie C n'est tentée que si le recours n'a rien décidé (refus, erreur, exclusion, rien d'admissible : DECISIONS_RECOURS), sur la
    // sortie d'avant le recours.
    const texteBase = texteClassifieur(x.f);
    const nomsBase = (): string[] => {
      const shopify = [...Object.values(x.lectures.commandes), ...x.lectures.historique].map((c) => c.prenom);
      return [x.f.expediteur.nomAffichage, ...shopify, ...nomsDesFormules(texteOuObjet(x.f))].filter((n): n is string => typeof n === 'string' && n !== '');
    };
    let baseARepondu = false;
    // ESCALIER-REDACTION-1222 : fil repris par l'équipe où la cliente attend une réponse : seule la rédaction, qui lit les échanges d'avant, y répond
    // (la base répondrait sans eux). Décidé sous la version `…+reprise` (une fois par message de la cliente, store/dernier-auteur.ts filsReprisEnAttente).
    const echanges = motifDeReprise(sortie, entree.fil) ? echangesReprise.get(x.f.filId) : undefined;
    if (echanges !== undefined || sortie.motif === MOTIF_MERCI || reprises.has(x.f.filId)) decidesEnReprise.add(x.f.filId);
    if (!nonAuthentifie && p.connaissance !== undefined && echanges === undefined) {
      try {
        const rb = await p.connaissance({ filId: x.f.filId, sortie: structuredClone(sortie), entree: structuredClone(entree), message: { objet: objetClassifieur(x.f), texte: texteBase }, noms: nomsBase() });
        baseARepondu = rb === true || rb === 'signaler';
        // Fiche santé de prudence `reaction` (SANTE-1201, décision 16) : la réponse de la fiche part et le dossier est signalé à l'équipe, par le mécanisme
        // des signalements (urgence, route du jour l'exception) : la marque doit pouvoir déclarer un effet indésirable. Aucun texte nouveau.
        if (rb === 'signaler') {
          sortie = { ...sortie, urgente: true, routeAujourdhui: 'exception' };
          compter('base_sante_signalee');
        }
      } catch {
        compter('base_en_echec');
      }
    }
    if (baseARepondu) compter('preseance_base');
    const avantRecours = sortie;
    if (!baseARepondu && !nonAuthentifie && p.recours !== undefined && sources.choisirRecours !== undefined) {
      const r = p.recours;
      sortie = await deciderRecours({
        sortie, entree, message: { objet: objetClassifieur(x.f), texte: texteClassifieur(x.f) }, valides: r.valides, ombre: r.ombre, budget: r.budget,
        choisir: sources.choisirRecours, compter, ...(r.ecrireAppel ? { ecrireAppel: r.ecrireAppel } : {}),
        ...(p.rejeu != null && p.reponseEquipeRejeu !== undefined ? { reponseEquipe: p.reponseEquipeRejeu } : {}),
        ...(r.motifsSouples === undefined ? {} : { motifsSouples: r.motifsSouples }), ...(r.appris === undefined ? {} : { appris: r.appris }),
        ...(p.consignes?.jugements === undefined ? {} : {
          jugements: jugementsProches(cleFine(sortie.motif, A?.intention ?? null, B?.intention ?? null, contexteDeCas(sortie, entree)), p.consignes.jugements.consignes, p.consignes.jugements.exemples),
        }),
      });
    }
    const recoursADecide = DECISIONS_RECOURS.has(sortie.diagnostic.etape ?? '');
    if (recoursADecide) compter('preseance_recours');
    // Voie C (ombre) : la décision du recours est jugée par core/redaction.ts preparerRedaction (une remise à l'équipe « hors catalogue » la laisse tentée,
    // toute autre décision la coupe), sur les deux sorties, d'avant et d'après le recours ; chaque non-tentative est comptée.
    if (p.redaction !== undefined) {
      if (nonAuthentifie) compter('redaction_non_tentee_non_authentifie');
      else if (baseARepondu) compter('redaction_non_tentee_base');
      else {
        try {
          await p.redaction({ filId: x.f.filId, sortie: structuredClone(avantRecours), apres: structuredClone(sortie), entree: structuredClone(entree), message: { objet: objetClassifieur(x.f), texte: texteBase }, noms: nomsBase() });
        } catch {
          compter('redaction_en_echec');
        }
      }
    }
    // REDACTION-ENVOI-1220 : voie C du passage réel (jamais en rejeu, en campagne ni avec la voie C de l'ombre). Sans le recours (jamais posé en réel), les
    // faits d'une exception hors moteur viennent du constat du routeur, demandé sur une copie de l'entrée (Entree.constatRecours) : la sortie de cette
    // seconde lecture ne sert qu'à la rédaction, et seulement si elle garde la même exception ; la décision reste celle du routage réel.
    let redactionRetenue: RedactionRetenue | null = null;
    if (p.redactionEnvoi !== undefined && p.redaction === undefined && rejeu === null && !campagne) {
      if (nonAuthentifie) compter('redaction_envoi_non_tentee_non_authentifie');
      else if (baseARepondu) compter('redaction_envoi_non_tentee_base');
      else if (sortie.routeAujourdhui !== 'exception') compter('redaction_envoi_non_tentee_route');
      // HORS-SAV-1223 : nous avons écrit les premiers à une personne qui n'a aucune commande récente à son adresse (prestataire, fournisseur, transporteur) : à l'équipe,
      // même si la conversation cite un n° (un transporteur contacté au sujet d'un colis en cite un).
      else if (echanges !== undefined && ouvertesParNous.has(x.f.filId) && x.lectures.historique.length === 0) compter('redaction_envoi_non_tentee_hors_sav');
      // SANS-DEMANDE-1223 : premier message d'une personne sans commande à son adresse ni n° écrit (carte de vœux d'un prestataire), où une lecture ne voit aucune demande et l'autre
      // rien qui concerne la boutique : rien à répondre. Une demande lue par A ou B garde la voie C.
      else if (echanges === undefined && x.lectures.historique.length === 0 && [A, B].some((c) => c?.intention === 'sans_demande')
        && [A, B].every((c) => c?.intention === 'sans_demande' || c?.intention === 'hors_perimetre')
        && numerosDeLaDemande(x.f.objet, texteUnite(x.f), []).numeros.length === 0) compter('redaction_envoi_non_tentee_sans_demande');
      else if (echanges !== undefined) {
        try {
          // MOINS-A-L-EQUIPE-1222 : le routeur s'arrête au gel avant les pièces : celles d'un fil repris sont lues ici, pour la voie C seule (exclusionDure
          // ferme une pièce non lue). Panne passagère : fermée, l'équipe.
          let entreeLue = entree;
          const pieces = x.f.piecesDecrites ?? [];
          const enLigne = x.f.piecesEnLigneDecrites ?? [];
          if (lectureOuverte && entree.pieces === undefined && pieces.length + enLigne.length > 0) {
            const libre = entreeDeReprise(entree);
            const lu = await routerAvecPieces(libre, { ...router(libre), motif: 'pieces_a_lire', regle: REGLE_LECTURE_RECOURS }, pieces, lecturePiecesDeps, enLigne);
            compter(lu === null ? 'redaction_reprise_piece_reportee' : 'redaction_reprise_piece_lue');
            if (lu?.entree.pieces !== undefined) entreeLue = { ...entree, pieces: lu.entree.pieces };
          }
          // COMMANDE-CONVERSATION-1223 : l'unique n° écrit dans le message, sinon dans l'objet et plus haut dans le fil, relu pour la rédaction seule (la décision ne le voit pas). Shopify en panne :
          // rédigé sans lui, comme avant.
          const numerosAvant = numerosReprise.get(x.f.filId) ?? [];
          const ecrits = numerosDeLaDemande(x.f.objet, texteUnite(x.f), numerosAvant).numeros;
          if (ecrits.length === 1 && entreeLue.commandes[ecrits[0]!] === undefined) {
            try {
              const l = await lire(x.f, ecrits, x.lectures);
              entreeLue = { ...entreeLue, commandes: l.commandes, autresCommandes: l.autres };
            } catch (e) {
              if (estArret(e)) throw e;
              compter('redaction_commande_avant_en_echec');
            }
          }
          const surPiece = ecrits.length === 0 ? await commandeSurPiece(x.f, entreeLue, x.lectures) : null;
          if (surPiece !== null) entreeLue = surPiece.entree;
          const seule = ecrits.length === 0 && surPiece === null ? await commandeSeuleRelue(x.f, entreeLue, x.lectures, echanges) : null;
          const meme = await memeDemande(x.f, sortie, entreeLue, echanges);
          redactionRetenue = await p.redactionEnvoi({
            filId: x.f.filId, rang: x.rang, sortie: structuredClone(sortie), apres: structuredClone(sortie), entree: structuredClone(entreeLue), ...(surPiece === null ? {} : { commandePiece: surPiece.numero }), ...(seule === null ? {} : { commandeSeule: seule }), suiviReconnu: suiviReconnu(x.f),
            message: { objet: objetClassifieur(x.f), texte: texteOuObjet(x.f) }, noms: nomsBase(), compter, echanges, numerosAvant, filsRelus: filsRelus.get(x.f.filId) ?? [], ...(meme === null ? {} : { memeDemande: meme }),
          });
          compter(redactionRetenue === null ? 'redaction_reprise_escalade' : 'redaction_reprise_retenue');
        } catch (e) {
          if (estArret(e)) throw e;
          compter('redaction_reprise_en_echec');
        }
      } else {
        try {
          // COMMANDE-DATEE-1227 : sans n° écrit, le jour d'achat qu'elle donne désigne sa commande ; vu de la rédaction seule, la décision reste celle du routage.
          const sansNumero = numerosDeLaDemande(x.f.objet, texteUnite(x.f), []).numeros.length === 0;
          const datee = sansNumero ? entreeDeLaCommandeDatee(entree) : null;
          if (datee !== null) compter('redaction_commande_datee');
          const surPiece = sansNumero && datee === null ? await commandeSurPiece(x.f, entree, x.lectures) : null;
          const entreeLue = datee ?? surPiece?.entree ?? entree;
          const avecConstat = { ...entreeLue, constatRecours: true } as Entree;
          const constat = avantRecours.diagnostic.etape?.startsWith('moteur_') === true ? null : router(avecConstat);
          // Les faits tirés de l'ancien n° (relevé du routeur) ne suivent pas la commande datée : la lecture est refaite sans lui (core/redaction.ts preparerRedaction).
          const sansAncien = datee === null ? avantRecours : { ...avantRecours, diagnostic: { ...avantRecours.diagnostic, reprise: undefined, constatRecours: undefined } };
          const avant = constat !== null && constat.route === 'exception' && (datee !== null || constat.motif === avantRecours.motif) ? constat : sansAncien;
          const seule = sansNumero && surPiece === null ? await commandeSeuleRelue(x.f, entreeLue, x.lectures) : null;
          const meme = datee === null ? await memeDemande(x.f, sortie, entreeLue) : null;
          redactionRetenue = await p.redactionEnvoi({
            ...(surPiece === null ? {} : { commandePiece: surPiece.numero }), ...(seule === null ? {} : { commandeSeule: seule }), suiviReconnu: suiviReconnu(x.f),
            filId: x.f.filId, rang: x.rang, sortie: structuredClone(avant), apres: structuredClone(avant === avantRecours ? sortie : avant),
            entree: structuredClone(avant === constat ? avecConstat : entreeLue), message: { objet: objetClassifieur(x.f), texte: texteOuObjet(x.f) }, noms: nomsBase(), compter,
            ...(meme === null ? {} : { memeDemande: meme }),
          });
          compter(redactionRetenue === null ? 'redaction_envoi_escalade' : 'redaction_envoi_retenue');
        } catch (e) {
          if (estArret(e)) throw e;
          compter('redaction_envoi_en_echec');
        }
      }
    }
    if (nonAuthentifie) {
      compter('doublon_non_authentifie');
      const exception = { ...exceptionHorsRouteur('doublon_non_authentifie', 'R11 e'), urgente: sortie.urgente };
      await decider(x.f.filId, x.f, exception, null, A, B, tokens);
      continue;
    }
    if (p.consignes !== undefined) sortie = appliquerConsigne(sortie, cleFine(sortie.motif, A?.intention ?? null, B?.intention ?? null, contexteDeCas(sortie, entree)), p.consignes.actives, p.consignes.valides, compter);
    if (p.etiquettes !== undefined) sortie = appliquerEtiquette(sortie, A?.intention ?? null, B?.intention ?? null, p.etiquettes, compter);
    // Signalements (Simon, 2026-11-24) : après toute la chaîne, un point unique (core/signalement.ts) : urgence, accusé fusionné, route du jour exception.
    sortie = traiterSignalement(sortie, entree, compter);
    // REPRISE-APRES-DEMANDE-1203 : une décision remplacée par la reprise en ombre garde la route du jour l'exception après toute la chaîne (moteur, base,
    // recours), l'état du dossier de la décision du jour, et ne prépare que ce que la décision du jour aurait préparé (decider).
    if (jour !== null && sortie.routeAujourdhui !== 'exception') {
      sortie = { ...sortie, routeAujourdhui: 'exception' };
      compter('reprise_t9_route_du_jour_forcee');
    }
    // REDACTION-ENVOI-1220 : retenue seulement si la décision finale reste l'exception (une consigne, une étiquette ou un signalement n'en a pas fait une
    // réponse) et n'est pas une reprise en ombre.
    const laisse = p.consignes?.actives.get(cleFine(sortie.motif, A?.intention ?? null, B?.intention ?? null, contexteDeCas(sortie, entree)))?.sens === 'laisser';
    if (laisse) laisses.add(x.f.filId);
    if (redactionRetenue !== null) {
      // AVIS-REEL-1220 : « laisser à l'équipe » sur ce cas : aucun texte de l'IA ne part, même si la décision était déjà l'exception.
      if (laisse) compter('redaction_envoi_abandonnee_consigne');
      else if (jour === null && sortie.route === 'exception' && sortie.routeAujourdhui === 'exception') redactionsRetenues.set(x.f.filId, redactionRetenue);
      else compter('redaction_envoi_abandonnee_route');
    }
    await decider(x.f.filId, x.f, sortie, entree, A, B, tokens, undefined, jour);
  }

  // Lot E1 : auteur du dernier message de chaque fil lu, après les décisions (la ligne `fils` d'un fil décidé dans ce passage existe alors).
  // Mise à jour seule ; un échec est compté, sans faire échouer le passage ni retenir le curseur.
  if (stockage.ecrireDernierAuteur) {
    for (const [id, a] of auteurs) {
      try {
        await stockage.ecrireDernierAuteur(id, a.auteur, a.le);
        compter(`dernier_auteur_${a.auteur}`);
      } catch {
        compter('dernier_auteur_en_echec');
      }
    }
  }

  // Lot IA-2 : rattachement des e-mails Futurlog lus (idempotent par message), puis enquête des dossiers en exception. Ni l'un ni l'autre ne
  // fait échouer le passage ni ne retient le curseur : leurs issues sont comptées.
  for (const m of mailsFuturlog.values()) {
    if (m.type === 'ecarte') {
      compter(`mail_futurlog_ecarte_${m.raison}`);
      continue;
    }
    if (!stockage.rattacherMailFuturlog) continue;
    let issue: IssueRattachement;
    try {
      issue = await stockage.rattacherMailFuturlog(m, { passageId: p.passageId, versionRouteur, compter });
      compter(`mail_futurlog_${issue}`);
    } catch {
      compter('mail_futurlog_en_echec');
      continue;
    }
    if (issue !== 'rattache_equipe' || p.suiteFuturlog === undefined || stockage.cibleSuiteFuturlog === undefined || rejeu !== null || campagne) continue;
    try {
      await suivreMailFuturlog(m, p.suiteFuturlog, stockage.cibleSuiteFuturlog);
    } catch (e) {
      if (estArret(e)) throw e;
      compter('suite_futurlog_en_echec');
    }
  }
  if (rejeu === null && !campagne && p.suiteFuturlog !== undefined && stockage.ticketsASuivre !== undefined) {
    try {
      await suivrePortail(p.suiteFuturlog, await stockage.ticketsASuivre(maintenant));
    } catch (e) {
      if (estArret(e)) throw e;
      compter('suite_portail_en_echec');
    }
  }
  // PREUVES-FUTURLOG-1225 : Futurlog demande des photos que la cliente a déjà envoyées : lues, puis transmises dans son ticket (jobs/preuves-futurlog.ts).
  if (rejeu === null && !campagne && cibles === null && p.transmettrePreuves !== undefined) {
    try {
      await p.transmettrePreuves({
        boite: p.boite, compter, lireFil: (id) => sources.lireFil(id),
        lirePieces: async (pieces) => {
          if (!lecturePiecesDeps.lireOctets || !lecturePiecesDeps.client) return null;
          const d = lecturePiecesDeps;
          const r = await lireEnSerie(() => lirePiecesDuFil(pieces, { intention: 'non_demandee', carrierCode: null, prenom: null }, d.budget, {
            lireOctets: d.lireOctets!, client: d.client!, compter, ...(d.cache ? { cache: d.cache } : {}), ...(d.plafond === undefined ? {} : { plafondPassage: d.plafond }),
            ...(d.budgetMs === undefined ? {} : { budgetMs: d.budgetMs }), ecrireAppel: async (a) => (d.ecrireAppel ? d.ecrireAppel(a) : false),
          }));
          return r.type === 'reporte' ? null : r.lecture;
        },
      }, maintenant);
    } catch (e) {
      if (estArret(e)) throw e;
      compter('preuve_demandee_en_echec');
    }
  }
  // SUITE-FUTURLOG-1222 (Brow.X, 2026-12-22 : « si entre temps on a eu une réponse Futurlog qui devrait donner suite à une demande client […] on le fait,
  // même si avant un agent humain s'est occupé d'une partie du cas ») : e-mail de Futurlog rattaché à l'équipe (ni accusé, ni constat) d'un ticket dont
  // ce n'est pas le premier e-mail. Le fil de la cliente est relu : même demandeur authentifié, aucun texte masqué ni consigne, et rien d'écrit depuis
  // la réponse du logisticien (ni l'équipe, ni le service, ni la cliente : son message suit alors son propre chemin). L'exception de l'équipe reste.
  async function suivreMailFuturlog(m: Extract<MailFuturlog, { type: 'lu' }>, suite: NonNullable<ParametresPassage['suiteFuturlog']>, cibler: NonNullable<Stockage['cibleSuiteFuturlog']>): Promise<void> {
    const non = (raison: string): void => compter(`suite_futurlog_${raison}`);
    const logisticien = textesFuturlog.get(m.messageGmail) ?? '';
    if (logisticien === '') return non('texte_vide');
    const cible = await cibler(m.messageGmail);
    if (cible === null) return non('sans_cible');
    if (cible.premier) return non('premier_mail');
    await ecrireSuite(cible, logisticien, new Date(m.recuLe).getTime(), suite, non);
  }
  // SUITE-PORTAIL-1223 (Simon, 2026-12-23 : « si futurlog dis ok on regarde ce n'est qu'une réponse automatique on attend la vrai réponse puis on réenvoi un email même si
  // entre temps la cliente n'a pas répondu ») : même suite, depuis les messages lus au portail. Le texte est trié en code (core/suite-portail.ts) : une démarche
  // annoncée, une question à l'équipe ou une affaire d'argent n'écrit rien. Au plus SUITES_PORTAIL_MAX par passage, une par conversation.
  async function suivrePortail(suite: NonNullable<ParametresPassage['suiteFuturlog']>, tickets: readonly TicketASuivre[]): Promise<void> {
    const suivis = new Set<string>();
    for (const t of tickets) {
      if (cibles !== null && !cibles.includes(t.filId)) continue;
      const n = nouvellesDuTicket(t.messages, t.commande === null ? null : commandeDeBase(t.commande), t.nonRecu);
      if (typeof n === 'string') {
        compter(`suite_portail_${n}`);
        continue;
      }
      if (suivis.has(t.filId) || suivis.size >= SUITES_PORTAIL_MAX) {
        compter('suite_portail_reportee');
        continue;
      }
      suivis.add(t.filId);
      compter('suite_portail_nouvelle');
      try {
        await ecrireSuite({ filId: t.filId, demandeurHache: t.demandeurHache, commande: t.commande === null ? null : commandeDeBase(t.commande), decisionId: t.decisionId, cle: `p${t.ticket}-${n.cle}`, premier: false },
          n.texte, n.le.getTime(), suite, (raison) => compter(`suite_futurlog_${raison}`), !t.ticketService);
      } catch (e) {
        if (estArret(e)) throw e;
        compter('suite_futurlog_en_echec');
      }
    }
  }
  // Le fil de la cliente est relu dans Gmail : même demandeur authentifié, ni texte masqué ni consigne, rien d'écrit depuis `recu` (la réponse de Futurlog).
  // `aIdentifier` : ticket ouvert par l'équipe, rattaché au dossier par le seul n° de commande (une personne a pu citer ce n° par erreur) : l'e-mail de la commande, relu
  // dans Shopify, doit être celui de la conversation, sinon la nouvelle du colis partirait à une autre cliente.
  async function ecrireSuite(cible: CibleSuiteFuturlog, logisticien: string, recu: number, suite: NonNullable<ParametresPassage['suiteFuturlog']>, non: (raison: string) => void, aIdentifier = false): Promise<void> {
    if (cible.demandeurHache === null) return non('demandeur_inconnu');
    const fil = await lireFilBrut(cible.filId);
    const nos = nosEnvois((await stockage.envoisDuFil(cible.filId)).nos);
    const a = analyserFil(fil, p.boite, nos);
    if (a.type !== 'retenu') return non('fil_ecarte');
    const f = a.fil;
    if (!f.expediteur.authentifie || f.expediteur.replyToDifferent || f.expediteur.adresseBrowX) return non('non_authentifie');
    if (hacherDemandeur(f.demandeur) !== cible.demandeurHache) return non('demandeur_change');
    if (f.exclusion !== null || f.masqueSansPlace || f.texteMasque !== '') return non('texte_masque');
    const texte = texteClassifieur(f);
    if (consigneLue(texte)) return non('consigne');
    const ecritDepuis = (x: FilGmail): string | null => {
      const apres = x.messages.filter((m) => m.date > recu);
      return apres.some((m) => deLEquipe(m, p.boite)) ? 'deja_suivie' : apres.length > 0 ? 'cliente_a_ecrit' : null;
    };
    const depuis = ecritDepuis(fil);
    if (depuis !== null) return non(depuis);
    if (aIdentifier) {
      const s = cible.commande === null ? null : await sources.commandeParNom(cible.commande);
      if (s === null || s.email === null || s.email !== f.demandeur) return non('identite_non_confirmee');
    }
    const avant = echangesDuFil(fil, p.boite, nos, Number.POSITIVE_INFINITY, stripQuoted);
    if (ditLivre(logisticien) && ditNonRecu(`${texte}\n${avant ?? ''}`)) return non('livre_non_recu'); // « il est livré » à qui dit ne rien avoir : une personne répond
    const echanges = `${avant === null ? '' : `${avant}\n\n`}Logisticien : ${logisticien}`;
    await suite({
      cible, messageGmail: f.dernierMessage, message: { objet: objetClassifieur(f), texte }, echanges, ecritDepuis: async () => ecritDepuis(await lireFilBrut(cible.filId)),
      noms: [f.expediteur.nomAffichage, ...nomsDesFormules(texte)].filter((n): n is string => typeof n === 'string' && n !== ''), compter,
    });
  }

  let enquete: BilanExecution['enquete'];
  if (rejeu === null && cibles === null && p.enquetes) {
    // Texte du client : seulement celui des fils lus dans ce passage (aucune relecture Gmail pour l'enquête).
    const textes = new Map<string, MessageClient>();
    const noms = new Map<string, string[]>();
    for (const x of prepares) {
      if (x.type !== 'classe' && x.type !== 'decide') continue;
      const texte = texteClassifieur(x.f);
      textes.set(x.f.filId, { objet: objetClassifieur(x.f), texte });
      const shopify = x.type === 'classe' ? [...Object.values(x.lectures.commandes), ...x.lectures.historique].map((c) => c.prenom) : [];
      noms.set(x.f.filId, [x.f.expediteur.nomAffichage, ...shopify, ...nomsDesFormules(texte)].filter((n): n is string => typeof n === 'string' && n !== ''));
    }
    const enquetes = p.enquetes;
    enquete = () => enquetes({
      suiviShopify: sources.suiviDeCommande, message: (filId) => textes.get(filId) ?? null, noms: (filId) => noms.get(filId) ?? [],
      // ENQUETE-COMMANDE-EMAIL-1219 : commandes récentes de l'expéditrice, pour un dossier sans n° (lecture seule).
      commandesParEmail: async (email) => (await sources.commandesDuClient(email, maintenant)).map((c) => c.numero),
    });
  }

  // SPAM-REMONTE-1223 : un fil remonté reste repris tant qu'aucune issue n'en est tirée (report, échec de lecture, envoi manuel en attente).
  await spam?.finir(new Set(aPreparer.filter((id, i) => {
    const x = prepares[i]!;
    if (x.type === 'ignore') return x.compte === 'deja_decide' || x.compte.startsWith('ecarte_');
    return x.type !== 'echec' && !/_reportees?$/.test(issues.get(id) ?? '');
  })));

  // ALERTES-FUTURLOG-1224 : après les décisions (il ne les change pas). Jamais en rejeu, ni pour un fil ou une campagne. Ne lève jamais.
  if (rejeu === null && cibles === null && sources.alertes && stockage.alertes) await releverAlertes({ gmail: sources.alertes, depot: stockage.alertes, erreurs, maintenant, compter });

  // lecture_impossible n'empêche pas la réussite : le fil est décidé (exception), le curseur peut avancer.
  const reussi = !comptes.erreur_lecture && !comptes.classification_reportee && !comptes.pieces_reportees;
  // Plafond atteint : le curseur s'arrête au dernier message lu ; sinon il prend l'instant du passage, d'avant la liste.
  const normal = plafondAtteint && dernierLu > 0 ? dernierLu : maintenant.getTime();
  const curseur = new Date(Math.min(normal, plusAncienManuel - 1)).toISOString();
  const bilan: BilanExecution = campagne ? { reussi, curseur, comptes, issues } : { reussi, curseur, comptes };
  if (enquete) bilan.enquete = enquete;
  if (p.sousCategories && candidatsSousCategories.length > 0) {
    const classer = p.sousCategories;
    bilan.sousCategories = () => classer(candidatsSousCategories);
  }
  return bilan;
}

// Lecture des pièces demandées (R2.2, 2026-11-15) : pieces_a_lire n'est jamais une décision. Les pièces du fil sont lues (plafonds du budget, une
// ligne appels_ia par appel), puis le fil est routé de nouveau avec les codes. Intention et transporteur : ceux du flux qui a demandé les pièces
// (état du fil, commande du dossier), jamais des classifieurs. null : panne passagère, le fil est reporté (aucune décision). Sources absentes :
// pieces_non_lues (arret). Hors pieces_a_lire, la sortie passe inchangée.
export interface DepsLecturePassage {
  budget: BudgetPieces;
  compter(cle: string, n?: number): void;
  lireOctets?(messageId: string, attachmentId: string, max: number): Promise<Uint8Array>;
  client?: ClientPieces;
  ecrireAppel?(a: AppelPiece): Promise<boolean>;
  cache?: Map<string, CodesPiece>;
  avis?: DepsPieces['avis'];
  plafond?: number;
  budgetMs?: number;
}
export async function routerAvecPieces(
  entree: Entree, sortie: Sortie, pieces: readonly DescriptionPiece[], d: DepsLecturePassage, enLigne: readonly DescriptionPiece[] = [],
): Promise<{ entree: Entree; sortie: Sortie } | null> {
  if (sortie.motif !== 'pieces_a_lire') return { entree, sortie };
  // PIECES-RECOURS-OUVERTES (ombre seule) : la lecture demandée pour le recours lit aussi les images en ligne lourdes (une image en ligne seule n'a
  // aucune pièce jointe : contexte d'une pièce non demandée). Toute autre lecture : les seules pièces jointes, comme avant.
  // POURQUOI-1216 (Brow.X, 2026-12-16) : une pièce non demandée est lue avec les images collées dans le message, recours ou non ; les pièces demandées
  // (photos, attestation) restent lues seules (une image de signature n'est jamais un justificatif).
  const pourRecours = sortie.regle === REGLE_LECTURE_RECOURS;
  const ctx = contexteLecture(entree) ?? (enLigne.length > 0 ? { intention: 'non_demandee' as const, carrierCode: null, prenom: null } : null);
  const avecEnLigne = ctx?.intention === 'non_demandee' && enLigne.length > 0;
  const aLire = avecEnLigne ? [...pieces, ...enLigne] : pieces;
  let lecture: Entree['pieces'];
  if (ctx === null || !d.lireOctets || !d.client) {
    d.compter('pieces_non_lues_arret');
    lecture = { lues: [], nonLue: 'arret' };
  } else {
    const ecrire = d.ecrireAppel;
    // PIECES-SANS-OBJET : lecture demandée pour le recours (ombre seule) : Haiku ; toute autre lecture : le modèle d'avant.
    const r = await lirePiecesDuFil(aLire, ctx, d.budget, {
      lireOctets: d.lireOctets, client: d.client, compter: d.compter, ...(d.cache ? { cache: d.cache } : {}), ...(d.avis ? { avis: d.avis } : {}),
      ...(pourRecours ? { modele: MODELE_PIECES_RECOURS } : {}),
      ...(d.plafond === undefined ? {} : { plafondPassage: d.plafond }), ...(d.budgetMs === undefined ? {} : { budgetMs: d.budgetMs }),
      ecrireAppel: async (a) => (ecrire ? ecrire(a) : false),
    });
    if (r.type === 'reporte') return null;
    lecture = avecEnLigne ? { ...r.lecture, enLigneIncluses: true } : r.lecture;
    if (pourRecours) d.compter(enLigne.length > 0 ? (pieces.length > 0 ? 'pieces_recours_jointes_et_en_ligne' : 'pieces_recours_en_ligne_seules') : 'pieces_recours_jointes_seules');
  }
  const relue = { ...entree, pieces: lecture };
  const s = router(relue);
  return { entree: relue, sortie: s.motif === 'pieces_a_lire' ? repliPiecesALire(relue) : s };
}

// Premier routage, sans classifieur. Pièce non demandée (G4) : jamais lue ici, sans A ni B (une reprise R3, n° donné en réponse à l'e-mail A avec une
// pièce, mène à T7 sans classifieur : lue puis décidée sur le chemin `decide`, elle partirait hors doublons) ; le fil prend le chemin d'avant
// (piece_jointe_inattendue, A et B appelés) et sa pièce n'est lue qu'après eux, dans la préparation.
export function premierRoutage(entreeSans: Entree): Sortie {
  const sans = router(entreeSans);
  return sans.motif === 'pieces_a_lire' && contexteDesPieces(entreeSans) === null ? router({ ...entreeSans, lecturePieces: false }) : sans;
}

// Repli d'un pieces_a_lire resté sans lecture : pieces_non_lues pour une pièce demandée ; piece_jointe_inattendue pour une pièce non demandée (G4 :
// la sortie d'avant la lecture, l'ombre reste comparable).
function repliPiecesALire(entree: Entree): Sortie {
  return contexteDesPieces(entree) === null
    ? exceptionHorsRouteur('piece_jointe_inattendue', 'R2.2, §4 ligne X')
    : exceptionHorsRouteur('pieces_non_lues', 'R2.2 pièce non lue');
}

// Lot IA-2 puis IA-5 : enquête des dossiers en exception (`enquetes`, lancée sous le verrou par enqueterApresEnvois), puis proposition de réponse
// EN OMBRE pour ceux dont l'enquête est à jour dans ce passage (`proposer`, préparée par `enquetes`, lancée par main APRÈS la libération du verrou :
// proposerApresVerrou). core/proposition.ts : interrupteur proposition_active, absent = coupé ; rien d'affiché ni d'envoyé, gabarits filtrés seulement.
// Le branchement de main, aussi celui des tests sur base.
export interface EnquetesDuPassage {
  enquetes: (outils: OutilsDuPassage) => Promise<Record<string, number>>;
  proposer: (comptes: Record<string, number>) => Promise<void>;
}
export function enquetesDuPassage(
  db: Db, client: ClientEnquete, o: Omit<OptionsEnquete, 'aJour'>, proposition: Partial<Omit<OptionsProposition, 'dossiers' | 'passageId' | 'maintenant' | 'comptes'>> = {},
  boite: string | null = null, // adresse du SAV : l'enquête retrouve la commande par l'adresse de l'expéditrice (ENQUETE-COMMANDE-EMAIL-1219)
): EnquetesDuPassage {
  let pret: { outils: OutilsDuPassage; aJour: number[] } | null = null;
  return {
    async enquetes(outils) {
      const aJour: number[] = [];
      const comptes = await executerEnquetes(depotEnqueteReel(db, boite), { suiviShopify: outils.suiviShopify, commandesParEmail: outils.commandesParEmail, message: outils.message, client }, { ...o, aJour: (id) => aJour.push(id) });
      pret = { outils, aJour };
      return comptes;
    },
    async proposer(comptes) {
      const p = pret;
      pret = null;
      if (p === null) return; // aucune enquête dans ce passage (rejeu, fil, campagne, échec avant elle)
      await executerPropositions(depotPropositionReel(db), { client, message: p.outils.message, noms: p.outils.noms },
        { ...proposition, passageId: o.passageId, maintenant: o.maintenant, dossiers: p.aJour, comptes });
    },
  };
}

// Lot IA-5 : la file des propositions, lancée par main après deverrouiller (un envoi manuel de l'équipe n'attend jamais un appel à Claude), bornée
// dans le temps (core/proposition.ts). Ses comptes, partiels compris après une panne, rejoignent ceux du passage déjà clos ; son échec est compté
// et journalisé, jamais levé.
export async function proposerApresVerrou(
  db: Db, passageId: number, suite: EnquetesDuPassage, journal: (l: string) => void = console.log,
): Promise<Record<string, number>> {
  const comptes: Record<string, number> = {};
  try {
    await suite.proposer(comptes);
  } catch (e) {
    comptes.proposition_en_echec = (comptes.proposition_en_echec ?? 0) + 1;
    journal(`propositions en échec (${cleErreurLecture(e)})`);
  }
  if (Object.keys(comptes).length === 0) return comptes;
  try {
    await ajouterComptesAuPassage(db, passageId, comptes);
    journal(`propositions : ${JSON.stringify(comptes)}`);
    await journaliserCoutsDuPassage(db, passageId, comptes); // coûts IA : ne lève jamais, ne change aucune décision
  } catch (e) {
    journal(`comptes des propositions non écrits (${cleErreurLecture(e)})`);
  }
  return comptes;
}

// REPONSE-PRETE-1216 (accord de Brow.X du 2026-12-15) : après les propositions, une réponse prête pour chaque demande qui attend l'équipe, gardée
// en base et posée dans le champ Répondre ; une personne la relit et l'envoie (core/reponse-prete.ts). Même interrupteur que la proposition
// (`proposition_active`). Bornée (plafond, délai, budget) ; ses comptes et ses coûts rejoignent le passage clos ; jamais levée.
export function depotReponsesPretesReel(db: Db, boite: string, passageId: number | null): DepotReponsesPretes {
  return {
    active: () => propositionActive(db).catch(() => false),
    demandes: (limite) => demandesAPreparer(db, limite),
    conversation: (filId) => conversationGardee(db, filId, boite),
    reponseType: async (code) => {
      if (!estCodeModele(code)) return null;
      return /```\n([^]*?)\n```/.exec(await contenuActif(db, code))?.[1] ?? null;
    },
    ecrire: (r) => ecrireReponsePrete(db, { ...r, passageId }),
    base: () => fichesValidees(db), // COPILOTE-1218 : toute la base validée, lue une fois par passage
    reponsesTypes: () => reponsesTypesActives(db), // REPONSE-PRETE-1219 : toutes les réponses types, lues une fois par passage
    futurlog: (dossierId) => echangesFuturlogDuDossier(db, dossierId), // REPONSE-PRETE-1219 : fil Futurlog des commandes du dossier (base seule)
    exemplesEquipe: () => reponsesEquipePourExemples(db), // REPONSES-EXEMPLE-IA-1219 : réponses de l'équipe, exemples de ton de la réponse préparée seulement
    pratique: () => pratiqueEquipe(db), // REPONSE-PRETE-1219 : gestes de l'équipe lus par le juge, par type de demande (codes seuls)
    produits: async () => (await titresProduits(db)).map((p) => p.titre),
  };
}
export async function reponsesPretesApresVerrou(
  db: Db, passageId: number, client: ClientEnquete, boite: string, journal: (l: string) => void = console.log,
): Promise<Record<string, number>> {
  const comptes: Record<string, number> = {};
  try {
    await executerReponsesPretes(depotReponsesPretesReel(db, boite, passageId), { client, comptes });
  } catch (e) {
    comptes.reponse_prete_en_echec = (comptes.reponse_prete_en_echec ?? 0) + 1;
    journal(`réponses prêtes en échec (${cleErreurLecture(e)})`);
  }
  if (Object.keys(comptes).length === 0) return comptes;
  try {
    await ajouterComptesAuPassage(db, passageId, comptes);
    journal(`réponses prêtes : ${JSON.stringify(comptes)}`);
    await journaliserCoutsDuPassage(db, passageId, comptes);
  } catch (e) {
    journal(`comptes des réponses prêtes non écrits (${cleErreurLecture(e)})`);
  }
  return comptes;
}

// CLOTURE-SATISFAITE-1225 : les demandes finies se rangent seules, après les réponses prêtes (jobs/cloture-satisfaite.ts). Passage réel ordinaire seulement ; ne lève jamais.
export async function cloreSatisfaitesApresVerrou(db: Db, passageId: number, client: ClientEnquete, boite: string, journal: (l: string) => void = console.log): Promise<Record<string, number>> {
  let comptes: Record<string, number>;
  try {
    // Import à l'appel : l'affichage des demandes ne décide rien, il reste hors de la version du routeur (fichiersDeVersion).
    comptes = await (await import('./cloture-satisfaite.ts')).cloreSatisfaites(db, client, boite);
  } catch (e) {
    journal(`clôtures en échec (${cleErreurLecture(e)})`);
    comptes = { cloture_job_en_echec: 1 };
  }
  if (Object.keys(comptes).length > 0) {
    journal(`clôtures : ${JSON.stringify(comptes)}`);
    await ajouterComptesAuPassage(db, passageId, comptes).catch((e) => journal(`comptes des clôtures non écrits (${cleErreurLecture(e)})`));
  }
  return comptes;
}

// Lot IA-2 (S7) : l'enquête préparée par executerPassage, lancée par main APRÈS les envois dus de fin (les manuels sont partis au début),
// bornée dans le temps (core/enquete.ts : délai par appel, budget du passage). Ses comptes rejoignent le bilan ; son échec est compté.
export async function enqueterApresEnvois(bilan: BilanExecution, journal: (l: string) => void = console.log): Promise<void> {
  const enquete = bilan.enquete;
  delete bilan.enquete;
  if (enquete) {
    try {
      for (const [cle, n] of Object.entries(await enquete())) bilan.comptes[cle] = (bilan.comptes[cle] ?? 0) + n;
    } catch (e) {
      bilan.comptes.enquete_en_echec = (bilan.comptes.enquete_en_echec ?? 0) + 1;
      journal(`enquêtes en échec (${cleErreurLecture(e)})`);
    }
  }
}

// Sous-catégories de « Autre », lancées par main après l'enquête, sous le même verrou : bornées (plafond d'appels et budget de temps, core/sous-categorie.ts),
// leurs comptes rejoignent le bilan ; l'échec est compté, jamais levé.
export async function classerApresEnvois(bilan: BilanExecution, journal: (l: string) => void = console.log): Promise<void> {
  const classer = bilan.sousCategories;
  delete bilan.sousCategories;
  if (classer) {
    try {
      for (const [cle, n] of Object.entries(await classer())) bilan.comptes[cle] = (bilan.comptes[cle] ?? 0) + n;
    } catch (e) {
      bilan.comptes.sous_categorie_en_echec = (bilan.comptes.sous_categorie_en_echec ?? 0) + 1;
      journal(`sous-catégories en échec (${cleErreurLecture(e)})`);
    }
  }
}

// Clôture du passage : le curseur Gmail n'avance qu'après un passage ordinaire réussi ; un rejeu ni un passage `fil` (sansCurseur) n'écrit aucun curseur.
export function clotureDuPassage(bilan: BilanExecution, rejeu: number | null, sansCurseur = false): BilanPassage {
  // Une exception d'envoi n'a pu s'écrire (jobs/actions.ts, auMieux) : le passage n'est pas réussi, la réconciliation du suivant la reprend.
  if ((bilan.comptes.exception_non_ecrite ?? 0) > 0) return { statut: 'echec', comptes: bilan.comptes, erreur: 'exception_non_ecrite' };
  if (!bilan.reussi) return { statut: 'echec', comptes: bilan.comptes, erreur: 'lecture_partielle' };
  return rejeu === null && !sansCurseur ? { statut: 'reussi', comptes: bilan.comptes, curseurs: { [CLE_CURSEUR]: bilan.curseur } } : { statut: 'reussi', comptes: bilan.comptes };
}

// Clôture du passage, puis ses coûts IA (store/appels-ia.ts) : une ligne par classifieur, par usage et par modèle, tirée des comptes déjà faits.
// Le journal des coûts ne lève jamais et n'est écrit qu'après la clôture : un échec de son écriture ne change ni la clôture, ni le statut, ni une décision.
// Même nom que la clôture du magasin (store/db.ts, importée sous un autre nom) : les gardes de source de main (ordre des étapes) le lisent tel quel.
export async function clorePassage(db: Db, passageId: number, bilan: BilanPassage): Promise<void> {
  await clorePassageDuMagasin(db, passageId, bilan);
  await journaliserCoutsDuPassage(db, passageId, bilan.comptes ?? {});
}

// Clôture puis contrôles de fin (disjoncteur, alertes : jobs/disjoncteur.ts), sur les deux chemins de clôture (réussi ou en échec) :
// la règle « 2 passages consécutifs en échec » ne se verrait jamais si seul le chemin réussi les calculait. Jamais après un rejeu.
// `controles` ne lève pas (controlesDeFin) : le code de sortie du passage n'en dépend pas.
export async function clorePuisControler(
  cloturer: () => Promise<void>, rejeu: number | null, controles: () => Promise<string[]>, ecrire: (texte: string) => void,
): Promise<void> {
  await cloturer();
  if (rejeu !== null) return;
  const lignes = await controles();
  if (lignes.length > 0) ecrire(`## Alertes\n\n${lignes.map((l) => `- ${l}`).join('\n')}\n`);
}

// ECHEANCE-BRANCHEMENT : le job d'échéance du passage (main), sous l'interrupteur `echeances_actives` (coupé par défaut : aucune lecture, aucun
// compte), jamais en rejeu, pour un fil ou une campagne. Rend les comptes echeances_*.
// Lot L5 (L4-BRANCHEMENT-PASSAGE 2) : `passage` (id, version du routeur, boîte) donné au job : relance réelle planifiée sous `relance_cliente` (relu par le
// job), ligne « à traiter » d'une conversation rendue à l'équipe. Absent (appels d'avant) : ombre seule.
export async function echeancesDuPassage(
  db: Db, p: { rejeu: number | null; fil: string | null; campagne: number | null }, maintenant: Date, passage?: PassageEcheances,
): Promise<Record<string, number>> {
  if (p.rejeu !== null || p.fil !== null || p.campagne !== null || !(await echeancesOuvertes(db))) return {};
  const e = await jouerEcheances(db, maintenant, passage === undefined ? {} : { passage });
  return {
    echeances_lues: e.lues, echeances_relances: e.relances, echeances_equipe: e.equipe, echeances_closes: e.closes, echeances_deja: e.deja,
    echeances_relances_planifiees: e.relancesPlanifiees, echeances_relances_non_planifiees: e.relancesNonPlanifiees, echeances_a_traiter: e.aTraiter,
  };
}

// STOCKS-RETOURS-1202 : relevé des retours et des stocks Futurlog pour les écrans « Colis revenus » et « Stocks » (jobs/retours-stocks.ts), lancé par main
// APRÈS les envois dus et les échéances (un relevé lent ne retarde aucune réponse), jamais en rejeu, pour un fil ou une campagne. Lecture seule, aucun
// geste. Ne fait JAMAIS échouer le passage : le relevé ne lève pas, et une erreur imprévue devient le compte `retours_stocks_en_echec`.
// Lecteurs absents (dépendances de test sans eux) : aucun appel, aucun compte.
// F9-TICKET-RETOUR-1202 : `passage` (n° et version du routeur) donné, le relevé signale aussi les colis revenus d'un dossier T180 ou F9 (une alerte par retour).
// REGLEES-JUSTES-1222 : les demandes closes en bloc à tort retrouvent seules « À la cliente de répondre » (application/lib/rouvrir-en-attente.ts). Base seule, aucun
// envoi ; jamais en rejeu, pour un fil ou une campagne ; ne lève jamais.
export async function remiseEnAttenteDuPassage(db: Db, p: { rejeu: number | null; fil: string | null; campagne: number | null }, maintenant: Date, avant?: Date): Promise<Record<string, number>> {
  if (p.rejeu !== null || p.fil !== null || p.campagne !== null) return {};
  try {
    // Import à l'appel : l'affichage des demandes ne décide rien, il reste hors de la version du routeur (fichiersDeVersion).
    const { remettreEnAttente } = await import('../application/lib/rouvrir-en-attente.ts');
    const n = await remettreEnAttente(db, 'service', maintenant, avant);
    return n > 0 ? { demandes_remises_en_attente: n } : {};
  } catch {
    return { demandes_remises_en_echec: 1 };
  }
}

export async function retoursStocksDuPassage(
  db: Db, p: { rejeu: number | null; fil: string | null; campagne: number | null }, lecteurs: LecteursLogistique | null, maintenant: Date,
  passage?: { id: number; versionRouteur: string },
): Promise<Record<string, number>> {
  if (p.rejeu !== null || p.fil !== null || p.campagne !== null || lecteurs === null) return {};
  try {
    const alerte = passage === undefined ? undefined : (c: Parameters<typeof exceptionColisRevenu>[0]) => decisionException(exceptionColisRevenu(c), passage.id, passage.versionRouteur);
    return await releverRetoursEtStocks(depotLogistiqueReel(db, alerte), lecteurs, maintenant);
  } catch {
    return { retours_stocks_en_echec: 1 };
  }
}

// Envois dus de fin de passage, APRÈS le contrôle du disjoncteur sur les décisions qui viennent d'être écrites (jobs/actions.ts relit l'état
// avant chaque envoi : il doit déjà être ouvert). Contrôle en échec : aucun envoi, ils restent dus pour le passage suivant (jamais un envoi
// sous un disjoncteur aveugle). Rend les lignes du contrôle pour le résumé de fin.
export async function executerDusSousControle(
  ecriture: Pick<Ecriture, 'executerDus'>, controle: () => Promise<{ lignes: string[]; ok: boolean }>, journal: (l: string) => void = console.log,
  o: { relances?: boolean; fil?: string } = {},
): Promise<string[]> {
  const { lignes, ok } = await controle();
  if (ok) await ecriture.executerDus(o);
  else journal('envois dus reportés au passage suivant : contrôle du disjoncteur en échec');
  return lignes;
}

// Début de passage d'un mode envoi : réconciliation, envois manuels (lot L6 : avant les automatiques, même plafond C14, sans le contrôle du
// disjoncteur : ils n'en dépendent pas), gestes de H12 b confirmés par une personne (sous leur propre porte, jobs/actions.ts traiterGestes), puis
// envois dus SOUS le contrôle du disjoncteur, comme ceux de la fin. Le contrôle ne lit que la base ;
// en échec, rien ne part (les lignes restent dues) : sans lui, un contrôle durablement aveugle ne retarderait les envois que d'un passage.
export async function debutDePassage(
  ecriture: Pick<Ecriture, 'reconcilier' | 'traiterManuels' | 'traiterGestes' | 'executerDus'>, controle: () => Promise<{ lignes: string[]; ok: boolean }>, journal: (l: string) => void = console.log,
): Promise<string[]> {
  await ecriture.reconcilier();
  await ecriture.traiterManuels();
  await ecriture.traiterGestes();
  return executerDusSousControle(ecriture, controle, journal, { relances: false }); // défaut 2 : une relance attend les décisions du passage
}

// Passage `fil` en envoi : contrôle du disjoncteur avant la décision, sans envoi dû. Contrôle aveugle : aucune décision (même sens que les
// envois dus reportés), le passage se clôt en échec et l'équipe relance plus tard.
export async function controleAvantDecisionFil(controle: () => Promise<{ lignes: string[]; ok: boolean }>): Promise<string[]> {
  const { lignes, ok } = await controle();
  if (!ok) throw new Error('controle_disjoncteur_en_echec');
  return lignes;
}

// Passage `fil` : le verrou peut être tenu par le planifié ou une autre relance (groupes de concurrence distincts) ; il attend par essais bornés
// au lieu de sortir sans rien faire. 21 essais à 30 s : 10 minutes au plus, sous le délai du job (20 minutes).
export const ATTENTE_VERROU_FIL = { essais: 21, delaiMs: 30_000 } as const;
export async function verrouillerEnAttendant(
  prendre: () => Promise<boolean>, essais: number, delaiMs: number, dormir: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<boolean> {
  for (let i = 0; i < essais; i++) {
    if (await prendre()) return true;
    if (i < essais - 1) await dormir(delaiMs);
  }
  return false;
}

// Lot L12 : le passage planifié (cron, déclencheur externe) et `courant` attendent aussi le verrou (un `fil`, une `campagne` ou un `manuels` peut le
// tenir : groupes de concurrence distincts), puis sortent en code 1, motif nommé, au lieu d'un code 0 sans ligne `passages` (créneau perdu en
// silence). Borne plus courte que `fil` : le passage complet qui suit (classifieurs, envois) doit tenir sous le délai du job (20 minutes, npm ci
// compris) ; 11 essais à 30 s : 5 minutes au plus. Le cron de secours, mis en file derrière le déclencheur externe dans le groupe commun, n'attend pas
// le verrou : il démarre après la fin du premier, et la garde « créneau déjà réussi » (creneauDejaReussi, après le verrou) l'arrête.
export const ATTENTE_VERROU_PLANIFIE = { essais: 11, delaiMs: 30_000 } as const;
export function attenteDuVerrou(choix: ChoixMode): { essais: number; delaiMs: number } | null {
  if (choix === 'fil' || choix === 'campagne') return ATTENTE_VERROU_FIL;
  if (choix === 'cron' || choix === 'courant') return ATTENTE_VERROU_PLANIFIE;
  return null; // manuels et lancements manuels ombre, brouillon, envoi : un essai
}

export type SortieAvantPassage = { code: 0 | 1; journal: string; resume: string | null };
const RESUME_VERROU_TENU: Partial<Record<ChoixMode, string>> = {
  fil: '## Passage fil : verrou tenu, fil non relancé (relancer plus tard)\n',
  campagne: '## Passage campagne : verrou tenu, rien relancé (relancer plus tard)\n',
  cron: '## Passage planifié : verrou tenu, aucun passage dans ce créneau (relancer le passage)\n',
  courant: '## Passage courant : verrou tenu, aucun passage (relancer plus tard)\n',
};

// Prise du verrou par le passage : null si pris ; sinon la sortie (code, ligne du journal, résumé du job).
export async function prendreVerrouDuPassage(
  choix: ChoixMode, prendre: () => Promise<boolean>, dormir?: (ms: number) => Promise<void>,
): Promise<SortieAvantPassage | null> {
  const attente = attenteDuVerrou(choix);
  if (attente === null) return (await prendre()) ? null : { code: 0, journal: 'un autre passage tient le verrou : aucun passage', resume: null };
  if (await verrouillerEnAttendant(prendre, attente.essais, attente.delaiMs, dormir)) return null;
  const minutes = Math.round(((attente.essais - 1) * attente.delaiMs) / 60_000);
  return { code: 1, journal: `un autre passage tient encore le verrou après ${minutes} minutes : verrou tenu, aucun passage`, resume: RESUME_VERROU_TENU[choix] ?? null };
}

// Un planifié qui a attendu le verrou garde son filtre horaire : relu à la prise du verrou, hors de son créneau (11 h ou 19 h 30, heure de Paris), il ne
// passe pas (code 1, nommé). Un lancement forcé n'a pas de filtre horaire.
export function creneauApresVerrou(planifie: boolean, creneau: NomPassage | null, instant: Date): SortieAvantPassage | null {
  if (!planifie || creneauParis(instant) === creneau) return null;
  return { code: 1, journal: 'verrou obtenu après la fin du créneau : aucun passage', resume: '## Passage planifié : verrou tenu jusqu\'après le créneau, aucun passage\n' };
}

// Planifié non forcé : un passage planifié a-t-il déjà réussi dans ce créneau (lu après le verrou) ?
export async function creneauDejaReussi(db: Pick<Db, 'select'>, instant: Date): Promise<boolean> {
  return creneauDejaPasse((await requetePassagesPlanifies(db, debutFenetrePlanifies(instant))).map((r) => r.debut), instant);
}

// --- Passage `manuels` ---

// Le passage lancé par l'application : réconciliation des envois tentés, puis envois manuels, puis gestes de H12 b confirmés dans l'application
// (lot D). L'objet reçu ne porte que ces trois appels (et les comptes) : ni apresDecision ni executerDus, donc aucun envoi AUTOMATIQUE. Invariant
// amendé par H12 b (conception `h12/ecritures.md` §6.1) : seules partent ici, en plus des messages de l'équipe, les réponses d'un geste sous la porte
// de ce geste (core/gestes.ts porteReponseGeste : position « à confirmer », envoi manuel ouvert et clic d'une personne qui a vu le texte). Le contrôle
// du disjoncteur ne s'y ajoute pas : il protège les envois automatiques, un message manuel ou un geste confirmé est une décision humaine.
// Réclamations des campagnes `message` à case cochée (L9, voie B, décision de Brow.X du 2026-12-15) : après la réconciliation, avant les envois manuels
// (le F1 d'abord, comme F1 puis T2) ; la porte est `mode_cron` et le flux 1, jamais le mode de ce passage (jobs/actions.ts reclamationsCampagnes).
export async function executerManuelsSeuls(ecriture: Pick<Ecriture, 'reconcilier' | 'traiterManuels' | 'traiterGestes' | 'comptes' | 'reclamationsCampagnes' | 'traiterTicketsManuels'>): Promise<Record<string, number>> {
  await ecriture.reconcilier();
  await ecriture.reclamationsCampagnes?.();
  await ecriture.traiterManuels();
  await ecriture.traiterTicketsManuels?.(); // FIL-FUTURLOG-1218 : messages de l'équipe à Futurlog
  await ecriture.traiterGestes();
  return { manuels_seulement: 1, ...ecriture.comptes };
}

// Clôture du passage manuels : aucun curseur. Une exception d'envoi non écrite met le passage en échec, comme clotureDuPassage.
export function clotureManuelsSeuls(comptes: Record<string, number>): BilanPassage {
  return (comptes.exception_non_ecrite ?? 0) > 0 ? { statut: 'echec', comptes, erreur: 'exception_non_ecrite' } : { statut: 'reussi', comptes };
}

// --- Résumé ---

export function resumeMarkdown(comptes: Record<string, number>, statut: string, mode: ModePassage | 'manuels' | 'fil' | 'campagne'): string {
  const routes = Object.entries(comptes).filter(([k]) => k.startsWith('route_')).sort();
  const autres = Object.entries(comptes).filter(([k]) => !k.startsWith('route_') && !k.startsWith('aujourdhui_')).sort();
  return [
    `## Passage en ${mode} : ${statut}`,
    '',
    '| Route | Décisions | Aujourd\'hui |',
    '| --- | ---: | ---: |',
    ...routes.map(([k, n]) => `| ${k.slice(6)} | ${n} | ${comptes[`aujourdhui_${k.slice(6)}`] ?? 0} |`),
    '',
    '| Compte | Valeur |',
    '| --- | ---: |',
    ...autres.map(([k, n]) => `| ${k} | ${n} |`),
    '',
  ].join('\n');
}

// --- Branchements réels ---

export function stockageReel(db: Db): Stockage {
  return {
    spam: depotSpam(db),
    etatDuFil: (filId) => etatDuFil(db, filId),
    ecrireEtat: (filId, etat, dernierMessage, historyId) => ecrireEtatFil(db, filId, etat, dernierMessage, historyId),
    compterEchec: (filId) => compterEchec(db, filId),
    numerosDuDemandeur: (hache, depuis, saufMessage) => numerosDuDemandeur(db, hache, depuis, saufMessage),
    async autreCasSurCommande(filId, numero, depuis) {
      return (await requeteAutreCas(db, filId, numero, depuis)).length > 0;
    },
    envoisDuFil: (filId) => envoisDuFil(db, filId),
    envoisRecents: (hache, commandes, depuis, filId, citees) => envoisRecents(db, hache, commandes, depuis, filId, citees),
    ticketF1: (commandes) => ticketF1(db, commandes),
    // Lecture groupée puis upsert groupé : store/db.ts observe une commande à la fois, trop lent pour ≈ 3 700 commandes.
    // La fusion est celle de store/db.ts (fusionnerObservation).
    async observer(vues, instant) {
      const paires = new Map<string, PaireObservation>();
      for (let i = 0; i < vues.length; i += 500) {
        const lot = vues.slice(i, i + 500);
        const anciennes = await db.select().from(observationsColis).where(inArray(observationsColis.commande, lot.map((v) => v.commande)));
        const parCommande = new Map<string, Observation>(anciennes.map((o) => [o.commande, o]));
        const nouvelles = lot.map((v) => {
          const ancienne = parCommande.get(v.commande) ?? null;
          const nouvelle = fusionnerObservation(ancienne, v, instant);
          paires.set(v.commande, { ancienne, nouvelle });
          return nouvelle;
        });
        if (nouvelles.length === 0) continue;
        await db.insert(observationsColis).values(nouvelles).onConflictDoUpdate({
          target: observationsColis.commande,
          set: {
            etat: sqlBrut`excluded.etat`, colise: sqlBrut`excluded.colise`, premiereVue: sqlBrut`excluded.premiere_vue`,
            derniereVue: sqlBrut`excluded.derniere_vue`, etatDepuis: sqlBrut`excluded.etat_depuis`, coliseDepuis: sqlBrut`excluded.colise_depuis`,
            etatAvantVuLe: sqlBrut`excluded.etat_avant_vu_le`, livreeVueLe: sqlBrut`excluded.livree_vue_le`,
          },
        });
      }
      return paires;
    },
    garderEtatsFuturlog: (lignes) => garderEtatsFuturlog(db, lignes),
    alertes: {
      lire: () => lireMemoireAlertes(db),
      garder: (m, maintenant) => garderMemoireAlertes(db, m, maintenant),
      garderErreurs: (numeros, maintenant) => garderErreurs(db, numeros, maintenant),
    },
    rattacherMailFuturlog: (m, ctx) => rattacherMailFuturlog(db, m, ctx),
    cibleSuiteFuturlog: (id) => cibleSuiteFuturlog(db, id),
    demandeOuverte: (q, maintenant) => demandeOuverte(db, q, maintenant),
    ticketsASuivre: (maintenant) => ticketsASuivre(db, maintenant),
    reglagesFuturlog: () => lireReglagesFuturlog(db),
    blocagesRelance: (filId) => lireBlocagesRelance(db, filId),
    validationDuFil: (filId) => validationDuFil(db, filId),
    conversationDuFil: (filId) => conversationDuFil(db, filId, new Date()),
    derniereDemandeDuFil: (filId, message) => derniereDemandeDuFil(db, filId, message),
    reclamationsOuvertes: (commandes) => reclamationsOuvertes(db, commandes),
    ticketsDesCommandes: (commandes) => ticketsDesCommandes(db, commandes, new Date()),
    equipeDerniereAilleurs: (hache, filId, depuis) => equipeDerniereAilleurs(db, hache, filId, depuis),
    conversationsReprises: (hache, filId, depuis, cite, limite) => conversationsReprises(db, hache, filId, depuis, cite, limite),
    retoursDesCommandes: (numeros) => retoursDesCommandes(db, numeros),
    titresProduits: () => titresProduits(db),
    stockDuProduit: (produitId) => stockDuProduit(db, produitId),
    nosEnvoisDuFil: (filId) => nosEnvoisDuFil(db, filId),
    ecrireDernierAuteur: (filId, auteur, le) => ecrireDernierAuteur(db, filId, auteur, le),
    exceptionRebond: (d) => ecrireExceptionRebond(db, d),
    filsARelire: (candidats, limite, maintenant) => filsARelire(db, candidats, limite, maintenant),
    filsReprisEnAttente: (limite, maintenant, demande) => filsReprisEnAttente(db, limite, maintenant, demande),
    async ecarter(e) {
      await db.insert(ecartesTable).values(e).onConflictDoNothing({ target: [ecartesTable.filId, ecartesTable.messageGmail] });
    },
    // Rejeu (etat null) : la décision seule. Sinon décision, état du fil et dossier dans une seule transaction.
    async enregistrer(d, etat, rattachement) {
      if (etat === null) return enregistrerDecision(db, d);
      return enregistrerEtRattacher(db, d, etat, rattachement);
    },
  };
}

export async function sourcesReelles(c: Config, db?: Db): Promise<Sources> {
  const gmail = await accessToken(c.GOOGLE_REFRESH_TOKEN, c.GOOGLE_CLIENT_ID, c.GOOGLE_CLIENT_SECRET);
  const shopify = { handle: c.SHOPIFY_STORE_HANDLE, clientId: c.SHOPIFY_CLIENT_ID, clientSecret: c.SHOPIFY_CLIENT_SECRET, version: c.SHOPIFY_API_VERSION };
  // Lectures réessayées une fois et notées dans « Aujourd'hui » si elles échouent encore (store/reprises-api.ts lectureAvecReprise) ; écritures jamais.
  const lecture = <T>(source: 'shopify' | 'futurlog', objet: string, lire: () => Promise<T>): Promise<T> => lectureAvecReprise(db, { source, operation: 'lecture', objet }, lire);
  const { jeton } = await lecture('shopify', 'acces', () => obtenirJeton(shopify));
  const futurlog = { baseUrl: c.FUTURLOG_API_BASE_URL, merchantCode: c.FUTURLOG_MERCHANT_CODE, login: c.FUTURLOG_LOGIN, apiKey: c.FUTURLOG_API_KEY };
  const claude = createClient(c.ANTHROPIC_API_KEY);
  return {
    listerFils: (q) => listThreads(gmail, q),
    spam: {
      lister: () => listerMessages(gmail, REQUETE_SPAM, PAGES_SPAM, PAR_PAGE_SPAM),
      lireFil: (id) => getThreadAvecSpam(gmail, id),
      sortir: (messageId) => sortirSpamReel(gmail, messageId), // jobs/actions.ts, seul module d'écriture
      envoyeParNous: async (id) => (await listerMessages(gmail, `rfc822msgid:${id.slice(1, -1)} in:sent`, 1, 1)).messages.length > 0,
    },
    alertes: {
      lister: async () => (await listerMessages(gmail, REQUETE_ALERTES, 1, PAR_PAGE_ALERTES)).messages.map((m) => m.id),
      lire: (id) => getMessage(gmail, id),
    },
    // Nos brouillons de test (DRAFT, ligne de test) ne sont ni l'équipe ni la cliente : sans ce filtre, le fil passerait HUMAIN.
    // FILS-GARDES-1215 : chaque fil lu est gardé en base (store/fils-gardes.ts) ; l'application le lit sans Gmail.
    // La garde ne lève jamais : la décision ne dépend pas d'elle.
    lireFil: (id) => getThread(gmail, id).then(async (f) => { if (db !== undefined) await garderFils(db, [f]); return sansNosBrouillons(f); }),
    lireExpeditions: (depuis) => lecture('futurlog', 'expeditions', () => lireExpeditions(futurlog, depuis)),
    lireErreursCommandes: () => lecture('futurlog', 'erreurs_commandes', () => lireErreursCommandes(futurlog)),
    commandeParNom: (nom) => lecture('shopify', 'commandes', () => commandeParNom(shopify, jeton, nom)),
    commandesDuClient: (email, maintenant) => lecture('shopify', 'commandes', () => commandesDuClient(shopify, jeton, email, maintenant)),
    clientsDesCommandes: (numeros) => lecture('shopify', 'commandes', () => clientsDesCommandes(shopify, jeton, numeros)),
    clientParNom: (nom) => clientParNomExact(shopify, jeton, nom),
    clientParTelephone: (telephone) => clientParTelephone(shopify, jeton, telephone),
    classifierA: (e) => classifieurA(claude, e),
    classifierB: (e) => classifieurB(claude, e),
    classifierSuite: (e) => classifieurSuite(claude, e),
    choisirModele: (message, liste) => choisirModele(claude, message, liste),
    choisirRecours: choisirRecours(claude),
    suiviDeCommande: (numero, signal) => suiviDeCommande(shopify, jeton, numero, { essais: 1, signal }),
    montantsDeCommande: (numero) => montantsDeCommande(shopify, jeton, numero, { essais: 2 }),
    lirePiece: (messageId, attachmentId, max) => getAttachment(gmail, messageId, attachmentId, max),
    clientPieces: claude,
    lireSuiviColisPrive: (numeroSuivi, lien) => lireSuiviColisPrive(numeroSuivi, { lien }),
  };
}

function ecrireResume(texte: string): void {
  const fichier = process.env.GITHUB_STEP_SUMMARY;
  if (!fichier) return;
  try {
    appendFileSync(fichier, `${texte}\n`);
  } catch {
    console.error('résumé GitHub non écrit');
  }
}

// Dépendances du passage `manuels` : tout ce qui touche la base ou Gmail passe par elles, pour que le test exerce le vrai enchaînement sur des doublures.
export interface DepsManuels {
  demarrer(comptes: Record<string, number>): Promise<number>;
  ouvrirEcriture(passageId: number): Promise<Pick<Ecriture, 'reconcilier' | 'traiterManuels' | 'traiterGestes' | 'comptes' | 'reclamationsCampagnes' | 'traiterTicketsManuels'>>;
  clore(passageId: number, bilan: BilanPassage, controles: () => Promise<string[]>): Promise<void>;
  controles(): Promise<string[]>;
  resume(texte: string): void;
}

// Passage `manuels` : la ligne `passages` porte `manuels_seulement` dès son ouverture (veille, disjoncteur et tableau l'écartent même tué en cours de route).
// Aucune lecture de fils, de Shopify ni de Futurlog : seuls reconcilier et traiterManuels (Gmail, par jobs/actions.ts) sont atteints.
export async function executerPassageManuels(d: DepsManuels): Promise<number> {
  let comptes: Record<string, number> = { manuels_seulement: 1 };
  const passageId = await d.demarrer(comptes);
  let ecriture: Awaited<ReturnType<DepsManuels['ouvrirEcriture']>> | null = null;
  try {
    ecriture = await d.ouvrirEcriture(passageId);
    comptes = await executerManuelsSeuls(ecriture);
    const bilan = clotureManuelsSeuls(comptes);
    await d.clore(passageId, bilan, d.controles);
    console.log(`passage ${passageId} (manuels seulement) : ${bilan.statut === 'reussi' ? 'réussi' : 'en échec (exception non écrite)'}`);
    console.log(`comptes : ${JSON.stringify(comptes)}`);
    d.resume(resumeMarkdown(comptes, bilan.statut === 'reussi' ? 'réussi' : 'en échec, exception non écrite', 'manuels'));
    return bilan.statut === 'reussi' ? 0 : 1;
  } catch (e) {
    comptes = { ...comptes, ...ecriture?.comptes };
    await d.clore(passageId, { statut: 'echec', comptes, erreur: e }, d.controles);
    console.error(`passage ${passageId} en échec : ${erreurCourte(e)}`);
    d.resume(resumeMarkdown(comptes, `en échec (${erreurCourte(e)})`, 'manuels'));
    return 1;
  }
}

// Dépendances de main (H0.1) : tout ce qui sort du service ou touche la base passe par elles. DEPS_PASSAGE_REELLES compose les vrais connecteurs ;
// les parcours de bout en bout (jobs/parcours) passent des faux qui gardent les dépôts réels, avec la même composition de production.
export interface DepsPassage {
  ouvrirBase(c: Config): ReturnType<typeof ouvrir>;
  sources(c: Config, db?: Db): Promise<Sources>;
  brouillons(db: Db, c: Config): Promise<(c: ContexteDecision) => Promise<void>>;
  ecriture(db: Db, c: Config, mode: Parameters<typeof ecritureReelle>[2], passage: { passageId: number; versionRouteur: string; uneConversation?: boolean }, reponseBase?: ClientEnquete | null): Promise<Ecriture>;
  diffusion(db: Db, c: Config): ReturnType<typeof diffusionReelle>;
  claude(c: Config): ClientEnquete;
  resume(texte: string): void;
  portail?: typeof configPortailDeEnv; // configuration du portail MyFuturLog ; absente : lue dans l'environnement (tests : faux fetch)
  // STOCKS-RETOURS-1202 : lecteurs des retours et des stocks Futurlog (lecture seule) pour l'application ; absents : aucun relevé (tests et parcours).
  logistique?(c: Config): LecteursLogistique | null;
}

const gmailDe = (c: Config) => ({ boite: c.SAV_MAILBOX, refreshToken: c.GOOGLE_REFRESH_TOKEN, clientId: c.GOOGLE_CLIENT_ID, clientSecret: c.GOOGLE_CLIENT_SECRET });

export const DEPS_PASSAGE_REELLES: DepsPassage = {
  ouvrirBase: (c) => ouvrir(c.DATABASE_URL),
  sources: (c, db) => sourcesReelles(c, db),
  brouillons: (db, c) => brouillonsReels(db, gmailDe(c)),
  ecriture: (db, c, mode, passage, reponseBase) => ecritureReelle(db, {
    ...gmailDe(c),
    futurlog: { baseUrl: c.FUTURLOG_API_BASE_URL, merchantCode: c.FUTURLOG_MERCHANT_CODE, login: c.FUTURLOG_LOGIN, apiKey: c.FUTURLOG_API_KEY },
    shopify: { handle: c.SHOPIFY_STORE_HANDLE, clientId: c.SHOPIFY_CLIENT_ID, clientSecret: c.SHOPIFY_CLIENT_SECRET, version: c.SHOPIFY_API_VERSION },
  }, mode, passage, undefined, reponseBase),
  diffusion: (db, c) => diffusionReelle(db, gmailDe(c)),
  claude: (c) => createClient(c.ANTHROPIC_API_KEY),
  resume: ecrireResume,
  logistique: (c) => lecteursReels(
    { baseUrl: c.FUTURLOG_API_BASE_URL, merchantCode: c.FUTURLOG_MERCHANT_CODE, login: c.FUTURLOG_LOGIN, apiKey: c.FUTURLOG_API_KEY },
    { handle: c.SHOPIFY_STORE_HANDLE, clientId: c.SHOPIFY_CLIENT_ID, clientSecret: c.SHOPIFY_CLIENT_SECRET, version: c.SHOPIFY_API_VERSION },
  ),
};

function passageManuelsSeuls(base: ReturnType<typeof ouvrir>, config: Config, d: DepsPassage): Promise<number> {
  return executerPassageManuels({
    demarrer: (comptes) => demarrerPassage(base.db, 'ombre', false, comptes),
    ouvrirEcriture: async (passageId) => d.ecriture(base.db, config, 'ombre', { passageId, versionRouteur: versionDuRouteur(undefined, await empreinteConfiguration(base.db)) }),
    clore: (passageId, bilan, controles) => clorePuisControler(() => clorePassage(base.db, passageId, bilan), null, controles, d.resume),
    controles: async () => {
      const diffusion = d.diffusion(base.db, config);
      return controlesDeFin(depotDisjoncteurReel(base.db), () => diffuserAlertes(diffusion.depot, diffusion.outils), new Date());
    },
    resume: d.resume,
  });
}

// REDACTION-ENVOI-1220 (Brow.X, 2026-12-20 : « en fall back avec escalation ») : voie C du passage réel, posée seulement si `redaction_envoi` vaut `envoi`
// (relu ici ; illisible : fermé), en passage `envoi` seulement (aucun appel quand rien ne peut partir), hors rejeu et hors campagne, avec un client Claude, la migration 0062 appliquée et le plafond mensuel lisible et non
// atteint. Plafonds de la rédaction (`redaction_max_jour`, par passage) et disjoncteur : ceux de l'ombre (core/redaction.ts compteurRedaction). Chaque appel
// écrit sa ligne appels_ia ; la rédaction garde sa ligne `redactions` (clé : fil, rang, `passage-<id>`) ; l'id rendu est celui d'une ligne envoyable.
// Ressources de la voie C du passage réel, partagées par la rédaction des exceptions et la suite d'une réponse de Futurlog (un seul compteur du jour).
// undefined : voie C fermée (mode, rejeu, campagne, réglage, tables, budget, lecture illisible).
interface VoieCDuPassage { client: ClientEnquete; depot: ReturnType<typeof depotRedaction>; compteur: ReturnType<typeof compteurRedaction>; base: string | undefined; index: ReturnType<typeof indexerModeles>; maxJour: number }
async function voieCDuPassage(
  db: Db, client: ClientEnquete | null, o: { passageId: number; mode: ModePassage; rejeu: number | null; campagne: number | null },
): Promise<VoieCDuPassage | undefined> {
  if (o.mode !== 'envoi' || o.rejeu !== null || o.campagne !== null || client === null) return undefined;
  if (!(await reglagesRedactionEnvoi(db)).ouvert) return undefined;
  const reglages = await reglagesRedactionEnvoi(db);
  let compteur: ReturnType<typeof compteurRedaction>;
  try {
    if (!(await tablesRedactionPresentes(db))) return undefined;
    if (await lireCouts(db, new Date()).then((c) => c.etat === 'atteint', () => true)) return undefined;
    compteur = compteurRedaction(await appelsRedactionDuJour(db, new Date()), (await lireReglagesRedaction(db)).maxJour);
  } catch {
    return undefined; // lecture illisible : fermé, la voie C ne part pas (les exceptions restent à l'équipe)
  }
  const depot = depotRedaction(db, (usage, modele, jetons) => enregistrerAppel(db, { usage, modele, jetons, passageId: o.passageId }));
  // Connaissances du rédacteur et du juge, comme en ombre (jobs/ombre-humain.ts) : fiches générales de la base et réponses types proches du message
  // (MODELES-PROCHES-1219, lues en premier). Une lecture en échec : sans ce bloc (le juge refuse alors ce qui n'est pas étayé : l'équipe).
  const base = await blocFichesRedaction(db);
  const index = indexerModeles(CODES_MODELE.filter((code) => !estCodeTicket(code) && !(estCodeNouveau(code) && estTicketNouveau(code))).flatMap((code) => { try { return [{ code, md: lireMd(fichierDuModele(code)) }]; } catch { return []; } }));
  return { client, depot, compteur, base, index, maxJour: reglages.maxJour };
}

// FACTURE-SERVICE-0101 : même porte qu'un envoi du sujet Facture (`mode_facture`, disjoncteur, interrupteur) ; illisible : fermé.
const facturesOuvertes = (db: Db): Promise<boolean> => reglagesAvantEcriture(db, 'facture').then(reglagesOuverts, () => false);

export async function redactionEnvoiDuPassage(
  db: Db, client: ClientEnquete | null, o: { passageId: number; mode: ModePassage; rejeu: number | null; campagne: number | null; choix?: (c: ChoixRecu & { filId: string }) => void }, voie?: VoieCDuPassage | undefined,
): Promise<ParametresPassage['redactionEnvoi']> {
  const v = voie ?? await voieCDuPassage(db, client, o);
  if (v === undefined) return undefined;
  const { depot, compteur, base, index } = v;
  return async (c) => {
    // ESCALIER-REDACTION-1222 : fil repris par l'équipe (échanges posés) : clé `reprise-passage-<id>` (seule une telle ligne passe le gel, jobs/actions.ts),
    // demande relue comme un premier message (preparerReprise), échanges remis au rédacteur et au juge, jamais apprise comme modèle.
    const reprise = c.echanges === undefined ? null : preparerReprise(c.sortie, c.entree);
    if (reprise !== null && 'nonTentee' in reprise) {
      c.compter(`redaction_non_tentee_${reprise.nonTentee}`);
      return null;
    }
    // UNE-REPONSE-PAR-DEMANDE-1229 : lu par le rédacteur et par le juge ; un texte qui en dépend n'est jamais appris.
    const lus = c.memeDemande === undefined ? undefined : { echanges: c.memeDemande.echanges, nouvelle: c.memeDemande.nouvelle };
    const simulation = { filId: c.filId, rang: c.rang, versionOmbre: `${reprise === null ? '' : PREFIXE_REPRISE}passage-${o.passageId}${suffixeFilsRelus([...new Set([...(c.filsRelus ?? []), ...(c.memeDemande?.fils ?? [])])])}` };
    const modeles = blocModelesProches(index, `${c.message.objet} ${stripQuoted(c.message.texte)}`)?.texte;
    const ancre: { commande?: string; ticket?: TicketService } = {};
    await traiterRedaction(depot, v.client, {
      ...(lus === undefined ? {} : { lus, sansApprentissage: true }),
      ...(reprise === null ? { sortie: c.sortie, apres: c.apres, entree: c.entree } : { sortie: reprise.sortie, entree: reprise.entree, echanges: c.echanges!, sansApprentissage: true, ...(c.numerosAvant === undefined ? {} : { numerosAvant: c.numerosAvant }) }),
      message: c.message, texte: stripQuoted(c.message.texte), noms: c.noms, simulation, envoi: true, ...(c.commandeSeule === undefined ? {} : { commandeSeule: c.commandeSeule }), ...(c.commandePiece === undefined ? {} : { commandePiece: c.commandePiece }), ...(c.suiviReconnu === true ? { suiviReconnu: true } : {}),
      ...(base === undefined ? {} : { base }), ...(modeles === undefined ? {} : { modeles }),
    }, compteur, c.compter, {
      factures: await facturesOuvertes(db),
      commandeAncree: (n) => { ancre.commande = n; },
      choix: (x) => o.choix?.({ ...x, filId: c.filId }), // CHOIX-CLIENTE-1225 : fiche préparée après les décisions, même si la réponse est retenue
      ticket: async (t) => {
        const permis = await ticketServicePermis(db, t, new Date()).catch(() => 'en_echec' as const);
        c.compter(`ticket_service_${t.motif}_${permis}`);
        if (permis !== 'permis') return false;
        ancre.ticket = t;
        return true;
      },
      retours: async (n) => { // FAITS-RETOUR-1223, COLIS-REVENU-1231
        const etat = etatDesRetours((await retoursDesCommandes(db, [n])).get(n) ?? [], new Date());
        return etat === 'arrive' && await colisRevenu(db, n) ? 'non_remis' : etat;
      },
      nonRetire: async (n) => { // COLIS-NON-RETIRE-1228 : encore en route vers l'entrepôt, sous le n° de suivi de l'aller
        const lus = (await retoursDesCommandes(db, [n])).get(n) ?? [];
        return etatDesRetours(lus, new Date()) === 'en_route' && retourNonRetire(lus, (await requeteEtatsFuturlog(db, [n])).flatMap((x) => x.expeditions));
      },
    });
    const l = await lireRedactionDeSimulation(db, simulation);
    if (l === null) return null;
    const refus = redactionEnvoyable(l) ?? (attenteRepetee(l, lus?.echanges ?? c.echanges) ? 'attente_repetee' : null);
    if (refus !== null) c.compter(`redaction_envoi_refuse_${refus}`);
    return refus === null ? { id: l.id, ...ancre } : null;
  };
}

// PREUVES-FUTURLOG-1225 : passage réel seulement ; messages à Futurlog ouverts (réglage relu à l'instant).
export function preuvesDuPassage(db: Db, o: { mode: ModePassage; rejeu: number | null; campagne: number | null }): ParametresPassage['transmettrePreuves'] {
  if (o.mode !== 'envoi' || o.rejeu !== null || o.campagne !== null) return undefined;
  return async (outils, maintenant) => {
    const r = await reglagesEnvoiManuel(db);
    if (r.actif && !r.arret) await transmettrePreuves(db, outils, maintenant);
  };
}

// SUITE-FUTURLOG-1222 : rédaction et planification de la suite à la cliente après une réponse de Futurlog (ParametresPassage.suiteFuturlog). Une rédaction
// par e-mail de Futurlog (clé `reprise-futurlog-<id du mail>`, jamais rejouée) ; envoyable seulement si contrôles, juge sans réserve et aucun marqueur ;
// ligne `REDACTION:<id>` sous le plafond du jour, répondant au dernier message de la cliente.
export function suiteFuturlogDuPassage(db: Db, v: VoieCDuPassage | undefined, o: { passageId: number; boite: string }): ParametresPassage['suiteFuturlog'] {
  if (v === undefined) return undefined;
  return async (c) => {
    const simulation = { filId: c.cible.filId, rang: 1, versionOmbre: `${PREFIXE_SUITE_FUTURLOG}${c.cible.cle}` };
    const gardee = await lireRedactionDeSimulation(db, simulation);
    // Déjà rédigée : rien de plus, sauf un texte que le plafond du jour a retenu (aucune ligne d'envoi ne le porte) : il reste dû tant que rien ne s'est écrit depuis.
    if (gardee !== null) {
      const [ligne] = await db.select({ id: envoisTable.id }).from(envoisTable).where(eq(envoisTable.redactionId, gardee.id)).limit(1);
      if (ligne !== undefined || redactionEnvoyable(gardee) !== null) return c.compter('suite_futurlog_deja_redigee');
      return planifier(gardee);
    }
    const modeles = blocModelesProches(v.index, `${c.message.objet} ${stripQuoted(c.message.texte)}`)?.texte;
    await redigerSuiteFuturlog(v.depot, v.client, {
      message: { objet: c.message.objet, texte: stripQuoted(c.message.texte) }, echanges: c.echanges, noms: c.noms, simulation,
      ...(v.base === undefined ? {} : { base: v.base }), ...(modeles === undefined ? {} : { modeles }),
    }, v.compteur, c.compter);
    const l = await lireRedactionDeSimulation(db, simulation);
    if (l === null) return c.compter('suite_futurlog_non_redigee');
    return planifier(l);

    async function planifier(x: NonNullable<Awaited<ReturnType<typeof lireRedactionDeSimulation>>>): Promise<void> {
      const refus = redactionEnvoyable(x);
      if (refus !== null) return c.compter(`suite_futurlog_refuse_${refus}`);
      if (!ditUneNouvelle(x.gabarit!)) return c.compter('suite_futurlog_refuse_sans_nouvelle');
      if (corpsRedaction(x.gabarit!, null, c.cible.commande, []) === null) return c.compter('suite_futurlog_rendu');
      const depuis = await c.ecritDepuis?.() ?? null;
      if (depuis !== null) return c.compter(`suite_futurlog_${depuis}`);
      const id = await planifierLigneRedaction(db, {
        passageId: o.passageId, decisionId: c.cible.decisionId, filId: c.cible.filId, messageGmail: c.messageGmail, messageId: nouveauMessageId(o.boite),
        demandeurHache: c.cible.demandeurHache, commande: c.cible.commande, auPlusTot: new Date(), transporteur: null, colis: null, prenomHache: null, redactionId: x.id,
      }, v!.maxJour, new Date(), codeRedactionDe(x));
      c.compter(id === 'plafond' ? 'suite_futurlog_plafond_jour' : id === null ? 'suite_futurlog_non_replanifiee' : 'suite_futurlog_planifiee');
    }
  };
}

export async function main(argv: string[], env: Record<string, string | undefined> = process.env, d: DepsPassage = DEPS_PASSAGE_REELLES): Promise<number> {
  const maintenant = new Date();
  const config = lireConfig(env);
  exigerCleHachage(); // clé trop courte ou au modèle : arrêt avant tout appel, plutôt qu'un échec par fil
  const choix = lireMode(argv, env);
  const rejeu = lireRejeu(argv, env);
  const filCible = lireFilCible(argv, env, choix);
  const campagneCible = lireCampagneCible(argv, env, choix);
  if (rejeu !== null && choix === 'envoi') throw new Error('rejeu : mode envoi refusé (un rejeu n\'écrit jamais dehors)');
  // manuels, courant, fil : lancés par l'application, hors filtre horaire, jamais planifiés.
  const { force, planifie } = cadrageDuLancement(choix, argv, env);
  const passage = creneauParis(maintenant);
  if (passage === null && !force) {
    console.log('hors créneau (11 h et 19 h 30 du dimanche au vendredi, heure de Paris) : aucun passage');
    return 0;
  }
  const base = d.ouvrirBase(config);
  let apresVerrou: (() => Promise<unknown>) | null = null;
  try {
    const sansVerrou = await prendreVerrouDuPassage(choix, () => verrouiller(base.sql));
    if (sansVerrou !== null) {
      (sansVerrou.code === 0 ? console.log : console.error)(sansVerrou.journal);
      if (sansVerrou.resume !== null) d.resume(sansVerrou.resume);
      return sansVerrou.code;
    }
    try {
      const horsCreneau = creneauApresVerrou(planifie, passage, new Date());
      if (horsCreneau !== null) {
        console.error(horsCreneau.journal);
        d.resume(horsCreneau.resume!);
        return horsCreneau.code;
      }
      if (await lireInterrupteur(base.db)) {
        console.log("interrupteur d'arrêt actif : aucun passage");
        d.resume(`## Passage ${choix === 'cron' ? 'planifié' : (LANCES_PAR_APPLICATION as readonly string[]).includes(choix) ? choix : `en ${choix}`} : interrupteur d'arrêt actif\n`);
        return 0;
      }
      // Migrations seulement quand le passage tourne, sur la connexion qui tient le verrou. Base neuve : l'interrupteur se lit
      // dans une table de la première migration, appliquée à l'installation par store/migrer.ts.
      await appliquerMigrations(base.db);
      if (choix === 'manuels') return await passageManuelsSeuls(base, config, d);
      // Campagne : seules ses cibles encore sans issue (store/campagnes.ts). Inconnue ou d'un autre type : échec, aucune lecture ; rien à relancer : 0.
      let ciblesCampagne: string[] | null = null;
      if (campagneCible !== null) {
        const [c] = await requeteTypeCampagne(base.db, campagneCible);
        if (c === undefined || c.type !== 'relance') throw new Error('campagne : inconnue ou pas une relance');
        ciblesCampagne = (await requeteCiblesARelancer(base.db, campagneCible)).map((r) => r.filId);
        if (ciblesCampagne.length === 0) {
          console.log(`campagne ${campagneCible} : aucune cible à relancer`);
          d.resume(`## Passage campagne : aucune cible à relancer\n`);
          return 0;
        }
      }
      // Réglages lus après le verrou et l'interrupteur ; valeur inconnue : erreur, aucun passage (jamais un mode supposé).
      // Planifié (cron, déclencheur externe) et non forcé : un seul passage réussi par créneau (le lancement manuel ne bloque rien).
      if (planifie && await creneauDejaReussi(base.db, new Date())) {
        console.log('un passage planifié a déjà réussi dans ce créneau : aucun passage');
        d.resume('## Passage planifié : déjà réussi dans ce créneau\n');
        return 0;
      }
      const mode = await modeDuPassage(choix, () => lireModeCron(base.db));
      const modesFlux = await lireModesFlux(base.db);
      // Une seule version pour tout le passage, modèles et modes compris, lue après les migrations (table modeles_versions, 0013).
      // Lecture des pièces par l'IA : lue une seule fois par passage, cette valeur entre dans l'empreinte et règle le passage.
      // Réglages de décision (pièces, manque par lignes, renvoi sur manque, moteur_envoi, brouillons, positions de réponse) : une seule lecture, la même fonction que l'ombre
      // (store/modeles.ts lireReglagesDuRouteur, R10B-OMBRE-REGLAGE) ; ils entrent dans l'empreinte (la décision change) ; valeur inconnue d'une position : la lecture lève
      // (aucun passage, jamais une position supposée).
      const reglages = await lireReglagesDuRouteur(base.db);
      const { piecesOuvertes, manqueParLignes, renvoiSurManque, moteurEnvoi, brouillonsOuverts } = reglages;
      const versionRouteur = versionDuRouteur(undefined, await empreinteConfiguration(base.db, undefined, piecesOuvertes, manqueParLignes, renvoiSurManque, moteurEnvoi, brouillonsOuverts, reglages.reglagesReponses, reglages));
      const plan = planDuPassage(choix, mode, rejeu);
      const passageId = await demarrerPassage(base.db, mode, planifie, plan.marqueur);
      // Lot V4 : moteur du passage réel (hors rejeu : le rejeu ne planifie rien). Codes validés, valeurs à renseigner et plafond mensuel lus une fois ; plafond illisible :
      // tenu pour atteint (aucun appel). Chaque appel écrit sa ligne appels_ia (usage `moteur`).
      const moteur = rejeu === null && moteurEnvoi ? moteurDuPassage({
        moteurEnvoi, valides: await codesValides(base.db), incomplets: await codesIncomplets(base.db, CATALOGUE.map((f) => f.code)),
        plafondMensuelAtteint: await lireCouts(base.db, new Date()).then((c) => c.etat === 'atteint', () => true),
        appelsJour: await appelsMoteurDuJour(base.db, new Date()).catch(() => Number.NaN),
      }, (x) => enregistrerAppel(base.db, { usage: 'moteur', modele: x.modele, jetons: x.usage, passageId })) : undefined;
      // Rejeu : marqué dès l'ouverture, pour qu'un passage arrêté en cours (décisions -rejeu déjà en base) le porte aussi.
      let comptes: Record<string, number> = rejeu === null ? { ...plan.marqueur } : { rejeu: 1, jours: rejeu };
      let ecriture: Ecriture | null = null;
      let ouverturesAvantEnvoi: string[] = []; // lignes du contrôle d'avant les envois dus, reprises dans le résumé de fin
      const controles = async (): Promise<string[]> => {
        const diffusion = d.diffusion(base.db, config);
        return [...ouverturesAvantEnvoi, ...await controlesDeFin(depotDisjoncteurReel(base.db), () => diffuserAlertes(diffusion.depot, diffusion.outils), new Date())];
      };
      try {
        const curseur = plan.curseur ? await lireCurseur(base.db, CLE_CURSEUR) : null;
        // LANGUE-CLIENTE-1230 : nos réponses traduites sont gardées telles que parties et relues ici dans leur texte français (règles écrites pour le français).
        const lues = await d.sources(config, base.db);
        const sources: Sources = { ...lues, lireFil: async (id) => nosReponsesEnFrancais(base.db, await lues.lireFil(id)) };
        // Brouillon ou envoi : un flux réglé en brouillon y reçoit ses brouillons (mode effectif, executerPassage).
        const brouillons = mode !== 'ombre' ? await d.brouillons(base.db, config) : undefined;
        // Jobs/actions.ts, seul module d'écriture, jamais en rejeu. Les envois MANUELS de l'application (lot L6) partent au début de tout passage non
        // rejeu, quel que soit son mode (une décision humaine, hors flux) ; les envois automatiques seulement en mode envoi : au début, envois
        // tentés réconciliés puis envois manuels puis envois dus ; planification à chaque décision ; envois dus de nouveau après les décisions.
        ecriture = rejeu === null ? await d.ecriture(base.db, config, mode, { passageId, versionRouteur, uneConversation: filCible !== null }, d.claude(config)) : null; // K8 : client de la réponse tirée de la base (position automatique)
        // Au début, sous le contrôle du disjoncteur pour les envois automatiques (comme à la fin) ; lignes du contrôle reprises au résumé.
        // Passage `fil` (plan.debut = controle en envoi, rien sinon) : ni réconciliation, ni envois manuels, ni envois dus d'autres fils.
        if (ecriture !== null && plan.debut === 'envoi') ouverturesAvantEnvoi = await debutDePassage(ecriture, () => controleAvantEnvoi(depotDisjoncteurReel(base.db), new Date()));
        else if (ecriture !== null && plan.debut === 'manuels') {
          // Revue de H13 : actions laissées en cours par un passage mort, reprises sous le verrou avant tout geste (sans la réconciliation des e-mails).
          await ecriture.reconcilierGestes?.();
          await ecriture.traiterManuels();
          await ecriture.traiterGestes(); // gestes de H12 b confirmés : sous leur porte, quel que soit le mode du passage
        }
        else if (ecriture !== null && plan.debut === 'controle') ouverturesAvantEnvoi = await controleAvantDecisionFil(() => controleAvantEnvoi(depotDisjoncteurReel(base.db), new Date()));
        // Après les envois manuels : les fils qui en ont encore un en attente, ou d'issue inconnue, ne sont pas décidés dans ce passage.
        const filsManuels = rejeu === null ? filsBloques(await requeteFilsManuelsEnAttente(base.db)) : undefined;
        const apresDecision = brouillons === undefined && ecriture === null ? undefined : async (c: ContexteDecision) => {
          await brouillons?.(c);
          await ecriture?.apresDecision(c);
        };
        // Lot IA-2 : enquête des exceptions (interrupteur enquete_active, absent = coupé : aucun appel), conseil en codes seulement.
        const claudeEnquete = d.claude(config);
        const suite = enquetesDuPassage(base.db, claudeEnquete, { passageId, maintenant }, {}, config.SAV_MAILBOX);
        const enquetes = suite.enquetes;
        // Lot IA-5 : propositions en ombre préparées par l'enquête, lancées après deverrouiller (finally ci-dessous).
        // REPONSE-PRETE-1216 : puis les réponses prêtes, seulement pour un passage ordinaire (ni rejeu, ni fil, ni campagne).
        const reponsesPretes = rejeu === null && filCible === null && campagneCible === null;
        apresVerrou = async () => {
          await proposerApresVerrou(base.db, passageId, suite);
          if (reponsesPretes) await reponsesPretesApresVerrou(base.db, passageId, claudeEnquete, config.SAV_MAILBOX);
          if (reponsesPretes && mode === 'envoi') await cloreSatisfaitesApresVerrou(base.db, passageId, claudeEnquete, config.SAV_MAILBOX);
        };
        // Import dynamique : le pont des avis (jobs/avis-fermants.ts) reste hors de la version du routeur.
        const avisLus = await (await import('./avis-fermants.ts')).consignesDuPassageReel(base.db, { rejeu, campagne: campagneCible });
        const voieC = await voieCDuPassage(base.db, claudeEnquete, { passageId, mode, rejeu, campagne: campagneCible });
        const avisFermants = avisLus === undefined ? {} : { consignes: avisLus };
        const choixRecus: (ChoixRecu & { filId: string })[] = [];
        const redactionEnvoi = await redactionEnvoiDuPassage(base.db, claudeEnquete, { passageId, mode, rejeu, campagne: campagneCible, choix: (c) => choixRecus.push(c) }, voieC);
        // REMBOURSEMENT-PREPARE-1222 : conversations relues où l'équipe a annoncé un remboursement ; la fiche à confirmer se prépare après les décisions.
        const annonces: AnnonceRemboursement[] = [];
        const rediger: typeof redactionEnvoi = redactionEnvoi === undefined ? undefined : (c) => {
          if (remboursementAnnonce(c.echanges)) annonces.push({ filId: c.filId, sansPort: remboursementAnnonceSansPort(c.echanges) });
          return redactionEnvoi(c);
        };
        const bilan = await executerPassage(sources, stockageReel(base.db), {
          boite: config.SAV_MAILBOX, maintenant, curseur, passageId, passage, versionRouteur, mode, modesFlux, apresDecision, rejeu, filsManuels, fil: filCible,
          ...parametresDesReglages(reglages), moteur,
          // AVIS-REEL-1220 : corrections fermantes de l'équipe (consignesDuPassageReel).
          ...avisFermants,
          // REDACTION-ENVOI-1220 : voie C du passage réel, seulement sous `redaction_envoi` = `envoi`, hors rejeu et campagne (redactionEnvoiDuPassage).
          redactionEnvoi: rediger,
          complementDocument: voieC === undefined ? undefined : (c) => deposerComplement(base.db, { ...c, passageId }),
          transmettrePreuves: preuvesDuPassage(base.db, { mode, rejeu, campagne: campagneCible }),
          suiteFuturlog: suiteFuturlogDuPassage(base.db, voieC, { passageId, boite: config.SAV_MAILBOX }),
          sousCategories: rejeu === null ? (c) => executerSousCategories(depotSousCategoriesReel(base.db), claudeEnquete, c) : undefined,
          lecturePieces: { active: piecesOuvertes, ecrireAppel: (a) => enregistrerAppel(base.db, { usage: 'pieces', modele: a.modele, jetons: a.jetons, passageId }),
            // AVIS-PIECES-1225 : ce que l'IA a relevé (codes), pour l'écran de l'équipe, jamais en ombre ni en rejeu.
            ...(rejeu === null && mode !== 'ombre' ? { avis: (piece, codes) => garderAvis(base.db, piece, { codes }) } : {}) },
          portail: () => releverPortail(base.db, (d.portail ?? configPortailDeEnv)(env), new Date(), console.log, filCible === null ? BORNES_PORTAIL : BORNES_PORTAIL_FIL),
          etape: (e) => noterEtape(base.db, passageId, e),
          fils: ciblesCampagne, enquetes,
        });
        await noterEtape(base.db, passageId, 'envois');
        // Campagne : l'issue de chaque cible lue, écrite avant la clôture (la campagne se clôt quand plus aucune cible n'attend).
        if (campagneCible !== null && bilan.issues) bilan.comptes.cibles_ecrites = await ecrireIssuesPassage(base.db, campagneCible, bilan.issues);
        const lireMontants = ecriture?.lireMontants;
        if (lireMontants !== undefined) {
          for (const a of annonces) {
            const issue = await preparerRemboursementAnnonce(base.db, a, { auteur: config.SAV_MAILBOX, lireMontants }).catch((e: unknown) => { console.error(`remboursement à préparer en échec : ${erreurCourte(e)}`); return 'en_echec'; });
            bilan.comptes[`remboursement_annonce_${issue}`] = (bilan.comptes[`remboursement_annonce_${issue}`] ?? 0) + 1;
          }
        }
        // CHOIX-CLIENTE-1225 : renvoi ou remboursement choisi par la cliente : fiche « à confirmer » (store/choix-cliente.ts).
        if (lireMontants !== undefined) {
          for (const c of choixRecus) {
            const issue = await preparerChoix(base.db, c, { auteur: config.SAV_MAILBOX, maintenant: new Date(), montants: lireMontants, lignes: async (n) => (await sources.commandeParNom(n))?.lignesSku ?? null })
              .catch((e: unknown) => { console.error(`choix de la cliente à préparer en échec : ${erreurCourte(e)}`); return 'en_echec'; });
            bilan.comptes[`choix_cliente_${issue}`] = (bilan.comptes[`choix_cliente_${issue}`] ?? 0) + 1;
          }
        }
        // LIVRAISON-APRES-REPONSE-1222 : colis livré après notre réponse, annoncé par les envois dus juste dessous (passage planifié ordinaire seulement).
        if (ecriture !== null && plan.dusApres && voieC !== undefined && filCible === null) {
          const compterLivraison = (cle: string): void => { bilan.comptes[cle] = (bilan.comptes[cle] ?? 0) + 1; };
          await annoncerLivraisons(base.db, { passageId, maintenant: new Date(), messageId: () => nouveauMessageId(config.SAV_MAILBOX), compter: compterLivraison })
            .catch((e: unknown) => { compterLivraison('livraison_annonce_en_echec'); console.error(`annonce de livraison en échec : ${erreurCourte(e)}`); });
        }
        // Disjoncteur (critères de classification) sur les décisions du passage AVANT les envois dus : ils relisent l'état avant chaque envoi.
        if (ecriture !== null && plan.dusApres) ouverturesAvantEnvoi = [...ouverturesAvantEnvoi, ...await executerDusSousControle(ecriture, () => controleAvantEnvoi(depotDisjoncteurReel(base.db), new Date()))];
        // ACTUALISER-TRAITE-1223 : la réponse décidée par le passage `fil` part tout de suite (celle de cette conversation seule), sous le même contrôle.
        if (ecriture !== null && filCible !== null && plan.debut === 'controle') ouverturesAvantEnvoi = [...ouverturesAvantEnvoi, ...await executerDusSousControle(ecriture, () => controleAvantEnvoi(depotDisjoncteurReel(base.db), new Date()), console.log, { fil: filCible })];
        // Gestes de H12 b, second appel après les décisions (conception §6.1) : un clic donné pendant ce passage (le passage `manuels` qu'il lance trouve
        // le verrou pris et s'arrête) n'attend pas le créneau suivant. Passages `fil` et `campagne` exclus : ils ne touchent aucun autre fil.
        // Réunion du 21/12 (dossier resté 1 h 30 « en cours d'envoi ») : un message de l'équipe écrit PENDANT ce passage (son passage `manuels` a trouvé le
        // verrou pris et s'est arrêté) part maintenant, pas au créneau suivant. Mêmes contrôles (executerUnManuel : fil relu, jamais deux réponses).
        if (ecriture !== null && (plan.debut === 'envoi' || plan.debut === 'manuels')) await ecriture.traiterManuels();
        if (ecriture !== null && (plan.debut === 'envoi' || plan.debut === 'manuels')) await ecriture.traiterGestes({ apresDecisions: bilan.reussi }); // lecture partielle : un « finalement je la garde » a pu échapper, aucune annulation sans clic
        // FIL-FUTURLOG-1218 : messages de l'équipe à Futurlog restés en attente (passage `manuels` arrêté par le verrou), mêmes passages que les gestes.
        if (ecriture !== null && (plan.debut === 'envoi' || plan.debut === 'manuels')) await ecriture.traiterTicketsManuels?.();
        // Relances des réclamations Futurlog (décision de Brow.X du 2026-11-30, jobs/actions.ts relancerFuturlog) : après les décisions, donc après la lecture des
        // e-mails et le relevé du portail de ce passage ; mêmes passages que les gestes (jamais en rejeu, ni pour un fil ou une campagne). Lecture partielle :
        // le service ne sait pas si Futurlog a répondu, aucune relance.
        if (ecriture !== null && (plan.debut === 'envoi' || plan.debut === 'manuels')) await ecriture.relancerFuturlog?.({ mailsLus: bilan.reussi, depuis: maintenant });
        // ECHEANCE-BRANCHEMENT : job d'échéance des conversations, sous son interrupteur (coupé par défaut), jamais en rejeu, pour un fil ou une campagne.
        // Il n'écrit jamais dans `envois` : une relance due est journalisée `prevu` (jobs/echeances.ts). Comptes : echeances_*.
        bilan.comptes = { ...bilan.comptes, ...await echeancesDuPassage(base.db, { rejeu, fil: filCible, campagne: campagneCible }, new Date(), { id: passageId, versionRouteur, boite: config.SAV_MAILBOX }) };
        // STOCKS-RETOURS-1202 : retours et stocks Futurlog pour l'application, après les envois et les échéances ; ne lève jamais.
        bilan.comptes = { ...bilan.comptes, ...await retoursStocksDuPassage(base.db, { rejeu, fil: filCible, campagne: campagneCible }, d.logistique?.(config) ?? null, new Date(), { id: passageId, versionRouteur }) };
        bilan.comptes = { ...bilan.comptes, ...await remiseEnAttenteDuPassage(base.db, { rejeu, fil: filCible, campagne: campagneCible }, new Date()) };
        // Lot IA-2 (S7) : l'enquête préparée, APRÈS ces envois (et les manuels du début) : un appel lent à Claude ne retarde aucun envoi.
        await enqueterApresEnvois(bilan);
        await classerApresEnvois(bilan);
        bilan.comptes = { ...bilan.comptes, ...ecriture?.comptes };
        comptes = bilan.comptes;
        const cloture = clotureDuPassage(bilan, rejeu, !plan.curseur);
        const reussi = cloture.statut === 'reussi';
        await clorePuisControler(() => clorePassage(base.db, passageId, cloture), rejeu, controles, d.resume);
        console.log(`passage ${passageId}${rejeu !== null ? ` (rejeu sur ${rejeu} jours, curseur inchangé)` : filCible !== null ? ' (un fil, curseur inchangé)' : campagneCible !== null ? ` (campagne ${campagneCible}, curseur inchangé)` : ''} : ` +
          `${reussi ? 'réussi' : 'en échec (lecture partielle ou exception non écrite, curseur inchangé)'}`);
        console.log(`comptes : ${JSON.stringify(comptes)}`);
        d.resume(resumeMarkdown(comptes, reussi ? 'réussi' : 'en échec, lecture partielle ou exception non écrite', filCible !== null ? 'fil' : campagneCible !== null ? 'campagne' : mode));
        return reussi ? 0 : 1;
      } catch (e) {
        comptes = { ...comptes, ...ecriture?.comptes };
        await clorePuisControler(() => clorePassage(base.db, passageId, { statut: 'echec', comptes, erreur: e }), rejeu, controles, d.resume);
        console.error(`passage ${passageId} en échec : ${erreurCourte(e)}`);
        d.resume(resumeMarkdown(comptes, `en échec (${erreurCourte(e)})`, mode));
        return 1;
      }
    } finally {
      await deverrouiller(base.sql).catch(() => false);
    }
  } finally {
    // Lot IA-5 : verrou libéré, passage clos ; jamais levé (proposerApresVerrou compte et journalise).
    if (apresVerrou !== null) await apresVerrou();
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e: unknown) => {
      // Message de nos propres erreurs (configuration) ou code court : jamais le texte d'une réponse d'API.
      const notre = e instanceof Error && /^(variables manquantes|mode inconnu|rejeu : |fil : |campagne : |[a-z_0-9]+ : valeur inconnue$)/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}

// RENVOI-PROPOSE-1219 : la seule commande de l'historique créée avant le premier message de la demande (date lisible) ; aucune ou plusieurs : null.
export function commandeSeuleAvant(historique: readonly CommandeShopify[], premierMessageLe: string | null): CommandeShopify | null {
  if (premierMessageLe === null || Number.isNaN(Date.parse(premierMessageLe))) return null;
  const avant = historique.filter((c) => !Number.isNaN(Date.parse(c.creeeLe)) && Date.parse(c.creeeLe) < Date.parse(premierMessageLe));
  return avant.length === 1 ? avant[0]! : null;
}

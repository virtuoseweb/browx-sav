// Route d'ombre « première lecture » (docs/architecture.md, « Route d'ombre fil_humain ») et simulations (« Simulations, avis et concordance ») : pour
// chaque fil dont la PREMIÈRE décision réelle est exception/fil_humain (R11 a), ce que le routeur aurait fait juste avant CHAQUE réponse de l'équipe
// (jobs/ombre-rangs.ts : rang 1 = fil coupé avant la première réponse, rang k = fil sans les messages de l'équipe), écrit dans `simulations` ; le rang 1
// est aussi écrit dans routes_ombre, comme avant (mesure de la première lecture, 6 lignes déjà en production).
// executerPassage en bibliothèque, en rejeu (couperAvantReponse, ni état du fil, ni R4, ni R11 f, ni envois lus), SANS apresDecision, enquêtes,
// envois manuels ni fil : le Stockage n'offre qu'observer (lecture seule) et enregistrer (routes_ombre) ; toute autre méthode lève. Un appel par
// cible (lot de 1) : doublons et citations croisées ne dépendent jamais de la composition du lot ; Futurlog n'est lu qu'une fois par exécution.
// Aucune influence sur la décision réelle, les envois, l'écran, le disjoncteur ni le curseur. Interrupteur ombre_humain_active absent ou ≠ 'oui' :
// ni verrou, ni écriture, ni appel externe. Verrou du passage tenu seulement le temps d'ouvrir la ligne `passages` (marqueur `rejeu` posé à
// l'ouverture) : le calcul tourne sans lui, pour ne jamais retarder un passage `manuels`, `fil` ou `campagne` de l'équipe.
import { consignesApplicables, contexteDeCas } from '../core/consignes-equipe.ts';
import { MODELES } from '../core/route/types.ts';
import { lireConsignesPourOmbre } from '../store/revue-simulations.ts';
import { lireEtiquettes } from '../store/etiquettes.ts';
import type { PositionEtiquette } from '../core/etiquettes.ts';
import type { ConsigneActive, ExempleGarde } from '../core/consignes-equipe.ts';
import { appelsMoteurDuJour, appelsRecoursDuJour, enregistrerAppel, journaliserCoutsDuPassage, lireCouts } from '../store/appels-ia.ts';
import { codesIncomplets, codesValides, lecturePiecesOuverte, lireReglagesDuRouteur, moteurOuvert } from '../store/modeles.ts';
import type { ReglagesRouteur } from '../store/modeles.ts';
import { CATALOGUE } from '../core/route/catalogue.ts';
import { stripQuoted } from '../core/anonymize.ts';
import { blocModelesProches, indexerModeles } from '../core/modeles-proches.ts';
import { CODES_MODELE, estCodeNouveau, estCodeTicket, estTicketNouveau, fichierDuModele, lireMd } from '../core/modeles.ts';
import { blocGenerales, compteurBase, MODELE_REPONSE_BASE, PLAFOND_BASE_OMBRE, PLAFOND_BASE_REJEU, traiterParLaBase } from '../core/connaissance-reponse.ts';
import type { CandidateBase, DepotBase } from '../core/connaissance-reponse.ts';
import { appelsReponseBaseDuJour, depotBase, fichesGeneralesConnues, lirePlafondsBase, lireReglagesConnaissance } from '../store/connaissance.ts';
import { budgetMoteurNeuf, moteurActif } from '../core/moteur.ts';
import type { ChoixMoteur } from '../core/moteur.ts';
import { budgetRecoursNeuf, recoursPossible, ticketDeReclamation, VERSION_RECOURS } from '../core/recours.ts';
import type { SortieRecours } from '../core/recours.ts';
import { CLE_RECOURS_ACTIF, CLE_RECOURS_MAX_JOUR, CLE_RECOURS_MOTIFS, CLES_RECOURS, recoursActifDeValeur, recoursMaxJourDeValeur, recoursMotifsDeValeur } from '../core/recours-reglages.ts';
import { compteurRedaction, faitsDisponibles, FLUX_REDACTION, PLAFOND_REDACTION_REJEU, traiterRedaction } from '../core/redaction.ts';
import type { DepotRedaction, FaitRedaction } from '../core/redaction.ts';
import type { FicheModele } from '../core/route/catalogue.ts';
import { appelsRedactionDuJour, depotRedaction, fichesApprises, lireReglagesRedaction, purgerRedactions, tablesRedactionPresentes } from '../store/redactions.ts';
import type { ResultatStructure } from '../core/classifieurs.ts';
import { budgetNeuf, PIECES_MAX_PAR_EXECUTION_OMBRE } from '../core/lecture-pieces.ts';
import type { AppelPiece } from '../core/lecture-pieces.ts';
import { reglePieceOmbre } from '../core/route/pieces.ts';
import type { CodesPiece } from '../core/route/pieces.ts';
import { regleSuiteAutre } from '../core/suite.ts';
import type { IssueLevee } from '../core/suite.ts';
import type { Entree, FaitsReprise, Sortie } from '../core/route/types.ts';
import { montantsPourFiche } from '../core/remboursement.ts';
import { adresseProposeeDeDecision, commandeDeLaProposition, conclureRenvoiPropose, ficheDeDecision, gesteDeDecision, sortieDuRouteurSeul } from '../core/preparation.ts';
import type { LectureMontants, MontantsLus, RegleRemboursement } from '../core/remboursement.ts';
import { creerFicheSimulee } from '../store/remboursements.ts';
import type { TypeGeste, VoieGeste } from '../core/gestes.ts';
import { creerGeste } from '../store/gestes.ts';
import { conclureRenvoiFuturlog, issueAvant } from '../core/renvoi-futurlog.ts';
import type { MessageFuturlog } from '../core/renvoi-futurlog.ts';
import { messagesFuturlogDeLaCommande } from '../store/messages-portail.ts';
import { decisions, parametres } from '../store/schema.ts';
import { eq, inArray } from 'drizzle-orm';
import { exigerCleHachage } from '../core/hachage.ts';
import { hacherId } from '../eval/extract.ts';
import {
  clorePassage, demarrerPassage, deverrouiller, erreurCourte, fluxDeDecision, fusionnerObservation, lireInterrupteur, ouvrir, verrouiller,
} from '../store/db.ts';
import type { Base, BilanPassage, Observation } from '../store/db.ts';
import {
  OMBRE_JOURS_CHAINE, compterCiblesOmbre, deverrouillerOmbre, ecrireOmbre, empreinteOmbre, lireInterrupteurOmbre, lireObservations, noterEssais, requeteCiblesOmbre,
  tableOmbrePresente, verrouillerOmbre,
} from '../store/ombre-humain.ts';
import type { LigneOmbre } from '../store/ombre-humain.ts';
import { CLE_FILS_REJOUES, lireOmbreFils, simulationsDeFils } from '../store/ombre-fils.ts';
import { lireDelais } from '../store/conversations.ts';
import type { Delais } from '../core/conversation.ts';
import { ecrireIntentionOmbre } from '../store/sous-categories.ts';
import type { SourceOmbre } from '../store/schema-ombre.ts';
import { FAITS_REDACTION_BASE } from '../store/schema-simulations.ts';
import { borne200, codesBornes, ecrireSimulation, etatsSimules, fermerRangOuvert, motifTexteBorne, rangsOuverts, rangsSimules } from '../store/simulations.ts';
import type { LigneSimulation } from '../store/simulations.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { analyserFil, etatApresRang, etatSimuleLu, faitsNonDates, numerosCites } from './entree.ts';
import { sourcesALaDate } from './rejeu-fil.ts';
import type { CodeMasque } from '../core/faits-a-la-date.ts';
import { exclusionDure, filHumain } from '../core/exclusions-dures.ts';
import { accuseSeulOmbre } from '../core/signalement.ts';
import type { FaitsEcheanceSimulee } from './entree.ts';
import type { EtatSimule, PaireObservation } from './entree.ts';
import { rangsDuFil } from './ombre-rangs.ts';

// S0 (lot suites) : n° cités par la cliente avant la suite d'un rang > 1 (extracteur strict, comme numerosCites), jamais son texte. Fil illisible : aucun.
function numerosAnterieurs(anterieurs: MessageGmail[], filId: string, boite: string): string[] {
  const a = analyserFil({ id: filId, messages: anterieurs }, boite);
  return a.type === 'retenu' ? numerosCites(a.fil, null, null) : [];
}
import type { RangFil } from './ombre-rangs.ts';
import { creneauParis, executerPassage, lireConfig, parametresDesReglages, sourcesReelles, versionDuRouteur } from './passage.ts';
import type { Sources, Stockage } from './passage.ts';

export const OMBRE_JOURS = OMBRE_JOURS_CHAINE; // fenêtre de la chaîne : un échec passager est retenté (au plus ESSAIS_OMBRE_MAX fois) tant que la décision y reste
export const RATTRAPAGE_MAX_JOURS = 30;
export const RATTRAPAGE_MAX_FILS = 50;
// Simulations (une par réponse de l'équipe, jusqu'à RANG_MAX par fil) par exécution : au plus ≈ 2 appels de classifieur chacune. Le plafond compte les
// simulations, pas les fils : un fil à huit réponses ne mange pas tout le budget. Les rangs non atteints (ou en échec) sont repris à une exécution
// suivante : chaque simulation garde le nombre de rangs du fil (rangs_du_fil), et un fil qui a moins de lignes que de rangs à cette version redevient
// cible (store/ombre-humain.ts `asimuler`), après l'espacement des tentatives.
export const RATTRAPAGE_MAX_SIMULATIONS = 100; // rattrapage : ≈ 200 appels, --max-simulations (par défaut deux par fil demandé)
export const MARQUEUR_OMBRE = { rejeu: 1, jours: 1, ombre_humain: 1 } as const;
const ETATS_UNIQUES = new Set(['commandes_futurlog', 'etats_futurlog_en_echec']);

export interface CibleOmbre {
  decisionId: number;
  filId: string;
  messageGmail: string;
  versionRouteur: string;
  etendue?: boolean; // fil devenu HUMAIN dont la première décision n'est pas fil_humain : simulations seulement, jamais routes_ombre ni l'intention affichée
}
export interface ReponseEquipe {
  id: string | null;
  le: Date | null;
}
// Chaîne : `max` et `maxSimulations` valent null, le job les lit au réglage ombre_fils_par_passage (store/ombre-fils.ts, aucun nombre ici) ; le
// plafond de simulations s'en déduit. Rattrapage : valeurs des options en ligne de commande.
export interface OptionsOmbre {
  jours: number;
  max: number | null; // fils par exécution
  maxSimulations: number | null; // simulations (rangs) par exécution
  source: SourceOmbre;
  // Rejeu complet (--rejeu-complet --etiquette <x>, lot 1 du recours) : étiquette ajoutée à la version de l'ombre (des lignes neuves pour chaque cible),
  // essais et espacement ignorés. Refusé sur GitHub et, en code, sur toute base sans la marque REJEU_COMPLET_MARQUE (executerOmbre).
  etiquette?: string;
  // Rejeu restreint (--seulement-non-verts-de <source>, lot REJEU-AUTOCORRECTION-1126, rejeu complet seulement) : seuls les fils non verts de la dernière
  // exécution réussie de mesure de l'étiquette source (phase 2) sont ciblés, sous l'étiquette neuve ; la phase 2 de l'étiquette neuve ne mesure qu'eux.
  nonVertsDe?: string;
  memesFilsDe?: string; // --memes-fils-que <etiquette> : les fils simulés sous cette étiquette (BOUCLE-MESURE-1219)
}
type OptionsResolues = Omit<OptionsOmbre, 'max' | 'maxSimulations'> & { max: number; maxSimulations: number };

// --- Options (chaîne par défaut ; rattrapage manuel, jamais au cron ni sur GitHub) ---

const entier = (v: string | undefined, min: number, max: number, nom: string): number => {
  if (v === undefined || !/^\d+$/.test(v) || Number(v) < min || Number(v) > max) throw new Error(`ombre : ${nom} hors bornes (${min} à ${max})`);
  return Number(v);
};
function valeur(argv: string[], nom: string): string | undefined {
  const i = argv.findIndex((a) => a === nom || a.startsWith(`${nom}=`));
  if (i < 0) return undefined;
  return argv[i]!.includes('=') ? argv[i]!.slice(nom.length + 1) : argv[i + 1] ?? '';
}
// Marque positive d'une base jetable, posée à la main sur la branche de mesure (jamais par une migration, hors CLES_REGLABLES : l'application ne
// l'écrit pas). Absente, illisible ou autre valeur : le rejeu complet est refusé (production fermée par défaut).
export const REJEU_COMPLET_MARQUE = 'rejeu_complet_base_jetable';
const ETIQUETTE = /^[a-z0-9][a-z0-9-]{0,23}$/;
// « Apprendre de l'historique » (Simon, 2026-12-15) : le bouton de l'application (administration) lance passage.yml en mode `ombre_historique`, dont l'étape
// pose OMBRE_HISTORIQUE=oui. Seule cette variable rejoue le rattrapage sur GitHub ; le cron, lui, reste refusé (premier contrôle de lireOptionsOmbre). Ombre seulement : aucun envoi.
const historiqueDemande = (env: Record<string, string | undefined>): boolean => env.OMBRE_HISTORIQUE === 'oui';

export function lireOptionsOmbre(argv: string[], env: Record<string, string | undefined>): OptionsOmbre {
  const complet = argv.includes('--rejeu-complet');
  const etiquette = valeur(argv, '--etiquette');
  if (complet || etiquette !== undefined) {
    if (!complet) throw new Error('ombre : --etiquette sans --rejeu-complet');
    if (env.GITHUB_EVENT_NAME === 'schedule' || env.GITHUB_ACTIONS === 'true') throw new Error('ombre : rejeu complet refusé hors lancement manuel local');
    if (etiquette === undefined || !ETIQUETTE.test(etiquette)) throw new Error('ombre : --etiquette requise (a à z, 0 à 9, tiret ; 1 à 24 caractères)');
    if (valeur(argv, '--rattrapage') !== undefined) throw new Error('ombre : --rejeu-complet et --rattrapage ensemble');
    const depuis = valeur(argv, '--depuis-jours');
    const max = valeur(argv, '--max');
    const simulations = valeur(argv, '--max-simulations');
    const fils = max === undefined ? RATTRAPAGE_MAX_FILS : entier(max, 1, RATTRAPAGE_MAX_FILS, '--max');
    const source = valeur(argv, '--seulement-non-verts-de');
    if (source !== undefined && (!ETIQUETTE.test(source) || source === etiquette)) throw new Error('ombre : --seulement-non-verts-de veut une étiquette source valide, autre que --etiquette');
    const memes = valeur(argv, '--memes-fils-que');
    if (memes !== undefined && (!ETIQUETTE.test(memes) || memes === etiquette)) throw new Error('ombre : --memes-fils-que veut une étiquette source valide, autre que --etiquette');
    return {
      ...(source === undefined ? {} : { nonVertsDe: source }),
      ...(memes === undefined ? {} : { memesFilsDe: memes }),
      jours: depuis === undefined ? RATTRAPAGE_MAX_JOURS : entier(depuis, 1, RATTRAPAGE_MAX_JOURS, '--depuis-jours'), max: fils, source: 'rattrapage', etiquette,
      maxSimulations: simulations === undefined ? Math.min(2 * fils, RATTRAPAGE_MAX_SIMULATIONS) : entier(simulations, 1, RATTRAPAGE_MAX_SIMULATIONS, '--max-simulations'),
    };
  }
  if (valeur(argv, '--seulement-non-verts-de') !== undefined) throw new Error('ombre : --seulement-non-verts-de sans --rejeu-complet');
  const rattrapage = valeur(argv, '--rattrapage');
  if (rattrapage === undefined) {
    const depuis = valeur(argv, '--depuis-jours');
    return { jours: depuis === undefined ? OMBRE_JOURS : entier(depuis, 1, OMBRE_JOURS, '--depuis-jours'), max: null, maxSimulations: null, source: 'chaine' };
  }
  if (env.GITHUB_EVENT_NAME === 'schedule' || (env.GITHUB_ACTIONS === 'true' && !historiqueDemande(env))) throw new Error('ombre : rattrapage refusé hors lancement manuel local');
  const max = entier(valeur(argv, '--max'), 1, RATTRAPAGE_MAX_FILS, '--max');
  const simulations = valeur(argv, '--max-simulations');
  return {
    jours: entier(rattrapage, 1, RATTRAPAGE_MAX_JOURS, '--rattrapage'), max, source: 'rattrapage',
    maxSimulations: simulations === undefined ? Math.min(2 * max, RATTRAPAGE_MAX_SIMULATIONS) : entier(simulations, 1, RATTRAPAGE_MAX_SIMULATIONS, '--max-simulations'),
  };
}

// --- Sources et stockage de l'ombre ---

// Futurlog lu une seule fois par exécution, quel que soit le nombre de cibles (une lecture des 60 jours par appel d'executerPassage sinon).
export function lectureFuturlogUnique(base: Sources): Sources {
  let lu: ReturnType<Sources['lireExpeditions']> | null = null;
  let erreurs: ReturnType<NonNullable<Sources['lireErreursCommandes']>> | null = null;
  const lireErreursCommandes = base.lireErreursCommandes;
  return {
    ...base,
    lireExpeditions: (depuis) => (lu ??= base.lireExpeditions(depuis)),
    ...(lireErreursCommandes ? { lireErreursCommandes: () => (erreurs ??= lireErreursCommandes()) } : {}),
  };
}

// Les seules cibles, sans liste Gmail ; le fil lu est celui du rang simulé (jobs/ombre-rangs.ts) et la réponse de l'équipe de ce rang (identifiant et
// date, jamais le texte) est notée à chaque lecture. Le fil entier est lu une seule fois par cible (`lu`), avant les rangs.
export function sourcesOmbre(base: Sources, cibles: readonly CibleOmbre[], reponses: Map<string, ReponseEquipe>, rang: RangFil): Sources {
  return {
    ...base,
    listerFils: async () => cibles.map((c) => ({ id: c.filId, historyId: null })),
    async lireFil(id) {
      reponses.set(id, { id: rang.reponseId, le: rang.reponseLe });
      return rang.fil;
    },
  };
}

export interface EcrivainOmbre {
  lireObservations(commandes: string[]): Promise<Observation[]>;
  ecrire(ligne: LigneOmbre): Promise<boolean>; // routes_ombre, rang 1 seulement
  ecrireSimulation(ligne: LigneSimulation): Promise<boolean>;
  // Fiche de remboursement SIMULÉE (H9, tranche 5, store/remboursements.ts creerFicheSimulee) : jamais un geste, comptée à part. Absent : aucune fiche.
  creerFicheSimulee?(f: { decisionId: number; commande: string; regle: RegleRemboursement; montants: MontantsLus }): Promise<'creee' | 'existe' | 'sans_dossier'>;
  // Fiche de geste SIMULÉE (H12 b, lot E, store/gestes.ts creerGeste en position `ombre`) : aucun effet dehors, jamais confirmable (CHECK gestes_simule),
  // jamais lue par l'exécuteur (store/gestes.ts gestesAExecuter). Absent : aucune fiche. Aucun outil d'écriture n'est connu de l'ombre.
  // RENVOI-FUTURLOG-1219 : messages publics des tickets Futurlog de la commande, lus en base (store/messages-portail.ts). Absent : jamais lus.
  messagesFuturlog?(commande: string): Promise<MessageFuturlog[]>;
  // RENVOI-PROPOSE-1219 : `lignes` pour un renvoi proposé, `detail` pour d'où vient une proposition faite à côté de l'exception.
  creerGesteSimule?(f: {
    decisionId: number; filId: string; messageGmail: string; commande: string; type: TypeGeste; voie: VoieGeste; lignes?: { sku: string; quantite: number }[]; detail?: string;
  }): Promise<'creee' | 'existe' | 'sans_dossier'>;
}

// Fiche de geste et fiche de remboursement d'un rang d'ombre (H12 b, H9) : conclusion pure partagée avec la préparation réelle (H13, lot X :
// core/preparation.ts, appelée aussi par jobs/actions.ts apresDecision), pour que l'ombre et le réel ne divergent jamais.
export const gesteDeRang = gesteDeDecision;
export const ficheDeRang = ficheDeDecision;
export interface ContexteOmbre {
  cibles: readonly CibleOmbre[];
  versionOmbre: string;
  source: SourceOmbre;
  reponses: ReadonlyMap<string, ReponseEquipe>;
  rang: RangFil;
  rangsDuFil: number; // rangs du fil lu (rangsDuFil(...).rangs.length), écrit sur chaque simulation
  // PIECE-JOINTE-OMBRE-PERSISTANCE : rejeu complet seulement (--rejeu-complet --etiquette, base jetable marquée). Vrai : la simulation d'un fil à image jointe
  // enregistre la décision que le texte aurait rendue sans la garde des pièces (Diagnostic.pieceIgnoreeOmbre), route du jour toujours l'exception. Absent ou
  // faux (ombre de la chaîne, rattrapage, première lecture routes_ombre) : la ligne reste l'exception de la garde, comme avant.
  rejeuComplet?: boolean;
  ecrites: { n: number; simulations: number };
  // Rejeu chaîné (lot 3, tranche 1) : état laissé par le rang précédent (null : rang 1), états des rangs du fil (mis à jour à chaque écriture), décisions qui
  // ont lu un fait modifiable (posé par executerPassage, par fil) et instant du calcul. Absents (doublure de test) : rang sans état précédent, faits non lus = lus.
  etatPrecedent?: EtatSimule | null;
  // Lot R1 : fils dont la base de connaissance a proposé une réponse à ce rang (crochet `connaissance` d'executerPassage, appelé avant la décision).
  baseRepondue?: Set<string>;
  // VOIEC-GARDES-REF7 : fils dont la voie C a fait naître (ou renforcé) un modèle appris à ce rang, et son code (A<id>).
  voieCRepondue?: ReadonlyMap<string, string>;
  // Lot R3 (migration 0068) : faits masqués à la date du message lus par la décision de ce rang (rempli par les sources à la date avant l'écriture), écrits
  // en codes sur la simulation. Absent (doublure) : colonne non écrite.
  faitsMasques?: ReadonlySet<CodeMasque>;
  etatsSimules?: Map<number, EtatSimule | null>;
  faitsLus?: ReadonlyMap<string, boolean>;
  maintenant?: Date;
  // RELANCE-SIMULEE : porte H8 des codes de relance (codes validés, lus seulement moteur ouvert : ils entrent alors dans la version de l'ombre) et garde
  // de fin d'attente (toujours vraie : la commande de la cliente n'est pas relue ici, jamais une clôture supposée). Absent : aucune relance validée.
  echeances?: FaitsEcheanceSimulee;
  // Fiche de remboursement simulée : issue de chaque création (creee, existe, sans_dossier, echec), comptée dans le bilan du passage.
  fiche?: (issue: string) => void;
  geste?: (issue: string) => void; // fiche de geste simulée (H12 b, lot E) : issue de chaque création (creee, existe, sans_dossier, echec)
  signalement?: (issue: string) => void; // VOIEC-SECONDE-1124 : accusé seul d'une exception signalée, simulé (compté `ombre_signalement_<issue>`)
  // Lot D, REMBOURSEMENT-MONTANTS-LUS : lecture des montants de la commande d'une fiche (Sources.montantsDeCommande : une requête Shopify, au plus
  // deux avec le réessai sur quota de jobs/passage.ts), sous un budget partagé par toute l'exécution (MONTANTS_PAR_EXECUTION) ; chaque issue (lue, introuvable, echec, hors_budget) est comptée. Absent : aucune lecture,
  // la fiche garde le seul déjà remboursé connu du routeur.
  montants?: { lire(numero: string): Promise<LectureMontants | null>; budget: { restants: number }; compter(issue: IssueMontants): void };
}
export type IssueMontants = 'lue' | 'introuvable' | 'echec' | 'hors_budget';
// Lectures de montants au plus par exécution de l'ombre (au plus deux requêtes chacune) : une par fiche conclue, y compris une fiche déjà née (lecture
// jetée, suite OMBRE-MONTANTS-FICHE-NEE), bornée pour qu'un passage ne vide pas le quota Shopify (requête de 587
// points demandés au plus, connectors/shopify.ts REQUETE_MONTANTS). Au-delà, la fiche naît sans montant ferme (manques écrits).
export const MONTANTS_PAR_EXECUTION = 10;

// Montants d'une fiche : lecture sous budget, jamais une erreur qui empêche la fiche (une lecture en échec laisse les manques écrits).
export async function montantsDeFiche(numero: string, dejaConnu: number | null, m: ContexteOmbre['montants']): Promise<MontantsLus> {
  if (m === undefined) return { dejaRembourse: dejaConnu };
  if (m.budget.restants <= 0) { m.compter('hors_budget'); return montantsPourFiche(null, dejaConnu); }
  m.budget.restants -= 1;
  let lue: LectureMontants | null;
  try {
    lue = await m.lire(numero);
  } catch {
    m.compter('echec'); // aucune cause gardée : elle pourrait citer la commande
    return montantsPourFiche(null, dejaConnu);
  }
  m.compter(lue === null ? 'introuvable' : 'lue');
  return montantsPourFiche(lue, dejaConnu);
}

const interdit = (nom: string) => async (): Promise<never> => {
  throw new Error(`ombre : ${nom} interdit`);
};

// Migration 0075 (REJEU-AUTOCORRECTION-1126) : faits de rédaction de la voie C (core/redaction.ts faitsDisponibles) de l'entrée de l'étape, déjà lue à la
// date du message (jobs/rejeu-fil.ts sourcesALaDate), en codes. Faits d'état de commande retirés quand un fait de la commande ou de Futurlog a été masqué
// ou gardé non daté à cette étape (masques non vides), ou quand les masques ne sont pas relevés : un état n'est jamais donné s'il a pu naître après le
// message. Seuls les faits de FAITS_REDACTION_BASE se gardent (contrainte de la table) : `piece_recue` et ceux du 2026-12-22 (n° connu, suivi joint,
// remboursement annoncé, document joint) n'ont de sens qu'au passage qui répond. Null : pas d'entrée ou pas de reprise (aucun fait lu).
const FAITS_GARDES: ReadonlySet<string> = new Set(FAITS_REDACTION_BASE);
const FAITS_ETAT: ReadonlySet<FaitRedaction> = new Set(['commande_en_preparation', 'commande_expediee', 'commande_livree', 'commande_annulee']);
export function faitsRedactionDates(entree: Entree | null | undefined, reprise: FaitsReprise | undefined, masques: ReadonlySet<CodeMasque> | undefined): FaitRedaction[] | null {
  if (entree == null || reprise === undefined) return null;
  const faits = faitsDisponibles(entree, reprise).filter((f) => FAITS_GARDES.has(f));
  return masques === undefined || masques.size > 0 ? faits.filter((f) => !FAITS_ETAT.has(f)) : faits;
}

// observer : lecture et fusion seulement, rien n'est écrit dans observations_colis. enregistrer : une ligne `simulations` (et, au rang 1, routes_ombre),
// jamais `decisions`.
export function stockageOmbre(e: EcrivainOmbre, c: ContexteOmbre): Stockage {
  const parFil = new Map(c.cibles.map((x) => [x.filId, x]));
  return {
    etatDuFil: interdit('etatDuFil'), ecrireEtat: interdit('ecrireEtat'), compterEchec: interdit('compterEchec'),
    numerosDuDemandeur: interdit('numerosDuDemandeur'), autreCasSurCommande: interdit('autreCasSurCommande'), envoisDuFil: interdit('envoisDuFil'),
    envoisRecents: interdit('envoisRecents'), ticketF1: interdit('ticketF1'),
    async observer(vues, instant) {
      const anciennes = new Map((await e.lireObservations(vues.map((v) => v.commande))).map((o) => [o.commande, o]));
      const paires = new Map<string, PaireObservation>();
      for (const v of vues) {
        const ancienne = anciennes.get(v.commande) ?? null;
        paires.set(v.commande, { ancienne, nouvelle: fusionnerObservation(ancienne, v, instant) });
      }
      return paires;
    },
    async enregistrer(d) {
      const cible = parFil.get(d.filId);
      if (cible === undefined) throw new Error('ombre : fil hors des cibles');
      const reponse = c.reponses.get(d.filId) ?? { id: null, le: null };
      const diag = d.sortie.diagnostic;
      const message = c.rang.fil.messages.find((m) => m.id === d.messageGmail);
      const messageLe = message === undefined ? null : new Date(message.date);
      // Ce que le service aurait laissé après ce rang (jamais lu dans les réponses de l'équipe) et fait modifiable non daté : voir jobs/entree.ts.
      // Lot R1 : l'enchaînement porte la ROUTE CIBLE (« comme le système aurait tourné », décision 1 de la conception du rejeu), la réponse proposée par la
      // base de connaissance (envoi BASE) et le geste préparé simulé ; un choix du moteur ou du recours n'est donc plus un rang muet.
      const geste = gesteDeRang(d.entree, d.sortie, d.A?.intention ?? null, d.B?.intention ?? null);
      const g = e.creerGesteSimule === undefined ? null : geste;
      // VOIEC-GARDES-REF7 (2026-11-24) : une exception à laquelle la base (réponse `BASE`) ou la voie C (modèle appris `A<id>` né ou renforcé) a répondu
      // est simulée comme cette réponse : route CIBLE `modele_brow_x` et son code (le comparateur la juge comme une réponse, plus comme « bloqué »).
      // La route du jour reste l'exception, l'étape et le motif restent ceux de la chaîne ; rien ne part.
      // Lot R3 : exclusion dure lue sur une exception (en ombre : fil_humain n'en est pas une), écrite en code ; le comparateur la compte à part (mis de côté).
      const dure = d.sortie.route !== 'exception' || d.entree == null ? null
        : exclusionDure({ entree: d.entree, sortie: d.sortie, texte: stripQuoted(d.entree.messages.map((m) => m.texte).join('\n\n')), ombre: true });
      // VOIEC-SECONDE-1124 : exception signalée restée sans réponse (ni base ni voie C) : l'accusé T140 à T143 seul, en ombre (core/signalement.ts).
      // QUESTION-PRODUIT-FICHE-1201 (décisions 14 et 16) : l'attente T15 d'une question produit (`question_produit_attente`) cède aussi à la réponse tirée de la base
      // quand une fiche admissible a répondu (passage.ts l'a déjà tentée sur ce T15, admissibleBase). Seule la base y répond : la voie C n'est jamais tentée sur un T15
      // (redaction `exception` seulement). Route du jour inchangée (T15), sans fiche la simulation reste T15 ; un dossier urgent (demande d'argent signalée) garde T15.
      const attenteProduit = d.sortie.route === 'modele_brow_x' && d.sortie.codeMessage === 'T15' && d.sortie.motif === 'question_produit_attente'
        && !d.sortie.urgente && d.sortie.routeAujourdhui === 'modele_brow_x'; // urgent (argent, signalement) : T15 comme avant
      const repondue = d.sortie.route === 'exception' ? c.voieCRepondue?.get(d.filId) ?? (c.baseRepondue?.has(d.filId) === true ? 'BASE' : null)
        : attenteProduit && c.baseRepondue?.has(d.filId) === true ? 'BASE' : null;
      const accuse = repondue === null && d.sortie.route === 'exception' ? accuseSeulOmbre(d.sortie, d.entree, dure) : null;
      if (accuse !== null) c.signalement?.('accuse_seul_ombre');
      const reponseSimulee = repondue ?? accuse;
      // PIECE-JOINTE-OMBRE-PERSISTANCE : la décision d'ombre de la garde des pièces, rejeu complet seulement et seulement si rien d'autre n'a répondu à ce rang.
      // Comme les autres décisions d'ombre seule (T150, T180 à T187) : route CIBLE et code dans la ligne, route du jour l'exception ; le motif reste
      // piece_jointe_inattendue (neutralisation des lectures, contrainte texte_inattendu), la marque est le préfixe de la règle (reglePieceOmbre).
      const ombrePiece = c.rejeuComplet === true && reponseSimulee === null && d.sortie.route === 'exception' && d.sortie.motif === 'piece_jointe_inattendue'
        ? diag.pieceIgnoreeOmbre ?? null : null;
      const vue: Sortie = ombrePiece !== null
        ? { ...d.sortie, route: ombrePiece.route, codeMessage: ombrePiece.code, variante: ombrePiece.variante, actions: ombrePiece.actions }
        : reponseSimulee === null ? d.sortie : { ...d.sortie, route: 'modele_brow_x', codeMessage: reponseSimulee as Sortie['codeMessage'] };
      // VOIEC-PIECE-LUE (B2) : une exclusion dure n'est écrite que sur une simulation restée en exception. La voie C peut répondre malgré
      // `pieces_rattachees` (pièce lue levée pour elle seule) : la simulation porte alors sa réponse, plus « mis de côté » (core/comparateur-etape.ts),
      // et le CHECK `simulations_exclusion_dure` (route = exception) refuserait la ligne.
      const dureEcrite = reponseSimulee === null && ombrePiece === null ? dure : null;
      // SUITE-AUTRE-OMBRE-1203 : cause d'une suite `autre` lue par l'IA, au rang > 1, marquée dans la règle (regleSuiteAutre, sans migration) ; la marque de la
      // garde des pièces l'emporte (une seule marque par ligne).
      // Une levée (diag.suite.leveeOmbre) porte aussi son issue (core/suite.ts ISSUES_LEVEE) : la sortie du routeur, ou ce qui a répondu à son exception.
      const causeAutre = c.rang.rang > 1 ? diag.suite?.cause ?? null : null;
      const issueLevee: IssueLevee | undefined = diag.suite?.leveeOmbre !== true ? undefined
        : repondue === 'BASE' ? 'base' : repondue !== null ? 'voie_c' : accuse !== null ? 'accuse'
        : diag.suite.issue === 'traitee' ? (d.sortie.codeMessage != null ? 'modele' : 'sans_modele')
        : diag.suite.issue === 'sans_action' ? 'sans_action' : d.sortie.route !== 'exception' ? 'recours' : 'equipe';
      // RECLAMATION-PROPOSEE-1219 : réclamation Futurlog proposée par le dernier recours (« à confirmer », jamais ouverte) : son ticket est noté dans les actions
      // de la ligne, pour la mesure contre l'équipe (core/comparateur-etape.ts actionsDuService). L'état simulé laissé au rang suivant ne la porte pas :
      // une proposition n'ouvre aucune réclamation tant qu'une personne ne l'a pas confirmée.
      const reclamation = diag.recours?.decision === 'action' && diag.recours.action === 'reclamation_futurlog'
        ? ticketDeReclamation(d.A?.intention === d.B?.intention ? d.A?.intention ?? null : null) : null; // lectures en désaccord : F1
      if (reclamation !== null) c.signalement?.(`reclamation_proposee_${reclamation}`);
      const actionsLigne = ombrePiece !== null ? ombrePiece.actions : reclamation !== null && !d.sortie.actions.includes(reclamation) ? [...d.sortie.actions, reclamation] : d.sortie.actions;
      const etatApres = etatApresRang(c.etatPrecedent ?? null, vue, messageLe ?? c.maintenant ?? new Date(), c.echeances, {
        projection: 'cible', base: c.baseRepondue?.has(d.filId) === true, geste: geste?.type ?? null,
      });
      const simulee = await e.ecrireSimulation({
        decisionId: cible.decisionId, filId: d.filId, rang: c.rang.rang, rangsDuFil: c.rangsDuFil, messageGmail: d.messageGmail, messageLe,
        reponseEquipeGmailId: reponse.id, reponseEquipeLe: reponse.le, contexteEquipeRetire: c.rang.contexteEquipeRetire, versionOmbre: c.versionOmbre,
        passageId: d.passageId, route: vue.route, routeAujourdhui: d.sortie.routeAujourdhui, codeMessage: vue.codeMessage, actions: actionsLigne,
        urgente: d.sortie.urgente, motif: borne200(d.sortie.motif), regle: ombrePiece !== null ? reglePieceOmbre(ombrePiece) : causeAutre !== null ? regleSuiteAutre(causeAutre, d.sortie.regle, issueLevee) : borne200(d.sortie.regle), flux: fluxDeDecision(ombrePiece !== null ? vue : d.sortie), intentionA: d.A?.intention ?? null,
        intentionB: d.B?.intention ?? null, contexteCas: contexteDeCas(d.sortie, d.entree), numeroRetenu: diag.numeroRetenu, prenomPresent: ombrePiece !== null ? ombrePiece.prenomPresent : d.sortie.prenom !== null, variante: vue.variante,
        etape: borne200(diag.etape), signaux: codesBornes(diag.signaux), familles: codesBornes(diag.familles), identiteConfirmee: diag.identiteConfirmee,
        sansClassifieur: d.tokens === null, source: c.source,
        // Seulement sous le motif de la pièce non demandée (le diagnostic ne le porte que là) ; le motif est assaini à la classe de la contrainte (motifTexteBorne) : un motif hors classe ne fait jamais refuser la ligne.
        texteInattendu: d.sortie.motif === 'piece_jointe_inattendue' && diag.texteInattendu !== undefined
          ? { route: diag.texteInattendu.route, motif: motifTexteBorne(diag.texteInattendu.motif), lu: diag.texteInattendu.lu } : null,
        etatSimule: etatApres, faitsNonDates: faitsNonDates(c.faitsLus?.get(d.filId) ?? true, messageLe, c.maintenant ?? new Date()),
        // Lot suites (migration 0063) : la lecture de la suite, en codes ; seulement au rang > 1 (contrainte `simulations_suite`).
        ...(diag.suite !== undefined && c.rang.rang > 1 ? { suiteType: diag.suite.type, suiteSource: diag.suite.source, suiteIssue: diag.suite.issue } : {}),
        ...(c.faitsMasques === undefined ? {} : { faitsMasques: [...c.faitsMasques].sort() }),
        ...(dureEcrite === null ? {} : { exclusionDure: dureEcrite }),
        faitsRedaction: faitsRedactionDates(d.entree, diag.reprise ?? diag.constatRecours, c.faitsMasques),
      });
      if (simulee) c.ecrites.simulations += 1;
      c.etatsSimules?.set(c.rang.rang, etatApres);
      // H9, tranche 5 : un remboursement que le service aurait conclu dû devient une fiche SIMULÉE (aucun geste possible, comptée à part). Un échec
      // d'écriture de la fiche ne change jamais la simulation : compté, sans cause (elle pourrait citer la commande).
      const fiche = e.creerFicheSimulee === undefined ? null : ficheDeRang(d.entree, d.sortie);
      if (fiche !== null) {
        const montants = await montantsDeFiche(fiche.commande, fiche.montants.dejaRembourse ?? null, c.montants);
        c.fiche?.(await e.creerFicheSimulee!({ decisionId: cible.decisionId, ...fiche, montants }).catch(() => 'echec' as const));
      }
      // H12 b, lot E : un geste que le service aurait préparé devient une fiche SIMULÉE (aucun effet dehors), comptée à part ; un échec d'écriture ne
      // change jamais la simulation (compté, sans cause).
      if (g !== null) c.geste?.(await e.creerGesteSimule!({ decisionId: cible.decisionId, filId: d.filId, messageGmail: d.messageGmail, ...g }).catch(() => 'echec' as const));
      // RENVOI-PROPOSE-1219 : sans geste de la chaîne, le renvoi ou le changement d'adresse qu'une fiche « à confirmer » aurait proposé à côté de
      // l'exception (core/preparation.ts), en fiche SIMULÉE ; compté à part par motif, jamais lu par l'exécuteur ni par la route.
      if (g === null && e.creerGesteSimule !== undefined) {
        const A = d.A?.intention ?? null;
        const B = d.B?.intention ?? null;
        const conclu = conclureRenvoiPropose(d.entree, d.sortie, A, B);
        const renvoi = 'aucun' in conclu ? null : conclu;
        if ('aucun' in conclu && conclu.aucun !== 'intention') c.geste?.(`renvoi_non_${conclu.aucun}`);
        const adresse = renvoi === null ? adresseProposeeDeDecision(d.entree, d.sortie, A, B) : null;
        const propose = renvoi !== null
          ? { commande: renvoi.commande, type: 'renvoi' as const, voie: 'ordercreate' as const, lignes: renvoi.lignes, detail: `propose_${renvoi.motif}` }
          : adresse !== null ? { ...adresse, detail: 'propose_adresse' } : null;
        if (propose !== null) {
          const issue = await e.creerGesteSimule({ decisionId: cible.decisionId, filId: d.filId, messageGmail: d.messageGmail, ...propose }).catch(() => 'echec' as const);
          c.geste?.(`${propose.detail}_${issue}`);
        }
        // RENVOI-FUTURLOG-1219 : sans fiche tirée du message, le renvoi que l'ISSUE lue chez Futurlog aurait fait proposer (core/renvoi-futurlog.ts) : dernier
        // message de Futurlog du ticket de la commande, écrit avant la réponse de l'équipe de ce rang (ce qui était connu quand elle a agi). Lecture de la base seule.
        const retenue = propose === null && e.messagesFuturlog !== undefined && d.entree != null ? commandeDeLaProposition(d.entree, d.sortie) : null;
        if (retenue !== null && d.entree != null) {
          const messages = await e.messagesFuturlog!(retenue.numero).catch(() => []);
          const lue = issueAvant(messages, reponse.le ?? c.maintenant ?? new Date());
          if (lue !== null) {
            const r = conclureRenvoiFuturlog(d.entree, retenue.numero, retenue.c, lue);
            if ('aucun' in r) c.geste?.(`renvoi_futurlog_non_${r.aucun}`);
            else {
              const issue = await e.creerGesteSimule({ decisionId: cible.decisionId, filId: d.filId, messageGmail: d.messageGmail, commande: r.commande, type: 'renvoi', voie: 'ordercreate', lignes: r.lignes, detail: `propose_${r.motif}` }).catch(() => 'echec' as const);
              c.geste?.(`propose_${r.motif}_${issue}`);
            }
          }
        }
      }
      // Rang 1 : la ligne de la première lecture (routes_ombre) comme avant, premier calcul gagnant. MOTEUR-ROUTES-OMBRE : un choix du moteur (étape
      // moteur_*) n'y entre jamais ; la ligne garde la sortie du routeur seul (l'exception d'origine de la reprise), le choix ne vit que dans la simulation.
      if (c.rang.rang === 1 && cible.etendue !== true) {
        const r1 = sortieDuRouteurSeul(d.sortie);
        const neuve = await e.ecrire({
          decisionId: cible.decisionId, filId: d.filId, messageGmail: d.messageGmail, memeMessage: d.messageGmail === cible.messageGmail,
          versionDecision: cible.versionRouteur, versionOmbre: c.versionOmbre, passageId: d.passageId, route: r1.route,
          routeAujourdhui: r1.routeAujourdhui, codeMessage: r1.codeMessage, motif: r1.motif, regle: r1.regle,
          flux: fluxDeDecision(r1), intentionA: d.A?.intention ?? null, intentionB: d.B?.intention ?? null,
          tokensEntree: d.tokens?.entree ?? null, tokensSortie: d.tokens?.sortie ?? null, sansClassifieur: d.tokens === null,
          reponseEquipeGmailId: reponse.id, reponseEquipeLe: reponse.le, source: c.source,
        });
        if (neuve) c.ecrites.n += 1;
      }
      return cible.decisionId;
    },
  };
}

export { sortieDuRouteurSeul };

// --- Exécution ---

export interface DepsOmbre extends EcrivainOmbre {
  boite: string;
  // Lecture des pièces par l'IA (Réglages, lecture_pieces_active), lue une fois par exécution ; absente : coupée. Chaque appel écrit sa ligne
  // appels_ia (usage `pieces`) par cet écrivain injecté, rattachée au passage de l'ombre.
  lecturePieces?(): Promise<boolean>;
  ecrireAppelPieces?(a: AppelPiece, passageId: number): Promise<boolean>;
  // Moteur de conversation (lot 3, tranche 2) : interrupteur moteur_actif, codes validés (porte H8) et plafond mensuel lus une fois par exécution.
  // Absent ou coupé : aucun moteur passé à executerPassage (sorties d'avant la tranche). Chaque appel écrit sa ligne appels_ia (usage `moteur`).
  // Moteur partout : `appelsJour`, appels du moteur depuis minuit (Paris), bornés par PLAFOND_APPELS_MOTEUR_JOUR (core/moteur.ts) ; absent : aucun plafond du jour.
  moteur?(): Promise<{ ouvert: boolean; valides: ReadonlySet<string>; incomplets?: ReadonlySet<string>; plafondMensuelAtteint: boolean; appelsJour?: number }>;
  ecrireAppelMoteur?(r: ResultatStructure<ChoixMoteur>, passageId: number): Promise<boolean>;
  // Réponse tirée de la base de connaissance, en ombre (H12 d, lot K4) : interrupteur connaissance_ombre_active, plafond mensuel et appels du jour lus
  // une fois par exécution. Absente ou coupée : aucun appel, version inchangée. Le dépôt écrit reponses_base, la file de questions et appels_ia.
  // plafondJour (H13, fin, §4) : réglage `reponse_base_max_par_jour` relu (absent : 30) ; absent du dépôt : le défaut.
  connaissance?(): Promise<{ ouvert: boolean; plafondMensuelAtteint: boolean; appelsJour: number; plafondJour?: number }>;
  depotBase?(passageId: number): DepotBase;
  // Voie C (Simon, 2026-11-23, core/redaction.ts) : rédaction d'un gabarit en ombre, quand le moteur n'a rien d'admissible ou passe. Réglage
  // `redaction_ombre_active` (absent : ouvert), plafond mensuel, rédactions du jour et `redaction_max_jour` lus une fois par exécution. Absente ou coupée :
  // aucun appel. Elle n'agit que moteur ouvert (ses étapes) ; ni elle ni les modèles appris n'entrent dans la version de l'ombre (limite nommée, tasks/todo.md).
  // `apprisActifs` = false (`modeles_appris_actifs` = non) : la réponse née de la voie C n'est pas portée par la simulation (absent = portée).
  redaction?(): Promise<{ ouvert: boolean; plafondMensuelAtteint: boolean; appelsJour: number; plafondJour: number; purgees?: number; apprisActifs?: boolean }>;
  depotRedaction?(passageId: number): DepotRedaction;
  // VOIEC-LIT-LA-BASE-1126 : fiches générales de la base, lues une fois par exécution et remises au rédacteur et au juge de la voie C (ombre seule).
  // Absente, vide ou illisible (comptée) : la voie C écrit comme avant, sans la base.
  fichesRedaction?(): Promise<CandidateBase[]>;
  // Moteur en dernier recours (lot 1, core/recours.ts) : `recours_actif` (absent = ouvert), `recours_max_jour`, `recours_motifs`, plafond mensuel et appels du
  // jour (usage `recours`) lus une fois par exécution. Absent ou coupé : aucun recours passé à executerPassage, version inchangée. Chaque appel écrit sa
  // ligne appels_ia (usage `recours`). Réglage illisible : lève (l'exécution s'arrête sans appel) ; plafond mensuel ou appels du jour illisibles : atteints.
  recours?(): Promise<{ ouvert: boolean; maxJour: number; motifs: string[]; plafondMensuelAtteint: boolean; appelsJour: number }>;
  ecrireAppelRecours?(r: ResultatStructure<SortieRecours>, passageId: number): Promise<boolean>;
  // Fiches des modèles appris actifs (R5), ajoutées au catalogue du moteur de l'ombre, lues une fois par exécution.
  appris?(): Promise<FicheModele[]>;
  // MODELES-PROCHES-1219 : texte de chaque modèle de la boutique (fichier du dépôt), lu une fois par exécution.
  modelesTextes?(): Promise<{ code: string; md: string }[]>;
  // Corrections de l'équipe et exemples gardés (CONSIGNES-OMBRE-1215), lus une fois par exécution ; illisibles : aucune correction (compté).
  consignes?(): Promise<{ consignes: ConsigneActive[]; exemples: ExempleGarde[] }>;
  // Étiquettes de l'équipe par sujet (ETIQUETTES-1215, core/etiquettes.ts), lues une fois par exécution ; lecture en échec : aucune étiquette.
  etiquettes?(): Promise<ReadonlyMap<string, PositionEtiquette>>;
  // RELANCE-SIMULEE-DELAI : délais de relance et de fin d'attente réglés par l'équipe (store/conversations.ts lireDelais), lus une fois par exécution ;
  // absents : délais par défaut du registre.
  delais?(): Promise<Delais>;
  arretActif(): Promise<boolean>;
  tablePresente(): Promise<boolean>;
  ombreOuverte(): Promise<boolean>;
  filsParPassage(): Promise<number>; // réglage ombre_fils_par_passage (mode chaîne) ; lève si illisible ou si la lecture échoue
  cibles(o: { jours: number; limite: number; version: string; complet?: boolean; nonVertsDe?: string; memesFilsDe?: string }): Promise<CibleOmbre[]>;
  // Rejeu complet : vrai seulement si la base porte la marque REJEU_COMPLET_MARQUE = `oui`. Absente (doublure) : refusé.
  baseJetable?(): Promise<boolean>;
  rangsSimules(filId: string, version: string): Promise<Set<number>>;
  // États laissés par les rangs déjà écrits du fil à cette version (null : ligne sans état) : un rang > 1 n'est rejoué que dans l'état du rang précédent.
  etatsSimules(filId: string, version: string): Promise<Map<number, EtatSimule | null>>;
  rangsOuverts?(filId: string, version: string): Promise<Map<number, Date>>; // lignes ouvertes (rang > 1 sans réponse) : rang -> instant du calcul
  fermerRangOuvert?(filId: string, version: string, rang: number, reponse: ReponseEquipe & { le: Date }): Promise<boolean>;
  compterCibles?(o: { jours: number; version: string; complet?: boolean; nonVertsDe?: string; memesFilsDe?: string }): Promise<number>; // cibles éligibles sans plafond
  // Version de l'ombre : la valeur de l'interrupteur des pièces et, moteur ouvert, les codes validés y entrent (lus une fois par exécution).
  // Base ouverte (lot K4) : l'interrupteur et la version de la réponse tirée de la base y entrent.
  // `reglages` (R10B-OMBRE-REGLAGE) : posé seulement si `reglages()` l'est ; absent, les trois arguments d'avant, rien de plus.
  // `recours` : posé seulement recours ouvert (sa version et ses motifs entrent dans la version) ; absent, les arguments d'avant.
  version(piecesOuvertes?: boolean, moteur?: { ouvert: boolean; valides: ReadonlySet<string>; incomplets?: ReadonlySet<string> }, base?: boolean, reglages?: ReglagesRouteur, recours?: { version: string; motifs: readonly string[] }): Promise<string>;
  // Réglages de décision du passage (store/modeles.ts lireReglagesDuRouteur, la fonction même de main) lus UNE fois par exécution : ils règlent chaque simulation et la version.
  // Absent : routeur d'avant (réglages fermés), interrupteur des pièces lu par `lecturePieces`. Lecture seule : l'ombre n'écrit rien dehors.
  reglages?(): Promise<ReglagesRouteur>;
  noterEssais(decisionIds: number[]): Promise<void>;
  verrouillerOmbre(): Promise<boolean>;
  deverrouillerOmbre(): Promise<boolean>;
  verrouiller(): Promise<boolean>;
  deverrouiller(): Promise<boolean>;
  demarrer(comptes: Record<string, number>): Promise<number>;
  clore(id: number, bilan: BilanPassage): Promise<void>;
  sources(): Promise<Sources>;
  maintenant(): Date;
  journal(ligne: string): void;
}
export interface IssueOmbre {
  issue: 'arret' | 'table_absente' | 'coupe' | 'ombre_en_cours' | 'aucune_cible' | 'verrou_tenu' | 'fait' | 'echec' | 'rejeu_complet_refuse';
  passageId: number | null;
  comptes: Record<string, number>;
}

export async function executerOmbre(d: DepsOmbre, o: OptionsOmbre): Promise<IssueOmbre> {
  const sortie = (issue: IssueOmbre['issue'], journal: string): IssueOmbre => {
    d.journal(`ombre fil_humain : ${journal}`);
    return { issue, passageId: null, comptes: {} };
  };
  // Chemin coupé : lectures seules, avant tout verrou, toute écriture et tout appel externe.
  if (await d.arretActif()) return sortie('arret', "interrupteur d'arrêt actif, rien");
  // Rejeu complet : jamais sur la base de production (marque positive absente), avant tout verrou, toute écriture et tout appel externe.
  if (o.etiquette !== undefined && !(await (d.baseJetable?.() ?? Promise.resolve(false)).catch(() => false))) {
    return sortie('rejeu_complet_refuse', `rejeu complet refusé : marque ${REJEU_COMPLET_MARQUE} absente (base de production ou non marquée), rien`);
  }
  if (!(await d.tablePresente())) return sortie('table_absente', 'table routes_ombre absente (migration 0023 pas encore appliquée), rien');
  if (!(await d.ombreOuverte())) return sortie('coupe', 'interrupteur ombre_humain_active coupé, rien');
  // Chaîne : le nombre de conversations est celui du réglage. Illisible ou lecture en échec : l'exécution s'arrête avant tout verrou, toute écriture et
  // tout appel externe, avec une erreur claire ; jamais un nombre supposé.
  let max = o.max;
  if (max === null) {
    try {
      max = await d.filsParPassage();
    } catch (e) {
      d.journal(`ombre fil_humain : réglage ${CLE_FILS_REJOUES} illisible ou lecture en échec (${erreurCourte(e)}), exécution arrêtée`);
      throw new Error(`ombre : réglage ${CLE_FILS_REJOUES} illisible ou lecture en échec, exécution arrêtée`);
    }
  }
  const resolues: OptionsResolues = { ...o, max, maxSimulations: o.maxSimulations ?? simulationsDeFils(max) };
  if (!(await d.verrouillerOmbre())) return sortie('ombre_en_cours', 'une autre exécution de l\'ombre est en cours, rien');
  try {
    return await executerOmbreVerrouillee(d, resolues, sortie);
  } finally {
    await d.deverrouillerOmbre().catch(() => false);
  }
}

async function executerOmbreVerrouillee(d: DepsOmbre, o: OptionsResolues, sortie: (issue: IssueOmbre['issue'], journal: string) => IssueOmbre): Promise<IssueOmbre> {
  // Interrupteur des pièces lu une seule fois par exécution : il entre dans la version et règle chaque appel d'executerPassage.
  const reglages = await d.reglages?.();
  const piecesActives = reglages === undefined ? (await d.lecturePieces?.()) === true : reglages.piecesOuvertes;
  const lecteurMoteur = await d.moteur?.();
  // Plafond mensuel atteint au départ : l'exécution tourne moteur coupé, sous la version du moteur coupé (ses simulations sont justes pour cette
  // version). Jamais une version « ouvert » remplie de sorties sans moteur : (fil, rang, version) est unique, elles ne seraient jamais refaites.
  const plafondAuDepart = lecteurMoteur?.ouvert === true && lecteurMoteur.plafondMensuelAtteint === true;
  const moteurLu = lecteurMoteur?.ouvert === true && !plafondAuDepart ? lecteurMoteur : undefined;
  // Base de connaissance : comme le moteur, plafond mensuel atteint au départ = exécution sous la version « base coupée », sans appel.
  const lecteurBase = await d.connaissance?.();
  const baseLue = lecteurBase?.ouvert === true && !lecteurBase.plafondMensuelAtteint && d.depotBase !== undefined ? lecteurBase : undefined;
  const lecteurRedaction = await d.redaction?.();
  const redactionLue = lecteurRedaction?.ouvert === true && !lecteurRedaction.plafondMensuelAtteint && d.depotRedaction !== undefined ? lecteurRedaction : undefined;
  // Flux de la voie C coupé sur l'écran des flux (`marche_question_produit`) : aucun modèle appris au catalogue ; la rédaction s'exclut d'elle-même
  // (core/redaction.ts exclusionRedaction, `flux_coupe`, lue sur l'entrée de chaque simulation).
  const fluxVoieCCoupe = reglages?.fluxCoupes?.includes(FLUX_REDACTION) === true;
  // Un modèle né pendant l'exécution (voie C, `redaction_naissance_creer`) est relu avant la simulation suivante (2026-11-24 : « réutilisé ensuite », même
  // rejeu) : le moteur et le recours des simulations suivantes le voient au catalogue.
  let appris = moteurLu === undefined ? undefined : fluxVoieCCoupe ? [] : await d.appris?.();
  // Corrections de l'équipe (CONSIGNES-OMBRE-1215) : appliquées aux cas semblables, en ombre, hors version (comme les modèles appris : limite nommée).
  const consignesLues = await d.consignes?.().catch(() => null);
  const applicables = consignesLues === null || consignesLues === undefined ? null : consignesApplicables(consignesLues.consignes, consignesLues.exemples);
  const etiquettes = await d.etiquettes?.().catch(() => null);
  let apprisPerimes = false;
  const moteurVersion = moteurLu === undefined ? undefined : { ouvert: true, valides: moteurLu.valides, ...(moteurLu.incomplets ? { incomplets: moteurLu.incomplets } : {}) };
  // Recours (lot 1) : comme le moteur, plafond mensuel atteint au départ = exécution sous la version « recours coupé », sans appel.
  const lecteurRecours = await d.recours?.();
  const recoursLu = lecteurRecours?.ouvert === true && !lecteurRecours.plafondMensuelAtteint ? lecteurRecours : undefined;
  const versionCalculee = recoursLu !== undefined
    ? await d.version(piecesActives, moteurVersion, baseLue !== undefined, reglages, { version: VERSION_RECOURS, motifs: recoursLu.motifs })
    : reglages !== undefined
    ? await d.version(piecesActives, moteurVersion, baseLue !== undefined, reglages)
    : baseLue === undefined
      ? (moteurVersion === undefined ? await d.version(piecesActives) : await d.version(piecesActives, moteurVersion))
      : await d.version(piecesActives, moteurVersion, true);
  // Rejeu complet : l'étiquette entre dans la version (lignes neuves, jamais mêlées à la chaîne) ; essais et espacement ignorés, aucune tentative notée.
  const complet = o.etiquette !== undefined;
  const versionOmbre = complet ? `${versionCalculee}~${o.etiquette}` : versionCalculee;
  const restreint = { ...(complet && o.nonVertsDe !== undefined ? { nonVertsDe: o.nonVertsDe } : {}), ...(complet && o.memesFilsDe !== undefined ? { memesFilsDe: o.memesFilsDe } : {}) };
  const cibles = (await d.cibles({ jours: o.jours, limite: o.max, version: versionOmbre, ...(complet ? { complet } : {}), ...restreint })).slice(0, o.max);
  if (cibles.length === 0) return sortie('aucune_cible', 'aucune cible');
  // Le plafond (o.max) laisse de côté les cibles éligibles en plus : comptées, jamais passées sous silence (reprises à une exécution suivante).
  const eligibles = d.compterCibles === undefined ? cibles.length : await d.compterCibles({ jours: o.jours, version: versionOmbre, ...(complet ? { complet } : {}), ...restreint });
  const decompteCibles = { cibles_eligibles: Math.max(eligibles, cibles.length), cibles_laissees: Math.max(0, eligibles - cibles.length), cibles_elargies: cibles.filter((c) => c.etendue === true).length };
  // Verrou le temps d'ouvrir la ligne (demarrerPassage passe en échec les passages `en_cours` : sûr seulement sous le verrou), puis rendu.
  if (!(await d.verrouiller())) return sortie('verrou_tenu', 'un passage tient le verrou, rien (retenté au prochain lancement)');
  let passageId: number;
  try {
    passageId = await d.demarrer({ ...MARQUEUR_OMBRE });
  } finally {
    await d.deverrouiller().catch(() => false);
  }
  const reponses = new Map<string, ReponseEquipe>();
  const ecrites = { n: 0, simulations: 0 };
  const comptes: Record<string, number> = plafondAuDepart ? { moteur_plafond_mensuel: 1 } : {};
  if (lecteurBase?.ouvert === true && baseLue === undefined) comptes.base_plafond_mensuel = 1;
  // Base sans moteur : la reprise (diagnostic.reprise) n'est jamais tranchée, peu de demandes admissibles ; compté, jamais caché.
  if (baseLue !== undefined && moteurLu === undefined) comptes.base_sans_moteur = 1;
  const compterBase = (cle: string): void => { comptes[cle] = (comptes[cle] ?? 0) + 1; };
  if (lecteurRedaction?.ouvert === true && redactionLue === undefined) comptes.redaction_plafond_mensuel = 1;
  if (lecteurRedaction?.purgees !== undefined && lecteurRedaction.purgees !== 0) comptes[lecteurRedaction.purgees < 0 ? 'redaction_purge_en_echec' : 'redactions_purgees'] = Math.abs(lecteurRedaction.purgees);
  if (redactionLue !== undefined && moteurLu === undefined) comptes.redaction_sans_moteur = 1;
  if (appris !== undefined) comptes.modeles_appris_actifs = appris.length;
  if (lecteurRecours?.ouvert === true && recoursLu === undefined) comptes.recours_plafond_mensuel = 1;
  // Rejeu complet (base jetable seule, `complet`) : plafonds de la voie C et de la base relevés à PLAFOND_REDACTION_REJEU et PLAFOND_BASE_REJEU, par exécution
  // et par jour (la chaîne garde 5 et 20 par exécution, et le réglage du jour) ; le plafond mensuel et le disjoncteur restent.
  const compteurDeRedaction = redactionLue === undefined || moteurLu === undefined ? null
    : complet ? compteurRedaction(redactionLue.appelsJour, Math.max(redactionLue.plafondJour, PLAFOND_REDACTION_REJEU), PLAFOND_REDACTION_REJEU)
      : compteurRedaction(redactionLue.appelsJour, redactionLue.plafondJour);
  const fichesDeRedaction = compteurDeRedaction === null || d.fichesRedaction === undefined ? [] : await d.fichesRedaction().catch(() => { comptes.redaction_base_illisible = 1; return []; });
  const baseRedaction = fichesDeRedaction.length > 0 ? blocGenerales(fichesDeRedaction) : undefined;
  if (baseRedaction !== undefined) comptes.redaction_base_fiches = fichesDeRedaction.length;
  // MODELES-PROCHES-1219 : tous les modèles de la boutique indexés une fois par exécution ; chaque message n'en reçoit que les plus proches.
  const indexModeles = compteurDeRedaction === null || d.modelesTextes === undefined ? null : indexerModeles(await d.modelesTextes().catch(() => { comptes.redaction_modeles_illisibles = 1; return []; }));
  if (indexModeles !== null) comptes.redaction_modeles_indexes = indexModeles.modeles.length;
  const modelesPour = (m: { objet: string; texte: string }): { modeles?: string } => {
    if (indexModeles === null) return {};
    const b = blocModelesProches(indexModeles, `${m.objet} ${stripQuoted(m.texte)}`);
    if (b === undefined) return {};
    comptes.redaction_modeles_proches = (comptes.redaction_modeles_proches ?? 0) + 1;
    return { modeles: b.texte };
  };
  const compteurDeBase = baseLue === undefined ? null
    : complet ? compteurBase(PLAFOND_BASE_REJEU, baseLue.appelsJour, Math.max(baseLue.plafondJour ?? 0, PLAFOND_BASE_REJEU))
      : compteurBase(PLAFOND_BASE_OMBRE, baseLue.appelsJour, baseLue.plafondJour);
  let delais: Delais | undefined; // lu dans le try ci-dessous : une lecture en échec clôt le passage en échec, jamais `en_cours` sans bilan
  // RESERVATION-REFUS-OMBRE : chaque envoi simulé que reserverEnvoi refuserait (deux_questions, conversation_gelee, relance_hors_echeance) est compté.
  const refus = (motif: string): void => { comptes[`ombre_refus_reservation_${motif}`] = (comptes[`ombre_refus_reservation_${motif}`] ?? 0) + 1; };
  // H9, tranche 5 : fiches de remboursement simulées, comptées à part par issue (creee, existe, sans_dossier, echec).
  const fiche = (issue: string): void => { comptes[`ombre_fiche_remboursement_${issue}`] = (comptes[`ombre_fiche_remboursement_${issue}`] ?? 0) + 1; };
  // H12 b, lot E : fiches de geste simulées, comptées à part par issue.
  const geste = (issue: string): void => { comptes[`ombre_fiche_geste_${issue}`] = (comptes[`ombre_fiche_geste_${issue}`] ?? 0) + 1; };
  const signalement = (issue: string): void => { comptes[`ombre_signalement_${issue}`] = (comptes[`ombre_signalement_${issue}`] ?? 0) + 1; };
  // Lot D : lectures des montants d'une fiche, un budget pour toute l'exécution, comptées par issue (coût mesuré dans le bilan du passage).
  const budgetMontants = { restants: MONTANTS_PAR_EXECUTION };
  const compterMontants = (issue: IssueMontants): void => { comptes[`ombre_montants_${issue}`] = (comptes[`ombre_montants_${issue}`] ?? 0) + 1; };
  const decomptes = { fils_lus: 0, rangs_neufs: 0, rangs_hors_rang: 0, fils_illisibles: 0, rangs_ouverts_fermes: 0, elargies_sans_reponse: 0, rangs_sans_etat_precedent: 0 };
  const bilanDe = (statut: BilanPassage['statut'], erreur?: unknown): BilanPassage => ({
    statut, comptes: { ...comptes, ...MARQUEUR_OMBRE, cibles: cibles.length, lignes_ombre: ecrites.n, simulations: ecrites.simulations, ...decomptes, ...decompteCibles },
    ...(erreur === undefined ? {} : { erreur }),
  });
  let bilan: BilanPassage;
  try {
    delais = await d.delais?.();
    const maintenant = d.maintenant();
    const base = lectureFuturlogUnique(await d.sources());
    // Pièces : codes gardés en mémoire le temps de l'exécution (une pièce lue une fois pour tous ses rangs) ; un seul budget pour toute l'exécution
    // (un seul passage_id) : plafond de pièces, durée et arrêt sur erreur fatale valent par exécution, jamais par simulation.
    const cachePieces = new Map<string, CodesPiece>();
    const budgetPieces = budgetNeuf();
    const ecrirePiece = d.ecrireAppelPieces;
    // Moteur : un budget pour toute l'exécution (plafond d'appels, arrêt sur erreur fatale, plafond mensuel lu au départ).
    const budgetMoteur = budgetMoteurNeuf(false, moteurLu?.appelsJour);
    const ecrireMoteur = d.ecrireAppelMoteur;
    // Recours : un budget pour toute l'exécution (plafond par exécution, `recours_max_jour` moins les appels du jour, disjoncteur). Recours ouvert sans
    // source d'appel : l'exécution échoue avant toute simulation (jamais une version « recours ouvert » remplie de sorties sans recours).
    const budgetRecours = budgetRecoursNeuf({ maxJour: recoursLu?.maxJour, appelsDuJour: recoursLu?.appelsJour });
    const ecrireRecours = d.ecrireAppelRecours;
    if (recoursLu !== undefined && base.choisirRecours === undefined) throw new Error('ombre : recours ouvert sans source d\'appel');
    const clientBase = base.clientPieces; // même client Claude que les pièces (clé du service) ; absent : aucun appel, compté
    if (compteurDeBase !== null && clientBase === undefined) comptes.base_sans_client = 1;
    if (compteurDeRedaction !== null && clientBase === undefined) comptes.redaction_sans_client = 1;
    let reussi = true;
    let restantes = o.maxSimulations;
    simulations: for (const cible of cibles) {
      if (restantes <= 0) break; // budget de simulations épuisé : les fils suivants gardent leurs tentatives ; un fil coupé redevient cible (asimuler)
      // Budget du moteur épuisé : arrêt avant de compter une tentative (même règle dans la boucle des rangs ci-dessous).
      if (moteurLu !== undefined && !moteurActif(true, budgetMoteur)) {
        comptes.moteur_budget_epuise = 1;
        d.journal('ombre fil_humain : budget du moteur épuisé, simulations suivantes reportées');
        break;
      }
      if (recoursLu !== undefined && !recoursPossible(budgetRecours)) {
        comptes.recours_budget_epuise = 1;
        d.journal('ombre fil_humain : budget du recours épuisé, simulations suivantes reportées');
        break;
      }
      // Une seule lecture du fil par cible : tous ses rangs sont tirés de ce fil (Gmail n'est jamais relu par rang).
      let lu: FilGmail | null = null;
      if (!complet) await d.noterEssais([cible.decisionId]); // juste avant son calcul : un plantage la compte, une cible jamais atteinte ne compte rien
      try {
        lu = await base.lireFil(cible.filId);
      } catch {
        lu = null; // aucune cause gardée : elle pourrait citer le fil
      }
      if (lu === null) { decomptes.fils_illisibles += 1; reussi = false; continue; }
      decomptes.fils_lus += 1;
      const { rangs, horsRang } = rangsDuFil(lu, d.boite);
      // Cible élargie (prise de main depuis l'application) sans réponse de l'équipe dans Gmail : rien à simuler « juste avant votre réponse ». Aucune
      // ligne écrite : un rang 1 sans réponse ne se fermerait jamais (seuls les rangs > 1 se ferment) et ferait dire à l'onglet Simulé autre chose que
      // la page. La tentative reste comptée (sinon, à zéro essai, la cible passerait en tête à chaque passage et prendrait la place des autres) : la cible
      // revient au plus ESSAIS_OMBRE_MAX fois, espacées de ESPACEMENT_ESSAIS_H heures, et une réponse arrivée entre-temps la simule ; au-delà, la mesure
      // la compte en abandon (requeteAbandonsOmbre), rattrapable.
      if (cible.etendue === true && rangs.length === 1 && rangs[0]!.reponseLe === null) { decomptes.elargies_sans_reponse += 1; continue; }
      decomptes.rangs_hors_rang += horsRang;
      const faits = await d.rangsSimules(cible.filId, versionOmbre);
      // Ligne ouverte déjà écrite : refaite seulement si la cliente a écrit depuis son calcul ; si seule la réponse de l'équipe est arrivée, l'entrée est la
      // même : les deux colonnes de réponse, sans appel d'IA.
      const ouvertes = (await d.rangsOuverts?.(cible.filId, versionOmbre)) ?? new Map<number, Date>();
      const aFaire: RangFil[] = [];
      for (const r of rangs) {
        const calcule = ouvertes.get(r.rang);
        if (calcule === undefined) { if (!faits.has(r.rang)) aFaire.push(r); continue; }
        if (Math.max(...r.fil.messages.map((m) => new Date(m.date).getTime())) > calcule.getTime()) aFaire.push(r);
        else if (r.reponseLe !== null && await d.fermerRangOuvert?.(cible.filId, versionOmbre, r.rang, { id: r.reponseId, le: r.reponseLe })) decomptes.rangs_ouverts_fermes += 1;
      }
      const etats = await d.etatsSimules(cible.filId, versionOmbre);
      const neufs = aFaire.slice(0, restantes);
      for (const rang of neufs) {
        // Rejeu chaîné : un rang > 1 n'est jamais rejoué comme une demande neuve. Sans l'état du rang précédent (non encore calculé, ou ligne sans état), il
        // attend une exécution suivante : aucun appel d'IA, compté.
        const precedent = rang.rang === 1 ? null : etats.get(rang.rang - 1) ?? null;
        if (rang.rang > 1 && precedent === null) { decomptes.rangs_sans_etat_precedent += 1; continue; }
        // Budget du moteur épuisé (plafond d'appels, erreur fatale) : arrêt de l'exécution. Les rangs suivants restent à simuler sous la version
        // « ouvert » à une exécution suivante, jamais écrits ici sans moteur.
        if (moteurLu !== undefined && !moteurActif(true, budgetMoteur)) {
          comptes.moteur_budget_epuise = 1;
          d.journal('ombre fil_humain : budget du moteur épuisé, simulations suivantes reportées');
          break simulations;
        }
        if (recoursLu !== undefined && !recoursPossible(budgetRecours)) {
          comptes.recours_budget_epuise = 1;
          d.journal('ombre fil_humain : budget du recours épuisé, simulations suivantes reportées');
          break simulations;
        }
        restantes -= 1;
        decomptes.rangs_neufs += 1;
        if (apprisPerimes && d.appris !== undefined) {
          appris = await d.appris();
          apprisPerimes = false;
          comptes.modeles_appris_relus = (comptes.modeles_appris_relus ?? 0) + 1;
          comptes.modeles_appris_actifs = appris.length;
        }
        const faitsLus = new Map<string, boolean>();
        const baseRepondue = new Set<string>();
        const voieCRepondue = new Map<string, string>(); // fil → code du modèle appris (A<id>) né ou renforcé à ce rang par la voie C
        // Lot R1 : faits lus « à la date » du dernier message de la cliente de ce rang (core/faits-a-la-date.ts) ; les faits masqués sont comptés par code et,
        // lot R3, écrits sur la simulation (le set est rempli par les lectures, avant l'écriture de la ligne).
        const masques = new Set<CodeMasque>();
        const stockage = stockageOmbre(d, { cibles: [cible], versionOmbre, source: o.source, ...(o.etiquette === undefined ? {} : { rejeuComplet: true }), reponses, rang, rangsDuFil: rangs.length, ecrites, etatPrecedent: precedent, etatsSimules: etats, faitsLus, maintenant, baseRepondue, voieCRepondue, faitsMasques: masques,
          echeances: { relanceValidee: (code) => moteurLu?.valides.has(code) === true, garde: true, ...(delais === undefined ? {} : { delais }), refus }, fiche, geste, signalement,
          ...(base.montantsDeCommande === undefined ? {} : { montants: { lire: base.montantsDeCommande, budget: budgetMontants, compter: compterMontants } }) });
        const t = new Date(Math.max(...rang.fil.messages.map((m) => m.date)));
        const sourcesDuRang = Number.isFinite(t.getTime()) ? sourcesALaDate(base, t, (cs) => d.lireObservations(cs), (m) => masques.add(m)) : base;
        // PIECES-RECOURS-OUVERTES : durée de lecture des pièces comptée par simulation (le plafond d'appels et l'arrêt restent ceux de l'exécution).
        budgetPieces.debutMs = null;
        const r = await executerPassage(sourcesOmbre(sourcesDuRang, [cible], reponses, rang), stockage, {
          boite: d.boite, maintenant, curseur: null, passageId, passage: creneauParis(maintenant), versionRouteur: versionOmbre, mode: 'ombre',
          modesFlux: {}, rejeu: 1, plafond: 1, journal: d.journal, etatSimule: precedent, faitsLus: (filId, lus) => faitsLus.set(filId, lus),
          ...(applicables === null || (applicables.actives.size === 0 && consignesLues!.consignes.length === 0 && consignesLues!.exemples.length === 0) ? {} : {
            consignes: { actives: applicables.actives, valides: new Set(Object.keys(MODELES)), jugements: { consignes: consignesLues!.consignes, exemples: consignesLues!.exemples } },
          }),
          ...(etiquettes === null || etiquettes === undefined || etiquettes.size === 0 ? {} : { etiquettes }),
          suiteAutreOmbre: true, // SUITE-AUTRE-OMBRE-1203 : levée des suites `autre` sûres, ombre seule (jobs/passage.ts ParametresPassage.suiteAutreOmbre)
          ...(rang.anterieurs === undefined ? {} : { numerosConnusRejeu: numerosAnterieurs(rang.anterieurs, cible.filId, d.boite) }),
          ...(rang.reponseEquipe === undefined ? {} : { reponseEquipeRejeu: rang.reponseEquipe }),
          // Mêmes réglages de décision que le passage (R10B-OMBRE-REGLAGE) ; `moteur_envoi` ne change que la date d'envoi, que l'ombre ne pose jamais (moteur `ombre`, sans `envoi`).
          ...(reglages === undefined ? {} : parametresDesReglages(reglages)),
          lecturePieces: {
            active: piecesActives, cache: cachePieces, budget: budgetPieces, plafond: PIECES_MAX_PAR_EXECUTION_OMBRE, ...(ecrirePiece ? { ecrireAppel: (a: AppelPiece) => ecrirePiece(a, passageId) } : {}),
          },
          ...(compteurDeBase === null || clientBase === undefined ? {} : {
            // Rend vrai quand la base a proposé une réponse (issue `ok`) : préséance base, recours, voie C (jobs/passage.ts).
            connaissance: async (c: { filId: string; sortie: Readonly<Sortie>; entree?: Readonly<Entree>; message: { objet: string; texte: string }; noms: string[] }) => {
              const texte = stripQuoted(c.message.texte);
              // VOIEC-GARDES-REF7 : fermetures réelles de la base en ombre (le motif n'en est plus une) : exclusion dure, dossier Futurlog déjà ouvert.
              // Sans entrée (doublure d'avant le lot) : aucune fermeture supposée, mais aucune ouverture non plus (`dure_sans_entree`).
              const dure = c.entree === undefined ? 'sans_entree' : exclusionDure({ entree: c.entree, sortie: c.sortie, texte, ombre: true })
                ?? (c.entree.fil.dossier !== null || c.entree.fil.dossierDejaTicket || c.entree.fil.numeroDossier !== null ? 'reclamation' : null);
              const issue = await traiterParLaBase(d.depotBase!(passageId), clientBase, {
                chemin: 'ombre', jeu: 'confirme', message: c.message, noms: c.noms,
                admissibilite: {
                  chemin: 'ombre', codeMessage: c.sortie.codeMessage ?? null, motif: c.sortie.motif, urgente: c.sortie.urgente,
                  etape: c.sortie.diagnostic.etape ?? null, reprise: c.sortie.diagnostic.reprise !== undefined, texte, dure,
                  // SANTE-1201 : un fil repris par l'équipe ferme le chemin santé (décision 22), même en ombre.
                  ...(c.entree === undefined ? {} : { filHumain: filHumain(c.entree) }),
                },
                simulation: { filId: c.filId, rang: rang.rang, versionOmbre },
              }, compteurDeBase, compterBase);
              const repondu = issue.etat === 'ecrit' && issue.issue === 'ok';
              if (repondu) baseRepondue.add(c.filId);
              // Fiche santé de prudence `reaction` (SANTE-1201) : la réponse part ET le dossier est signalé à l'équipe (jobs/passage.ts : urgence, route du jour).
              return repondu && issue.prudence === 'reaction' ? 'signaler' : repondu;
            },
          }),
          ...(compteurDeRedaction === null || clientBase === undefined ? {} : {
            redaction: async (c: { filId: string; sortie: Readonly<Sortie>; apres: Readonly<Sortie>; entree: Readonly<Entree>; message: { objet: string; texte: string }; noms: string[] }) => {
              await traiterRedaction(d.depotRedaction!(passageId), clientBase, {
                sortie: c.sortie, apres: c.apres, entree: c.entree, message: c.message, texte: stripQuoted(c.message.texte), noms: c.noms,
                simulation: { filId: c.filId, rang: rang.rang, versionOmbre }, ...(baseRedaction === undefined ? {} : { base: baseRedaction }),
                ...modelesPour(c.message),
              }, compteurDeRedaction, (cle) => {
                compterBase(cle);
                if (cle === 'redaction_naissance_creer' && moteurLu !== undefined && !fluxVoieCCoupe) apprisPerimes = true;
              }, { repondu: (code) => { if (redactionLue?.apprisActifs !== false) voieCRepondue.set(c.filId, code); } });
            },
          }),
          ...(moteurLu === undefined ? {} : {
            moteur: {
              valides: moteurLu.valides, ombre: true, budget: budgetMoteur, ...(moteurLu.incomplets ? { incomplets: moteurLu.incomplets } : {}),
              ...(appris === undefined || appris.length === 0 ? {} : { appris }),
              ...(ecrireMoteur ? { ecrireAppel: (x: ResultatStructure<ChoixMoteur>) => ecrireMoteur(x, passageId) } : {}),
            },
          }),
          // Recours en ombre : `ombre` vrai (fil_humain n'exclut pas : le rejeu est coupé avant la réponse de l'équipe), route du jour toujours exception.
          ...(recoursLu === undefined ? {} : {
            recours: {
              valides: moteurLu?.valides ?? new Set<string>(), ombre: true, budget: budgetRecours, motifsSouples: recoursLu.motifs,
              ...(appris === undefined || appris.length === 0 ? {} : { appris }),
              ...(ecrireRecours ? { ecrireAppel: (x: ResultatStructure<SortieRecours>) => ecrireRecours(x, passageId) } : {}),
            },
          }),
        });
        reussi &&= r.reussi;
        for (const m of masques) comptes[`ombre_fait_masque_${m}`] = (comptes[`ombre_fait_masque_${m}`] ?? 0) + 1;
        if (masques.size > 0) comptes.ombre_rangs_faits_masques = (comptes.ombre_rangs_faits_masques ?? 0) + 1;
        // Comptes cumulés, sauf les valeurs d'état de la lecture Futurlog unique (même lecture à chaque appel) : gardées une fois.
        for (const [cle, n] of Object.entries(r.comptes)) comptes[cle] = ETATS_UNIQUES.has(cle) ? Math.max(comptes[cle] ?? 0, n) : (comptes[cle] ?? 0) + n;
        // Erreur fatale de lecture (clé, droit, modèle) : l'exécution échoue et aucune simulation suivante ne rappelle l'API.
        // Erreur fatale du moteur (clé, droit, modèle) : l'exécution échoue, comme pour les pièces ; l'arrêt de la boucle se fait au tour suivant.
        if (budgetMoteur.arrete || budgetRecours.arrete) reussi = false;
        if (budgetPieces.arrete) {
          reussi = false;
          d.journal('ombre fil_humain : lecture des pièces arrêtée (erreur fatale), simulations suivantes abandonnées');
          break simulations;
        }
      }
    }
    bilan = bilanDe(reussi ? 'reussi' : 'echec');
  } catch (e) {
    bilan = bilanDe('echec', e);
    d.journal(`ombre fil_humain : passage ${passageId} en échec (${erreurCourte(e)})`);
  }
  try {
    await d.clore(passageId, bilan);
  } catch (e) {
    // Un passage réel démarré entre-temps a pu clore la ligne en `interrompu` : les lignes d'ombre restent valides.
    d.journal(`ombre fil_humain : clôture du passage ${passageId} impossible (${erreurCourte(e)})`);
  }
  d.journal(`ombre fil_humain : passage ${passageId}, ${cibles.length} cible(s), ${ecrites.simulations} simulation(s), ${ecrites.n} ligne(s) première lecture : ${cibles.map((c) => hacherId(c.filId)).join(' ')}`);
  return { issue: bilan.statut === 'reussi' ? 'fait' : 'echec', passageId, comptes: bilan.comptes ?? {} };
}

// Branchements réels sur une base ouverte ; `sources` injectable (tests sur base jetable, doublures des systèmes externes).
export function depsReelles(base: Base, boite: string, sources: () => Promise<Sources>, journal: (l: string) => void = console.log): DepsOmbre {
  const { db, sql } = base;
  return {
    boite,
    arretActif: () => lireInterrupteur(db),
    tablePresente: () => tableOmbrePresente(db),
    baseJetable: async () => (await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, REJEU_COMPLET_MARQUE)))[0]?.valeur === 'oui',
    ombreOuverte: () => lireInterrupteurOmbre(db),
    filsParPassage: () => lireOmbreFils(db),
    cibles: (o) => requeteCiblesOmbre(db, o),
    rangsSimules: (filId, version) => rangsSimules(db, filId, version),
    etatsSimules: async (filId, version) => new Map([...(await etatsSimules(db, filId, version))].map(([rang, brut]) => [rang, etatSimuleLu(brut)])),
    rangsOuverts: (filId, version) => rangsOuverts(db, filId, version),
    fermerRangOuvert: (filId, version, rang, reponse) => fermerRangOuvert(db, filId, version, rang, reponse),
    compterCibles: (o) => compterCiblesOmbre(db, o),
    version: async (piecesOuvertes, moteur, baseOuverte, reglages, recours) => versionDuRouteur(undefined, await empreinteOmbre(db, piecesOuvertes, moteur, baseOuverte === true, reglages, recours)),
    reglages: () => lireReglagesDuRouteur(db),
    noterEssais: (ids) => noterEssais(db, ids),
    verrouillerOmbre: () => verrouillerOmbre(db),
    deverrouillerOmbre: () => deverrouillerOmbre(db),
    verrouiller: () => verrouiller(sql),
    deverrouiller: () => deverrouiller(sql),
    demarrer: (comptes) => demarrerPassage(db, 'ombre', false, comptes),
    // Coûts IA des classifieurs de l'ombre dans appels_ia, comme un passage (store/appels-ia.ts) : ne lève jamais, ne change aucune simulation.
    clore: async (id, bilan) => { await clorePassage(db, id, bilan); await journaliserCoutsDuPassage(db, id, bilan.comptes ?? {}); },
    sources,
    lireObservations: (commandes) => lireObservations(db, commandes),
    ecrireSimulation: (ligne) => ecrireSimulation(db, ligne),
    creerFicheSimulee: (f) => creerFicheSimulee(db, f),
    messagesFuturlog: (commande) => messagesFuturlogDeLaCommande(db, commande),
    async creerGesteSimule(f) {
      const [d] = await db.select({ dossierId: decisions.dossierId }).from(decisions).where(eq(decisions.id, f.decisionId)).limit(1);
      if (d?.dossierId == null) return 'sans_dossier';
      return (await creerGeste(db, { ...f, dossierId: d.dossierId, position: 'ombre' })).issue;
    },
    ecrire: async (ligne) => {
      const neuve = await ecrireOmbre(db, ligne);
      // Sous-catégorie de « Autre » (migration 0024) : l'application ne lit jamais routes_ombre, l'intention de la route d'ombre lui est recopiée en
      // code. Au mieux : la table peut ne pas exister encore (le pas d'ombre ne migre jamais), la ligne d'ombre reste écrite.
      // Pièce non demandée : A et B lisent le texte pour la mesure, mais la catégorie affichée ne change pas (core/sous-categorie-codes.ts).
      if (neuve && ligne.motif !== 'piece_jointe_inattendue') await ecrireIntentionOmbre(db, ligne.decisionId, ligne.intentionA ?? ligne.intentionB ?? null).catch(() => false);
      return neuve;
    },
    lecturePieces: () => lecturePiecesOuverte(db),
    delais: () => lireDelais(db),
    ecrireAppelPieces: (a, passageId) => enregistrerAppel(db, { usage: 'pieces', modele: a.modele, jetons: a.jetons, passageId }),
    // Plafond mensuel illisible : tenu pour atteint (aucun appel du moteur).
    moteur: async () => {
      if (!(await moteurOuvert(db))) return { ouvert: false, valides: new Set<string>(), plafondMensuelAtteint: true };
      const atteint = await lireCouts(db, new Date()).then((c) => c.etat === 'atteint', () => true);
      // Appels du jour illisibles : tenus pour le plafond atteint (aucun appel).
      const appelsJour = await appelsMoteurDuJour(db, new Date()).catch(() => Number.NaN);
      return { ouvert: true, valides: await codesValides(db), incomplets: await codesIncomplets(db, CATALOGUE.map((f) => f.code)), plafondMensuelAtteint: atteint, appelsJour };
    },
    ecrireAppelMoteur: (r, passageId) => enregistrerAppel(db, { usage: 'moteur', modele: r.modele, jetons: r.usage, passageId }),
    // Base de connaissance : plafond mensuel illisible tenu pour atteint, comme le moteur ; appels du jour relus en base, plafond du jour réglé
    // (`reponse_base_max_par_jour`, absent : 30 ; H13, fin) ; PLAFOND_BASE_OMBRE par exécution reste une constante de mesure, sans effet dehors.
    connaissance: async () => {
      if (!(await lireReglagesConnaissance(db)).ombre) return { ouvert: false, plafondMensuelAtteint: true, appelsJour: 0 };
      const atteint = await lireCouts(db, new Date()).then((c) => c.etat === 'atteint', () => true);
      return {
        ouvert: true, plafondMensuelAtteint: atteint, appelsJour: atteint ? 0 : await appelsReponseBaseDuJour(db, new Date()),
        plafondJour: (await lirePlafondsBase(db)).parJour,
      };
    },
    depotBase: (passageId) => depotBase(db, (jetons) => enregistrerAppel(db, { usage: 'reponse_base', modele: MODELE_REPONSE_BASE, jetons, passageId })),
    // Voie C : réglage relu (illisible : lève, l'exécution échoue sans appel) ; plafond mensuel illisible tenu pour atteint, comme le moteur.
    redaction: async () => {
      const r = await lireReglagesRedaction(db);
      if (!(await tablesRedactionPresentes(db))) return { ouvert: false, plafondMensuelAtteint: true, appelsJour: 0, plafondJour: r.maxJour };
      // Purge à 90 jours des lignes sans modèle né (même réglage coupé) ; une panne ne bloque rien, elle est comptée.
      const purgees = await purgerRedactions(db, new Date()).catch(() => -1);
      if (!r.ombre) return { ouvert: false, plafondMensuelAtteint: true, appelsJour: 0, plafondJour: r.maxJour, purgees };
      const atteint = await lireCouts(db, new Date()).then((c) => c.etat === 'atteint', () => true);
      return { ouvert: true, plafondMensuelAtteint: atteint, appelsJour: atteint ? 0 : await appelsRedactionDuJour(db, new Date()), plafondJour: r.maxJour, purgees, apprisActifs: r.apprisActifs };
    },
    depotRedaction: (passageId) => depotRedaction(db, (usage, modele, jetons) => enregistrerAppel(db, { usage, modele, jetons, passageId })),
    fichesRedaction: () => fichesGeneralesConnues(db),
    // `modeles_appris_actifs` = non : aucun modèle appris au catalogue (réglage relu à chaque exécution).
    consignes: () => lireConsignesPourOmbre(db),
    etiquettes: () => lireEtiquettes(db),
    modelesTextes: async () => CODES_MODELE.filter((code) => !estCodeTicket(code) && !(estCodeNouveau(code) && estTicketNouveau(code))).flatMap((code) => { try { return [{ code, md: lireMd(fichierDuModele(code)) }]; } catch { return []; } }),
    appris: async () => ((await tablesRedactionPresentes(db)) && (await lireReglagesRedaction(db)).apprisActifs ? fichesApprises(db) : []),
    // Recours (lot 1) : réglages relus (illisible : lève, l'exécution échoue sans appel) ; plafond mensuel ou appels du jour illisibles : atteints.
    recours: async () => {
      const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [...CLES_RECOURS]));
      const v = (c: string): string | null => lignes.find((l) => l.cle === c)?.valeur ?? null;
      const maxJour = recoursMaxJourDeValeur(v(CLE_RECOURS_MAX_JOUR));
      const motifs = recoursMotifsDeValeur(v(CLE_RECOURS_MOTIFS));
      if (!recoursActifDeValeur(v(CLE_RECOURS_ACTIF))) return { ouvert: false, maxJour, motifs, plafondMensuelAtteint: true, appelsJour: 0 };
      const atteint = await lireCouts(db, new Date()).then((c) => c.etat === 'atteint', () => true);
      const appelsJour = await appelsRecoursDuJour(db, new Date()).catch(() => Number.NaN);
      return { ouvert: true, maxJour, motifs, plafondMensuelAtteint: atteint, appelsJour };
    },
    ecrireAppelRecours: (r, passageId) => enregistrerAppel(db, { usage: 'recours', modele: r.modele, jetons: r.usage, passageId }),
    maintenant: () => new Date(),
    journal,
  };
}

async function main(argv: string[]): Promise<number> {
  const options = lireOptionsOmbre(argv, process.env);
  const config = lireConfig(process.env);
  exigerCleHachage();
  const base = ouvrir(config.DATABASE_URL);
  try {
    const r = await executerOmbre(depsReelles(base, config.SAV_MAILBOX, () => sourcesReelles(config)), options);
    if (r.passageId !== null) console.log(`comptes : ${JSON.stringify(r.comptes)}`);
    return 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e: unknown) => {
      const notre = e instanceof Error && /^(variables manquantes|ombre : |[a-z_0-9]+ : valeur inconnue$)/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}

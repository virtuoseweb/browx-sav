// Réglages changés depuis l'application (docs/application.md §2, phase 6) : interrupteur, envoi_actif, envoi_manuel_actif (L6), mode et disjoncteur par flux,
// plafond d'envois par passage, alertes_actives, alertes_destinataires et mode_cron (lot L13) ; et journal des passages lancés. Les valeurs sont validées par les fonctions du moteur
// (store/db.ts), jamais par une règle recopiée. Chaque changement écrit le réglage, son alerte (disjoncteur) et sa ligne de journal dans
// une seule transaction. L'application ne fait qu'appeler ces fonctions, après avoir vérifié la session et le rôle.
//
// Sens de sûreté (règle du lot L3, à trancher par Simon) : ce qui arrête (interrupteur actif, envoi_actif ou alertes coupés, mode ombre,
// disjoncteur ouvert, plafond baissé) est permis à toute adresse autorisée ; ce qui peut faire partir des envois (tout le reste) est réservé
// au rôle admin (ADRESSES_ADMIN). Fermer un disjoncteur exige en plus la case « jeu d'or et 20 actions en ombre vérifiés » (docs/routage.md
// §8.4), notée dans le journal comme --accord-simon de jobs/disjoncteur.ts. Toute modification exige une confirmation explicite.
import { CLES_ETIQUETTES, positionDeValeur as positionEtiquetteDeValeur, sujetDeCle as sujetEtiquette } from '../core/etiquettes.ts';
import { CLE_CONSTAT_FUTURLOG } from '../core/futurlog-constat.ts';
import { CLES_NON_EXPEDIEES, CLE_NON_EXPEDIEES_ACTIVES, CLE_NON_EXPEDIEES_JOURS, nonExpedieesActivesDeValeur, nonExpedieesJoursDeValeur } from '../core/commandes-non-expediees.ts';
import { CLES_RELANCE_FUTURLOG, CLE_DELAI_RELANCE_FUTURLOG, CLE_RELANCE_FUTURLOG_ACTIVE, CLE_RELANCE_FUTURLOG_MAX, delaiRelanceFuturlogDeValeur, relanceActiveDeValeur, relanceFuturlogMaxDeValeur } from '../core/relance-futurlog.ts';
import { CLES_MARCHE, CLE_SUITE_PIECES, CLE_VALIDATION_TEXTES, marcheDeValeur, suitePiecesDeValeur, validationTextesDeValeur } from '../core/flux.ts';
import { CLE_ECHEANCES, CLES_DELAIS, delaisDeValeurs, echeancesOuvertesDeValeur } from './conversations.ts';
import { CLE_SEPARATEUR, CLES_MAIL_FUTURLOG, formulesDeValeur, separateurDeValeur } from '../core/futurlog-mail.ts';
import { createHash } from 'node:crypto';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import {
  CLE_ALERTES_DESTINATAIRES, FLUX, envoiManuelDeValeur, etatsDisjoncteurDeLignes, interrupteurDeValeur, modeDeValeur, plafondDeValeur, reglagesAlertesDeLignes, reglagesDeLignes, requeteEcrireAlerte,
  requeteEcrireParametre, requeteLeverEnvoiAmbigu, requeteParametre,
} from './db.ts';
import type { Db, NouvelleAlerte } from './db.ts';
import { dossiersFils, envois, fils, journalReglages, parametres, tickets } from './schema.ts';
import { exceptionHorsRouteur } from '../jobs/entree.ts';
import { ecrireDecision } from './db.ts';
import type { EtatFil } from '../core/route/types.ts';
import { CLE_MOTEUR_LEVEES, leveesMoteurDeValeur } from '../core/route/types.ts';
import { lireBlocagesRelance } from './relance-fil.ts';
import { gelerDossier, libererEnvoi, rendreDossier } from './conversations.ts';
import { DETAIL_LEVEE, requeteLeverManuelAmbigu } from './envois-manuels.ts';
import { CLES_AGENT, sensAgent, valeurAgent } from './agent.ts';
import { CLE_PLAFOND_COUT } from './appels-ia.ts';
import { CLE_LECTURE_PIECES, lectureOuverte } from '../core/route/pieces.ts';
import { CLE_FILS_REJOUES, ombreFilsDeValeur } from './ombre-fils.ts';
import { CLE_SPAM_REMONTE, spamRemonteDeValeur } from './spam-reglage.ts';
import {
  CLE_APPRIS_ACTIFS, CLE_APPRIS_MAX, CLE_REDACTION_ENVOI, CLE_REDACTION_ENVOI_MAX_JOUR, CLE_REDACTION_MAX_JOUR, CLE_REDACTION_OMBRE, apprisActifsDeValeur, apprisMaxDeValeur,
  redactionEnvoiDeValeur, redactionEnvoiMaxJourDeValeur, redactionMaxJourDeValeur, redactionOmbreDeValeur,
} from '../core/redaction-reglages.ts';
import {
  CLE_RECOURS_ACTIF, CLE_RECOURS_ENVOI, CLE_RECOURS_MAX_JOUR, CLE_RECOURS_MOTIFS, recoursActifDeValeur, recoursEnvoiDeValeur, recoursMaxJourDeValeur, recoursMotifsDeValeur,
} from '../core/recours-reglages.ts';
import {
  CLE_SUITE_ACTIVE, CLE_SUITE_ENVOI, CLE_SUITE_FUSION, CLE_SUITE_LEVEE_MOTEUR, CLE_SUITE_LEVEE_REDACTION, CLE_SUITE_TOURS_MAX, CLES_SUITE, ouvertDeValeurSuite,
  suiteEnvoiDeValeur, suiteToursMaxDeValeur,
} from '../core/suite.ts';
import {
  CLES_CONNAISSANCE, CLES_CONNAISSANCE_ADMIN, CLE_GESTE_REPONSE_BASE as CLE_GESTE_BASE, CLE_RECHERCHES_PAR_EXECUTION as CLE_RECHERCHES_EXEC,
  ouvertDeValeur, positionGesteDeValeur, recherchesParExecutionDeValeur,
} from './connaissance-reglages.ts';
import {
  CLES_DEUX_POSITIONS, CLES_GESTES, CLES_GESTES_LISTE, CLES_PLAFONDS, CLES_PLAFONDS_BASE, CLES_PLAFONDS_REMBOURSEMENT, plafondRemboursementDeValeur, CLES_PREUVES, CLES_PREUVES_LISTE, CLE_CLOTURE_FORMULE, CLE_DISJONCTEUR_GESTES, CLE_GESTE_REMBOURSEMENT,
  CLE_BROUILLONS_OUVERTS, CLE_MOTEUR_ENVOI, brouillonsOuvertsDeValeur, moteurEnvoiDeValeur,
  CLE_CONSTAT_LU_FUTURLOG, CLE_MANQUE_PAR_LIGNES, CLE_RELANCE_CLIENTE, CLE_RENVOI_SUR_MANQUE, CLE_REMBOURSEMENT_PERIMETRE, CLE_RENVOI_APRES_PERTE, CLE_REPONSE_RECLAMATION, CLE_SUIVI_LIVRE, deuxPositionsDeValeur, disjoncteurGestesOuvert, ecritureProtegee, perimetreRemboursementDeValeur, plafondActionDeValeur, plafondBaseDeValeur, positionDeValeur,
  constatLuDeValeur, manqueParLignesDeValeur, preuveDeValeur, renvoiApresPerteDeValeur, renvoiSurManqueDeValeur, suiviLivreDeValeur,
} from '../core/gestes-positions.ts';
import type { PreuvePremierAppel } from '../core/gestes-positions.ts';
import {
  CLE_MARKETING_ACTIF, CLE_MARKETING_ATTRIBUTION, CLE_MARKETING_CONTENU_MAX, CLE_MARKETING_ENVOI, CLE_MARKETING_FREQUENCE, CLE_MARKETING_QUOTA, marketingActifValide, marketingAttributionDeValeur,
  marketingContenuMaxDeValeur, marketingEnvoiDeValeur, marketingFrequenceDeValeur, marketingQuotaDeValeur,
} from '../core/marketing-reglages.ts';

export type Role = 'equipe' | 'admin';
export type Sens = 'arret' | 'depart';

// Rôle d'une adresse déjà autorisée à se connecter (`autorisee` : liste blanche de l'application, application/auth.ts) : admin si elle est
// aussi dans ADRESSES_ADMIN (même format que ADRESSES_AUTORISEES : virgules, casse et espaces ignorés ; absente ou vide = personne).
export function roleDe(adresse: string | null | undefined, autorisee: boolean, adressesAdmin: string | undefined): Role | null {
  if (!autorisee) return null;
  const a = (adresse ?? '').trim().toLowerCase();
  const admins = new Set((adressesAdmin ?? '').split(',').map((x) => x.trim().toLowerCase()).filter((x) => x !== ''));
  return a !== '' && admins.has(a) ? 'admin' : 'equipe';
}

export const CLES_SIMPLES = [
  'interrupteur_arret', 'envoi_actif', 'envoi_manuel_actif', 'alertes_actives', CLE_ALERTES_DESTINATAIRES, 'plafond_envois_passage', 'mode_cron',
] as const;
// Lot L13 : `alertes_destinataires` = adresses d'ÉQUIPE (jamais une cliente), au plus 10, vider la liste arrête (équipe), toute autre liste ouvre (admin) ;
// `mode_cron` = plafond du passage planifié, réglé comme `mode_<flux>` (ombre : équipe ; brouillon ou envoi : admin).
export const MAX_DESTINATAIRES = 10;

// Texte saisi (une adresse par ligne, ou séparées par virgule, point-virgule, espace) mis sous la forme canonique que lit le moteur
// (reglagesAlertesDeLignes : minuscules, sans doublon) : adresses jointes par une virgule.
export function destinatairesCanoniques(texte: string): string {
  return [...new Set(texte.split(/[,;\s]+/).map((a) => a.trim().toLowerCase()).filter((a) => a !== ''))].join(',');
}
// Lot V4 : codes de brouillons saisis (virgules, espaces ou points-virgules, casse libre) mis sous la forme canonique que lit le moteur (ordre, sans doublon) ;
// un code inconnu reste tel quel pour que validerReglage le refuse.
export function brouillonsCanoniques(texte: string): string {
  return [...new Set(texte.split(/[,;\s]+/).map((c) => c.trim().toUpperCase()).filter((c) => c !== ''))].sort().join(',');
}
// Adresses d'ÉQUIPE seulement (ADRESSES_AUTORISEES, adressesAutorisees de l'application) : une adresse hors liste, une cliente collée par erreur, est refusée.
// `valeur` est la forme canonique (minuscules) ; vider la liste reste permis.
export function destinatairesDeLEquipe(valeur: string, equipe: ReadonlySet<string>): string {
  if (valeur !== '' && !valeur.split(',').every((a) => equipe.has(a))) throw new RefusReglage('valeur_invalide');
  return valeur;
}
const nbDestinataires = (v: string): number => (v === '' ? 0 : v.split(',').length);
// Lot IA-7 : réglages de l'agent interrogeable (store/agent.ts) : coupé par défaut, ouvrir ou relever un plafond réservé à l'admin.
// Lot U7 : enquête par dossier (lot IA-2), même clé et même règle que sa lecture (store/enquetes.ts, enqueteActive : seul `oui` ouvre). Recopiée ici
// pour ne pas charger core/enquete.ts (client Claude) dans l'application ; store/reglages.test.ts vérifie l'égalité avec CLE_INTERRUPTEUR.
export const CLE_ENQUETE = 'enquete_active';
// Lot IA-5 : proposition de réponse en ombre (core/proposition.ts), même règle que l'enquête : seul `oui` ouvre, ouvrir et couper réservés à
// l'administration. Recopiée ici pour ne pas charger core/proposition.ts dans l'application ; store/reglages.test.ts vérifie l'égalité.
export const CLE_PROPOSITION = 'proposition_active';
// Sous-catégorie de « Autre » (core/sous-categorie-codes.ts, CLE_INTERRUPTEUR) : même règle, seul `oui` ouvre, réservé à l'administration ; store/reglages.test.ts vérifie l'égalité.
export const CLE_SOUS_CATEGORIE = 'sous_categorie_active';
// Lecture des pièces jointes par l'IA (consigne de Brow.X, 2026-11-15 ; core/route/pieces.ts) : ABSENTE = OUVERTE (seul `oui` ou l'absence ouvrent,
// toute autre valeur coupe). Couper est permis à toute l'équipe (sens d'arrêt) ; rouvrir est réservé à l'administration. Journalisée comme tout réglage.
export { CLE_LECTURE_PIECES };
// SPAM-REMONTE-1223 (demande de Brow.X) : sortir du Spam les e-mails de clientes (jobs/spam.ts). Absent = ouvert ; couper : toute l'équipe ; rouvrir :
// administration (le service écrit de nouveau dans Gmail).
export { CLE_SPAM_REMONTE };
// Conversations rejouées par passage de la mesure d'ombre (store/ombre-fils.ts : valeur de départ et bornes) : fait travailler l'IA, réservé à l'administration dans les deux sens.
export { CLE_FILS_REJOUES };
// Moteur de conversation (lot 3, tranche 2, core/route/catalogue.ts CLE_MOTEUR) : seul `oui` ouvre, réservé à l'administration dans les deux sens (il
// fait travailler l'IA). Ouvert, il ne joue qu'en ombre (jobs/ombre-humain.ts) : aucun passage réel ne l'appelle. Recopiée ici pour ne pas charger le
// routeur dans l'application ; store/reglages.test.ts vérifie l'égalité.
export const CLE_MOTEUR = 'moteur_actif';
// Moteur partout (Simon, 2026-11-23, core/route/types.ts) : levées ouvertes au moteur, liste de codes ; absent ou vide = aucune (défaut). Ajouter une levée :
// administration (elle fait travailler l'IA sur des demandes de plus) ; en retirer, ou vider la liste : toute l'équipe (arrêt).
export { CLE_MOTEUR_LEVEES };
// Job d'échéance des conversations (store/conversations.ts CLE_ECHEANCES) : seul `oui` ouvre, réservé à l'administration dans les deux sens. Ouvert,
// aucun e-mail ne part (relance journalisée en ombre).
export { CLE_ECHEANCES };
// REGLAGES-DELAIS-ECRAN : délai de la relance unique à la cliente, en jours ouvrés (1 à 30, défaut 4 du registre ; store/conversations.ts lireDelais).
// Réglable par toute l'équipe (H9 : les règles du dossier sont modifiables par l'équipe ; aucun envoi n'en dépend tant que la relance reste en ombre).
export const CLE_DELAI_RELANCE = CLES_DELAIS.relance;
// Seconde échéance (`cloture_apres_relance_jours_ouvres`, 1 à 30, défaut 4) : réglable par toute l'équipe, comme le délai de relance, car un délai ne fait
// partir aucun e-mail seul (la relance dépend de `relance_cliente`). `fin_attente_sans_reponse` (issue de la seconde échéance, après une relance réelle) :
// `equipe` rend la conversation à l'équipe (arrêt), `clore` la ferme seule (défaut de docs/decisions-delegation.md, départ : administration).
export const CLE_DELAI_CLOTURE = CLES_DELAIS.cloture;
export const CLE_FIN_ATTENTE = CLES_DELAIS.fin;
// Réponses de la conversation (lot L3, core/gestes-positions.ts) : `relance_cliente`, `reponse_reclamation_en_cours`, `cloture_sur_remerciement`, à deux
// positions (`coupe` par défaut ; `auto` : administration, panneau renforcé, journal ; couper : équipe).
export { CLES_DEUX_POSITIONS, CLE_CLOTURE_FORMULE, CLE_RELANCE_CLIENTE, CLE_REPONSE_RECLAMATION };
// Base de connaissance (H12 c et d, lot K0, store/connaissance.ts) : jobs des fiches Shopify et de la recherche web, mesure en ombre, et position du
// geste « réponse tirée de la base » (H12 f : coupé, préparé puis confirmé, automatique). Tous absents = coupés. Les cinq `connaissance_*` font
// travailler l'IA, lire Shopify ou lire la boîte Gmail (`connaissance_boite_active`, H12 h) : réservés à l'administration dans les deux sens. `geste_reponse_base` : l'équipe baisse (coupe), l'administration
// monte (confirme ; `auto` avec le panneau renforcé, comme toute position automatique : H13, fin, le passage la produit à la place de T15).
export {
  CLE_FICHES_CONNAISSANCE, CLE_RECHERCHE_CONNAISSANCE, CLE_RECHERCHES_PAR_EXECUTION, CLE_CONNAISSANCE_EN_OMBRE, CLE_GESTE_REPONSE_BASE, CLE_BOITE_CONNAISSANCE,
} from './connaissance-reglages.ts';
// Relecture des sources publiques des valeurs proposées (H12 a, lot V, jobs/valeurs-relecture.ts) : seul `oui` ouvre, réservé à l'administration dans
// les deux sens. Coupée, aucune valeur du service n'est relue, donc aucune n'est utilisable (core/valeurs.ts valeurUtilisable : 7 jours de fraîcheur).
// Flux manquants et parcours autonomes (Simon, 2026-11-22, core/flux.ts) : interrupteur marche/arrêt de chaque flux (`marche_<flux>`, écran des flux ;
// absent = en marche), suite sans validation après des pièces lues conformes (`suite_pieces_sans_validation`, absente = ouverte) et porte H8
// (`validation_textes_requise`, absente = non requise). Couper ou exiger : toute l'équipe ; rouvrir ou lever : administration ; journalisés.
export { CLES_MARCHE, CLE_SUITE_PIECES, CLE_VALIDATION_TEXTES };
const estCleMarche = (cle: string): boolean => CLES_MARCHE.includes(cle);
export const CLE_VALEURS_RELECTURE = 'valeurs_relecture_active';
// Juge de l'ombre (H12 e, lot J1, jobs/juge-ombre.ts) : seul `oui` ouvre, réservé à l'administration dans les deux sens, il fait travailler l'IA.
export const CLE_JUGE = 'juge_actif';
// TRADUCTION-1215 : réponse proposée dans la langue de la cliente (réponse type, proposition) : traduite dans le champ, envoyée au clic seulement.
// Absente = coupée.
export const CLE_REPONSES_LANGUE_CLIENTE = 'reponses_langue_cliente';
// LANGUE-CLIENTE-1230 : réponse AUTOMATIQUE traduite juste avant l'envoi, sans relecture (jobs/traduction-envoi.ts). Clé à part : ouvrir l'aide de l'équipe n'ouvre jamais l'envoi.
// Absente = coupée ; couper : toute l'équipe ; ouvrir : administration.
export const CLE_ENVOI_LANGUE_CLIENTE = 'envoi_langue_cliente';
// REPONSES-EXEMPLE-IA-1219 (Brow.X, 2026-12-19) : les réponses enregistrées par l'équipe servent d'exemples de ton à la réponse préparée seulement
// (core/exemples-equipe.ts, store/reponses-pretes.ts). ABSENTE = OUVERTE (seul `oui` ou l'absence ouvrent, toute autre valeur coupe) ; couper : toute
// l'équipe ; rouvrir : administration.
export const CLE_REPONSES_EXEMPLES = 'reponses_exemples_ia';
// FACTURES-1219 (Brow.X, 2026-12-19) : mode des factures. `simple` (défaut, comme Simple Invoice) : correction libre, même numéro ; `pro` : facture rectificative (-R1) et avoir.
export const CLE_FACTURES_MODE = 'factures_mode';
// Relevé des tickets Futurlog au portail MyFuturLog (jobs/portail-futurlog.ts), réservé à l'administration dans les deux sens (il se connecte au
// portail avec un mot de passe, par une interface non documentée). Actif par défaut (Simon, 2026-11-23) : absent ou `oui` ouvre, seul `non` coupe ;
// toute autre valeur (illisible) coupe, comme les autres interrupteurs prudents (une valeur abîmée ne rouvre jamais une connexion). Coupé : ni
// connexion, ni appel. Il ne décide rien et n'envoie rien. Sans identifiants dans l'environnement, aucun appel (jobs/portail-futurlog.ts).
export const CLE_PORTAIL_FUTURLOG = 'portail_futurlog_actif';
// Relances des réclamations Futurlog (décision de Brow.X du 2026-11-30, core/relance-futurlog.ts) : interrupteur (absent ou `oui` : ouvert, décision du
// client ; `non` coupe ; illisible coupe), délai en jours calendaires (1 à 30, défaut 4) et plafond de sûreté (1 à 30, défaut 10). Administration seule,
// dans les deux sens : la relance écrit chez Futurlog. Rien ne part tant que les envois du service et le mode du flux ne sont pas en envoi (ligne simulée).
export { CLE_RELANCE_FUTURLOG_ACTIVE, CLE_DELAI_RELANCE_FUTURLOG, CLE_RELANCE_FUTURLOG_MAX };
// Commandes payées non expédiées (COMMANDES-NON-EXPEDIEES-1219, core/commandes-non-expediees.ts) : interrupteur (absent = coupé ; couper : toute l'équipe, rouvrir :
// administration) et délai en jours ouvrés (1 à 10, défaut 2 ; administration). Lecture seule chez Shopify, aucun envoi : le ticket part au clic d'une personne.
export { CLE_NON_EXPEDIEES_ACTIVES, CLE_NON_EXPEDIEES_JOURS };
const estCleRelanceFuturlog = (cle: string): boolean => (CLES_RELANCE_FUTURLOG as readonly string[]).includes(cle);
// Actions du service (H12 b, H13 ; core/gestes-positions.ts) : une position par action (annulation, modification d'adresse, renvoi, remboursement),
// absente = défaut de la clé (annulation et remboursement : `confirme` ; le reste : coupé). L'équipe coupe ; « préparé puis confirmé » est réservé à
// l'administration ; « automatique » aussi, avec le panneau renforcé qui nomme l'effet (`panneau`). H13, fin : aucune position n'est plus refusée par le
// code ; ce qui retient une action automatique est un réglage visible (plafonds, preuves, envois, mode du passage).
// Plafonds d'argent et de nombre, preuves du premier appel : administration seule dans les deux sens, panneau exigé, journalisés ; absents = rien
// d'automatique. Disjoncteur des actions automatiques : réglé comme les disjoncteurs des flux. Écriture de ces valeurs protégées : ecrireReglage
// ci-dessous, seul écrivain (store/db.ts requeteEcrireParametre les refuse).
// `renvoi_apres_perte` (H13, fin) : réexpédition après une perte, réglage d'argent (administration, panneau, journal, dans les deux sens).
// `remboursement_perimetre` (H13) : fiches que le service peut rembourser lui-même, réglage d'argent (administration, panneau, journal, deux sens).
// Plafonds de la réponse tirée de la base (H13, fin, §4 : `reponse_base_max_par_passage`, `reponse_base_max_par_jour`) : absents = défauts 5 et 30 ;
// baisser est un arrêt (équipe), monter un départ (administration) ; ils font travailler l'IA sans écriture dehors : pas de panneau.
export { CLES_GESTES, CLES_GESTES_LISTE, CLES_PLAFONDS, CLES_PLAFONDS_BASE, CLES_PREUVES_LISTE, CLE_DISJONCTEUR_GESTES, CLE_GESTE_REMBOURSEMENT, CLE_RENVOI_APRES_PERTE, CLE_REMBOURSEMENT_PERIMETRE };
const estCleGeste = (cle: string): boolean => CLES_GESTES_LISTE.includes(cle) || cle === CLE_GESTE_REMBOURSEMENT;
const estClePlafond = (cle: string): boolean => CLES_PLAFONDS.includes(cle);
const estClePreuve = (cle: string): boolean => CLES_PREUVES_LISTE.includes(cle);
const estClePlafondBase = (cle: string): boolean => CLES_PLAFONDS_BASE.includes(cle);
export const CLES_REGLABLES: readonly string[] = [
  ...CLES_SIMPLES, ...FLUX.map((f) => `mode_${f}`), ...FLUX.map((f) => `disjoncteur_${f}`), ...CLES_AGENT, CLE_ENQUETE, CLE_PROPOSITION, CLE_SOUS_CATEGORIE,
  CLE_LECTURE_PIECES, CLE_SPAM_REMONTE, CLE_FILS_REJOUES, CLE_MOTEUR, CLE_ECHEANCES, CLE_DELAI_RELANCE, CLE_DELAI_CLOTURE, CLE_FIN_ATTENTE, ...CLES_DEUX_POSITIONS, ...CLES_CONNAISSANCE, CLE_VALEURS_RELECTURE, CLE_JUGE, ...CLES_GESTES_LISTE,
  CLE_GESTE_REMBOURSEMENT, ...CLES_PLAFONDS, ...CLES_PREUVES_LISTE, CLE_DISJONCTEUR_GESTES, CLE_RENVOI_APRES_PERTE, ...CLES_PLAFONDS_BASE, CLE_REMBOURSEMENT_PERIMETRE,
  ...CLES_MAIL_FUTURLOG, CLE_SUIVI_LIVRE, CLE_MANQUE_PAR_LIGNES, CLE_RENVOI_SUR_MANQUE, CLE_CONSTAT_LU_FUTURLOG, CLE_MOTEUR_ENVOI, CLE_BROUILLONS_OUVERTS,
  CLE_PORTAIL_FUTURLOG, ...CLES_RELANCE_FUTURLOG, ...CLES_NON_EXPEDIEES, ...CLES_MARCHE, CLE_SUITE_PIECES, CLE_VALIDATION_TEXTES, CLE_MOTEUR_LEVEES,
  CLE_REDACTION_OMBRE, CLE_REDACTION_ENVOI, CLE_REDACTION_MAX_JOUR, CLE_REDACTION_ENVOI_MAX_JOUR, CLE_APPRIS_ACTIFS, CLE_APPRIS_MAX, ...CLES_SUITE,
  // Actions A (2026-11-23, core/futurlog-constat.ts) : lecture de la réponse de Futurlog aux tickets F1 et F3, en ombre (absente = active).
  CLE_CONSTAT_FUTURLOG,
  // Recours en dernier ressort (lot 1, 2026-11-23, core/recours-reglages.ts) : en ombre (absent = actif), envoi réservé et sans effet, plafond du jour, motifs.
  CLE_RECOURS_ACTIF, CLE_RECOURS_ENVOI, CLE_RECOURS_MAX_JOUR, CLE_RECOURS_MOTIFS,
  // Module Marketing (lot M1, 2026-11-24, core/marketing-reglages.ts) : module (coupé par défaut, administration), envoi (ombre ; envoi : administration,
  // panneau), quota du jour (30 au plus) et fréquence par cliente ; lot M2 : appels à l'agent de contenu par jour ; lot M3 : fenêtre d'attribution des ventes.
  CLE_MARKETING_ACTIF, CLE_MARKETING_ENVOI, CLE_MARKETING_QUOTA, CLE_MARKETING_FREQUENCE, CLE_MARKETING_CONTENU_MAX, CLE_MARKETING_ATTRIBUTION,
  CLE_REPONSES_LANGUE_CLIENTE, CLE_ENVOI_LANGUE_CLIENTE, CLE_REPONSES_EXEMPLES,
  CLE_FACTURES_MODE,
  // Étiquettes de l'équipe par sujet (ETIQUETTES-1215, core/etiquettes.ts) : une clé par sujet, trois positions, appliquées en ombre seulement.
  ...CLES_ETIQUETTES,
];
export { CLE_MARKETING_ACTIF, CLE_MARKETING_ENVOI, CLE_MARKETING_QUOTA, CLE_MARKETING_FREQUENCE, CLE_MARKETING_CONTENU_MAX, CLE_MARKETING_ATTRIBUTION };
export { CLE_RECOURS_ACTIF, CLE_RECOURS_ENVOI, CLE_RECOURS_MAX_JOUR, CLE_RECOURS_MOTIFS };
// Lot suites (Simon, 2026-11-23, core/suite.ts) : étape suite (absente = active en ombre), envoi (`ombre` ; `envoi` : administration, panneau), plafond de
// réponses par fil (baisser : équipe ; monter : administration), levées du moteur et de la rédaction, fusion ; couper : équipe ; rouvrir : administration.
const CLES_SUITE_INTERRUPTEURS: readonly string[] = [CLE_SUITE_ACTIVE, CLE_SUITE_LEVEE_MOTEUR, CLE_SUITE_LEVEE_REDACTION, CLE_SUITE_FUSION];
// Actions A : même règle (absent = actif ; couper : équipe ; rouvrir : administration). Mesure seule : aucun envoi derrière ce réglage.
const CLES_INTERRUPTEURS_OMBRE: readonly string[] = [...CLES_SUITE_INTERRUPTEURS, CLE_CONSTAT_FUTURLOG];
// Voie C (Simon, 2026-11-23, core/redaction-reglages.ts) : mesure en ombre de la rédaction (absente = active ; couper : équipe ; rouvrir : administration),
// envoi (`ombre` par défaut ; `envoi` : administration, panneau, sans effet dans ce lot) et plafond du jour (baisser : équipe ; monter : administration).
export { CLE_REDACTION_OMBRE, CLE_REDACTION_ENVOI, CLE_REDACTION_MAX_JOUR, CLE_REDACTION_ENVOI_MAX_JOUR, CLE_APPRIS_ACTIFS, CLE_APPRIS_MAX };
// Lot V4 : `moteur_envoi` (ombre par défaut, `envoi` : administration, panneau) et `brouillons_ouverts` (liste de codes T19 à T22 : ajouter un code
// = administration, panneau ; en retirer, ou vider la liste = arrêt, toute l'équipe) ; une clé de réglage chacune, jamais un code en dur.
export { CLE_MOTEUR_ENVOI, CLE_BROUILLONS_OUVERTS };
// Lot B (h12/auto-futurlog.md §3) : colis livré pendant une réclamation, `equipe` (défaut) ou `lever` (administration, panneau, ecritureProtegee).
export { CLE_SUIVI_LIVRE, CLE_MANQUE_PAR_LIGNES, CLE_RENVOI_SUR_MANQUE, CLE_CONSTAT_LU_FUTURLOG };
const estCleAgent = (cle: string): boolean => (CLES_AGENT as readonly string[]).includes(cle);
export const CLE_LANCEMENT = 'passage_lance'; // ligne de journal d'un passage lancé (jamais un réglage)
// Lot L7a (Simon, 2026-11-12) : le bouton de l'application ne lance que le passage dans le mode en vigueur (`courant` : mode_cron en base, comme le
// planifié, mais tout de suite et non planifié). Plus de choix ombre, brouillon ou envoi : un passage en ombre décidait les fils nouveaux, qui
// n'auraient plus reçu de réponse automatique une fois l'envoi ouvert. Le lancement à la main depuis GitHub garde ses options.
// « Apprendre de l'historique » (2026-12-15, administration seule, application/app/(app)/reglages/commandes-historique.ts) : `ombre_historique` lance
// seulement le rejeu en ombre de conversations passées (jamais un passage, jamais un envoi).
export const MODES_LANCEMENT = ['courant', 'ombre_historique'] as const;

export type CodeRefus =
  | 'cle_inconnue' | 'valeur_invalide' | 'reserve_admin' | 'confirmation_requise' | 'verification_requise' | 'auteur_invalide' | 'panneau_requis';

// Code court seulement : l'application l'affiche tel quel, jamais un message du moteur ni une valeur de la base.
export class RefusReglage extends Error {
  code: CodeRefus;
  constructor(code: CodeRefus) {
    super(`réglage refusé (${code})`);
    this.name = 'RefusReglage';
    this.code = code;
  }
}

const lignes = (cle: string, valeur: string) => [{ cle, valeur }];

// Valeur effective par la fonction du moteur qui lit cette clé (absent = position sûre) ; lève sur une valeur inconnue.
export function valeurEffective(cle: string, brute: string | null): string {
  // Lot A2 : formules Futurlog (une par ligne) et séparateur de l'historique, sous la forme que lit le passage (store/enquetes.ts lireReglagesFuturlog).
  if (estCleFormules(cle)) return formulesDeValeur(brute).join('\n'); // aussi les phrases de constat lu (V3a)
  if (cle === CLE_SEPARATEUR) return separateurDeValeur(brute) ?? '';
  if (estCleMarche(cle)) return marcheDeValeur(cle, brute);
  if (cle === CLE_SUITE_PIECES) return suitePiecesDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_VALIDATION_TEXTES) return validationTextesDeValeur(brute) ? 'oui' : 'non';
  if (estCleAgent(cle)) return valeurAgent(cle, brute);
  if (cle === CLE_ENQUETE || cle === CLE_PROPOSITION || cle === CLE_SOUS_CATEGORIE || cle === CLE_MOTEUR || cle === CLE_VALEURS_RELECTURE || cle === CLE_JUGE || cle === CLE_REPONSES_LANGUE_CLIENTE || cle === CLE_ENVOI_LANGUE_CLIENTE) return brute === 'oui' ? 'oui' : 'non';
  if (cle === CLE_FACTURES_MODE) return brute === 'pro' ? 'pro' : 'simple';
  if (sujetEtiquette(cle) !== null) return positionEtiquetteDeValeur(sujetEtiquette(cle)!, brute); // santé : jamais `service` (lève)
  if (cle === CLE_PORTAIL_FUTURLOG || cle === CLE_REPONSES_EXEMPLES) return brute === null || brute === 'oui' ? 'oui' : 'non';
  if (cle === CLE_RELANCE_FUTURLOG_ACTIVE) return relanceActiveDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_DELAI_RELANCE_FUTURLOG) return String(delaiRelanceFuturlogDeValeur(brute));
  if (cle === CLE_RELANCE_FUTURLOG_MAX) return String(relanceFuturlogMaxDeValeur(brute));
  if (cle === CLE_NON_EXPEDIEES_ACTIVES) return nonExpedieesActivesDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_NON_EXPEDIEES_JOURS) return String(nonExpedieesJoursDeValeur(brute));
  if (CLES_INTERRUPTEURS_OMBRE.includes(cle)) return ouvertDeValeurSuite(brute) ? 'oui' : 'non';
  if (cle === CLE_SUITE_ENVOI) return suiteEnvoiDeValeur(brute);
  if (cle === CLE_SUITE_TOURS_MAX) return String(suiteToursMaxDeValeur(brute));
  if (cle === CLE_RECOURS_ACTIF) return recoursActifDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_MARKETING_ACTIF) return marketingActifValide(brute);
  if (cle === CLE_MARKETING_ENVOI) return marketingEnvoiDeValeur(brute);
  if (cle === CLE_MARKETING_QUOTA) return String(marketingQuotaDeValeur(brute));
  if (cle === CLE_MARKETING_FREQUENCE) return String(marketingFrequenceDeValeur(brute));
  if (cle === CLE_MARKETING_CONTENU_MAX) return String(marketingContenuMaxDeValeur(brute));
  if (cle === CLE_MARKETING_ATTRIBUTION) return String(marketingAttributionDeValeur(brute));
  if (cle === CLE_RECOURS_ENVOI) return recoursEnvoiDeValeur(brute);
  if (cle === CLE_RECOURS_MAX_JOUR) return String(recoursMaxJourDeValeur(brute));
  if (cle === CLE_RECOURS_MOTIFS) return recoursMotifsDeValeur(brute).join(',');
  if (cle === CLE_REDACTION_OMBRE) return redactionOmbreDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_REDACTION_ENVOI) return redactionEnvoiDeValeur(brute);
  if (cle === CLE_REDACTION_MAX_JOUR) return String(redactionMaxJourDeValeur(brute));
  if (cle === CLE_REDACTION_ENVOI_MAX_JOUR) return String(redactionEnvoiMaxJourDeValeur(brute));
  if (cle === CLE_APPRIS_ACTIFS) return apprisActifsDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_APPRIS_MAX) return String(apprisMaxDeValeur(brute));
  if (cle === CLE_ECHEANCES) return echeancesOuvertesDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_GESTE_BASE) return positionGesteDeValeur(brute);
  if (estCleGeste(cle)) return positionDeValeur(cle, brute);
  // Plafond absent ou retiré : « aucun » (rien d'automatique) ; preuve absente ou retirée : « non ».
  // `sans_plafond` : valeur explicite des deux plafonds du remboursement automatique (core/gestes-positions.ts), distincte d'« aucun » (rien d'automatique).
  if (CLES_PLAFONDS_REMBOURSEMENT.includes(cle)) return String(plafondRemboursementDeValeur(cle, brute) ?? 'aucun');
  if (estClePlafond(cle)) return String(plafondActionDeValeur(cle, brute) ?? 'aucun');
  if (estClePlafondBase(cle)) return String(plafondBaseDeValeur(cle, brute));
  if (estClePreuve(cle)) return preuveDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_DISJONCTEUR_GESTES) return disjoncteurGestesOuvert(brute) ? 'ouvert' : 'ferme';
  if (cle === CLE_RENVOI_APRES_PERTE) return renvoiApresPerteDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_REMBOURSEMENT_PERIMETRE) return perimetreRemboursementDeValeur(brute);
  if (cle === CLE_MANQUE_PAR_LIGNES) return manqueParLignesDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_RENVOI_SUR_MANQUE) return renvoiSurManqueDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_CONSTAT_LU_FUTURLOG) return constatLuDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_SUIVI_LIVRE) return suiviLivreDeValeur(brute);
  if (cle === CLE_MOTEUR_ENVOI) return moteurEnvoiDeValeur(brute);
  if (cle === CLE_BROUILLONS_OUVERTS) return brouillonsOuvertsDeValeur(brute).join(',');
  if (cle === CLE_MOTEUR_LEVEES) return leveesMoteurDeValeur(brute).join(',');
  if (cle === CLE_RECHERCHES_EXEC) return String(recherchesParExecutionDeValeur(brute));
  if ((CLES_CONNAISSANCE_ADMIN as readonly string[]).includes(cle)) return ouvertDeValeur(brute) ? 'oui' : 'non';
  if (CLES_DEUX_POSITIONS.includes(cle)) return deuxPositionsDeValeur(cle, brute);
  if (cle === CLE_DELAI_RELANCE) return String(delaisDeValeurs((c) => (c === cle ? brute : null)).relance);
  if (cle === CLE_DELAI_CLOTURE) return String(delaisDeValeurs((c) => (c === cle ? brute : null)).cloture);
  if (cle === CLE_FIN_ATTENTE) return delaisDeValeurs((c) => (c === cle ? brute : null)).fin;
  if (cle === CLE_LECTURE_PIECES) return lectureOuverte(brute) ? 'oui' : 'non';
  if (cle === CLE_SPAM_REMONTE) return spamRemonteDeValeur(brute) ? 'oui' : 'non';
  if (cle === CLE_FILS_REJOUES) return String(ombreFilsDeValeur(brute));
  if (cle === 'interrupteur_arret') return interrupteurDeValeur(brute) ? 'oui' : 'non';
  if (cle === 'envoi_actif') return reglagesDeLignes(FLUX[0]!, brute === null ? [] : lignes(cle, brute)).envoiActif ? 'oui' : 'non';
  if (cle === 'envoi_manuel_actif') return envoiManuelDeValeur(brute) ? 'oui' : 'non';
  if (cle === 'alertes_actives') return reglagesAlertesDeLignes(brute === null ? [] : lignes(cle, brute)).actives ? 'oui' : 'non';
  if (cle === 'plafond_envois_passage') return String(plafondDeValeur(brute));
  if (cle === 'mode_cron') return modeDeValeur(cle, brute);
  if (cle === CLE_ALERTES_DESTINATAIRES) return reglagesAlertesDeLignes(brute === null ? [] : lignes(cle, brute)).destinataires.join(',');
  const flux = cle.replace(/^(mode|disjoncteur)_/, '');
  if (cle.startsWith('mode_') && FLUX.includes(flux)) return modeDeValeur(cle, brute);
  if (cle.startsWith('disjoncteur_') && FLUX.includes(flux)) return etatsDisjoncteurDeLignes(brute === null ? [] : lignes(cle, brute))[flux]!;
  throw new RefusReglage('cle_inconnue');
}

// Valeur demandée : la valeur effective qu'elle donne doit être elle-même (« Oui », « 060 » ou « » sont refusés).
export function validerReglage(cle: string, valeur: string): string {
  if (!CLES_REGLABLES.includes(cle)) throw new RefusReglage('cle_inconnue');
  let effective: string;
  try {
    effective = valeurEffective(cle, valeur);
  } catch {
    throw new RefusReglage('valeur_invalide');
  }
  if (effective !== valeur) throw new RefusReglage('valeur_invalide');
  if (cle === CLE_ALERTES_DESTINATAIRES && nbDestinataires(valeur) > MAX_DESTINATAIRES) throw new RefusReglage('valeur_invalide');
  return valeur;
}

// Brouillons ouverts : arrêt seulement si aucun code n'est ajouté (retirer un code ou vider la liste) ; un avant illisible rend tout ajout, et tout changement, départ.
function sensBrouillonsOuverts(avant: string | null, apres: string): Sens {
  try {
    const avantListe = brouillonsOuvertsDeValeur(avant);
    return brouillonsOuvertsDeValeur(apres).every((c) => avantListe.includes(c)) ? 'arret' : 'depart';
  } catch {
    return 'depart';
  }
}

// Levées du moteur : arrêt seulement si aucune levée n'est ajoutée ; un avant illisible rend tout changement départ (réservé).
function sensLevees(avant: string | null, apres: string): Sens {
  try {
    const avantListe = leveesMoteurDeValeur(avant);
    return leveesMoteurDeValeur(apres).every((c) => avantListe.includes(c)) ? 'arret' : 'depart';
  } catch {
    return 'depart';
  }
}

// Jugé sur la valeur cible ; le plafond se compare à l'avant (absent : 60 ; illisible : départ, réservé).
export function sensDuChangement(cle: string, avant: string | null, apres: string): Sens {
  if (CLES_MAIL_FUTURLOG.includes(cle)) return 'depart'; // lot A2 : administration dans les deux sens, panneau (ecritureProtegee)
  if (estCleAgent(cle)) return sensAgent(cle, avant, apres);
  if (estCleMarche(cle)) return apres === 'arret' ? 'arret' : 'depart'; // couper un flux : toute l'équipe ; le remettre en marche : administration
  if (cle === CLE_SUITE_PIECES) return apres === 'non' ? 'arret' : 'depart'; // rendre la suite à la fiche de validation : arrêt
  // Étiquettes (décision de Simon du 2026-12-15, 12 h 33 : « c'est à l'équipe de statuer elle-même ») : toute l'équipe, dans les trois sens. Elles ne
  // s'appliquent qu'en ombre et ne font que rendre une demande à l'équipe ; la santé ne peut jamais être `service` (valeurEffective lève).
  if (sujetEtiquette(cle) !== null) return 'arret';
  if (cle === CLE_REPONSES_LANGUE_CLIENTE || cle === CLE_ENVOI_LANGUE_CLIENTE || cle === CLE_REPONSES_EXEMPLES) return apres === 'non' ? 'arret' : 'depart'; // couper : toute l'équipe ; ouvrir : administration
  if (cle === CLE_FACTURES_MODE) return apres === 'simple' ? 'arret' : 'depart'; // FACTURES-1219 : revenir au mode simple : toute l'équipe ; mode pro : administration
  if (cle === CLE_VALIDATION_TEXTES) return apres === 'oui' ? 'arret' : 'depart'; // exiger la validation des textes : arrêt ; la lever : administration
  if (cle === CLE_ENQUETE || cle === CLE_PROPOSITION || cle === CLE_SOUS_CATEGORIE || cle === CLE_LECTURE_PIECES || cle === CLE_SPAM_REMONTE || cle === CLE_MOTEUR || cle === CLE_VALEURS_RELECTURE || cle === CLE_JUGE || cle === CLE_PORTAIL_FUTURLOG) return apres === 'oui' ? 'depart' : 'arret';
  if (cle === CLE_FILS_REJOUES) return 'depart'; // jamais un arrêt : réservé à l'administration dans les deux sens (changerReglage)
  if (cle === CLE_DELAI_RELANCE_FUTURLOG) return 'arret'; // RELANCE-PORTAIL-1225 : délai réglable par toute l'équipe (« configurable dans les options »), borné de 1 à 30 jours
  if (estCleRelanceFuturlog(cle)) return 'depart'; // relances Futurlog : administration dans les deux sens (elles écrivent chez Futurlog)
  if (cle === CLE_ECHEANCES) return apres === 'oui' ? 'depart' : 'arret';
  if (cle === CLE_NON_EXPEDIEES_ACTIVES) return apres === 'oui' ? 'depart' : 'arret'; // couper : toute l'équipe ; rouvrir (une lecture Shopify par passage) : administration
  if (cle === CLE_NON_EXPEDIEES_JOURS) return 'depart'; // administration
  if ((CLES_CONNAISSANCE_ADMIN as readonly string[]).includes(cle)) return apres === 'oui' ? 'depart' : 'arret';
  if (cle === CLE_RECHERCHES_EXEC) return 'depart'; // réservé à l'administration dans les deux sens (fait travailler l'IA)
  if (cle === CLE_GESTE_BASE) return apres === 'coupe' ? 'arret' : 'depart'; // l'équipe coupe ; « à confirmer » et « automatique » : administration
  if (estCleGeste(cle)) return apres === 'coupe' ? 'arret' : 'depart'; // même règle pour l'annulation, l'adresse, le renvoi et le remboursement
  if (estClePlafond(cle) || estClePreuve(cle) || cle === CLE_RENVOI_APRES_PERTE || cle === CLE_REMBOURSEMENT_PERIMETRE || cle === CLE_MANQUE_PAR_LIGNES || cle === CLE_RENVOI_SUR_MANQUE || cle === CLE_CONSTAT_LU_FUTURLOG) return 'depart'; // argent et preuves : administration dans les deux sens (changerReglage)
  if (estClePlafondBase(cle)) {
    try {
      return Number(apres) < plafondBaseDeValeur(cle, avant) ? 'arret' : 'depart'; // baisser : l'équipe ; monter (ou égal) : l'administration
    } catch {
      return 'depart'; // avant illisible : réservé
    }
  }
  if (CLES_DEUX_POSITIONS.includes(cle)) return apres === 'coupe' ? 'arret' : 'depart'; // l'équipe coupe ; `auto` : administration, panneau renforcé
  if (cle === CLE_FIN_ATTENTE) return apres === 'equipe' ? 'arret' : 'depart'; // rendre à l'équipe : arrêt ; `clore` (la conversation se ferme seule) : administration
  if (CLES_INTERRUPTEURS_OMBRE.includes(cle)) return apres === 'oui' ? 'depart' : 'arret'; // couper : toute l'équipe ; rouvrir : administration
  if (cle === CLE_SUITE_ENVOI) return apres === 'envoi' ? 'depart' : 'arret'; // `envoi` : administration, panneau (ecritureProtegee)
  if (cle === CLE_SUITE_TOURS_MAX) {
    try {
      return Number(apres) < suiteToursMaxDeValeur(avant) ? 'arret' : 'depart'; // baisser : l'équipe ; monter (ou égal) : l'administration
    } catch {
      return 'depart';
    }
  }
  if (cle === CLE_RECOURS_ACTIF) return apres === 'oui' ? 'depart' : 'arret'; // couper le recours : toute l'équipe ; le rouvrir : administration
  if (cle === CLE_RECOURS_ENVOI) return apres === 'envoi' ? 'depart' : 'arret'; // `envoi` : administration, panneau (sans effet dans le lot 1)
  if (cle === CLE_RECOURS_MAX_JOUR) {
    try {
      return Number(apres) < recoursMaxJourDeValeur(avant) ? 'arret' : 'depart';
    } catch {
      return 'depart';
    }
  }
  if (cle === CLE_RECOURS_MOTIFS) {
    // Liste vide = tous les motifs : passer d'une liste à « tous » ajoute des motifs (départ) ; n'en retirer que des existants : arrêt.
    try {
      const a = recoursMotifsDeValeur(avant);
      const b = recoursMotifsDeValeur(apres);
      return b.length > 0 && (a.length === 0 || b.every((c) => a.includes(c))) ? 'arret' : 'depart';
    } catch {
      return 'depart';
    }
  }
  if (cle === CLE_MARKETING_ACTIF) return apres === 'oui' ? 'depart' : 'arret'; // administration dans les deux sens (changerReglage)
  if (cle === CLE_MARKETING_ENVOI) return apres === 'envoi' ? 'depart' : 'arret'; // `envoi` : administration, panneau (ecritureProtegee)
  if (cle === CLE_MARKETING_QUOTA) {
    try {
      return Number(apres) < marketingQuotaDeValeur(avant) ? 'arret' : 'depart'; // baisser : l'équipe ; monter (ou égal) : l'administration
    } catch {
      return 'depart';
    }
  }
  if (cle === CLE_MARKETING_FREQUENCE) {
    try {
      return Number(apres) > marketingFrequenceDeValeur(avant) ? 'arret' : 'depart'; // allonger : l'équipe ; raccourcir (ou égal) : l'administration
    } catch {
      return 'depart';
    }
  }
  if (cle === CLE_MARKETING_CONTENU_MAX) {
    try {
      return Number(apres) < marketingContenuMaxDeValeur(avant) ? 'arret' : 'depart'; // baisser : l'équipe ; monter (ou égal) : l'administration
    } catch {
      return 'depart';
    }
  }
  if (cle === CLE_MARKETING_ATTRIBUTION) return 'depart'; // règle d'affichage des ventes attribuées : administration dans les deux sens
  if (cle === CLE_REDACTION_OMBRE) return apres === 'oui' ? 'depart' : 'arret'; // couper la mesure : toute l'équipe ; la rouvrir : administration
  if (cle === CLE_REDACTION_ENVOI) return apres === 'envoi' ? 'depart' : 'arret'; // `envoi` : réservé à Simon (administration, panneau)
  if (cle === CLE_REDACTION_MAX_JOUR) {
    try {
      return Number(apres) < redactionMaxJourDeValeur(avant) ? 'arret' : 'depart';
    } catch {
      return 'depart';
    }
  }
  // REDACTION-ENVOI-1220 : baisser le plafond des réponses rédigées envoyées : l'équipe ; le monter : administration.
  if (cle === CLE_REDACTION_ENVOI_MAX_JOUR) {
    try {
      return Number(apres) < redactionEnvoiMaxJourDeValeur(avant) ? 'arret' : 'depart';
    } catch {
      return 'depart';
    }
  }
  if (cle === CLE_APPRIS_ACTIFS) return apres === 'oui' ? 'depart' : 'arret'; // retirer les modèles appris du choix du moteur : l'équipe ; les remettre : administration
  if (cle === CLE_APPRIS_MAX) {
    try {
      return Number(apres) < apprisMaxDeValeur(avant) ? 'arret' : 'depart';
    } catch {
      return 'depart';
    }
  }
  if (cle === CLE_MOTEUR_ENVOI) return apres === 'envoi' ? 'depart' : 'arret'; // `envoi` : le moteur fait partir un modèle seul (administration, panneau) ; `ombre` : arrêt
  if (cle === CLE_BROUILLONS_OUVERTS) return sensBrouillonsOuverts(avant, apres);
  if (cle === CLE_MOTEUR_LEVEES) return sensLevees(avant, apres);
  if (cle === CLE_SUIVI_LIVRE) return apres === 'equipe' ? 'arret' : 'depart'; // rendre à l'équipe : arrêt ; `lever` (le service lève seul) : administration, panneau
  // Permis à l'équipe dans les deux sens : un délai ne fait partir aucun e-mail seul (la relance dépend de `relance_cliente`).
  if (cle === CLE_DELAI_RELANCE || cle === CLE_DELAI_CLOTURE) return 'arret';
  if (cle === 'interrupteur_arret') return apres === 'oui' ? 'arret' : 'depart';
  if (cle === 'envoi_actif' || cle === 'envoi_manuel_actif' || cle === 'alertes_actives') return apres === 'non' ? 'arret' : 'depart';
  if (cle.startsWith('mode_')) return apres === 'ombre' ? 'arret' : 'depart'; // mode_cron compris : le plafond du planifié se baisse à ombre seulement
  if (cle === CLE_ALERTES_DESTINATAIRES) return apres === '' ? 'arret' : 'depart'; // vider la liste : plus aucune alerte ; toute adresse ajoutée ou changée : admin
  if (cle.startsWith('disjoncteur_')) return apres === 'ouvert' ? 'arret' : 'depart';
  if (cle === 'plafond_envois_passage') {
    try {
      return Number(apres) < plafondDeValeur(avant) ? 'arret' : 'depart';
    } catch {
      return 'depart';
    }
  }
  throw new RefusReglage('cle_inconnue');
}

export interface DemandeReglage {
  auteur: string; // adresse de l'équipe connectée
  role: Role;
  cle: string;
  valeur: string;
  confirme: boolean; // case de confirmation qui nomme l'effet
  verifie: boolean; // fermeture d'un disjoncteur : jeu d'or et 20 actions en ombre vérifiés (§8.4)
  // H13 : panneau renforcé « Ce qui partira seul » coché (position automatique, plafond, preuve du premier appel) ; absent = non coché.
  panneau?: boolean;
  // Chiffres de la mesure affichés sur le panneau d'une position automatique (scripts/mesure-gestes.ts), gardés au journal ; null : aucune mesure.
  mesure?: { juges: number; accords: number; graves: number } | null;
  equipe?: ReadonlySet<string>; // adresses autorisées (minuscules) : exigée pour alertes_destinataires (absente : toute adresse refusée), ignorée ailleurs
}

export type IssueReglage = { issue: 'change'; avant: string | null; apres: string } | { issue: 'inchange' };

const AUTEUR = /^[^\s@<>",;]+@[^\s@<>",;]+$/;
export const MOTIF_VERIFICATIONS = 'verifications_8_4_declarees'; // jeu d'or à 0 erreur et 20 actions en ombre (docs/routage.md §8.4)
// Journal d'un changement protégé (H13) : panneau coché, et pour une position automatique les chiffres de mesure affichés (« aucune_mesure » sinon).
export function motifPanneau(apres: string, mesure: DemandeReglage['mesure']): string {
  if (apres !== 'auto') return 'panneau';
  if (mesure === undefined || mesure === null) return 'panneau;aucune_mesure';
  const n = (x: number): number => (Number.isSafeInteger(x) && x >= 0 && x < 1e6 ? x : -1);
  if ([mesure.juges, mesure.accords, mesure.graves].some((x) => n(x) < 0)) throw new RefusReglage('valeur_invalide');
  return `panneau;mesure:${mesure.juges}/${mesure.accords}/${mesure.graves}`;
}

// Seul écrivain des valeurs protégées (preuves, plafonds, position automatique) : store/db.ts requeteEcrireParametre les refuse ; appelé par
// changerReglage seul, dans sa transaction, après le rôle, la case et le panneau.
function ecrireReglage(tx: Pick<Db, 'insert'>, cle: string, valeur: string) {
  return tx.insert(parametres).values({ cle, valeur }).onConflictDoUpdate({ target: parametres.cle, set: { valeur, majLe: sql`now()` } });
}

// Premier clic vaut preuve (Simon, 2026-11-23, « c bon le test clic suffit ») : le premier appel d'une action (orderCancel sans remboursement, orderCreate,
// refundCreate) fait par le service au clic d'une personne, réussi et relu conforme (jobs/actions.ts), pose la preuve du premier appel. Second écrivain des
// preuves, à côté de changerReglage : il n'écrit que `oui`, et seulement sur une clé ABSENTE ; une preuve retirée par l'administration (`non`) ou illisible
// n'est jamais écrasée (`retiree`). Verrou de la clé et ligne de journal (auteur = la personne du clic, motif `premier_clic`) dans la même transaction.
export const MOTIF_PREMIER_CLIC = 'premier_clic';
export type IssuePreuveClic = 'posee' | 'deja' | 'retiree';
export async function poserPreuveDuPremierClic(db: Db, preuve: PreuvePremierAppel, auteur: string): Promise<IssuePreuveClic> {
  const cle = CLES_PREUVES[preuve];
  const a = exigerAuteur(auteur);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:reglage:${cle}`}))`);
    const [ligne] = await requeteParametre(tx, cle);
    if (ligne?.valeur === 'oui') return 'deja';
    if (ligne !== undefined) return 'retiree';
    await ecrireReglage(tx, cle, 'oui');
    await tx.insert(journalReglages).values({ auteur: a, cle, avant: null, apres: 'oui', motif: MOTIF_PREMIER_CLIC });
    return 'posee';
  });
}

export function exigerAuteur(auteur: string): string {
  const a = auteur.trim().toLowerCase();
  if (!AUTEUR.test(a) || a.length > 200) throw new RefusReglage('auteur_invalide');
  return a;
}

// Alerte d'un disjoncteur changé : la fenêtre du disjoncteur automatique repart de la dernière fermeture journalisée
// (requeteDerniereFermeture) ; sans elle, le contrôle suivant rouvrirait le flux sur les mêmes 3 jours. Aucune adresse (l'alerte part
// par e-mail) : l'auteur est dans le journal.
function alerteDisjoncteur(flux: string, etat: string): NouvelleAlerte {
  return etat === 'ouvert'
    ? { type: 'disjoncteur_ouvert_manuel', flux, detail: 'ouverture manuelle depuis l\'application (1 flux)' }
    : { type: 'disjoncteur_ferme', flux, detail: 'reouverture depuis l\'application, jeu d\'or et 20 actions en ombre declares verifies (1 flux)' };
}

// Nombre d'adresses au journal ; « illisible » quand la valeur en base ne se lit pas (jamais « 0 », qui dirait « aucun destinataire », ni la valeur brute).
export const JOURNAL_ILLISIBLE = 'illisible';
function destinatairesEnJournal(v: string): string {
  try {
    return String(nbDestinataires(valeurEffective(CLE_ALERTES_DESTINATAIRES, v)));
  } catch {
    return JOURNAL_ILLISIBLE;
  }
}

// Une clé de phrases (formules de statut et de constat lu) : toute clé de CLES_MAIL_FUTURLOG sauf le séparateur.
const estCleFormules = (cle: string): boolean => CLES_MAIL_FUTURLOG.includes(cle) && cle !== CLE_SEPARATEUR;
// Nombre de phrases d'une formule ou du séparateur, « illisible » si la valeur ne se lit pas : jamais le texte.
function phrasesEnJournal(cle: string, v: string): string {
  try {
    const e = valeurEffective(cle, v);
    return String(e === '' ? 0 : e.split('\n').length);
  } catch {
    return JOURNAL_ILLISIBLE;
  }
}

export async function changerReglage(db: Db, d: DemandeReglage): Promise<IssueReglage> {
  const auteur = exigerAuteur(d.auteur);
  const apres = validerReglage(d.cle, d.valeur);
  if (d.cle === CLE_ALERTES_DESTINATAIRES) destinatairesDeLEquipe(apres, d.equipe ?? new Set());
  if (!d.confirme) throw new RefusReglage('confirmation_requise');
  return db.transaction(async (tx) => {
    // Un changement à la fois par clé, ligne absente comprise : l'avant journalisé est bien celui que le changement remplace.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:reglage:${d.cle}`}))`);
    const [ligne] = await requeteParametre(tx, d.cle);
    const avant = ligne?.valeur ?? null;
    let avantEffectif: string | null;
    try {
      avantEffectif = valeurEffective(d.cle, avant);
    } catch {
      avantEffectif = null; // valeur illisible en base : tout changement la remplace
    }
    if (avantEffectif === apres) return { issue: 'inchange' } as const;
    // Une valeur illisible arrête déjà le moteur (lecture qui lève) : la remplacer, même par une position d'arrêt, peut lever cet arrêt
    // global (mode_flux_2=« Envoi » corrigé en ombre rend les autres flux en envoi à nouveau actifs). Réservé, sauf l'interrupteur à oui.
    const illisible = avantEffectif === null && !(d.cle === 'interrupteur_arret' && apres === 'oui');
    if ((illisible || sensDuChangement(d.cle, avant, apres) === 'depart') && d.role !== 'admin') throw new RefusReglage('reserve_admin');
    // L'enquête par dossier (lot IA-2) appelle Claude : réservée à l'administration dans les deux sens (brief U7), couper compris.
    if ((d.cle === CLE_ENQUETE || d.cle === CLE_PROPOSITION || d.cle === CLE_SOUS_CATEGORIE || d.cle === CLE_FILS_REJOUES || d.cle === CLE_MOTEUR || d.cle === CLE_ECHEANCES || d.cle === CLE_VALEURS_RELECTURE || d.cle === CLE_JUGE || d.cle === CLE_PORTAIL_FUTURLOG || d.cle === CLE_MARKETING_ACTIF) && d.role !== 'admin') throw new RefusReglage('reserve_admin');
    if (((CLES_CONNAISSANCE_ADMIN as readonly string[]).includes(d.cle) || d.cle === CLE_RECHERCHES_EXEC) && d.role !== 'admin') throw new RefusReglage('reserve_admin');
    // H13 : argent, preuves et position automatique (ecritureProtegee, aussi pour retirer) : administration et panneau renforcé.
    // Lot A2 : formules et séparateur Futurlog (une formule peut lever une réclamation) : administration et panneau, dans les deux sens.
    // Brouillons ouverts : seul un code ajouté est protégé (ecritureProtegee juge la valeur, pas l'avant) ; en retirer reste permis à l'équipe.
    const protege = (d.cle === CLE_BROUILLONS_OUVERTS ? sensDuChangement(d.cle, avant, apres) === 'depart' : ecritureProtegee(d.cle, apres)) || estClePlafond(d.cle) || estClePreuve(d.cle) || CLES_MAIL_FUTURLOG.includes(d.cle);
    if (protege && d.role !== 'admin') throw new RefusReglage('reserve_admin');
    if (protege && d.panneau !== true) throw new RefusReglage('panneau_requis');
    const fermeture = d.cle.startsWith('disjoncteur_') && apres === 'ferme';
    if (fermeture && !d.verifie) throw new RefusReglage('verification_requise');
    const motif = fermeture ? MOTIF_VERIFICATIONS : protege ? motifPanneau(apres, d.mesure) : null;
    await ecrireReglage(tx, d.cle, apres);
    if (d.cle.startsWith('disjoncteur_')) await requeteEcrireAlerte(tx, alerteDisjoncteur(d.cle.slice('disjoncteur_'.length), apres));
    // Les adresses de l'équipe ne vont pas au journal : le nombre seulement (la valeur vit dans `parametres`, lue sur la page Réglages).
    // Lot A2 : formules et séparateur Futurlog, le nombre de phrases seulement (le texte vit dans `parametres`, jamais au journal).
    const enJournal = (v: string | null): string | null => (v === null ? v : d.cle === CLE_ALERTES_DESTINATAIRES ? destinatairesEnJournal(v)
      : CLES_MAIL_FUTURLOG.includes(d.cle) ? phrasesEnJournal(d.cle, v) : v);
    await tx.insert(journalReglages).values({ auteur, cle: d.cle, avant: enJournal(avant), apres: enJournal(apres)!, motif });
    return { issue: 'change', avant, apres } as const;
  });
}

// --- Plafond mensuel des coûts IA (lot « Coûts IA ») : dollars, `0` = aucun plafond ---
// Hors CLES_REGLABLES : ce n'est pas un interrupteur du service (il n'arrête ni ne fait partir rien), seul l'écran d'administration l'écrit.
// Réservé à l'administration ; la valeur et son avant sont journalisés dans journal_reglages, comme tout réglage.
const MONTANT_PLAFOND = /^(0|[1-9]\d{0,5})(\.\d{1,2})?$/;

export function validerPlafondCout(valeur: string): string {
  const v = valeur.trim().replace(',', '.');
  if (!MONTANT_PLAFOND.test(v)) throw new RefusReglage('valeur_invalide');
  return Number(v) === 0 ? '0' : v;
}

export async function changerPlafondCout(db: Db, d: { auteur: string; role: Role; valeur: string; confirme: boolean }): Promise<IssueReglage> {
  const auteur = exigerAuteur(d.auteur);
  const apres = validerPlafondCout(d.valeur);
  if (d.role !== 'admin') throw new RefusReglage('reserve_admin');
  if (!d.confirme) throw new RefusReglage('confirmation_requise');
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:reglage:${CLE_PLAFOND_COUT}`}))`);
    const [ligne] = await requeteParametre(tx, CLE_PLAFOND_COUT);
    const avant = ligne?.valeur ?? null;
    if (avant === apres) return { issue: 'inchange' } as const;
    await requeteEcrireParametre(tx, CLE_PLAFOND_COUT, apres);
    await tx.insert(journalReglages).values({ auteur, cle: CLE_PLAFOND_COUT, avant, apres });
    return { issue: 'change', avant, apres } as const;
  });
}

// --- Passage lancé depuis l'application (docs/application.md §6) : intention journalisée avant l'appel, issue après ---

export type IssueLancement = 'accepte' | 'ambigu' | `refus_${string}`;
const ISSUE_LANCEMENT = /^(?:accepte|ambigu|refus_[A-Za-z0-9_]{1,40})$/;

// Lot L15 (Simon, 2026-11-13) : lancer un passage est ouvert à toute l'équipe connectée (le rôle est vérifié par la session) ; le mode lancé reste celui
// en vigueur (mode_cron), que seule l'administration peut ouvrir.
export async function journaliserLancement(db: Db, d: { auteur: string; role: Role; mode: string }): Promise<number> {
  const auteur = exigerAuteur(d.auteur);
  if (!(MODES_LANCEMENT as readonly string[]).includes(d.mode)) throw new RefusReglage('valeur_invalide');
  if (d.mode === 'ombre_historique' && d.role !== 'admin') throw new RefusReglage('reserve_admin'); // apprentissage sur l'historique : administration seule
  const [l] = await db.insert(journalReglages).values({ auteur, cle: CLE_LANCEMENT, avant: null, apres: d.mode, motif: 'demande' })
    .returning({ id: journalReglages.id });
  return l!.id;
}

// Passage lancé par l'envoi manuel d'un membre de l'équipe (lot L6) : toujours le passage `manuels` (réconciliation et envois manuels seulement : il ne
// décide aucun fil et n'avance aucun curseur, jobs/passage.ts), donc permis à toute adresse autorisée ; `avant` = « envoi_manuel » le distingue d'un
// lancement de l'administration, `apres` = « manuels ».
// À trancher par Simon : le lancement par un non-admin, limité à ce mode et à ce motif.
export async function journaliserLancementManuel(db: Db, d: { auteur: string }): Promise<number> {
  const auteur = exigerAuteur(d.auteur);
  const [l] = await db.insert(journalReglages).values({ auteur, cle: CLE_LANCEMENT, avant: 'envoi_manuel', apres: 'manuels', motif: 'demande' })
    .returning({ id: journalReglages.id });
  return l!.id;
}

// --- Relance du flux pour un fil (lot L15 : équipe) et levée d'un envoi incertain (lot L7a : admin seulement), docs/application.md §3 ---

// Clés de journal (jamais des réglages). `relance_fil` : avant = empreinte du fil (sha256 tronqué à 16, la même que les journaux du passage,
// eval/extract.ts hacherId : jamais une adresse), après = `fil`, motif = issue de l'appel GitHub. `envoi_manuel_leve` : avant = `ambigu`,
// après = `annule`, motif = n° de la ligne.
export const CLE_RELANCE_FIL = 'relance_fil';
export const CLE_LEVEE_MANUEL = 'envoi_manuel_leve';
export const CLE_LEVEE_ENVOI = 'envoi_automatique_leve'; // lot L14 : levée d'un envoi automatique `ambigu`
export const CLE_LEVEE_TICKET = 'ticket_futurlog_leve'; // lot C : levée d'un ticket Futurlog `prevu` ou `ambigu`
// Lot L15 : prise de main et retour au service d'un fil (journal : avant = état avant, après = état après, motif = `fil <empreinte>`).
export const CLE_MAIN_PRISE = 'main_prise';
export const CLE_MAIN_RENDUE = 'main_rendue';
// Lot L9 : création d'une campagne SAV (store/campagnes.ts, CLE_CAMPAGNE) ; l'issue du lancement du passage `campagne` se pose sur cette ligne.
export const CLE_CAMPAGNE_JOURNAL = 'campagne';
export const empreinteFil = (filId: string): string => createHash('sha256').update(filId).digest('hex').slice(0, 16);
const FIL_GMAIL = /^[0-9a-f]{16}$/; // même règle que jobs/relance-fil.ts (FIL_GMAIL) ; ce magasin n'importe aucun job

// Intention journalisée avant l'appel (comme journaliserLancement) ; l'issue est posée par noterIssueLancement sur la même ligne.
// Lot L15 : relancer un fil est ouvert à l'équipe (mêmes contrôles « jamais deux réponses », refaits par le passage).
export async function journaliserRelanceFil(db: Db, d: { auteur: string; role: Role; filId: string }): Promise<number> {
  const auteur = exigerAuteur(d.auteur);
  if (!FIL_GMAIL.test(d.filId)) throw new RefusReglage('valeur_invalide');
  const [l] = await db.insert(journalReglages).values({ auteur, cle: CLE_RELANCE_FIL, avant: empreinteFil(d.filId), apres: 'fil', motif: 'demande' })
    .returning({ id: journalReglages.id });
  return l!.id;
}

// ACTUALISER-TRAITE-1223 : cette conversation a-t-elle déjà été relancée depuis `depuis` ? Un double clic sur « Actualiser » ne lance pas deux passages.
export async function relanceRecente(db: Pick<Db, 'select'>, filId: string, depuis: Date): Promise<boolean> {
  const l = await db.select({ id: journalReglages.id }).from(journalReglages)
    .where(and(eq(journalReglages.cle, CLE_RELANCE_FIL), eq(journalReglages.avant, empreinteFil(filId)), gte(journalReglages.le, depuis))).limit(1);
  return l.length > 0;
}

// Levée d'un envoi manuel `ambigu` : l'admin déclare avoir vérifié dans Gmail que le message n'est pas parti. La ligne passe `annule` (annule_par,
// détail nommé, store/envois-manuels.ts) et le journal s'écrit dans la même transaction ; rien si la ligne n'est plus `ambigu` ou n'est pas du dossier.
export async function leverBlocageManuel(db: Db, d: { auteur: string; role: Role; id: number; dossierId: number; verifie: boolean }): Promise<'leve' | 'plus_ambigu'> {
  const auteur = exigerAuteur(d.auteur);
  if (d.role !== 'admin') throw new RefusReglage('reserve_admin');
  if (!d.verifie) throw new RefusReglage('verification_requise');
  return db.transaction(async (tx) => {
    const [l] = await requeteLeverManuelAmbigu(tx, d.id, d.dossierId, auteur);
    if (l === undefined) return 'plus_ambigu';
    await tx.insert(journalReglages).values({ auteur, cle: CLE_LEVEE_MANUEL, avant: 'ambigu', apres: 'annule', motif: `ligne ${l.id}` });
    return 'leve';
  });
}

// Levée d'un envoi AUTOMATIQUE `ambigu` (lot L14), sur le modèle exact de leverBlocageManuel : admin, case de vérification dans Gmail (messages
// envoyés), ligne `annule` (store/db.ts, requeteLeverEnvoiAmbigu) et journal (`envoi_automatique_leve`) dans la même transaction.
export async function leverBlocageEnvoi(db: Db, d: { auteur: string; role: Role; id: number; dossierId: number; verifie: boolean }): Promise<'leve' | 'plus_ambigu'> {
  const auteur = exigerAuteur(d.auteur);
  if (d.role !== 'admin') throw new RefusReglage('reserve_admin');
  if (!d.verifie) throw new RefusReglage('verification_requise');
  return db.transaction(async (tx) => {
    const [l] = await requeteLeverEnvoiAmbigu(tx, d.id, d.dossierId, DETAIL_LEVEE);
    if (l === undefined) return 'plus_ambigu';
    await libererEnvoi(tx, l.id); // revue adverse du lot 3 : la réservation du journal de conversation repasse `annule`, le sujet est libre
    await tx.insert(journalReglages).values({ auteur, cle: CLE_LEVEE_ENVOI, avant: 'ambigu', apres: 'annule', motif: `envoi ${l.id}` });
    return 'leve';
  });
}

// LEVEE-TICKET-AMBIGU (lot C, 2026-11-19), sur le modèle de leverBlocageEnvoi : administration seule, case de vérification (dans MyFuturLog, aucun
// ticket n'existe pour cette commande), ticket `leve` et journal dans la même transaction. Un ticket `ambigu`, ou `prevu` depuis plus d'une heure (un
// passage n'en dure jamais autant : jamais un appel en cours). Levé, il n'est plus une réclamation ouverte (G13, attentes, Journal du jour) ni un
// blocage de relance (TICKETS_F1_BLOQUANTS), et le passage ne le reprend jamais (requeteReserverTicket ne reprend que `echec`). Aucun appel à
// Futurlog. La conversation n'a rien à lever : sa réclamation n'est notée qu'à `cree` (produireTicket). Le détail d'origine (cause de l'incertitude)
// reste sur le ticket ; le journal garde, en JSON dans `avant`, le statut, le détail et la date d'issue d'avant la levée (revue adverse du lot C).
export const PREVU_LEVABLE_APRES = '1 hour';
export async function leverTicketAmbigu(db: Db, d: { auteur: string; role: Role; id: number; dossierId: number; verifie: boolean }): Promise<'leve' | 'plus_ambigu'> {
  const auteur = exigerAuteur(d.auteur);
  if (d.role !== 'admin') throw new RefusReglage('reserve_admin');
  if (!d.verifie) throw new RefusReglage('verification_requise');
  return db.transaction(async (tx) => {
    const [avant] = await tx.select({ statut: tickets.statut, detail: tickets.detail, resultatLe: tickets.resultatLe }).from(tickets)
      .where(and(eq(tickets.id, d.id), eq(tickets.dossierId, d.dossierId))).for('update');
    const [l] = await tx.update(tickets).set({ statut: 'leve', resultatLe: sql`now()` })
      .where(and(eq(tickets.id, d.id), eq(tickets.dossierId, d.dossierId),
        sql`(${tickets.statut} = 'ambigu' or (${tickets.statut} = 'prevu' and ${tickets.creeLe} < now() - ${PREVU_LEVABLE_APRES}::interval))`))
      .returning({ id: tickets.id });
    if (l === undefined || avant === undefined) return 'plus_ambigu';
    await tx.insert(journalReglages).values({ auteur, cle: CLE_LEVEE_TICKET, apres: 'leve', motif: `ticket ${l.id}`,
      avant: JSON.stringify({ statut: avant.statut, detail: avant.detail, resultatLe: avant.resultatLe?.toISOString() ?? null }) });
    return 'leve';
  });
}

// --- Prendre la main, rendre au service (lot L15, docs/application.md §3) : ouvert à l'équipe (ce qui arrête le service) ---

export type CodeRefusMain = 'fil_invalide' | 'fil_hors_dossier' | 'fil_inconnu' | 'auteur_invalide' | 'pas_prise_par_equipe' | 'reponse_en_cours';
export type IssueMain = 'pris' | 'deja_pris' | 'rendu' | 'deja_au_service';
const motifFil = (filId: string): string => `fil ${empreinteFil(filId)}`;

async function filDuDossier(tx: Pick<Db, 'select'>, filId: string, dossierId: number): Promise<boolean> {
  const l = await tx.select({ f: dossiersFils.filId }).from(dossiersFils).where(and(eq(dossiersFils.dossierId, dossierId), eq(dossiersFils.filId, filId)));
  return l.length > 0;
}

// L'équipe prend la main : l'état du fil devient HUMAIN (seule `etat` et `maj_le` changent : jamais le dernier message ni le historyId, sinon le fil
// serait redécidé). Le service n'y agit plus : ses nouveaux messages sortent en exception `fil_humain`, ses envois automatiques non partis sont annulés
// (jobs/actions.ts). État avant et après journalisés dans la même transaction, jamais un texte client.
export async function prendreLaMain(db: Db, d: { auteur: string; filId: string; dossierId: number }): Promise<IssueMain> {
  const auteur = exigerAuteur(d.auteur);
  if (!FIL_GMAIL.test(d.filId)) throw new RefusMain('fil_invalide');
  return db.transaction(async (tx) => {
    if (!(await filDuDossier(tx, d.filId, d.dossierId))) throw new RefusMain('fil_hors_dossier');
    const [l] = await tx.select({ etat: fils.etat }).from(fils).where(eq(fils.id, d.filId)).for('update');
    if (l === undefined) throw new RefusMain('fil_inconnu');
    if (l.etat === 'HUMAIN') return 'deja_pris';
    await tx.update(fils).set({ etat: 'HUMAIN', majLe: sql`now()` }).where(eq(fils.id, d.filId));
    await tx.insert(journalReglages).values({ auteur, cle: CLE_MAIN_PRISE, avant: l.etat, apres: 'HUMAIN', motif: motifFil(d.filId) });
    await annulerEnvoisDuFil(tx, d.filId);
    await gelerDossier(tx, d.dossierId); // tranche 3c : aucune relance ni échéance du service tant que l'équipe tient le dossier
    return 'pris';
  });
}

export const VERSION_MAIN_PRISE = 'main-prise';

// Prise de main : les envois automatiques du fil encore `planifie` ou `prevu` (aucun appel Gmail en cours : `prevu` est posé juste avant l'appel, et
// la ligne du fil est verrouillée ici) sont annulés dans la même transaction, chacun avec son exception `envoi_annule_fil_repris` : sans cela,
// une ligne hors fenêtre bloquerait le message de l'équipe (`reponse_automatique_en_attente`) et le retour au service (`reponse_en_cours`). Une ligne
// `ambigu` (peut-être partie) reste : la levée est celle de l'administrateur.
async function annulerEnvoisDuFil(tx: Pick<Db, 'select' | 'update' | 'insert'>, filId: string): Promise<void> {
  const lignes = await tx.update(envois).set({ statut: 'annule', detail: 'fil_repris' })
    .where(and(eq(envois.filId, filId), inArray(envois.statut, ['planifie', 'prevu'])))
    .returning({ id: envois.id, passageId: envois.passageId, messageId: envois.messageId });
  for (const e of lignes) {
    await libererEnvoi(tx, e.id); // une ligne `prevu` réservée (store/conversations.ts reserverEnvoi) repasse `annule` : le sujet est libre
    await ecrireDecision(tx, {
      passageId: e.passageId, filId, messageGmail: `envoi:${e.messageId}`, versionRouteur: VERSION_MAIN_PRISE,
      sortie: exceptionHorsRouteur('envoi_annule_fil_repris', '§6'), A: null, B: null, tokens: null, demandeurHache: null, numerosExtraits: [],
    });
  }
}

// Dernière ligne de journal de prise ou de retour pour ce fil : `main_prise` = l'équipe tient le fil depuis l'application.
async function dernierGeste(tx: Pick<Db, 'select'>, filId: string) {
  const [g] = await tx.select({ cle: journalReglages.cle, avant: journalReglages.avant }).from(journalReglages)
    .where(and(inArray(journalReglages.cle, [CLE_MAIN_PRISE, CLE_MAIN_RENDUE]), eq(journalReglages.motif, motifFil(filId)))).orderBy(desc(journalReglages.id)).limit(1);
  return g ?? null;
}

// Rendre au service : repose l'état d'avant la prise (journal). Refusé si le fil n'a pas été pris depuis l'application (l'équipe a écrit dans Gmail :
// le passage le reposerait HUMAIN), ou si une réponse est en cours (envoi automatique, message de l'équipe, ticket Futurlog : mêmes blocages que la
// relance, store/relance-fil.ts, lireBlocagesRelance : la liste de motifRefusRelance de jobs/relance-fil.ts, sans la réponse déjà partie).
export async function rendreAuService(db: Db, d: { auteur: string; filId: string; dossierId: number }): Promise<IssueMain> {
  const auteur = exigerAuteur(d.auteur);
  if (!FIL_GMAIL.test(d.filId)) throw new RefusMain('fil_invalide');
  return db.transaction(async (tx) => {
    if (!(await filDuDossier(tx, d.filId, d.dossierId))) throw new RefusMain('fil_hors_dossier');
    const [l] = await tx.select({ etat: fils.etat }).from(fils).where(eq(fils.id, d.filId)).for('update');
    if (l === undefined) throw new RefusMain('fil_inconnu');
    if (l.etat !== 'HUMAIN') return 'deja_au_service';
    const g = await dernierGeste(tx, d.filId);
    if (g === null || g.cle !== CLE_MAIN_PRISE) throw new RefusMain('pas_prise_par_equipe');
    const b = await lireBlocagesRelance(tx, d.filId, d.dossierId);
    if (b.autos.length > 0 || b.manuels.length > 0 || b.ticketsF1.length > 0 || b.autreFil === true) throw new RefusMain('reponse_en_cours');
    const avant: EtatFil = g.avant === null || g.avant === 'HUMAIN' ? 'NOUVEAU' : (g.avant as EtatFil);
    await tx.update(fils).set({ etat: avant, majLe: sql`now()` }).where(and(eq(fils.id, d.filId), eq(fils.etat, 'HUMAIN')));
    await tx.insert(journalReglages).values({ auteur, cle: CLE_MAIN_RENDUE, avant: 'HUMAIN', apres: avant, motif: motifFil(d.filId) });
    await rendreDossier(tx, d.dossierId); // tranche 3c : la conversation repart sans attente (aucune question d'avant la prise n'est relancée)
    return 'rendu';
  });
}

export class RefusMain extends Error {
  code: CodeRefusMain;
  constructor(code: CodeRefusMain) {
    super(`main refusée (${code})`);
    this.name = 'RefusMain';
    this.code = code;
  }
}

// Lecture de la page dossier : état de chaque fil et, pour un fil HUMAIN, si l'équipe le tient depuis l'application (prise non rendue).
export interface EtatMain { filId: string; etat: EtatFil | null; priseParEquipe: boolean }
export async function etatsMain(db: Pick<Db, 'select'>, filIds: string[]): Promise<EtatMain[]> {
  if (filIds.length === 0) return [];
  const lus = await db.select({ id: fils.id, etat: fils.etat }).from(fils).where(inArray(fils.id, filIds));
  const etat = new Map(lus.map((x) => [x.id, x.etat]));
  return Promise.all(filIds.map(async (filId) => {
    const e = etat.get(filId) ?? null;
    return { filId, etat: e, priseParEquipe: e === 'HUMAIN' && (await dernierGeste(db, filId))?.cle === CLE_MAIN_PRISE };
  }));
}

// Issue de l'appel : posée une seule fois, sur la ligne encore à « demande ».
export async function noterIssueLancement(db: Db, id: number, issue: IssueLancement): Promise<void> {
  if (!ISSUE_LANCEMENT.test(issue)) throw new RefusReglage('valeur_invalide');
  await db.update(journalReglages).set({ motif: issue })
    .where(sql`${journalReglages.id} = ${id} and ${journalReglages.cle} in (${CLE_LANCEMENT}, ${CLE_RELANCE_FIL}, ${CLE_CAMPAGNE_JOURNAL}) and ${journalReglages.motif} = 'demande'`);
}

// --- Lectures de la page ---

export interface ReglageAffiche {
  cle: string;
  brute: string | null; // telle qu'en base, null = absente
  effective: string | null; // null : valeur illisible (le moteur lève : écritures arrêtées)
}

export function requeteReglagesReglables(db: Pick<Db, 'select'>) {
  return db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [...CLES_REGLABLES]));
}

export async function reglagesAffiches(db: Pick<Db, 'select'>): Promise<Record<string, ReglageAffiche>> {
  const par = new Map((await requeteReglagesReglables(db)).map((l) => [l.cle, l.valeur]));
  return Object.fromEntries(CLES_REGLABLES.map((cle) => {
    const brute = par.get(cle) ?? null;
    let effective: string | null;
    try {
      effective = valeurEffective(cle, brute);
    } catch {
      effective = null;
    }
    return [cle, { cle, brute, effective }];
  }));
}

export function requeteJournal(db: Pick<Db, 'select'>, limite: number) {
  return db.select().from(journalReglages).orderBy(desc(journalReglages.id)).limit(limite);
}

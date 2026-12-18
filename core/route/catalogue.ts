// Catalogue fermé du moteur de conversation (lot 3, tranche 2, docs/agent-ia.md « Moteur de conversation ») : les seuls modèles qu'une reprise
// (core/route.ts, diagnostic.reprise) peut proposer à l'IA, chacun avec ses conditions (core/route/conditions.ts). L'IA choisit un code parmi les
// fiches dont TOUTES les conditions sont vraies, ou rend la main ; elle ne remplit aucune variable (aucune fiche n'en a), ne déclenche aucune
// opération (aucune fiche n'en a) et ne clôt rien. Ajouter une fiche : un .md dans templates/ et son entrée dans core/catalogue-modeles.ts (la base
// ne contrôle que la forme du code, migration 0043), une version validée par l'équipe (porte H8, H11 : enregistrer vaut validation, store/modeles.ts
// codesValides) ; rien dans core/route.ts.
// Les clés de sortie (route, motif, règle) sont celles des branches lexicales de core/route.ts : aucune clé nouvelle au graphe (core/route/graphe.ts).
// Le champ s'appelle `code` (jamais celui des sorties du routeur) : core/route/graphe.test.ts lit les émissions du routeur dans tout core/route/.
import { CODES_NOUVEAUX, MODELES_CATALOGUE } from '../catalogue-modeles.ts';
import type { CodeNouveau, ModeleCatalogue } from '../catalogue-modeles.ts';
import { REPONSES_RETIREES } from '../valeurs.ts';
import { DESCRIPTION_SOURCE, estSource, SOURCES } from './sources.ts';
import type { SourceVariable } from './sources.ts';
import { CLE_MOTEUR_LEVEES, LEVEE_ARGENT_CONDITIONNEL, LEVEE_SIGNAL_TRANSPORTEUR, LEVEES_TOUTES, leveesMoteurDeValeur, MODELES } from './types.ts';
import type { CodeMessage, Intention, LeveeFiche, Route } from './types.ts';

// Interrupteur du moteur (Réglages, admin seul dans les deux sens) : seul `oui` ouvre ; absent ou toute autre valeur : coupé.
export const CLE_MOTEUR = 'moteur_actif';
export const moteurOuvertDeValeur = (brute: string | null): boolean => brute === 'oui';
// Moteur partout : réglage `moteur_levees` (core/route/types.ts, léger pour l'application).
export { CLE_MOTEUR_LEVEES, LEVEES_TOUTES, leveesMoteurDeValeur };

// Étapes d'une conversation. Tranche 2 : le rang 1 seulement (`initiale`) ; les autres arrivent avec la tranche 3.
export const ETAPES_CONVERSATION = ['initiale'] as const;
export type EtapeConversation = (typeof ETAPES_CONVERSATION)[number];

export const CONDITIONS = [
  'aucun_numero', 'aucune_famille', 'aucun_signal', 'sans_sous_type', 'expediteur_authentifie', 'sans_reply_to_different', 'sans_citation',
  'premier_message', 'aucune_commande_avant_message', 'historique_lu', 'aucun_remboursement', 'identite_confirmee', 'commande_ancree',
  'aucun_veto_texte', 'pays_tiers_liste', 'commande_payee',
  // Flux manquants (Simon, 2026-11-22) : conditions de fait du registre H10, chacune un prédicat de core/route/conditions.ts.
  'identite_voie1', 'aucun_signal_hors_verifications', 'commande_livree', 'commande_avant_remise', 'avant_colisage', 'sans_adresse_ecrite', 'mondial_relay', 'pays_livraison_tiers', 'sans_paiement_ni_plainte', 'sans_douane_ni_express',
  'douane_ecrite', 'formation_ecrite', 'sans_partenariat_ni_revente', 'zone_livree_ecrite', 'zone_ou_iles_ecrite', 'commande_porte_gamme_video',
  'gammes_distribution_renseignees', 'gammes_distribution_vides',
  // Moteur partout (Simon, 2026-11-23) : la table aurait donné ce code sans la garde levée (FaitsReprise.codeTable) ; n° cité introuvable (T23).
  'table_donne_T10', 'table_donne_T11', 'table_donne_T12', 'table_donne_T13', 'numero_cite_introuvable',
  // Flux manquants, lot du 2026-11-23 : mots lus (FaitsReprise.motsLus, core/route/lexiques.ts motsDeReprise) et cliente connue.
  'guide_ecrit', 'livraison_ecrite', 'sans_douane', 'facture_ecrite', 'facture_correction_ecrite', 'sans_facture_correction', 'tva_numero_ecrit', 'tva_numero_absent', 'professionnel_ecrit', 'partenariat_ecrit', 'sans_distribution_revente', 'cliente_connue', 'produits_formation_ecrits', 'code_promo_ecrit', 'code_refuse_ecrit', 'sans_code_refuse', 'frais_retour_ecrit', 'appel_demande',
  // Argent, annulation et retour (ouvarg, Simon, 2026-11-23) : faits de la commande de la voie 1 (core/route/sources.ts commandeVoie1) et de la demande.
  'demande_argent_ou_retour', 'commande_voie1', 'non_expediee', 'expediee_non_livree', 'livree_dans_14_jours', 'sans_retour_ni_remboursement',
  'commande_remboursee', 'retour_enregistre', 'sans_defaut_ni_erreur',
  // REMB-DETAIL-1218 : date et montant du remboursement lus (T44) ou non (T114) ; les deux fiches ne sont jamais admissibles ensemble.
  'remboursement_detaille', 'remboursement_sans_detail',
  // Questions produit (2026-11-23) : sujet lu (core/route/lexiques.ts SUJETS_PRODUIT) ; repli T15 quand aucun sujet n'est lu.
  'sujet_protocole', 'sujet_temps_pose', 'sujet_echec', 'sujet_gamme', 'sujet_composition', 'sujet_compatibilite', 'sujet_conservation', 'sujet_disponibilite', 'sans_sujet_produit',
  // Signalements (Simon, 2026-11-24) : type lu (core/route/lexiques.ts signalementLu, FaitsReprise.motsLus), un code par accusé T140 à T143.
  'signalement_plainte', 'signalement_menace', 'signalement_paiement_conteste', 'signalement_montant',
] as const;
export type CodeCondition = (typeof CONDITIONS)[number];

// Moteur en dernier recours (lot 1, 2026-11-23, core/recours.ts) : chaque condition est un FAIT (vérifié par le code, gardé en recours : livrée, payée,
// identité, pays, commande ancrée…) ou une PRUDENCE (retirée en recours : le constat du routeur est transmis à l'IA en codes et une citation ancrée est
// exigée). Un Record, pas deux listes : tsc refuse une condition nouvelle sans genre. Hors recours, toutes les conditions jouent (parité stricte).
export const GENRE_CONDITION: Readonly<Record<CodeCondition, 'fait' | 'prudence'>> = {
  aucun_numero: 'fait', aucune_famille: 'prudence', aucun_signal: 'prudence', sans_sous_type: 'fait', expediteur_authentifie: 'fait',
  sans_reply_to_different: 'fait', sans_citation: 'prudence', premier_message: 'prudence', aucune_commande_avant_message: 'fait', historique_lu: 'fait',
  aucun_remboursement: 'fait', identite_confirmee: 'fait', commande_ancree: 'fait', aucun_veto_texte: 'prudence', pays_tiers_liste: 'fait', commande_payee: 'fait',
  identite_voie1: 'fait', aucun_signal_hors_verifications: 'fait', commande_livree: 'fait', commande_avant_remise: 'fait', avant_colisage: 'fait', sans_adresse_ecrite: 'fait', mondial_relay: 'fait',
  pays_livraison_tiers: 'fait', sans_paiement_ni_plainte: 'fait', sans_douane_ni_express: 'fait', douane_ecrite: 'fait', formation_ecrite: 'fait',
  sans_partenariat_ni_revente: 'fait', zone_livree_ecrite: 'fait', zone_ou_iles_ecrite: 'fait', commande_porte_gamme_video: 'fait',
  gammes_distribution_renseignees: 'fait', gammes_distribution_vides: 'fait', table_donne_T10: 'fait', table_donne_T11: 'fait', table_donne_T12: 'fait',
  table_donne_T13: 'fait', numero_cite_introuvable: 'fait',
  demande_argent_ou_retour: 'fait', commande_voie1: 'fait', non_expediee: 'fait', expediee_non_livree: 'fait', livree_dans_14_jours: 'fait',
  sans_retour_ni_remboursement: 'fait', commande_remboursee: 'fait', retour_enregistre: 'fait', sans_defaut_ni_erreur: 'fait', remboursement_detaille: 'fait', remboursement_sans_detail: 'fait',
  guide_ecrit: 'fait', livraison_ecrite: 'fait', sans_douane: 'fait', facture_ecrite: 'fait', facture_correction_ecrite: 'fait', sans_facture_correction: 'fait', tva_numero_ecrit: 'fait', tva_numero_absent: 'fait', professionnel_ecrit: 'fait', partenariat_ecrit: 'fait', sans_distribution_revente: 'fait', cliente_connue: 'fait', produits_formation_ecrits: 'fait', code_promo_ecrit: 'fait', code_refuse_ecrit: 'fait', sans_code_refuse: 'fait', frais_retour_ecrit: 'fait', appel_demande: 'fait',
  sujet_protocole: 'fait', sujet_temps_pose: 'fait', sujet_echec: 'fait', sujet_gamme: 'fait', sujet_composition: 'fait', sujet_compatibilite: 'fait',
  sujet_conservation: 'fait', sujet_disponibilite: 'fait', sans_sujet_produit: 'fait',
  signalement_plainte: 'fait', signalement_menace: 'fait', signalement_paiement_conteste: 'fait', signalement_montant: 'fait',
};
export const CONDITIONS_PRUDENCE: readonly CodeCondition[] = CONDITIONS.filter((c) => GENRE_CONDITION[c] === 'prudence');
export const CONDITIONS_FAIT: readonly CodeCondition[] = CONDITIONS.filter((c) => GENRE_CONDITION[c] === 'fait');

// Sources de variables (tranche 3b, core/route/sources.ts) : le code tire chaque valeur de l'entrée et des faits de reprise ; l'IA n'en fournit aucune.
// Une variable dont la source n'est pas dans ce registre rend la fiche non admissible (core/moteur.ts admissibles).
export const SOURCES_VARIABLES: readonly string[] = SOURCES;
export { DESCRIPTION_SOURCE };
// Variable des gabarits → sa source. Une variable absente d'ici n'a pas de source (manquesDe la nomme ; suites SOURCE-* de tasks/todo.md).
export const SOURCE_DE_VARIABLE: Readonly<Record<string, SourceVariable>> = {
  prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre', order_number: 'order_number_ancre', lien_suivi: 'lien_suivi_conforme',
  pays_livraison: 'pays_livraison_ancre', date_remboursement: 'date_remboursement_voie1',
};
export const fichesSourcees = (f: Pick<FicheModele, 'variables'>): boolean => Object.values(f.variables).every((source) => estSource(source));

// Code d'une fiche : un code du routeur (T15, T19 à T22) ou, depuis le 2026-11-22, un code nouveau du registre H10 (core/catalogue-modeles.ts). Un code
// nouveau choisi par le moteur sort en route idéale seulement (route du jour : exception, core/moteur.ts) tant que l'exécuteur ne le rend pas.
export type CodeFiche = CodeMessage | CodeNouveau;
export const estCodeNouveauFiche = (c: string): c is CodeNouveau => (CODES_NOUVEAUX as readonly string[]).includes(c);
// Code nouveau que l'exécuteur sait rendre (jobs/actions.ts, rendreNouveauDe) : ses variables se relisent à l'envoi (prénom relu dans Shopify, n° de la
// ligne). SOURCE-PAYS-ENVOI (2026-11-23) : le pays de livraison (T51) est relu dans Shopify à l'envoi (countryCodeV2 de la même lecture que le prénom,
// nom de la table fermée PAYS_LIVRAISON), jamais gardé sur la ligne ; pays hors table ou changé : annulation avec exception (rendu:pays_change).
// Toute autre variable n'est pas relue : la fiche reste une route idéale.
const VARIABLES_RELUES_A_L_ENVOI: readonly string[] = ['prenom', 'numero_commande', 'pays_livraison'];
// Fiche dont le rendu demande le pays de livraison (lecture Shopify à l'envoi, même pour une ligne sans prénom).
export const ficheDemandeLePays = (code: string): boolean => CATALOGUE.some((f) => f.code === code && Object.hasOwn(f.variables, 'pays_livraison'));
export const ficheRendueParLExecuteur = (f: Pick<FicheModele, 'code' | 'variables'>): boolean =>
  !estCodeNouveauFiche(f.code) || Object.keys(f.variables).every((v) => VARIABLES_RELUES_A_L_ENVOI.includes(v));
// Gabarit d'une fiche (Sortie.modele) : MODELES pour un code du routeur, le fichier du registre sans « .fr.md » pour un code nouveau.
export function modeleDeFiche(c: CodeFiche): string {
  if (!estCodeNouveauFiche(c)) return MODELES[c];
  const m = MODELES_CATALOGUE.find((x) => x.code === c);
  if (m === undefined) throw new Error(`catalogue : ${c} sans entrée au registre`);
  return m.fichier.replace(/\.fr\.md$/, '');
}

export interface FicheModele {
  code: CodeFiche;
  role: 'reponse' | 'question' | 'relance' | 'accuse';
  description: string; // ce que dit le modèle, montré à l'IA avec le code (jamais le texte du modèle)
  etapesEntree: readonly EtapeConversation[];
  intentions: readonly Intention[];
  conditions: readonly CodeCondition[];
  variables: Readonly<Record<string, string>>; // nom → source (SOURCES_VARIABLES)
  operations: readonly string[]; // aucune en tranche 2
  processusAttendu: readonly string[]; // processus de l'équipe (core/juge-concordance.ts PROCESSUS_EQUIPE) qui concordent
  // Clé de sortie quand le moteur choisit la fiche : celle de la branche lexicale du même code (nœud existant du graphe).
  routeChoisie: Route;
  motifChoisi: string;
  regleChoisie: string;
  // Fiche déclarée mais inatteignable par une reprise (T19 exige suivi_colis, qui ne sort jamais en « sans flux »).
  atteignable: boolean;
  porteNumeroLienOuPrenom: boolean;
  // Moteur partout (2026-11-23) : levées (LEVEES_MOTEUR) sous lesquelles la fiche est admissible, et elles seules. Absent : fiche d'une reprise sans levée
  // (intention sans flux) ; jamais proposée après une levée.
  // Argent au conditionnel (ouvarg) : `argent_conditionnel`, levée du recours seul (core/route/types.ts LEVEE_ARGENT_CONDITIONNEL), jamais un réglage.
  levees?: readonly LeveeFiche[];
}

// Conditions communes des réponses de FAQ, recopiées des branches T20 à T22 de core/route.ts SANS leur déclencheur lexical ni leur vocabulaire fermé
// (l'IA les remplace) ; leurs REFUS restent au code, unis pour les trois fiches (aucun_veto_texte : paiement, plainte, devise, possessif, achat fait,
// hors orientation, plusieurs « ? », chiffre ; core/route/lexiques.ts vetosFaq).
const FAQ: readonly CodeCondition[] = [
  'aucun_numero', 'aucune_famille', 'aucun_signal', 'sans_sous_type', 'expediteur_authentifie', 'sans_citation', 'premier_message', 'aucun_remboursement',
  'aucun_veto_texte',
];
// Flux manquants (2026-11-22). Socle d'une réponse d'information du registre (« premier envoi du fil ; un seul sujet ; aucun signal de santé, d'allergie,
// de défaut, de remboursement ni de réclamation ; expéditeur authentifié, ni réponse automatique, ni rebond » : les exclusions sont jouées avant) :
// les conditions de la FAQ SANS `aucun_veto_texte` (ses refus « chiffre », « possessif », « plusieurs questions », « hors orientation » interdiraient
// une commande, un pays ou une formation que ces fiches lisent), avec le seul refus de paiement ou de plainte.
export const INFO: readonly CodeCondition[] = [
  'aucune_famille', 'aucun_signal', 'sans_sous_type', 'expediteur_authentifie', 'sans_reply_to_different', 'sans_citation', 'premier_message',
  'aucun_remboursement', 'sans_paiement_ni_plainte',
];
// Sans commande : aucun n° et aucune commande de l'expéditrice avant le message, historique lu (échec fermé).
export const SANS_COMMANDE: readonly CodeCondition[] = ['aucun_numero', 'aucune_commande_avant_message', 'historique_lu'];
// Avec commande : n° fort ancré, identité confirmée par la voie 1 (registre : « en voie 2 ou 3, la demande va à l'équipe »).
export const AVEC_COMMANDE: readonly CodeCondition[] = ['commande_ancree', 'identite_confirmee', 'identite_voie1'];
const fiche = (f: Omit<FicheModele, 'etapesEntree' | 'operations' | 'routeChoisie' | 'atteignable'>): FicheModele =>
  ({ ...f, etapesEntree: ['initiale'], operations: [], routeChoisie: 'modele_brow_x', atteignable: true });
const REGLE = (code: string) => `§3.1 moteur, ${code} (flux manquants, 2026-11-22)`;
const REGLE2 = (code: string) => `§3.1 moteur, ${code} (flux manquants, 2026-11-23)`;
const REGLE_QP = (code: string) => `§3.1 moteur, ${code} (questions produit, 2026-11-23)`;
// Facture (flux manquants, 2026-11-23) : le socle d'une réponse d'information SANS le refus de paiement (« facture » est un mot de paiement de
// vetosFaq : il est ici l'objet même de la demande, comme « payé » pour T51), avec une commande ancrée par la voie 1 et le mot « facture ».
const FACTURE: readonly CodeCondition[] = [
  'aucune_famille', 'aucun_signal', 'sans_sous_type', 'expediteur_authentifie', 'sans_reply_to_different', 'sans_citation', 'premier_message',
  'aucun_remboursement', ...AVEC_COMMANDE, 'facture_ecrite',
];

// Argent, annulation et retour (ouvarg, 2026-11-23) : socle commun des fiches T110 à T115 (prudences retirées en recours ; voie 1 seule ; une demande
// d'argent écrite ou une intention de rétractation, d'annulation ou de suivi d'un retour). Plainte, litige, menace, paiement contesté et santé sont des
// exclusions dures jouées avant (core/exclusions-dures.ts) ; le suivi pur sans argent n'y entre pas (demande_argent_ou_retour).
const ARGENT: readonly CodeCondition[] = [
  'premier_message', 'sans_citation', 'aucun_signal', 'expediteur_authentifie', 'sans_reply_to_different', 'commande_voie1', 'demande_argent_ou_retour',
];
// Fiches de l'argent : seules fiches du catalogue SANS le veto `aucun_remboursement` (elles répondent à la demande d'argent) ; leur identité est la voie 1
// seule (`commande_voie1`), à la place de identite_confirmee et commande_ancree (core/route/catalogue.test.ts).
export const CODES_ARGENT: readonly string[] = ['T110', 'T111', 'T112', 'T113', 'T114', 'T44', 'T115', 'T116'];
// Fiche du défaut avec décision demandée (PRO-PARTENARIAT-1202) : sans le veto `aucun_remboursement`, la demande d'argent ou de retour est son déclencheur.
export const CODES_DEFAUT_DECISION: readonly string[] = ['T31'];
const VARIABLES_ARGENT: Readonly<Record<string, string>> = { prenom: 'prenom_voie1', numero_commande: 'numero_commande_voie1' };
const INTENTIONS_ARGENT_ACCUSE: readonly Intention[] = ['suivi_colis', 'point_relais', 'livre_non_recu', 'retractation', 'annulation', 'autre_sav', 'suivi_retour'];
const REGLE3 = (code: string) => `§3.1 moteur, ${code} (argent, annulation et retour, 2026-11-23)`;

// Signalements (2026-11-24) : toute intention qui porte une demande (jamais un message sans demande).
const INTENTIONS_SIGNALEMENT: readonly Intention[] = [
  'suivi_colis', 'livre_non_recu', 'retractation', 'erreur_preparation', 'produit_defectueux', 'annulation', 'modification', 'facture', 'point_relais', 'autre_sav',
  'hors_perimetre', 'suivi_retour',
];
// T23 : les intentions dont une commande est l'objet (jamais un message sans demande, hors périmètre ni facture).
const INTENTIONS_T23: readonly Intention[] = ['suivi_colis', 'point_relais', 'livre_non_recu', 'retractation', 'erreur_preparation', 'produit_defectueux', 'annulation', 'modification'];
export const CATALOGUE: readonly FicheModele[] = [
  // Lot V4 (D-V4) : T15 entre au catalogue pour une question libre sur un produit (sans formulaire : le routeur ne la lit que par la catégorie du formulaire,
  // motif `question_produit_attente`). Motif propre `question_produit_libre`, jamais émis par le routeur (nœud « moteur » du graphe, core/route/graphe.ts) ;
  // le passage la planifie comme T15, et tenterBase (jobs/actions.ts) peut la remplacer par la réponse tirée de la base en position automatique.
  {
    code: 'T15', role: 'accuse', description: 'question libre sur un produit de la marque, sans commande : accusé de réception, l\'équipe répondra', etapesEntree: ['initiale'],
    // Questions produit (2026-11-23) : T15 n'est plus que le repli, quand aucun sujet de T120 à T128 n'est lu (sans_sujet_produit).
    intentions: ['autre_sav'], conditions: [...FAQ, 'sans_sujet_produit'], variables: {}, operations: [], processusAttendu: ['information_produit', 'autre'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'question_produit_libre', regleChoisie: '§3.1 question produit libre, T15 (lot V4)', atteignable: true, porteNumeroLienOuPrenom: false,
  },
  {
    code: 'T19', role: 'reponse', description: 'délai de livraison d\'un colis en transit', etapesEntree: ['initiale'], intentions: ['suivi_colis'],
    conditions: ['identite_confirmee', 'commande_ancree', 'aucune_famille', 'aucun_signal', 'sans_sous_type', 'premier_message', 'aucun_remboursement'],
    // Tranche 3b : variables du gabarit, chacune avec sa source (la fiche reste inatteignable : suivi_colis ne sort jamais « sans flux »).
    variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre', lien_suivi: 'lien_suivi_conforme' }, operations: [], processusAttendu: ['suivi_info'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'delai_livraison', regleChoisie: '§3.1 B, T19 (lot 12, 2026-11-17)', atteignable: false, porteNumeroLienOuPrenom: true,
  },
  {
    code: 'T20', role: 'reponse', description: 'frais de douane et taxes pour une livraison hors de l\'Union européenne', etapesEntree: ['initiale'], intentions: ['autre_sav'],
    conditions: [...FAQ, 'sans_reply_to_different', 'aucune_commande_avant_message', 'historique_lu', 'pays_tiers_liste'],
    variables: {}, operations: [], processusAttendu: ['information_produit', 'autre'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'info_douane', regleChoisie: '§3.1 autre_sav, T20 (lot 12, 2026-11-17)', atteignable: true, porteNumeroLienOuPrenom: false,
  },
  {
    code: 'T21', role: 'reponse', description: 'pas de boutique physique ni de retrait sur place : vente en ligne seulement', etapesEntree: ['initiale'], intentions: ['autre_sav'],
    conditions: [...FAQ],
    variables: {}, operations: [], processusAttendu: ['information_produit', 'redirection', 'autre'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'boutique_physique', regleChoisie: '§3.1 autre_sav, T21 (lot 12, 2026-11-17)', atteignable: true, porteNumeroLienOuPrenom: false,
  },
  {
    code: 'T22', role: 'reponse', description: 'comment obtenir les produits : commande sur le site internet', etapesEntree: ['initiale'], intentions: ['autre_sav'],
    conditions: [...FAQ, 'aucune_commande_avant_message', 'historique_lu'],
    variables: {}, operations: [], processusAttendu: ['information_produit', 'redirection', 'autre'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'orientation_commande_site', regleChoisie: '§3.1 autre_sav, T22 (lot 12, 2026-11-17)', atteignable: true, porteNumeroLienOuPrenom: false,
  },
  // --- Flux manquants (Simon, 2026-11-22, « construis tous les flux manquants ») : textes de templates/ tels quels, conditions du registre H10 en
  // prédicats. Une fiche dont le texte garde un {A_RENSEIGNER:…} ne part jamais (H10 : moteur_valeur_a_renseigner) ; une fiche dont une condition lit une
  // valeur de condition (noms à reconnaître, produits) n'est admissible qu'avec cette valeur posée (Contexte.valeursRenseignees). Motifs propres, jamais
  // émis par le routeur (nœuds « moteur » de core/route/graphe.ts).
  fiche({
    code: 'T33', role: 'reponse', description: 'livraison dans un pays précis : oui, nous livrons ce pays (sans prix ni délai)', intentions: ['autre_sav'],
    conditions: [...INFO, ...SANS_COMMANDE, 'sans_douane_ni_express', 'zone_livree_ecrite'], variables: {},
    processusAttendu: ['information_produit', 'autre'], motifChoisi: 'livraison_zone_oui', regleChoisie: REGLE('T33'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T76', role: 'reponse', description: 'livraison vers une zone et ses îles : zones desservies, frais et délai indicatif', intentions: ['autre_sav'],
    conditions: [...INFO, ...SANS_COMMANDE, 'sans_douane_ni_express', 'zone_ou_iles_ecrite'], variables: {},
    processusAttendu: ['information_produit', 'autre'], motifChoisi: 'livraison_zone_et_iles', regleChoisie: REGLE('T76'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T36', role: 'question', description: 'accès à une formation achetée, aucune commande trouvée : demande du n° de commande', intentions: ['autre_sav'],
    conditions: [...INFO, ...SANS_COMMANDE, 'formation_ecrite'], variables: {},
    processusAttendu: ['demande_precision', 'information_produit'], motifChoisi: 'formation_commande_introuvable', regleChoisie: REGLE('T36'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T37', role: 'reponse', description: 'comment se former à une technique : orientation vers un organisme de formation', intentions: ['autre_sav'],
    conditions: [...INFO, ...SANS_COMMANDE, 'formation_ecrite', 'sans_partenariat_ni_revente'], variables: {},
    processusAttendu: ['information_produit', 'redirection', 'autre'], motifChoisi: 'orientation_formation', regleChoisie: REGLE('T37'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T39', role: 'reponse', description: 'question d\'usage d\'un produit commandé : vidéo du protocole de sa gamme', intentions: ['autre_sav'],
    conditions: [...INFO, ...AVEC_COMMANDE, 'commande_porte_gamme_video'], variables: { prenom: 'prenom_voie1' },
    processusAttendu: ['information_produit', 'autre'], motifChoisi: 'faq_usage_video', regleChoisie: REGLE('T39'), porteNumeroLienOuPrenom: true,
  }),
  // T51 : la cliente parle de frais de douane payés ; le refus de paiement de la FAQ n'y est pas (« payé » est l'objet même de la demande).
  fiche({
    code: 'T51', role: 'reponse', description: 'frais de douane payés à la livraison hors Union européenne : ils restent à la charge du destinataire', intentions: ['autre_sav'],
    conditions: ['aucune_famille', 'aucun_signal', 'sans_sous_type', 'expediteur_authentifie', 'sans_reply_to_different', 'sans_citation', 'premier_message',
      'aucun_remboursement', ...AVEC_COMMANDE, 'commande_livree', 'pays_livraison_tiers', 'douane_ecrite'],
    variables: { prenom: 'prenom_voie1', pays_livraison: 'pays_livraison_ancre' },
    processusAttendu: ['information_produit', 'autre'], motifChoisi: 'douane_a_charge_destinataire', regleChoisie: REGLE('T51'), porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T59', role: 'reponse', description: 'changer de point relais Mondial Relay, colis déjà préparé (colisé) : plus modifiable, livraison au point indiqué', intentions: ['point_relais'],
    conditions: ['aucune_famille', 'aucun_signal_hors_verifications', 'sans_sous_type', 'expediteur_authentifie', 'sans_reply_to_different', 'sans_citation',
      'premier_message', 'aucun_remboursement', 'sans_paiement_ni_plainte', ...AVEC_COMMANDE, 'commande_avant_remise', 'mondial_relay'],
    variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre' },
    processusAttendu: ['point_relais', 'modification_commande'], motifChoisi: 'point_relais_non_modifiable', regleChoisie: REGLE('T59'), porteNumeroLienOuPrenom: true,
  }),
  // T32 (Brow.X, 2026-12-16 : « dès que le colis est préparé par Futurlog "colisé" c'est trop tard ») : changement d'adresse ou de point relais avant le
  // colisage, nouvelle adresse ni capture encore dans le message : on la demande (question). Point relais ou modification lus : la même réponse avant le
  // colisage, T59 ou T13 après ; la divergence entre ces deux lectures ne change donc pas la réponse. Le changement lui-même reste le geste d'adresse.
  fiche({
    code: 'T32', role: 'question', description: 'changer d\'adresse ou de point relais avant le colisage : nouvelle adresse ou capture du point relais demandée',
    intentions: ['modification', 'point_relais'],
    conditions: ['aucune_famille', 'aucun_signal_hors_verifications', 'sans_sous_type', 'expediteur_authentifie', 'sans_reply_to_different', 'sans_citation',
      'premier_message', 'aucun_remboursement', 'sans_paiement_ni_plainte', ...AVEC_COMMANDE, 'avant_colisage', 'sans_adresse_ecrite'],
    variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre' },
    processusAttendu: ['point_relais', 'modification_commande'], motifChoisi: 'adresse_demandee', regleChoisie: `§3.1 moteur, T32 (colisé = trop tard, 2026-12-16)`, porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T69', role: 'question', description: 'demande de distribution ou de revente : gammes ouvertes, présentation du projet demandée', intentions: ['hors_perimetre'],
    conditions: [...INFO, 'aucun_numero', 'gammes_distribution_renseignees'], variables: {},
    processusAttendu: ['redirection', 'autre'], motifChoisi: 'distribution_gammes', regleChoisie: REGLE('T69'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T70', role: 'question', description: 'demande de distribution ou de revente : informations sur l\'activité et le projet demandées', intentions: ['hors_perimetre'],
    conditions: [...INFO, 'aucun_numero', 'gammes_distribution_vides'], variables: {},
    processusAttendu: ['redirection', 'autre'], motifChoisi: 'distribution_infos', regleChoisie: REGLE('T70'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T71', role: 'question', description: 'tarifs professionnels ou achat en gros d\'une structure qui forme ou exerce, sans revente : présentation demandée', intentions: ['hors_perimetre'],
    conditions: [...INFO, 'aucun_numero'], variables: {},
    processusAttendu: ['redirection', 'autre'], motifChoisi: 'partenariat_infos', regleChoisie: REGLE('T71'), porteNumeroLienOuPrenom: false,
  }),
  // --- Moteur partout (Simon, 2026-11-23, « Oui, moteur partout ») : une garde de texte levée (core/route.ts lever), la table a donné ce code ; l'IA juge
  // s'il répond à toute la demande (la famille, le mot hors vocabulaire restent lus par elle). Clés de sortie : celles de la branche du routeur (nœuds
  // existants du graphe). Faits relus avant l'envoi par l'exécuteur (jobs/actions.ts suiviPermis) ; route du jour : exception (core/moteur.ts), mesure d'abord.
  {
    code: 'T10', role: 'reponse', description: 'commande encore en préparation : elle partira très prochainement (sans date)', etapesEntree: ['initiale'],
    intentions: ['suivi_colis'], conditions: ['table_donne_T10', 'premier_message', 'identite_confirmee', 'commande_ancree', 'aucun_remboursement'],
    variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre' }, operations: [], processusAttendu: ['suivi_info'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'commande_en_preparation', regleChoisie: '§3.1 A, T10 (2026-11-15)', atteignable: true, porteNumeroLienOuPrenom: true,
    levees: ['veto_famille', LEVEE_ARGENT_CONDITIONNEL, LEVEE_SIGNAL_TRANSPORTEUR],
  },
  {
    code: 'T11', role: 'reponse', description: 'colis remis au transporteur, en chemin vers la cliente, avec le lien de suivi (sans date)', etapesEntree: ['initiale'],
    intentions: ['suivi_colis'], conditions: ['table_donne_T11', 'premier_message', 'identite_confirmee', 'commande_ancree', 'aucun_remboursement'],
    variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre', lien_suivi: 'lien_suivi_conforme' }, operations: [], processusAttendu: ['suivi_info'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'colis_en_acheminement', regleChoisie: '§3.1 B, T11 (2026-11-15)', atteignable: true, porteNumeroLienOuPrenom: true,
    levees: ['veto_famille', LEVEE_ARGENT_CONDITIONNEL, LEVEE_SIGNAL_TRANSPORTEUR],
  },
  {
    code: 'T12', role: 'reponse', description: 'colis arrivé au point relais : lien de suivi pour le retrait', etapesEntree: ['initiale'],
    intentions: ['suivi_colis', 'point_relais'], conditions: ['table_donne_T12', 'premier_message', 'identite_confirmee', 'commande_ancree', 'aucun_remboursement'],
    variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre', lien_suivi: 'lien_suivi_conforme' }, operations: [], processusAttendu: ['suivi_info', 'point_relais'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'colis_au_point_relais', regleChoisie: '§3.1 suivi 70, T12 (2026-11-15)', atteignable: true, porteNumeroLienOuPrenom: true,
    levees: ['veto_famille', LEVEE_ARGENT_CONDITIONNEL, LEVEE_SIGNAL_TRANSPORTEUR],
  },
  {
    code: 'T13', role: 'reponse', description: 'annulation ou modification demandée trop tard : la commande est déjà partie ou prête à partir', etapesEntree: ['initiale'],
    intentions: ['annulation', 'modification'], conditions: ['table_donne_T13', 'premier_message', 'identite_confirmee', 'commande_ancree', 'aucun_remboursement'],
    variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre' }, operations: [], processusAttendu: ['annulation', 'modification_commande'],
    routeChoisie: 'modele_brow_x', motifChoisi: 'commande_trop_avancee', regleChoisie: '§3.1 trop tard, T13 (2026-11-16)', atteignable: true, porteNumeroLienOuPrenom: true,
    levees: ['veto_famille', 'vocabulaire_t13'],
  },
  // PRO-PARTENARIAT-1202 (décision 33 de Simon, 2026-12-02) : produit qui ne fonctionne pas, retour, échange ou remboursement demandé ; la levée
  // `defaut_decision` (core/route.ts, branche produit défectueux) n'est posée qu'au premier message, commande livrée, rien de traité, identité confirmée.
  // La demande d'argent y est la demande même (pas de veto `aucun_remboursement`, CODES_DEFAUT_DECISION) ; la suite (vidéo reçue, remboursement exigé) : l'équipe.
  fiche({
    code: 'T31', role: 'question', description: 'produit qui ne fonctionne pas, retour, échange ou remboursement demandé : courte vidéo du dysfonctionnement demandée avant toute décision',
    intentions: ['produit_defectueux'], conditions: ['premier_message', 'sans_citation', 'expediteur_authentifie', 'sans_reply_to_different', ...AVEC_COMMANDE],
    variables: { prenom: 'prenom_voie1' }, processusAttendu: ['justificatifs_produit'], motifChoisi: 'video_defaut_demandee',
    regleChoisie: '§3.1 moteur, T31 (PRO-PARTENARIAT-1202, 2026-12-02)', porteNumeroLienOuPrenom: true, levees: ['defaut_decision'],
  }),
  // T23 : n° cité introuvable dans Shopify, aucune commande de l'expéditrice ; rien de la commande n'est révélé (aucune variable que le prénom, absent ici).
  fiche({
    code: 'T23', role: 'question', description: 'aucune commande trouvée avec le numéro indiqué : demande du numéro de la confirmation', intentions: [...INTENTIONS_T23],
    conditions: ['numero_cite_introuvable', 'premier_message', 'expediteur_authentifie', 'sans_reply_to_different', 'sans_citation', 'aucune_commande_avant_message',
      'historique_lu', 'aucun_remboursement', 'aucun_signal', 'sans_sous_type'],
    variables: {}, processusAttendu: ['demande_precision'], motifChoisi: 'commande_introuvable_numero', regleChoisie: '§2 étape 3, moteur, T23 (2026-11-23)',
    porteNumeroLienOuPrenom: false, levees: ['numero_introuvable'],
  }),
  // --- Flux manquants, lot du 2026-11-23 (Simon : « même les partenariats devraient avoir un flux et tout devrait être identifiable facilement depuis
  // notre app ») : conseil d'utilisation (T86, T101), livraison avant achat (T91), facture (T14 réécrit, T92, T93), professionnel (T94), partenariat
  // (T68, T95), formation (T96), code promo (T98, T100), frais de retour (T99). Valeur inconnue : marqueur visible « [à personnaliser : …] » dans le texte
  // (core/a-personnaliser.ts), qui ne bloque ni l'ombre ni la simulation et que l'envoi réel refuse. Motifs propres, nœuds « moteur » du graphe.
  fiche({
    code: 'T86', role: 'reponse', description: 'guide d\'utilisation d\'un produit commandé et livré : c\'est un guide numérique, pas un livret dans le colis', intentions: ['autre_sav', 'erreur_preparation'],
    conditions: [...INFO, ...AVEC_COMMANDE, 'commande_livree', 'guide_ecrit'], variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre' },
    processusAttendu: ['information_produit', 'autre'], motifChoisi: 'guide_numerique', regleChoisie: REGLE2('T86'), porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T101', role: 'reponse', description: 'demande d\'un appel téléphonique : pas d\'assistance par téléphone, réponse par e-mail, fiche produit et formation', intentions: ['autre_sav'],
    conditions: [...INFO, 'aucun_numero', 'appel_demande'], variables: {},
    processusAttendu: ['information_produit', 'redirection', 'autre'], motifChoisi: 'appel_telephonique_refuse', regleChoisie: REGLE2('T101'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T91', role: 'reponse', description: 'avant achat : frais de livraison par zone (page publique) et délai selon le transporteur, sans date', intentions: ['autre_sav'],
    conditions: [...INFO, ...SANS_COMMANDE, 'livraison_ecrite', 'sans_douane'], variables: {},
    processusAttendu: ['information_produit', 'autre'], motifChoisi: 'livraison_frais_et_delai', regleChoisie: REGLE2('T91'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T14', role: 'reponse', description: 'facture d\'une commande, sans correction : disponible dans l\'espace client du site', intentions: ['facture'],
    conditions: [...FACTURE, 'sans_facture_correction'], variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre' },
    processusAttendu: ['facture', 'autre'], motifChoisi: 'facture_espace_client', regleChoisie: REGLE2('T14'), porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T92', role: 'question', description: 'facture à établir au nom d\'une société, sans n° de TVA écrit : nom, adresse de facturation et n° de TVA demandés en un message', intentions: ['facture'],
    conditions: [...FACTURE, 'facture_correction_ecrite', 'tva_numero_absent'], variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre' },
    processusAttendu: ['facture', 'demande_precision'], motifChoisi: 'facture_informations_demandees', regleChoisie: REGLE2('T92'), porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T93', role: 'accuse', description: 'facture à refaire avec un n° de TVA écrit : demande prise en compte, l\'équipe refait la facture', intentions: ['facture'],
    conditions: [...FACTURE, 'tva_numero_ecrit'], variables: { prenom: 'prenom_voie1', numero_commande: 'numero_commande_ancre' },
    processusAttendu: ['facture', 'autre'], motifChoisi: 'facture_a_refaire', regleChoisie: REGLE2('T93'), porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T94', role: 'reponse', description: 'professionnelle (salon, institut) qui demande comment commander : les prix du site sont déjà professionnels', intentions: ['autre_sav', 'hors_perimetre'],
    conditions: [...INFO, 'aucun_numero', 'professionnel_ecrit', 'sans_partenariat_ni_revente'], variables: {},
    processusAttendu: ['information_produit', 'redirection', 'autre'], motifChoisi: 'professionnel_prix_du_site', regleChoisie: REGLE2('T94'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T68', role: 'reponse', description: 'proposition de partenariat ou de collaboration, sans commande : programme actuellement complet, coordonnées gardées', intentions: ['hors_perimetre', 'autre_sav'],
    conditions: [...INFO, ...SANS_COMMANDE, 'partenariat_ecrit', 'sans_distribution_revente'], variables: {},
    processusAttendu: ['redirection', 'autre'], motifChoisi: 'partenariat_programme_complet', regleChoisie: REGLE2('T68'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T95', role: 'accuse', description: 'message d\'une partenaire déjà cliente (ambassadrice) : transmis à l\'équipe des partenariats', intentions: ['hors_perimetre', 'autre_sav'],
    conditions: [...INFO, 'aucun_numero', 'cliente_connue', 'partenariat_ecrit'], variables: {},
    processusAttendu: ['redirection', 'autre'], motifChoisi: 'partenariat_message_transmis', regleChoisie: REGLE2('T95'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T96', role: 'reponse', description: 'formation : les produits ne sont pas fournis avec la formation, ils s\'achètent sur le site', intentions: ['autre_sav'],
    conditions: [...INFO, ...SANS_COMMANDE, 'formation_ecrite', 'produits_formation_ecrits', 'sans_partenariat_ni_revente'], variables: {},
    processusAttendu: ['information_produit', 'autre'], motifChoisi: 'formation_produits_separes', regleChoisie: REGLE2('T96'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T98', role: 'question', description: 'code promotionnel refusé au panier : règles des codes, code utilisé et panier demandés (aucun code créé)', intentions: ['autre_sav'],
    conditions: [...INFO, 'aucun_numero', 'code_promo_ecrit', 'code_refuse_ecrit'], variables: {},
    processusAttendu: ['information_produit', 'demande_precision', 'autre'], motifChoisi: 'code_promo_refuse', regleChoisie: REGLE2('T98'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T100', role: 'reponse', description: 'demande d\'un code de réduction : aucun code créé sur demande, codes des opérations commerciales seulement', intentions: ['autre_sav'],
    conditions: [...INFO, 'aucun_numero', 'code_promo_ecrit', 'sans_code_refuse'], variables: {},
    processusAttendu: ['information_produit', 'autre'], motifChoisi: 'code_promo_demande', regleChoisie: REGLE2('T100'), porteNumeroLienOuPrenom: false,
  }),
  fiche({
    code: 'T99', role: 'reponse', description: 'combien coûte un retour : frais par zone (France, Union européenne, hors Union européenne) et portail de retour', intentions: ['autre_sav'],
    conditions: [...INFO, 'aucun_numero', 'frais_retour_ecrit'], variables: {},
    processusAttendu: ['information_produit', 'retour_retractation', 'autre'], motifChoisi: 'frais_retour_par_zone', regleChoisie: REGLE2('T99'), porteNumeroLienOuPrenom: false,
  }),
  // --- Argent, annulation et retour (ouvarg, Simon, 2026-11-23 : « Tous ça ne doit pas rester fermé ») : une demande de remboursement, d'avoir ou de
  // geste, une annulation, une rétractation, le suivi d'un retour ou d'un remboursement reçoivent le modèle que les FAITS de la commande permettent
  // (expédiée ou non, livrée depuis quand, retour enregistré, remboursement fait). Aucune fiche ne déclenche d'opération : l'argent, l'annulation et le
  // renvoi restent des actions préparées pour un clic de l'équipe (core/preparation.ts gesteDeDecision, ficheDeDecision ; positions H13). Un accusé
  // (T111, T112, T115) est une réponse d'attente (MESSAGES_ATTENTE) : la demande reste à l'équipe. Aucun montant, aucune date promise.
  fiche({
    code: 'T110', role: 'reponse', description: 'rétractation ou remboursement d\'une commande livrée depuis 14 jours au plus : retour par le portail, frais de retour, remboursement après réception et contrôle', intentions: ['retractation', 'annulation', 'autre_sav'],
    conditions: [...ARGENT, 'livree_dans_14_jours', 'sans_retour_ni_remboursement', 'sans_defaut_ni_erreur'], variables: VARIABLES_ARGENT,
    processusAttendu: ['retour_retractation', 'remboursement'], motifChoisi: 'retour_dans_le_delai', regleChoisie: REGLE3('T110'), porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T111', role: 'accuse', description: 'demande de remboursement, d\'avoir, de geste, d\'annulation ou de retour : transmise à l\'équipe, qui revient vers la cliente', intentions: [...INTENTIONS_ARGENT_ACCUSE],
    conditions: [...ARGENT], variables: VARIABLES_ARGENT,
    processusAttendu: ['remboursement', 'retour_retractation', 'annulation', 'autre'], motifChoisi: 'demande_argent_transmise', regleChoisie: REGLE3('T111'), porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T112', role: 'accuse', description: 'annulation d\'une commande pas encore expédiée : demande reçue, l\'équipe s\'en occupe et la confirme', intentions: ['annulation', 'retractation'],
    conditions: [...ARGENT, 'non_expediee', 'sans_retour_ni_remboursement'], variables: VARIABLES_ARGENT,
    processusAttendu: ['annulation'], motifChoisi: 'annulation_avant_expedition_recue', regleChoisie: REGLE3('T112'), porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T113', role: 'reponse', description: 'annulation ou rétractation d\'une commande déjà expédiée, pas encore livrée : plus annulable, retour possible après réception (14 jours, portail, frais)', intentions: ['annulation', 'retractation', 'autre_sav'],
    conditions: [...ARGENT, 'expediee_non_livree', 'sans_retour_ni_remboursement', 'sans_defaut_ni_erreur'], variables: VARIABLES_ARGENT,
    processusAttendu: ['annulation', 'retour_retractation'], motifChoisi: 'commande_expediee_retour_apres_reception', regleChoisie: REGLE3('T113'), porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T114', role: 'reponse', description: 'suivi d\'un remboursement déjà fait : commande entièrement remboursée, délai de la banque (sans date ni montant)', intentions: ['suivi_retour', 'retractation', 'annulation', 'autre_sav'],
    conditions: [...ARGENT, 'commande_remboursee', 'remboursement_sans_detail'], variables: VARIABLES_ARGENT,
    processusAttendu: ['remboursement', 'suivi_info'], motifChoisi: 'remboursement_deja_effectue', regleChoisie: REGLE3('T114'), porteNumeroLienOuPrenom: true,
  }),
  // REMB-DETAIL-1218 (Brow.X, 2026-12-18 : « oui », date et montant seulement quand la commande est entièrement remboursée, en simulation d'abord) :
  // la même situation que T114, quand la date du dernier remboursement et la somme remboursée sont lues dans Shopify. Date passée, jamais promise.
  fiche({
    code: 'T44', role: 'reponse', description: 'suivi d\'un remboursement déjà fait : commande entièrement remboursée, date et montant du remboursement lus dans Shopify, délai de la banque', intentions: ['suivi_retour', 'retractation', 'annulation', 'autre_sav'],
    conditions: [...ARGENT, 'commande_remboursee', 'remboursement_detaille'],
    variables: { ...VARIABLES_ARGENT, date_remboursement: 'date_remboursement_voie1', montant_rembourse: 'montant_rembourse_voie1' },
    processusAttendu: ['remboursement', 'suivi_info'], motifChoisi: 'remboursement_deja_effectue_detaille', regleChoisie: `${REGLE3('T44')} ; REMB-DETAIL-1218`, porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T115', role: 'accuse', description: 'suivi d\'un retour enregistré, pas encore remboursé : remboursement après réception et contrôle, l\'équipe revient vers la cliente', intentions: ['suivi_retour', 'retractation', 'autre_sav'],
    conditions: [...ARGENT, 'retour_enregistre'], variables: VARIABLES_ARGENT,
    processusAttendu: ['retour_retractation', 'remboursement', 'suivi_info'], motifChoisi: 'retour_enregistre_en_attente', regleChoisie: REGLE3('T115'), porteNumeroLienOuPrenom: true,
  }),
  fiche({
    code: 'T116', role: 'question', description: 'demande de remboursement, d\'annulation ou de retour sans numéro de commande : numéro de la confirmation demandé', intentions: ['retractation', 'annulation', 'suivi_retour', 'autre_sav'],
    conditions: ['premier_message', 'sans_citation', 'aucun_signal', 'expediteur_authentifie', 'sans_reply_to_different', 'aucun_numero', 'demande_argent_ou_retour'], variables: {},
    processusAttendu: ['demande_precision', 'remboursement', 'retour_retractation'], motifChoisi: 'numero_demande_argent', regleChoisie: REGLE3('T116'), porteNumeroLienOuPrenom: false,
  }),
  // --- Signalements (Simon, 2026-11-24 : « On ne doit pas bloquer un montant cité, un paiement contesté ou une plainte ») : T140 à T143 (plage T140 à
  // T149). Accusés sans donnée de commande (une identité douteuse les garde), pour toute intention qui porte une demande, sous le seul fait du
  // signalement lu ; jamais deux fois dans un dossier (admissibles). Le passage les fusionne aussi devant la réponse de fond (core/signalement.ts).
  ...([
    ['T140', 'signalement_plainte', 'plainte ou mécontentement : excuses sobres, dossier pris en charge, ce que l\'équipe vérifie', 'plainte_accusee', ['autre', 'suivi_info']],
    ['T141', 'signalement_menace', 'menace (avis, avocat, association, signalement) : ton calme, dossier suivi par un responsable, voie de recours', 'menace_accusee', ['autre']],
    ['T142', 'signalement_paiement_conteste', 'paiement contesté ou opposition bancaire : ce que la cliente peut attendre, ce que l\'équipe vérifie, n° de commande demandé s\'il manque', 'paiement_conteste_accuse', ['remboursement', 'autre']],
    ['T143', 'signalement_montant', 'montant cité ou double prélèvement supposé : paiement vérifié, réponse après contrôle', 'montant_verifie', ['remboursement', 'autre']],
  ] as const).map(([code, condition, description, motif, processus]) => fiche({
    code, role: 'accuse', description, intentions: INTENTIONS_SIGNALEMENT,
    conditions: ['expediteur_authentifie', 'sans_reply_to_different', condition], variables: {},
    processusAttendu: processus, motifChoisi: motif, regleChoisie: `§3.1 moteur, ${code} (signalements, 2026-11-24)`, porteNumeroLienOuPrenom: false,
  })),
  // --- Questions produit (Simon, 2026-11-23 : « même si les réponses sont inventées […] on personnalisera plus tard ») : T120 à T128 répondent à une question
  // sur un produit à la place de l'attente T15, sur le socle d'une réponse d'information et sans n° (une cliente connue garde la fiche : la question porte
  // sur un produit déjà reçu, core/sous-categorie.ts). Ce qui dépend du produit est un marqueur « [à personnaliser : …] » (ombre au vert, envoi réel refusé).
  // Sur le chemin du formulaire, la T15 du routeur reste la sortie tant que le moteur ne choisit pas l'une d'elles (core/moteur.ts, repli T15).
  ...([
    ['T120', 'sujet_protocole', 'mode d\'emploi ou protocole d\'un produit : fiche produit (rubrique d\'utilisation), vidéo du protocole Pure K, guide numérique', 'question_produit_protocole'],
    ['T121', 'sujet_temps_pose', 'temps de pose d\'un produit : indicatif, selon la nature du poil, fiche produit ; exemple du Brow Lift Pure K', 'question_produit_temps_de_pose'],
    ['T122', 'sujet_echec', 'résultat décevant ou pose qui n\'a pas tenu, sans défaut du produit : causes possibles et repères du protocole', 'question_produit_resultat_decevant'],
    ['T123', 'sujet_gamme', 'quelle gamme ou quel kit choisir, par quoi commencer : système Pure K, kit découverte, pads vendus à part', 'question_produit_choix_gamme'],
    ['T124', 'sujet_composition', 'composition ou ingrédients d\'un produit : emballage et fiche produit', 'question_produit_composition'],
    ['T125', 'sujet_compatibilite', 'compatibilité entre produits : protocoles conçus avec les produits d\'une même gamme', 'question_produit_compatibilite'],
    ['T126', 'sujet_conservation', 'conservation d\'un produit après ouverture : sachet ouvert deux semaines au plus, unidoses à usage unique', 'question_produit_conservation'],
    ['T127', 'sujet_disponibilite', 'produit en rupture ou retour en stock : aucune date donnée, disponibilité sur la fiche', 'question_produit_disponibilite'],
    ['T128', 'formation_ecrite', 'formation nécessaire ou proposée : Brow Renaissance Academy, formation en ligne, certificat après le kit expert', 'question_produit_formation'],
  ] as const).map(([code, sujet, description, motif]) => fiche({
    code, role: 'reponse', description, intentions: ['autre_sav'],
    conditions: [...INFO, 'aucun_numero', sujet, ...(code === 'T128' ? ['sans_partenariat_ni_revente' as const] : [])], variables: {},
    processusAttendu: ['information_produit', 'autre'], motifChoisi: motif, regleChoisie: REGLE_QP(code), porteNumeroLienOuPrenom: false,
  })),
];

// --- Catalogue H10 (tranche 3a) : les autres modèles, présents mais non admissibles ---
// Chaque modèle du registre H9 (core/catalogue-modeles.ts) qui n'a pas de fiche ci-dessus est déclaré ici avec ce qui lui manque pour en avoir une : aucune
// de ses conditions de fait (prose du registre) n'est traduite en prédicat de conditions.ts (aucune n'y correspond mot pour mot ; pas de condition
// inventée), ses variables sans source (SOURCE_DE_VARIABLE, tranche 3b) sont nommées, et ses manques propres (lectures, écritures,
// étapes de conversation) viennent du registre. admissibles() (core/moteur.ts) ne lit que CATALOGUE : une fiche non admissible n'est jamais proposée.
// Le prénom n'est pas un manque : absent, la ligne devient « Bonjour, » (core/modeles.ts), comme pour T20 à T22.
export interface FicheNonAdmissible {
  code: string;
  manques: readonly string[];
}

export const MANQUE_CONDITIONS = 'conditions de fait du registre non traduites en prédicats (core/route/conditions.ts)';
const ROLES_RANG_2 = new Set(['relance', 'confirmation', 'attente']);

export function manquesDe(m: ModeleCatalogue): string[] {
  const variables = m.variables.filter((v) => !Object.hasOwn(SOURCE_DE_VARIABLE, v));
  const valeursSansStockage = m.valeurs.filter((v) => v.emplacement !== 'texte').map((v) => v.nom);
  return [
    MANQUE_CONDITIONS,
    ...(variables.length > 0 ? [`variables sans source : ${variables.join(', ')}`] : []),
    // H12 a (lot V) : ces valeurs ont désormais un stockage (table valeurs_proposees), mais aucun prédicat ne les lit (suite VALEURS-CONDITION).
    ...(valeursSansStockage.length > 0 ? [`valeurs de condition sans prédicat : ${valeursSansStockage.join(', ')} (tranche 6)`] : []),
    ...(ROLES_RANG_2.has(m.role) || m.etapeApres === 'inchangee' ? ['étape de conversation de rang 2 ou plus (tranche 3c)'] : []),
    ...(m.role === 'ticket' ? ['opération Futurlog hors du moteur (aucune fiche ne déclenche d\'opération)'] : []),
    ...m.manques,
    // Réponse retirée du choix du moteur (registre, décision V-T85) : son texte n'est pas vrai pour toute valeur saisie.
    ...(Object.hasOwn(REPONSES_RETIREES, m.code) ? [`retirée du choix du moteur : ${REPONSES_RETIREES[m.code]}`] : []),
  ];
}

export const FICHES_NON_ADMISSIBLES: readonly FicheNonAdmissible[] = MODELES_CATALOGUE
  .filter((m) => !CATALOGUE.some((f) => f.code === m.code))
  .map((m) => ({ code: m.code, manques: manquesDe(m) }));

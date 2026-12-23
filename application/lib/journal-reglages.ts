// Ligne du journal des réglages en phrases (page Réglages) : ce qui a changé et l'issue, par clé, sans code ; les valeurs brutes restent en
// infobulle (docs/design.md §7). Un code inconnu est écrit tel quel, jamais deviné.
import { CLE_CAMPAGNE_JOURNAL, CLE_LANCEMENT, CLE_LEVEE_MANUEL, CLE_MAIN_PRISE, CLE_MAIN_RENDUE, CLE_RELANCE_FIL, MOTIF_VERIFICATIONS } from '../../store/reglages.ts';
import { CLE_ALERTE_ACQUITTEE, CLE_EXCEPTION_TRAITEE } from '../../store/traitement.ts';
import { CLE_RECLAMATION_REGLEE } from '../../store/suivi-reclamation.ts';
import { CLE_LITIGE } from '../../store/litiges.ts';
import { ETATS as ETATS_LITIGE_EN_MOTS } from './vocabulaire-litiges.ts';
import { MOTIF_RETOUR_FICHIER } from '../../store/modeles.ts';
import { MODE_PASSAGE, STATUT_ENVOI_MANUEL, TYPE_CAMPAGNE } from './libelles.ts';
import { NOM_MODELE } from './modeles.ts';
import { MOTIFS_JOURNAL_VALEUR, estNomValeur } from '../../core/valeurs.ts';
import { CLE_SEPARATEUR, CLES_MAIL_FUTURLOG } from '../../core/futurlog-mail.ts';
import { CLE_JOURNAL_CHECKLIST, CLE_JOURNAL_MARKETING } from '../../core/marketing-reglages.ts';

export interface LigneJournal { cle: string; avant: string | null; apres: string; motif: string | null }

const mode = (m: string): string => (Object.hasOwn(MODE_PASSAGE, m) ? MODE_PASSAGE[m as keyof typeof MODE_PASSAGE].libelle : m);
const manuel = (s: string): string => (Object.hasOwn(STATUT_ENVOI_MANUEL, s) ? STATUT_ENVOI_MANUEL[s as keyof typeof STATUT_ENVOI_MANUEL].libelle : s);

// Lot L13 : clés de journal d'autres écrans (exception traitée, alerte acquittée, version d'un modèle), jamais affichées en code. Une clé inconnue : null.
const MODELE = /^modele_([A-Z]\d)$/;
// Lot V (H12 a) : historique d'une valeur proposée (store/valeurs.ts), clé `valeur_<nom>` ; la phrase dit le geste, jamais la valeur (infobulle seule).
const VALEUR = /^valeur_([a-z_]{1,60})$/;
const GESTE_VALEUR: Record<(typeof MOTIFS_JOURNAL_VALEUR)[number], string> = {
  proposition: 'proposée par le service', verification: 'confirmée', correction: 'enregistrée', peremption: 'suspendue : la source a changé', retrait: 'retirée',
};
// Relecture des sources publiques des valeurs proposées (interrupteur `valeurs_relecture_active`, administration seule dans les deux sens).
export const LIBELLE_RELECTURE_VALEURS = 'Relecture des sources des valeurs proposées';
// Juge de l'ombre (H12 e, lot J1 : interrupteur `juge_actif`, administration seule dans les deux sens ; vue d'administration seule).
export const LIBELLE_JUGE = 'Juge de l’ombre';
// Relevé des tickets Futurlog au portail MyFuturLog (interrupteur `portail_futurlog_actif`, administration seule dans les deux sens).
export const LIBELLE_PORTAIL_FUTURLOG = 'Lecture des tickets Futurlog sur le portail MyFuturLog';
// Relances des réclamations Futurlog (décision de Brow.X du 2026-11-30) : interrupteur, délai et plafond, administration seule dans les deux sens.
export const LIBELLES_RELANCE_FUTURLOG: Record<string, string> = {
  relance_futurlog_active: 'Relances des réclamations Futurlog',
  delai_relance_futurlog_jours: 'Délai entre deux relances de Futurlog',
  relance_futurlog_max: 'Relances de Futurlog au plus, sans réponse',
};
// Commandes payées non expédiées (COMMANDES-NON-EXPEDIEES-1219) : interrupteur (couper : équipe ; rouvrir : administration) et délai en jours ouvrés (administration).
export const LIBELLES_NON_EXPEDIEES: Record<string, string> = {
  commandes_non_expediees_actives: 'Relevé des commandes non expédiées',
  commandes_non_expediees_jours: 'Délai avant qu’une commande non expédiée soit signalée',
};
// H12 b, lot F : position de chaque action préparée (store/reglages.ts CLES_GESTES), en clair dans le journal et sur les cartes de la page.
// H13 : libellés neutres (la position peut être « automatique ») ; remboursement, plafonds, preuves du premier appel et disjoncteur des actions.
export const LIBELLES_GESTES: Record<string, string> = {
  geste_annulation: 'Annulations par le service',
  geste_adresse: 'Changements d’adresse par le service',
  geste_renvoi: 'Renvois par le service',
  geste_tva: 'Ajouts de numéro de TVA par le service',
  geste_retour: 'Demandes de retour du colis par le service',
  geste_remboursement: 'Remboursements par le service',
};
export const LIBELLES_PLAFONDS: Record<string, string> = {
  gestes_max_par_jour: 'Annulations et changements d’adresse automatiques par jour',
  renvois_max_par_jour: 'Renvois automatiques par jour',
  renvois_valeur_max_jour_centimes: 'Valeur des renvois automatiques par jour',
  renvois_max_par_demandeur_90_jours: 'Renvois automatiques par cliente sur 90 jours',
  remboursement_auto_max_centimes: 'Montant maximal d’un remboursement automatique',
  remboursement_auto_max_jour_centimes: 'Montant des remboursements automatiques par jour',
  reponse_base_auto_max_jour: 'Réponses automatiques tirées de ce que le service sait, par jour',
};
// H13, fin (§4) : plafonds de la réponse tirée de la base, toujours un nombre (absent : 5 et 30, jamais « aucun »).
export const LIBELLES_PLAFONDS_BASE: Record<string, string> = {
  reponse_base_max_par_passage: 'Réponses tirées de ce que le service sait, par tournée',
  reponse_base_max_par_jour: 'Réponses tirées de ce que le service sait, par jour (toutes)',
};
export const LIBELLES_PREUVES: Record<string, string> = {
  preuve_ordercancel_sans_remboursement: 'Preuve : annulation dans Shopify par le service, sans remboursement',
  preuve_ordercreate_jeton: 'Preuve : commande de renvoi créée par le service',
  preuve_refundcreate: 'Preuve : remboursement fait par le service',
  preuve_orderupdate_tva: 'Preuve : numéro de TVA ajouté dans Shopify par le service',
};
export const LIBELLE_DISJONCTEUR_GESTES = 'Arrêt de sûreté des actions automatiques';
export const LIBELLE_RENVOI_APRES_PERTE = 'Renvoi après une perte';
// Lot R10b (`manque_prouve_par_lignes`, core/gestes-positions.ts).
export const LIBELLE_MANQUE_PAR_LIGNES = 'Article manquant prouvé par les lignes de Futurlog';
// Lot V2 (`renvoi_sur_manque_lignes`, core/gestes-positions.ts).
export const LIBELLE_RENVOI_SUR_MANQUE = 'Article manquant prouvé : renvoi sans photo';
// Lot V3a (`constat_lu_futurlog`, core/gestes-positions.ts).
export const LIBELLE_CONSTAT_LU = 'Constat lu dans les réponses de Futurlog';
// Lot V4 (`moteur_envoi`, `brouillons_ouverts`, core/gestes-positions.ts).
export const LIBELLE_MOTEUR_ENVOI = 'Réponse choisie par l’IA : envoi seul';
export const LIBELLE_BROUILLONS_OUVERTS = 'Brouillons de la marque ouverts';
const MOTEUR_ENVOI_JOURNAL: Record<string, string> = { ombre: 'mesure seulement', envoi: 'il répond seul' };
// H13 : périmètre du remboursement par le service (`remboursement_perimetre`, core/gestes-positions.ts).
export const LIBELLE_REMBOURSEMENT_PERIMETRE = 'Fiches remboursées par le service';
const PERIMETRE_JOURNAL: Record<string, string> = { annulations_du_service: 'annulations du service', fiches_a_montant: 'toutes les fiches au montant ferme' };
const PLAFONDS_ARGENT = new Set(['renvois_valeur_max_jour_centimes', 'remboursement_auto_max_centimes', 'remboursement_auto_max_jour_centimes']);
const SUFFIXE_PLAFOND: Record<string, string> = { renvois_max_par_demandeur_90_jours: ' par cliente', reponse_base_auto_max_jour: ' par jour', gestes_max_par_jour: ' par jour', renvois_max_par_jour: ' par jour' };
const centimes = (v: string): string => `${new Intl.NumberFormat('fr-FR').format(Math.floor(Number(v) / 100))},${String(Number(v) % 100).padStart(2, '0')} €`;
const POSITION_ACTION: Record<string, string> = { coupe: 'coupé', confirme: 'à confirmer', auto: 'automatique' };
// Module Marketing (lot M1, core/marketing-reglages.ts) : réglés par l'administration seule.
export const LIBELLES_MARKETING: Record<string, string> = {
  marketing_actif: 'Module Marketing',
  marketing_envoi: 'Envoi des e-mails marketing',
  marketing_quota_jour: 'E-mails marketing par jour',
  marketing_frequence_jours: 'Écart entre deux e-mails marketing à une cliente',
  marketing_contenu_max_jour: 'Appels à l’atelier de contenu par jour',
  marketing_attribution_jours: 'Fenêtre d’attribution des ventes aux campagnes',
};
export function libelleCleJournal(cle: string): string | null {
  if (Object.hasOwn(LIBELLES_GESTES, cle)) return LIBELLES_GESTES[cle]!;
  if (Object.hasOwn(LIBELLES_PLAFONDS, cle)) return LIBELLES_PLAFONDS[cle]!;
  if (Object.hasOwn(LIBELLES_PLAFONDS_BASE, cle)) return LIBELLES_PLAFONDS_BASE[cle]!;
  if (Object.hasOwn(LIBELLES_PREUVES, cle)) return LIBELLES_PREUVES[cle]!;
  if (cle === 'disjoncteur_gestes') return LIBELLE_DISJONCTEUR_GESTES;
  if (cle === 'spam_remonte') return 'E-mails de clientes tombés dans le spam';
  if (cle === 'renvoi_apres_perte') return LIBELLE_RENVOI_APRES_PERTE;
  if (cle === 'manque_prouve_par_lignes') return LIBELLE_MANQUE_PAR_LIGNES;
  if (cle === 'renvoi_sur_manque_lignes') return LIBELLE_RENVOI_SUR_MANQUE;
  if (cle === 'constat_lu_futurlog') return LIBELLE_CONSTAT_LU;
  if (cle === 'moteur_envoi') return LIBELLE_MOTEUR_ENVOI;
  if (cle === 'moteur_levees') return 'Moteur sur les demandes laissées à l’équipe';
  if (cle === 'brouillons_ouverts') return LIBELLE_BROUILLONS_OUVERTS;
  if (cle === 'remboursement_perimetre') return LIBELLE_REMBOURSEMENT_PERIMETRE;
  if (Object.hasOwn(LIBELLES_MARKETING, cle)) return LIBELLES_MARKETING[cle]!;
  if (cle === CLE_JOURNAL_MARKETING) return 'Campagne marketing';
  if (cle === CLE_JOURNAL_CHECKLIST) return 'Checklist du contenu marketing';
  if (Object.hasOwn(LIBELLES_RELANCE_FUTURLOG, cle)) return LIBELLES_RELANCE_FUTURLOG[cle]!;
  if (Object.hasOwn(LIBELLES_NON_EXPEDIEES, cle)) return LIBELLES_NON_EXPEDIEES[cle]!;
  if (Object.hasOwn(LIBELLES_CONNAISSANCE, cle)) return LIBELLES_CONNAISSANCE[cle]!;
  if (Object.hasOwn(LIBELLES_CONVERSATION, cle)) return LIBELLES_CONVERSATION[cle]!;
  if (Object.hasOwn(LIBELLES_RECLAMATION, cle)) return LIBELLES_RECLAMATION[cle]!;
  if (cle === CLE_RECLAMATION_REGLEE) return 'Réclamation réglée par l’équipe';
  if (cle === CLE_EXCEPTION_TRAITEE) return 'Exception';
  if (cle === CLE_LITIGE) return 'Litige Futurlog';
  if (cle === CLE_ALERTE_ACQUITTEE) return 'Alerte';
  const code = MODELE.exec(cle)?.[1];
  const v = VALEUR.exec(cle)?.[1];
  if (v !== undefined && estNomValeur(v)) return `Valeur d’une réponse type · ${v.replace(/_/g, ' ')}`;
  return code === undefined ? null : `Modèle ${code}${Object.hasOwn(NOM_MODELE, code) ? ` · ${NOM_MODELE[code]}` : ''}`;
}

// Empreinte de 64 caractères : les 12 premiers suffisent à l'œil ; un autre texte est rendu tel quel.
const empreinte = (v: string): string => (/^[0-9a-f]{64}$/.test(v) ? v.slice(0, 12) : v);
const destinataires = (v: string): string => (v === 'illisible' ? 'liste illisible' : v === '0' ? 'aucun destinataire' : v === '1' ? '1 destinataire' : /^\d+$/.test(v) ? `${v} destinataires` : v);

// Agent interrogeable (lot IA-7) : libellés des quatre réglages, à reprendre dans LIBELLES de la page Réglages (carte de U7). Le plafond de
// jetons se dit « unités de texte » (« jeton » est un mot interdit pour l'équipe).
export const LIBELLES_AGENT: Record<string, string> = {
  agent_actif: 'Agent : ouvert ou coupé',
  agent_modele: 'Modèle de l’agent',
  agent_questions_jour: 'Questions à l’agent par personne et par jour',
  agent_jetons_jour: 'Volume de texte de l’agent par jour, pour toute l’équipe',
};
// Lot U7 : enquête par dossier (lot IA-2, interrupteur `enquete_active`), réglée par l'administration seule.
export const LIBELLE_ENQUETE = 'Enquête par dossier (agent IA)';
// Lot IA-5 : proposition de réponse en ombre (interrupteur `proposition_active`), réglée par l'administration seule.
export const LIBELLE_PROPOSITION = 'Proposition de réponse (mesure et bouton de l’équipe)';
// Sous-catégorie de « Autre » (interrupteur `sous_categorie_active`), réglée par l'administration seule.
export const LIBELLE_SOUS_CATEGORIE = 'Détail des messages « Autre » (agent IA)';
// Lecture des pièces jointes par l'IA (interrupteur `lecture_pieces_active`, ouverte par défaut) : l'équipe la coupe, l'administration la rouvre.
export const LIBELLE_LECTURE_PIECES = 'Lecture des pièces jointes par l’IA';
// Mesure d'ombre : conversations rejouées par passage (réglage `ombre_fils_par_passage`, store/ombre-fils.ts), réglé par l'administration seule.
export const LIBELLE_OMBRE_FILS = 'Conversations rejouées par passage (mesure d’ombre)';
// Lot 3 : job d'échéance des conversations (interrupteur `echeances_actives`, administration seule) et délai de la relance à la cliente (équipe).
export const LIBELLE_ECHEANCES = 'Échéances des conversations (relance unique, en ombre)';
export const LIBELLE_DELAI_RELANCE = 'Délai avant la relance de la cliente';
// Lot conversation L3 : trois réponses de la conversation à deux positions (coupé par défaut ; automatique : Simon seul, panneau renforcé) et la fin d'une
// attente sans réponse (délai réglable par l'équipe, issue : `equipe` par l'équipe, `clore` par Simon).
export const LIBELLES_CONVERSATION: Record<string, string> = {
  relance_cliente: 'Relance unique de la cliente',
  reponse_reclamation_en_cours: 'Réponse sur une réclamation en cours',
  cloture_sur_remerciement: 'Un « Merci » seul termine la demande',
  cloture_apres_relance_jours_ouvres: 'Fin de l’attente après la relance',
  fin_attente_sans_reponse: 'Quand la cliente ne répond pas',
};
// Réclamations Futurlog : colis livré pendant une réclamation F1 (lot B, `equipe` par l'équipe, `lever` par Simon, panneau) et lecture des e-mails de
// Futurlog (lot A2, administration seule).
export const LIBELLES_RECLAMATION: Record<string, string> = {
  suivi_reclamation_livre: 'Colis livré pendant une réclamation',
  formules_futurlog_recue: 'Phrases d’un accusé de réception de Futurlog',
  formules_futurlog_resolue: 'Phrases d’une réclamation résolue par Futurlog',
  formules_futurlog_erreur_reconnue: 'Phrases « Futurlog reconnaît l’erreur de préparation »',
  formules_futurlog_adresse_modifiee: 'Phrases « Futurlog a modifié l’adresse »',
  futurlog_separateur_historique: 'Fin de la dernière réponse de Futurlog',
};
const DEUX_POSITIONS_JOURNAL: Record<string, string> = { coupe: 'coupé', auto: 'automatique' };
const FIN_ATTENTE_JOURNAL: Record<string, string> = { equipe: 'la demande revient à l’équipe', clore: 'la demande se termine' };
const SUIVI_LIVRE_JOURNAL: Record<string, string> = { equipe: 'la demande revient à l’équipe', lever: 'la réclamation se lève seule' };
const jours = (v: string): string => (/^\d+$/.test(v) ? `${v} jour${v === '1' ? '' : 's'} ouvré${v === '1' ? '' : 's'}` : v);
// Base de connaissance (H12 c, d, f et h, lots K0 et K9) : réglés par l'administration, sauf la position du geste que l'équipe peut couper.
export const LIBELLES_CONNAISSANCE: Record<string, string> = {
  connaissance_fiches_actives: 'Base de connaissance : lecture des fiches produit Shopify',
  connaissance_recherche_active: 'Base de connaissance : recherche sur internet',
  connaissance_recherches_par_execution: 'Questions cherchées sur internet par exécution',
  connaissance_ombre_active: 'Base de connaissance : mesure en ombre des réponses',
  recours_actif: 'Dernier recours de l’IA (essai)',
  recours_envoi: 'Envoi des réponses du dernier recours',
  recours_max_jour: 'Appels du dernier recours par jour',
  recours_motifs: 'Demandes regardées par le dernier recours',
  redaction_ombre_active: 'Réponses rédigées par le service (essai)',
  redaction_envoi: 'Envoi des réponses rédigées par le service',
  redaction_max_jour: 'Réponses rédigées en essai par jour',
  factures_envoi_auto: 'Facture envoyée quand la commande est expédiée',
  redaction_envoi_max_jour: 'Réponses rédigées envoyées seules par jour',
  modeles_appris_actifs: 'Modèles appris proposés au service (essai)',
  modeles_appris_max: 'Modèles appris par sujet',
  suite_active: 'Réponses aux messages suivants (essai)',
  constat_futurlog_actif: 'Lecture des réponses de Futurlog (essai)',
  suite_envoi: 'Envoi des réponses aux messages suivants',
  suite_tours_max: 'Réponses du service par conversation',
  suite_levee_moteur: 'Choix de l’IA sur les messages suivants (essai)',
  suite_levee_redaction: 'Réponses rédigées sur les messages suivants (essai)',
  suite_fusion_active: 'Deux demandes dans un message : une seule réponse (essai)',
  connaissance_boite_active: 'Base de connaissance : réponses passées de l’équipe',
  geste_reponse_base: 'Réponse tirée de ce que le service sait',
};
const POSITION_GESTE: Record<string, string> = { coupe: 'coupée', confirme: 'préparée puis confirmée', auto: 'automatique' };
export const MODELES_AGENT: Record<string, string> = { 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-haiku-5-5': 'Haiku 5.5' };
const nombre = (v: string): string => new Intl.NumberFormat('fr-FR').format(Number(v));

// Valeur d'un réglage en clair.
function valeur(cle: string, v: string): string {
  if (cle === CLE_LITIGE) return Object.hasOwn(ETATS_LITIGE_EN_MOTS, v) ? ETATS_LITIGE_EN_MOTS[v as keyof typeof ETATS_LITIGE_EN_MOTS] : v === 'corrige' ? 'montant ou ticket corrigé' : v;
  if (cle === 'agent_actif') return v === 'oui' ? 'ouvert' : v === 'non' ? 'coupé' : v;
  if (cle === 'agent_modele') return Object.hasOwn(MODELES_AGENT, v) ? MODELES_AGENT[v]! : v;
  if (cle === 'agent_questions_jour') return /^\d+$/.test(v) ? `${v} question${v === '1' ? '' : 's'}` : v;
  if (cle === 'agent_jetons_jour') return /^\d+$/.test(v) ? `${nombre(v)} unités de texte` : v;
  if (cle === 'enquete_active' || cle === 'proposition_active' || cle === 'sous_categorie_active' || cle === 'lecture_pieces_active' || cle === 'reponses_exemples_ia') return v === 'oui' ? 'ouverte' : v === 'non' ? 'coupée' : v;
  if (cle === 'spam_remonte') return v === 'oui' ? 'ouvert' : v === 'non' ? 'coupé' : v;
  if (cle === 'interrupteur_arret') return v === 'oui' ? 'arrêt actif' : v === 'non' ? 'service en marche' : v;
  if (cle === 'envoi_actif' || cle === 'envoi_manuel_actif' || cle === 'alertes_actives') return v === 'oui' ? 'actif' : v === 'non' ? 'coupé' : v;
  if (cle === 'plafond_envois_passage') return /^\d+$/.test(v) ? `${v} envois` : v;
  if (cle === 'valeurs_relecture_active') return v === 'oui' ? 'ouverte' : v === 'non' ? 'coupée' : v;
  if (cle === 'juge_actif' || cle === 'factures_envoi_auto') return v === 'oui' ? 'ouvert' : v === 'non' ? 'coupé' : v;
  if (cle === 'portail_futurlog_actif') return v === 'oui' ? 'ouverte' : v === 'non' ? 'coupée' : v;
  if (cle === 'relance_futurlog_active') return v === 'oui' ? 'ouvertes' : v === 'non' ? 'coupées' : v;
  if (cle === 'delai_relance_futurlog_jours') return /^\d+$/.test(v) ? `${v} jour${v === '1' ? '' : 's'}` : v;
  if (cle === 'commandes_non_expediees_actives') return v === 'oui' ? 'ouvert' : v === 'non' ? 'coupé' : v;
  if (cle === 'commandes_non_expediees_jours') return /^\d+$/.test(v) ? `${v} jour${v === '1' ? '' : 's'} ouvré${v === '1' ? '' : 's'}` : v;
  if (cle === 'relance_futurlog_max') return /^\d+$/.test(v) ? `${v} relance${v === '1' ? '' : 's'}` : v;
  if (cle === 'manque_prouve_par_lignes' || cle === 'renvoi_sur_manque_lignes' || cle === 'constat_lu_futurlog') return v === 'oui' ? 'ouvert' : v === 'non' ? 'coupé' : v;
  if (cle === 'echeances_actives') return v === 'oui' ? 'ouvertes' : v === 'non' ? 'coupées' : v;
  if (cle === 'connaissance_fiches_actives' || cle === 'connaissance_recherche_active' || cle === 'connaissance_ombre_active' || cle === 'connaissance_boite_active') return v === 'oui' ? 'ouverte' : v === 'non' ? 'coupée' : v;
  if (cle === 'connaissance_recherches_par_execution') return /^\d+$/.test(v) ? `${v} question${v === '1' ? '' : 's'}` : v;
  if (cle === 'geste_reponse_base') return Object.hasOwn(POSITION_GESTE, v) ? POSITION_GESTE[v]! : v;
  if (Object.hasOwn(LIBELLES_GESTES, cle)) return Object.hasOwn(POSITION_ACTION, v) ? POSITION_ACTION[v]! : v;
  if (Object.hasOwn(LIBELLES_PLAFONDS_BASE, cle)) return /^\d+$/.test(v) ? `${v}${cle.endsWith('passage') ? ' par tournée' : ' par jour'}` : v;
  if (Object.hasOwn(LIBELLES_PLAFONDS, cle)) return v === 'aucun' ? 'aucun plafond' : v === 'sans_plafond' ? 'sans plafond' : !/^\d+$/.test(v) ? v : PLAFONDS_ARGENT.has(cle) ? centimes(v) : `${v}${SUFFIXE_PLAFOND[cle] ?? ''}`;
  if (Object.hasOwn(LIBELLES_PREUVES, cle)) return v === 'oui' ? 'prouvé' : v === 'non' ? 'non prouvé' : v;
  if (cle === 'moteur_envoi') return MOTEUR_ENVOI_JOURNAL[v] ?? v;
  if (cle === 'recours_actif') return v === 'oui' ? 'ouvert' : v === 'non' ? 'coupé' : v;
  if (cle === 'recours_envoi') return v === 'envoi' ? 'il répond seul' : v === 'ombre' ? 'j’observe' : v;
  if (cle === 'recours_max_jour') return /^\d+$/.test(v) ? `${v} par jour` : v;
  if (cle === 'recours_motifs') return v === '' ? 'toutes' : `${v.split(',').length} motif${v.includes(',') ? 's' : ''}`;
  if (cle === 'redaction_ombre_active') return v === 'oui' ? 'ouverte' : v === 'non' ? 'coupée' : v;
  if (cle === 'redaction_envoi') return v === 'envoi' ? 'il répond seul' : v === 'ombre' ? 'j’observe' : v;
  if (cle === 'redaction_max_jour' || cle === 'redaction_envoi_max_jour') return /^\d+$/.test(v) ? `${v} par jour` : v;
  if (cle === 'modeles_appris_actifs') return v === 'oui' ? 'proposés' : v === 'non' ? 'retirés' : v;
  if (cle === 'modeles_appris_max') return /^\d+$/.test(v) ? `${v} par sujet` : v;
  if (cle === 'constat_futurlog_actif' || cle === 'suite_active' || cle === 'suite_levee_moteur' || cle === 'suite_levee_redaction' || cle === 'suite_fusion_active') return v === 'oui' ? 'ouvert' : v === 'non' ? 'coupé' : v;
  if (cle === 'suite_envoi') return v === 'envoi' ? 'il répond seul' : v === 'ombre' ? 'j’observe' : v;
  if (cle === 'suite_tours_max') return /^\d+$/.test(v) ? `${v} au plus` : v;
  if (cle === 'marketing_actif') return v === 'oui' ? 'ouvert' : v === 'non' ? 'coupé' : v;
  if (cle === 'marketing_envoi') return v === 'envoi' ? 'e-mails réels' : v === 'ombre' ? 'j’observe' : v;
  if (cle === 'marketing_quota_jour') return /^\d+$/.test(v) ? `${v} par jour` : v;
  if (cle === 'marketing_frequence_jours') return /^\d+$/.test(v) ? `${v} jours` : v;
  if (cle === 'brouillons_ouverts') return v === '' ? 'aucun' : v.split(',').join(', '); // codes de modèles, jamais une donnée de cliente
  if (cle === 'moteur_levees') return v === '' ? 'aucune' : `${v.split(',').length} levée${v.includes(',') ? 's' : ''}`;
  if (cle === 'remboursement_perimetre') return PERIMETRE_JOURNAL[v] ?? v;
  if (cle === 'relance_delai_jours_ouvres' || cle === 'cloture_apres_relance_jours_ouvres') return jours(v);
  if (cle === 'relance_cliente' || cle === 'reponse_reclamation_en_cours' || cle === 'cloture_sur_remerciement') return DEUX_POSITIONS_JOURNAL[v] ?? v;
  if (cle === 'fin_attente_sans_reponse') return FIN_ATTENTE_JOURNAL[v] ?? v;
  if (cle === 'suivi_reclamation_livre') return SUIVI_LIVRE_JOURNAL[v] ?? v;
  // Lot A2 : le journal ne porte que le nombre de phrases (store/reglages.ts phrasesEnJournal), jamais le texte.
  if (CLES_MAIL_FUTURLOG.includes(cle) && /^\d+$/.test(v)) {
    if (cle === CLE_SEPARATEUR) return v === '0' ? 'aucune' : 'posée';
    return v === '0' ? 'aucune phrase' : `${v} phrase${v === '1' ? '' : 's'}`;
  }
  if (cle === 'ombre_fils_par_passage') return /^\d+$/.test(v) ? `${v} conversation${v === '1' ? '' : 's'}` : v;
  if (cle === 'alertes_destinataires') return destinataires(v); // le journal ne porte que le nombre, jamais une adresse
  if (cle.startsWith('mode_')) return `mode ${mode(v)}`;
  if (cle.startsWith('disjoncteur_')) return v === 'ouvert' ? 'ouvert' : v === 'ferme' ? 'fermé' : v;
  return v;
}

// Issue d'un appel à GitHub (lancement, relance, campagne) ou motif d'un changement.
function issue(motif: string | null): string | null {
  if (motif === null || motif === '') return null;
  if (motif === MOTIF_VERIFICATIONS) return 'vérifications §8.4 déclarées';
  // H13 : panneau « Ce qui partira seul » coché (store/reglages.ts motifPanneau), avec les chiffres de mesure affichés s'il y en avait.
  if (motif === 'panneau') return 'panneau confirmé';
  if (motif === 'panneau;aucune_mesure') return 'panneau confirmé, aucune mesure affichée';
  const mesure = /^panneau;mesure:(\d+)\/(\d+)\/(\d+)$/.exec(motif);
  if (mesure !== null) return `panneau confirmé, mesure : ${mesure[1]} jugées, ${mesure[2]} accords, ${mesure[3]} désaccord${mesure[3] === '0' || mesure[3] === '1' ? '' : 's'} grave${mesure[3] === '0' || mesure[3] === '1' ? '' : 's'}`;
  if (motif === 'demande') return 'issue non notée';
  // Premier clic vaut preuve (store/reglages.ts MOTIF_PREMIER_CLIC) : preuve posée par le premier appel du service, réussi et relu conforme.
  if (motif === 'premier_clic') return 'premier appel du service réussi et relu conforme, au clic';
  if (motif === MOTIF_RETOUR_FICHIER) return 'retour au fichier du dépôt';
  const version = /^retour_version_(\d+)$/.exec(motif)?.[1];
  if (version !== undefined) return `retour à une version antérieure (n° ${version})`;
  const decision = /^decision (\d+)$/.exec(motif)?.[1];
  if (decision !== undefined) return `décision n° ${decision}`;
  const alerte = /^alerte (\d+)$/.exec(motif)?.[1];
  if (alerte !== undefined) return `alerte n° ${alerte}`;
  if (motif === 'accepte') return 'accepté par GitHub';
  if (motif === 'ambigu') return 'issue incertaine';
  if (motif.startsWith('refus_')) return `refusé par GitHub (${motif.slice('refus_'.length).replace(/_/g, ' ')})`;
  return motif;
}

export function phraseJournal(l: LigneJournal): { changement: string; motif: string | null; codes: string } {
  const codes = [`avant : ${l.avant ?? 'absent'}`, `après : ${l.apres}`, l.motif && `motif : ${l.motif}`].filter(Boolean).join(' · ');
  if (l.cle === CLE_LANCEMENT) {
    const changement = l.avant === 'envoi_manuel' && l.apres === 'manuels' ? 'Passage des messages de l\'équipe'
      : l.apres === 'ombre_historique' ? 'Apprentissage lancé depuis l\'historique' : `Passage en ${valeur('mode_', l.apres)}`;
    return { changement, motif: issue(l.motif), codes };
  }
  if (l.cle === CLE_RELANCE_FIL) return { changement: `Fil ${(l.avant ?? '').slice(0, 8)} redécidé`, motif: issue(l.motif), codes };
  if (l.cle === CLE_LEVEE_MANUEL) {
    const n = /^ligne (\d+)$/.exec(l.motif ?? '')?.[1];
    return { changement: `Message de l'équipe${n ? ` n° ${n}` : ''} : ${manuel(l.avant ?? '')} → ${manuel(l.apres)}`, motif: 'vérifié dans Gmail, non parti', codes };
  }
  // Lot L15 : prise de main et retour au service d'un fil (empreinte du fil dans le motif, jamais un texte client).
  if (l.cle === CLE_MAIN_PRISE || l.cle === CLE_MAIN_RENDUE) {
    const fil = /^fil ([0-9a-f]{8})/.exec(l.motif ?? '')?.[1];
    return { changement: `Fil ${fil ?? ''} : ${l.cle === CLE_MAIN_PRISE ? 'l\'équipe prend la main' : 'rendu au service'}`.replace('  ', ' '), motif: null, codes };
  }
  if (l.cle === CLE_CAMPAGNE_JOURNAL) {
    const [id, n] = l.apres.split(':');
    const cibles = n === undefined ? '' : `, ${n} cible${n === '1' ? '' : 's'}`;
    const changement = l.avant === 'reprise' ? `Campagne n° ${id} reprise${cibles} sans issue`
      : `Campagne n° ${id} : ${Object.hasOwn(TYPE_CAMPAGNE, l.avant ?? '') ? TYPE_CAMPAGNE[l.avant as keyof typeof TYPE_CAMPAGNE].toLowerCase() : l.avant}${cibles}`;
    return { changement, motif: issue(l.motif), codes };
  }
  // Module Marketing (store/marketing.ts) : planification (après = `<id>:<destinataires>`) ou arrêt (après = `<id>:arretee`) d'une campagne.
  if (l.cle === CLE_JOURNAL_MARKETING) {
    const [id, n] = l.apres.split(':');
    const changement = n === 'arretee' ? `Campagne marketing n° ${id} arrêtée`
      : `Campagne marketing n° ${id} planifiée, ${n} destinataire${n === '1' ? '' : 's'}`;
    return { changement, motif: null, codes };
  }
  // Atelier de contenu (lot M2, store/marketing-contenu.ts) : nouvelle version de la checklist (avant et après = numéros de version, motif = nombre d'exigences).
  if (l.cle === CLE_JOURNAL_CHECKLIST) {
    return { changement: `Checklist du contenu : version ${l.avant ?? '0'} → ${l.apres}`, motif: l.motif, codes };
  }
  // Revue de l'intégration (constat 21) : un ticket réglé par l'équipe (store/suivi-reclamation.ts, motif `ticket <id>`), en clair.
  if (l.cle === CLE_RECLAMATION_REGLEE) {
    const n = /^ticket (\d+)$/.exec(l.motif ?? '')?.[1];
    return { changement: `réclamation${n ? ` n° ${n}` : ''} : ${l.apres === 'leve' ? 'levée' : l.apres}`, motif: null, codes };
  }
  if (l.cle === CLE_LITIGE && l.avant === null) return { changement: `noté : ${valeur(l.cle, l.apres)}`, motif: l.motif, codes };
  if (l.cle === CLE_EXCEPTION_TRAITEE) {
    return { changement: l.apres === 'traitee' ? 'marquée traitée' : l.apres === 'a_traiter' ? 'rouverte : à traiter' : `${l.avant ?? ''} → ${l.apres}`, motif: issue(l.motif), codes };
  }
  if (l.cle === CLE_ALERTE_ACQUITTEE) {
    return { changement: l.apres === 'acquittee' ? 'acquittée' : `${l.avant ?? ''} → ${l.apres}`, motif: issue(l.motif), codes };
  }
  if (VALEUR.test(l.cle) && l.motif !== null && Object.hasOwn(GESTE_VALEUR, l.motif)) {
    return { changement: GESTE_VALEUR[l.motif as keyof typeof GESTE_VALEUR], motif: null, codes };
  }
  if (MODELE.test(l.cle)) {
    return { changement: `version ${l.avant === null ? 'du fichier' : empreinte(l.avant)} → ${empreinte(l.apres)}`, motif: issue(l.motif), codes };
  }
  const avant = l.avant === null ? (l.cle === 'alertes_destinataires' ? 'aucun destinataire' : 'par défaut') : valeur(l.cle, l.avant);
  return { changement: `${avant} → ${valeur(l.cle, l.apres)}`, motif: issue(l.motif), codes };
}

// Lot L13 : erreur d'un passage (`passages.erreur`, code court de store/db.ts erreurCourte) en clair ; le code reste en infobulle chez l'appelant.
// `Nom:code` (erreur de connecteur) se lit par son code, un nom de classe seul est une erreur technique.
const ERREUR_PASSAGE: Record<string, string> = {
  exception_non_ecrite: 'exception non écrite',
  lecture_partielle: 'lecture partielle (curseur inchangé)',
  argument_invalide: 'requête refusée par la source',
  erreur: 'erreur technique',
  Error: 'erreur technique',
};
export function libelleErreurPassage(code: string): string {
  const nom = code.includes(':') ? code.slice(code.indexOf(':') + 1) : code;
  if (Object.hasOwn(ERREUR_PASSAGE, nom)) return ERREUR_PASSAGE[nom]!;
  return code.includes(':') || /^[A-Z][A-Za-z]+$/.test(code) ? 'erreur technique' : code.replace(/_/g, ' ');
}

// Rangée « Vos envois depuis l'application » : son état se dérive de la même phrase que le service, avec envoi_manuel_actif.
// En pause, vos réponses ne partent pas, même envois ouverts ; illisible (service ou réglage) : aucun état supposé, sauf « coupés » lu.
export type EtatEnvois = 'ouverts' | 'coupes' | 'pause' | 'illisible';
export function etatEnvois(p: { cas: 'illisible' | 'pause' | 'marche' }, manuel: string | null): EtatEnvois {
  if (p.cas === 'pause') return 'pause';
  if (manuel === 'non') return 'coupes';
  if (p.cas === 'illisible' || manuel !== 'oui') return 'illisible';
  return 'ouverts';
}

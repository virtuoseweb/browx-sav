// Actions du service (H12 b, H13) : clés de réglage, positions, défauts, plafonds, preuves du premier appel et disjoncteur des actions automatiques,
// SANS IMPORT, pour que store/reglages.ts (lu par l'application) ne charge ni le routeur ni les lexiques. Conception `h12/h13-fonctionnel.md` §3 et
// « Corrections après critique » ; règles pures dans core/gestes.ts et core/remboursement.ts.
// H13 (Simon, 2026-11-20) : plus aucune fermeture en dur ; chaque action est décidée par son réglage, visible et journalisé. Une valeur illisible lève
// toujours (elle arrête l'action, jamais ne l'ouvre). Positions : contrat partagé avec store/connaissance-reglages.ts (égalité vérifiée par
// core/gestes.test.ts) : `coupe`, `confirme` (préparé puis confirmé par une personne), `auto`.
// `tva` (FACTURE-1201, décision n° 20 de Simon, 2026-12-01) : ajout du n° de TVA écrit par la cliente à la commande (attribut `vat_number`, orderUpdate).
// `retour` (F9-TICKET-RETOUR-1202, décision 28 de Simon, 2026-12-02) : demande de retour du colis à Futurlog (ticket F9) pour une annulation trop tardive ;
// T180 part après le ticket créé ; le remboursement reste le geste de l'équipe au retour du colis.
export const TYPES_GESTE = ['annulation', 'adresse', 'renvoi', 'tva', 'retour'] as const;
export type TypeGeste = (typeof TYPES_GESTE)[number];

export const CLES_GESTES: Readonly<Record<TypeGeste, string>> = {
  annulation: 'geste_annulation',
  adresse: 'geste_adresse',
  renvoi: 'geste_renvoi',
  tva: 'geste_tva',
  retour: 'geste_retour',
};
export const CLES_GESTES_LISTE: readonly string[] = TYPES_GESTE.map((t) => CLES_GESTES[t]);
// Remboursement (H13) : sa propre position ; réponse tirée de la base (H12 f) : clé de store/connaissance-reglages.ts, recopiée ici (égalité testée).
export const CLE_GESTE_REMBOURSEMENT = 'geste_remboursement';
export const CLE_GESTE_REPONSE_BASE = 'geste_reponse_base';
// Toutes les clés à trois positions, dans l'ordre de la page.
export const CLES_POSITION: readonly string[] = [...CLES_GESTES_LISTE, CLE_GESTE_REMBOURSEMENT, CLE_GESTE_REPONSE_BASE];

export const POSITIONS_GESTE = ['coupe', 'confirme', 'auto'] as const;
export type PositionGeste = (typeof POSITIONS_GESTE)[number];

// Défaut d'une clé ABSENTE (décision H13) : annulation = préparée puis confirmée ; remboursement = validation par une personne (comportement d'avant
// H13) ; tout le reste coupé. Écrit une seule fois ici, lu par le magasin, l'exécuteur et la page (qui dit « position par défaut »).
export const DEFAUTS_POSITION: Readonly<Record<string, PositionGeste>> = {
  geste_annulation: 'confirme', geste_adresse: 'coupe', geste_renvoi: 'coupe', geste_tva: 'confirme', geste_retour: 'confirme', geste_remboursement: 'confirme', geste_reponse_base: 'coupe',
};
export function positionDeValeur(cle: string, brute: string | null): PositionGeste {
  const defaut = DEFAUTS_POSITION[cle];
  if (defaut === undefined) throw new Error('geste : clé de position inconnue');
  if (brute === null) return defaut;
  if ((POSITIONS_GESTE as readonly string[]).includes(brute)) return brute as PositionGeste;
  throw new Error('geste : position inconnue');
}

// Réponses de la conversation (lot L3 de h12/auto-conversation.md, H13) : trois réglages à DEUX positions, `coupe` ou `auto`, jamais « à confirmer » (la
// sortie est une fiche qu'une personne juge, ou une réponse dont le texte est un modèle de Brow.X). Absent = `coupe`, valeur inconnue : lève (arrêt).
// `auto` est réservé à l'administration, avec le panneau renforcé et le journal (ecritureProtegee) ; `coupe` est permis à toute l'équipe.
// `relance_cliente` : relance unique T24 ou T27 de la cliente ; `reponse_reclamation_en_cours` : T66 au lieu de l'exception ;
// `cloture_sur_remerciement` : « merci » seul, conversation au repos, aucune action.
export const CLE_RELANCE_CLIENTE = 'relance_cliente';
export const CLE_REPONSE_RECLAMATION = 'reponse_reclamation_en_cours';
export const CLE_CLOTURE_FORMULE = 'cloture_sur_remerciement';
export const CLES_DEUX_POSITIONS: readonly string[] = [CLE_RELANCE_CLIENTE, CLE_REPONSE_RECLAMATION, CLE_CLOTURE_FORMULE];
export const POSITIONS_DEUX = ['coupe', 'auto'] as const;
export type PositionDeux = (typeof POSITIONS_DEUX)[number];
export function deuxPositionsDeValeur(cle: string, brute: string | null): PositionDeux {
  if (!CLES_DEUX_POSITIONS.includes(cle)) throw new Error('deux positions : clé inconnue');
  if (brute === null) return 'coupe';
  if ((POSITIONS_DEUX as readonly string[]).includes(brute)) return brute as PositionDeux;
  throw new Error('deux positions : valeur inconnue');
}

// H13, fin : plus aucune position automatique refusée par le code. Chaque action que l'administration met en automatique a son exécuteur
// (jobs/actions.ts : annulation, adresse, renvoi, remboursement, réponse tirée de la base) ; ce qui la retient encore est un réglage visible.

// Preuves du premier appel réel (S-6) : réglages d'ADMINISTRATION, absents = non acquis. Simon les pose dans /reglages, ou le premier appel du service
// décidé par un clic, réussi et relu conforme, les pose (premier clic vaut preuve, Simon 2026-11-23 : store/reglages.ts poserPreuveDuPremierClic, jamais
// par-dessus un « non ») ; jamais un test sur une vraie base, ni un script, ni une migration (store/db.ts requeteEcrireParametre les refuse).
// Absente et sans clic, l'étape Shopify correspondante est faite par une personne sur la fiche ; posée, le service la fait aussi en automatique.
export const CLES_PREUVES = {
  ordercancel: 'preuve_ordercancel_sans_remboursement',
  ordercreate: 'preuve_ordercreate_jeton',
  refundcreate: 'preuve_refundcreate',
  orderupdate: 'preuve_orderupdate_tva',
} as const;
export type PreuvePremierAppel = keyof typeof CLES_PREUVES;
export type Preuves = Readonly<Record<PreuvePremierAppel, boolean>>;
export const CLES_PREUVES_LISTE: readonly string[] = Object.values(CLES_PREUVES);
export const AUCUNE_PREUVE: Preuves = { ordercancel: false, ordercreate: false, refundcreate: false, orderupdate: false };
// `oui` = acquise ; absente ou `non` (retirée par l'administration) = non acquise ; toute autre valeur lève.
export function preuveDeValeur(brute: string | null): boolean {
  if (brute === null || brute === 'non') return false;
  if (brute === 'oui') return true;
  throw new Error('preuve : valeur inconnue');
}

// Plafonds de la réponse tirée de la base (H13, fin, §4) : réglages visibles de /reglages, lus par le passage (core/connaissance-reponse.ts), l'ombre et
// l'application. Absents = ces DÉFAUTS (jamais « rien » ni l'infini : l'IA ne fait que rédiger, elle n'écrit rien dehors) ; illisibles : lèvent. Le
// sens diffère de PLAFONDS ci-dessous, où absent veut dire « rien d'automatique » : jamais plafondActionDeValeur pour eux.
// PLAFONDS-LEVES (2026-11-24, anciens : 5 par passage, 30 par jour, bornes 20 et 100) : jusqu'à la livraison du système.
export const DEFAUT_BASE_PAR_PASSAGE = 500;
export const DEFAUT_BASE_PAR_JOUR = 5000;
export const PLAFONDS_BASE: Readonly<Record<string, { min: number; max: number; defaut: number }>> = {
  reponse_base_max_par_passage: { min: 1, max: 1000, defaut: DEFAUT_BASE_PAR_PASSAGE },
  reponse_base_max_par_jour: { min: 1, max: 10000, defaut: DEFAUT_BASE_PAR_JOUR },
};
export const CLES_PLAFONDS_BASE: readonly string[] = Object.keys(PLAFONDS_BASE);
export function plafondBaseDeValeur(cle: string, brute: string | null): number {
  const b = PLAFONDS_BASE[cle];
  if (b === undefined) throw new Error('plafond de la base : clé inconnue');
  if (brute === null) return b.defaut;
  if (!/^[1-9]\d{0,4}$/.test(brute)) throw new Error('plafond de la base : valeur inconnue'); // 5 chiffres (PLAFONDS-LEVES, bornes 1000 et 10000)
  const n = Number(brute);
  if (n < b.min || n > b.max) throw new Error('plafond de la base : hors bornes');
  return n;
}

// Plafonds d'argent et de nombre (H13, §3.1) : réglages d'administration, absents = aucun plafond = RIEN d'automatique (jamais l'infini). Bornes
// inclusives ; centimes pour l'argent.
export const PLAFONDS: Readonly<Record<string, { min: number; max: number }>> = {
  gestes_max_par_jour: { min: 1, max: 50 },
  renvois_max_par_jour: { min: 1, max: 50 },
  renvois_valeur_max_jour_centimes: { min: 1, max: 100_000 },
  renvois_max_par_demandeur_90_jours: { min: 1, max: 10 },
  remboursement_auto_max_centimes: { min: 1, max: 100_000 },
  remboursement_auto_max_jour_centimes: { min: 1, max: 100_000 },
  reponse_base_auto_max_jour: { min: 1, max: 100 }, // propre à l'automatique (absent = rien seul) ; effectif : min(ce plafond, reponse_base_max_par_jour)
};
export const CLES_PLAFONDS: readonly string[] = Object.keys(PLAFONDS);
export function plafondActionDeValeur(cle: string, brute: string | null): number | null {
  const b = PLAFONDS[cle];
  if (b === undefined) throw new Error('plafond : clé inconnue');
  if (brute === null || brute === 'aucun') return null; // absent ou retiré par l'administration : aucun plafond = rien d'automatique
  if (!/^[1-9]\d{0,5}$/.test(brute)) throw new Error('plafond : valeur inconnue');
  const n = Number(brute);
  if (n < b.min || n > b.max) throw new Error('plafond : hors bornes');
  return n;
}

// « Sans plafond » (décision de Simon du 2026-12-01, points 15 et 23 : remboursement d'une commande pas encore colisée, aucun plafond) : valeur EXPLICITE,
// acceptée seulement par les deux plafonds du remboursement automatique. Vide (absent) ou `aucun` reste « rien d'automatique » (plafond_vide) ; un nombre
// garde son comportement. Jamais posée par le code (ni défaut, ni migration, ni semis) : l'administration la pose, avec le panneau et le journal.
export const SANS_PLAFOND = 'sans_plafond' as const;
export type PlafondRemboursement = number | null | typeof SANS_PLAFOND;
export const CLES_PLAFONDS_REMBOURSEMENT: readonly string[] = ['remboursement_auto_max_centimes', 'remboursement_auto_max_jour_centimes'];
export function plafondRemboursementDeValeur(cle: string, brute: string | null): PlafondRemboursement {
  if (!CLES_PLAFONDS_REMBOURSEMENT.includes(cle)) throw new Error('plafond du remboursement : clé inconnue');
  return brute === SANS_PLAFOND ? SANS_PLAFOND : plafondActionDeValeur(cle, brute);
}

// Disjoncteur des actions automatiques (correction 10) : `ouvert` arrête tout ce qui part seul (annulation, adresse, renvoi, remboursement) ; absent
// ou `ferme` = fermé. Réglé comme les disjoncteurs des flux : l'ouvrir est permis à toute l'équipe, le refermer est réservé à l'administration avec la
// case de vérification.
export const CLE_DISJONCTEUR_GESTES = 'disjoncteur_gestes';
export function disjoncteurGestesOuvert(brute: string | null): boolean {
  if (brute === null || brute === 'ferme') return false;
  if (brute === 'ouvert') return true;
  throw new Error('disjoncteur_gestes : valeur inconnue');
}

// Réexpédition après une perte confirmée par Futurlog (H13, fin, §5.2) : réglage d'argent, administration seule dans les deux sens, panneau, journal.
// `oui` = réglé (le bouton « Futurlog confirme la perte : préparer la réexpédition » prépare un renvoi) ; absent ou `non` = non réglé ; autre : lève.
export const CLE_RENVOI_APRES_PERTE = 'renvoi_apres_perte';
export function renvoiApresPerteDeValeur(brute: string | null): boolean {
  if (brute === null || brute === 'non') return false;
  if (brute === 'oui') return true;
  throw new Error('renvoi_apres_perte : valeur inconnue');
}

// Manque prouvé par les lignes (lot R10b, décision D-R10b, question 19 ouverte) : `oui` = une ligne commandée absente des colis de Futurlog vaut erreur de
// préparation (le veto R10 sur l'article reçu tombe, T4 peut partir). Réglage d'argent : administration seule dans les deux sens, panneau, journal.
// Absent ou `non` : fermé (un reliquat légitime donne le même écart tant que la question 19 n'est pas tranchée) ; autre valeur : lève.
export const CLE_MANQUE_PAR_LIGNES = 'manque_prouve_par_lignes';
export function manqueParLignesDeValeur(brute: string | null): boolean {
  if (brute === null || brute === 'non') return false;
  if (brute === 'oui') return true;
  throw new Error('manque_prouve_par_lignes : valeur inconnue');
}

// Renvoi sur manque prouvé (lot V2, décision D-V2) : `oui` = un manque pur prouvé par les lignes (réglage `manque_prouve_par_lignes` ouvert), livré dans l'Union au
// plus 2 jours ouvrés avant le message, voie 1, conduit au renvoi par le service puis à T64, sans photo ni T4. Réglage d'argent : administration seule dans les
// deux sens, panneau, journal. Sans effet tant que `geste_renvoi` est coupé (le routeur ne le lit alors pas ouvert, jobs/passage.ts) ; les trois plafonds du
// renvoi, vides par défaut, retiennent l'appel. Absent ou `non` : fermé (T4 comme avant) ; autre valeur : lève.
export const CLE_RENVOI_SUR_MANQUE = 'renvoi_sur_manque_lignes';
export function renvoiSurManqueDeValeur(brute: string | null): boolean {
  if (brute === null || brute === 'non') return false;
  if (brute === 'oui') return true;
  throw new Error('renvoi_sur_manque_lignes : valeur inconnue');
}

// Constat lu de Futurlog (lot V3a, décision D-V3a) : `oui` = quand Futurlog écrit, dans le dernier commentaire d'un e-mail de son outil de tickets (avant le séparateur de
// l'historique, core/futurlog-mail.ts), une phrase relevée par l'administration (« Futurlog reconnaît l'erreur », « adresse modifiée »), le service fait le constat à la
// place d'une personne : renvoi préparé (ticket F2), ou réponse après le changement d'adresse (ticket F7). Réglage d'argent : administration seule dans les deux sens,
// panneau, journal. Sans effet tant que les phrases ou le séparateur sont vides, ou que `mode_cron` vaut `ombre` (store/constats-lus.ts constatLuOuvert). Absent
// ou `non` : fermé (le mail va à l'équipe, exception `mail_futurlog_a_lire`) ; autre valeur : lève, le lecteur la traite alors comme fermée.
export const CLE_CONSTAT_LU_FUTURLOG = 'constat_lu_futurlog';
export function constatLuDeValeur(brute: string | null): boolean {
  if (brute === null || brute === 'non') return false;
  if (brute === 'oui') return true;
  throw new Error('constat_lu_futurlog : valeur inconnue');
}

// Choix du moteur de conversation, en position réglée (lot V4, décision D-V4) : `ombre` (absent : défaut) = le moteur ne fait que mesurer, jamais un envoi ; `envoi` =
// le choix de l'IA parmi les modèles dont le texte est validé part seul, sous les portes d'un envoi (mode du sujet, envoi_actif, disjoncteurs, plafonds, fenêtre).
// Sans effet si `moteur_actif` vaut `non`. Passer à `envoi` demande l'administration et le panneau (ecritureProtegee) ; revenir à `ombre` est un arrêt
// permis à toute l'équipe. Une autre valeur lève.
export const CLE_MOTEUR_ENVOI = 'moteur_envoi';
// Voie C : copie de core/redaction-reglages.ts CLE_REDACTION_ENVOI (ce module reste sans import ; égalité testée dans core/redaction-reglages.test.ts).
export const CLE_REDACTION_ENVOI = 'redaction_envoi';
// Module Marketing : copie de core/marketing-reglages.ts CLE_MARKETING_ENVOI (sans import ; égalité testée dans core/marketing.test.ts).
export const CLE_MARKETING_ENVOI = 'marketing_envoi';
// Lot suites : copie de core/suite.ts CLE_SUITE_ENVOI (égalité testée dans core/suite.test.ts).
export const CLE_SUITE_ENVOI = 'suite_envoi';
// Recours : copie de core/recours-reglages.ts CLE_RECOURS_ENVOI (égalité testée dans core/recours.test.ts).
export const CLE_RECOURS_ENVOI = 'recours_envoi';
export const POSITIONS_MOTEUR_ENVOI = ['ombre', 'envoi'] as const;
export type PositionMoteurEnvoi = (typeof POSITIONS_MOTEUR_ENVOI)[number];
export function moteurEnvoiDeValeur(brute: string | null): PositionMoteurEnvoi {
  if (brute === null) return 'ombre';
  if ((POSITIONS_MOTEUR_ENVOI as readonly string[]).includes(brute)) return brute as PositionMoteurEnvoi;
  throw new Error('moteur_envoi : valeur inconnue');
}

// Brouillons de Brow.X ouverts (lot V4, core/route/types.ts BROUILLONS_BROWX) : codes de T19 à T22 séparés par une virgule, forme canonique (ordre croissant, sans
// doublon, sans espace). Absent (défaut, Simon, 2026-11-22) : tous ouverts ; vide : tous fermés. Ajouter un code demande l'administration et le panneau ; en retirer un est un arrêt permis à
// toute l'équipe (sensDuChangement, store/reglages.ts, juge d'après la valeur d'avant). Un code inconnu ou une autre forme lève.
export const CLE_BROUILLONS_OUVERTS = 'brouillons_ouverts';
// Recopie de core/route/types.ts BROUILLONS_BROWX (ce fichier n'importe rien) ; égalité testée (core/gestes.test.ts).
export const CODES_BROUILLONS: readonly string[] = ['T19', 'T20', 'T21', 'T22'];
export function brouillonsOuvertsDeValeur(brute: string | null): string[] {
  // Simon, 2026-11-22 (« les flux traitent vraiment ») : clé absente = T19 à T22 ouverts ; valeur vide = tous fermés (arrêt de l'équipe).
  if (brute === null) return [...CODES_BROUILLONS];
  if (brute === '') return [];
  const codes = brute.split(',');
  const canonique = [...new Set(codes)].sort();
  if (canonique.join(',') !== brute || !canonique.every((c) => CODES_BROUILLONS.includes(c))) throw new Error('brouillons_ouverts : valeur inconnue');
  return canonique;
}

// Périmètre du remboursement par le service (H13, décision de Simon : « toute condition restante doit être un réglage visible ») : réglage d'argent,
// administration seule dans les deux sens, panneau, journal. `annulations_du_service` (absent : défaut, comportement d'avant) : seules les fiches nées
// d'une annulation faite par le service ; `fiches_a_montant` : toute fiche dont la règle donne un montant ferme (core/remboursement.ts
// ficheDansLePerimetre, REGLES_EXECUTABLES) ; autre valeur : lève (l'exécuteur la lit alors comme le défaut).
export const CLE_REMBOURSEMENT_PERIMETRE = 'remboursement_perimetre';
export const PERIMETRES_REMBOURSEMENT = ['annulations_du_service', 'fiches_a_montant'] as const;
export type PerimetreRemboursement = (typeof PERIMETRES_REMBOURSEMENT)[number];
export function perimetreRemboursementDeValeur(brute: string | null): PerimetreRemboursement {
  if (brute === null) return 'annulations_du_service';
  if ((PERIMETRES_REMBOURSEMENT as readonly string[]).includes(brute)) return brute as PerimetreRemboursement;
  throw new Error('remboursement_perimetre : valeur inconnue');
}

// Colis livré pendant une réclamation (lot B, h12/auto-futurlog.md D-F2 a, §3) : un F1 `cree` dont le colis est relu à 90 après le ticket, T2 parti,
// aucune réponse de Futurlog à lire. `equipe` (absent : défaut) : une exception, l'équipe décide ; `lever` : le service lève seul la réclamation, sans
// e-mail (D-F4), et la demande se ferme trente jours plus tard. `lever` est réservé à l'administration, avec le panneau (ecritureProtegee) ; revenir à
// `equipe` est permis à tout membre (arrêt). Toute autre valeur lève : le lecteur la traite alors comme `equipe`, jamais comme `lever`.
export const CLE_SUIVI_LIVRE = 'suivi_reclamation_livre';
export const POSITIONS_SUIVI_LIVRE = ['equipe', 'lever'] as const;
export type PositionSuiviLivre = (typeof POSITIONS_SUIVI_LIVRE)[number];
export function suiviLivreDeValeur(brute: string | null): PositionSuiviLivre {
  if (brute === null) return 'equipe';
  if ((POSITIONS_SUIVI_LIVRE as readonly string[]).includes(brute)) return brute as PositionSuiviLivre;
  throw new Error('suivi_reclamation_livre : valeur inconnue');
}

// Écriture protégée (correction 9) : preuves, plafonds, et position automatique de toute clé de position. Seul changerReglage (store/reglages.ts) les
// écrit : administration, panneau renforcé coché, journal dans la même transaction. store/db.ts requeteEcrireParametre les refuse.
export function ecritureProtegee(cle: string, valeur: string): boolean {
  return CLES_PREUVES_LISTE.includes(cle) || CLES_PLAFONDS.includes(cle) || cle === CLE_RENVOI_APRES_PERTE || cle === CLE_REMBOURSEMENT_PERIMETRE
    || cle === CLE_MANQUE_PAR_LIGNES || cle === CLE_RENVOI_SUR_MANQUE || cle === CLE_CONSTAT_LU_FUTURLOG
    || (cle === CLE_MOTEUR_ENVOI && valeur === 'envoi')
    || (cle === CLE_REDACTION_ENVOI && valeur === 'envoi') // voie C : réservé à Simon, panneau (core/redaction-reglages.ts)
    || (cle === CLE_RECOURS_ENVOI && valeur === 'envoi') // recours en dernier ressort : administration, panneau, sans effet dans le lot 1
    || (cle === CLE_SUITE_ENVOI && valeur === 'envoi') // lot suites : les suites répondent seules, administration, panneau (core/suite.ts)
    || (cle === CLE_BROUILLONS_OUVERTS && valeur !== '') // retirer un code reste un arrêt : changerReglage le juge d'après l'avant (store/reglages.ts)
    || ((CLES_POSITION.includes(cle) || CLES_DEUX_POSITIONS.includes(cle)) && valeur === 'auto')
    || (cle === CLE_SUIVI_LIVRE && valeur === 'lever')
    || (cle === CLE_MARKETING_ENVOI && valeur === 'envoi'); // module Marketing : e-mails marketing réels, administration, panneau (core/marketing-reglages.ts)
}

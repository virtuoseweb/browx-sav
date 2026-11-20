// Actions du service (H12 b, H13) : clés de réglage, positions, défauts, plafonds, preuves du premier appel et disjoncteur des actions automatiques,
// SANS IMPORT, pour que store/reglages.ts (lu par l'application) ne charge ni le routeur ni les lexiques. Conception `h12/h13-fonctionnel.md` §3 et
// « Corrections après critique » ; règles pures dans core/gestes.ts et core/remboursement.ts.
// H13 (Simon, 2026-11-20) : plus aucune fermeture en dur ; chaque action est décidée par son réglage, visible et journalisé. Une valeur illisible lève
// toujours (elle arrête l'action, jamais ne l'ouvre). Positions : contrat partagé avec store/connaissance-reglages.ts (égalité vérifiée par
// core/gestes.test.ts) : `coupe`, `confirme` (préparé puis confirmé par une personne), `auto`.
export const TYPES_GESTE = ['annulation', 'adresse', 'renvoi'] as const;
export type TypeGeste = (typeof TYPES_GESTE)[number];

export const CLES_GESTES: Readonly<Record<TypeGeste, string>> = {
  annulation: 'geste_annulation',
  adresse: 'geste_adresse',
  renvoi: 'geste_renvoi',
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
  geste_annulation: 'confirme', geste_adresse: 'coupe', geste_renvoi: 'coupe', geste_remboursement: 'confirme', geste_reponse_base: 'coupe',
};
export function positionDeValeur(cle: string, brute: string | null): PositionGeste {
  const defaut = DEFAUTS_POSITION[cle];
  if (defaut === undefined) throw new Error('geste : clé de position inconnue');
  if (brute === null) return defaut;
  if ((POSITIONS_GESTE as readonly string[]).includes(brute)) return brute as PositionGeste;
  throw new Error('geste : position inconnue');
}

// Position automatique NON DISPONIBLE (revue de H13) : l'exécuteur ne sait pas encore finir seul ces actions ; le magasin refuse `auto`
// (store/reglages.ts changerReglage : `non_disponible`, même par un formulaire forgé) et la page le dit avec cette phrase, sans bouton. Jamais une
// position acceptée qui ne fait rien (le verrou caché que H13 interdit). Suites nommées de tasks/todo.md : H13-RENVOI-EXECUTEUR, H13-K8-AUTONOME.
// Retirer une clé d'ici quand son exécuteur est construit et prouvé.
export const AUTOMATIQUE_NON_DISPONIBLE: Readonly<Record<string, string>> = {
  geste_renvoi: 'Automatique : non disponible. Le service ne prépare encore aucun renvoi et ne crée pas la commande de renvoi.',
  geste_reponse_base: 'Automatique : non disponible. La réponse tirée de ce que le service sait n’est encore proposée qu’à l’équipe, dans une demande, et ne part qu’au clic sur Envoyer.',
};

// Preuves du premier appel réel (S-6) : réglages d'ADMINISTRATION, absents = non acquis. Simon les pose lui-même dans /reglages après son premier appel
// sur la boutique de développement ; jamais un test sur une vraie base, ni un script, ni une migration (store/db.ts requeteEcrireParametre les refuse).
// Absente, l'étape Shopify correspondante est faite par une personne sur la fiche ; posée, le service la fait.
export const CLES_PREUVES = {
  ordercancel: 'preuve_ordercancel_sans_remboursement',
  ordercreate: 'preuve_ordercreate_jeton',
  refundcreate: 'preuve_refundcreate',
} as const;
export type PreuvePremierAppel = keyof typeof CLES_PREUVES;
export type Preuves = Readonly<Record<PreuvePremierAppel, boolean>>;
export const CLES_PREUVES_LISTE: readonly string[] = Object.values(CLES_PREUVES);
export const AUCUNE_PREUVE: Preuves = { ordercancel: false, ordercreate: false, refundcreate: false };
// `oui` = acquise ; absente ou `non` (retirée par l'administration) = non acquise ; toute autre valeur lève.
export function preuveDeValeur(brute: string | null): boolean {
  if (brute === null || brute === 'non') return false;
  if (brute === 'oui') return true;
  throw new Error('preuve : valeur inconnue');
}

// Plafonds en dur de la réponse tirée de la base (core/connaissance-reponse.ts les réexporte) : par passage et par jour, quel que soit le réglage.
export const PLAFOND_BASE_PASSAGE = 5;
export const PLAFOND_BASE_JOUR = 30;

// Plafonds d'argent et de nombre (H13, §3.1) : réglages d'administration, absents = aucun plafond = RIEN d'automatique (jamais l'infini). Bornes
// inclusives ; centimes pour l'argent.
export const PLAFONDS: Readonly<Record<string, { min: number; max: number }>> = {
  gestes_max_par_jour: { min: 1, max: 50 },
  renvois_max_par_jour: { min: 1, max: 50 },
  renvois_valeur_max_jour_centimes: { min: 1, max: 100_000 },
  renvois_max_par_demandeur_90_jours: { min: 1, max: 10 },
  remboursement_auto_max_centimes: { min: 1, max: 100_000 },
  remboursement_auto_max_jour_centimes: { min: 1, max: 100_000 },
  reponse_base_auto_max_jour: { min: 1, max: 30 },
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

// Disjoncteur des actions automatiques (correction 10) : `ouvert` arrête tout ce qui part seul (annulation, adresse, renvoi, remboursement) ; absent
// ou `ferme` = fermé. Réglé comme les disjoncteurs des flux : l'ouvrir est permis à toute l'équipe, le refermer est réservé à l'administration avec la
// case de vérification.
export const CLE_DISJONCTEUR_GESTES = 'disjoncteur_gestes';
export function disjoncteurGestesOuvert(brute: string | null): boolean {
  if (brute === null || brute === 'ferme') return false;
  if (brute === 'ouvert') return true;
  throw new Error('disjoncteur_gestes : valeur inconnue');
}

// Écriture protégée (correction 9) : preuves, plafonds, et position automatique de toute clé de position. Seul changerReglage (store/reglages.ts) les
// écrit : administration, panneau renforcé coché, journal dans la même transaction. store/db.ts requeteEcrireParametre les refuse.
export function ecritureProtegee(cle: string, valeur: string): boolean {
  return CLES_PREUVES_LISTE.includes(cle) || CLES_PLAFONDS.includes(cle) || (CLES_POSITION.includes(cle) && valeur === 'auto');
}

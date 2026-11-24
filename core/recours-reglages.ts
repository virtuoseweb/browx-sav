// Réglages du recours en dernier ressort (lot 1, Simon, 2026-11-23 ; core/recours.ts) : clés et lecture pure de leurs valeurs, sans import, lues par
// l'ombre (jobs/ombre-humain.ts), store/reglages.ts, store/ombre-humain.ts (version) et l'application. Patron de core/redaction-reglages.ts.
//  - `recours_actif` : absent ou `oui` = recours ouvert EN OMBRE (Simon veut mesurer) ; seul `non` coupe ; toute autre valeur (illisible) coupe (une valeur
//    abîmée ne relance jamais un appel). Couper : toute l'équipe ; rouvrir : administration.
//  - `recours_envoi` : `ombre` (défaut) ou `envoi`. `envoi` est réservé à l'administration (panneau) ; dans ce lot il n'a AUCUN effet : `main` ne passe
//    jamais le recours (test de source, jobs/passage-recours.test.ts) et la route du jour d'un choix du recours reste l'exception. Revenir à `ombre` : arrêt.
//  - `recours_max_jour` : appels du recours par jour (Paris), 1 à 10000, défaut 5000 (PLAFONDS-LEVES, 2026-11-24 ; avant : 1 à 500, défaut 60) ; baisser : l'équipe ; monter : administration.
//  - `recours_motifs` : liste souple des motifs d'exception sur lesquels le recours est tenté, codes séparés par des virgules ; absente ou vide = tous
//    les motifs hors exclusions dures (core/recours.ts EXCLUSIONS_DURES, jamais réglables : un code dur y est refusé). Retirer un motif : arrêt (équipe) ;
//    en ajouter un : départ (administration).
export const CLE_RECOURS_ACTIF = 'recours_actif';
export const CLE_RECOURS_ENVOI = 'recours_envoi';
export const CLE_RECOURS_MAX_JOUR = 'recours_max_jour';
export const CLE_RECOURS_MOTIFS = 'recours_motifs';
export const CLES_RECOURS = [CLE_RECOURS_ACTIF, CLE_RECOURS_ENVOI, CLE_RECOURS_MAX_JOUR, CLE_RECOURS_MOTIFS] as const;
export const DEFAUT_RECOURS_JOUR = 5000; // PLAFONDS-LEVES (2026-11-24, ancien : 60)
export const POSITIONS_RECOURS_ENVOI = ['ombre', 'envoi'] as const;
export type PositionRecoursEnvoi = (typeof POSITIONS_RECOURS_ENVOI)[number];
// Codes de motif durs, jamais réglables : copie de core/recours.ts EXCLUSIONS_DURES (ce module reste sans import ; égalité testée dans core/recours.test.ts).
export const MOTIFS_DURS: readonly string[] = [
  'automate', 'rebond', 'notre_adresse', 'non_authentifie', 'consigne_ia', 'texte_masque', 'fil_humain', 'sante', 'menace_ou_litige', 'paiement_conteste',
  'argent_hors_plafond', 'doublon_non_authentifie', 'pieces_rattachees',
];

export const recoursActifDeValeur = (brute: string | null): boolean => brute === null || brute === 'oui';

export function recoursEnvoiDeValeur(brute: string | null): PositionRecoursEnvoi {
  if (brute === null) return 'ombre';
  if ((POSITIONS_RECOURS_ENVOI as readonly string[]).includes(brute)) return brute as PositionRecoursEnvoi;
  throw new Error(`${CLE_RECOURS_ENVOI} : valeur inconnue`);
}

export function recoursMaxJourDeValeur(brute: string | null): number {
  if (brute === null) return DEFAUT_RECOURS_JOUR;
  if (!/^(?:[1-9]\d{0,3}|10000)$/.test(brute)) throw new Error(`${CLE_RECOURS_MAX_JOUR} : valeur inconnue`);
  return Number(brute);
}

// Liste triée, sans doublon ; vide = tous. Un code hors forme ou dur : valeur inconnue (la lecture lève, jamais une liste supposée).
export function recoursMotifsDeValeur(brute: string | null): string[] {
  if (brute === null || brute.trim() === '') return [];
  const codes = [...new Set(brute.split(',').map((c) => c.trim()).filter((c) => c !== ''))].sort();
  if (codes.some((c) => !/^[a-z0-9_]{1,80}$/.test(c) || MOTIFS_DURS.includes(c))) throw new Error(`${CLE_RECOURS_MOTIFS} : valeur inconnue`);
  return codes;
}

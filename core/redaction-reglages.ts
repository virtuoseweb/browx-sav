// Réglages de la voie C (Simon, 2026-11-23 ; docs/decisions-delegation.md, « Voie C ») : clés et lecture pure de leurs valeurs, sans import, lues par
// l'ombre (store/redactions.ts), store/reglages.ts et l'application.
//  - `redaction_ombre_active` : absent ou `oui` = mesure en ombre active (arbitrage 4 : Simon veut mesurer) ; seul `non` coupe ; toute autre valeur
//    (illisible) coupe, comme le portail (une valeur abîmée ne relance jamais un appel). Couper : toute l'équipe ; rouvrir : administration.
//  - `redaction_envoi` : `ombre` (défaut) ou `envoi`. `envoi` est réservé à Simon (administration, panneau). REDACTION-ENVOI-1220 (Brow.X, 2026-12-20 :
//    « en fall back avec escalation ») : en `envoi`, le passage réel tente la voie C sur une exception que rien n'a traitée et planifie le gabarit accepté
//    (ligne `REDACTION`, jobs/actions.ts) ; sinon la demande reste à l'équipe. Revenir à `ombre` est un arrêt, ouvert à l'équipe (relu avant chaque envoi).
//  - `redaction_envoi_max_jour` : réponses rédigées ENVOYÉES par jour (Paris), 1 à 100, défaut 20 (absent = 20) ; baisser : l'équipe ; monter : administration.
//  - `redaction_max_jour` : rédactions par jour (Paris), 1 à 10000, défaut 5000 (PLAFONDS-LEVES, 2026-11-24 ; avant : 1 à 100, défaut 30) ; baisser : l'équipe ; monter : administration.
//  - `modeles_appris_actifs` : absent ou `oui` = les modèles appris actifs entrent au catalogue du moteur de l'ombre ; `non` = aucun (valeur abîmée : aucun).
//    Couper : l'équipe ; rouvrir : administration.
//  - `modeles_appris_max` : modèles appris non coupés par sujet, 1 à 20, défaut 20 (avant le 2026-11-24 : 5) ; baisser : l'équipe ; monter : administration.
// Flux (écran des flux) : la rédaction et les modèles appris suivent `marche_question_produit` (core/redaction.ts FLUX_REDACTION).
export const CLE_REDACTION_OMBRE = 'redaction_ombre_active';
export const CLE_REDACTION_ENVOI = 'redaction_envoi';
export const CLE_REDACTION_MAX_JOUR = 'redaction_max_jour';
export const CLE_REDACTION_ENVOI_MAX_JOUR = 'redaction_envoi_max_jour';
export const CLE_APPRIS_ACTIFS = 'modeles_appris_actifs';
export const CLE_APPRIS_MAX = 'modeles_appris_max';
export const CLES_REDACTION = [CLE_REDACTION_OMBRE, CLE_REDACTION_ENVOI, CLE_REDACTION_MAX_JOUR, CLE_APPRIS_ACTIFS, CLE_APPRIS_MAX, CLE_REDACTION_ENVOI_MAX_JOUR] as const;
export const DEFAUT_REDACTION_JOUR = 5000; // PLAFONDS-LEVES (2026-11-24, ancien : 30)
export const DEFAUT_REDACTION_ENVOI_JOUR = 20; // REDACTION-ENVOI-1220
export const DEFAUT_APPRIS_MAX = 20; // VOIEC-GARDES-REF7 (2026-11-24, « lever les plafonds ») : ancien 5
export const POSITIONS_REDACTION_ENVOI = ['ombre', 'envoi'] as const;
export type PositionRedactionEnvoi = (typeof POSITIONS_REDACTION_ENVOI)[number];

export const redactionOmbreDeValeur = (brute: string | null): boolean => brute === null || brute === 'oui';

export function redactionEnvoiDeValeur(brute: string | null): PositionRedactionEnvoi {
  if (brute === null) return 'ombre';
  if ((POSITIONS_REDACTION_ENVOI as readonly string[]).includes(brute)) return brute as PositionRedactionEnvoi;
  throw new Error(`${CLE_REDACTION_ENVOI} : valeur inconnue`);
}

export function redactionMaxJourDeValeur(brute: string | null): number {
  if (brute === null) return DEFAUT_REDACTION_JOUR;
  if (!/^(?:[1-9]\d{0,3}|10000)$/.test(brute)) throw new Error(`${CLE_REDACTION_MAX_JOUR} : valeur inconnue`);
  return Number(brute);
}

export function redactionEnvoiMaxJourDeValeur(brute: string | null): number {
  if (brute === null) return DEFAUT_REDACTION_ENVOI_JOUR;
  if (!/^(?:[1-9]\d?|100)$/.test(brute)) throw new Error(`${CLE_REDACTION_ENVOI_MAX_JOUR} : valeur inconnue`);
  return Number(brute);
}

export const apprisActifsDeValeur = (brute: string | null): boolean => brute === null || brute === 'oui';

export function apprisMaxDeValeur(brute: string | null): number {
  if (brute === null) return DEFAUT_APPRIS_MAX;
  if (!/^(?:[1-9]|1\d|20)$/.test(brute)) throw new Error(`${CLE_APPRIS_MAX} : valeur inconnue`);
  return Number(brute);
}

// Réglages du module Marketing (lot M1, Simon, 2026-11-24 : « outil d'envoi gmail avec quota 30 / jour » ; docs/application.md §3 ter) : clés et lecture
// pure de leurs valeurs, sans import, lues par store/reglages.ts, store/marketing.ts, jobs/marketing.ts et l'application.
//  - `marketing_actif` : seul `oui` ouvre (défaut : coupé). Coupé, le module disparaît du menu, ses pages rendent « introuvable » et le job n'envoie
//    rien. Réservé à l'administration dans les deux sens (option payante, Simon l'ouvre ou la coupe).
//  - `marketing_envoi` : `ombre` (défaut : chaque destinataire est marqué `simule`, aucun appel Gmail) ou `envoi` (l'e-mail part par la boîte Gmail
//    connectée). Passer à `envoi` : administration et panneau (core/gestes-positions.ts ecritureProtegee) ; revenir à `ombre` : arrêt, toute l'équipe.
//  - `marketing_quota_jour` : e-mails marketing par jour de Paris, 1 à 30, défaut 30 (limite fixée par Simon) ; baisser : l'équipe ; monter : administration.
//  - `marketing_frequence_jours` : jamais plus d'un e-mail marketing par cliente sur cette durée, 7 à 90 jours, défaut 14 ; l'allonger est un arrêt
//    (l'équipe), la raccourcir fait partir plus d'e-mails (administration).
//  - `marketing_contenu_max_jour` (lot M2, atelier de contenu) : appels à l'agent de contenu par jour de Paris, 1 à 200, défaut 50 ; baisser :
//    l'équipe ; monter : administration. Réservé avant l'appel (store/marketing-contenu.ts reserverAppel).
//  - `marketing_attribution_jours` (lot M3, ventes attribuées) : fenêtre d'attribution après l'envoi, 1 à 30 jours, défaut 7 ; administration.
// Toute valeur abîmée lève (store/reglages.ts la traite comme illisible) ; le job lit par marketingDeValeurs, qui rend la position sûre.
export const CLE_MARKETING_ACTIF = 'marketing_actif';
export const CLE_MARKETING_ENVOI = 'marketing_envoi';
export const CLE_MARKETING_QUOTA = 'marketing_quota_jour';
export const CLE_MARKETING_FREQUENCE = 'marketing_frequence_jours';
export const CLE_MARKETING_CONTENU_MAX = 'marketing_contenu_max_jour';
// Lot M3 (ventes attribuées) : fenêtre d'attribution en jours après l'envoi, 1 à 30, défaut 7 (décision à confirmer par Brow.X). Règle d'affichage seule
// (aucun envoi, aucune écriture externe) : administration dans les deux sens. Un jour déjà relu après la fin de sa fenêtre garde la fenêtre d'alors.
export const CLE_MARKETING_ATTRIBUTION = 'marketing_attribution_jours';
// Ligne de journal_reglages d'une nouvelle version de la checklist de contenu (lot M2 ; jamais un réglage de `parametres`).
export const CLE_JOURNAL_CHECKLIST = 'marketing_checklist';
// Ligne de journal_reglages d'une planification ou d'un arrêt de campagne (jamais un réglage de `parametres`).
export const CLE_JOURNAL_MARKETING = 'marketing_campagne';
export const CLES_MARKETING =[CLE_MARKETING_ACTIF, CLE_MARKETING_ENVOI, CLE_MARKETING_QUOTA, CLE_MARKETING_FREQUENCE, CLE_MARKETING_CONTENU_MAX, CLE_MARKETING_ATTRIBUTION] as const;

export const QUOTA_MARKETING_MAX = 30;
export const QUOTA_MARKETING_DEFAUT = 30;
export const FREQUENCE_MARKETING_DEFAUT = 14;
export const FREQUENCE_MARKETING_MIN = 7;
export const FREQUENCE_MARKETING_MAX = 90;
export const CONTENU_MAX_JOUR_DEFAUT = 50;
export const CONTENU_MAX_JOUR_MAX = 200;
export const ATTRIBUTION_JOURS_DEFAUT = 7;
export const ATTRIBUTION_JOURS_MAX = 30;
export const POSITIONS_MARKETING_ENVOI = ['ombre', 'envoi'] as const;
export type PositionMarketingEnvoi = (typeof POSITIONS_MARKETING_ENVOI)[number];

export const marketingActifDeValeur = (brute: string | null): boolean => brute === 'oui';

export function marketingActifValide(brute: string | null): 'oui' | 'non' {
  if (brute === null || brute === 'non') return 'non';
  if (brute === 'oui') return 'oui';
  throw new Error(`${CLE_MARKETING_ACTIF} : valeur inconnue`);
}

export function marketingEnvoiDeValeur(brute: string | null): PositionMarketingEnvoi {
  if (brute === null) return 'ombre';
  if ((POSITIONS_MARKETING_ENVOI as readonly string[]).includes(brute)) return brute as PositionMarketingEnvoi;
  throw new Error(`${CLE_MARKETING_ENVOI} : valeur inconnue`);
}

export function marketingQuotaDeValeur(brute: string | null): number {
  if (brute === null) return QUOTA_MARKETING_DEFAUT;
  if (!/^(?:[1-9]|[12]\d|30)$/.test(brute)) throw new Error(`${CLE_MARKETING_QUOTA} : valeur inconnue`);
  return Number(brute);
}

export function marketingFrequenceDeValeur(brute: string | null): number {
  if (brute === null) return FREQUENCE_MARKETING_DEFAUT;
  if (!/^[1-9]\d?$/.test(brute) || Number(brute) < FREQUENCE_MARKETING_MIN || Number(brute) > FREQUENCE_MARKETING_MAX) throw new Error(`${CLE_MARKETING_FREQUENCE} : valeur inconnue`);
  return Number(brute);
}

export function marketingContenuMaxDeValeur(brute: string | null): number {
  if (brute === null) return CONTENU_MAX_JOUR_DEFAUT;
  if (!/^[1-9]\d{0,2}$/.test(brute) || Number(brute) > CONTENU_MAX_JOUR_MAX) throw new Error(`${CLE_MARKETING_CONTENU_MAX} : valeur inconnue`);
  return Number(brute);
}

export function marketingAttributionDeValeur(brute: string | null): number {
  if (brute === null) return ATTRIBUTION_JOURS_DEFAUT;
  if (!/^[1-9]\d?$/.test(brute) || Number(brute) > ATTRIBUTION_JOURS_MAX) throw new Error(`${CLE_MARKETING_ATTRIBUTION} : valeur inconnue`);
  return Number(brute);
}

export interface ReglagesMarketing { actif: boolean; envoi: PositionMarketingEnvoi; quota: number; frequenceJours: number; contenuMaxJour: number; attributionJours: number }

// Lecture du job et des pages : une valeur illisible donne la position sûre (module coupé, ombre, quota 0, fréquence la plus longue), jamais une erreur.
export function marketingDeValeurs(lire: (cle: string) => string | null): ReglagesMarketing {
  const sur = <T>(f: () => T, repli: T): T => {
    try {
      return f();
    } catch {
      return repli;
    }
  };
  return {
    actif: sur(() => marketingActifValide(lire(CLE_MARKETING_ACTIF)) === 'oui', false),
    envoi: sur(() => marketingEnvoiDeValeur(lire(CLE_MARKETING_ENVOI)), 'ombre' as PositionMarketingEnvoi),
    quota: sur(() => marketingQuotaDeValeur(lire(CLE_MARKETING_QUOTA)), 0),
    frequenceJours: sur(() => marketingFrequenceDeValeur(lire(CLE_MARKETING_FREQUENCE)), FREQUENCE_MARKETING_MAX),
    contenuMaxJour: sur(() => marketingContenuMaxDeValeur(lire(CLE_MARKETING_CONTENU_MAX)), 0),
    // Illisible : la fenêtre par défaut (règle d'affichage, aucun envoi ne dépend d'elle).
    attributionJours: sur(() => marketingAttributionDeValeur(lire(CLE_MARKETING_ATTRIBUTION)), ATTRIBUTION_JOURS_DEFAUT),
  };
}

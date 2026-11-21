// Réglages de la base de connaissance (H12 c, d et f ; conception `connaissance.md` §3.4) : clés et lecture pure de leurs valeurs, sans import.
// Module à part pour que les jobs, le passage et l'application lisent la même règle sans charger store/reglages.ts. Absent = coupé, partout.
// Lecture qui lève sur une valeur inconnue (une valeur illisible arrête le geste, jamais ne l'ouvre).
export const CLE_FICHES_CONNAISSANCE = 'connaissance_fiches_actives';
export const CLE_RECHERCHE_CONNAISSANCE = 'connaissance_recherche_active';
export const CLE_RECHERCHES_PAR_EXECUTION = 'connaissance_recherches_par_execution';
export const CLE_CONNAISSANCE_EN_OMBRE = 'connaissance_ombre_active';
export const CLE_GESTE_REPONSE_BASE = 'geste_reponse_base';
// Réponses passées de l'équipe dans la base (H12 h, lot K9, jobs/connaissance-boite.ts) : lecture de la boîte Gmail par un script local, sans IA.
export const CLE_BOITE_CONNAISSANCE = 'connaissance_boite_active';
// Contrat partagé avec la refonte des Réglages (H12 g, `reglages-tableau-de-bord.md` §5.3) : trois positions par geste.
export const POSITIONS_GESTE = ['coupe', 'confirme', 'auto'] as const;
export type PositionGeste = (typeof POSITIONS_GESTE)[number];

export const CLES_CONNAISSANCE_ADMIN = [CLE_FICHES_CONNAISSANCE, CLE_RECHERCHE_CONNAISSANCE, CLE_CONNAISSANCE_EN_OMBRE, CLE_BOITE_CONNAISSANCE] as const;
export const CLES_CONNAISSANCE = [...CLES_CONNAISSANCE_ADMIN, CLE_RECHERCHES_PAR_EXECUTION, CLE_GESTE_REPONSE_BASE] as const;
export const RECHERCHES_PAR_EXECUTION_DEFAUT = 20;

// Interrupteur `oui` / `non` : absent = coupé ; toute autre valeur lève.
export function ouvertDeValeur(brute: string | null): boolean {
  if (brute === null || brute === 'non') return false;
  if (brute === 'oui') return true;
  throw new Error('connaissance : valeur inconnue');
}

export function positionGesteDeValeur(brute: string | null): PositionGeste {
  if (brute === null) return 'coupe';
  if ((POSITIONS_GESTE as readonly string[]).includes(brute)) return brute as PositionGeste;
  throw new Error('geste_reponse_base : valeur inconnue');
}

export function recherchesParExecutionDeValeur(brute: string | null): number {
  if (brute === null) return RECHERCHES_PAR_EXECUTION_DEFAUT;
  if (!/^(?:[1-9]\d?|100)$/.test(brute)) throw new Error('connaissance_recherches_par_execution : valeur inconnue');
  return Number(brute);
}

// Chemin de décision (CHEMIN-DECISION-1215, Simon, 2026-12-15 : « pour chaque cas on veut savoir comment le système a fait pour parvenir au résultat soit
// (agent IA général), soit flux (auquel cas cité le flux en question etc...) »). Fonction pure, en codes : qui a tranché, et dans quel flux.
// Lit seulement la sortie gardée en base (route, code, motif, règle, étape). Une décision antérieure au 2026-12-15 n'a pas d'étape : elle se lit par
// sa règle et son flux, jamais comme un choix de l'IA qu'on ne peut pas prouver.
import { FLUX_DU_CODE, fluxDeRoute } from './flux.ts';

export type ParQui =
  | 'correction' // une correction de l'équipe (consigne) a tranché
  | 'modele_appris' // un modèle appris (voie C : gabarit rédigé une fois par l'IA, contrôlé, puis réutilisé)
  | 'agent_ia' // l'agent IA de dernier recours (core/recours.ts)
  | 'moteur' // l'IA a choisi un modèle dans la liste admissible bâtie par le code (core/moteur.ts)
  | 'flux' // les règles écrites d'un flux, sans IA de choix
  | 'regles'; // les règles du service, hors flux (sécurité, exclusions, attente)

export interface Chemin {
  par: ParQui;
  flux: string | null; // flux de la réponse (flux_1, question_produit…), null hors flux
  consigne: number | null; // n° de la correction appliquée
  code: string | null; // modèle choisi (T…, A…), null sans réponse
  etape: string | null; // étape brute, pour le détail
}

// Recopiés de core/redaction.ts (estCodeAppris, ETAPE_APRES_RECOURS) pour ne pas tirer le module de rédaction dans l'application ; un test les compare.
export const estCodeAppris = (c: string): boolean => /^A\d{1,6}$/.test(c);
export const ETAPE_APRES_RECOURS = 'voie_c_apres_recours';

const ETAPES_RECOURS_DECIDEES: ReadonlySet<string> = new Set(['recours_modele', 'recours_cloture', 'recours_equipe', 'recours_action']);

export interface SortieLue { route: string; codeMessage: string | null; regle: string; etape: string | null }

export function cheminDecision(s: SortieLue): Chemin {
  const code = s.codeMessage ?? null;
  const flux = fluxDeRoute(s.route) ?? (code !== null && Object.hasOwn(FLUX_DU_CODE, code) ? FLUX_DU_CODE[code]! : null);
  const base = { flux, consigne: null, code, etape: s.etape };
  const consigne = /^consigne (\d{1,10})$/.exec(s.regle);
  if (consigne !== null) return { ...base, par: 'correction', consigne: Number(consigne[1]) };
  if (code !== null && estCodeAppris(code)) return { ...base, par: 'modele_appris' };
  const e = s.etape ?? '';
  // Seules les étapes où l'agent a vraiment tranché (core/recours.ts) ; un refus ou une erreur laisse la sortie des règles.
  if (ETAPES_RECOURS_DECIDEES.has(e) || e === ETAPE_APRES_RECOURS) return { ...base, par: 'agent_ia' };
  if (e === 'moteur_choix' || e === 'moteur_valeur_a_renseigner') return { ...base, par: 'moteur' };
  if (flux !== null) return { ...base, par: 'flux' };
  return { ...base, par: 'regles' };
}

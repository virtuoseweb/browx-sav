// Vérification des nœuds du canvas (Simon, 2026-11-29 : « distinguer les flux vérifiés qui fonctionnent, non vérifiés, vérifiés mais non fonctionnels »).
// Source : le fichier suivi docs/preuves/validation-scenarios-*.json, mesure FIGÉE (vrais classifieurs sur les 178 scénarios de fixtures/routage, puis
// router() ; scripts/valider-flux.ts --tous), jamais rejouée par l'écran. Trois états, jamais un quatrième supposé :
//   verifie      au moins un scénario arrive à cette sortie et tous obtiennent la route attendue ;
//   ecart        au moins un scénario attendu à cette sortie obtient une autre route (la sortie ne fonctionne pas comme prévu avec les vrais modèles) ;
//   non_verifie  aucun scénario ne passe par cette sortie : rien n'est mesuré, rien n'est affirmé.
// La mesure compare la ROUTE (flux, exception, aucune action), pas le texte envoyé. Fonctions pures : le fichier est importé par la page.
import { cleDeSortie } from '../../core/route/graphe.ts';
import type { Noeud } from '../../core/route/graphe.ts';
import { fluxDeDecision } from '../../core/flux.ts';
import type { Famille } from './libelles.ts';

export interface ScenarioFige {
  id: string;
  attendue: string;
  obtenue: string;
  sortie: (string | null)[] | null; // [route, code, motif, règle] ; null : scénario non rattaché à un nœud
}
export interface ValidationFigee {
  date: string;
  modeles: { A: string | null; B: string | null };
  cout_usd: number;
  scenarios: ScenarioFige[];
}

export type EtatVerification = 'verifie' | 'ecart' | 'non_verifie';
export interface Verification {
  etat: EtatVerification;
  scenarios: number;
  ecarts: readonly string[]; // identifiants des scénarios en écart (r076), jamais un texte de message
  sorties: number; // sorties du nœud (ou 1 pour un code)
  couvertes: number; // sorties atteintes par au moins un scénario
}

const cleFigee = (s: (string | null)[]): string => cleDeSortie({ route: s[0]!, code: s[1], motif: s[2]!, regle: s[3]! });
const enEcart = (s: ScenarioFige): boolean => s.obtenue !== s.attendue;
const etatDe = (scenarios: number, ecarts: number): EtatVerification => (scenarios === 0 ? 'non_verifie' : ecarts > 0 ? 'ecart' : 'verifie');

export type ParSortie = ReadonlyMap<string, readonly ScenarioFige[]>;

export function scenariosParSortie(v: ValidationFigee): ParSortie {
  const m = new Map<string, ScenarioFige[]>();
  for (const s of v.scenarios) {
    if (s.sortie === null) continue;
    const cle = cleFigee(s.sortie);
    (m.get(cle) ?? m.set(cle, []).get(cle)!).push(s);
  }
  return m;
}

function verificationDe(groupes: readonly (readonly ScenarioFige[])[]): Verification {
  const tous = groupes.flat();
  const ecarts = tous.filter(enEcart).map((s) => s.id);
  return { etat: etatDe(tous.length, ecarts.length), scenarios: tous.length, ecarts, sorties: groupes.length, couvertes: groupes.filter((g) => g.length > 0).length };
}

export const verificationDuNoeud = (n: Noeud, par: ParSortie): Verification => verificationDe(n.sorties.map((s) => par.get(cleDeSortie(s)) ?? []));

// Un texte (code de message) : les scénarios dont la sortie de référence porte ce code, quel que soit le nœud.
export const verificationDuCode = (code: string, v: ValidationFigee): Verification => verificationDe([v.scenarios.filter((s) => s.sortie !== null && s.sortie[1] === code)]);

// Bilan d'un flux : scénarios attendus dans ce flux (route flux_N, ou modèle Brow.X dont le code appartient au flux), et scénarios entrés à tort
// (attendus ailleurs, obtenus dans une route de ce flux : le faux positif, le seul écart qui ferait partir une réponse).
export interface BilanFlux { attendus: number; concordants: number; ecarts: readonly string[]; entresATort: readonly string[] }

const fluxAttendu = (s: ScenarioFige): string | null => fluxDeDecision({ route: s.attendue, codeMessage: s.sortie?.[1] ?? null });

export function bilanDuFlux(flux: string, v: ValidationFigee): BilanFlux {
  const attendus = v.scenarios.filter((s) => fluxAttendu(s) === flux);
  const ecarts = attendus.filter(enEcart).map((s) => s.id);
  const entresATort = v.scenarios.filter((s) => enEcart(s) && fluxAttendu(s) !== flux && fluxDeDecision({ route: s.obtenue }) === flux).map((s) => s.id);
  return { attendus: attendus.length, concordants: attendus.length - ecarts.length, ecarts, entresATort };
}

export function bilanGeneral(v: ValidationFigee): { scenarios: number; concordants: number; ecarts: readonly string[] } {
  const ecarts = v.scenarios.filter(enEcart).map((s) => s.id);
  return { scenarios: v.scenarios.length, concordants: v.scenarios.length - ecarts.length, ecarts };
}

// Mots de l'écran : l'état en toutes lettres (la couleur jamais seule), le détail en infobulle.
export const MOT_VERIFICATION: Record<EtatVerification, { mot: string; famille: Famille }> = {
  verifie: { mot: 'vérifié', famille: 'etat-succes' },
  ecart: { mot: 'vérifié, en écart', famille: 'etat-echec' },
  non_verifie: { mot: 'non vérifié', famille: 'etat-clos' },
};

const pluriel = (n: number, mot: string): string => `${n} ${mot}${n > 1 ? 's' : ''}`;

export function libelleVerification(v: Verification): string {
  if (v.etat === 'non_verifie') return MOT_VERIFICATION.non_verifie.mot;
  const partiel = v.sorties > 1 && v.couvertes < v.sorties ? `, ${v.couvertes} sortie${v.couvertes > 1 ? 's' : ''} sur ${v.sorties}` : '';
  return v.etat === 'ecart' ? `${MOT_VERIFICATION.ecart.mot} · ${v.ecarts.length} sur ${v.scenarios}${partiel}` : `${MOT_VERIFICATION.verifie.mot} · ${pluriel(v.scenarios, 'scénario')}${partiel}`;
}

export function detailVerification(v: Verification): string {
  if (v.etat === 'non_verifie') return 'Aucun scénario de la mesure ne passe par ici : rien n\'est mesuré.';
  if (v.etat === 'ecart') return `Les vrais modèles obtiennent une autre route pour ${v.ecarts.join(', ')}.`;
  return 'Les vrais modèles obtiennent la route attendue pour chaque scénario.';
}

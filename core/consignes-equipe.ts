// Corrections de l'équipe appliquées EN OMBRE (CONSIGNES-OMBRE-1215, décision de Simon du 2026-12-15 : « s'assurer que le système est bien récursif,
// qu'il apprend vraiment des conseils qu'on donne par rapport à un cas »). Une correction « À corriger » (store/revue-simulations.ts, table consignes) porte
// une issue fermée : préférer un modèle, ne plus proposer un modèle, ou laisser la demande à l'équipe. Elle s'applique aux cas SEMBLABLES : même clé faite
// de codes seuls (motif du routeur, lectures A et B), jamais de texte. Une correction contredite par un exemple « C'est juste » de même clé est bloquée.
//
// Sûreté : posée par l'ombre seule (jobs/ombre-humain.ts), JAMAIS par main (test de source) ; la route du jour reste l'exception ; aucune action ; une
// correction ne choisit qu'un modèle du catalogue que le passage connaît (`valides`), jamais un geste, un envoi, un plafond ou une exclusion dure.
// La mesure est celle de toute simulation : la carte suivante dit ce que le service aurait fait, comparé à la réponse de l'équipe (juge de concordance).
import { MODELES } from './route/types.ts';
import type { CodeMessage, Sortie } from './route/types.ts';

export type SensConsigne = 'preferer' | 'exclure' | 'laisser';
export interface ConsigneActive { id: number; cle: string; sens: SensConsigne; code: string | null }
export interface ExempleGarde { cle: string; route: string; code: string | null }

export const MOTIF_CONSIGNE: Record<SensConsigne, string> = { preferer: 'consigne_preferer', exclure: 'consigne_exclure', laisser: 'consigne_laisser' };
// Motifs que le routeur ne rend jamais à l'équipe sur sa propre lecture : une correction ne les touche pas (santé, sécurité, automates, reprise humaine).
const INTOUCHABLES = /^(veto_sante|sante|consigne_ia|texte_masque|exclusion_|fil_humain|conversation_en_cours|doublon|non_authentifie|numero_expediteur_non_verifie|automate)/;

export const cleDeCas = (motif: string, intentionA: string | null, intentionB: string | null): string => `${motif}|${intentionA ?? '-'}|${intentionB ?? '-'}`;

// Corrections applicables : une par clé (la plus récente l'emporte), sauf si un exemple « C'est juste » de même clé dit une autre issue.
export function consignesApplicables(consignes: readonly ConsigneActive[], exemples: readonly ExempleGarde[]): { actives: Map<string, ConsigneActive>; bloquees: Map<number, string> } {
  const actives = new Map<string, ConsigneActive>();
  const bloquees = new Map<number, string>();
  for (const c of [...consignes].sort((a, b) => a.id - b.id)) {
    if (INTOUCHABLES.test(c.cle.split('|')[0] ?? '')) { bloquees.set(c.id, 'securite'); continue; }
    const contraire = exemples.find((e) => e.cle === c.cle && !compatible(c, e));
    if (contraire !== undefined) { bloquees.set(c.id, 'exemple_contraire'); actives.delete(c.cle); continue; }
    actives.set(c.cle, c);
  }
  return { actives, bloquees };
}

function compatible(c: ConsigneActive, e: ExempleGarde): boolean {
  if (c.sens === 'laisser') return e.route === 'exception';
  if (c.sens === 'preferer') return e.code === c.code;
  return e.code !== c.code; // exclure
}

// Applique la correction de la clé du cas à la sortie (en ombre). Rend la sortie inchangée sans correction, ou si le modèle préféré n'est pas au catalogue.
export function appliquerConsigne(
  sortie: Sortie, cle: string, actives: ReadonlyMap<string, ConsigneActive>, valides: ReadonlySet<string>, compter: (nom: string) => void = () => {},
): Sortie {
  const c = actives.get(cle);
  if (c === undefined) return sortie;
  const regle = `consigne ${c.id}`;
  if (c.sens === 'laisser') {
    if (sortie.route === 'exception') return sortie;
    compter('consigne_laisser');
    return { ...sortie, route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null, actions: [], motif: MOTIF_CONSIGNE.laisser, regle, envoiAuPlusTot: null };
  }
  if (c.sens === 'exclure') {
    if (sortie.codeMessage !== c.code) return sortie;
    compter('consigne_exclure');
    return { ...sortie, route: 'exception', routeAujourdhui: 'exception', codeMessage: null, modele: null, actions: [], motif: MOTIF_CONSIGNE.exclure, regle, envoiAuPlusTot: null };
  }
  if (c.code === null || !valides.has(c.code) || sortie.codeMessage === c.code) return sortie;
  compter('consigne_preferer');
  return {
    ...sortie, route: 'modele_brow_x', routeAujourdhui: 'exception', codeMessage: c.code as CodeMessage, modele: MODELES[c.code as CodeMessage] ?? null, actions: [],
    motif: MOTIF_CONSIGNE.preferer, regle, envoiAuPlusTot: null,
  };
}

// Corrections de l'équipe appliquées EN OMBRE (CONSIGNES-OMBRE-1215, décision de Simon du 2026-12-15 : « s'assurer que le système est bien récursif,
// qu'il apprend vraiment des conseils qu'on donne par rapport à un cas »). Une correction « À corriger » (store/revue-simulations.ts, table consignes) porte
// une issue fermée : préférer un modèle, ne plus proposer un modèle, ou laisser la demande à l'équipe. Elle s'applique aux cas SEMBLABLES : même clé faite
// de codes seuls (motif du routeur, lectures A et B), jamais de texte. Une correction contredite par un exemple « C'est juste » de même clé est bloquée.
//
// Sûreté : posée par l'ombre seule (jobs/ombre-humain.ts), JAMAIS par main (test de source) ; la route du jour reste l'exception ; aucune action ; une
// correction ne choisit qu'un modèle du catalogue que le passage connaît (`valides`), jamais un geste, un envoi, un plafond ou une exclusion dure.
// La mesure est celle de toute simulation : la carte suivante dit ce que le service aurait fait, comparé à la réponse de l'équipe (juge de concordance).
// Apprentissage fin (APPRENTISSAGE-FIN-1215, Simon, 2026-12-15 : « un même sujet peut avoir un lien mais pas la même réponse […] les subtilités sont
// importantes ») : la clé d'un cas porte aussi son CONTEXTE, en codes lus par le passage (état de la commande, expédition, transporteur, jours sans
// mouvement, jours depuis la livraison, premier message ou suite, familles lues dans le message). Une correction ne s'applique d'elle-même qu'à un cas
// de MÊME contexte ; une carte jugée sans contexte (décision d'avant ce lot) n'en applique aucune. Les cas proches (un seul champ diffère) ne sont pas
// forcés : ils sont donnés au recours (core/recours.ts, bloc <jugements_equipe>) qui juge si la différence compte.
import { MODELES } from './route/types.ts';
import type { CodeMessage, Entree, Sortie } from './route/types.ts';

export type SensConsigne = 'preferer' | 'exclure' | 'laisser';
export interface ConsigneActive { id: number; cle: string; sens: SensConsigne; code: string | null }
export interface ExempleGarde { cle: string; route: string; code: string | null }

const tranche = (n: number | null | undefined): string => (n === null || n === undefined ? '-' : n <= 3 ? '0-3' : n <= 7 ? '4-7' : n <= 14 ? '8-14' : '15+');
const jeton = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_]/g, '') || '-';
// Contexte du cas, en codes seulement (aucun texte de la cliente) ; null sans entrée lue (fil illisible).
export function contexteDeCas(sortie: Sortie, entree: Entree | null | undefined): string | null {
  if (entree === null || entree === undefined) return null;
  const d = sortie.diagnostic;
  const c = d.numeroRetenu === null ? undefined : entree.commandes[d.numeroRetenu];
  const commande = c === undefined ? (d.numeroRetenu === null ? 'aucune' : 'non_lue') : c.annulee ? 'annulee' : c.remboursement ? 'remboursee' : `e${c.etat}`;
  return [
    `commande=${commande}`,
    `expedition=${c === undefined ? '-' : jeton(c.fulfillment)}`,
    `transporteur=${jeton(c?.carrierCode ?? '-')}`,
    `immobile=${tranche(c?.immobileJO)}`,
    `livree=${tranche(c?.livreeIlYaJours)}`,
    `message=${entree.fil.messagesSortants === 0 ? 'premier' : 'suite'}`,
    `familles=${[...new Set(d.familles.map(jeton))].sort().slice(0, 8).map((f) => f.slice(0, 30)).join('+') || '-'}`,
  ].join(';');
}

// Clé fine : la clé de codes (motif, lectures A et B) et le contexte. Sans contexte, la clé seule : elle ne porte aucune correction automatique.
export const cleFine = (motif: string, intentionA: string | null, intentionB: string | null, contexte: string | null): string =>
  contexte === null ? cleDeCas(motif, intentionA, intentionB) : `${cleDeCas(motif, intentionA, intentionB)}#${contexte}`;
const separer = (cle: string): { base: string; champs: Map<string, string> | null } => {
  const i = cle.indexOf('#');
  if (i < 0) return { base: cle, champs: null };
  return { base: cle.slice(0, i), champs: new Map(cle.slice(i + 1).split(';').map((x) => { const j = x.indexOf('='); return [x.slice(0, j), x.slice(j + 1)] as const; })) };
};
const ecarts = (a: Map<string, string>, b: Map<string, string>): string[] => [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).sort();

// Jugements de l'équipe sur des cas PROCHES du cas présent (même motif et mêmes lectures ; contexte égal, ou différent d'un seul champ, ou inconnu),
// en codes, pour le recours : au plus `max`, les plus proches d'abord, chacun avec ce qui diffère. Jamais une note de l'équipe ni un texte.
export function jugementsProches(cle: string, consignes: readonly ConsigneActive[], exemples: readonly ExempleGarde[], max = 4): string[] {
  const ici = separer(cle);
  if (ici.champs === null) return [];
  const lignes: { d: number; t: string }[] = [];
  const proximite = (autre: string): { d: number; dit: string } | null => {
    const l = separer(autre);
    if (l.base !== ici.base) return null;
    if (l.champs === null) return { d: 3, dit: 'contexte inconnu' };
    const e = ecarts(ici.champs!, l.champs);
    return e.length === 0 ? { d: 0, dit: 'même contexte' } : e.length === 1 ? { d: 1, dit: `diffère : ${e[0]}=${l.champs.get(e[0]!) ?? '-'}` } : null;
  };
  for (const c of [...consignes].sort((a, b) => b.id - a.id)) {
    const p = proximite(c.cle);
    if (p === null) continue;
    const issue = c.sens === 'laisser' ? 'laisser la demande à l’équipe' : c.sens === 'exclure' ? `ne pas répondre par ${c.code}` : `répondre par ${c.code}`;
    lignes.push({ d: p.d, t: `- correction de l'équipe (${p.dit}) : ${issue}` });
  }
  for (const e of exemples) {
    const p = proximite(e.cle);
    if (p === null) continue;
    lignes.push({ d: p.d, t: `- réponse jugée juste par l'équipe (${p.dit}) : ${e.route === 'exception' ? 'laissée à l’équipe' : `réponse ${e.code ?? e.route}`}` });
  }
  return lignes.sort((a, b) => a.d - b.d).slice(0, max).map((x) => x.t);
}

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
    if (!c.cle.includes('#')) { bloquees.set(c.id, 'contexte_inconnu'); continue; }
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

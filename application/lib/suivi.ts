// Onglet « Suivi du service » (lot S1, conception de l'écran de suivi §2) : fonctions pures, sans base ni réseau ni horloge implicite, testées par
// lib/suivi.spec.ts. La lecture est dans lib/suivi-base.ts ; les mots dans lib/vocabulaire-suivi.ts.
//
// Différence avec lib/simule.ts (lireParcours, « premier défaut ») : ici CHAQUE étape a son état, pour qu'on voie d'un coup d'œil ce que le service a fait,
// aurait fait, et où il s'est écarté. Rien n'est inventé : sans comparaison, une étape est grise (« pas encore comparée »), jamais rouge par défaut.
import { decisionSimuleeLue, genreSimule, libelleCause, raisonDeLaDecision } from './simule.ts';
import type { CarteLue } from '../../store/revue-simulations.ts';
import type { CauseArret, DecisionSimulee } from './simule.ts';
import { instantParis, partiesParis } from '../../core/route/calendrier.ts';
import { SUIVI } from './vocabulaire-suivi.ts';

// Ordre « le plus à regarder d'abord » : il donne la pire étape d'une demande et le tri de la liste.
export const ETATS_ETAPE = ['panne', 'different', 'bloque', 'attend', 'proche', 'suite_difference', 'pas_compare', 'mis_de_cote', 'comme_equipe', 'fait'] as const;
export type EtatEtape = (typeof ETATS_ETAPE)[number];
// `reel` : décision d'un passage en brouillon ou en envoi (le service a pu agir) ; `rejeu` : une simulation, ou une décision d'un passage simulé (rien n'est parti).
export type ModeDemande = 'reel' | 'rejeu';
// D'où vient l'état : l'avis d'une personne (l'emporte toujours), la comparaison automatique, un fait du service, ou une déduction de la chaîne.
export type SourceEtat = 'avis' | 'comparaison' | 'service' | 'deduit';

// Mise de côté par sécurité : liste fermée locale des motifs du routeur que le service ne traite jamais seul. Source future : la liste des exclusions dures
// du moteur en dernier recours (en cours d'écriture ailleurs) ; ne pas l'importer d'ici tant qu'elle n'est pas figée. `fil_humain` n'y est JAMAIS :
// en rejeu, une conversation reprise par l'équipe est jouée comme si personne n'avait répondu (directive de Simon, 2026-11-23).
export const MOTIFS_MIS_DE_COTE: readonly string[] = ['consigne_ia', 'texte_masque', 'adresse_client_invalide', 'reponse_automatique'];
const MOTIF_PANNE = 'classification_absente';
const STATUTS_PANNE = ['echec', 'ambigu'];
const GESTES_OUVERTS = ['a_confirmer', 'confirme', 'attente_futurlog'];
const FICHE_VALIDATION = 'fiche_validation_humaine';

export interface FaitsEtape {
  cle?: string; // carte de la page d'une demande (`simulation-12`) : retrouve l'état après le tri
  fil: number; // ordre de la conversation dans la demande (1..n), jamais un identifiant
  rang: number;
  mode: ModeDemande;
  decision: DecisionSimulee;
  le: Date | null; // date de rattachement : message de la cliente de l'étape (rejeu), décision du service (réel ou simulé à l'arrivée)
  gravite: string | null; // dernier jugement (concordances.gravite)
  cause: string | null; // concordances.cause_gravite
  processusEquipe: string | null;
  avisJuste: number;
  avisCorriger: number;
  envois: readonly string[]; // statuts des envois de la décision (réel seulement)
  tickets: readonly string[];
  gestes: readonly string[];
  brouillon: boolean; // passage en brouillon : un brouillon attend votre envoi
}

export interface EtapeSuivie extends FaitsEtape { etat: EtatEtape; source: SourceEtat; arret: CauseArret | null }

// État propre d'une étape, sans la chaîne : l'ordre des règles est la priorité.
export function etatPropre(f: FaitsEtape): { etat: EtatEtape; source: SourceEtat; arret: CauseArret | null } {
  const d = f.decision;
  const g = genreSimule(d);
  if (MOTIFS_MIS_DE_COTE.includes(d.motif)) return { etat: 'mis_de_cote', source: 'service', arret: null };
  if (d.motif === MOTIF_PANNE || [...f.envois, ...f.tickets, ...f.gestes].some((x) => STATUTS_PANNE.includes(x))) return { etat: 'panne', source: 'service', arret: null };
  // Un avis humain l'emporte sur la comparaison ; un seul « À corriger » suffit.
  if (f.avisCorriger > 0) return { etat: 'different', source: 'avis', arret: null };
  if (f.mode === 'reel') {
    if (f.envois.includes('envoye') || f.tickets.includes('cree') || f.gestes.includes('fait')) return { etat: 'fait', source: 'service', arret: null };
    if (g === 'laisse' || g === 'attente' || f.brouillon || f.gestes.some((x) => GESTES_OUVERTS.includes(x)) || d.actions.includes(FICHE_VALIDATION)) {
      return { etat: 'attend', source: 'service', arret: null };
    }
  }
  if (f.avisJuste > 0) return { etat: 'comme_equipe', source: 'avis', arret: null };
  if (f.gravite === 'meme_issue' || f.gravite === 'issue_compatible' || (f.gravite === 'laisse' && f.cause === 'laisser_justifie')) return { etat: 'comme_equipe', source: 'comparaison', arret: null };
  if (f.gravite === 'divergence_grave') return { etat: 'different', source: 'comparaison', arret: null };
  if (f.gravite === 'divergence_benigne') return { etat: 'proche', source: 'comparaison', arret: null };
  // Jugement v1 sans gravité : l'écart seul (même règle que l'onglet d'avant, lib/simule.ts jugementLu).
  if (f.gravite === null && d.jugement === 'concordant') return { etat: 'comme_equipe', source: 'comparaison', arret: null };
  if (f.gravite === null && d.jugement === 'divergent') return { etat: 'different', source: 'comparaison', arret: null };
  const arret = causeArret(d);
  if (f.gravite === 'laisse' || arret !== null) return { etat: 'bloque', source: f.gravite === 'laisse' ? 'comparaison' : 'service', arret: arret };
  // Pas encore comparée : aucune source à citer (jamais « selon la comparaison » sur une étape que rien n'a comparée).
  return { etat: 'pas_compare', source: 'service', arret: null };
}

// Ce qui manque quand le service laisse l'étape (mêmes causes que lib/simule.ts lireParcours) ; null s'il agit. Lu aussi par « Ce qui manque » (lib/manques.ts).
export function causeArret(d: DecisionSimulee): CauseArret | null {
  const g = genreSimule(d);
  if (g === 'attente') return 'attente';
  if (g === 'laisse') return d.moteur === 'valeur' ? 'valeurARenseigner' : d.moteur === 'nonValide' ? 'moteurNonValide' : raisonDeLaDecision(d);
  if (d.actions.includes(FICHE_VALIDATION)) return 'validation';
  return null;
}

// Une étape qui suit, dans la même conversation, une étape où le service s'est écarté ou arrêté est « après une différence » : calculée dans un état où le
// service ne se serait pas trouvé. Déduit au lot S1 (le rejeu par conversation entière la lira en colonne). Un avis, une panne ou une mise de côté gardent leur état.
const DECLENCHE_SUITE: readonly EtatEtape[] = ['different', 'proche', 'bloque', 'panne'];

export function etapesSuivies(faits: readonly FaitsEtape[]): EtapeSuivie[] {
  const tries = [...faits].sort((a, b) => a.fil - b.fil || a.rang - b.rang);
  const rompu = new Set<number>();
  return tries.map((f) => {
    const p = etatPropre(f);
    // La chaîne ne lie que des étapes rejouées (simulations) : une décision prise à l'arrivée du message n'en est pas le début.
    const chainee = f.decision.source === 'simulation';
    const apres = chainee && rompu.has(f.fil) && f.mode === 'rejeu' && p.source !== 'avis' && p.etat !== 'panne' && p.etat !== 'mis_de_cote';
    const e: EtapeSuivie = { ...f, ...(apres ? { etat: 'suite_difference', source: 'deduit', arret: null } : p) };
    if (chainee && DECLENCHE_SUITE.includes(e.etat)) rompu.add(f.fil);
    return e;
  });
}

export interface LectureSuivi {
  etapes: EtapeSuivie[];
  pire: EtatEtape; // sans étape : pas_compare
  k: number | null; // étape (1..n, ordre de la bande) de la pire, la première s'il y en a plusieurs
  mode: ModeDemande;
  dernierLe: Date | null;
  apresDifference: boolean;
}

export const rangEtat = (e: EtatEtape): number => ETATS_ETAPE.indexOf(e);

export function lireSuivi(faits: readonly FaitsEtape[]): LectureSuivi {
  const etapes = etapesSuivies(faits);
  if (etapes.length === 0) return { etapes, pire: 'pas_compare', k: null, mode: 'rejeu', dernierLe: null, apresDifference: false };
  let k = 0;
  for (let i = 1; i < etapes.length; i += 1) if (rangEtat(etapes[i]!.etat) < rangEtat(etapes[k]!.etat)) k = i;
  const dates = etapes.flatMap((e) => (e.le === null ? [] : [e.le.getTime()]));
  return {
    etapes, pire: etapes[k]!.etat, k: k + 1, mode: etapes.some((e) => e.mode === 'reel') ? 'reel' : 'rejeu',
    dernierLe: dates.length === 0 ? null : new Date(Math.max(...dates)), apresDifference: etapes.some((e) => e.etat === 'suite_difference'),
  };
}

// Phrase de la ligne : l'état de la pire étape et son rang ; la source vient en seconde ligne.
export function phraseSuivi(l: LectureSuivi): string {
  if (l.etapes.length === 0 || l.k === null) return SUIVI.ligne.sansEtape;
  const k = l.k;
  switch (l.pire) {
    case 'panne': return SUIVI.ligne.panne(k);
    case 'different': return SUIVI.ligne.different(k);
    case 'bloque': { const c = l.etapes[k - 1]!.arret; return SUIVI.ligne.bloque(k, c === null ? null : libelleCause(c)); }
    case 'attend': return SUIVI.ligne.attend(k);
    case 'proche': return SUIVI.ligne.proche(k);
    case 'suite_difference': return SUIVI.ligne.suite_difference(k);
    case 'pas_compare': return SUIVI.ligne.pas_compare(k);
    case 'mis_de_cote': return SUIVI.ligne.mis_de_cote;
    case 'comme_equipe': return SUIVI.ligne.comme_equipe(l.etapes.length);
    case 'fait': return SUIVI.ligne.fait;
  }
}

export const phraseSource = (s: SourceEtat): string | null => (s === 'avis' ? SUIVI.selonVous : s === 'comparaison' ? SUIVI.selonComparaison : null);

// --- Frise de la page d'une demande : l'état de chaque carte (store/revue-simulations.ts CarteLue), par la même règle que la liste ---

// Une décision qui a vraiment agi (envoi parti, réclamation créée, brouillon prêt) est du mode réel ; toute autre carte est rejouée ou simulée.
export function faitsDeCarte(c: CarteLue, fil: number): FaitsEtape {
  const decision = decisionSimuleeLue({
    source: c.cible.genre, route: c.route, aujourdhui: c.routeAujourdhui, motif: c.motif, code: c.codeMessage, actions: c.actions, etape: c.etape, ecart: c.concordance?.ecart ?? null,
  })!;
  const reel = c.cible.genre === 'decision' && (c.agi.envoye || c.agi.ticket || c.agi.brouillon);
  return {
    cle: `${c.cible.genre}-${c.cible.id}`, fil, rang: c.rang ?? 0, mode: reel ? 'reel' : 'rejeu', decision, le: c.le,
    gravite: c.concordance?.gravite ?? null, cause: c.concordance?.causeGravite ?? null, processusEquipe: c.concordance?.processusEquipe ?? null,
    avisJuste: c.avis.filter((a) => a.verdict === 'juste').length, avisCorriger: c.avis.filter((a) => a.verdict === 'a_corriger').length,
    envois: c.agi.envoye ? ['envoye'] : [], tickets: c.agi.ticket ? ['cree'] : [], gestes: [], brouillon: reel && c.agi.brouillon && !c.agi.envoye,
  };
}

// État de chaque carte, dans l'ordre des cartes ; conversations numérotées dans l'ordre de leur première carte.
export function suiviDesCartes(cartes: readonly CarteLue[]): { etat: EtatEtape; source: SourceEtat }[] {
  const fils = [...new Set(cartes.map((c) => c.filId))];
  const parCle = new Map(etapesSuivies(cartes.map((c) => faitsDeCarte(c, fils.indexOf(c.filId) + 1))).map((e) => [e.cle, e]));
  return cartes.map((c) => {
    const e = parCle.get(`${c.cible.genre}-${c.cible.id}`)!;
    return { etat: e.etat, source: e.source };
  });
}

// Étape à ouvrir dans la frise : la première des pires (index), null sans carte.
export function indexRupture(etats: readonly { etat: EtatEtape }[]): number | null {
  if (etats.length === 0) return null;
  let k = 0;
  for (let i = 1; i < etats.length; i += 1) if (rangEtat(etats[i]!.etat) < rangEtat(etats[k]!.etat)) k = i;
  return k;
}

// --- Fenêtre (30 jours glissants par défaut, bornes de Paris) ---

export const PERIODES = [7, 30, 90] as const;
export type Periode = (typeof PERIODES)[number];
export const PERIODE_PAR_DEFAUT: Periode = 30;

// Minuit à Paris du premier jour de la fenêtre : « les 30 derniers jours » comptent aujourd'hui.
export function debutFenetre(maintenant: Date, jours: Periode): Date {
  const p = partiesParis(maintenant);
  return instantParis(p.annee, p.mois, p.jour - (jours - 1), 0, 0);
}

// Une demande entre dans la fenêtre si l'une de ses étapes y entre ; sans étape, par la date de la demande.
export function dansFenetre(l: LectureSuivi, recuLe: Date, debut: Date): boolean {
  if (l.etapes.length === 0) return recuLe.getTime() >= debut.getTime();
  return l.etapes.some((e) => e.le !== null && e.le.getTime() >= debut.getTime());
}

// --- Filtres (listes blanches) ---

export const MODES_FILTRE = ['tout', 'reel', 'rejeu'] as const;
export const ETAPES_FILTRE = ['toutes', 'premiere', 'suites'] as const;
export const ORDRES = ['recentes', 'regarder'] as const;
export interface FiltreSuivi {
  periode: Periode;
  mode: (typeof MODES_FILTRE)[number];
  etat: EtatEtape | null;
  etape: (typeof ETAPES_FILTRE)[number];
  ordre: (typeof ORDRES)[number];
}
export const FILTRE_SUIVI_DEFAUT: FiltreSuivi = { periode: PERIODE_PAR_DEFAUT, mode: 'tout', etat: null, etape: 'toutes', ordre: 'recentes' };

type Recherche = Record<string, string | string[] | undefined>;
const seule = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? '' : v ?? '');
const parmi = <T extends string>(liste: readonly T[], v: string, defaut: T): T => ((liste as readonly string[]).includes(v) ? v as T : defaut);

export function lireFiltreSuivi(r: Recherche): FiltreSuivi {
  const periode = Number(seule(r.periode));
  return {
    periode: (PERIODES as readonly number[]).includes(periode) ? periode as Periode : PERIODE_PAR_DEFAUT,
    mode: parmi(MODES_FILTRE, seule(r.mode), 'tout'),
    etat: (ETATS_ETAPE as readonly string[]).includes(seule(r.etat)) ? seule(r.etat) as EtatEtape : null,
    etape: parmi(ETAPES_FILTRE, seule(r.etape), 'toutes'),
    ordre: parmi(ORDRES, seule(r.ordre), 'recentes'),
  };
}

// Paramètres d'adresse : seules les valeurs autres que le défaut s'écrivent.
export function parametresSuivi(f: FiltreSuivi): [string, string][] {
  const p: [string, string][] = [];
  if (f.periode !== PERIODE_PAR_DEFAUT) p.push(['periode', String(f.periode)]);
  if (f.mode !== 'tout') p.push(['mode', f.mode]);
  if (f.etat !== null) p.push(['etat', f.etat]);
  if (f.etape !== 'toutes') p.push(['etape', f.etape]);
  if (f.ordre !== 'recentes') p.push(['ordre', f.ordre]);
  return p;
}

export const filtreActif = (f: FiltreSuivi): boolean => f.mode !== 'tout' || f.etat !== null || f.etape !== 'toutes';

// Filtres hors État (la synthèse en tient compte ; l'État, posé par ses cartes, non).
export function garderHorsEtat(l: LectureSuivi, f: FiltreSuivi): boolean {
  if (f.mode !== 'tout' && l.mode !== f.mode) return false;
  if (f.etape === 'premiere' && l.etapes.length > 1) return false;
  if (f.etape === 'suites' && l.etapes.length < 2) return false;
  return true;
}

// --- Synthèse (sur toute la fenêtre, jamais sur la page) ---

export interface SyntheseSuivi {
  jours: Periode;
  total: number; // dénominateur : toutes les demandes de la fenêtre, non comparées comprises
  parEtat: Record<EtatEtape, number>; // par pire étape
  comparees: number; // au moins une étape comparée (par la comparaison automatique ou par vous)
  apresDifference: number; // parmi « pas comme votre équipe »
  reel: number;
}

const COMPAREES: readonly EtatEtape[] = ['comme_equipe', 'proche', 'different'];

export function synthese(lectures: readonly LectureSuivi[], jours: Periode): SyntheseSuivi {
  const parEtat = Object.fromEntries(ETATS_ETAPE.map((e) => [e, 0])) as Record<EtatEtape, number>;
  let comparees = 0;
  let apresDifference = 0;
  let reel = 0;
  for (const l of lectures) {
    parEtat[l.pire] += 1;
    if (l.etapes.some((e) => COMPAREES.includes(e.etat) && (e.source === 'avis' || e.source === 'comparaison'))) comparees += 1;
    if (l.pire === 'different' && l.apresDifference) apresDifference += 1;
    if (l.mode === 'reel') reel += 1;
  }
  return { jours, total: lectures.length, parEtat, comparees, apresDifference, reel };
}

export function phraseSynthese(s: SyntheseSuivi): string {
  const t = SUIVI.synthese;
  const p = s.parEtat;
  return [
    t.total(s.jours, s.total),
    s.total === 0 ? '' : t.comme(p.comme_equipe, s.comparees),
    p.attend > 0 ? t.attend(p.attend) : '',
    p.bloque > 0 ? t.bloque(p.bloque) : '',
    p.panne > 0 ? t.panne(p.panne) : '',
    p.mis_de_cote > 0 ? t.misDeCote(p.mis_de_cote) : '',
    p.pas_compare > 0 ? t.pasCompare(p.pas_compare) : '',
  ].filter((x) => x !== '').join(' ');
}

// Tri : la date de rattachement la plus récente d'abord, ou le plus à regarder d'abord (puis la date). Stable sur l'identifiant.
export function trierSuivi<T extends { id: number; recuLe: Date; lecture: LectureSuivi }>(lignes: readonly T[], ordre: FiltreSuivi['ordre']): T[] {
  const date = (x: T): number => (x.lecture.dernierLe ?? x.recuLe).getTime();
  return [...lignes].sort((a, b) => (ordre === 'regarder' ? rangEtat(a.lecture.pire) - rangEtat(b.lecture.pire) : 0) || date(b) - date(a) || b.id - a.id);
}

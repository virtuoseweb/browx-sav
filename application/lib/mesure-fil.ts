// Mesure par conversation entière (rejeu par fil, migration 0068) : calcul pur de la section de « Mise en service » à partir des comptes lus en base
// (lib/mesure-fil-base.ts). Même sens que le rapport (scripts/rapport-rejeu-fil.ts rapportRejeuFil) : verdicts, sujets et causes sur l'échantillon de
// MESURE seul ; le contrôle ne donne qu'un compte et un accord (fiabilité du juge) ; une cause ne compte que les conversations non justes qui ont une
// étape de rupture. Aucune ligne ne porte d'identifiant de conversation : seulement des comptes. Testé par lib/mesure-fil.spec.ts.
import { CAUSES_ETAPE_BASE, VERDICTS_FIL_BASE } from '../../store/schema-mesure.ts';

export type VerdictFil = (typeof VERDICTS_FIL_BASE)[number];
export type CauseFil = (typeof CAUSES_ETAPE_BASE)[number];
export interface ExecutionLue { id: number; etiquette: string; fin: Date }
// Une ligne de comptes : `n` conversations d'une exécution qui partagent échantillon, verdict, cause, étape de rupture, sujet et accord du contrôle.
export interface LigneVerdicts {
  executionId: number;
  echantillon: string;
  verdict: string;
  cause: string | null;
  etapeRupture: number | null;
  flux: string | null;
  accord: boolean | null;
  n: number;
}
export type Comptes = Record<VerdictFil, number>;
export interface CauseComptee { cause: CauseFil | null; n: number; verdicts: Comptes }
export interface SujetCompte { flux: string | null; n: number; verdicts: Comptes }
export interface ResumeExecution {
  id: number;
  etiquette: string;
  fin: Date;
  fils: number;
  mesure: number;
  controle: number;
  accords: number;
  verdicts: Comptes;
  causes: CauseComptee[];
  etapes: { etape: number; n: number }[];
  sujets: SujetCompte[];
}
export interface MesureFil { derniere: ResumeExecution; evolution: ResumeExecution[] }

const zero = (): Comptes => Object.fromEntries(VERDICTS_FIL_BASE.map((v) => [v, 0])) as Comptes;
const estVerdict = (v: string): v is VerdictFil => (VERDICTS_FIL_BASE as readonly string[]).includes(v);
const estCause = (c: string | null): c is CauseFil => c !== null && (CAUSES_ETAPE_BASE as readonly string[]).includes(c);
const parN = <T extends { n: number }>(a: T, b: T): number => b.n - a.n;

export function resumeExecution(e: ExecutionLue, lignes: readonly LigneVerdicts[]): ResumeExecution {
  const r: ResumeExecution = { id: e.id, etiquette: e.etiquette, fin: e.fin, fils: 0, mesure: 0, controle: 0, accords: 0, verdicts: zero(), causes: [], etapes: [], sujets: [] };
  const causes = new Map<string, CauseComptee>();
  const etapes = new Map<number, number>();
  const sujets = new Map<string, SujetCompte>();
  for (const l of lignes) {
    if (l.executionId !== e.id) continue;
    r.fils += l.n;
    if (l.echantillon === 'controle') {
      r.controle += l.n;
      if (l.accord === true) r.accords += l.n;
      continue;
    }
    if (l.echantillon !== 'mesure' || !estVerdict(l.verdict)) continue;
    r.mesure += l.n;
    r.verdicts[l.verdict] += l.n;
    const s = sujets.get(l.flux ?? '') ?? { flux: l.flux, n: 0, verdicts: zero() };
    s.n += l.n;
    s.verdicts[l.verdict] += l.n;
    sujets.set(l.flux ?? '', s);
    if (l.verdict === 'vert' || l.etapeRupture === null) continue;
    const cause = estCause(l.cause) ? l.cause : null;
    const c = causes.get(cause ?? '') ?? { cause, n: 0, verdicts: zero() };
    c.n += l.n;
    c.verdicts[l.verdict] += l.n;
    causes.set(cause ?? '', c);
    etapes.set(l.etapeRupture, (etapes.get(l.etapeRupture) ?? 0) + l.n);
  }
  r.causes = [...causes.values()].sort((a, b) => parN(a, b) || (a.cause ?? '').localeCompare(b.cause ?? ''));
  r.etapes = [...etapes].map(([etape, n]) => ({ etape, n })).sort((a, b) => a.etape - b.etape);
  r.sujets = [...sujets.values()].sort((a, b) => parN(a, b) || (a.flux ?? '~').localeCompare(b.flux ?? '~'));
  return r;
}

// `executions` : réussies, de la plus récente à la plus ancienne (lecteur). Null sans exécution : la page dit l'état vide.
export function mesureFil(executions: readonly ExecutionLue[], lignes: readonly LigneVerdicts[]): MesureFil | null {
  if (executions.length === 0) return null;
  const evolution = executions.map((e) => resumeExecution(e, lignes));
  return { derniere: evolution[0]!, evolution };
}

// Part en pour cent (une décimale, virgule, espace fine insécable avant « % ») ; null sans dénominateur.
export const part = (a: number, n: number): string | null => (n === 0 ? null : `${((100 * a) / n).toFixed(1).replace('.', ',')}\u202f%`);
// Verdicts non nuls, du plus fréquent au moins fréquent, ordre de la liste fermée à égalité.
export const verdictsNonNuls = (c: Comptes): [VerdictFil, number][] =>
  VERDICTS_FIL_BASE.map((v) => [v, c[v]] as [VerdictFil, number]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);

// Classification en lot des fils anonymisés (jalon M1), reprise possible.
// Usage : node eval/classify-run.ts --model claude-haiku-5-5|claude-sonnet-5-5 [--limit N] [--retry-exceptions]
// Affiche uniquement des compteurs : aucun texte de message, aucun identifiant.

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import { classify } from '../core/classify.ts';
import { MODELE_A, MODELE_B } from '../core/classifieurs.ts';
import type { ClassifierClient, MeasuredClassification } from '../core/classify.ts';
import { PRICES, coutUsd } from '../core/prix-claude.ts';
import type { ThreadRecord } from '../core/types.ts';

// Tarifs : core/prix-claude.ts (un seul endroit), réexportés pour les scripts d'évaluation et leurs tests.
export { PRICES };

export const CONCURRENCY = 4;

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
}

export function emptyUsage(): Usage {
  return { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };
}

export function addUsage(total: Usage, c: Partial<MeasuredClassification>): void {
  total.inputTokens += c.inputTokens ?? 0;
  total.outputTokens += c.outputTokens ?? 0;
  total.cacheCreationTokens += c.cacheCreationTokens ?? 0;
  total.cacheReadTokens += c.cacheReadTokens ?? 0;
}

export function costUsd(model: string, usage: Usage): number {
  return coutUsd(model, usage);
}

// Coût exact des classifieurs d'un ou plusieurs passages (comptes additionnés), en dollars ; null si aucune clé jetons_A_* ni jetons_B_*
// (passage d'avant ce comptage, ou aucun appel). Les comptes ne portent pas le modèle : B est chiffré au prix de MODELE_B (Sonnet), exact pour les
// passages d'avant TRI-B-HAIKU-1129 (2026-11-29), majorant pour les suivants (B tourne sur Haiku) ; voir docs/decisions-delegation.md.
export function coutDesComptes(comptes: Readonly<Record<string, number>>): { A: number; B: number; total: number } | null {
  const cout = (nom: 'A' | 'B', modele: string): number => costUsd(modele, {
    inputTokens: comptes[`jetons_${nom}_entree`] ?? 0,
    cacheCreationTokens: comptes[`jetons_${nom}_cache_ecriture`] ?? 0,
    cacheReadTokens: comptes[`jetons_${nom}_cache_lecture`] ?? 0,
    outputTokens: comptes[`jetons_${nom}_sortie`] ?? 0,
  });
  if (!Object.keys(comptes).some((k) => /^jetons_[AB]_/.test(k))) return null;
  const A = cout('A', MODELE_A);
  const B = cout('B', MODELE_B);
  return { A, B, total: A + B };
}

export function readJsonl<T>(path: string): T[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as T);
}

// Dernière ligne par id (une reprise peut réécrire un fil) ; l'ordre d'apparition est conservé.
export function dedupeLastById<T extends { id: string }>(items: T[]): T[] {
  const last = new Map<string, T>();
  for (const item of items) {
    last.delete(item.id);
    last.set(item.id, item);
  }
  return [...last.values()];
}

// Fils à ne pas refaire : dernière ligne par id ; une exception passagère (ou toute exception avec retryExceptions) est à retenter.
export function doneIdsFrom(previous: MeasuredClassification[], retryExceptions = false): Set<string> {
  const done = new Set<string>();
  for (const c of dedupeLastById(previous)) {
    if (c.intent === 'exception' && (retryExceptions || c.transient)) continue;
    done.add(c.id);
  }
  return done;
}

// Lit la clé dans le fichier .env uniquement : une variable du shell (clé personnelle) ne doit jamais être facturée.
export function readApiKey(envPath: string): string | null {
  if (!existsSync(envPath)) return null;
  const key = parseEnv(readFileSync(envPath, 'utf8')).ANTHROPIC_API_KEY?.trim();
  return key ? key : null;
}

export function createClient(apiKey: string, fetchImpl?: typeof fetch): Anthropic {
  // maxRetries: 0 : le seul réessai est celui de classify (pas d'empilement avec celui du SDK).
  return new Anthropic({ apiKey, baseURL: 'https://api.anthropic.com', maxRetries: 0, fetch: fetchImpl });
}

export interface RunResult {
  aborted?: string;
  processed: number;
  skipped: number;
  exceptions: number;
  usage: Usage;
}

export interface RunOptions {
  client: ClassifierClient;
  model: string;
  threads: ThreadRecord[];
  doneIds: Set<string>;
  limit?: number;
  concurrency?: number;
  onResult: (c: MeasuredClassification) => void;
}

// Pool de travailleurs : au plus `concurrency` requêtes en vol. `limit` borne les fils à traiter dans cette exécution.
export async function classifyAll(options: RunOptions): Promise<RunResult> {
  const { client, model, threads, doneIds, onResult } = options;
  const pending = threads.filter((t) => !doneIds.has(t.id));
  const skipped = threads.length - pending.length;
  const queue = options.limit === undefined ? pending : pending.slice(0, options.limit);
  const result: RunResult = { processed: 0, skipped, exceptions: 0, usage: emptyUsage() };
  let next = 0;

  async function worker(): Promise<void> {
    while (next < queue.length && result.aborted === undefined) {
      const record = queue[next++];
      const c = await classify(client, record, model);
      if (c.fatal) {
        // Erreur de configuration : rien n'est écrit (rien à figer) et le lot s'arrête.
        result.aborted ??= c.error ?? 'erreur fatale';
        continue;
      }
      onResult(c);
      result.processed++;
      if (c.intent === 'exception') result.exceptions++;
      addUsage(result.usage, c);
    }
  }

  const count = Math.max(1, Math.min(options.concurrency ?? CONCURRENCY, queue.length || 1));
  await Promise.all(Array.from({ length: count }, worker));
  return result;
}

// Coûts IA : avec DATABASE_URL (environnement du processus), l'exécution écrit une ligne `evaluation` dans appels_ia ; sans elle, rien n'est écrit et le
// coût reste imprimé comme avant. Ne lève jamais (un journal en échec ne change ni les résultats ni le code de sortie). Imports tardifs : sans base,
// aucun client Postgres n'est chargé.
export async function journaliserEvaluation(
  url: string | undefined, model: string, usage: Usage,
  ouvrirBase?: (url: string) => { db: Parameters<typeof import('../store/appels-ia.ts').enregistrerAppel>[0]; fermer(): Promise<void> },
): Promise<'journalise' | 'non_demande' | 'echec'> {
  if (url === undefined || url === '') return 'non_demande';
  try {
    const { enregistrerAppel } = await import('../store/appels-ia.ts');
    const ouvrir = ouvrirBase ?? (await import('../store/db.ts')).ouvrir;
    const base = ouvrir(url);
    try {
      return (await enregistrerAppel(base.db, { usage: 'evaluation', modele: model, jetons: usage })) ? 'journalise' : 'echec';
    } finally {
      await base.fermer();
    }
  } catch {
    return 'echec';
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { model: { type: 'string' }, limit: { type: 'string' }, 'retry-exceptions': { type: 'boolean' } },
  });
  const model = values.model;
  if (!model || !(model in PRICES)) {
    console.error(`--model requis : ${Object.keys(PRICES).join(' | ')}`);
    process.exit(2);
  }
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    console.error('--limit doit être un entier positif');
    process.exit(2);
  }

  const apiKey = readApiKey('.env');
  if (!apiKey) {
    console.error('ANTHROPIC_API_KEY absente du fichier .env');
    process.exit(2);
  }

  const dir = join('data', 'm1');
  const threads = readJsonl<ThreadRecord>(join(dir, 'threads.jsonl'));
  const outPath = join(dir, `classified-${model}.jsonl`);
  mkdirSync(dirname(outPath), { recursive: true });
  const previous = readJsonl<MeasuredClassification>(outPath);
  const doneIds = doneIdsFrom(previous, values['retry-exceptions'] === true);

  const client = createClient(apiKey) as unknown as ClassifierClient;
  let sinceLog = 0;
  const result = await classifyAll({
    client,
    model,
    threads,
    doneIds,
    limit,
    onResult: (c) => {
      appendFileSync(outPath, JSON.stringify(c) + '\n');
      if (++sinceLog % 50 === 0) console.log(`… ${sinceLog} fils classés`);
    },
  });

  const cost = costUsd(model, result.usage);
  console.log(`modèle : ${model}`);
  console.log(`fils lus : ${threads.length} ; déjà classés (ignorés) : ${result.skipped} ; classés maintenant : ${result.processed} ; exceptions : ${result.exceptions}`);
  console.log(
    `tokens : entrée ${result.usage.inputTokens}, sortie ${result.usage.outputTokens}, cache écrit ${result.usage.cacheCreationTokens}, cache lu ${result.usage.cacheReadTokens}`,
  );
  console.log(`coût de cette exécution : ${cost.toFixed(4)} $`);
  const journal = await journaliserEvaluation(process.env.DATABASE_URL, model, result.usage);
  if (journal !== 'non_demande') console.log(`coût journalisé dans appels_ia : ${journal === 'journalise' ? 'oui' : 'non (échec, sans effet sur l\'exécution)'}`);
  if (result.aborted) {
    console.error(`arrêt sur erreur de configuration : ${result.aborted} (rien d'écrit pour ce fil ; corriger puis relancer)`);
    process.exit(1);
  }
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(`échec : ${error instanceof Error ? error.constructor.name : 'erreur'}`);
    process.exit(1);
  });
}

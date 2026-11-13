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
import type { ThreadRecord } from '../core/types.ts';

// Dollars par million de tokens, page officielle des tarifs (relue le 2026-11-13) ; Haiku 5.5 au prix des prompts jusqu'à 100 000 tokens.
// Écriture de cache 5 minutes : 1,25 x l'entrée. Lecture : 0,1 x pour Haiku 5.5, 0,05 x pour Sonnet 5.5.
export const PRICES: Record<string, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
};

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
  const price = PRICES[model];
  if (!price) throw new Error(`Modèle sans prix connu : ${model}`);
  return (
    (usage.inputTokens * price.input +
      usage.cacheCreationTokens * price.cacheWrite +
      usage.cacheReadTokens * price.cacheRead +
      usage.outputTokens * price.output) /
    1_000_000
  );
}

// Coût exact des classifieurs d'un ou plusieurs passages (comptes additionnés), en dollars ; null si aucune clé jetons_A_* ni jetons_B_*
// (passage d'avant ce comptage, ou aucun appel).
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

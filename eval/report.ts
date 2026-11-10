// Rapport M1 : volumes par intention et concordances. Agrégats seulement, aucun texte de message.
// Usage : node eval/report.ts  (lit data/m1/, écrit eval/reports/m1-volumes.md)

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { INTENTS } from '../core/types.ts';
import type { Classification, ExtractionSummary, Intent, ThreadRecord } from '../core/types.ts';
import type { MeasuredClassification } from '../core/classify.ts';
import { PRICES, addUsage, costUsd, dedupeLastById, emptyUsage, readJsonl } from './classify-run.ts';
import { FAMILY_INTENT, labelThread, loadTemplates, normalize } from './team-label.ts';
import type { TeamLabel, TemplateBody } from './team-label.ts';

type Label = Intent | 'exception';
const LABELS: Label[] = [...INTENTS, 'exception'];

// Intentions plausibles pour chaque catégorie du formulaire (formulaire-contact.md). « Autre demande » n'a pas d'attente.
const FORM_EXPECTATIONS: Array<{ category: string; intents: Intent[] }> = [
  { category: 'livraison suivi de colis', intents: ['suivi_colis', 'livre_non_recu', 'point_relais'] },
  { category: 'produit manquant ou erreur de commande', intents: ['erreur_preparation', 'produit_defectueux'] },
  { category: 'question sur un produit', intents: ['autre_sav'] },
  { category: 'partenariat collaboration', intents: ['hors_perimetre'] },
  { category: 'retour remboursement', intents: ['retractation', 'erreur_preparation', 'produit_defectueux'] },
];

export function expectedIntents(formCategory: string | null): Intent[] | null {
  if (!formCategory) return null;
  const key = normalize(formCategory).join(' ');
  return FORM_EXPECTATIONS.find((e) => e.category === key)?.intents ?? null;
}

export interface ReportInput {
  threads: ThreadRecord[];
  summary: ExtractionSummary | null;
  classified: Record<string, MeasuredClassification[]>;
  templates: TemplateBody[];
}

const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${((100 * n) / d).toFixed(1)} %`);

function table(header: string[], rows: Array<Array<string | number>>): string {
  const lines = [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`];
  for (const row of rows) lines.push(`| ${row.join(' | ')} |`);
  return lines.join('\n');
}

function byId<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((i) => [i.id, i]));
}

function volumeSection(model: string, threads: ThreadRecord[], cls: Classification[]): string {
  const sourceOf = new Map(threads.map((t) => [t.id, t.source]));
  const counts = new Map<Label, { formulaire: number; email: number }>();
  for (const c of cls) {
    const source = sourceOf.get(c.id);
    if (!source) continue;
    const row = counts.get(c.intent) ?? { formulaire: 0, email: 0 };
    row[source]++;
    counts.set(c.intent, row);
  }
  const rows = LABELS.filter((l) => counts.has(l)).map((l) => {
    const r = counts.get(l)!;
    return [l, r.formulaire, r.email, r.formulaire + r.email, pct(r.formulaire + r.email, cls.length)];
  });
  rows.sort((a, b) => Number(b[3]) - Number(a[3]));
  return `### ${model}\n\n${table(['Intention', 'Formulaire', 'E-mail', 'Total', 'Part'], rows)}`;
}

function languageSection(model: string, cls: Classification[]): string {
  const counts = new Map<string, number>();
  for (const c of cls) counts.set(c.language, (counts.get(c.language) ?? 0) + 1);
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([l, n]) => [l, n, pct(n, cls.length)]);
  return `### ${model}\n\n${table(['Langue', 'Fils', 'Part'], rows)}`;
}

function exceptionKinds(cls: Classification[]): string {
  const counts = new Map<string, number>();
  for (const c of cls) {
    if (c.intent !== 'exception') continue;
    const kind = c.error ?? 'sans détail';
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  if (counts.size === 0) return 'aucune';
  return [...counts.entries()].map(([k, n]) => `${k} : ${n}`).join(' ; ');
}

function modelOrder(models: string[]): string[] {
  return [...models].sort((a, b) => {
    const rank = (m: string) => (m.includes('haiku') ? 0 : m.includes('sonnet') ? 1 : 2);
    return rank(a) - rank(b) || a.localeCompare(b);
  });
}

function pairSection(modelA: string, a: Classification[], modelB: string, b: Classification[]): string {
  const mapB = byId(b);
  let common = 0;
  let same = 0;
  let commonNoExc = 0;
  let sameNoExc = 0;
  const gaps = new Map<string, number>();
  for (const ca of a) {
    const cb = mapB.get(ca.id);
    if (!cb) continue;
    common++;
    const agree = ca.intent === cb.intent;
    if (agree) same++;
    else gaps.set(`${ca.intent}|${cb.intent}`, (gaps.get(`${ca.intent}|${cb.intent}`) ?? 0) + 1);
    if (ca.intent !== 'exception' && cb.intent !== 'exception') {
      commonNoExc++;
      if (agree) sameNoExc++;
    }
  }
  const lines = [
    `Fils classés par les deux modèles : ${common}.`,
    `Concordance : ${pct(same, common)} (${same}/${common}) ; hors exceptions : ${pct(sameNoExc, commonNoExc)} (${sameNoExc}/${commonNoExc}).`,
  ];
  if (gaps.size > 0) {
    const rows = [...gaps.entries()]
      .sort((x, y) => y[1] - x[1])
      .map(([k, n]) => {
        const [ia, ib] = k.split('|');
        return [ia, ib, n];
      });
    lines.push('', `Matrice des écarts (lignes hors diagonale) :`, '', table([modelA, modelB, 'Fils'], rows));
  } else if (common > 0) {
    lines.push('', 'Aucun écart.');
  }
  return lines.join('\n');
}

function formSection(model: string, threads: ThreadRecord[], cls: Classification[]): string {
  const mapC = byId(cls);
  const perCategory = new Map<string, { n: number; ok: number }>();
  let n = 0;
  let ok = 0;
  let unmapped = 0;
  for (const t of threads) {
    if (t.source !== 'formulaire') continue;
    const c = mapC.get(t.id);
    if (!c) continue;
    const expected = expectedIntents(t.formCategory);
    if (!expected) {
      unmapped++;
      continue;
    }
    const key = normalize(t.formCategory ?? '').join(' ');
    const row = perCategory.get(key) ?? { n: 0, ok: 0 };
    row.n++;
    n++;
    if (c.intent !== 'exception' && expected.includes(c.intent)) {
      row.ok++;
      ok++;
    }
    perCategory.set(key, row);
  }
  const rows = [...perCategory.entries()].map(([k, r]) => [k, r.n, r.ok, pct(r.ok, r.n)]);
  return [
    `### ${model}`,
    '',
    `Concordance avec la catégorie du formulaire : ${pct(ok, n)} (${ok}/${n}) ; fils de formulaire sans attente (« Autre demande », catégorie absente ou inconnue) : ${unmapped}.`,
    ...(rows.length > 0 ? ['', table(['Catégorie (normalisée)', 'Fils', 'Concordants', 'Taux'], rows)] : []),
  ].join('\n');
}

function teamSection(
  model: string,
  labels: Map<string, TeamLabel>,
  cls: Classification[],
): string {
  const perFamily = new Map<string, { n: number; ok: number }>();
  let n = 0;
  let ok = 0;
  let free = 0;
  let none = 0;
  for (const c of cls) {
    const label = labels.get(c.id);
    if (!label) continue;
    if (label === 'reponse_libre') free++;
    else if (label === 'aucune_reponse') none++;
    else {
      const row = perFamily.get(label) ?? { n: 0, ok: 0 };
      row.n++;
      n++;
      if (c.intent === FAMILY_INTENT[label]) {
        row.ok++;
        ok++;
      }
      perFamily.set(label, row);
    }
  }
  const rows = [...perFamily.entries()].map(([f, r]) => [f, FAMILY_INTENT[f as keyof typeof FAMILY_INTENT], r.n, r.ok, pct(r.ok, r.n)]);
  return [
    `### ${model}`,
    '',
    `Concordance avec l'étiquette de réponse de l'équipe (fils dont la réponse reprend un modèle) : ${pct(ok, n)} (${ok}/${n}) ; réponses libres : ${free} ; sans réponse de l'équipe : ${none}.`,
    ...(rows.length > 0 ? ['', table(['Famille de modèle', 'Intention attendue', 'Fils', 'Concordants', 'Taux'], rows)] : []),
  ].join('\n');
}

export function buildReport(input: ReportInput): string {
  const { threads, summary, templates } = input;
  // Une reprise peut avoir réécrit un fil : on garde la dernière ligne par id.
  const classified: Record<string, MeasuredClassification[]> = {};
  for (const [m, list] of Object.entries(input.classified)) classified[m] = dedupeLastById(list);
  const models = modelOrder(Object.keys(classified));
  const out: string[] = [];

  const dates = threads.map((t) => t.date).filter(Boolean).sort();
  const period = dates.length > 0 ? `du ${dates[0].slice(0, 10)} au ${dates[dates.length - 1].slice(0, 10)}` : 'indéterminée';
  const bySource = { formulaire: 0, email: 0 };
  for (const t of threads) bySource[t.source]++;

  out.push('# Mesure M1 · volumes par intention', '');
  out.push('Rapport généré par `eval/report.ts`. Agrégats seulement : aucun texte de message. Les intentions viennent du classifieur (`core/classify.ts`) ; elles ne sont pas une vérité de terrain.', '');

  out.push('## Période et fils', '');
  out.push(`- Période des fils conservés : ${period}.`);
  if (summary) {
    out.push(`- Fenêtre d'extraction : ${summary.days} jours ; fils vus : ${summary.threadsSeen} ; conservés : ${summary.kept}.`);
  } else {
    out.push('- Résumé d\'extraction (`data/m1/summary.json`) absent : fils vus et exclusions non disponibles.');
  }
  out.push(`- Fils conservés lus : ${threads.length} (formulaire : ${bySource.formulaire}, e-mail : ${bySource.email}).`, '');

  out.push('## Exclusions', '');
  if (summary) {
    const rows = Object.entries(summary.excluded)
      .sort((a, b) => b[1] - a[1])
      .map(([type, n]) => [type, n, pct(n, summary.threadsSeen)]);
    out.push(table(['Type d\'exclusion', 'Fils', 'Part des fils vus'], rows));
    const leaks = Object.entries(summary.leaks).filter(([, n]) => n !== 0);
    out.push('', leaks.length === 0 ? 'Contrôle de fuite : tous les compteurs valent 0.' : `ATTENTION, contrôle de fuite non nul : ${leaks.map(([k, n]) => `${k} : ${n}`).join(' ; ')}.`);
  } else {
    out.push('Non disponible (résumé absent).');
  }
  out.push('');

  if (models.length === 0) {
    out.push('## Classification', '', 'Aucun fichier `classified-*.jsonl` trouvé : lancer `node eval/classify-run.ts --model …`.', '');
  }

  out.push('## Volume par intention et par source', '');
  for (const m of models) out.push(volumeSection(m, threads, classified[m]), '');

  out.push('## Langues', '');
  for (const m of models) out.push(languageSection(m, classified[m]), '');

  out.push('## Messages mixtes et exceptions', '');
  out.push(table(['Modèle', 'Fils classés', 'Messages mixtes', 'Exceptions', 'Détail des exceptions'], models.map((m) => {
    const cls = classified[m];
    const mixed = cls.filter((c) => c.mixed).length;
    const exc = cls.filter((c) => c.intent === 'exception').length;
    return [m, cls.length, `${mixed} (${pct(mixed, cls.length)})`, `${exc} (${pct(exc, cls.length)})`, exceptionKinds(cls)];
  })), '');

  out.push('## Concordance Haiku / Sonnet', '');
  const haiku = models.find((m) => m.includes('haiku'));
  const sonnet = models.find((m) => m.includes('sonnet'));
  out.push(haiku && sonnet ? pairSection(haiku, classified[haiku], sonnet, classified[sonnet]) : 'Il faut les deux modèles classés pour la comparer.', '');

  out.push('## Concordance avec la catégorie du formulaire', '');
  for (const m of models) out.push(formSection(m, threads, classified[m]), '');

  out.push('## Concordance avec l\'étiquette de réponse de l\'équipe', '');
  const labels = new Map<string, TeamLabel>();
  const hintCounts = new Map<string, number>();
  for (const t of threads) {
    const l = labelThread(t, templates);
    labels.set(t.id, l.label);
    for (const h of l.gmailHints) hintCounts.set(h, (hintCounts.get(h) ?? 0) + 1);
  }
  const labelCounts = new Map<string, number>();
  for (const l of labels.values()) labelCounts.set(l, (labelCounts.get(l) ?? 0) + 1);
  out.push(`Étiquettes de réponse (recouvrement de n-grammes avec \`templates/\`) : ${[...labelCounts.entries()].map(([k, n]) => `${k} : ${n}`).join(' ; ') || 'aucune'}.`);
  out.push(`Libellés Gmail repérés : ${[...hintCounts.entries()].map(([k, n]) => `${k} : ${n}`).join(' ; ') || 'aucun'}.`, '');
  for (const m of models) out.push(teamSection(m, labels, classified[m]), '');

  out.push('## Coût mesuré', '');
  out.push(table(['Modèle', 'Fils', 'Entrée', 'Sortie', 'Cache écrit', 'Cache lu', 'Coût ($)', 'Coût par fil ($)'], models.map((m) => {
    const u = emptyUsage();
    for (const c of classified[m]) addUsage(u, c);
    const cost = m in PRICES ? costUsd(m, u) : NaN;
    const n = classified[m].length;
    return [m, n, u.inputTokens, u.outputTokens, u.cacheCreationTokens, u.cacheReadTokens, Number.isNaN(cost) ? 'prix inconnu' : cost.toFixed(4), Number.isNaN(cost) || n === 0 ? 'n/a' : (cost / n).toFixed(5)];
  })));
  out.push('', 'Tokens relevés dans les réponses de l\'API, prix de `eval/classify-run.ts` (écriture de cache 1,25 x, lecture 0,1 x le prix d\'entrée). Les exécutions reprises sont cumulées.', '');

  out.push('## Limites', '');
  out.push('- Une concordance n\'est pas une précision : deux modèles, la catégorie du formulaire ou la réponse passée de l\'équipe peuvent s\'accorder sur une erreur, ou diverger alors que le modèle a raison.');
  out.push('- La catégorie du formulaire est choisie par le client et mélange des motifs ; l\'étiquette de réponse de l\'équipe est un indice par recouvrement de modèles, les réponses libres n\'ont pas d\'étiquette.');
  out.push('- Les volumes décrivent les fils conservés après exclusions ; les types exclus sont comptés plus haut mais non classés.');
  out.push('- La précision chiffrée relève de M2 : étiquetage humain stratifié par intention et par modèle à réaliser, avec seuils de mise en service fixés avant.');
  out.push('');
  return out.join('\n');
}

function main(): void {
  const dir = join('data', 'm1');
  const threads = readJsonl<ThreadRecord>(join(dir, 'threads.jsonl'));
  const summaryPath = join(dir, 'summary.json');
  const summary = existsSync(summaryPath)
    ? (JSON.parse(readFileSync(summaryPath, 'utf8')) as ExtractionSummary)
    : null;
  const classified: Record<string, MeasuredClassification[]> = {};
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      const m = /^classified-(.+)\.jsonl$/.exec(name);
      if (m) classified[m[1]] = readJsonl<MeasuredClassification>(join(dir, name));
    }
  }
  const templates = loadTemplates('templates');
  const out = join('eval', 'reports', 'm1-volumes.md');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, buildReport({ threads, summary, classified, templates }));
  console.log(`rapport écrit : ${out} (${threads.length} fils, ${Object.keys(classified).length} modèle(s))`);
}

if (import.meta.main) main();

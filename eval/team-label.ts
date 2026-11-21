// Étiquette déterministe de la réponse humaine passée : recouvrement de n-grammes avec les modèles.
// Ce sont des INDICES, pas une vérité : le rapport parle de concordance, jamais de précision.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Intent, ThreadRecord } from '../core/types.ts';

export const FAMILIES = [
  'colisee-en-attente',
  'reclamation-en-cours',
  'retractation',
  'erreur-produit',
  'livre-non-recu',
] as const;
export type Family = (typeof FAMILIES)[number];
export type TeamLabel = Family | 'reponse_libre' | 'aucune_reponse';

// Intention attendue quand la réponse passée de l'équipe est de cette famille.
export const FAMILY_INTENT: Record<Family, Intent> = {
  'colisee-en-attente': 'suivi_colis',
  'reclamation-en-cours': 'suivi_colis',
  retractation: 'retractation',
  'erreur-produit': 'erreur_preparation',
  'livre-non-recu': 'livre_non_recu',
};

export const NGRAM_SIZE = 3;
export const DEFAULT_THRESHOLD = 0.5;

// Libellés Gmail utilisateur connus et leur forme normalisée (comparaison sans accents ni casse).
export const GMAIL_HINTS = ['futurlog', 'colis a probleme'] as const;

export interface TemplateBody {
  family: Family;
  source: string;
  grams: Set<string>;
}

export function familyOfFile(fileName: string): Family | null {
  if (!fileName.startsWith('client-')) return null; // modèles futurlog-* : tickets, pas des réponses client
  if (fileName.includes('colisee-en-attente')) return 'colisee-en-attente';
  if (fileName.includes('reclamation-en-cours')) return 'reclamation-en-cours';
  if (fileName.includes('retractation')) return 'retractation';
  if (fileName.includes('erreur-produit')) return 'erreur-produit';
  if (fileName.includes('livre-non-recu')) return 'livre-non-recu';
  return null;
}

export function normalize(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

// N-grammes d'un texte ; les variables {x} et les passages [..] découpent le texte en segments distincts.
export function ngrams(text: string, size = NGRAM_SIZE): Set<string> {
  const grams = new Set<string>();
  for (const segment of text.split(/\{[^}]*\}|\[[^\]]*\]/)) {
    const words = normalize(segment);
    for (let i = 0; i + size <= words.length; i++) grams.add(words.slice(i, i + size).join(' '));
  }
  return grams;
}

export function codeBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  const pattern = /```[^\n]*\n([\s\S]*?)```/g;
  for (const match of markdown.matchAll(pattern)) blocks.push(match[1]);
  return blocks;
}

export function parseTemplate(fileName: string, markdown: string): TemplateBody[] {
  const family = familyOfFile(fileName);
  if (!family) return [];
  return codeBlocks(markdown)
    .map((block) => ({ family, source: fileName, grams: ngrams(block) }))
    .filter((t) => t.grams.size > 0);
}

export function loadTemplates(dir: string): TemplateBody[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .sort()
    .flatMap((name) => parseTemplate(name, readFileSync(join(dir, name), 'utf8')));
}

// Part des n-grammes du modèle retrouvés dans la réponse.
export function coverage(reply: string, template: TemplateBody): number {
  const grams = ngrams(reply);
  let hit = 0;
  for (const g of template.grams) if (grams.has(g)) hit++;
  return hit / template.grams.size;
}

export function labelReply(
  reply: string,
  templates: TemplateBody[],
  threshold = DEFAULT_THRESHOLD,
): Family | 'reponse_libre' {
  let best: Family | null = null;
  let bestScore = 0;
  for (const t of templates) {
    const score = coverage(reply, t);
    if (score > bestScore) {
      bestScore = score;
      best = t.family;
    }
  }
  return best !== null && bestScore >= threshold ? best : 'reponse_libre';
}

export interface ThreadTeamLabel {
  label: TeamLabel;
  replyLabels: Array<Family | 'reponse_libre'>;
  gmailHints: string[];
}

// Étiquette du fil : première famille reconnue parmi les réponses, sinon réponse libre.
export function labelThread(
  record: Pick<ThreadRecord, 'teamReplies' | 'labels'>,
  templates: TemplateBody[],
  threshold = DEFAULT_THRESHOLD,
): ThreadTeamLabel {
  const replyLabels = record.teamReplies.map((r) => labelReply(r, templates, threshold));
  const family = replyLabels.find((l): l is Family => l !== 'reponse_libre');
  const label: TeamLabel = family ?? (replyLabels.length > 0 ? 'reponse_libre' : 'aucune_reponse');
  const normalizedLabels = record.labels.map((l) => normalize(l).join(' '));
  const gmailHints = GMAIL_HINTS.filter((hint) => normalizedLabels.some((l) => l.includes(hint)));
  return { label, replyLabels, gmailHints: [...gmailHints] };
}

// --- Code de la réponse de l'équipe (H12 e, lot J1b) ---
// Le code du modèle que la réponse de l'équipe reprend, calculé EN CODE (jamais par le juge) sur les textes en vigueur (version active en base,
// sinon fichier : store/modeles.ts contenuActif) : meilleur recouvrement de n-grammes d'un bloc de modèle, au seuil. Un gabarit par bloc non vide
// (un code peut en avoir plusieurs). Seuil non calibré au-delà des cinq familles de labelReply (calibrage : réponses réelles, script local seulement).
export const SEUIL_CODE = DEFAULT_THRESHOLD;
export interface GabaritCode { code: string; grams: Set<string> }

export function gabaritsDeCodes(modeles: readonly { code: string; contenu: string }[]): GabaritCode[] {
  return modeles.flatMap((m) => codeBlocks(m.contenu).map((b) => ({ code: m.code, grams: ngrams(b) })).filter((g) => g.grams.size > 0));
}

const numeroDe = (code: string): number => Number(code.replace(/^\D+/, '')) || Number.MAX_SAFE_INTEGER;

export function codeDeReponse(reponse: string, gabarits: readonly GabaritCode[], seuil = SEUIL_CODE): string | 'aucun' {
  const grams = ngrams(reponse);
  let meilleur: string | null = null;
  let score = 0;
  for (const g of gabarits) {
    let hit = 0;
    for (const x of g.grams) if (grams.has(x)) hit++;
    const s = hit / g.grams.size;
    if (s > score || (s === score && meilleur !== null && numeroDe(g.code) < numeroDe(meilleur))) {
      score = s;
      meilleur = g.code;
    }
  }
  return meilleur !== null && score >= seuil ? meilleur : 'aucun';
}

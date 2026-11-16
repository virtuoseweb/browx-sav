import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildReport, expectedIntents } from './report.ts';
import { loadTemplates } from './team-label.ts';
import type { MeasuredClassification } from '../core/classify.ts';
import type { ExtractionSummary, Intent, ThreadRecord } from '../core/types.ts';

const templates = loadTemplates('templates');
const retractationReply = readFileSync('templates/client-retractation-retour.fr.md', 'utf8')
  .split('```')[1]
  .replace(/\{[^}]*\}/g, 'Exemple');
const SECRET_TEXT = 'PHRASE-CLIENT-FICTIVE-A-NE-JAMAIS-RECOPIER';

function thread(id: string, source: 'formulaire' | 'email', formCategory: string | null, replies: string[] = [], labels: string[] = [], date = '2026-09-10T08:00:00Z'): ThreadRecord {
  return { id, date, source, formCategory, subject: '', orderInField: false, labels, customerText: `${SECRET_TEXT} ${id}`, followUps: 0, teamReplies: replies, hasAttachments: false, messageCount: 1 + replies.length };
}

function cls(id: string, model: string, intent: Intent | 'exception', extra: Partial<MeasuredClassification> = {}): MeasuredClassification {
  return { id, model, intent, confidence: 0.9, orderNumberPresent: true, language: 'fr', mixed: false, inputTokens: 1000, outputTokens: 100, cacheCreationTokens: 0, cacheReadTokens: 0, ...extra };
}

const threads = [
  thread('a', 'formulaire', 'Livraison / Suivi de colis'),
  thread('b', 'formulaire', 'Retour / Remboursement', [retractationReply], ['Futurlog']),
  thread('c', 'email', null, ['Merci, on regarde cela et on revient vers vous.'], [], '2026-10-20T08:00:00Z'),
  thread('d', 'email', null),
];
const H = 'claude-haiku-5-5';
const S = 'claude-sonnet-5-5';
const classified = {
  [H]: [cls('a', H, 'suivi_colis'), cls('b', H, 'retractation'), cls('c', H, 'autre_sav', { language: 'en', mixed: true }), cls('d', H, 'exception', { error: 'refus du modèle', language: 'xx' })],
  [S]: [cls('a', S, 'suivi_colis'), cls('b', S, 'erreur_preparation'), cls('c', S, 'autre_sav'), cls('d', S, 'hors_perimetre')],
};
const summary: ExtractionSummary = {
  days: 90,
  threadsSeen: 10,
  kept: 4,
  excluded: { reponse_automatique: 2, rebond: 1, propre_adresse: 0, futurlog: 1, notification: 1, liste_diffusion: 0, sans_texte: 1, erreur_lecture: 0, autre: 0 },
  leaks: { email: 0, telephone: 0 },
  readErrors: {},
};

test('formulaire : attentes par catégorie, casse et accents ignorés', () => {
  assert.deepEqual(expectedIntents('LIVRAISON / suivi de colis'), ['suivi_colis', 'livre_non_recu', 'point_relais']);
  assert.equal(expectedIntents('Autre demande'), null);
  assert.equal(expectedIntents(null), null);
});

test('rapport : sections, comptes et aucune fuite de texte client', () => {
  const md = buildReport({ threads, summary, classified, templates });
  for (const title of ['## Période et fils', '## Exclusions', '## Volume par intention et par source', '## Langues', '## Messages mixtes et exceptions', '## Concordance Haiku / Sonnet', '## Concordance avec la catégorie du formulaire', "## Concordance avec l'étiquette de réponse de l'équipe", '## Coût mesuré', '## Limites']) {
    assert.ok(md.includes(title), title);
  }
  assert.ok(!md.includes(SECRET_TEXT));
  assert.ok(!md.includes('Exemple')); // le contenu des réponses ne sort pas non plus
  assert.match(md, /du 2026-09-10 au 2026-10-20/);
  assert.match(md, /fils vus : 10 ; conservés : 4/);
  assert.match(md, /\| reponse_automatique \| 2 \| 20\.0 %/);
  assert.match(md, /Contrôle de fuite : tous les compteurs valent 0/);
});

test('rapport : concordance Haiku/Sonnet, matrice des écarts', () => {
  const md = buildReport({ threads, summary, classified, templates });
  assert.match(md, /Fils classés par les deux modèles : 4/);
  assert.match(md, /Concordance : 50\.0 % \(2\/4\) ; hors exceptions : 66\.7 % \(2\/3\)/);
  assert.match(md, /\| retractation \| erreur_preparation \| 1 \|/);
  assert.match(md, /\| exception \| hors_perimetre \| 1 \|/);
});

test('rapport : volumes par source, mixtes, exceptions et langues', () => {
  const md = buildReport({ threads, summary, classified, templates });
  const haikuVolume = md.split('### claude-haiku-5-5')[1];
  assert.match(haikuVolume, /\| suivi_colis \| 1 \| 0 \| 1 \| 25\.0 %/);
  assert.match(haikuVolume, /\| autre_sav \| 0 \| 1 \| 1 \|/);
  assert.match(md, /\| claude-haiku-5-5 \| 4 \| 1 \(25\.0 %\) \| 1 \(25\.0 %\) \| refus du modèle : 1 \|/);
  assert.match(md, /\| en \| 1 \| 25\.0 %/);
});

test('rapport : concordance formulaire et étiquette équipe', () => {
  const md = buildReport({ threads, summary, classified, templates });
  // Haiku : a (livraison -> suivi_colis) et b (retour -> retractation) concordent : 2/2.
  const formHaiku = md.split('## Concordance avec la catégorie du formulaire')[1].split('### claude-haiku-5-5')[1].split('###')[0];
  assert.match(formHaiku, /100\.0 % \(2\/2\)/);
  // L'étiquette équipe de b est « retractation » : Haiku concorde, Sonnet (erreur_preparation) non.
  const team = md.split("## Concordance avec l'étiquette de réponse de l'équipe")[1];
  const teamHaiku = team.split('### claude-haiku-5-5')[1].split('###')[0];
  const teamSonnet = team.split('### claude-sonnet-5-5')[1].split('###')[0];
  assert.match(teamHaiku, /100\.0 % \(1\/1\) ; réponses libres : 1 ; sans réponse de l'équipe : 2/);
  assert.match(teamSonnet, /0\.0 % \(0\/1\)/);
  assert.match(team, /futurlog : 1/);
});

test('rapport : coût mesuré depuis les tokens relevés', () => {
  const md = buildReport({ threads, summary, classified, templates });
  // Haiku : 4000 entrée x 0,10 + 400 sortie x 0,50 par million = 0,0006 $.
  assert.match(md, /\| claude-haiku-5-5 \| 4 \| 4000 \| 400 \| 0 \| 0 \| 0\.0006 \|/);
  assert.match(md, /\| claude-sonnet-5-5 \| 4 \| 4000 \| 400 \| 0 \| 0 \| 0\.0120 \|/);
});

test('rapport sans résumé ni classification : dégradé lisible', () => {
  const md = buildReport({ threads, summary: null, classified: {}, templates });
  assert.match(md, /Résumé d'extraction .* absent/);
  assert.match(md, /Aucun fichier `classified-\*\.jsonl` trouvé/);
  assert.match(md, /Il faut les deux modèles classés/);
});

test('rapport : un compteur de fuite non nul est signalé', () => {
  const md = buildReport({ threads, summary: { ...summary, leaks: { email: 2 } }, classified, templates });
  assert.match(md, /ATTENTION, contrôle de fuite non nul : email : 2/);
});

test('rapport : un fil réécrit par une reprise n\'est compté qu\'une fois (dernière ligne)', () => {
  const doubled = { ...classified, [H]: [cls('d', H, 'exception', { transient: true, error: 'OverloadedError 529 après 4 essais' }), ...classified[H].slice(0, 3), cls('d', H, 'suivi_colis')] };
  const md = buildReport({ threads, summary, classified: doubled, templates });
  assert.match(md, /\| claude-haiku-5-5 \| 4 \| 4000 \| 400 \| 0 \| 0 \| 0\.0006 \|/);
  assert.doesNotMatch(md, /OverloadedError/);
});

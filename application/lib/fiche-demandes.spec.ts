// Lignes de « Ses demandes » (components/crm.tsx ListeDemandes, lot C « états et filtres ») : le même marqueur et les mêmes mots que la liste Demandes,
// l'ordre à vous de répondre / en cours / autre / réglée, le repli sans groupes. Rendu réel par react-dom/server ; node --test ne lit pas le JSX :
// un crochet de chargement transpile les .tsx (comme lib/affichage.spec.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { DossierResume } from '../../store/vue-client.ts';
import { etatEnMots } from './demandes.ts';
import { FAMILLE_GROUPE } from './demandes-etat.ts';
import { GROUPES_DEMANDES, type GroupeDemandes } from './vocabulaire-equipe.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/link' ? 'next/link.js' : specifier, context),
  load: (url, context, nextLoad) => {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, { fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

type Groupes = ReadonlyMap<number, { groupe: GroupeDemandes; prise: boolean; exclue?: boolean }>;
const crm = await import(new URL('../components/crm.tsx', import.meta.url).href) as {
  ListeDemandes: ComponentType<{ demandes: DossierResume[]; maintenant: Date; groupes?: Groupes }>;
  FAMILLE_DU_GROUPE: Record<GroupeDemandes, string>;
  statutDemande: (d: DossierResume, maintenant: Date, groupes?: Groupes) => string;
};

const MAINTENANT = new Date('2026-11-13T12:00:00Z');
const jour = (n: number) => new Date(MAINTENANT.getTime() - n * 86_400_000);
const dossier = (id: number, maj: number, over: Partial<DossierResume> = {}): DossierResume => ({
  id, client: null, commande: null, flux: null, dernierEtat: 'HUMAIN', ouvertLe: jour(maj + 1), majLe: jour(maj), closLe: null, commandes: [], decisions: 0, envois: 0, tickets: 0, ...over,
});
const rendre = (demandes: DossierResume[], groupes?: Groupes): string => renderToStaticMarkup(createElement(crm.ListeDemandes, { demandes, maintenant: MAINTENANT, groupes }));
const lignes = (html: string): { id: number; groupe: string | null; statut: string; marqueur: string }[] =>
  [...html.matchAll(/<li [^>]*>.*?<\/li>/g)].map((m) => ({
    id: Number(/href="\/dossiers\/(\d+)"/.exec(m[0])![1]),
    groupe: /data-groupe-demande="([^"]+)"/.exec(m[0])?.[1] ?? null,
    statut: /data-statut-demande="([^"]+)"/.exec(m[0])![1]!,
    marqueur: m[0].replace(/<[^>]*>/g, '|').split('|').filter((x) => x !== '')[0]!,
  }));

describe('Ses demandes : états de la liste Demandes', () => {
  const g = (...l: [number, GroupeDemandes, boolean?][]): Groupes => new Map(l.map(([id, groupe, prise]) => [id, { groupe, prise: prise ?? false }]));
  // Une demande de chaque groupe, dans le désordre ; majLe : 1 = hier, 9 = il y a 9 jours.
  const d = [dossier(10, 3), dossier(11, 1), dossier(12, 9), dossier(13, 2), dossier(14, 5), dossier(15, 7), dossier(16, 4)];
  const groupes = g([10, 'reglees'], [11, 'autre'], [12, 'aVous'], [13, 'aVous'], [14, 'attente'], [15, 'traitees'], [16, 'reglees']);

  it('chaque ligne porte le marqueur de la liste Demandes : le texte d’etatEnMots, la famille de FAMILLE_GROUPE', () => {
    const html = rendre(d, groupes);
    for (const l of lignes(html)) {
      const gr = groupes.get(l.id)!;
      assert.equal(l.marqueur, etatEnMots(gr.groupe, gr.prise), `ligne ${l.id}`);
      assert.match(html, new RegExp(`<li [^>]*data-groupe-demande="${gr.groupe}"[^>]*>.{0,40}class="marqueur ${crm.FAMILLE_DU_GROUPE[gr.groupe]}"`), `famille de ${gr.groupe}`);
    }
    assert.equal(lignes(html).length, 7);
  });

  it('ordre : à vous de répondre (plus ancienne d’abord), en cours (plus ancienne d’abord), autre, puis réglées (plus récente d’abord)', () => {
    assert.deepEqual(lignes(rendre(d, groupes)).map((l) => l.id), [12, 13, 15, 14, 11, 10, 16]);
  });

  it('une demande « autre » n’est pas ouverte ; « traitée » et « attente » le sont', () => {
    const par = Object.fromEntries(lignes(rendre(d, groupes)).map((l) => [l.id, l.statut]));
    assert.deepEqual(par, { 10: 'reglee', 11: 'autre', 12: 'aVous', 13: 'aVous', 14: 'enCours', 15: 'enCours', 16: 'reglee' });
    assert.match(rendre([d[1]!], groupes), /data-demande-ouverte="non"/);
    assert.match(rendre([d[4]!], groupes), /data-demande-ouverte="oui"/);
  });

  it('prise par « Je m’en occupe » : le mot de la liste, pas le groupe', () => {
    const html = rendre([dossier(20, 2)], g([20, 'attente', true]));
    assert.equal(lignes(html)[0]!.marqueur, etatEnMots('attente', true));
  });

  it('un e-mail ignoré (exclue) n’est pas listé : il n’est pas dans Demandes non plus', () => {
    const html = rendre([dossier(40, 2), dossier(41, 3)], new Map([[40, { groupe: 'aVous', prise: false }], [41, { groupe: 'autre', prise: false, exclue: true }]]));
    assert.deepEqual(lignes(html).map((l) => l.id), [40]);
  });

  it('sans groupes (repli de Suspense) : deux états seulement, ouverte puis réglée', () => {
    const html = rendre([dossier(30, 5, { closLe: jour(4), dernierEtat: 'CLOS' }), dossier(31, 8)]);
    assert.deepEqual(lignes(html).map((l) => [l.id, l.statut, l.groupe]), [[31, 'enCours', null], [30, 'reglee', null]]);
    assert.equal(crm.statutDemande(dossier(31, 8), MAINTENANT), 'enCours');
  });

  // Réunion du 17/12 : la table n'est plus recopiée, crm.tsx et la liste lisent lib/demandes-etat.ts (FAMILLE_GROUPE). La couleur dit qui doit agir.
  it('la table des familles est celle de lib/demandes-etat.ts, la même partout', () => {
    assert.equal(crm.FAMILLE_DU_GROUPE, FAMILLE_GROUPE);
    assert.deepEqual(Object.keys(FAMILLE_GROUPE).sort(), Object.keys(GROUPES_DEMANDES).sort());
    assert.deepEqual(FAMILLE_GROUPE, { aVous: 'etat-brouillon', aConfirmer: 'etat-attention', futurlog: 'etat-ombre', attente: 'etat-ombre', traitees: 'etat-succes', reglees: 'etat-clos', autre: 'etat-clos' });
  });
});

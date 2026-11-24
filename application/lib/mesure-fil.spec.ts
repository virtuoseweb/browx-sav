// Mesure par conversation entière (lib/mesure-fil.ts, components/mesure-fil.tsx) : même sens que le rapport du rejeu (verdicts, sujets et causes sur la
// MESURE seule, contrôle en compte et accord, cause seulement pour une conversation non juste avec rupture), libellés en mots couvrant les listes fermées,
// rendu réel (react-dom/server) : état vide, indisponible, chiffres, et aucun identifiant de conversation. Données synthétiques, aucune base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { CAUSES_ETAPE_BASE, VERDICTS_FIL_BASE } from '../../store/schema-mesure.ts';
import { mesureFil, part, verdictsNonNuls } from './mesure-fil.ts';
import type { LigneVerdicts } from './mesure-fil.ts';
import type { LectureMesureFil } from './mesure-fil-base.ts';
import { tableAbsente } from './mesure-fil-base.ts';
import { MESURE_FIL } from './vocabulaire-simulations.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/link' ? 'next/link.js' : specifier, context),
  load: (url, context, nextLoad) => {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
const { MesureParFil } = await import(new URL('../components/mesure-fil.tsx', import.meta.url).href) as { MesureParFil: ComponentType<{ lecture: LectureMesureFil }> };
const rendre = (lecture: LectureMesureFil): string => renderToStaticMarkup(createElement(MesureParFil, { lecture }));
const visible = (html: string): string => html.replace(/<[^>]+>/g, '\n').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

const RECENTE = { id: 7, etiquette: 'ref11', fin: new Date('2026-11-24T10:00:00Z') };
const ANCIENNE = { id: 3, etiquette: 'ref10', fin: new Date('2026-11-23T10:00:00Z') };
const l = (executionId: number, echantillon: string, verdict: string, n: number, o: Partial<LigneVerdicts> = {}): LigneVerdicts =>
  ({ executionId, echantillon, verdict, cause: null, etapeRupture: verdict === 'vert' || verdict === 'non_joue' ? null : 1, flux: 'flux_1', accord: null, n, ...o });
const LIGNES: LigneVerdicts[] = [
  l(7, 'mesure', 'vert', 6),
  l(7, 'mesure', 'ecart', 20, { cause: 'chemin_different' }),
  l(7, 'mesure', 'ecart', 12, { cause: 'modele_different', etapeRupture: 2, flux: 'question_produit' }),
  l(7, 'mesure', 'rouge', 3, { cause: 'modele_different' }),
  l(7, 'mesure', 'bloque', 29, { cause: 'laisse', flux: null }),
  l(7, 'mesure', 'non_joue', 8),
  l(7, 'controle', 'vert', 4, { accord: true }),
  l(7, 'controle', 'rouge', 2, { cause: 'modele_different', accord: false }),
  l(3, 'mesure', 'vert', 2),
  l(3, 'mesure', 'rouge', 5, { cause: 'silence' }),
];

describe('mesure par conversation entière : calcul', () => {
  const m = mesureFil([RECENTE, ANCIENNE], LIGNES)!;
  const d = m.derniere;
  it('dernière = première exécution donnée ; population : jugées, mesure, contrôle, accords', () => {
    assert.equal(d.id, 7);
    assert.deepEqual([d.fils, d.mesure, d.controle, d.accords], [84, 78, 6, 4]);
  });
  it('verdicts sur la mesure seule (le rouge du contrôle n’y entre pas)', () => {
    assert.deepEqual(d.verdicts, { vert: 6, ecart: 32, rouge: 3, bloque: 29, mis_de_cote: 0, non_mesurable: 0, panne: 0, non_joue: 8 });
  });
  it('causes : conversations de mesure non justes avec rupture, du plus fréquent au moins fréquent ; vert et non joué jamais comptés', () => {
    assert.deepEqual(d.causes.map((c) => [c.cause, c.n]), [['laisse', 29], ['chemin_different', 20], ['modele_different', 15]]);
    assert.deepEqual(d.causes.find((c) => c.cause === 'modele_different')!.verdicts.rouge, 3, 'rouge de contrôle exclu');
    assert.deepEqual(d.etapes, [{ etape: 1, n: 52 }, { etape: 2, n: 12 }]);
  });
  it('sujets : sans sujet gardé à part, tri par nombre', () => {
    assert.deepEqual(d.sujets.map((s) => [s.flux, s.n, s.verdicts.vert]), [['flux_1', 37, 6], [null, 29, 0], ['question_produit', 12, 0]]);
  });
  it('évolution : une ligne par exécution, dans l’ordre donné, chacune ses seuls comptes', () => {
    assert.deepEqual(m.evolution.map((e) => [e.etiquette, e.mesure, e.verdicts.vert, e.verdicts.rouge]), [['ref11', 78, 6, 3], ['ref10', 7, 2, 5]]);
  });
  it('sans exécution : null ; part sans dénominateur : null ; verdicts non nuls triés', () => {
    assert.equal(mesureFil([], LIGNES), null);
    assert.equal(part(1, 0), null);
    assert.equal(part(6, 78), '7,7\u202f%');
    assert.deepEqual(verdictsNonNuls(d.verdicts).map(([v]) => v), ['ecart', 'bloque', 'non_joue', 'vert', 'rouge']);
  });
  it('table absente : code 42P01 porté par l’erreur ou sa cause, rien d’autre', () => {
    assert.ok(tableAbsente({ code: '42P01' }));
    assert.ok(tableAbsente(Object.assign(new Error('requête'), { cause: { code: '42P01' } })));
    assert.ok(!tableAbsente(new Error('connexion')) && !tableAbsente({ code: '57P01' }) && !tableAbsente(null));
  });
});

describe('mesure par conversation entière : libellés', () => {
  it('un mot par verdict et par cause, clés égales aux listes fermées de la base', () => {
    assert.deepEqual(Object.keys(MESURE_FIL.verdicts), [...VERDICTS_FIL_BASE]);
    assert.deepEqual(Object.keys(MESURE_FIL.causes), [...CAUSES_ETAPE_BASE]);
  });
});

describe('mesure par conversation entière : rendu', () => {
  it('vide et indisponible : chacun sa phrase, aucun tableau', () => {
    const vide = rendre({ etat: 'vide' });
    assert.ok(vide.includes(MESURE_FIL.vide) && !vide.includes('<table'));
    const panne = rendre({ etat: 'indisponible' });
    assert.ok(panne.includes(MESURE_FIL.indisponible) && !panne.includes('<table'));
  });
  it('lue : date, étiquette, verdicts en mots (jamais le code brut), causes, sujets, évolution ; aucun identifiant de conversation', () => {
    const html = rendre({ etat: 'lue', mesure: mesureFil([RECENTE, ANCIENNE], LIGNES)! });
    const v = visible(html);
    assert.ok(v.includes('ref11') && v.includes('ref10'));
    assert.match(html, /data-verdict="vert"><th scope="row" class="cle-code">Même réponse que l’équipe<\/th><td class="code" data-libelle="Conversations">6<\/td><td class="code" data-libelle="Part">7,7\u202f%<\/td>/);
    assert.match(html, /data-verdict="ecart"><th scope="row" class="cle-code">Répond autrement<\/th><td class="code" data-libelle="Conversations">32<\/td>/);
    for (const code of ['ecart', 'bloque', 'mis_de_cote', 'non_mesurable', 'non_joue', 'chemin_different', 'modele_different']) {
      assert.ok(!v.split('\n').includes(code), `code brut visible : ${code}`);
    }
    assert.match(html, /data-cause="laisse"><th scope="row" class="cle-code">Laissé à l’équipe<\/th><td class="code" data-libelle="Conversations">29<\/td>/);
    assert.match(html, /data-sujet="flux_1"><th scope="row" class="cle-code">Suivi de colis<\/th><td class="code" data-libelle="Conversations">37<\/td>/);
    assert.ok(v.includes(MESURE_FIL.sansSujet));
    assert.match(html, /data-execution="3"><th scope="row" class="cle-code">ref10<\/th>/);
    assert.ok(v.includes(MESURE_FIL.accord(4, 6, '66,7\u202f%')));
    assert.doesNotMatch(html, /fil-|@|data-fil/, 'aucun identifiant ni adresse');
  });
});

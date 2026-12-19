// Écran « Parcours » (flux en blocs) : rendu par react-dom/server (crochet de chargement du JSX, comme lib/enregistrer-reponse-rendu.spec.ts).
// Mutants attendus : phrase « aucune règle nouvelle » retirée, lien d'édition rendu sur une réclamation Futurlog pour l'équipe, lien vers l'écran de
// marche rendu pour l'équipe, mot interdit dans le texte (« flux », « ticket », un code T…), quatre blocs manquants : chacun fait échouer ce fichier.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { PHRASE_SANS_REGLE, actionsDuService, construireFlux } from './flux-blocs.ts';
import type { Lu } from './flux-blocs.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

registerHooks({
  resolve: (s, c, n) => (s === 'server-only' ? { url: 'data:text/javascript,export {}', shortCircuit: true } : n(/^next\/[a-z-]+$/.test(s) ? `${s}.js` : s, c)),
  load: (url, context, nextLoad) => {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

const { EcranFlux } = await import(new URL('../components/flux-blocs.tsx', import.meta.url).href) as { EcranFlux: ComponentType<Record<string, unknown>> };

const lu: Lu = { mode_flux_1: { effective: 'envoi' }, marche_flux_1: { effective: 'arret' }, geste_annulation: { effective: 'confirme' } };
const rendre = (role: 'equipe' | 'admin', r: Lu): string => renderToStaticMarkup(createElement(EcranFlux, { flux: construireFlux(role), actions: actionsDuService(r), r }));
// Texte visible : balises retirées, entités de base rendues.
const texte = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('rendu de l’écran Parcours', () => {
  const equipe = rendre('equipe', lu);
  const admin = rendre('admin', lu);
  it('dit en une phrase qu’aucune règle nouvelle ne se crée ici', () => {
    assert.ok(texte(equipe).includes(PHRASE_SANS_REGLE));
  });
  it('chaque carte porte ses blocs « Quand », « Il répond », et « Le service vérifie » quand il est décrit (jamais une phrase vide)', () => {
    const cartes = equipe.match(/data-code="/g)?.length ?? 0;
    assert.ok(cartes > 100, String(cartes));
    for (const b of ['Quand', 'Il répond']) assert.equal(equipe.match(new RegExp(`data-bloc="${b}"`, 'g'))?.length, cartes, b);
    const decrits = construireFlux('equipe').flatMap((f) => f.modeles).filter((m) => m.verifie.length > 0).length;
    assert.ok(decrits > 0);
    assert.equal(equipe.match(/data-bloc="Le service vérifie"/g)?.length, decrits);
    assert.ok(!texte(equipe).includes('pas encore décrit'));
    assert.ok((equipe.match(/data-bloc="Il fait"/g)?.length ?? 0) > 50);
  });
  it('équipe : aucun lien d’édition sur une réclamation Futurlog, aucun lien vers l’écran de marche ; administration : les deux', () => {
    assert.ok(!/data-lien-modele="F\d"/.test(equipe));
    assert.ok(!equipe.includes('/canvas'));
    assert.ok(/data-lien-modele="F6"/.test(admin));
    assert.ok(admin.includes('href="/canvas#interrupteur-flux_1"'));
    assert.ok(equipe.includes('href="/modeles/T1"'));
  });
  it('positions lues rendues en mots d’équipe ; base illisible : « Illisible » et la phrase qui le dit', () => {
    assert.match(texte(equipe), /Ce sujet : Répond seul · Arrêté/);
    assert.match(texte(equipe), /Annulation de commande : À confirmer/);
    const illisible = rendre('equipe', null);
    assert.ok(illisible.includes('data-illisible'));
    assert.ok(!illisible.includes('Répond seul'));
  });
  it('aucun mot interdit pour l’équipe dans le texte rendu', () => {
    assert.deepEqual(trouverMotsInterdits(texte(equipe)).map((m) => `${m.regle} : ${m.extrait}`), []);
  });
});

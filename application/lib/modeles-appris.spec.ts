// Rendu de la section « Appris par le service » (voie C, components/modeles-appris.tsx) : état en mots, compteurs, variables en mots, Corriger et Couper
// seulement sur un modèle non coupé, retours fermés, aucun mot interdit de l'équipe. Gabarits produits par les vrais contrôles (core/redaction.ts).
// Balisage réel (react-dom/server), aucune base ; données synthétiques.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { controlerRedaction } from '../../core/redaction.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { APPRIS_EQUIPE } from './vocabulaire-repondre.ts';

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
type Vu = { id: number; etat: string; intention: string; socle: string; gabarit: string; version: number; occurrences: number; reemplois: number };
type Props = { modeles: Vu[]; retour: string | null; corriger: (f: FormData) => void; couper: (f: FormData) => void };
const { ModelesAppris } = await import(new URL('../components/modeles-appris.tsx', import.meta.url).href) as { ModelesAppris: ComponentType<Props> };
const rien = (): void => {};
const rendre = (modeles: Vu[], retour: string | null = null): string => renderToStaticMarkup(createElement(ModelesAppris, { modeles, retour, corriger: rien, couper: rien }));
const visible = (html: string): string => html.replace(/<textarea[\s\S]*?<\/textarea>|<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, '\n').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

const gabarit = (corps: string, faits: ('sans_commande' | 'commande_identifiee')[], acte: 'information' | 'question_precision' = 'information'): string => {
  const c = controlerRedaction({ corps, acte, faitsCites: [], disponibles: faits, noms: [] });
  assert.equal(c.issue, 'ok', corps);
  return c.gabarit!;
};
const G1 = gabarit('Nous proposons des formations au rehaussement de cils. Notre équipe vous indique les prochaines sessions dès qu’elles sont ouvertes.', ['sans_commande']);
const G2 = gabarit('Merci pour votre message au sujet de la commande {commande}. Pouvez-vous nous préciser le produit concerné, s’il vous plaît ?', ['commande_identifiee'], 'question_precision');
const MODELES: Vu[] = [
  { id: 1, etat: 'actif', intention: 'hors_perimetre', socle: 'sans_commande', gabarit: G1, version: 1, occurrences: 3, reemplois: 7 },
  { id: 2, etat: 'coupe', intention: 'autre_sav', socle: 'avec_commande', gabarit: G2, version: 2, occurrences: 1, reemplois: 0 },
];

describe('section « Appris par le service »', () => {
  it('vide : la phrase dite, aucune liste', () => {
    const html = rendre([]);
    assert.match(html, /data-modeles-appris/);
    assert.ok(html.includes(APPRIS_EQUIPE.vide));
    assert.doesNotMatch(html, /data-modele-appris=/);
  });
  it('chaque modèle : état en mots, socle, compteurs, variables en mots (jamais une accolade dans le texte montré)', () => {
    const html = rendre(MODELES);
    const v = visible(html);
    assert.ok(v.includes(APPRIS_EQUIPE.etat.actif!) && v.includes(APPRIS_EQUIPE.etat.coupe!));
    assert.ok(v.includes(APPRIS_EQUIPE.compte(3, 7)) && v.includes(APPRIS_EQUIPE.compte(1, 0)));
    assert.ok(v.includes(APPRIS_EQUIPE.socle.sans_commande!) && v.includes(APPRIS_EQUIPE.socle.avec_commande!));
    assert.ok(v.includes('prénom') && v.includes('n° de commande'));
    const sansAide = v.replaceAll(APPRIS_EQUIPE.aide, '');
    assert.doesNotMatch(sansAide, /[{}]/, 'aucune accolade brute hors du champ à corriger et de son aide');
  });
  it('Corriger et Couper seulement sur un modèle non coupé ; Couper exige la case ; Corriger envoie la version vue', () => {
    const html = rendre(MODELES);
    const actif = /<li[^>]*data-modele-appris="1"[\s\S]*?<\/li>/.exec(html)![0];
    const coupe = /<li[^>]*data-modele-appris="2"[\s\S]*?<\/li>/.exec(html)![0];
    assert.ok(actif.includes(APPRIS_EQUIPE.corriger) && actif.includes(APPRIS_EQUIPE.couper));
    assert.match(actif, /name="version" value="1"/);
    assert.match(actif, /<input type="checkbox" required="" name="confirme" value="oui"\/>/);
    assert.ok(!coupe.includes(APPRIS_EQUIPE.corriger) && !coupe.includes(APPRIS_EQUIPE.couper) && !coupe.includes('<form'));
  });
  it('retours : connus dits une fois, inconnu jamais rendu', () => {
    for (const r of Object.keys(APPRIS_EQUIPE.retours)) assert.ok(rendre(MODELES, r).includes(`data-retour-appris="${r}"`), r);
    assert.doesNotMatch(rendre(MODELES, '<script>'), /data-retour-appris/);
  });
  it('aucun mot interdit de l’équipe (rendu et vocabulaire)', () => {
    assert.deepEqual(trouverMotsInterdits(visible(rendre(MODELES, 'refuse'))), []);
    const textes = Object.values(APPRIS_EQUIPE).flatMap((x) => (typeof x === 'string' ? [x] : typeof x === 'function' ? [x(2, 3)] : Object.values(x)));
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});

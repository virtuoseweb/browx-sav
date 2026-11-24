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
import { controlerRedaction, etatApresCorrection } from '../../core/redaction.ts';
import { ETAT_APPRIS_EXPLIQUE } from './modeles-appris-etat.ts';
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
type Vu = { id: number; etat: string; intention: string; socle: string; gabarit: string; version: number; occurrences: number; reemplois: number; pieceNee?: boolean };
type Props = { modeles: Vu[]; retour: string | null; corriger: (f: FormData) => void; couper: (f: FormData) => void; filtre?: 'tous' | 'a_personnaliser' };
const { ModelesAppris, libellesAPersonnaliser } = await import(new URL('../components/modeles-appris.tsx', import.meta.url).href) as
  { ModelesAppris: ComponentType<Props>; libellesAPersonnaliser: (g: string) => string[] };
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
  it('modèles à personnaliser (gabarit à marqueurs accepté par la voie C) : compte en tête, étiquette, libellés à remplir, phrase de non-départ ; coupé jamais compté', () => {
    const G3 = gabarit('Nos formations au rehaussement de cils durent [à personnaliser : durée de la formation]. Notre équipe vous indique le programme et [à personnaliser : lieu des sessions] dès qu’elles sont ouvertes.', ['sans_commande']);
    assert.deepEqual(libellesAPersonnaliser(G3), ['durée de la formation', 'lieu des sessions']);
    const avec: Vu[] = [...MODELES, { id: 3, etat: 'appris', intention: 'hors_perimetre', socle: 'sans_commande', gabarit: G3, version: 1, occurrences: 1, reemplois: 0 },
      { id: 4, etat: 'coupe', intention: 'hors_perimetre', socle: 'sans_commande', gabarit: G3, version: 1, occurrences: 1, reemplois: 0 }];
    const html = rendre(avec);
    assert.match(html, /data-a-personnaliser-total="1"/);
    assert.ok(visible(html).includes(APPRIS_EQUIPE.compteurAPersonnaliser(1)));
    const ligne = (id: number): string => /<li[^>]*data-modele-appris="(\d+)"[\s\S]*?(?=<li[^>]*data-modele-appris=|<\/ul><\/section>)/g[Symbol.matchAll](html).find((m) => m[1] === String(id))![0];
    const l3 = ligne(3);
    assert.match(l3, /data-a-personnaliser="oui"/);
    assert.ok(visible(l3).includes(APPRIS_EQUIPE.etiquetteAPersonnaliser) && visible(l3).includes(APPRIS_EQUIPE.nePartPas));
    assert.match(l3, /<li>durée de la formation<\/li><li>lieu des sessions<\/li>/);
    assert.match(l3, /<span class="rt-a-renseigner" data-a-personnaliser="true">durée de la formation<\/span>/, 'marqueur surligné dans le texte, son libellé seul');
    assert.doesNotMatch(visible(l3).replace(/<textarea[\s\S]*?<\/textarea>/g, ''), /\[à personnaliser/, 'jamais le crochet brut hors du champ à corriger');
    for (const id of [1, 2, 4]) {
      assert.match(ligne(id), /data-a-personnaliser="non"/, String(id));
      assert.ok(!visible(ligne(id)).includes(APPRIS_EQUIPE.nePartPas), String(id));
    }
  });
  it('filtre « À personnaliser » : seules les lignes à personnaliser ; sans aucune, la phrase dite ; filtre inconnu = tous', () => {
    const G3 = gabarit('Nos formations durent [à personnaliser : durée de la formation]. Notre équipe vous indique le programme dès qu’il est prêt.', ['sans_commande']);
    const avec: Vu[] = [...MODELES, { id: 3, etat: 'appris', intention: 'hors_perimetre', socle: 'sans_commande', gabarit: G3, version: 1, occurrences: 1, reemplois: 0 }];
    const filtre = renderToStaticMarkup(createElement(ModelesAppris, { modeles: avec, retour: null, corriger: rien, couper: rien, filtre: 'a_personnaliser' }));
    assert.deepEqual([...filtre.matchAll(/data-modele-appris="(\d+)"/g)].map((m) => m[1]), ['3']);
    assert.match(filtre, /aria-current="page" href="\/modeles\?appris-voir=a-personnaliser#titre-appris"/);
    const aucun = renderToStaticMarkup(createElement(ModelesAppris, { modeles: MODELES, retour: null, corriger: rien, couper: rien, filtre: 'a_personnaliser' }));
    assert.ok(aucun.includes('data-vide-filtre') && aucun.includes(APPRIS_EQUIPE.aucunAPersonnaliser));
    assert.deepEqual([...rendre(avec).matchAll(/data-modele-appris="(\d+)"/g)].map((m) => m[1]), ['1', '2', '3']);
  });
  it('état dit en une phrase sur chaque ligne ; après une correction sans case, le modèle se lit « Essayé en observation » (VOIEC-APPRIS-ACTIVATION)', () => {
    const MARQUE = gabarit('Nos formations ont lieu [à personnaliser : lieu des sessions] et sont présentées sur la page Formations de notre site.', ['sans_commande']);
    const PIECE = gabarit('Merci pour votre message. Notre équipe vérifie votre demande avec attention.', ['sans_commande']);
    const lignes: Vu[] = [...MODELES, { id: 3, etat: 'appris', intention: 'hors_perimetre', socle: 'sans_commande', gabarit: MARQUE, version: 1, occurrences: 1, reemplois: 0 },
      { id: 4, etat: 'appris', intention: 'hors_perimetre', socle: 'sans_commande', gabarit: PIECE, version: 1, occurrences: 1, reemplois: 0 }];
    const html = rendre(lignes);
    const ligne = (id: number): string => /<li[^>]*data-modele-appris="(\d+)"[\s\S]*?(?=<li[^>]*data-modele-appris=|<\/ul><\/section>)/g[Symbol.matchAll](html).find((m) => m[1] === String(id))![0];
    assert.ok(visible(ligne(1)).includes(ETAT_APPRIS_EXPLIQUE.actif));
    assert.ok(visible(ligne(3)).includes(ETAT_APPRIS_EXPLIQUE.aRemplir) && visible(ligne(3)).includes(APPRIS_EQUIPE.etat.appris!));
    assert.ok(visible(ligne(4)).includes(ETAT_APPRIS_EXPLIQUE.piece));
    // Accusé de pièce né inactif AVEC une case : la phrase de la pièce, jamais la promesse d'un essai (il reste à l'écart même corrigé).
    const avecPiece = rendre([{ id: 5, etat: 'appris', intention: 'hors_perimetre', socle: 'sans_commande', gabarit: MARQUE, version: 1, occurrences: 1, reemplois: 0, pieceNee: true }]);
    assert.ok(visible(avecPiece).includes(ETAT_APPRIS_EXPLIQUE.piece) && !visible(avecPiece).includes(ETAT_APPRIS_EXPLIQUE.aRemplir));
    assert.doesNotMatch(ligne(2), /data-etat-explique/, 'coupé : l\'étiquette suffit');
    // Correction de l'équipe sans case (état calculé par le vrai code de la correction) : la ligne rendue dit l'état nouveau.
    const corrige = gabarit('Nos formations ont lieu dans notre centre et sont présentées sur la page Formations de notre site.', ['sans_commande']);
    const etat = etatApresCorrection({ etat: 'appris', gabarit: MARQUE }, corrige, false);
    const apres = renderToStaticMarkup(createElement(ModelesAppris, { modeles: [{ ...lignes[2]!, etat, gabarit: corrige, version: 2 }], retour: 'corrige', corriger: rien, couper: rien }));
    assert.equal(etat, 'actif');
    assert.ok(visible(apres).includes(APPRIS_EQUIPE.etat.actif!) && visible(apres).includes(ETAT_APPRIS_EXPLIQUE.actif));
    assert.ok(visible(apres).includes(`${APPRIS_EQUIPE.retours.corrige} ${ETAT_APPRIS_EXPLIQUE.apresCorrection}`), 'le retour dit où lire l\'état');
    assert.doesNotMatch(apres, /data-a-personnaliser="oui"/);
    assert.ok(!visible(rendre(MODELES, 'coupe')).includes(ETAT_APPRIS_EXPLIQUE.apresCorrection), 'seulement après une correction');
  });
  it('aucun mot interdit de l’équipe (rendu et vocabulaire)', () => {
    assert.deepEqual(trouverMotsInterdits(visible(rendre(MODELES, 'refuse'))), []);
    for (const t of Object.values(ETAT_APPRIS_EXPLIQUE)) assert.deepEqual(trouverMotsInterdits(t), [], t);
    const textes = Object.values(APPRIS_EQUIPE).flatMap((x) => (typeof x === 'string' ? [x] : typeof x === 'function' ? [x(2, 3)] : Object.values(x)));
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});

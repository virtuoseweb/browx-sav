// Rendu de la section « Autres réponses types » (catalogue H10, tranche 3a, components/catalogue-modeles.tsx) sur les vrais gabarits de templates/ :
// familles, filtre « À compléter » et son compteur, valeurs manquantes en mots simples, jamais un code ni un marqueur brut. Balisage réel
// (react-dom/server), aucune base.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { fichierDuModele, lireMd } from '../../core/modeles.ts';
import type { CodeModele } from '../../core/modeles.ts';
import { MODELES_CATALOGUE } from '../../core/catalogue-modeles.ts';
import { CODES_CATALOGUE_EQUIPE, aCompleter, decouperBloc, estACompleter, remplirMarqueurs } from './modeles.ts';
import { CATALOGUE_EQUIPE, REPONSES_TYPES, VALEURS_EQUIPE } from './vocabulaire-equipe.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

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
type Ligne = { code: string; manque: ReturnType<typeof aCompleter>; quand: string };
type Props = { lignes: Ligne[]; filtre: 'tous' | 'a_completer' };
const { Catalogue } = await import(new URL('../components/catalogue-modeles.tsx', import.meta.url).href) as { Catalogue: ComponentType<Props> };
const rendre = (p: Props): string => renderToStaticMarkup(createElement(Catalogue, p));

const corpsDe = (code: string): string => decouperBloc(lireMd(fichierDuModele(code as CodeModele)))!.corps;
const lignes = (remplir: Record<string, Record<string, string>> = {}): Ligne[] => CODES_CATALOGUE_EQUIPE.map((code) => {
  const corps = remplir[code] ? remplirMarqueurs(corpsDe(code), remplir[code]!) : corpsDe(code);
  return { code, manque: aCompleter(code, corps), quand: REPONSES_TYPES.texteOrigine };
});
const zone = MODELES_CATALOGUE.find((m) => m.nomRegistre === 'LIVRAISON_ZONE_OUI')!;
const nb = (html: string, motif: RegExp): number => (html.match(motif) ?? []).length;

describe('section « Autres réponses types »', () => {
  const toutes = lignes();
  const n = toutes.filter((l) => estACompleter(l.manque)).length;

  it('« Toutes » : chaque réponse du catalogue une fois, rangée sous une famille nommée ; le compteur dit le nombre à compléter', () => {
    const html = rendre({ lignes: toutes, filtre: 'tous' });
    assert.equal(nb(html, /data-reponse="/g), CODES_CATALOGUE_EQUIPE.length);
    for (const c of CODES_CATALOGUE_EQUIPE) assert.equal(nb(html, new RegExp(`data-reponse="${c}"`, 'g')), 1, c);
    const texte = html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'");
    for (const nom of Object.values(CATALOGUE_EQUIPE.familles)) assert.ok(texte.includes(nom), nom);
    assert.ok(n > 0);
    assert.ok(html.includes(`data-a-completer-total="${n}"`) && html.includes(CATALOGUE_EQUIPE.compteur(n)));
    assert.equal(nb(html, /data-a-completer="oui"/g), n);
  });

  it('« À compléter » : seules les réponses incomplètes, chacune avec ce qu\'il manque en mots ; jamais un code ni un marqueur brut à l\'écran', () => {
    const html = rendre({ lignes: toutes, filtre: 'a_completer' });
    assert.equal(nb(html, /data-reponse="/g), n);
    assert.equal(nb(html, /data-a-completer="non"/g), 0);
    assert.equal(nb(html, /data-manques="/g), n);
    const desc = zone.valeurs.find((v) => v.nom === 'zone_livree')!.description;
    const texte = html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    assert.ok(texte.includes(`${desc}, ${CATALOGUE_EQUIPE.dansLeTexte}`), desc);
    // Parcours réel (2026-11-18, défaut 6) : jamais deux parenthèses de suite (« (…) (à écrire…) ») ni le mot « préposition ».
    assert.ok(!/\)\s*\(/.test(texte), 'parenthèses doublées');
    for (const m of MODELES_CATALOGUE) for (const v of m.valeurs) assert.ok(!/préposition/i.test(v.description), `${m.code} ${v.nom}`);
    assert.ok(texte.includes(CATALOGUE_EQUIPE.plusTardListe));
    assert.ok(!/A_RENSEIGNER|\{[a-z_]+\}/.test(texte));
    assert.ok(!/\bT\d{1,3}\b/.test(texte), 'aucun code à l\'écran');
  });

  // Revue de la tranche 3a : une valeur de condition (pas encore saisissable ici) ne garde jamais une réponse « à compléter ».
  it('une valeur remplie fait sortir la réponse de « À compléter » ; ses valeurs de condition restent listées à part, « par Simon »', () => {
    const avant = rendre({ lignes: toutes, filtre: 'a_completer' });
    assert.ok(avant.includes(`data-manques="${zone.code}"`));
    const remplies = lignes({ [zone.code]: { zone_livree: 'en Belgique' } });
    assert.ok(!rendre({ lignes: remplies, filtre: 'a_completer' }).includes(`data-reponse="${zone.code}"`));
    const tous = rendre({ lignes: remplies, filtre: 'tous' });
    const ligne = tous.slice(tous.indexOf(`data-reponse="${zone.code}"`), tous.indexOf('</li>', tous.indexOf(`data-plus-tard="${zone.code}"`)));
    assert.ok(ligne.includes('data-a-completer="non"'));
    assert.ok(ligne.includes(CATALOGUE_EQUIPE.plusTardListe));
    assert.ok(!ligne.includes(CATALOGUE_EQUIPE.dansLeTexte));
    assert.ok(tous.includes(CATALOGUE_EQUIPE.compteur(n - 1)));
  });

  it('filtre : contrôle segmenté du design (nav.segmente), le choix courant marqué aria-current', () => {
    for (const filtre of ['tous', 'a_completer'] as const) {
      const html = rendre({ lignes: toutes, filtre });
      assert.match(html, /<nav class="segmente"/);
      assert.equal(nb(html, /aria-current="page"/g), 1);
      assert.match(html, new RegExp(`aria-current="page" href="/modeles${filtre === 'tous' ? '#' : '\\?voir=a-completer#'}titre-catalogue"`));
    }
  });

  it('aucune réponse à compléter : le compteur le dit, la liste filtrée est vide', () => {
    const vides = toutes.map((l) => ({ ...l, manque: { texte: [], condition: [], aVerifier: [], revoir: [] } }));
    const html = rendre({ lignes: vides, filtre: 'a_completer' });
    assert.ok(html.includes(CATALOGUE_EQUIPE.compteur(0)));
    assert.equal(nb(html, /data-reponse="/g), 0);
  });

  it('mots de l\'équipe : le texte rendu, chaque description de valeur et les libellés H10 passent le filtre (aucun mot technique)', () => {
    const rendu = rendre({ lignes: toutes, filtre: 'a_completer' }).replace(/<[^>]+>/g, '\n').replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
    assert.deepEqual(trouverMotsInterdits(rendu), []);
    const textes = MODELES_CATALOGUE.flatMap((m) => m.valeurs.map((v) => v.description));
    const libelles = (o: unknown): string[] => typeof o === 'string' ? [o] : typeof o === 'function' ? [String((o as (a: number, b: string) => string)(2, '3 mars'))]
      : o !== null && typeof o === 'object' ? Object.values(o).flatMap(libelles) : [];
    for (const t of [...textes, ...libelles(CATALOGUE_EQUIPE), ...libelles(VALEURS_EQUIPE)]) assert.deepEqual(trouverMotsInterdits(t), [], t);
    // Revue de la tranche 3a : vocabulaire de construction absent des descriptions (corpus, nom masqué, « le code », modèle dupliqué, date interne).
    for (const t of textes) assert.doesNotMatch(t, /corpus|masqu|\ble code\b|dupliqu|\b\d{1,2}\/\d{1,2}\b|registre|tranche/i, t);
  });
});

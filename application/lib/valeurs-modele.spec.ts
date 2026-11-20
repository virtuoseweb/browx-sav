// Lot V (H12 a) : rendu des valeurs proposées (components/valeurs-modele.tsx) et de leur effet sur le catalogue (components/catalogue-modeles.tsx), sur
// les vraies valeurs du dépôt (store/valeurs-proposees.json) et les vrais gabarits. Balisage réel (react-dom/server), aucune base.
// Mutants attendus : marque « À compléter » avant « À revoir » ; compteur « À vérifier » faux ; « C'est juste » absent d'une valeur proposée ; champ de
// l'éditeur gardé pour une valeur qui a une ligne ; liste des manques non triée ; champ proposé pour une pièce jointe : chacun fait échouer ce fichier.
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
import { codesDeValeur, valeursVides } from '../../core/valeurs.ts';
import type { LigneValeur } from '../../core/valeurs.ts';
import { CODES_CATALOGUE_EQUIPE, aCompleter, decouperBloc, estAVerifier, marqueDe } from './modeles.ts';
import { CATALOGUE_EQUIPE, REPONSES_TYPES, VALEURS_EQUIPE } from './vocabulaire-equipe.ts';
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
const charger = (chemin: string) => import(new URL(chemin, import.meta.url).href);
const { RangeesValeurs, ValeursManquantes } = await charger('../components/valeurs-modele.tsx') as Record<string, ComponentType<Record<string, unknown>>>;
const { Catalogue } = await charger('../components/catalogue-modeles.tsx') as { Catalogue: ComponentType<Record<string, unknown>> };

const maintenant = new Date('2026-11-20T10:00:00Z');
const JSON_VALEURS = (JSON.parse(readFileSync(new URL('../../store/valeurs-proposees.json', import.meta.url), 'utf8')) as {
  valeurs: { cle: string; valeur: LigneValeur['valeur']; confiance: 'sur' | 'probable'; sources: LigneValeur['sources'] }[] }).valeurs;
const ligne = (v: (typeof JSON_VALEURS)[number], plus: Partial<LigneValeur> = {}): LigneValeur => ({
  cle: v.cle, valeur: v.valeur, origine: 'delegation', confiance: v.confiance, sources: v.sources, poseePar: 'service', poseeLe: maintenant,
  verifieePar: null, verifieeLe: null, relueLe: maintenant, perimeeLe: null, motifPeremption: null, version: 1, ...plus,
});
const LIGNES = JSON_VALEURS.map((v) => ligne(v));
// Montant de T76 : plus proposé par le service (V9) ; ligne de test seulement, posée comme une proposition à vérifier pour éprouver l'écran.
const TARIF = ligne({ cle: 'tarif_livraison_zone', valeur: '14,99 €', confiance: 'probable',
  sources: [{ type: 'web', url: 'https://browxprofessionnel.com/policies/shipping-policy', extrait: 'Union Européenne : 14,99 €', lu_le: '2026-11-19' }] });
const AVEC_TARIF = [...LIGNES, TARIF];
const corpsDe = (code: string): string => decouperBloc(lireMd(fichierDuModele(code as CodeModele)))!.corps;
const catalogue = (lignes: readonly LigneValeur[]) => CODES_CATALOGUE_EQUIPE.map((code) => ({ code, manque: aCompleter(code, corpsDe(code), lignes, maintenant), quand: REPONSES_TYPES.texteOrigine }));
const texte = (html: string): string => html.replace(/<[^>]+>/g, '\n').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const nb = (html: string, motif: RegExp): number => (html.match(motif) ?? []).length;

describe('catalogue avec les valeurs proposées du dépôt', () => {
  const lignes = catalogue(LIGNES);
  const nv = lignes.filter((l) => estAVerifier(l.manque)).length;

  it('compteur « À vérifier » : les réponses qui portent une valeur proposée sans « C\'est juste », dites dans la phrase du compteur', () => {
    const attendu = new Set(LIGNES.flatMap((l) => codesDeValeur(l.cle)).filter((c) => CODES_CATALOGUE_EQUIPE.includes(c))).size;
    assert.ok(nv > 0);
    assert.equal(nv, attendu);
    const html = renderToStaticMarkup(createElement(Catalogue, { lignes, filtre: 'tous' }));
    assert.ok(html.includes(`data-a-verifier-total="${nv}"`));
    assert.ok(texte(html).includes(CATALOGUE_EQUIPE.compteurAVerifier(nv).trim()));
  });

  // Parcours réel du lot V (défaut 4) : lecture des valeurs en panne, le compteur le dit ; jamais « 0 » ni silence.
  it('lecture des valeurs en panne : le compteur dit la panne, aucun total « à vérifier »', () => {
    const html = renderToStaticMarkup(createElement(Catalogue, { lignes: catalogue([]), filtre: 'tous', valeursIllisibles: true }));
    assert.ok(html.includes('data-a-verifier-total="illisible"'));
    assert.ok(texte(html).includes(VALEURS_EQUIPE.lectureEnPanne));
    assert.deepEqual(trouverMotsInterdits(texte(html)), []);
    const sain = renderToStaticMarkup(createElement(Catalogue, { lignes: catalogue([]), filtre: 'tous' }));
    assert.ok(!texte(sain).includes(VALEURS_EQUIPE.lectureEnPanne));
  });

  it('compteur « À vérifier » distinct de « À compléter » : une seule réponse à vérifier, aucune à compléter', () => {
    const seule = lignes.map((l, i) => ({ ...l, manque: { texte: [], condition: [], aVerifier: i === 0 ? ['contenu_lot'] : [], revoir: [] } }));
    const html = renderToStaticMarkup(createElement(Catalogue, { lignes: seule, filtre: 'tous' }));
    assert.ok(html.includes('data-a-completer-total="0" data-a-verifier-total="1"'));
    assert.ok(texte(html).includes(`${CATALOGUE_EQUIPE.compteur(0)}${CATALOGUE_EQUIPE.compteurAVerifier(1)}`));
  });

  it('filtre « À vérifier » : seules ces réponses ; aucune phrase ne dit qu\'une réponse peut partir', () => {
    const html = renderToStaticMarkup(createElement(Catalogue, { lignes, filtre: 'a_verifier' }));
    assert.equal(nb(html, /data-reponse="/g), nv);
    assert.match(html, /aria-current="page" href="\/modeles\?voir=a-verifier#titre-catalogue"/);
    assert.doesNotMatch(texte(html), /peut partir|part seule|prête? à partir/i);
    assert.deepEqual(trouverMotsInterdits(texte(html)), []);
  });

  it('filtre « À vérifier » : une réponse dont la seule valeur est à revoir y figure, marquée « À revoir »', () => {
    const t78 = LIGNES.map((l) => (l.cle === 'contenu_lot' || l.cle === 'produit_lot' ? { ...l, perimeeLe: maintenant, motifPeremption: 'source_changee' as const } : l));
    const lg = catalogue(t78);
    assert.deepEqual(lg.find((l) => l.code === 'T78')!.manque.aVerifier, []);
    const html = renderToStaticMarkup(createElement(Catalogue, { lignes: lg, filtre: 'a_verifier' }));
    assert.match(html, /data-reponse="T78"[^>]*data-marque="a_revoir"/);
  });

  it('une seule marque par ligne, la plus urgente : à revoir avant à compléter, à compléter avant valeur proposée', () => {
    const t76 = 'T76';
    // T76 : tarif_livraison_zone proposé (montant, vérification obligatoire : non utilisable), tarif_livraison_iles vide : à compléter et à vérifier.
    const avant = catalogue(AVEC_TARIF).find((l) => l.code === t76)!;
    assert.equal(marqueDe(avant.manque), 'a_completer');
    assert.ok(estAVerifier(avant.manque));
    const perimee = AVEC_TARIF.map((l) => (l.cle === 'tarif_livraison_zone' ? { ...l, perimeeLe: maintenant, motifPeremption: 'source_changee' as const } : l));
    const apres = catalogue(perimee).find((l) => l.code === t76)!;
    assert.equal(marqueDe(apres.manque), 'a_revoir');
    const html = renderToStaticMarkup(createElement(Catalogue, { lignes: catalogue(perimee), filtre: 'tous' }));
    const li = new RegExp(`<li data-reponse="${t76}"[^>]*data-marque="a_revoir"[\\s\\S]*?</li>`).exec(html)?.[0] ?? '';
    assert.ok(li.includes(CATALOGUE_EQUIPE.aRevoir));
    assert.ok(!li.includes(`>${CATALOGUE_EQUIPE.aCompleter}<`));
    for (const l of catalogue(perimee)) assert.equal(nb(html.split(`data-reponse="${l.code}"`)[1]?.split('data-reponse=')[0] ?? '', /class="marqueur/g) <= 1, true, l.code);
  });
});

describe('rangées des valeurs sur la page d\'une réponse type', () => {
  const qui = (a: string) => (a === 'myriam@example.test' ? 'Myriam' : a);
  const pour = (code: string) => AVEC_TARIF.filter((l) => codesDeValeur(l.cle).includes(code));

  it('valeur proposée : marque « proposée », source en mots avec son lien, « C\'est juste », champ prérempli, retrait avec case', () => {
    const l = LIGNES.find((x) => x.cle === 'titres_livraison_express')!;
    const code = codesDeValeur(l.cle)[0]!;
    const html = renderToStaticMarkup(createElement(RangeesValeurs, { code, lignes: [l], qui, retour: null, maintenant }));
    const t = texte(html);
    assert.ok(t.includes(VALEURS_EQUIPE.proposee));
    assert.ok(t.includes(VALEURS_EQUIPE.sourcePolitique));
    assert.match(html, /href="https:\/\/browxprofessionnel\.com\/policies\/shipping-policy"/);
    assert.ok(t.includes(VALEURS_EQUIPE.cEstJuste));
    assert.ok(t.includes(VALEURS_EQUIPE.nePlusUtiliser));
    assert.match(html, /<input type="checkbox"[^>]*required=""[^>]*name="confirme"/);
    assert.ok(html.includes('Livraison Express à Domicile en 24h à 48h (HORS WEEKEND)'));
    assert.match(html, /id="valeur-titres_livraison_express"/);
    // La valeur elle-même est un intitulé exact du site (capitales comprises) : seuls nos mots passent le filtre.
    assert.deepEqual(trouverMotsInterdits(texte(html.replace(/<textarea[^>]*>[^<]*<\/textarea>/g, ''))), []);
  });

  it('montant : « À confirmer avant tout usage » tant que personne n\'a dit « C\'est juste » ; vérifiée : le nom et la date, plus de bouton', () => {
    const l = TARIF;
    const sans = renderToStaticMarkup(createElement(RangeesValeurs, { code: 'T76', lignes: [l], qui, retour: null, maintenant }));
    assert.match(sans, /data-verification-obligatoire/);
    const verifiee = { ...l, verifieePar: 'myriam@example.test', verifieeLe: maintenant, version: 2 };
    const avec = renderToStaticMarkup(createElement(RangeesValeurs, { code: 'T76', lignes: [verifiee], qui, retour: null, maintenant }));
    assert.doesNotMatch(avec, /data-verification-obligatoire/);
    assert.ok(!texte(avec).includes(VALEURS_EQUIPE.cEstJuste));
    assert.ok(texte(avec).includes('Myriam'));
    assert.match(avec, /data-etat="etat-envoi"/);
  });

  it('valeur à revoir : marque d\'échec, « C\'est juste » proposé à nouveau', () => {
    const l = { ...LIGNES[0]!, perimeeLe: maintenant, motifPeremption: 'source_changee' as const, verifieePar: 'myriam@example.test', verifieeLe: maintenant };
    const html = renderToStaticMarkup(createElement(RangeesValeurs, { code: codesDeValeur(l.cle)[0]!, lignes: [l], qui, retour: null, maintenant }));
    assert.match(html, /data-etat="etat-echec"/);
    assert.ok(texte(html).includes(VALEURS_EQUIPE.cEstJuste));
  });

  it('message de retour : seulement sous la valeur concernée, en mots', () => {
    const code = 'T76';
    const html = renderToStaticMarkup(createElement(RangeesValeurs, { code, lignes: pour(code), qui, retour: { cle: 'tarif_livraison_zone', issue: 'version_changee' }, maintenant }));
    assert.equal(nb(html, /data-retour-valeur=/g), 1);
    assert.ok(texte(html).includes(VALEURS_EQUIPE.retour.version_changee!));
  });

  // Revue adverse du lot V (V1) : une confirmation de plus de 7 jours, sans relecture, ne sert plus ; la rangée le dit et redonne « C'est juste ».
  it('confirmée il y a plus de 7 jours sans relecture : « à confirmer de nouveau », bouton « C\'est juste » rendu', () => {
    const l = LIGNES.find((x) => x.cle === 'contenu_lot')!;
    const vieille = { ...l, relueLe: null, verifieePar: 'myriam@example.test', verifieeLe: new Date(maintenant.getTime() - 8 * 86_400_000), version: 2 };
    const html = renderToStaticMarkup(createElement(RangeesValeurs, { code: 'T78', lignes: [vieille], qui, retour: null, maintenant }));
    assert.ok(texte(html).includes(VALEURS_EQUIPE.cEstJuste));
    assert.match(html, /data-etat="etat-brouillon"/);
    assert.doesNotMatch(texte(html), /Vérifiée par/);
    const recente = { ...vieille, verifieeLe: new Date(maintenant.getTime() - 2 * 86_400_000) };
    const ok = renderToStaticMarkup(createElement(RangeesValeurs, { code: 'T78', lignes: [recente], qui, retour: null, maintenant }));
    assert.ok(!texte(ok).includes(VALEURS_EQUIPE.cEstJuste));
  });

  // V6 : une issue forgée dans l'adresse (« constructor », « toString ») ne rend rien ; une issue connue est focalisable (tabIndex).
  it('retour forgé dans l\'adresse : rien n\'est rendu, aucune erreur', () => {
    for (const issue of ['constructor', 'toString', '__proto__', 'inconnue']) {
      const html = renderToStaticMarkup(createElement(RangeesValeurs, { code: 'T76', lignes: pour('T76'), qui, retour: { cle: 'tarif_livraison_zone', issue }, maintenant }));
      assert.equal(nb(html, /data-retour-valeur=/g), 0, issue);
    }
    const bon = renderToStaticMarkup(createElement(RangeesValeurs, { code: 'T76', lignes: pour('T76'), qui, retour: { cle: 'tarif_livraison_zone', issue: 'verifiee' }, maintenant }));
    assert.match(bon, /tabindex="-1"[^>]*data-retour-valeur="verifiee"|data-retour-valeur="verifiee"[^>]*tabindex="-1"/i);
  });

  it('aucune ligne : rien n\'est rendu', () => {
    assert.equal(renderToStaticMarkup(createElement(RangeesValeurs, { code: 'T76', lignes: [], qui, retour: null, maintenant })), '');
  });
});

describe('« Ce qu\'il me manque pour répondre seule »', () => {
  const vides = valeursVides(new Set(LIGNES.map((l) => l.cle)));
  const html = renderToStaticMarkup(createElement(ValeursManquantes, { vides, retour: null }));

  it('une entrée par valeur vide, triée par demandes passées décroissantes', () => {
    assert.equal(nb(html, /data-valeur-vide="/g), vides.length);
    const demandes = [...html.matchAll(/data-demandes="(\d+)"/g)].map((m) => Number(m[1]));
    assert.deepEqual(demandes, [...demandes].sort((a, b) => b - a));
  });

  it('un champ pour chaque valeur saisissable, aucun pour une pièce jointe ni une réponse retirée', () => {
    for (const v of vides) {
      const li = new RegExp(`data-valeur-vide="${v.cle}"[\\s\\S]*?</li>`).exec(html)![0];
      assert.equal(/name="valeur"/.test(li), v.saisissable, v.cle);
    }
    assert.ok(vides.some((v) => !v.saisissable));
  });

  // V5 : chaque champ est nommé par le titre de SA valeur (aria-labelledby vers un id propre à la clé), jamais par une aide commune seule.
  it('chaque champ porte le nom de sa valeur', () => {
    const champs = [...html.matchAll(/<(?:input|textarea)[^>]*name="valeur"[^>]*>/g)].map((m) => m[0]);
    assert.ok(champs.length > 0);
    for (const c of champs) {
      const ids = /aria-labelledby="([^"]+)"/.exec(c)?.[1]?.split(' ') ?? [];
      assert.ok(ids[0]?.startsWith('nom-valeur-'), c);
      assert.ok(html.includes(`id="${ids[0]}"`), ids[0]);
    }
    assert.equal(new Set(champs.map((c) => /aria-labelledby="([^"]+)"/.exec(c)![1])).size, champs.length);
  });

  it('mots de l\'équipe seulement', () => {
    assert.deepEqual(trouverMotsInterdits(texte(html)), []);
    assert.doesNotMatch(texte(html), /A_RENSEIGNER|\bT\d{2}\b/);
  });
});

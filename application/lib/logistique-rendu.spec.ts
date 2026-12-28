// Pages « Stocks » et « Colis revenus » (STOCKS-RETOURS-1202) par le RENDU RÉEL : les server components rendus par react-dom/server sur une base locale
// jetable (SAV_TEST_DATABASE_URL, migrée), remplie par les vraies écritures du relevé (store/logistique.ts garderRetours, remplacerStocks). Seuls la base de
// l'application (lib/base.ts) et `server-only` sont remplacés. Aucun appel réseau (fetch global rejeté). Données fictives ; sans base, ce fichier ne fait rien.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { garderRetours, remplacerStocks, remplacerVariantes, retoursDesCommandes } from '../../store/logistique.ts';
import { compterRetoursEnCours } from './logistique.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
let reelle: Base | null = null;
let appelsReseau = 0;
(globalThis as unknown as Record<string, unknown>).__logistique = { base: () => { if (reelle === null) throw new Error('base lue'); return reelle; } };
registerHooks({
  resolve(specifier, context, suite) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
    if (specifier === 'next/link') return suite('next/link.js', context);
    if (specifier.endsWith('/lib/base.ts')) return { url: `data:text/javascript,${encodeURIComponent('export const base = (...a) => globalThis.__logistique.base(...a);')}`, shortCircuit: true };
    return suite(specifier, context);
  },
  load(url, context, suite) {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return suite(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
const fetchOrigine = globalThis.fetch;
globalThis.fetch = (async () => { appelsReseau += 1; throw new Error('réseau interdit'); }) as typeof fetch;

type Page = { default: (p: { searchParams: Promise<Record<string, string>> }) => Promise<unknown> };
const stocks = (await import(new URL('../app/(app)/stocks/page.tsx', import.meta.url).href)) as Page;
const retours = (await import(new URL('../app/(app)/colis-revenus/page.tsx', import.meta.url).href)) as Page;
const composants = (await import(new URL('../components/retour-commande.tsx', import.meta.url).href)) as typeof import('../components/retour-commande.tsx');
const rendre = async (p: Page, q: Record<string, string> = {}): Promise<string> => renderToStaticMarkup((await p.default({ searchParams: Promise.resolve(q) })) as never);
const lignes = (html: string, attr: string): string[] => [...html.matchAll(new RegExp(`${attr}="([^"]*)"`, 'g'))].map((m) => m[1]!);
const texte = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&amp;/g, (x) => (x === '&amp;' ? '&' : "'")).replace(/\s+/g, ' ');

const MAINTENANT = new Date();
const jours = (n: number) => new Date(MAINTENANT.getTime() - n * 86_400_000);
const L = (q: number, a: number) => [{ codeProduit: 'LL0000001', quantiteRevenue: q, quantiteAbimee: a, motifCode: 'R1', motifLibelle: 'Ne convient pas' }];

describe('pages « Stocks » et « Colis revenus » rendues pour de vrai', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let demande = 0;
  before(async () => {
    base = ouvrir(URL_BASE!);
    reelle = base;
    await base.sql`truncate retours_futurlog, stocks_futurlog`;
    await base.sql`delete from curseurs where cle like 'futurlog:%'`;
  });
  after(async () => {
    globalThis.fetch = fetchOrigine;
    await base?.fermer();
  });

  it('jamais lus : chaque page dit que rien n\'a encore été lu, sans tableau', async () => {
    for (const p of [stocks, retours]) {
      const html = await rendre(p);
      assert.match(html, /data-derniere-lecture="jamais"/);
      assert.match(texte(html), /pas encore lu/);
      assert.doesNotMatch(html, /<table/);
    }
  });

  it('Stocks : tri par disponible, pastilles Rupture et Bas, filtre « Ruptures seulement », recherche, date de lecture, lots dépliables', async () => {
    const lot = [{ numero: 'L2026-11', quantite: 15, dateLimite: '2027-06-30T00:00:00' }];
    await remplacerStocks(base.db, [
      { code: 'LL0000003', codeBarre: '3700000000031', disponible: 40, reserve: 0, lots: lot },
      { code: 'LL0000001', codeBarre: null, disponible: 0, reserve: 2, lots: [] },
      { code: 'LL0000002', codeBarre: null, disponible: 3, reserve: 0, lots: [] },
      { code: 'XX0000009', codeBarre: null, disponible: -1, reserve: 0, lots: [] },
    ], jours(0.1));
    const html = await rendre(stocks);
    assert.deepEqual(lignes(html, 'data-stock'), ['XX0000009', 'LL0000001', 'LL0000002', 'LL0000003']);
    assert.deepEqual(lignes(html, 'data-pastille'), ['rupture', 'rupture', 'bas']);
    assert.match(html, /data-ruptures="2"/);
    assert.match(html, /data-lots="1"/);
    assert.match(texte(html), /À vendre avant 30\/06\/2027/);
    assert.match(texte(html), /Lu à l’entrepôt \d{2}\/\d{2}\/\d{4}/);
    assert.doesNotMatch(html, /data-lecture-ancienne/);
    assert.deepEqual(lignes(await rendre(stocks, { ruptures: 'oui' }), 'data-stock'), ['XX0000009', 'LL0000001']);
    assert.deepEqual(lignes(await rendre(stocks, { q: '3700000000031' }), 'data-stock'), ['LL0000003']);
    assert.deepEqual(lignes(await rendre(stocks, { tri: 'code' }), 'data-stock'), ['LL0000001', 'LL0000002', 'LL0000003', 'XX0000009']);
    assert.match(await rendre(stocks, { q: 'rien' }), /Aucun produit ne correspond/);
    assert.deepEqual(trouverMotsInterdits(texte(html)), []);
  });

  it('Stocks avec les noms de la boutique (NOMS-PRODUITS-SKU-1202) : nom et variante, lien vers la fiche seulement si elle existe, « non relié à la boutique », recherche par nom', async () => {
    await base.sql`truncate variantes_shopify`;
    await base.sql`delete from curseurs where cle = 'shopify:variantes'`;
    await base.sql`delete from catalogue_produits where produit_id in (101, 102)`;
    // Avant tout relevé de variantes : la page dit que les noms ne sont pas lus, aucun « non relié » par ligne.
    const avant = await rendre(stocks);
    assert.match(avant, /data-noms-absents/);
    assert.doesNotMatch(avant, /data-non-relie|data-nom-produit/);
    await base.sql`insert into catalogue_produits (produit_id, titre, lu_le) values (101, 'Sérum fictif', now())`;
    await remplacerVariantes(base.db, [
      { varianteId: 1, sku: 'll0000001 ', titreVariante: '30 ml', produitId: 101, titreProduit: 'Sérum fictif', statut: 'ACTIVE' },
      { varianteId: 2, sku: 'LL0000002', titreVariante: null, produitId: 102, titreProduit: 'Colle fictive', statut: 'ACTIVE' },
    ], jours(0.05));
    const html = await rendre(stocks);
    assert.doesNotMatch(html, /data-noms-absents/);
    assert.match(html, /data-noms-lus=/);
    assert.deepEqual(lignes(html, 'data-nom-produit'), ['101', '102']);
    assert.match(texte(html), /Sérum fictif · 30 ml/);
    // Lien : la fiche du produit 101 existe au catalogue, pas la 102 (sans elle la page du produit rend 404).
    assert.deepEqual(lignes(html, 'href').filter((h) => h.startsWith('/business/produits/')), ['/business/produits/p%3A101']);
    assert.doesNotMatch(texte(html), /pas encore relié/);
    // Les codes sans variante (XX0000009) disent « non relié à la boutique ».
    assert.deepEqual(lignes(html, 'data-stock').length, 4);
    assert.equal((html.match(/data-non-relie/g) ?? []).length, 2);
    assert.match(texte(html), /non relié à la boutique/);
    assert.deepEqual(lignes(await rendre(stocks, { q: 'serum 30' }), 'data-stock'), ['LL0000001']);
    assert.deepEqual(lignes(await rendre(stocks, { q: 'colle' }), 'data-stock'), ['LL0000002']);
    assert.deepEqual(trouverMotsInterdits(texte(html)), []);
    await base.sql`truncate variantes_shopify`;
    await base.sql`delete from curseurs where cle = 'shopify:variantes'`;
    await base.sql`delete from catalogue_produits where produit_id = 101`;
  });

  it('Colis revenus : états en mots d\'équipe, tri par date de retour décroissante, lien commande et demande, articles, filtre par état ; lecture ancienne dite', async () => {
    const [d] = await base.sql`insert into dossiers (commande, etat) values ('#29801', 'AUTO') returning id`;
    demande = d!.id as number;
    await garderRetours(base.db, [
      { commande: '#29801', etat: 'x', codeEtat: 300, annonceLe: jours(20), revenuLe: jours(5), transporteur: 'Colissimo retour', numeroSuivi: '8R000000001', lignes: L(2, 1) },
      { commande: '#29802', etat: 'x', codeEtat: 200, annonceLe: jours(2), revenuLe: null, transporteur: 'COL_RET', numeroSuivi: null, lignes: L(1, 0) },
      { commande: '#29803', etat: 'x', codeEtat: 215, annonceLe: jours(10), revenuLe: jours(1), transporteur: null, numeroSuivi: '8R000000003', lignes: [] },
    ], jours(2));
    const html = await rendre(retours);
    assert.deepEqual(lignes(html, 'data-retour'), ['#29803', '#29801', '#29802']);
    assert.deepEqual(lignes(html, 'data-etat-retour'), ['livre', 'en_stock', 'annonce']);
    const t = texte(html);
    for (const m of ['Retour livré à l’entrepôt', 'Remis en stock', 'Retour annoncé', '2 articles reçus, dont 1 abîmé', 'pas encore', 'non précisé']) assert.ok(t.includes(m), m);
    assert.doesNotMatch(t, /COL_RET/, 'un code de transporteur n\'est jamais montré à l\'équipe');
    assert.match(html, /href="\/commandes\/29801"/);
    assert.match(html, new RegExp(`href="/dossiers/${demande}"`));
    assert.equal([...html.matchAll(/href="\/dossiers\/\d+"/g)].length, 1, 'une seule demande liée');
    assert.match(html, /data-lecture-ancienne/, 'relevé de plus d\'un jour : dit');
    assert.deepEqual(lignes(await rendre(retours, { etat: 'en-stock' }), 'data-retour'), ['#29801']);
    assert.deepEqual(lignes(await rendre(retours, { q: '29802' }), 'data-retour'), ['#29802']);
    assert.deepEqual(trouverMotsInterdits(t), []);
    assert.equal(appelsReseau, 0);
  });
  it('fiches (RETOURS-FICHE-1202) : la colonne, le bloc d\'une commande et « N retours en cours » lisent les retours gardés par le seul n° de commande, dans les mots de l\'équipe', async () => {
    const lus = await retoursDesCommandes(base.db, ['29802', '#29801', ' 29803 ', '#29999']);
    assert.deepEqual([...lus.keys()].sort(), ['#29801', '#29802', '#29803']);
    const annonce = texte(renderToStaticMarkup(composants.CelluleRetour({ numero: '#29802', retours: lus.get('#29802') })));
    const htmlAnnonce = renderToStaticMarkup(composants.CelluleRetour({ numero: '#29802', retours: lus.get('#29802') }));
    assert.match(htmlAnnonce, /data-etat-retour="annonce"/);
    assert.ok(annonce.includes('Retour annoncé') && annonce.includes('pas encore revenu'), annonce);
    assert.match(htmlAnnonce, /href="\/colis-revenus\?q=29802"/);
    const stock = texte(renderToStaticMarkup(composants.CelluleRetour({ numero: '#29801', retours: lus.get('#29801') })));
    assert.match(stock, /✓ Remis en stock revenu le \d{2}\/\d{2}\/\d{4}/);
    assert.equal(renderToStaticMarkup(composants.CelluleRetour({ numero: '#29999', retours: lus.get('#29999') })), '', 'aucun retour : cellule vide');
    const bloc = renderToStaticMarkup(composants.BlocRetourCommande({ numero: '#29801', retours: lus.get('#29801')! }));
    const t = texte(bloc);
    for (const m of ['Annoncé le', 'Revenu le', 'Colissimo retour', '8R000000001', '2 articles reçus, dont 1 abîmé', 'Lu à l’entrepôt']) assert.ok(t.includes(m), m);
    assert.match(bloc, /data-lecture-retour="[^"]+"/);
    assert.doesNotMatch(texte(renderToStaticMarkup(composants.BlocRetourCommande({ numero: '#29802', retours: lus.get('#29802')! }))), /COL_RET/, 'un code de transporteur n\'est jamais montré');
    assert.equal(compterRetoursEnCours(lus), 2, 'annoncé et livré à l\'entrepôt : en cours ; remis en stock : non');
    assert.match(texte(renderToStaticMarkup(composants.RetoursEnCours({ n: 1 }))), /^ ?1 retour en cours ?$/);
    assert.equal(renderToStaticMarkup(composants.RetoursEnCours({ n: 0 })), '');
    assert.deepEqual(trouverMotsInterdits(`${annonce} ${stock} ${t}`), []);
    assert.equal(appelsReseau, 0);
  });
});

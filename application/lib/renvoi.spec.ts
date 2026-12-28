// « Renvoyer des articles » d'une demande (RENVOI-ARTICLES-1228) : règles pures (lib/renvoi.ts), lecture de la commande (connectors/shopify-renvoi.ts) et rendu du
// formulaire (components/renvoyer-articles.tsx, par react-dom/server). Données fictives.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { decoderCommandeARenvoyer } from '../../connectors/shopify-renvoi.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { articlesDeLaCommande, chercherArticles, erreursDesLignes, lignesSaisies } from './renvoi.ts';
import type { BrouillonAffiche, CommandeRenvoi } from './renvoi-etat.ts';
import { RENVOI } from './vocabulaire-renvoi.ts';
import { GESTE } from './vocabulaire-equipe.ts';

registerHooks({
  // Le rafraîchissement automatique a besoin du routeur de Next : remplacé par un témoin.
  resolve: (specifier, context, suite) => (specifier === './rafraichir.tsx' ? { url: "data:text/javascript,export const Rafraichir = () => 'RELECTURE';", shortCircuit: true } : suite(specifier, context)),
  load: (url, context, suite) => {
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return suite(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), { fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
const { RenvoyerArticles } = await import(new URL('../components/renvoyer-articles.tsx', import.meta.url).href) as typeof import('../components/renvoyer-articles.tsx');
type Props = Parameters<typeof RenvoyerArticles>[0];

const COMMANDE: CommandeRenvoi = {
  numero: '#17754', adresse: ['Prénom Fictif', '1 rue Fictive', '69001 Lyon'], pointRelais: true, autreAdresse: false, sansReference: ['Échantillon'],
  articles: [{ sku: 'BXKIT01', titre: 'Kit fictif', variante: 'Brun', max: 2 }, { sku: 'BX-LOT', titre: 'Lotion fictive', variante: null, max: 1 }],
};
const rendre = (p: Partial<Props> = {}): string => renderToStaticMarkup(createElement(RenvoyerArticles, {
  dossierId: 449, constats: ['decision_equipe', 'futurlog_reconnait_erreur'], suite: GESTE.renvoi.ensuite.confirme, bornes: { lignes: 20, quantite: 20 },
  commandes: [COMMANDE], brouillons: [], action: async (e) => e, chercher: async () => [], ...p,
}));
const texte = (html: string): string => html.replace(/<address[^]*?<\/address>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
const compte = (html: string, m: RegExp): number => (html.match(m) ?? []).length;

describe('règles des articles à renvoyer', () => {
  it('commande lue : une ligne par référence nettoyée, quantités ajoutées ; article retiré de la commande ou sans référence à part ; plus de 50 lignes : illisible', () => {
    const brut = (lignes: unknown[], suite = false) => decoderCommandeARenvoyer({ name: '#17754', shippingAddress: { name: 'Prénom Fictif', address1: '1 rue Fictive', zip: '69001', city: 'Lyon', country: 'France' },
      shippingLines: { nodes: [{ title: 'Mondial Relay, point relais', code: 'MR', source: null }] }, customAttributes: [], lineItems: { nodes: lignes, pageInfo: { hasNextPage: suite } } });
    const c = brut([{ title: 'Kit', variantTitle: 'Default Title', sku: 'bx kit', currentQuantity: 1 }, { title: 'Kit', variantTitle: null, sku: 'BXKIT', currentQuantity: 1 },
      { title: 'Retiré', variantTitle: null, sku: 'BX-0', currentQuantity: 0 }, { title: 'Échantillon', variantTitle: null, sku: null, currentQuantity: 1 }]);
    assert.deepEqual([c.numero, c.adresse?.ligne1, c.pointRelais], ['#17754', '1 rue Fictive', true]);
    assert.deepEqual(articlesDeLaCommande(c.articles!), { articles: [{ sku: 'BXKIT', titre: 'Kit', variante: null, max: 2 }], sansReference: ['Échantillon'] });
    assert.equal(brut([], true).articles, null);
  });
  it('chaque ligne fausse a sa phrase, sous la référence telle que saisie ; Shopify et relevé muets : la référence passe', () => {
    const l = (sku: string, quantite = '1') => ({ sku, quantite });
    const a = COMMANDE.articles!;
    const connues = new Set(['BX-CADEAU']);
    assert.deepEqual(erreursDesLignes([l(' bx kit 01'), l('bx-cadeau')], a, connues, true), {});
    assert.deepEqual(erreursDesLignes([l('BXKIT01', '3'), l('bx-lot'), l('BX-LOT'), l('X1'), l('BX-CADEAU', '0'), l('a@b')], a, connues, true), {
      BXKIT01: RENVOI.erreurTrop(2), 'BX-LOT': RENVOI.erreurDouble, X1: RENVOI.erreurInconnue('X1'), 'BX-CADEAU': RENVOI.erreurQuantite(20), 'a@b': RENVOI.erreurReference,
    });
    assert.deepEqual(erreursDesLignes([l('BXKIT01', '3')], a, connues, false), {}, 'brouillon : pas de borne à la quantité commandée');
    assert.deepEqual(erreursDesLignes([l('X1')], null, null, true), {});
    assert.deepEqual(erreursDesLignes([l('X1')], a, null, true), { X1: RENVOI.erreurInconnue('X1') });
    const f = new FormData();
    for (const [s, q] of [['A', '1'], ['', ''], ['B', '2']]) { f.append('sku', s!); f.append('quantite', q!); }
    assert.deepEqual(lignesSaisies(f), [l('A'), l('B', '2')]);
  });
  it('recherche par nom ou référence, sans accents ni casse, produits en vente d’abord, douze au plus', () => {
    const v = (sku: string, titreProduit: string, statut = 'ACTIVE') => ({ sku, titreProduit, titreVariante: null, statut });
    const tous = [v('A1', 'Henné brun', 'ARCHIVED'), v('A2', 'Henné noir'), v('B1', 'Pinceau'), ...Array.from({ length: 20 }, (_, i) => v(`C${i}`, 'Coton'))];
    assert.deepEqual(chercherArticles(tous, 'HENNE').map((x) => x.sku), ['A2', 'A1']);
    assert.deepEqual(chercherArticles(tous, 'b1').map((x) => x.sku), ['B1']);
    assert.equal(chercherArticles(tous, 'coton').length, 12);
    assert.deepEqual(chercherArticles(tous, '  '), []);
  });
});

describe('formulaire', () => {
  it('articles de la commande cochés avec leur quantité, adresse montrée avant la case, décision de l’équipe choisie, un seul bouton principal et le brouillon à côté', () => {
    const html = rendre();
    assert.equal(compte(html, /type="checkbox"[^>]*aria-label="Renvoyer [^"]*"[^>]*checked=""/g), 2);
    assert.match(html, /name="sku" value="BXKIT01"/);
    const quantite = /<input[^>]*aria-label="Quantité pour Kit fictif, Brun"[^>]*>/.exec(html)?.[0] ?? '';
    assert.ok(quantite.includes('name="quantite"') && quantite.includes('value="2"'), quantite);
    assert.ok(html.indexOf('1 rue Fictive') > 0 && html.indexOf('1 rue Fictive') < html.indexOf('name="confirme"'), 'adresse avant la confirmation');
    assert.match(html, /name="constat" checked="" value="decision_equipe"/);
    assert.equal(compte(html, /bouton-principal/g), 1);
    assert.match(html, /<button type="submit" value="brouillon" formNoValidate=""/i);
    const t = texte(html);
    for (const x of ['Point relais', 'Échantillon', RENVOI.bouton, RENVOI.boutonBrouillon, '2 commandés']) assert.ok(t.includes(x), x);
    assert.deepEqual(trouverMotsInterdits(t), []);
  });
  it('Shopify illisible : une ligne par référence ; aucune commande : dit, aucun formulaire ; plusieurs : choix ; commande d’une autre adresse : jamais d’adresse', () => {
    const illisible = rendre({ commandes: [{ ...COMMANDE, articles: null, adresse: null }] });
    assert.match(illisible, /data-ligne-renvoi="libre"/);
    assert.ok(texte(illisible).includes(RENVOI.illisible) && texte(illisible).includes(RENVOI.adresseIllisible));
    assert.doesNotMatch(rendre({ commandes: [] }), /<form/);
    const deux = rendre({ commandes: [COMMANDE, { ...COMMANDE, numero: '#17755' }] });
    assert.match(deux, /<select name="commande"[^>]*><option value="#17754" selected="">/);
    const autre = rendre({ commandes: [{ ...COMMANDE, adresse: null, autreAdresse: true }] });
    assert.match(autre, /data-autre-adresse/);
    assert.doesNotMatch(autre, /1 rue Fictive|data-adresse-renvoi/);
  });
  it('brouillons : lien quand il est prêt, attente relue seule, droit manquant dit et saisie reprise', () => {
    const b = (p: Partial<BrouillonAffiche>): BrouillonAffiche => ({ id: 1, etat: 'demande', commande: '#17754', lien: null, quand: 'le 28/12', par: 'myriam@exemple.test', droit: true, lignes: [{ sku: 'BX-LOT', quantite: 4 }, { sku: 'BX-CADEAU', quantite: 1 }], ...p });
    assert.match(rendre({ brouillons: [b({})] }), /RELECTURE/);
    const cree = rendre({ brouillons: [b({ etat: 'cree', lien: 'https://admin.shopify.com/store/boutique-fictive/draft_orders/1' })] });
    assert.match(cree, /href="https:\/\/admin\.shopify\.com\/store\/boutique-fictive\/draft_orders\/1"/);
    assert.doesNotMatch(cree, /RELECTURE/);
    const refuse = rendre({ brouillons: [b({ etat: 'refuse', droit: false })] });
    assert.ok(texte(refuse).includes(RENVOI.droitManquant));
    assert.deepEqual([...refuse.matchAll(/name="sku"[^>]*value="([^"]*)"/g)].map((m) => m[1]), ['BX-LOT', 'BX-CADEAU'], 'les articles du brouillon refusé reviennent');
    assert.match(refuse, /value="4"/);
  });
  it('tous les textes : aucun mot interdit pour l’équipe, aucun tiret cadratin', () => {
    const textes: string[] = [];
    const lire = (v: unknown): void => {
      if (typeof v === 'string') textes.push(v);
      else if (typeof v === 'function') textes.push(String((v as (...a: unknown[]) => unknown)(...(v === RENVOI.sansReference ? [['Kit']] : v === RENVOI.brouillonDe ? ['#1', 'x', 'y'] : [2]))));
      else if (v !== null && typeof v === 'object') Object.values(v).forEach(lire);
    };
    lire(RENVOI);
    assert.ok(textes.length > 50);
    for (const t of textes) { assert.deepEqual(trouverMotsInterdits(t), [], t); assert.doesNotMatch(t, /—|(?<!’)'(?=\p{L})/u, t); }
  });
});

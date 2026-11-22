// Clientes, vue de l'équipe (vague 8, écarts 0 et 1) : le filtre « au moins N commandes » (`cmin`) et le montant minimal (`dmin`) sont dits en
// clair, gardés au clic sur « Filtrer » et retirables ; la section porte le nom du groupe d'e-mail quand l'état en est un ; « Préparer un
// e-mail » transmet le groupe complet, jamais le seul segment. Rendu réel par react-dom/server du composant que la page monte.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { GROUPES_EMAIL, groupeDeEtat, hrefClientesDuGroupe, hrefEmails, hrefPreparerEmail, lireEtatListe, lireGroupe, nomGroupe } from './business.ts';
import type { EtatListe } from './business.ts';
import { SEGMENTS } from '../../connectors/shopify.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { FICHE_CLIENTE, PERIODES_DERNIERE_LIBELLES } from './vocabulaire-equipe.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/link' ? 'next/link.js' : specifier, context),
  load: (url, context, nextLoad) => {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

type Props = { etat: EtatListe; emailsPrete: boolean; children?: ReactNode };
const mod = await import(new URL('../components/carnet-equipe.tsx', import.meta.url).href) as { CadreCarnet: ComponentType<Props>; FiltreEquipe: ComponentType<{ etat: EtatListe }>; LegendeCarnet: ComponentType<{ etat: EtatListe }> };

const etatDe = (href: string): EtatListe => lireEtatListe(Object.fromEntries(new URL(href, 'http://x').searchParams));
const rendre = (href: string, emailsPrete = true): string => renderToStaticMarkup(createElement(mod.CadreCarnet, { etat: etatDe(href), emailsPrete }));
const caches = (html: string): Record<string, string> => Object.fromEntries([...html.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
const titre = (html: string): string => /<h2[^>]*>([^<]*)<\/h2>/.exec(html)?.[1] ?? '';
const lienEmails = (html: string): string | null => /href="(\/emails[^"]*)"/.exec(html)?.[1]?.replaceAll('&amp;', '&') ?? null;

describe('filtre de l\'équipe : « au moins N commandes » et montant minimal', () => {
  it('cmin est dit en clair, gardé en champ caché et retirable', () => {
    const html = rendre('/clients?cmin=2&derniere=entre_60j_180j');
    assert.equal(caches(html).cmin, '2');
    assert.match(html, /data-filtre="cmin"[^>]*>Au moins 2 commandes/);
    const retrait = /data-filtre="cmin".*?href="([^"]+)"/.exec(html)?.[1]?.replaceAll('&amp;', '&');
    assert.ok(retrait !== undefined);
    const apres = etatDe(retrait);
    assert.equal(apres.filtres.commandesMin, undefined);
    assert.equal(apres.filtres.derniere, 'entre_60j_180j', 'le retrait ne touche pas aux autres filtres');
  });
  it('dmin : même traitement, avec l\'euro', () => {
    const html = rendre('/clients?dmin=500');
    assert.equal(caches(html).dmin, '500');
    assert.match(html, /data-filtre="dmin"[^>]*>Au moins 500\s€ dépensés/);
    const retrait = /data-filtre="dmin".*?href="([^"]+)"/.exec(rendre('/clients?dmin=500&cmin=2&derniere=moins_90j'))?.[1]?.replaceAll('&amp;', '&');
    assert.ok(retrait !== undefined);
    const apres = etatDe(retrait);
    assert.equal(apres.filtres.depenseMin, undefined, 'le lien « Retirer » retire le montant minimal');
    assert.equal(apres.filtres.commandesMin, 2, 'le retrait du montant garde « au moins 2 commandes »');
    assert.equal(apres.filtres.derniere, 'moins_90j', 'le retrait du montant garde la dernière commande');
  });
  it('les trois filtres numériques survivent au renvoi du formulaire (champs cachés relus par lireEtatListe)', () => {
    const etat = etatDe('/clients?segment=fideles&cmin=3&cnb=3&dmin=40&derniere=moins_90j');
    const html = renderToStaticMarkup(createElement(mod.FiltreEquipe, { etat }));
    const relu = lireEtatListe({ ...caches(html), derniere: 'moins_90j' });
    assert.deepEqual(relu.filtres, etat.filtres);
    assert.equal(relu.segment, 'fideles');
  });
  it('sans filtre, aucune phrase de filtre ni champ caché de filtre', () => {
    const html = rendre('/clients');
    assert.doesNotMatch(html, /data-filtre=/);
    assert.deepEqual(Object.keys(caches(html)).filter((k) => ['cmin', 'cnb', 'dmin'].includes(k)), []);
  });
  it('« Au moins 1 commande » reste au singulier', () => {
    assert.match(rendre('/clients?cmin=1'), /Au moins 1 commande[^s]/);
  });
});

describe('section et « Préparer un e-mail » : le groupe complet', () => {
  it('les douze groupes : titre = nom du groupe, lien = groupe, relu à l\'identique', () => {
    assert.equal(GROUPES_EMAIL.length, 12);
    for (const g of GROUPES_EMAIL) {
      const href = hrefClientesDuGroupe(g);
      const html = rendre(href);
      assert.equal(titre(html), nomGroupe(g).replaceAll('\'', '&#x27;'), g.cle);
      const lien = lienEmails(html);
      assert.equal(lien, hrefEmails(g), g.cle);
      assert.equal(lireGroupe(Object.fromEntries(new URL(lien!, 'http://x').searchParams))?.cle, g.cle, g.cle);
      assert.equal(groupeDeEtat(etatDe(href))?.cle, g.cle, g.cle);
    }
  });
  it('aller-retour des écarts : « Fidèles qui ralentissent » ne devient plus « Toutes »', () => {
    const html = rendre('/clients?cmin=2&derniere=entre_60j_180j');
    assert.match(html, />Fidèles qui ralentissent</);
    assert.equal(lienEmails(html), '/emails?groupe=acheteurs%3Aralentissent');
    assert.match(rendre('/clients?segment=nouveaux&cnb=1'), /groupe=nouveaux%3Aune_commande/);
  });
  it('un état qui ne correspond à aucun groupe : le bouton reste et mène à tout l\'onglet, une phrase le dit, titre du segment', () => {
    for (const [href, onglet] of [['/clients?segment=fideles&derniere=moins_30j', 'fideles'], ['/clients?dmin=500', 'acheteurs'], ['/clients?cmin=5', 'acheteurs'],
      ['/clients?segment=acheteurs&derniere=plus_90j', 'acheteurs']] as const) {
      const html = rendre(href);
      assert.equal(lienEmails(html), hrefEmails(GROUPES_EMAIL.find((g) => g.cle === onglet)!), href);
      assert.deepEqual(hrefPreparerEmail(etatDe(href)), { href: hrefEmails(GROUPES_EMAIL.find((g) => g.cle === onglet)!), sansFiltres: true }, href);
      assert.match(html, /data-preparer-sans-filtres/, href);
      assert.doesNotMatch(html, /retirez d’abord/, href);
    }
    assert.equal(titre(rendre('/clients?segment=fideles&derniere=moins_30j')), 'Fidèles');
    assert.match(rendre('/clients?segment=fideles&derniere=moins_30j'), /L’e-mail ira à toutes les clientes de l’onglet « Fidèles », sans les filtres choisis ici\./);
    assert.deepEqual(trouverMotsInterdits(FICHE_CLIENTE.preparerSansFiltres('Fidèles')), []);
  });
  it('les six onglets et les neuf choix de « Dernière commande » : toujours un bouton ; groupe exact, sinon l\'onglet et la phrase', () => {
    const choix = ['', ...Object.keys(PERIODES_DERNIERE_LIBELLES)];
    assert.equal(choix.length, 9);
    let exacts = 0;
    for (const segment of SEGMENTS) for (const derniere of choix) {
      const href = `/clients?segment=${segment}${derniere === '' ? '' : `&derniere=${derniere}`}`;
      const html = rendre(href);
      const g = groupeDeEtat(etatDe(href));
      const attendu = hrefEmails(g ?? GROUPES_EMAIL.find((x) => x.cle === segment)!);
      assert.equal(lienEmails(html), attendu, href);
      assert.equal(/data-preparer-sans-filtres/.test(html), g === null, href);
      if (g !== null) exacts++;
    }
    assert.equal(exacts, 8, 'six onglets seuls, plus pros:plus_90j et fideles:actives');
  });
  it('seuil des grands comptes : juste après « au-dessus du seuil », jamais collé à la fin d\'une autre définition', () => {
    const def = (href: string): string => /<span class="secondaire">([^<]*)<\/span>/.exec(rendre(href))?.[1] ?? '';
    assert.match(def('/clients?segment=grands_comptes'), /^montant dépensé au-dessus du seuil \(1\s000\s€\)$/);
    assert.match(def('/clients?segment=grands_comptes&cmin=2&derniere=plus_90j'), /^montant dépensé au-dessus du seuil \(1\s000\s€\), 2 commandes ou plus, la dernière il y a plus de 3 mois$/);
    assert.doesNotMatch(def('/clients?segment=fideles'), /€/);
  });
  it('page d\'e-mails pas prête : ni bouton ni phrase', () => {
    const html = rendre('/clients', false);
    assert.equal(lienEmails(html), null);
    assert.doesNotMatch(html, /data-preparer-/);
  });
});

// Parcours navigateur de la vague 8 : la légende masquée du tableau (lue par les lecteurs d'écran) disait « groupe Toutes » sous le titre visible
// « Fidèles qui ralentissent ». Elle prend le même nom que le titre de la section.
describe('légende du tableau des clientes : le même nom que le titre de la section', () => {
  const legende = (href: string): string => renderToStaticMarkup(createElement('table', null, createElement(mod.LegendeCarnet, { etat: etatDe(href) })));
  it('état d\'un groupe d\'e-mail : le nom du groupe, jamais celui du seul onglet', () => {
    for (const g of GROUPES_EMAIL) {
      const href = hrefClientesDuGroupe(g);
      if (href === null) continue;
      const html = legende(href);
      const titre = /<h2[^>]*>([^<]*)<\/h2>/.exec(rendre(href))?.[1];
      assert.ok(titre, href);
      assert.equal(html, `<table><caption class="masque">Clientes du groupe ${titre}, triées par en-tête</caption></table>`, href);
    }
  });
  it('sans groupe : le titre de l\'onglet', () => {
    const href = '/clients?cmin=5';
    const titre = /<h2[^>]*>([^<]*)<\/h2>/.exec(rendre(href))?.[1];
    assert.equal(legende(href), `<table><caption class="masque">Clientes du groupe ${titre}, triées par en-tête</caption></table>`);
  });
});

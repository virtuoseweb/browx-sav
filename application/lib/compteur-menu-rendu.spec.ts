// Pastille « À confirmer » du menu rendue (components/pastille-compteur.tsx) : une lecture en échec se voit et se dit en mots, elle ne ressemble
// jamais à « rien à confirmer » ; le lien du menu n'est pas dans la pastille, il reste donc toujours affiché.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { compteurRemboursements } from './etat-service.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import './reglages-vue-fixture.ts';
import { fichesRemboursement } from '../../store/schema-remboursements.ts';
import { gestes } from '../../store/schema-gestes.ts';
import { dossiers } from '../../store/schema.ts';

// Le vrai composant du menu (components/compteur-remboursements.tsx) et les vraies lectures du magasin (nombreAValider, nombreAConfirmer) ;
// seule la base est remplacée : `base()` rend une base factice qui répond, rejette ou lève avant toute lecture.
const banc = globalThis as unknown as { __baseCompteur: () => unknown };
registerHooks({
  resolve: (specifier, context, nextResolve) => (specifier.endsWith('/lib/base.ts') && context.parentURL?.endsWith('/compteur-remboursements.tsx')
    ? { url: 'data:text/javascript,export const base = () => globalThis.__baseCompteur();', shortCircuit: true }
    : nextResolve(specifier, context)),
});
type Reponse = number | 'rejet';
const baseFactice = (fiches: Reponse, actions: Reponse, demandes: Reponse = 0) => ({
  db: { select: () => ({ from: (t: unknown) => ({ where: async () => {
    const r = t === fichesRemboursement ? fiches : t === gestes ? actions : t === dossiers ? demandes : 'rejet';
    if (r === 'rejet') throw new Error('lecture en échec');
    return [{ n: r }];
  } }) }) },
});
const { CompteurRemboursements } = await import(new URL('../components/compteur-remboursements.tsx', import.meta.url).href) as typeof import('../components/compteur-remboursements.tsx');
const rendreComposant = async (base: () => unknown): Promise<string> => {
  banc.__baseCompteur = base;
  return renderToStaticMarkup(await CompteurRemboursements());
};

const { PastilleCompteur } = await import(new URL('../components/pastille-compteur.tsx', import.meta.url).href) as typeof import('../components/pastille-compteur.tsx');
const rendre = (n: number | null, g: number | null): string => renderToStaticMarkup(createElement(PastilleCompteur, { c: compteurRemboursements(n, g), donnee: 'remboursements' }));

describe('pastille « À confirmer » du menu, rendue', () => {
  it('rien à confirmer : aucune pastille', () => {
    assert.equal(rendre(0, 0), '');
  });
  it('un compte : famille attention, nombre et phrase en mots', () => {
    const h = rendre(2, 1);
    assert.match(h, /class="compteur etat-attention"/);
    assert.match(h, /data-compteur="remboursements"/);
    assert.match(h, /aria-hidden="true">3</);
    assert.match(h, /2 remboursements à valider et 1 action à confirmer/);
  });
  it('les deux lectures en échec : « ? » en famille échec, phrase en mots, jamais vide', () => {
    const h = rendre(null, null);
    assert.match(h, /class="compteur etat-echec"/);
    assert.match(h, /aria-hidden="true">\?</);
    assert.match(h, /Le nombre de choses à confirmer n’a pas pu être affiché/);
    assert.match(h, /<span class="masque">Le nombre de choses à confirmer n’a pas pu être affiché<\/span>/, 'la phrase est aussi lue par les lecteurs d’écran');
    assert.notEqual(h, rendre(0, 0));
  });
  it('une lecture en échec : le compte connu et « ? », la phrase dit ce qui manque', () => {
    const h = rendre(1, null);
    assert.match(h, /class="compteur etat-echec"/);
    assert.match(h, /aria-hidden="true">1 \?</);
    assert.match(h, /les actions à confirmer n’ont pas pu être comptées/);
    assert.deepEqual(trouverMotsInterdits(h.replace(/<[^>]+>/g, ' ')), []);
  });
});

describe('« À confirmer » du menu : le composant monté par le layout, lectures en échec comprises', () => {
  it('les deux lectures répondent : le total, famille attention', async () => {
    const h = await rendreComposant(() => baseFactice(2, 1));
    assert.match(h, /class="compteur etat-attention"/);
    assert.match(h, /aria-hidden="true">3</);
  });
  it('rien à confirmer : aucune pastille', async () => {
    assert.equal(await rendreComposant(() => baseFactice(0, 0)), '');
  });
  it('A-CONFIRMER-1225 : les demandes répondues où il reste un geste comptent ; leur lecture en échec se dit', async () => {
    const h = await rendreComposant(() => baseFactice(2, 1, 4));
    assert.match(h, /aria-hidden="true">7</);
    assert.match(h, /2 remboursements à valider, 1 action à confirmer et 4 gestes à faire/);
    const e = await rendreComposant(() => baseFactice(2, 1, 'rejet'));
    assert.match(e, /aria-hidden="true">3 \?</);
    assert.match(e, /les gestes à faire n’ont pas pu être comptés/);
  });
  it('la lecture des actions rejette : « 2 ? » en famille échec, jamais « 2 » ni rien', async () => {
    const h = await rendreComposant(() => baseFactice(2, 'rejet'));
    assert.match(h, /class="compteur etat-echec"/);
    assert.match(h, /aria-hidden="true">2 \?</);
  });
  it('les deux lectures rejettent : « ? » en famille échec', async () => {
    const h = await rendreComposant(() => baseFactice('rejet', 'rejet', 'rejet'));
    assert.match(h, /class="compteur etat-echec"/);
    assert.match(h, /aria-hidden="true">\?</);
  });
  it('la base lève avant toute lecture (adresse absente) : « ? », jamais une page cassée', async () => {
    const h = await rendreComposant(() => { throw new Error('adresse de base absente'); });
    assert.match(h, /class="compteur etat-echec"/);
    assert.match(h, /aria-hidden="true">\?</);
  });
});

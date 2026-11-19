// Rendu de la fiche de feu vert du remboursement (components/fiche-remboursement.tsx, H9 tranche 5) : pourquoi, commande, montant et règle en clair ;
// gestes par état (valider avec case de confirmation, refuser avec motif obligatoire, « Je l'ai fait dans Shopify » seulement une fois validée) ; fiche
// d'essai sans aucun geste ; aucun bouton ne rembourse ; aucun mot interdit. Rendu par react-dom/server (crochet JSX comme lib/fiche-validation-rendu.spec.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { REMBOURSEMENT } from './vocabulaire-equipe.ts';
import type { FicheLue } from '../../store/remboursements.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/navigation' ? 'next/navigation.js' : specifier === 'next/link' ? 'next/link.js' : specifier, context),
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

type Module = typeof import('../components/fiche-remboursement.tsx');
const M = await import(new URL('../components/fiche-remboursement.tsx', import.meta.url).href) as Module;
type Props = Parameters<Module['FicheRemboursement']>[0];
const rendre = (p: Props): string => renderToStaticMarkup(createElement(M.FicheRemboursement as ComponentType<Props>, p));

const rien = async () => {};
const T = new Date('2026-11-18T09:30:00Z');
const fiche = (p: Partial<FicheLue> = {}): FicheLue => ({
  id: 7, dossierId: 42, commande: '#15432', regle: 'non_retire_revenu', simulee: false, etat: 'a_valider', montantProposeCentimes: 4410, totalPayeCentimes: 5000,
  dejaRembourseCentimes: 0, manques: [], creeLe: T, valideePar: null, valideeLe: null, refuseePar: null, refuseeLe: null, motifRefus: null, faitePar: null, faiteLe: null,
  ...p,
});
const props = (f: FicheLue, p: Partial<Props> = {}): Props => ({
  f, lienShopify: 'https://admin.shopify.com/store/boutique-fictive/orders?query=15432', retour: '/remboursements', quand: () => 'le 18/11 à 10 h 30',
  actions: { valider: rien, refuser: rien, faite: rien }, ...p,
});
const texte = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, '\'').replace(/\s+/g, ' ');

describe('fiche de remboursement : contenu en clair', () => {
  it('dit pourquoi, pour quelle commande, quel montant, d’après quelle règle, et ce qui est déjà remboursé', () => {
    const t = texte(rendre(props(fiche())));
    assert.match(t, /Commande #15432/);
    assert.ok(t.includes(REMBOURSEMENT.regles.non_retire_revenu.pourquoi));
    assert.ok(t.includes(REMBOURSEMENT.regles.non_retire_revenu.calcul));
    assert.match(t, /Montant proposé : 44,10 €/);
    assert.match(t, /Déjà remboursé quand la fiche a été préparée : 0,00 €/);
    assert.ok(t.includes(REMBOURSEMENT.source));
  });
  it('montant non calculable : « à fixer par vous » et chaque manque nommé', () => {
    const t = texte(rendre(props(fiche({ regle: 'sans_regle', montantProposeCentimes: null, dejaRembourseCentimes: null, manques: ['deja_rembourse'] }))));
    assert.match(t, /Montant proposé : À fixer par vous dans Shopify/);
    assert.match(t, /Déjà remboursé quand la fiche a été préparée : Non lu/);
    assert.match(t, /Le service n’a pas pu lire : ce qui a déjà été remboursé\./);
  });
  it('aucun mot interdit dans aucun état, essai compris', () => {
    for (const f of [fiche(), fiche({ etat: 'a_faire_shopify', valideePar: 'myriam@exemple.test', valideeLe: T }), fiche({ etat: 'faite', valideePar: 'a@exemple.test', valideeLe: T, faitePar: 'b@exemple.test', faiteLe: T }),
      fiche({ etat: 'refusee', refuseePar: 'a@exemple.test', refuseeLe: T, motifRefus: 'la cliente a renoncé' }), fiche({ simulee: true }), fiche({ manques: ['total_paye', 'port_initial'], montantProposeCentimes: null })]) {
      assert.deepEqual(trouverMotsInterdits(texte(rendre(props(f)))), [], f.etat);
    }
  });
});

describe('fiche de remboursement : gestes par état', () => {
  it('à valider : case de confirmation requise et bouton « Je valide » ; refus avec motif obligatoire borné ; aucun « fait »', () => {
    const h = rendre(props(fiche()));
    assert.match(h, /<input type="checkbox" required="" name="confirme" value="oui"\/>/);
    assert.match(h, /data-valider-remboursement="7"/);
    assert.match(h, /<textarea[^>]*name="motif"[^>]*minLength="3"[^>]*maxLength="500"[^>]*required=""/);
    assert.match(h, /data-refuser-remboursement="7"/);
    assert.doesNotMatch(h, /data-remboursement-fait/);
    assert.match(h, /<input type="hidden" name="retour" value="\/remboursements"\/>/);
  });
  it('validée : qui et quand, marche à suivre avec le montant, lien vers la commande dans Shopify, puis « Je l’ai fait » ; plus de validation ni de refus', () => {
    const h = rendre(props(fiche({ etat: 'a_faire_shopify', valideePar: 'myriam@exemple.test', valideeLe: T })));
    const t = texte(h);
    assert.match(t, /Validé par myriam@exemple\.test, le 18\/11 à 10 h 30/);
    assert.match(h, /<ol data-marche-a-suivre="true">/);
    assert.match(t, /Remboursez 44,10 €\./);
    assert.match(h, /href="https:\/\/admin\.shopify\.com\/store\/boutique-fictive\/orders\?query=15432"[^>]*data-lien-shopify/);
    assert.match(h, /data-remboursement-fait="7"/);
    assert.doesNotMatch(h, /data-valider-remboursement|data-refuser-remboursement/);
  });
  it('validée sans boutique connue : la marche à suivre dit de chercher la commande, aucun lien', () => {
    const h = rendre(props(fiche({ etat: 'a_faire_shopify', valideePar: 'a@exemple.test', valideeLe: T }), { lienShopify: null }));
    assert.doesNotMatch(h, /data-lien-shopify/);
    assert.ok(texte(h).includes(REMBOURSEMENT.sansLien));
  });
  it('faite ou refusée : la trace seule, aucun geste ; le motif du refus est montré', () => {
    for (const f of [fiche({ etat: 'faite', valideePar: 'a@exemple.test', valideeLe: T, faitePar: 'b@exemple.test', faiteLe: T }), fiche({ etat: 'refusee', refuseePar: 'a@exemple.test', refuseeLe: T, motifRefus: 'la cliente a renoncé' })]) {
      const h = rendre(props(f));
      assert.doesNotMatch(h, /<form/, f.etat);
    }
    assert.match(texte(rendre(props(fiche({ etat: 'refusee', refuseePar: 'a@exemple.test', refuseeLe: T, motifRefus: 'la cliente a renoncé' })))), /Motif : la cliente a renoncé/);
  });
  it('fiche d’essai : marquée « Essai », aucun formulaire, l’aide dit qu’aucun geste n’est demandé', () => {
    const h = rendre(props(fiche({ simulee: true })));
    assert.doesNotMatch(h, /<form/);
    assert.match(h, /data-essai=""/);
    assert.ok(texte(h).includes(REMBOURSEMENT.aideEssais));
  });
  it('fiche d’essai sans montant : aucune consigne qui demande un geste (revue équipe) ; une fiche réelle garde « à fixer par vous »', () => {
    const essai = texte(rendre(props(fiche({ simulee: true, regle: 'sans_regle', montantProposeCentimes: null, manques: ['total_paye'] }))));
    assert.match(essai, /Montant proposé : Non calculé \(essai\)/);
    assert.doesNotMatch(essai, /par vous|vous fixez|Remboursez/);
    assert.match(texte(rendre(props(fiche({ regle: 'sans_regle', montantProposeCentimes: null })))), /Montant proposé : À fixer par vous dans Shopify/);
  });
  it('déjà remboursé en partie : le manque le dit en clair', () => {
    assert.match(texte(rendre(props(fiche({ montantProposeCentimes: null, dejaRembourseCentimes: 300, manques: ['deja_rembourse_partiel'] })))), /Le service n’a pas pu lire : ce qui reste à rembourser, une partie l’ayant déjà été\./);
  });
  it('lien vers la demande dans la liste seulement', () => {
    assert.match(rendre(props(fiche(), { lienDemande: true })), /href="\/dossiers\/42"/);
    assert.doesNotMatch(rendre(props(fiche())), /href="\/dossiers\/42"/);
  });
});

describe('retours d’un geste', () => {
  it('liste fermée ; un code inconnu dit seulement que le geste n’a pas abouti', () => {
    assert.equal(M.retourRemboursement(null), null);
    assert.deepEqual(M.retourRemboursement('validee'), REMBOURSEMENT.retours.validee);
    assert.deepEqual(M.retourRemboursement('<script>'), REMBOURSEMENT.retourInconnu);
    for (const r of Object.values(REMBOURSEMENT.retours)) assert.deepEqual(trouverMotsInterdits(r.texte), []);
  });
});

// Vues de la page /remboursements, du bloc d'une demande et du lien d'Aujourd'hui (revue équipe, mutants de câblage A, B, C) : une lecture en échec se dit.
describe('vues : liste, bloc d’une demande, lien d’Aujourd’hui', () => {
  const ligne = (f: FicheLue) => createElement('li', { key: f.id, 'data-f': f.id });
  const liste = (reelles: FicheLue[] | null, essais: FicheLue[] = []): string =>
    renderToStaticMarkup(createElement(M.ListeRemboursements as ComponentType<Parameters<Module['ListeRemboursements']>[0]>, { reelles, essais, fiche: ligne }));
  const bloc = (fiches: FicheLue[] | null): string =>
    renderToStaticMarkup(createElement(M.BlocRemboursementsDemande as ComponentType<Parameters<Module['BlocRemboursementsDemande']>[0]>, { fiches, retour: null, fiche: ligne }));
  const lien = (n: number | null): string => renderToStaticMarkup(createElement(M.LienRemboursements as ComponentType<{ n: number | null }>, { n }));
  it('liste illisible : dite, jamais « aucun remboursement »', () => {
    const h = liste(null);
    assert.match(h, /data-remboursements-illisibles/);
    assert.ok(texte(h).includes(REMBOURSEMENT.illisible));
    assert.doesNotMatch(h, /data-vide/);
  });
  it('liste vide : les deux états vides ; fiches rangées par état ; essais à part', () => {
    assert.equal((liste([]).match(/data-vide/g) ?? []).length, 2);
    const h = liste([fiche({ id: 1 }), fiche({ id: 2, etat: 'a_faire_shopify', valideePar: 'a@exemple.test', valideeLe: T })], [fiche({ id: 3, simulee: true })]);
    assert.match(h, /data-remboursements="a_valider"[\s\S]*data-f="1"[\s\S]*data-remboursements="a_faire_shopify"[\s\S]*data-f="2"[\s\S]*data-remboursements="essais"[\s\S]*data-f="3"/);
  });
  it('bloc d’une demande : rien sans fiche ; illisible dit ; lien vers la liste', () => {
    assert.equal(bloc([]), '');
    const h = bloc(null);
    assert.match(h, /data-remboursements-illisibles/);
    assert.match(h, /href="\/remboursements"/);
    assert.match(bloc([fiche()]), /data-f="7"[\s\S]*href="\/remboursements"/);
  });
  it('lien d’Aujourd’hui : 0 rien, n le nombre, null l’échec dit', () => {
    assert.equal(lien(0), '');
    assert.match(texte(lien(2)), /2 remboursements à valider/);
    assert.ok(texte(lien(null)).includes(REMBOURSEMENT.illisibleAujourdhui));
    for (const n of [1, 2, null]) assert.deepEqual(trouverMotsInterdits(texte(lien(n))), []);
  });
});

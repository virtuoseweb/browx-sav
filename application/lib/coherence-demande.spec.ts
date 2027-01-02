// Lot L0 : cohérence de la page d'une demande et des libellés. Fonctions pures et rendu réel du geste « C'est réglé » (react-dom/server) ; les concordances SQL
// (sujet, cliente en dernier) sont sur base : lib/demandes-base.spec.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { DecisionLue } from '../../store/categories.ts';
import type { ElementChronologie } from '../../store/vue-client.ts';
import { actionsDuService, cleSujetDuDossier, filDejaLu, ligneGmail, raisonLaissee } from './demandes.ts';
import { raisonExacte } from './vocabulaire-categories.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { DEMANDES, MOTIFS_EQUIPE, REGLER_SANS_REPONSE, REPONSE_GMAIL } from './vocabulaire-equipe.ts';

registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(specifier === 'next/navigation' ? 'next/navigation.js' : specifier, context),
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
type Action = (f: FormData) => void;
const { GesteRegle } = await import(new URL('../components/geste-regle.tsx', import.meta.url).href) as {
  GesteRegle: ComponentType<{ dossierId: number; aTraiter: readonly { id: number; marque: unknown | null }[]; clienteAttend: boolean; traiter: Action; rouvrir: Action }>;
};

const le = (h: number) => new Date(Date.UTC(2026, 10, 14, h));
const decision = (id: number, motif: string, h: number, filId = 'f', messageGmail = `m-${id}`): Extract<ElementChronologie, { genre: 'decision' }> =>
  ({ genre: 'decision', le: le(h), id, filId, messageGmail, intentionA: null, intentionB: null, route: 'exception', routeAujourdhui: 'exception', motif, regle: 'r', urgente: false, codeMessage: null, modele: null, langue: null });
const lue = (id: number, h: number, p: Partial<DecisionLue> = {}): DecisionLue => ({ id, le: le(h), a: null, b: null, retenu: null, extraits: [], langue: null, formulaire: null, motif: 'formulaire_non_conforme', ...p });

describe('L0 : la ligne sous le titre quand l\'équipe a répondu dans Gmail', () => {
  const base = { priseParVous: false, tousHumains: true, groupe: 'aVous' as const, clienteApresHumain: false, reponseGmail: null as string | null };
  it('fil HUMAIN dont la cliente a écrit en dernier : « La cliente a écrit après votre réponse », jamais « Vous avez répondu dans Gmail »', () => {
    const l = ligneGmail({ ...base, clienteApresHumain: true });
    assert.equal(l?.texte, 'La cliente a écrit après votre réponse dans Gmail. Le service ne reprend pas cette conversation : à vous de répondre.');
    assert.equal(l?.marque, 'cliente-apres');
    // Même avec une date de réponse connue : la phrase de la cliente passe devant.
    assert.doesNotMatch(ligneGmail({ ...base, clienteApresHumain: true, reponseGmail: 'hier à 8 h 16' })!.texte, /Vous avez répondu/);
    assert.deepEqual(trouverMotsInterdits(l!.texte), []);
  });
  it('demande réglée ou traitée : pas de « à vous de répondre » (la liste ne la range pas « À vous »)', () => {
    for (const groupe of ['reglees', 'traitees', 'attente', 'autre'] as const) assert.equal(ligneGmail({ ...base, groupe, clienteApresHumain: true })?.marque, 'gmail', groupe);
  });
  it('témoins : réponse de l\'équipe sans message de la cliente après, demande prise, rien : les phrases d\'avant', () => {
    assert.equal(ligneGmail({ ...base, reponseGmail: 'hier à 8 h 16' })?.texte, REPONSE_GMAIL.ligneHumain('hier à 8 h 16'));
    assert.equal(ligneGmail({ ...base, tousHumains: false, reponseGmail: 'hier à 8 h 16' })?.texte, REPONSE_GMAIL.ligne('hier à 8 h 16'));
    assert.equal(ligneGmail(base)?.marque, 'gmail');
    assert.equal(ligneGmail({ ...base, tousHumains: false }), null);
    assert.equal(ligneGmail({ ...base, priseParVous: true, clienteApresHumain: true }), null, 'prise par « Je m\'en occupe » : « Vous vous en occupez » parle seul');
  });
});

describe('L0 : motif fil_humain et lecture en panne', () => {
  it('fil_humain : « avant ma lecture » seulement sans lecture antérieure du même fil', () => {
    assert.equal(raisonExacte('fil_humain', {}), 'Répondu dans Gmail avant ma lecture');
    assert.equal(raisonExacte('fil_humain', { filDejaLu: false }), 'Répondu dans Gmail avant ma lecture');
    assert.equal(raisonExacte('fil_humain', { filDejaLu: true }), 'La cliente a écrit après votre réponse dans Gmail');
    assert.equal(raisonLaissee('fil_humain', { filDejaLu: true }), 'Je vous la laisse : la cliente a écrit après votre réponse dans Gmail.');
  });
  it('filDejaLu : une décision plus ancienne du même fil qui a lu ; ni un autre fil, ni l\'exécuteur, ni une décision sans lecture, ni une autre fil_humain', () => {
    const d = decision(5, 'fil_humain', 12);
    assert.equal(filDejaLu(d, [decision(2, 'formulaire_non_conforme', 9)]), true);
    assert.equal(filDejaLu(d, [d]), false);
    assert.equal(filDejaLu(d, [decision(2, 'formulaire_non_conforme', 9, 'autre')]), false, 'autre conversation');
    assert.equal(filDejaLu(d, [decision(2, 'envoi_manuel_echec', 9, 'f', 'manuel:42'), decision(3, 'x', 9, 'f', 'fil:f:1')]), false, 'exécuteur et fil jamais lu');
    assert.equal(filDejaLu(d, [decision(2, 'lecture_impossible', 9), decision(3, 'fil_humain', 9)]), false);
    assert.equal(filDejaLu(d, [decision(6, 'formulaire_non_conforme', 14)]), false, 'une décision plus récente n\'a rien lu avant');
    assert.equal(filDejaLu(decision(5, 'fil_humain', 12), [decision(4, 'formulaire_non_conforme', 12)]), true, 'même instant : l\'identifiant tranche');
  });
  it('journal : une décision fil_humain après une lecture dit que la cliente a écrit, plus « Rien : vous aviez déjà répondu »', () => {
    const chrono = [decision(2, 'formulaire_non_conforme', 9), decision(5, 'fil_humain', 12)];
    const a = actionsDuService(chrono, [], { maintenant: le(20), derniereDecision: 5 });
    assert.equal(a.find((x) => x.le.getTime() === le(12).getTime())!.texte, 'La cliente a écrit après votre réponse dans Gmail.');
    // Témoin : sans lecture antérieure, la phrase d'avant.
    assert.equal(actionsDuService([decision(5, 'fil_humain', 12)], [], { maintenant: le(20), derniereDecision: 5 })[0]!.texte, 'Le service n’a rien fait : vous aviez déjà répondu dans Gmail.');
  });
  it('classification_absente : « Lecture automatique en échec : à lire », jamais « message pas compris », partout où le motif se lit', () => {
    assert.equal(raisonExacte('classification_absente'), 'Lecture automatique en échec : à lire');
    assert.equal(MOTIFS_EQUIPE.classification_absente, 'Lecture automatique en échec : à lire');
    assert.doesNotMatch(raisonLaissee('classification_absente') ?? '', /pas compris/);
    assert.deepEqual(trouverMotsInterdits(raisonExacte('classification_absente')!), []);
  });
});

describe('L0 : le sujet ignore la lecture d\'une décision classification_absente', () => {
  it('la catégorie du formulaire passe devant une lecture issue de la panne (B seule)', () => {
    const ds = [lue(1, 9, { formulaire: 'Retour / Remboursement' }), lue(2, 10, { b: 'hors_perimetre', motif: 'classification_absente', formulaire: 'Retour / Remboursement' })];
    assert.equal(cleSujetDuDossier(null, ds), 'retractation');
    // Témoin : la même lecture, sous un autre motif, est retenue.
    assert.notEqual(cleSujetDuDossier(null, [lue(1, 9, { formulaire: 'Retour / Remboursement' }), lue(2, 10, { b: 'suivi_colis', motif: 'divergence_ab', formulaire: 'Retour / Remboursement' })]), 'retractation');
    assert.equal(cleSujetDuDossier(null, [lue(2, 10, { b: 'suivi_colis', motif: 'classification_absente' })]), null, 'aucune autre source : « Demande », jamais la lecture en panne');
  });
});

describe('L0 : « C\'est réglé » quand la cliente a écrit en dernier', () => {
  const traiter: Action = () => undefined;
  const rouvrir: Action = () => undefined;
  const rendre = (clienteAttend: boolean, aTraiter: { id: number; marque: unknown | null }[]) =>
    renderToStaticMarkup(createElement(GesteRegle, { dossierId: 54, aTraiter, clienteAttend, traiter, rouvrir }));
  const ouverte = [{ id: 7, marque: null }];
  it('la cliente attend : la question précède l\'envoi, dans un panneau replié', () => {
    const html = rendre(true, ouverte);
    assert.match(html, /<details[^>]*data-geste="traiter-confirmation"/);
    assert.ok(!/<details[^>]* open/.test(html), 'replié au départ : rien ne se poste d\'un clic');
    assert.ok(html.includes(REGLER_SANS_REPONSE.question));
    assert.match(html, /<summary[^>]*>C’est réglé<\/summary>/);
    assert.match(html, /data-geste="traiter"[^>]*>Oui, marquer réglée</);
    assert.ok(html.indexOf(REGLER_SANS_REPONSE.question) < html.indexOf('data-geste="traiter"'));
    assert.deepEqual(trouverMotsInterdits(REGLER_SANS_REPONSE.question), []);
  });
  it('sinon, inchangé : le bouton poste tout de suite, sans question', () => {
    const html = rendre(false, ouverte);
    assert.doesNotMatch(html, /details|summary/);
    assert.ok(!html.includes(REGLER_SANS_REPONSE.question));
    assert.match(html, /data-geste="traiter"[^>]*>C’est réglé</);
  });
  it('« Pas réglé » ne demande rien, même quand la cliente attend ; rien à régler : rien', () => {
    const html = rendre(true, [{ id: 7, marque: { par: 'x' } }]);
    assert.doesNotMatch(html, /details/);
    assert.match(html, /data-geste="rouvrir"[^>]*>Pas réglé</);
    assert.equal(rendre(true, []), '');
  });
});

describe('L0 : explication de l\'onglet « Traitées par le service »', () => {
  it('dit que ces demandes sont aussi dans un autre onglet, sans mot interdit', () => {
    const t = DEMANDES.explications.traitees;
    assert.match(t, /les mêmes demandes sont aussi dans l’onglet de cette étiquette/);
    assert.deepEqual(trouverMotsInterdits(t), []);
  });
});

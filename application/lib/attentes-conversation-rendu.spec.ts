// VUE-ATTENTES-CONVERSATION (lot 3) : section « Ce que le service attend » de l'onglet « En attente » (components/attentes-conversation.tsx), rendue par
// react-dom/server : comptes par attente, une ligne par demande avec lien, ancienneté, mention de prise en main, tri, lecture en échec, et branchement
// dans la page Demandes (onglet « En attente » seulement, hors vue simulée).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { DossierEnAttente } from '../../store/attentes.ts';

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

type Props = { attentes: readonly DossierEnAttente[] | null; maintenant: Date; tri: string; libelles?: ReadonlyMap<number, string>; noms?: ReadonlyMap<number, string> | null | 'chargement'; cadre?: 'onglet' | 'fiche'; filtre?: boolean };
const mod = await import(new URL('../components/attentes-conversation.tsx', import.meta.url).href) as {
  AttentesConversation: ComponentType<Props>; trierAttentes: (l: readonly DossierEnAttente[], tri: string) => DossierEnAttente[]; anciennete: (d: Date, m: Date) => number;
};
const MAINTENANT = new Date('2026-11-19T12:00:00Z');
const jours = (n: number): Date => new Date(MAINTENANT.getTime() - n * 86_400_000);
const a = (dossierId: number, attenteDe: DossierEnAttente['attenteDe'], j: number, gelee = false): DossierEnAttente => ({ dossierId, attenteDe, depuis: jours(j), gelee, source: 'conversation' });
const rendre = (attentes: readonly DossierEnAttente[] | null, tri = 'recentes', libelles?: ReadonlyMap<number, string>): string => renderToStaticMarkup(createElement(mod.AttentesConversation, { attentes, maintenant: MAINTENANT, tri, libelles }));
const ordre = (html: string): string[] => [...html.matchAll(/data-demande="(\d+)"/g)].map((m) => m[1]!);

describe('section « Ce que le service attend » (VUE-ATTENTES-CONVERSATION)', () => {
  const l = [a(7, 'cliente', 2), a(3, 'futurlog', 90), a(9, 'equipe', 0, true), a(5, 'evenement', 31)];

  it('une ligne par attente, lien vers la demande, ancienneté et qui doit agir', () => {
    const html = rendre(l);
    assert.match(html, /<h2[^>]*>Ce que le service attend<\/h2>/);
    for (const id of [3, 5, 7, 9]) assert.match(html, new RegExp(`href="/dossiers/${id}"`));
    assert.match(html, /data-demande="3"[^]*?Réponse de Futurlog[^]*?depuis 90 jours[^]*?Futurlog/);
    assert.match(html, /data-demande="9"[^]*?Un geste de votre équipe[^]*?depuis aujourd’hui[^]*?<span class="dm-ligne-traitement secondaire" data-attente-prise="true">votre équipe s’en occupe<\/span>/,
      'ATTENTES-LIGNE-390 : « votre équipe s’en occupe » sur sa propre rangée, jamais coupé dans la cellule du sujet');
    assert.doesNotMatch(html, /data-attentes-definition/, 'fiche d’une cliente : pas de phrase sur l’onglet ni le Journal du jour');
    assert.match(html, /data-demande="7"[^]*?depuis 2 jours/);
    // Décision de Brow.X du 2026-11-30 (remplace H10 c) : la page dit la relance de Futurlog tous les 4 jours, plus « sans relance ».
    assert.match(html, /Sans réponse de Futurlog, le service relance la réclamation tous les 4 jours : ces demandes restent ici jusqu’à sa réponse/);
    assert.doesNotMatch(html, /Futurlog répond toujours/);
    // Vrai ou rien (ux-equipe principe 3) : aucune relance de la cliente ne part aujourd'hui, la page ne dit jamais le contraire.
    assert.match(html, /Le service ne relance pas encore les clientes : à vous de relancer une cliente sans réponse/);
    assert.doesNotMatch(html, /est relancée/);
  });

  it('chaque ligne est nommée par le sujet de la demande, jamais par son numéro (ux-equipe principe 1)', () => {
    const html = rendre(l, 'recentes', new Map([[3, 'Demande, suivi de colis'], [7, 'Demande, livré non reçu']]));
    assert.match(html, /data-demande="3"[^]*?<span class="dm-ligne-nom">Demande, suivi de colis<\/span>/);
    assert.match(html, /data-demande="5"[^]*?<span class="dm-ligne-nom">Demande<\/span>/, 'sujet inconnu ou lecture en échec : « Demande »');
    const texte = html.replace(/<[^>]*>/g, ' ');
    assert.doesNotMatch(texte, /\b(3|5|7|9)\b(?! jours?)/, 'aucun numéro de demande dans le texte rendu');
  });

  it('onglet : « Réponse de la cliente » comptée, jamais listée (la liste dessous la montre) ; la définition sur l’onglet seulement', () => {
    const onglet = (filtre: boolean) => renderToStaticMarkup(createElement(mod.AttentesConversation, { attentes: [...l, a(11, 'cliente', 1)], maintenant: MAINTENANT, tri: 'recentes', cadre: 'onglet', filtre }));
    const html = onglet(false);
    assert.match(html, /data-attente-compte="cliente"><dt>Réponse de la cliente<\/dt><dd>2<\/dd>/);
    assert.doesNotMatch(html, /data-attente="cliente"/, 'aucune ligne « Réponse de la cliente » répétée');
    assert.deepEqual(ordre(html), ['9', '5', '3']);
    assert.match(html, /<p class="caption secondaire marge-nulle" data-attentes-definition="true">« Réponse de la cliente » compte les demandes listées ci-dessous : vous lui avez répondu et elle n’a pas récrit\. Le même nombre que l’onglet et le Journal du jour\.<\/p>/,
      'ATTENTES-ONGLET-COHERENCE : la définition dite en une phrase');
    const filtree = onglet(true);
    assert.match(filtree, /Le même nombre que l’onglet, sous le même filtre\./);
    assert.doesNotMatch(filtree, /Journal du jour/, 'sous un filtre, le Journal du jour (sans filtre) n’est pas promis égal');
    const seule = renderToStaticMarkup(createElement(mod.AttentesConversation, { attentes: [a(4, 'cliente', 1)], maintenant: MAINTENANT, tri: 'recentes', cadre: 'onglet' }));
    assert.match(seule, /<dd>1<\/dd>/);
    assert.doesNotMatch(seule, /<ul/, 'rien à lister : aucune liste vide');
  });

  it('onglet : comptes par attente, dans l’ordre équipe, cliente, Futurlog, événement ; la fiche d’une cliente ne les répète pas (FICHE-SANS-DOUBLON-1223)', () => {
    const attentes = [...l, a(11, 'cliente', 1)];
    assert.doesNotMatch(rendre(attentes), /data-attente-compte/);
    const html = renderToStaticMarkup(createElement(mod.AttentesConversation, { attentes, maintenant: MAINTENANT, tri: 'recentes', cadre: 'onglet' }));
    assert.deepEqual([...html.matchAll(/data-attente-compte="(\w+)"><dt>[^<]*<\/dt><dd>(\d+)/g)].map((m) => `${m[1]}=${m[2]}`), ['equipe=1', 'cliente=2', 'futurlog=1', 'evenement=1']);
  });

  it('tri : les plus récentes d’abord par défaut (celui de la page), les plus anciennes avec le tri « attente »', () => {
    assert.deepEqual(ordre(rendre(l)), ['9', '7', '5', '3']);
    assert.deepEqual(ordre(rendre(l, 'attente')), ['3', '5', '7', '9']);
    assert.deepEqual(mod.trierAttentes([a(4, 'cliente', 3), a(2, 'equipe', 3)], 'attente').map((x) => x.dossierId), [2, 4]);
  });

  it('ancienneté en jours pleins, jamais négative', () => {
    assert.equal(mod.anciennete(jours(1.9), MAINTENANT), 1);
    assert.equal(mod.anciennete(new Date(MAINTENANT.getTime() + 3_600_000), MAINTENANT), 0);
  });

  it('rien en attente : aucune section ; lecture en échec : dite, sans liste', () => {
    assert.equal(rendre([]), '');
    const html = rendre(null);
    assert.match(html, /data-attentes-illisibles/);
    assert.doesNotMatch(html, /dm-ligne/);
  });

  it('branchée dans Demandes : onglet « En attente » seulement, lecture en échec rattrapée', () => {
    const page = readFileSync(new URL('../app/(app)/dossiers/(liste)/page.tsx', import.meta.url), 'utf8');
    assert.match(page, /vue === 'attente' \? lireAttentesDuService\(db, maintenant, sujet, filtres\)\.catch\(\(\) => null\) : Promise\.resolve\(undefined\)/, 'les mêmes filtres que l’onglet');
    assert.match(page, /\{vue === 'attente' && attentes !== undefined && <AttentesNommees attentes=\{attentes\} clientes=\{clientesAttentes\} cites=\{citesAttentes\} maintenant=\{maintenant\} tri=\{tri\} libelles=\{libellesAttentes\} filtre=\{sujet !== null \|\| nonReglees !== null \|\| futurlog\} banniere=\{lues\.length === 0\} \/>\}/);
    assert.match(page, /const idsAttentes = \[\.\.\.new Set\(\(attentes \?\? \[\]\)\.filter\(\(x\) => x\.attenteDe !== 'cliente'\)/, 'noms lus pour les seules lignes listées');
    assert.match(page, /sujetsDesDossiers\(db, idsAttentes\)[^]*?nomDuLien\(null, sujetAffiche\(cle\)\)/);
    assert.doesNotMatch(page, /attentesSeules/, 'l’état vide de l’onglet n’est plus masqué par le bloc');
  });
  it('ATTENTES-NOMS : le nom court de la cliente en tête, le sujet ensuite ; squelette pendant la lecture ; sans nom, le sujet', () => {
    const libelles = new Map([[3, 'Demande, suivi de colis'], [7, 'Demande, livré non reçu']]);
    const avec = renderToStaticMarkup(createElement(mod.AttentesConversation, { attentes: l, maintenant: MAINTENANT, tri: 'recentes', libelles, noms: new Map([[7, 'Léa M.']]) }));
    assert.match(avec, /data-demande="7"[^]*?<span class="dm-ligne-nom" data-nom-attente="">Léa M\.<\/span><span class="dm-ligne-sujet">Demande, livré non reçu · Réponse de la cliente<\/span>/);
    assert.match(avec, /data-demande="3"[^]*?<span class="dm-ligne-nom">Demande, suivi de colis<\/span><span class="dm-ligne-sujet">Réponse de Futurlog<\/span>/, 'sans nom lu : le sujet');
    const chargement = renderToStaticMarkup(createElement(mod.AttentesConversation, { attentes: l, maintenant: MAINTENANT, tri: 'recentes', libelles, noms: 'chargement' }));
    assert.equal([...chargement.matchAll(/class="squelette dm-squelette-nom" aria-label="Recherche du nom"/g)].length, 4);
    const panne = renderToStaticMarkup(createElement(mod.AttentesConversation, { attentes: l, maintenant: MAINTENANT, tri: 'recentes', libelles, noms: null }));
    assert.match(panne, /data-demande="7"[^]*?<span class="dm-ligne-nom">Demande, livré non reçu<\/span>/, 'Shopify sans réponse : le sujet');
  });
});

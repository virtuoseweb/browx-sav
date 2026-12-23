// Livraison et suivi d'une commande (Lot A, 2026-11-15) : lien de suivi vérifié par la liste fermée, adresse, point relais, colis Futurlog et rendu
// partagé (components/livraison-vue.tsx). Fixtures synthétiques. Même crochet de chargement .tsx que lib/affichage.spec.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import type { LivraisonShopify } from '../../connectors/shopify.ts';
import type { LigneEtatFuturlog } from '../../store/etats-futurlog.ts';
import { adresseEnLignes, baseDeReexpedition, lienSuiviAffichable, numerosLivraisonAffichables, transporteurShopifyAffichable } from './livraison.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import type { Role } from './role.ts';
import { ETAT_EXPEDITION_SHOPIFY, LIVRAISON } from './vocabulaire-equipe.ts';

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

type Entree = { l: LivraisonShopify; role?: Role; maintenant: Date; futurlog: { lue: boolean; ligne: LigneEtatFuturlog | undefined } | null };
const { LivraisonVue } = await import(new URL('../components/livraison-vue.tsx', import.meta.url).href) as { LivraisonVue: ComponentType<Entree> };
const MAINTENANT = new Date('2026-11-15T10:00:00Z');
const rendre = (e: Omit<Entree, 'maintenant'>): string => renderToStaticMarkup(createElement(LivraisonVue, { maintenant: MAINTENANT, ...e }));
const texte = (html: string) => html.replace(/<[^>]*>/g, ' ');

const adresse = { destinataire: 'Camille Exemple', societe: null, ligne1: '1 rue Fictive', ligne2: null, codePostal: '75000', ville: 'Ville-Test', pays: 'France', telephone: null };
const base: LivraisonShopify = {
  numero: '#15400', email: 'cliente@example.test', telephone: '0600000000', adresse, facturation: null,
  modes: [{ titre: 'Livraison standard', code: 'std', source: 'shopify' }], pointRelais: null, expeditions: [],
};
const suivi = (o: Partial<LivraisonShopify['expeditions'][number]['suivis'][number]> = {}) => ({ transporteur: 'Colissimo', numero: 'AB123456', url: 'https://www.laposte.fr/suivi?code=AB123456', ...o });
const expedition = (suivis = [suivi()], o = {}) => ({ statut: 'SUCCESS', etat: 'IN_TRANSIT', creeeLe: '2026-11-10T09:00:00Z', livreeLe: null, suivis, ...o });

describe('lienSuiviAffichable : jamais un href arbitraire', () => {
  it('domaine de la liste fermée avec le n° dans le lien : rendu tel quel (http compris)', () => {
    assert.equal(lienSuiviAffichable({ numero: 'AB123', url: 'https://www.laposte.fr/suivi?code=AB123' }), 'https://www.laposte.fr/suivi?code=AB123');
    assert.equal(lienSuiviAffichable({ numero: 'AB123', url: 'http://www.mondialrelay.com/suivi?n=AB123' }), 'http://www.mondialrelay.com/suivi?n=AB123');
  });
  it('refusé : domaine hors liste, domaine collé, javascript:, identifiants, port, n° absent du lien, lien ou n° absent', () => {
    for (const url of [
      'https://evil.example/suivi?code=AB123', 'https://www.laposte.fr.evil.example/suivi?code=AB123', 'javascript:alert(1)//www.laposte.fr/AB123',
      'https://user:pw@www.laposte.fr/suivi?code=AB123', 'https://www.laposte.fr:8443/suivi?code=AB123', 'ftp://www.laposte.fr/AB123', 'https://www.laposte.fr/suivi?code=AUTRE',
    ]) assert.equal(lienSuiviAffichable({ numero: 'AB123', url }), null, url);
    assert.equal(lienSuiviAffichable({ numero: 'AB123', url: null }), null);
    assert.equal(lienSuiviAffichable({ numero: null, url: 'https://www.laposte.fr/suivi?code=AB123' }), null);
  });
});

describe('adresse et référence de réexpédition', () => {
  it('adresse en lignes d\'enveloppe, parties absentes sautées', () => {
    assert.deepEqual(adresseEnLignes({ ...adresse, societe: 'Salon Test', ligne2: 'Bât. B' }), ['Camille Exemple', 'Salon Test', '1 rue Fictive', 'Bât. B', '75000 Ville-Test', 'France']);
    assert.deepEqual(adresseEnLignes({ ...adresse, destinataire: null, codePostal: null, pays: null }), ['1 rue Fictive', 'Ville-Test']);
  });
  it('<chiffres>BIS : n° de base ; toute autre référence : null', () => {
    assert.equal(baseDeReexpedition('14975BIS'), '14975');
    assert.equal(baseDeReexpedition('#14975bis'), '14975');
    for (const r of ['CMDSORTIEBXRU', 'S-CONSO', '14975', 'BIS', 'X14975BIS', '14975BIS2', '14975BI', '']) assert.equal(baseDeReexpedition(r), null, r);
  });
});

describe('numerosLivraisonAffichables : jamais la commande d\'une autre personne', () => {
  const fiche = (numero: string, o: Partial<{ commande: unknown; duClient: boolean }> = {}) => ({ numero, commande: { creeeLe: '2026-11-01' }, duClient: true, ...o });
  it('commande de la cliente : affichée', () => {
    assert.deepEqual(numerosLivraisonAffichables(['#1'], [fiche('#1')], null), ['#1']);
    assert.deepEqual(numerosLivraisonAffichables(['#1'], [fiche('#1')], 'adresse'), ['#1']);
  });
  it('commande d\'une autre adresse : aucun bloc ; rattachée par le nom : affichée', () => {
    const autre = [fiche('#2', { duClient: false })];
    assert.deepEqual(numerosLivraisonAffichables(['#2'], autre, null), []);
    assert.deepEqual(numerosLivraisonAffichables(['#2'], autre, 'adresse'), []);
    assert.deepEqual(numerosLivraisonAffichables(['#2'], autre, 'nom'), ['#2']);
    assert.deepEqual(numerosLivraisonAffichables(['#2'], autre, 'commande'), ['#2']);
    for (const par of ['suivi', 'email_cite', 'telephone'] as const) assert.deepEqual(numerosLivraisonAffichables(['#2'], autre, par), ['#2'], par);
  });
  it('Shopify non lu, fiche absente ou commande introuvable : aucun bloc', () => {
    assert.deepEqual(numerosLivraisonAffichables(['#1'], null, 'commande'), []);
    assert.deepEqual(numerosLivraisonAffichables(['#1'], [], null), []);
    assert.deepEqual(numerosLivraisonAffichables(['#1'], [fiche('#1', { commande: null })], 'nom'), []);
  });
  it('mélange : seules les commandes de la cliente restent, dans l\'ordre', () => {
    assert.deepEqual(numerosLivraisonAffichables(['#1', '#2', '#3'], [fiche('#1'), fiche('#2', { duClient: false }), fiche('#3')], null), ['#1', '#3']);
  });
});

describe('panneau de la demande : le filtre est branché', () => {
  it('le bloc « Livraison et suivi » ne part que de numerosLivraisonAffichables, sans second affichage des colis Futurlog', () => {
    const src = readFileSync(fileURLToPath(new URL('../app/(app)/dossiers/[id]/vue-equipe.tsx', import.meta.url)), 'utf8');
    assert.match(src, /numerosLivraisonAffichables\(x\.verifiees\.numeros\.filter\(commandeAffichable\), fiches, x\.verifiees\.retrouvee\)\.map/);
    assert.match(src, /<LivraisonSuivi numero=\{n\} role="equipe" lectureP=\{livraisonDeLaPage\(n\)\} avecFuturlog=\{false\} \/>/);
  });
});

describe('transporteur Shopify', () => {
  it('« TRANSPORT » (DHL chez Shopify) et le vide ne sont pas affichés ; un nom clair l\'est', () => {
    assert.equal(transporteurShopifyAffichable('TRANSPORT'), null);
    assert.equal(transporteurShopifyAffichable(' transport '), null);
    assert.equal(transporteurShopifyAffichable(null), null);
    assert.equal(transporteurShopifyAffichable('Colissimo'), 'Colissimo');
  });
});

describe('LivraisonVue', () => {
  it('adresse de livraison, mode, contact ; pas de point relais', () => {
    const html = rendre({ l: base, role: 'equipe', futurlog: null });
    assert.match(html, /data-adresse-livraison="oui"/);
    assert.match(html, /1 rue Fictive/);
    assert.match(html, /75000 Ville-Test/);
    assert.match(html, /Livraison standard/);
    assert.match(html, /cliente@example\.test/);
    assert.doesNotMatch(html, /data-point-relais|Livraison en point relais|data-facturation/);
  });
  it('point relais : mention claire, nom et adresse du point, destinataire', () => {
    const l = { ...base, pointRelais: { nom: 'Tabac Test', adresse: { ...adresse, societe: 'Tabac Test', ligne1: '5 place Fictive' }, indice: 'titre' as const } };
    const html = rendre({ l, role: 'equipe', futurlog: null });
    assert.match(html, /Livraison en point relais/);
    assert.match(html, /data-point-relais="titre"/);
    assert.match(html, /Tabac Test/);
    assert.match(html, /5 place Fictive/);
    assert.match(html, /Pour<\/dt><dd>Camille Exemple/);
    assert.doesNotMatch(html, /data-adresse-livraison/);
  });
  it('états Shopify : « en retard » et « pris en charge » en mots, livrée avec sa date', () => {
    const html = rendre({ l: { ...base, expeditions: [expedition([suivi()], { etat: 'DELAYED' }), expedition([suivi({ numero: 'ZZ1', url: null })], { etat: 'DELIVERED', livreeLe: '2026-11-12T09:00:00Z' })] }, role: 'equipe', futurlog: null });
    assert.match(html, /en retard/);
    assert.match(html, /livrée le/);
    assert.equal(ETAT_EXPEDITION_SHOPIFY.CARRIER_PICKED_UP, 'pris en charge par le transporteur');
    assert.doesNotMatch(html, /état inconnu/);
  });
  it('transporteur Shopify « TRANSPORT » non affiché', () => {
    const html = rendre({ l: { ...base, expeditions: [expedition([suivi({ transporteur: 'TRANSPORT' })])] }, role: 'equipe', futurlog: null });
    assert.doesNotMatch(html, /TRANSPORT/);
  });
  it('facturation affichée seulement quand elle diffère', () => {
    const html = rendre({ l: { ...base, facturation: { ...adresse, ligne1: '2 avenue Autre' } }, role: 'equipe', futurlog: null });
    assert.match(html, /data-facturation="differente"/);
    assert.match(html, /2 avenue Autre/);
  });
  it('suivi Shopify : lien cliquable dans un nouvel onglet quand il passe la liste fermée', () => {
    const html = rendre({ l: { ...base, expeditions: [expedition()] }, role: 'equipe', futurlog: null });
    assert.match(html, /<a href="https:\/\/www\.laposte\.fr\/suivi\?code=AB123456" target="_blank" rel="noopener noreferrer" data-lien-suivi="true">Suivre le colis<\/a>/);
    assert.match(html, /en chemin/);
    assert.match(html, /AB123456/);
  });
  it('lien hors liste : le n° reste en texte, aucun href', () => {
    const html = rendre({ l: { ...base, expeditions: [expedition([suivi({ url: 'https://evil.example/suivi?code=AB123456' })])] }, role: 'equipe', futurlog: null });
    assert.doesNotMatch(html, /href=|evil\.example|data-lien-suivi/);
    assert.match(html, /n° de suivi <span class="code">AB123456<\/span>/);
  });
  it('lien absent, n° présent : texte seul ; aucun suivi : phrase', () => {
    assert.doesNotMatch(rendre({ l: { ...base, expeditions: [expedition([suivi({ url: null })])] }, role: 'equipe', futurlog: null }), /href=/);
    assert.match(rendre({ l: base, role: 'equipe', futurlog: null }), /Pas encore de suivi dans Shopify\./);
  });
  it('colis Futurlog : transporteur en clair (enlèvement compris), état, date, n° ; code en infobulle pour l\'administration seulement', () => {
    const ligne: LigneEtatFuturlog = {
      commande: '#15400', vuLe: MAINTENANT,
      expeditions: [{ etat: 'Expédiée', codeEtat: 40, colis: [
        { transporteur: 'MRE_24R', numeroSuivi: '98765', etat: 'Livré', codeEtat: 90, dateExpedition: '2026-11-11' },
        { transporteur: 'ENL_COL', numeroSuivi: null, etat: 'Colisé', codeEtat: 35, dateExpedition: null },
      ] }],
    } as unknown as LigneEtatFuturlog;
    const equipe = rendre({ l: base, role: 'equipe', futurlog: { lue: true, ligne } });
    assert.match(equipe, /Mondial Relay/);
    assert.match(equipe, /Enlèvement à l’entrepôt/);
    assert.match(equipe, /98765/);
    assert.doesNotMatch(equipe, /MRE_24R|ENL_COL|title=/);
    assert.match(rendre({ l: base, role: 'admin', futurlog: { lue: true, ligne } }), /title="code MRE_24R"/);
    assert.match(rendre({ l: base, role: 'equipe', futurlog: { lue: true, ligne: { ...ligne, renvoi: '15400BIS' } } }), /data-renvoi="15400BIS"[^]*Renvoi 15400BIS/, 'RENVOI-SUIVI-1223');
    assert.doesNotMatch(equipe, /data-renvoi/);
    assert.match(rendre({ l: base, role: 'equipe', futurlog: { lue: true, ligne: undefined } }), /Futurlog n’a pas encore de colis/);
    assert.match(rendre({ l: base, role: 'equipe', futurlog: { lue: false, ligne: undefined } }), /pas pu lire Futurlog/);
  });
  it('équipe : aucun code Shopify ni mot interdit ; administration : le code du mode en infobulle', () => {
    const html = rendre({ l: { ...base, expeditions: [expedition()] }, role: 'equipe', futurlog: null });
    assert.doesNotMatch(html, /title=|std|SUCCESS|IN_TRANSIT/);
    assert.deepEqual(trouverMotsInterdits(texte(html)), []);
    assert.match(rendre({ l: base, role: 'admin', futurlog: null }), /title="std · shopify"/);
  });
  it('vocabulaire : aucun mot interdit dans les libellés ni dans les états d\'expédition', () => {
    for (const v of [...Object.values(LIVRAISON), ...Object.values(ETAT_EXPEDITION_SHOPIFY)]) assert.deepEqual(trouverMotsInterdits(v), [], v);
    for (const v of Object.values(LIVRAISON)) assert.doesNotMatch(v, /—|–/, v);
  });
});

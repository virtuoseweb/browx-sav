// Onglet « Simulé » (lot L3) : règles pures (ce que le service aurait fait, raisons, comptes), vue non exclusive, mots d'équipe, rendu réel (react-dom/server) de
// l'onglet et de « Voir la réponse que le service aurait écrite » (aucun bouton d'envoi), et refus de ce bouton par le vrai chemin du proposeur avec un faux
// dépôt. Les comptes sur base sont dans lib/simule-base.spec.ts. Aucun appel réseau, données synthétiques.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { NOM_OUTIL } from '../../core/proposition.ts';
import { GROUPE_DE_VUE, VUES, VUES_GROUPES, VUE_SIMULE, estVueGroupe, libelleVue, lireVue } from './demandes.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import { simulerReponseDuService } from './proposer-reponse.ts';
import type { DepotProposer } from './proposer-reponse.ts';
import { GENRES_SIMULES, bilanSimule, decisionSimuleeLue, genreSimule, phraseSimulee, raisonDeLaDecision } from './simule.ts';
import type { DecisionSimulee } from './simule.ts';
import { ORDRE_RAISONS_SIMULEES, RAISONS_SIMULEES, raisonSimulee } from './vocabulaire-categories.ts';
import { SIMULE } from './vocabulaire-equipe.ts';
import { CARTE } from './vocabulaire-simulations.ts';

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
const { BilanSimuleVue, LignesSimulees } = await import(new URL('../components/demandes-simulees.tsx', import.meta.url).href) as {
  BilanSimuleVue: ComponentType<{ bilan: ReturnType<typeof bilanSimule> }>;
  LignesSimulees: ComponentType<{ lignes: { id: number; client?: string | null; commande?: string | null; sujet: string | null; recuLe: Date; recuSource: 'gmail' | 'lecture'; decision: DecisionSimulee | null }[]; maintenant: Date; noms?: Record<string, { nom: string | null }> | null }>;
};
type PropsVue = { etat: { statut: 'repos' | 'ok' | 'refus'; texte: string; message: string; restantes: string[] }; proposition: 'ouverte' | 'coupee' | 'plafond'; enCours: boolean; idRaison: string; demander: () => void };
const { VueReponseSimulee } = await import(new URL('../components/reponse-simulee-vue.tsx', import.meta.url).href) as { VueReponseSimulee: ComponentType<PropsVue> };

const dec = (p: Partial<DecisionSimulee> = {}): DecisionSimulee => ({ source: 'simulation', route: 'modele_brow_x', aujourdhui: 'modele_brow_x', motif: 'modele', code: 'T6', actions: [], ...p });
const texteDe = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, '’').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const MAINTENANT = new Date('2026-11-16T10:00:00Z');

describe('vue « Simulé » : non exclusive', () => {
  it('« simule » est une vue, la dernière ; elle n\'a pas de groupe : les cinq groupes et leurs vues sont ceux d\'avant', () => {
    assert.deepEqual([...VUES], [...VUES_GROUPES, 'simule']);
    assert.equal(VUES.at(-1), VUE_SIMULE);
    assert.deepEqual(Object.keys(GROUPE_DE_VUE).sort(), ['a-vous', 'attente', 'autres', 'reglees', 'traitees']);
    assert.equal(estVueGroupe('simule'), false);
    assert.equal(estVueGroupe('traitees'), true);
    assert.equal(libelleVue('simule'), 'Simulé');
    assert.equal(lireVue({ vue: 'simule' }), 'simule');
    assert.deepEqual(VUES_GROUPES.map(libelleVue), ['À vous de répondre', 'En attente de la cliente', 'Traitées par le service', 'Réglées', 'Autres demandes']);
  });
});

describe('ce que le service aurait fait', () => {
  it('route permise aujourd\'hui : réponse type, réclamation Futurlog, laissée, rien, ou pas encore simulée', () => {
    assert.equal(genreSimule(dec()), 'repond');
    assert.equal(genreSimule(dec({ route: 'flux_1_C', aujourdhui: 'flux_1_C', code: null, actions: ['F1'] })), 'reclamation');
    assert.equal(genreSimule(dec({ route: 'flux_4', aujourdhui: 'flux_4', code: null, actions: ['F5'] })), 'reclamation');
    assert.equal(genreSimule(dec({ route: 'exception', aujourdhui: 'exception', code: null })), 'laisse');
    assert.equal(genreSimule(dec({ route: 'aucune_action', aujourdhui: 'aucune_action', code: null })), 'rien');
    assert.equal(genreSimule(null), 'pasSimulee');
    // Prévue mais pas ouverte aujourd'hui : il ne l'aurait PAS traitée seul, même avec une réclamation dans les actions.
    assert.equal(genreSimule(dec({ route: 'flux_1_C', aujourdhui: 'exception', actions: ['F1'] })), 'laisse');
  });
  it('phrases : conditionnel partout, modèle nommé, jamais un code', () => {
    assert.equal(phraseSimulee(dec()), 'Le service aurait envoyé la réponse type « Livré non reçu : n° de commande ».');
    assert.equal(phraseSimulee(dec({ route: 'flux_1_C', aujourdhui: 'flux_1_C', code: null, actions: ['F1'] })), 'Le service aurait ouvert une réclamation Futurlog (colis immobile).');
    assert.equal(phraseSimulee(dec({ route: 'exception', aujourdhui: 'exception', motif: 'intention_facture_sans_flux', code: null })), 'Il vous l’aurait laissée : aucun modèle Brow.X ne correspond à ce cas.');
    assert.equal(phraseSimulee(dec({ route: 'aucune_action', aujourdhui: 'aucune_action', code: null })), 'Il n’aurait rien fait.');
    assert.equal(phraseSimulee(null), 'Pas encore simulée : le service n’a pas encore lu ni simulé cette demande.');
  });
  it('raison d\'une demande laissée : null pour toute autre ; les motifs vus en base tombent dans la bonne raison', () => {
    assert.equal(raisonDeLaDecision(dec()), null);
    assert.equal(raisonDeLaDecision(null), null);
    const cas: [string, string, string, string][] = [
      ['piece_jointe_inattendue', 'exception', 'exception', 'sensible'], ['menace', 'exception', 'exception', 'sensible'], ['signal_evenement_transporteur', 'exception', 'exception', 'sensible'], ['retrait_en_difficulte', 'exception', 'exception', 'sensible'],
      ['intention_autre_sav_sans_flux', 'exception', 'exception', 'sans_modele'], ['intention_hors_perimetre_sans_flux', 'exception', 'exception', 'sans_modele'],
      ['precision_divergente', 'exception', 'exception', 'information_manquante'], ['veto_t9', 'exception', 'exception', 'information_manquante'],
      ['reference_temporelle_non_verifiee', 'exception', 'exception', 'information_manquante'], ['historique_colisage_insuffisant', 'exception', 'exception', 'information_manquante'],
      ['mixed', 'exception', 'exception', 'lecture_incertaine'], ['preuve_invalide', 'exception', 'exception', 'lecture_incertaine'], ['divergence_ab', 'exception', 'exception', 'lecture_incertaine'],
      ['manques_differents', 'exception', 'exception', 'lecture_incertaine'], ['classification_absente', 'exception', 'exception', 'lecture_en_echec'], ['fil_humain', 'exception', 'exception', 'reprise'],
      ['retractation_retour', 'exception', 'exception', 'remboursement'], ['retour_ou_remboursement_existant', 'exception', 'exception', 'remboursement'], ['remboursement_demande', 'exception', 'exception', 'remboursement'],
      ['t9_precision', 'modele_brow_x', 'exception', 'fermee'], ['commande_en_preparation', 'modele_brow_x', 'exception', 'fermee'], ['motif_jamais_vu', 'exception', 'exception', 'autre'],
      // Lot 5 (T13, T15) : changement d'adresse sans modèle, colis immobile à traiter (« autre »), identité et historique à compléter, envois fermés.
      ['changement_adresse_ou_relais', 'exception', 'exception', 'sans_modele'], ['trop_tard_colis_immobile', 'exception', 'exception', 'autre'],
      ['commande_trop_avancee', 'modele_brow_x', 'exception', 'fermee'], ['question_produit_attente', 'modele_brow_x', 'exception', 'fermee'],
      ['historique_insuffisant', 'exception', 'exception', 'information_manquante'],
      // Lot 6 (T16, T18) : retour ou remboursement demandé, défaut d'usage et photos reçues (sensible), commande non livrée, conversation en cours,
      // démarchage et partenariat laissés (« autre »), envois fermés.
      ['defaut_decision_demandee', 'exception', 'exception', 'remboursement'], ['defaut_non_visible', 'exception', 'exception', 'sensible'],
      ['photos_produit_recues', 'exception', 'exception', 'sensible'], ['produit_defectueux_non_livre', 'exception', 'exception', 'information_manquante'],
      ['conversation_en_cours', 'exception', 'exception', 'reprise'], ['demarchage_commercial', 'exception', 'exception', 'autre'],
      ['partenariat_avec_commande', 'exception', 'exception', 'autre'], ['partenariat_expediteur_non_verifie', 'exception', 'exception', 'autre'],
      ['produit_defectueux_photos', 'modele_brow_x', 'exception', 'fermee'], ['partenariat_reponse_attente', 'modele_brow_x', 'exception', 'fermee'],
    ];
    for (const [motif, prevue, aujourdhui, attendu] of cas) assert.equal(raisonSimulee(motif, prevue, aujourdhui), attendu, motif);
    // Aucune raison n'est « fermée » quand la route prévue est elle-même une exception.
    assert.equal(raisonSimulee('t9_precision', 'exception', 'exception'), 'information_manquante');
  });
});

describe('réponse d\'attente (T15, lot 5) : « aurait fait patienter », jamais « aurait répondu seul »', () => {
  const t15 = (p: Partial<DecisionSimulee> = {}): DecisionSimulee => dec({ code: 'T15', motif: 'question_produit_attente', ...p });
  it('genre attente, testé avant « répond » ; prévue mais pas ouverte aujourd\'hui : laissée', () => {
    assert.equal(genreSimule(t15()), 'attente');
    assert.notEqual(genreSimule(t15()), 'repond');
    assert.equal(genreSimule(t15({ aujourdhui: 'exception' })), 'laisse');
    assert.ok(GENRES_SIMULES.includes('attente'));
    // Une réponse type ordinaire reste « répond ».
    assert.equal(genreSimule(dec({ code: 'T13', motif: 'commande_trop_avancee' })), 'repond');
  });
  it('phrase de la ligne : le service aurait fait patienter la cliente, puis vous l\'aurait laissée', () => {
    assert.equal(phraseSimulee(t15()), 'Le service aurait fait patienter la cliente, puis vous l’aurait laissée.');
    assert.equal(raisonDeLaDecision(t15()), null);
  });
  it('comptes : une attente n\'est ni « répondu seul » ni une action seule du service', () => {
    const b = bilanSimule([{ d: t15(), n: 2 }, { d: dec(), n: 1 }, { d: dec({ route: 'exception', aujourdhui: 'exception', motif: 'menace' }), n: 1 }]);
    assert.deepEqual(b.comptes, { repond: 1, attente: 2, reclamation: 0, laisse: 1, rien: 0, pasSimulee: 0 });
    const t = texteDe(renderToStaticMarkup(createElement(BilanSimuleVue, { bilan: b })));
    assert.match(t, /aurait répondu seul 1/);
    assert.match(t, /aurait fait patienter, puis vous l’aurait laissée 2/);
    assert.match(t, /n’aurait agi seul que sur 1 des 4 demandes/);
    const html = renderToStaticMarkup(createElement(LignesSimulees, { lignes: [{ id: 61, sujet: 'autre_sav', recuLe: MAINTENANT, recuSource: 'gmail' as const, decision: t15() }], maintenant: MAINTENANT }));
    assert.match(html, /data-genre-simule="attente"/);
    assert.match(texteDe(html), /Le service aurait fait patienter la cliente, puis vous l’aurait laissée\./);
    assert.deepEqual(trouverMotsInterdits(texteDe(html)).map((m) => m.mot), []);
  });
});

describe('lot 6 : partenariat (T18) fait patienter, produit défectueux (T16) répond', () => {
  it('T18 compte en attente (MESSAGES_ATTENTE), T16 en réponse seule : la demande de photos attend la cliente, pas l\'équipe', () => {
    const t18 = dec({ code: 'T18', motif: 'partenariat_reponse_attente' });
    const t16 = dec({ code: 'T16', motif: 'produit_defectueux_photos' });
    assert.equal(genreSimule(t18), 'attente');
    assert.equal(phraseSimulee(t18), 'Le service aurait fait patienter la cliente, puis vous l’aurait laissée.');
    assert.equal(genreSimule(t16), 'repond');
    assert.equal(genreSimule(dec({ code: 'T18', motif: 'partenariat_reponse_attente', aujourdhui: 'exception' })), 'laisse');
    const b = bilanSimule([{ d: t18, n: 3 }, { d: t16, n: 2 }]);
    assert.equal(b.comptes.attente, 3);
    assert.equal(b.comptes.repond, 2);
  });
});

describe('comptes de l\'onglet', () => {
  const groupes = [
    { d: dec(), n: 2 }, { d: dec({ route: 'flux_1_C', aujourdhui: 'flux_1_C', actions: ['F1'] }), n: 1 },
    { d: dec({ route: 'exception', aujourdhui: 'exception', motif: 'intention_facture_sans_flux' }), n: 5 }, { d: dec({ route: 'exception', aujourdhui: 'exception', motif: 'menace' }), n: 3 },
    { d: dec({ route: 'aucune_action', aujourdhui: 'aucune_action' }), n: 1 }, { d: null, n: 4 },
  ];
  it('trois comptes, plus « rien » et « pas encore simulée » : leur somme est le total ; la répartition des laissées en est la somme', () => {
    const b = bilanSimule(groupes);
    assert.deepEqual(b.comptes, { repond: 2, attente: 0, reclamation: 1, laisse: 8, rien: 1, pasSimulee: 4 });
    assert.equal(b.total, 16);
    assert.equal(Object.values(b.comptes).reduce((x, y) => x + y, 0), b.total);
    assert.equal(b.raisons.sans_modele, 5);
    assert.equal(b.raisons.sensible, 3);
    assert.equal(Object.values(b.raisons).reduce((x, y) => x + y, 0), b.comptes.laisse);
    assert.deepEqual(Object.keys(b.raisons), [...ORDRE_RAISONS_SIMULEES]);
  });
  it('lue en base : une chaîne JSON passe, une forme inattendue vaut « pas encore simulée »', () => {
    const brut = { source: 'simulation', route: 'exception', aujourdhui: 'exception', motif: 'menace', code: null, actions: ['F1', 3] };
    assert.deepEqual(decisionSimuleeLue(brut), { source: 'simulation', route: 'exception', aujourdhui: 'exception', motif: 'menace', code: null, actions: ['F1'] });
    assert.deepEqual(decisionSimuleeLue(JSON.stringify(brut)), decisionSimuleeLue(brut));
    for (const x of [null, undefined, 'pas du json', '{', 12, [], { source: 'autre' }, { source: 'decision', route: 1 }]) assert.equal(decisionSimuleeLue(x), null);
  });
});

describe('rendu de l\'onglet : honnête, en mots d\'équipe', () => {
  const b = bilanSimule([{ d: dec(), n: 2 }, { d: dec({ route: 'exception', aujourdhui: 'exception', motif: 'intention_facture_sans_flux' }), n: 6 }, { d: dec({ route: 'exception', aujourdhui: 'exception', motif: 'menace' }), n: 1 }, { d: null, n: 1 }]);
  it('trois comptes en mots simples, la répartition par raison, et ce que le service n\'aurait fait que pour peu de demandes, sans maquiller', () => {
    const html = renderToStaticMarkup(createElement(BilanSimuleVue, { bilan: b }));
    const t = texteDe(html);
    for (const g of GENRES_SIMULES) assert.match(html, new RegExp(`data-compte-simule="${g}"`));
    assert.match(t, /aurait répondu seul 2/);
    assert.match(t, /aurait ouvert une réclamation Futurlog 0/);
    assert.match(t, /vous l’aurait laissée 7/);
    // 10 demandes dont 1 pas encore simulée : le service en a lu ou simulé 9 ; la non simulée n'est jamais comptée comme un refus.
    assert.match(t, /Pour l’instant, le service n’aurait agi seul que sur 2 des 9 demandes qu’il a lues ou simulées\. Dans 6 cas, aucun modèle Brow\.X ne correspond à la demande\. 1 demande n’est pas encore simulée : on ne sait pas encore ce que le service en aurait fait\./);
    assert.match(t, new RegExp(`${RAISONS_SIMULEES.sans_modele} : 6`));
    assert.ok(t.includes(`${RAISONS_SIMULEES.sensible} : 1`), t);
    assert.match(t, /Non simulé : la réponse de Futurlog, la relance après quelques jours, la solution finale d’un remboursement\./);
    assert.deepEqual(trouverMotsInterdits(t).map((m) => m.mot), []);
  });
  it('aucune demande agie seule : la phrase le dit, avec le total', () => {
    const t = texteDe(renderToStaticMarkup(createElement(BilanSimuleVue, { bilan: bilanSimule([{ d: dec({ route: 'exception', aujourdhui: 'exception', motif: 'menace' }), n: 3 }]) })));
    assert.match(t, /Pour l’instant, le service n’aurait agi seul sur aucune des 3 demandes qu’il a lues ou simulées\./);
    assert.doesNotMatch(t, /Dans \d+ cas, aucun modèle|pas encore simulées? :/);
    // Seulement des demandes pas encore simulées : aucune phrase sur ce que le service aurait fait seul.
    const rien = texteDe(renderToStaticMarkup(createElement(BilanSimuleVue, { bilan: bilanSimule([{ d: null, n: 4 }]) })));
    assert.doesNotMatch(rien, /aurait agi seul/);
    assert.match(rien, /4 demandes ne sont pas encore simulées/);
  });
  it('une ligne par demande : sujet, ce que le service aurait fait, lien vers la demande ; aucun mot interdit', () => {
    const lignes = [
      { id: 41, sujet: 'suivi_colis', recuLe: new Date('2026-11-16T08:00:00Z'), recuSource: 'gmail' as const, decision: dec() },
      { id: 42, sujet: null, recuLe: new Date('2026-11-15T08:00:00Z'), recuSource: 'lecture' as const, decision: dec({ route: 'exception', aujourdhui: 'exception', motif: 'menace', source: 'decision' }) },
      { id: 43, sujet: 'facture', recuLe: new Date('2026-11-14T08:00:00Z'), recuSource: 'gmail' as const, decision: null },
    ];
    const html = renderToStaticMarkup(createElement(LignesSimulees, { lignes, maintenant: MAINTENANT }));
    assert.match(html, /href="\/dossiers\/41"/);
    assert.match(html, /href="\/dossiers\/42"/);
    assert.match(html, /data-genre-simule="repond"/);
    assert.match(html, /data-genre-simule="laisse"/);
    assert.match(html, /data-genre-simule="pasSimulee"/);
    const t = texteDe(html);
    assert.match(t, /Le service aurait envoyé la réponse type/);
    assert.match(t, /Il vous l’aurait laissée : message à regarder par une personne/);
    assert.match(t, /Pas encore simulée/);
    assert.deepEqual(trouverMotsInterdits(t).map((m) => m.mot), []);
    assert.doesNotMatch(html, /<form|<button|type="submit"/);
  });
  it('le nom court de la cliente en tête de ligne, comme les autres onglets ; un squelette tant que les noms ne sont pas lus, jamais l\'empreinte', () => {
    const lignes = [{ id: 51, client: 'empreinte-a', commande: null, sujet: 'suivi_colis', recuLe: new Date('2026-11-16T08:00:00Z'), recuSource: 'gmail' as const, decision: dec() }];
    const avec = texteDe(renderToStaticMarkup(createElement(LignesSimulees, { lignes, maintenant: MAINTENANT, noms: { 'empreinte-a': { nom: 'Camille Exemple' } } })));
    assert.match(avec, /Camille E\./);
    assert.match(avec, /Suivi de colis/);
    assert.doesNotMatch(avec, /empreinte-a/);
    const enCours = renderToStaticMarkup(createElement(LignesSimulees, { lignes, maintenant: MAINTENANT }));
    assert.match(enCours, /dm-squelette-nom/);
  });
  it('tous les textes de l\'onglet passent la garde des mots interdits', () => {
    const textes = [SIMULE.libelle, SIMULE.explication, SIMULE.nonSimule, SIMULE.titreComptes, ...Object.values(SIMULE.comptes), SIMULE.titreRaisons, SIMULE.vide, SIMULE.region, SIMULE.legende, SIMULE.voirDemande, SIMULE.ligne.attente,
      SIMULE.honnete(0, 4), SIMULE.honnete(1, 4), SIMULE.honnete(4, 4), SIMULE.sansModele(3), SIMULE.pasSimuleeNote(1), SIMULE.pasSimuleeNote(5), SIMULE.ligne.laisse(null), SIMULE.ligne.laisse('Raison'), SIMULE.ligne.rien, SIMULE.ligne.pasSimulee,
      SIMULE.ligne.simulation, SIMULE.ligne.lecture, ...Object.values(RAISONS_SIMULEES)];
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t).map((m) => m.mot), [], t);
    for (const t of textes) assert.doesNotMatch(t, /—|–/, t);
  });
});

describe('« Voir la réponse que le service aurait écrite » : lecture seule', () => {
  const rendre = (p: Partial<PropsVue>): string => renderToStaticMarkup(createElement(VueReponseSimulee, {
    etat: { statut: 'repos', texte: '', message: '', restantes: [] }, proposition: 'ouverte', enCours: false, idRaison: 'r', demander: () => undefined, ...p,
  }));
  it('le texte s\'affiche marqué « Simulation : rien n\'est parti, rien n\'est enregistré », sans formulaire, sans champ, sans bouton d\'envoi', () => {
    const html = rendre({ etat: { statut: 'ok', texte: 'Bonjour {prenom},\n\nMerci de votre message.', message: '', restantes: ['prenom'] } });
    const t = texteDe(html);
    assert.match(t, /Simulation : rien n’est parti, rien n’est enregistré\./);
    assert.match(t, /Bonjour \{prenom\},/);
    assert.match(t, /Les informations entre accolades seraient remplies au moment d’envoyer\./);
    assert.doesNotMatch(html, /<form|<textarea|<input|type="submit"|data-envoyer|Envoyer/);
    assert.equal((html.match(/<button/g) ?? []).length, 1);
    assert.match(html, /<button type="button"/);
    assert.match(html, /data-texte-cliente/);
  });
  it('interrupteur coupé : bouton grisé et raison en mots simples ; plafond atteint : sa phrase', () => {
    const coupe = rendre({ proposition: 'coupee' });
    assert.match(coupe, /disabled/);
    assert.match(texteDe(coupe), /Réponses IA coupées dans Réglages\./);
    assert.doesNotMatch(coupe, /data-reponse-simulee[ >]/);
    assert.match(texteDe(rendre({ proposition: 'plafond' })), /Le maximum de réponses écrites par le service pour aujourd’hui est atteint\./);
    assert.doesNotMatch(rendre({}), /disabled/);
  });
  it('un refus du serveur s\'affiche en mots simples, sans texte de réponse', () => {
    const html = rendre({ etat: { statut: 'refus', texte: '', message: CARTE.reponseRefusee, restantes: [] } });
    assert.match(html, /data-refus-reponse-simulee/);
    assert.doesNotMatch(html, /data-reponse-simulee[ >]/);
  });
  it('les phrases du bouton passent la garde des mots interdits', () => {
    for (const t of [CARTE.manque, CARTE.voirReponseSimulee, CARTE.reponseEnCours, CARTE.reponseTitre, CARTE.simulationRienPart, CARTE.reponseAccolades, CARTE.reponseCoupee, CARTE.reponsePlafond,
      CARTE.reponseIndisponible, CARTE.reponseSansMessage, CARTE.reponseRefusee, CARTE.nonSimuleFuturlog, CARTE.nonSimuleSolution, CARTE.relance('19 novembre')]) {
      assert.deepEqual(trouverMotsInterdits(t).map((m) => m.mot), [], t);
    }
  });
});

describe('« Voir la réponse que le service aurait écrite » : mêmes gardes que « Proposer une réponse » (vrai proposeur, faux dépôt, faux client)', () => {
  const MESSAGE = { objet: 'Mon colis', texte: 'Bonjour, ma commande #10001 n\'arrive pas.' };
  const BON = 'Bonjour {prenom},\n\nMerci pour votre message. Nous vérifions votre commande {commande} auprès de notre logistique et revenons vers vous.';
  const q = { dossierId: 7, fil: 'e:abc', maintenant: MAINTENANT, valeurs: { prenom: 'Camille', nom: 'Martin', numero_commande: '#10001' } };
  function fauxClient(sortie: { choix: string; gabarit: string | null }) {
    const appels: unknown[] = [];
    return { appels, client: { messages: { async create(params: unknown) {
      appels.push(params);
      return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: NOM_OUTIL, input: sortie }], usage: { input_tokens: 900, output_tokens: 60 } };
    } } } };
  }
  function fauxDepot(etat: 'ouverte' | 'coupee' | 'plafond') {
    const journal: unknown[] = [];
    const d: DepotProposer = {
      async etat() { return etat; }, async enquete() { return null; }, async message() { return MESSAGE; }, async modele() { return null; },
      async journaliser(a) { journal.push(a); },
    };
    return { d, journal };
  }
  it('interrupteur coupé : refus « Réponses IA coupées dans Réglages », aucun appel Claude, rien de journalisé', async () => {
    const { appels, client } = fauxClient({ choix: 'texte_ia', gabarit: BON });
    const { d, journal } = fauxDepot('coupee');
    assert.deepEqual(await simulerReponseDuService(d, client as never, q), { ok: false, message: 'Réponses IA coupées dans Réglages.' });
    assert.equal(appels.length, 0);
    assert.equal(journal.length, 0);
  });
  it('plafond du jour atteint : refus en mots simples, aucun appel', async () => {
    const { appels, client } = fauxClient({ choix: 'texte_ia', gabarit: BON });
    const r = await simulerReponseDuService(fauxDepot('plafond').d, client as never, q);
    assert.equal(r.ok, false);
    assert.equal(appels.length, 0);
    assert.deepEqual(trouverMotsInterdits(r.ok ? '' : r.message), []);
  });
  it('sans clé Claude : « pas pu écrire », aucun texte', async () => {
    assert.deepEqual(await simulerReponseDuService(fauxDepot('ouverte').d, null, q), { ok: false, message: CARTE.reponseIndisponible });
  });
  it('ouvert : le texte revient en lecture seule, l\'appel est compté en codes, le texte n\'est jamais journalisé', async () => {
    const { appels, client } = fauxClient({ choix: 'texte_ia', gabarit: BON });
    const { d, journal } = fauxDepot('ouverte');
    const r = await simulerReponseDuService(d, client as never, q);
    assert.equal(r.ok, true);
    assert.equal(appels.length, 1);
    assert.equal(journal.length, 1);
    if (r.ok) {
      assert.match(r.texte, /Bonjour Camille,/);
      assert.ok(!JSON.stringify(journal).includes('Merci pour votre message'), 'le texte n\'est pas gardé');
    }
  });
  it('un texte qui promet une date ne passe pas le filtre : refusé, jamais affiché', async () => {
    const { client } = fauxClient({ choix: 'texte_ia', gabarit: 'Bonjour {prenom},\n\nVotre colis arrivera demain sans faute.' });
    const r = await simulerReponseDuService(fauxDepot('ouverte').d, client as never, q);
    assert.deepEqual(r, { ok: false, message: CARTE.reponseRefusee });
  });
});

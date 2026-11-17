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
import { CAUSES_ARRET, ISSUES_PARCOURS, bilanParcours, decisionSimuleeLue, genreSimule, libelleCause, lireParcours, parcoursLu, phraseParcours, phraseSimulee, raisonDeLaDecision } from './simule.ts';
import type { DecisionSimulee, FilSimule, LectureParcours, ParcoursSimule } from './simule.ts';
import { RANG_MAX } from '../../store/schema-simulations.ts';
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
  BilanSimuleVue: ComponentType<{ bilan: ReturnType<typeof bilanParcours> }>;
  LignesSimulees: ComponentType<{ lignes: { id: number; client?: string | null; commande?: string | null; sujet: string | null; recuLe: Date; recuSource: 'gmail' | 'lecture'; parcours: LectureParcours }[]; maintenant: Date; noms?: Record<string, { nom: string | null }> | null }>;
};
type PropsVue = { etat: { statut: 'repos' | 'ok' | 'refus'; texte: string; message: string; restantes: string[] }; proposition: 'ouverte' | 'coupee' | 'plafond'; enCours: boolean; idRaison: string; demander: () => void };
const { VueReponseSimulee } = await import(new URL('../components/reponse-simulee-vue.tsx', import.meta.url).href) as { VueReponseSimulee: ComponentType<PropsVue> };

const dec = (p: Partial<DecisionSimulee> = {}): DecisionSimulee => ({ source: 'simulation', route: 'modele_brow_x', aujourdhui: 'modele_brow_x', motif: 'modele', code: 'T6', actions: [], ...p });
const texteDe = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|&#39;/g, '’').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const MAINTENANT = new Date('2026-11-16T10:00:00Z');

// Parcours synthétiques : un fil = ses décisions dans l'ordre des rangs (1..n) ; `rangsDe` force les rangs, `rangs` les rangs vus au calcul, `suite` la reprise.
interface FilT { d: DecisionSimulee[]; rangsDe?: number[]; rangs?: number; suite?: boolean }
const parcours = (...fils: FilT[]): ParcoursSimule => ({
  etapes: fils.flatMap((f, i) => f.d.map((decision, k) => ({ fil: i + 1, rang: f.rangsDe?.[k] ?? k + 1, decision }))),
  fils: fils.map((f, i): FilSimule => ({ fil: i + 1, rangs: f.rangs ?? f.d.length, suite: f.suite ?? false })),
});
const lu = (...fils: FilT[]): LectureParcours => lireParcours(parcours(...fils));
const laisseT = (motif = 'intention_facture_sans_flux', p: Partial<DecisionSimulee> = {}): DecisionSimulee => dec({ route: 'exception', aujourdhui: 'exception', code: null, motif, ...p });
const rienT = (): DecisionSimulee => dec({ route: 'aucune_action', aujourdhui: 'aucune_action', code: null, motif: 'sans_demande_clos' });
const reclT = (): DecisionSimulee => dec({ route: 'flux_1_C', aujourdhui: 'flux_1_C', code: null, actions: ['F1'], motif: 'colis_immobile_reclamation' });
const groupes: { p: LectureParcours; n: number }[] = [
  { p: lu({ d: [dec(), dec()] }), n: 2 }, { p: lu({ d: [rienT()] }), n: 1 }, { p: lu({ d: [reclT()] }), n: 1 },
  { p: lu({ d: [laisseT()] }), n: 5 }, { p: lu({ d: [dec(), laisseT('menace')] }), n: 3 }, { p: lu({ d: [dec({ code: 'T15' })] }), n: 1 },
  { p: lu({ d: [dec()], rangs: 2 }), n: 2 }, { p: lu({ d: [] }), n: 4 },
];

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
    // Une réponse type ordinaire reste « répond ».
    assert.equal(genreSimule(dec({ code: 'T13', motif: 'commande_trop_avancee' })), 'repond');
  });
  it('phrase de la ligne : le service aurait fait patienter la cliente, puis vous l\'aurait laissée', () => {
    assert.equal(phraseSimulee(t15()), 'Le service aurait fait patienter la cliente, puis vous l’aurait laissée.');
    assert.equal(raisonDeLaDecision(t15()), null);
  });
  it('parcours : une attente arrête le parcours à son étape, jamais « seul » ; rendu de la ligne', () => {
    const l = lu({ d: [t15()] });
    assert.deepEqual([l.issue, l.etape, l.cause], ['arrete', 1, 'attente']);
    const html = renderToStaticMarkup(createElement(LignesSimulees, { lignes: [{ id: 61, sujet: 'autre_sav', recuLe: MAINTENANT, recuSource: 'gmail' as const, parcours: l }], maintenant: MAINTENANT }));
    assert.match(html, /data-issue-simule="arrete"/);
    assert.match(texteDe(html), /Le service se serait arrêté à l’étape 1 : il aurait fait patienter la cliente, puis vous l’aurait laissée\./);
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
    assert.equal(lu({ d: [t18] }).cause, 'attente');
    assert.equal(lu({ d: [t16] }).issue, 'seul');
  });
});

describe('lot 0 : parcours d\'une demande, « traité seul de bout en bout »', () => {
  it('P1 toutes les étapes répondues : seul, avec le nombre d\'étapes', () => {
    const l = lu({ d: [dec(), dec({ code: 'T1' }), dec({ code: 'T2' })] });
    assert.deepEqual([l.issue, l.etapes, l.etape, l.cause, l.sansReponse, l.reclamationEnCours], ['seul', 3, null, null, false, false]);
    assert.equal(l.derniere?.code, 'T2');
  });
  it('P2 que des « rien » : seul, sans aucune réponse à envoyer ; « rien » puis une réponse : plus « sans réponse »', () => {
    const l = lu({ d: [rienT(), rienT()] });
    assert.deepEqual([l.issue, l.sansReponse], ['seul', true]);
    assert.equal(lu({ d: [rienT(), dec()] }).sansReponse, false);
    assert.equal(lu({ d: [dec(), rienT()] }).sansReponse, false);
  });
  it('P3 une réclamation Futurlog : seul, « en cours » (issue non observée), l\'étape compte comme faite', () => {
    const l = lu({ d: [dec(), reclT()] });
    assert.deepEqual([l.issue, l.etapes, l.reclamationEnCours, l.sansReponse], ['seul', 2, true, false]);
  });
  it('P4 T15 ou T18 permis : arrêt « attente » à leur étape', () => {
    for (const code of ['T15', 'T18']) {
      const l = lu({ d: [dec(), dec({ code, motif: 'attente' })] });
      assert.deepEqual([l.issue, l.etape, l.cause, l.etapes], ['arrete', 2, 'attente', 2], code);
    }
  });
  it('P5 une étape laissée : arrêt à cette étape avec la raison existante ; une étape répondue ensuite ne change rien', () => {
    const l = lu({ d: [dec(), laisseT('menace'), dec()] });
    assert.deepEqual([l.issue, l.etape, l.cause], ['arrete', 2, 'sensible']);
    assert.equal(l.cause, raisonDeLaDecision(laisseT('menace')));
    assert.equal(lu({ d: [laisseT(), dec()] }).cause, 'sans_modele');
  });
  it('P6 un trou (rangs 1 et 3) : non mesurable, étape 2 non simulée', () => {
    const l = lu({ d: [dec(), dec()], rangsDe: [1, 3], rangs: 3 });
    assert.deepEqual([l.issue, l.etapes, l.etape, l.cause], ['nonMesurable', 1, 2, 'nonSimulee']);
  });
  it('P7 plus de rangs vus au calcul que d\'étapes : non mesurable au-delà de la dernière étape lue', () => {
    const l = lu({ d: [dec(), dec()], rangs: 3 });
    assert.deepEqual([l.issue, l.etapes, l.etape], ['nonMesurable', 2, 3]);
  });
  it('P8 un rang manquant avant une étape laissée : non mesurable, jamais « arrêt » (premier défaut)', () => {
    const l = lu({ d: [dec(), laisseT()], rangsDe: [1, 3], rangs: 3 });
    assert.equal(l.issue, 'nonMesurable');
    assert.equal(l.etapes, 1);
  });
  it('P9 une étape laissée avant un rang manquant : arrêt', () => {
    const l = lu({ d: [laisseT(), dec()], rangsDe: [1, 3], rangs: 3 });
    assert.deepEqual([l.issue, l.etape], ['arrete', 1]);
  });
  it('P10 reprise après la dernière simulation : non mesurable ; le même parcours sans reprise est « seul » (mutant)', () => {
    assert.equal(lu({ d: [dec(), dec()], suite: true }).issue, 'nonMesurable');
    assert.equal(lu({ d: [dec(), dec()], suite: false }).issue, 'seul');
  });
  it('P11 RANG_MAX atteint avec toutes les étapes répondues : non mesurable au-delà de l\'étape 8 (un fil de 8 rangs ne se distingue pas d\'un plus long)', () => {
    const huit = Array.from({ length: RANG_MAX }, () => dec());
    const l = lu({ d: huit });
    assert.deepEqual([l.issue, l.etapes, l.etape], ['nonMesurable', RANG_MAX, RANG_MAX + 1]);
    assert.equal(lu({ d: huit.slice(0, RANG_MAX - 1) }).issue, 'seul');
  });
  it('P12 deux conversations : la seconde sans étape est non mesurable ; une étape laissée au rang 1 de la seconde arrête à l\'étape 3', () => {
    const a = lu({ d: [dec(), dec()] }, { d: [], rangs: 1 });
    assert.deepEqual([a.issue, a.etapes, a.etape], ['nonMesurable', 2, 3]);
    const b = lu({ d: [dec(), dec()] }, { d: [laisseT('menace')] });
    assert.deepEqual([b.issue, b.etape, b.cause], ['arrete', 3, 'sensible']);
    assert.equal(lu({ d: [dec()] }, { d: [dec(), dec()] }).etapes, 3);
  });
  it('P13 aucune étape : pas simulée, même quand des conversations sont listées', () => {
    const l = lireParcours({ etapes: [], fils: [{ fil: 1, rangs: 1, suite: false }, { fil: 2, rangs: 2, suite: true }] });
    assert.deepEqual([l.issue, l.etapes, l.etape, l.cause, l.derniere, l.sansReponse, l.reclamationEnCours], ['pasSimulee', 0, null, null, null, false, false]);
    assert.equal(phraseParcours(l), SIMULE.ligne.pasSimulee);
  });
  it('P14 propriété : sur un lot de parcours non seuls, ajouter une étape ou une conversation ne les rend jamais seuls', () => {
    const bases: FilT[][] = [
      [{ d: [laisseT()] }], [{ d: [dec(), dec({ code: 'T15' })] }], [{ d: [dec()], rangs: 2 }], [{ d: [dec(), dec()], suite: true }],
      [{ d: [dec(), dec()], rangsDe: [1, 3], rangs: 3 }], [{ d: [dec()] }, { d: [], rangs: 1 }], [{ d: Array.from({ length: RANG_MAX }, () => dec()) }],
    ];
    for (const b of bases) {
      assert.notEqual(lu(...b).issue, 'seul', JSON.stringify(b));
      const plusEtape = b.map((f, i) => (i === b.length - 1 ? { ...f, d: [...f.d, dec()], rangs: (f.rangs ?? f.d.length) + 1, rangsDe: f.rangsDe === undefined ? undefined : [...f.rangsDe, (f.rangsDe.at(-1) ?? 0) + 1] } : f));
      assert.notEqual(lu(...plusEtape).issue, 'seul', `étape en plus : ${JSON.stringify(b)}`);
      assert.notEqual(lu(...b, { d: [dec()] }).issue, 'seul', `conversation en plus : ${JSON.stringify(b)}`);
    }
  });
  it('P15 parcoursLu : chaîne JSON acceptée, formes inattendues = pas simulée, décision illisible = trou, conversation non listée = pas simulée', () => {
    const brut = { etapes: [{ fil: 1, rang: 1, decision: { source: 'simulation', route: 'modele_brow_x', aujourdhui: 'modele_brow_x', motif: 'modele', code: 'T1', actions: [] } }], fils: [{ fil: 1, rangs: 1, suite: false }] };
    assert.equal(lireParcours(parcoursLu(brut)).issue, 'seul');
    assert.deepEqual(parcoursLu(JSON.stringify(brut)), parcoursLu(brut));
    for (const x of [null, undefined, 'pas du json', '{', 12, [], {}, { etapes: 1, fils: [] }, { etapes: [], fils: 'x' }]) assert.deepEqual(parcoursLu(x), { etapes: [], fils: [] });
    const illisible = { ...brut, etapes: [...brut.etapes, { fil: 1, rang: 2, decision: { source: 'autre' } }], fils: [{ fil: 1, rangs: 2, suite: false }] };
    assert.equal(parcoursLu(illisible).etapes.length, 1);
    assert.equal(lireParcours(parcoursLu(illisible)).issue, 'nonMesurable');
    assert.deepEqual(parcoursLu({ ...brut, etapes: [{ ...brut.etapes[0], fil: 9 }] }), { etapes: [], fils: [] });
    assert.deepEqual(parcoursLu({ ...brut, fils: [{ fil: 1, rangs: 0, suite: 'oui' }] }).fils, [{ fil: 1, rangs: 1, suite: false }]);
  });
  it('P16 bilan : la somme des issues est le total ; les arrêts couvrent arrêtés et non mesurables ; les sous-comptes sont des parties de « seul » ; arrêts triés', () => {
    const b = bilanParcours(groupes);
    assert.equal(b.total, 19);
    assert.deepEqual(b.issues, { seul: 4, arrete: 9, nonMesurable: 2, pasSimulee: 4 });
    assert.equal(ISSUES_PARCOURS.reduce((x, i) => x + b.issues[i], 0), b.total);
    assert.equal(b.arrets.reduce((x, a) => x + a.n, 0), b.issues.arrete + b.issues.nonMesurable);
    assert.ok(b.sansReponse <= b.issues.seul && b.reclamationEnCours <= b.issues.seul);
    assert.deepEqual([b.sansReponse, b.reclamationEnCours], [1, 1]);
    assert.deepEqual(b.arrets, [{ etape: 1, cause: 'sans_modele', n: 5 }, { etape: 1, cause: 'attente', n: 1 }, { etape: 2, cause: 'sensible', n: 3 }, { etape: 2, cause: 'nonSimulee', n: 2 }]);
    const ordre = b.arrets.map((a) => [a.etape, CAUSES_ARRET.indexOf(a.cause)]);
    assert.deepEqual(ordre, [...ordre].sort((x, y) => x[0]! - y[0]! || x[1]! - y[1]!));
  });
  it('phrases de la ligne : étapes, arrêt, non mesurable ; libellé de cause', () => {
    assert.equal(phraseParcours(lu({ d: [dec(), dec()] })), 'Le service l’aurait traitée seul de bout en bout, en 2 étapes.');
    assert.equal(phraseParcours(lu({ d: [dec()] })), 'Le service l’aurait traitée seul de bout en bout, en 1 étape.');
    assert.equal(phraseParcours(lu({ d: [rienT()] })), 'Le service l’aurait traitée seul : aucune réponse à envoyer.');
    assert.equal(phraseParcours(lu({ d: [dec(), laisseT()] })), 'Le service se serait arrêté à l’étape 2 : aucun modèle Brow.X ne correspond à ce cas.');
    assert.equal(phraseParcours(lu({ d: [dec()], rangs: 2 })), 'Non mesurable au-delà de l’étape 1 : la suite n’est pas simulée.');
    assert.equal(phraseParcours(lu({ d: [], rangs: 1 })), 'Pas encore simulée : le service n’a pas encore lu ni simulé cette demande.');
    assert.equal(SIMULE.ligne.nonMesurable(0), 'Non mesurable : la première étape n’est pas simulée.');
    assert.equal(libelleCause('nonSimulee'), SIMULE.causes.nonSimulee);
    assert.equal(libelleCause('sans_modele'), RAISONS_SIMULEES.sans_modele);
  });
  it('lue en base : une décision seule, comme avant (chaîne JSON, forme inattendue = pas simulée)', () => {
    const brut = { source: 'simulation', route: 'exception', aujourdhui: 'exception', motif: 'menace', code: null, actions: ['F1', 3] };
    assert.deepEqual(decisionSimuleeLue(brut), { source: 'simulation', route: 'exception', aujourdhui: 'exception', motif: 'menace', code: null, actions: ['F1'] });
    assert.deepEqual(decisionSimuleeLue(JSON.stringify(brut)), decisionSimuleeLue(brut));
    for (const x of [null, undefined, 'pas du json', '{', 12, [], { source: 'autre' }, { source: 'decision', route: 1 }]) assert.equal(decisionSimuleeLue(x), null);
  });
});

describe('lot 0, revue adverse : ce que la lecture ne doit jamais compter « seul »', () => {
  const validationT = (): DecisionSimulee => dec({ route: 'flux_3', aujourdhui: 'flux_3', code: null, motif: 'pieces_rattachees', actions: ['rattachement_pieces', 'fiche_validation_humaine'] });
  it('P17 une étape qui ouvre une fiche de validation humaine attend un clic de l\'équipe : arrêt « validation », jamais « seul » (mutant : étape comptée répondue)', () => {
    const l = lu({ d: [dec(), validationT()] });
    assert.deepEqual([l.issue, l.etape, l.cause, l.etapes], ['arrete', 2, 'validation', 2]);
    assert.equal(lu({ d: [dec(), dec({ route: 'flux_3', aujourdhui: 'flux_3', actions: ['rattachement_pieces'] })] }).issue, 'seul');
    assert.equal(libelleCause('validation'), SIMULE.causes.validation);
    assert.ok(CAUSES_ARRET.includes('validation'));
  });
  it('P18 un T1 reporté (jour non ouvré) n\'est pas « sans aucune réponse à envoyer » : il partirait au jour ouvré suivant, mais la demande reste « seul »', () => {
    const report = dec({ route: 'aucune_action', aujourdhui: 'aucune_action', code: null, motif: 't1_report_jour_non_ouvre' });
    const l = lu({ d: [report] });
    assert.deepEqual([l.issue, l.sansReponse], ['seul', false]);
    assert.equal(lu({ d: [rienT()] }).sansReponse, true);
  });
  it('P19 au plafond RANG_MAX, la cause n\'est pas « pas encore simulée » : rien ne sera jamais simulé au-delà', () => {
    const l = lu({ d: Array.from({ length: RANG_MAX }, () => dec()) });
    assert.deepEqual([l.issue, l.etapes, l.etape, l.cause], ['nonMesurable', RANG_MAX, RANG_MAX + 1, 'plafond']);
    assert.equal(lu({ d: [dec()], rangs: 2 }).cause, 'nonSimulee');
    assert.equal(libelleCause('plafond'), SIMULE.causes.plafond(RANG_MAX));
    assert.equal(phraseParcours(l), SIMULE.ligne.plafond(RANG_MAX));
    assert.ok(!phraseParcours(l).includes('pas encore'));
  });
  it('P20 une étape sur une conversation non listée, ou une conversation listée deux fois : non mesurable, jamais « seul »', () => {
    const e = { fil: 2, rang: 1, decision: dec() };
    assert.equal(lireParcours({ etapes: [e], fils: [{ fil: 1, rangs: 1, suite: false }] }).issue, 'nonMesurable');
    assert.equal(lireParcours({ etapes: [{ fil: 1, rang: 1, decision: dec() }], fils: [{ fil: 1, rangs: 1, suite: false }, { fil: 1, rangs: 1, suite: false }] }).issue, 'nonMesurable');
    assert.equal(lireParcours({ etapes: [{ fil: 1, rang: 1, decision: dec() }], fils: [{ fil: 1, rangs: 1, suite: false }] }).issue, 'seul');
  });
});

describe('rendu de l\'onglet : honnête, en mots d\'équipe', () => {
  // R1 : 10 demandes : 2 seules (dont 1 « rien »), 6 arrêtées à l'étape 1 sans modèle, 1 non mesurable, 1 pas encore simulée.
  const b = bilanParcours([
    { p: lu({ d: [dec()] }), n: 1 }, { p: lu({ d: [rienT()] }), n: 1 }, { p: lu({ d: [laisseT()] }), n: 6 }, { p: lu({ d: [dec()], rangs: 2 }), n: 1 }, { p: lu({ d: [] }), n: 1 },
  ]);
  it('R1 la tête dit « 2 demandes sur 10 » : le dénominateur est le total, non simulées comprises (mutant : 2 sur 9)', () => {
    const html = renderToStaticMarkup(createElement(BilanSimuleVue, { bilan: b }));
    const t = texteDe(html);
    assert.equal(b.total, 10);
    assert.match(t, /Si le service avait agi seul, il aurait traité de bout en bout 2 demandes sur 10\. Rien n’a été envoyé\./);
    assert.doesNotMatch(t, /2 demandes sur 9\b|sur 9\./);
    assert.match(t, /Rien n’a été envoyé/);
    assert.match(html, /data-tete-simule/);
    for (const i of ISSUES_PARCOURS) assert.match(html, new RegExp(`data-compte-simule="${i}"`));
    assert.match(t, /qu’il aurait traitées seul, de bout en bout 2/);
    assert.match(t, /dont sans aucune réponse à envoyer 1/);
    assert.match(t, /qu’il vous aurait laissées avant la fin 6/);
    assert.match(t, /non mesurables jusqu’au bout 1/);
    assert.match(t, /pas encore simulées 1/);
    assert.match(t, /Non simulé : la réponse de Futurlog, la relance après quelques jours, la solution finale d’un remboursement\./);
    assert.deepEqual(trouverMotsInterdits(t).map((m) => m.mot), []);
    assert.doesNotMatch(t, /\brang\b|\bfil\b/i);
  });
  it('R2 les notes apparaissent selon leurs conditions', () => {
    const tout = texteDe(renderToStaticMarkup(createElement(BilanSimuleVue, { bilan: bilanParcours(groupes) })));
    assert.match(tout, new RegExp(SIMULE.noteEtapes.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.ok(tout.includes(SIMULE.noteReclamation));
    assert.ok(tout.includes(SIMULE.noteNonMesurable(RANG_MAX)));
    assert.ok(tout.includes(SIMULE.pasSimuleeNote(4)));
    assert.ok(tout.includes('dont une réclamation Futurlog qu’il aurait ouverte, sans réponse de Futurlog connue 1'));
    const peu = texteDe(renderToStaticMarkup(createElement(BilanSimuleVue, { bilan: bilanParcours([{ p: lu({ d: [dec()] }), n: 3 }]) })));
    assert.ok(peu.includes(SIMULE.noteEtapes));
    for (const n of [SIMULE.noteReclamation, SIMULE.noteNonMesurable(RANG_MAX), 'on ne sait pas encore ce que le service', 'dont une réclamation']) assert.ok(!peu.includes(n), n);
  });
  it('R3 où le service se serait arrêté : « Étape 1, aucun modèle Brow.X ne correspond à ce cas : 6 »', () => {
    const html = renderToStaticMarkup(createElement(BilanSimuleVue, { bilan: b }));
    assert.match(html, /data-arret-simule="1-sans_modele"/);
    assert.match(html, /data-arret-simule="2-nonSimulee"/);
    const t = texteDe(html);
    assert.match(t, /Étape 1, aucun modèle Brow\.X ne correspond à ce cas : 6/);
    assert.match(t, /Étape 2, pas simulée, la suite est inconnue : 1/);
  });
  it('R4 une ligne par demande : issue, phrase exacte, lien ; aucun formulaire ni bouton', () => {
    const lignes = [
      { id: 41, sujet: 'suivi_colis', recuLe: new Date('2026-11-16T08:00:00Z'), recuSource: 'gmail' as const, parcours: lu({ d: [dec(), dec()] }) },
      { id: 42, sujet: null, recuLe: new Date('2026-11-15T08:00:00Z'), recuSource: 'lecture' as const, parcours: lu({ d: [dec(), laisseT('menace')] }) },
      { id: 43, sujet: 'facture', recuLe: new Date('2026-11-14T08:00:00Z'), recuSource: 'gmail' as const, parcours: lu({ d: [] }) },
      { id: 44, sujet: 'facture', recuLe: new Date('2026-11-13T08:00:00Z'), recuSource: 'gmail' as const, parcours: lu({ d: [dec()], rangs: 3 }) },
      { id: 45, sujet: 'facture', recuLe: new Date('2026-11-12T08:00:00Z'), recuSource: 'gmail' as const, parcours: lu({ d: [dec(), reclT()] }) },
      { id: 46, sujet: 'facture', recuLe: new Date('2026-11-11T08:00:00Z'), recuSource: 'gmail' as const, parcours: lu({ d: [rienT()] }) },
    ];
    const html = renderToStaticMarkup(createElement(LignesSimulees, { lignes, maintenant: MAINTENANT }));
    for (const id of [41, 42, 43, 44, 45, 46]) assert.match(html, new RegExp(`href="/dossiers/${id}"`));
    for (const i of ['seul', 'arrete', 'pasSimulee', 'nonMesurable']) assert.match(html, new RegExp(`data-issue-simule="${i}"`));
    assert.doesNotMatch(html, /data-genre-simule/);
    const t = texteDe(html);
    assert.match(t, /Le service l’aurait traitée seul de bout en bout, en 2 étapes\./);
    assert.match(t, /Le service se serait arrêté à l’étape 2 : message à regarder par une personne/);
    assert.match(t, /Pas encore simulée : le service n’a pas encore lu ni simulé cette demande\./);
    assert.match(t, /Non mesurable au-delà de l’étape 1 : la suite n’est pas simulée\./);
    assert.match(t, /Le service aurait ouvert une réclamation Futurlog\. La réponse de Futurlog n’est pas simulée : l’étape compte pour l’instant comme faite\./);
    assert.match(t, /Aurait traité seul, rien à envoyer/);
    assert.match(t, /Le service l’aurait traitée seul : aucune réponse à envoyer\./);
    assert.match(t, /Dernière étape connue : le service aurait envoyé la réponse type/);
    assert.deepEqual(trouverMotsInterdits(t).map((m) => m.mot), []);
    assert.doesNotMatch(html, /<form|<button|type="submit"/);
  });
  it('R5 total à 0 : aucune phrase de tête', () => {
    const html = renderToStaticMarkup(createElement(BilanSimuleVue, { bilan: bilanParcours([]) }));
    assert.doesNotMatch(html, /data-tete-simule|data-arrets-simule/);
    assert.doesNotMatch(texteDe(html), /avait agi seul/);
    assert.equal(SIMULE.tete(0, 0), '');
  });
  it('le nom court de la cliente en tête de ligne, comme les autres onglets ; un squelette tant que les noms ne sont pas lus, jamais l\'empreinte', () => {
    const lignes = [{ id: 51, client: 'empreinte-a', commande: null, sujet: 'suivi_colis', recuLe: new Date('2026-11-16T08:00:00Z'), recuSource: 'gmail' as const, parcours: lu({ d: [dec()] }) }];
    const avec = texteDe(renderToStaticMarkup(createElement(LignesSimulees, { lignes, maintenant: MAINTENANT, noms: { 'empreinte-a': { nom: 'Camille Exemple' } } })));
    assert.match(avec, /Camille E\./);
    assert.match(avec, /Suivi de colis/);
    assert.doesNotMatch(avec, /empreinte-a/);
    const enCours = renderToStaticMarkup(createElement(LignesSimulees, { lignes, maintenant: MAINTENANT }));
    assert.match(enCours, /dm-squelette-nom/);
  });
  it('R6 tous les textes de l\'onglet passent la garde des mots interdits et n\'ont aucun tiret cadratin', () => {
    const textes = [SIMULE.libelle, SIMULE.explication, SIMULE.nonSimule, SIMULE.titreComptes, ...Object.values(SIMULE.comptes), ...Object.values(SIMULE.marqueur), SIMULE.noteEtapes, SIMULE.noteReclamation, SIMULE.noteNonMesurable(RANG_MAX),
      SIMULE.causes.plafond(RANG_MAX), SIMULE.ligne.plafond(RANG_MAX), SIMULE.ligne.plafond(1),
      SIMULE.titreArrets, SIMULE.causes.attente, SIMULE.causes.validation, SIMULE.causes.nonSimulee, SIMULE.vide, SIMULE.region, SIMULE.legende, SIMULE.voirDemande, SIMULE.ligne.attente,
      SIMULE.tete(0, 0), SIMULE.tete(1, 4), SIMULE.tete(4, 4), SIMULE.pasSimuleeNote(1), SIMULE.pasSimuleeNote(5), SIMULE.arret(1, 'Cause', 3),
      SIMULE.ligne.laisse(null), SIMULE.ligne.laisse('Raison'), SIMULE.ligne.rien, SIMULE.ligne.pasSimulee, SIMULE.ligne.seul(1), SIMULE.ligne.seul(3), SIMULE.ligne.seulRien, SIMULE.ligne.arrete(2, 'Cause'),
      SIMULE.ligne.nonMesurable(0), SIMULE.ligne.nonMesurable(2), SIMULE.ligne.reclamation, SIMULE.ligne.derniere('Phrase'), ...Object.values(RAISONS_SIMULEES)];
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t).map((m) => m.mot), [], t);
    for (const t of textes) assert.doesNotMatch(t, /—|–/, t);
    for (const t of textes) assert.doesNotMatch(t, /\brang\b|\bfil\b/i, t);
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

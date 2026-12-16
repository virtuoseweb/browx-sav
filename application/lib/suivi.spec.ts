// Suivi du service (lot S1) : règles pures (état de chaque étape, avis contre comparaison, chaîne après une différence, pire étape, synthèse, fenêtre de Paris,
// filtres et adresses) et rendu réel (react-dom/server) de la synthèse, des lignes, de la bande et de la frise, passés à la garde des mots d'équipe sur le
// HTML ENTIER (attributs compris : aria-label, title, texte caché). Aucune base, aucun réseau, données synthétiques. La lecture en base : lib/suivi-base.spec.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { hrefDemandes } from './demandes-clientes.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';
import type { DecisionSimulee } from './simule.ts';
import { decisionSimuleeLue } from './simule.ts';
import type { CarteVue } from './simulation-carte.ts';
import {
  ETATS_ETAPE, FILTRE_SUIVI_DEFAUT, MOTIFS_MIS_DE_COTE, dansFenetre, debutFenetre, etapesSuivies, etatPropre, garderHorsEtat, indexRupture, lireFiltreSuivi, lireSuivi,
  parametresSuivi, phraseSuivi, phraseSynthese, suiviDesCartes, synthese, trierSuivi,
} from './suivi.ts';
import type { EtatEtape, FaitsEtape, LectureSuivi } from './suivi.ts';
import type { LigneSuivi } from './suivi-base.ts';
import { etapesSuiviLues } from './suivi-base.ts';
import { SUIVI } from './vocabulaire-suivi.ts';
import type { CarteLue } from '../../store/revue-simulations.ts';

registerHooks({
  resolve: (s, c, n) => (s === 'server-only' ? { url: 'data:text/javascript,export {}', shortCircuit: true } : n(/^next\/[a-z-]+$/.test(s) ? `${s}.js` : s, c)),
  load: (url, context, nextLoad) => {
    if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (!url.startsWith('file:') || !url.endsWith('.tsx')) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      fileName: fileURLToPath(url), compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
const charger = (chemin: string) => import(new URL(chemin, import.meta.url).href);
const { SyntheseSuiviVue, LignesSuivi } = await charger('../components/suivi-liste.tsx') as Record<string, ComponentType<Record<string, unknown>>>;
const { BandeEtapes } = await charger('../components/bande-etapes.tsx') as Record<string, ComponentType<Record<string, unknown>>>;
const { CartesService } = await charger('../components/carte-service.tsx') as { CartesService: ComponentType<Record<string, unknown>> };

const MAINTENANT = new Date('2026-11-23T15:00:00Z');
const dec = (p: Partial<DecisionSimulee> = {}): DecisionSimulee => ({ source: 'simulation', route: 'modele_brow_x', aujourdhui: 'modele_brow_x', motif: 'modele', code: 'T6', actions: [], jugement: 'nonJuge', ...p });
const etape = (p: Partial<FaitsEtape> = {}): FaitsEtape => ({
  fil: 1, rang: 1, mode: 'rejeu', decision: dec(), le: new Date('2026-11-20T09:00:00Z'), gravite: null, cause: null, processusEquipe: null,
  avisJuste: 0, avisCorriger: 0, envois: [], tickets: [], gestes: [], brouillon: false, ...p,
});
const laisse = (motif: string, p: Partial<DecisionSimulee> = {}) => dec({ route: 'exception', aujourdhui: 'exception', code: null, motif, ...p });

describe('état d’une étape : une ligne par cas', () => {
  const cas: [string, FaitsEtape, EtatEtape][] = [
    ['même issue', etape({ gravite: 'meme_issue' }), 'comme_equipe'],
    ['issue compatible', etape({ gravite: 'issue_compatible' }), 'comme_equipe'],
    ['laissée à raison', etape({ decision: laisse('sans_demande_non_close'), gravite: 'laisse', cause: 'laisser_justifie' }), 'comme_equipe'],
    ['divergence bénigne', etape({ gravite: 'divergence_benigne' }), 'proche'],
    ['divergence grave', etape({ gravite: 'divergence_grave' }), 'different'],
    ['laissée, il manque un modèle', etape({ decision: laisse('intention_inconnue') }), 'bloque'],
    ['laissée selon la comparaison', etape({ decision: laisse('intention_inconnue'), gravite: 'laisse', cause: 'automatisation_manquee' }), 'bloque'],
    ['valeur à renseigner', etape({ decision: laisse('modele', { moteur: 'valeur' }) }), 'bloque'],
    ['lecture en échec', etape({ decision: laisse('classification_absente') }), 'panne'],
    ['consigne lue dans le message', etape({ decision: laisse('consigne_ia') }), 'mis_de_cote'],
    ['non comparée', etape({}), 'pas_compare'],
    ['non comparable', etape({ gravite: 'non_comparable' }), 'pas_compare'],
    ['réel : envoi parti', etape({ mode: 'reel', decision: dec({ source: 'decision' }), envois: ['envoye'] }), 'fait'],
    ['réel : réclamation créée', etape({ mode: 'reel', decision: dec({ source: 'decision', code: null, actions: ['F1'] }), tickets: ['cree'] }), 'fait'],
    ['réel : laissée à l’équipe', etape({ mode: 'reel', decision: laisse('intention_inconnue', { source: 'decision' }) }), 'attend'],
    ['réel : brouillon prêt', etape({ mode: 'reel', decision: dec({ source: 'decision' }), brouillon: true }), 'attend'],
    ['réel : geste à confirmer', etape({ mode: 'reel', decision: dec({ source: 'decision' }), gestes: ['a_confirmer'] }), 'attend'],
    ['réel : envoi en échec', etape({ mode: 'reel', decision: dec({ source: 'decision' }), envois: ['echec'] }), 'panne'],
    ['réel : issue ambiguë', etape({ mode: 'reel', decision: dec({ source: 'decision' }), envois: ['ambigu'] }), 'panne'],
  ];
  for (const [nom, f, attendu] of cas) it(`${nom} : ${attendu}`, () => assert.equal(etatPropre(f).etat, attendu));

  // Flux manquants (Simon, 2026-11-23) : un texte qui porte « [à personnaliser : …] » est un choix du moteur (moteur_choix), jamais une valeur à
  // renseigner : comparé comme l'équipe, il est vert ; seule l'étape moteur_valeur_a_renseigner (marqueur {A_RENSEIGNER}) reste « bloquée ».
  it('marqueur « à personnaliser » : moteur_choix, vert à la comparaison ; {A_RENSEIGNER} : bloquée', () => {
    const lu = (etape: string, aujourdhui: string) => decisionSimuleeLue({ source: 'simulation', route: 'modele_brow_x', aujourdhui, motif: 'livraison_frais_et_delai', code: 'T91', actions: [], etape })!;
    assert.equal(etatPropre(etape({ decision: lu('moteur_choix', 'modele_brow_x'), gravite: 'meme_issue' })).etat, 'comme_equipe');
    assert.equal(lu('moteur_choix', 'modele_brow_x').moteur, undefined);
    assert.equal(etatPropre(etape({ decision: lu('moteur_valeur_a_renseigner', 'exception') })).etat, 'bloque');
  });

  it('jamais rouge par défaut : sans comparaison ni avis, aucune étape n’est « pas comme votre équipe »', () => {
    for (const d of [dec(), dec({ code: null, actions: ['F2'] }), dec({ aujourdhui: 'aucune_action', code: null })]) assert.equal(etatPropre(etape({ decision: d })).etat, 'pas_compare');
  });

  it('un avis l’emporte sur la comparaison, et la source le dit', () => {
    assert.deepEqual(etatPropre(etape({ gravite: 'meme_issue', avisCorriger: 1 })), { etat: 'different', source: 'avis', arret: null });
    assert.deepEqual(etatPropre(etape({ gravite: 'divergence_grave', avisJuste: 2 })), { etat: 'comme_equipe', source: 'avis', arret: null });
    assert.equal(etatPropre(etape({ avisJuste: 3, avisCorriger: 1 })).etat, 'different', 'un seul « À corriger » suffit');
    assert.equal(etatPropre(etape({ gravite: 'meme_issue' })).source, 'comparaison');
    assert.equal(etatPropre(etape({})).source, 'service', 'pas encore comparée : jamais « selon la comparaison »');
  });

  it('une conversation reprise par l’équipe n’est jamais mise de côté : en rejeu, elle est laissée (reprise), pas exclue', () => {
    assert.ok(!MOTIFS_MIS_DE_COTE.includes('fil_humain'));
    const e = etatPropre(etape({ decision: laisse('fil_humain') }));
    assert.equal(e.etat, 'bloque');
    assert.equal(e.arret, 'reprise');
  });

  it('jugement ancien sans gravité : l’écart seul décide (concordant, divergent)', () => {
    assert.equal(etatPropre(etape({ decision: dec({ jugement: 'concordant' }) })).etat, 'comme_equipe');
    assert.equal(etatPropre(etape({ decision: dec({ jugement: 'divergent' }) })).etat, 'different');
  });
});

describe('chaîne, pire étape, phrase', () => {
  it('après une étape différente de la même conversation, les suivantes rejouées sont « après une différence » ; un avis garde le sien', () => {
    const l = etapesSuivies([
      etape({ rang: 1, gravite: 'meme_issue' }), etape({ rang: 2, gravite: 'divergence_grave' }), etape({ rang: 3, gravite: 'meme_issue' }), etape({ rang: 4, avisJuste: 1 }),
      etape({ fil: 2, rang: 1, gravite: 'meme_issue' }),
    ]);
    assert.deepEqual(l.map((e) => e.etat), ['comme_equipe', 'different', 'suite_difference', 'comme_equipe', 'comme_equipe']);
    assert.equal(l[2]!.source, 'deduit');
  });

  it('une décision prise à l’arrivée du message n’ouvre pas la chaîne', () => {
    const l = etapesSuivies([etape({ rang: 0, decision: laisse('fil_humain', { source: 'decision' }) }), etape({ rang: 1, gravite: 'meme_issue' })]);
    assert.deepEqual(l.map((e) => e.etat), ['bloque', 'comme_equipe']);
  });

  it('la pire étape et son rang dans la bande nomment la ligne', () => {
    const l = lireSuivi([etape({ rang: 1, gravite: 'meme_issue' }), etape({ rang: 2, gravite: 'divergence_grave' }), etape({ rang: 3 })]);
    assert.equal(l.pire, 'different');
    assert.equal(l.k, 2);
    assert.equal(phraseSuivi(l), 'Pas comme votre équipe à l’étape 2.');
    assert.equal(l.apresDifference, true);
    const b = lireSuivi([etape({ decision: laisse('intention_inconnue') })]);
    assert.equal(phraseSuivi(b), 'Laissée à l’étape 1 : aucun modèle Brow.X ne correspond à ce cas.');
    assert.equal(phraseSuivi(lireSuivi([etape({ gravite: 'meme_issue' }), etape({ rang: 2, avisJuste: 1 })])), 'Comme votre équipe aux 2 étapes.');
    assert.equal(phraseSuivi(lireSuivi([])), SUIVI.ligne.sansEtape);
  });

  it('ordre des états : panne, différent, laissée, à vous, proche… fait en dernier', () => {
    assert.deepEqual([...ETATS_ETAPE], ['panne', 'different', 'bloque', 'attend', 'proche', 'suite_difference', 'pas_compare', 'mis_de_cote', 'comme_equipe', 'fait']);
    assert.equal(indexRupture([{ etat: 'comme_equipe' }, { etat: 'proche' }, { etat: 'different' }, { etat: 'different' }]), 2);
  });
});

describe('synthèse et tri', () => {
  const lect = (p: Partial<FaitsEtape>[]): LectureSuivi => lireSuivi(p.map((x, i) => etape({ rang: i + 1, ...x })));
  const lectures = [
    lect([{ gravite: 'meme_issue' }]), lect([{ gravite: 'meme_issue' }, { avisJuste: 1 }]), lect([{ gravite: 'divergence_grave' }, { gravite: 'meme_issue' }]),
    lect([{ gravite: 'divergence_benigne' }]), lect([{ decision: laisse('intention_inconnue') }]), lect([{}]), lect([{ decision: laisse('consigne_ia') }]), lireSuivi([]),
  ];
  it('comptes par pire étape, comparées, dénominateur = toutes les demandes de la fenêtre', () => {
    const s = synthese(lectures, 30);
    assert.equal(s.total, 8);
    assert.deepEqual([s.parEtat.comme_equipe, s.parEtat.different, s.parEtat.proche, s.parEtat.bloque, s.parEtat.pas_compare, s.parEtat.mis_de_cote], [2, 1, 1, 1, 2, 1]);
    assert.equal(s.comparees, 4, 'comme ×2, différente, proche ; ni laissée, ni pas comparée, ni mise de côté');
    assert.equal(s.apresDifference, 1);
    assert.equal(Object.values(s.parEtat).reduce((a, b) => a + b, 0), s.total, 'chaque demande est comptée une fois');
    assert.equal(phraseSynthese(s), 'Sur les 30 derniers jours, 8 demandes. Le service a fait comme votre équipe pour 2 sur 4 comparées. 1 laissée : il manque quelque chose. 1 mise de côté par sécurité. 2 pas encore comparées.');
  });
  it('sans comparaison : la phrase le dit, jamais « 0 des 0 »', () => {
    assert.match(phraseSynthese(synthese([lect([{}])], 7)), /^Sur les 7 derniers jours, 1 demande\. Aucune n’est encore comparée/);
  });
  it('tri : le plus à regarder d’abord, puis la date ; sinon la date seule', () => {
    const l = (id: number, x: LectureSuivi, j: number) => ({ id, recuLe: new Date(Date.UTC(2026, 10, j)), lecture: { ...x, dernierLe: new Date(Date.UTC(2026, 10, j)) } });
    const lignes = [l(1, lectures[0]!, 20), l(2, lectures[2]!, 10), l(3, lectures[4]!, 15)];
    assert.deepEqual(trierSuivi(lignes, 'regarder').map((x) => x.id), [2, 3, 1]);
    assert.deepEqual(trierSuivi(lignes, 'recentes').map((x) => x.id), [1, 3, 2]);
  });
});

describe('fenêtre de Paris et filtres', () => {
  it('début de fenêtre : minuit à Paris du premier jour, heure d’hiver comme d’été', () => {
    assert.equal(debutFenetre(new Date('2026-11-23T15:00:00Z'), 30).toISOString(), '2026-10-24T22:00:00.000Z', 'le 25 octobre à minuit, heure d’été');
    assert.equal(debutFenetre(new Date('2026-11-23T23:30:00Z'), 7).toISOString(), '2026-11-17T23:00:00.000Z', 'déjà le 24 à Paris : du 18 au 24');
  });
  it('dans la fenêtre : une étape suffit ; sans étape, la date de la demande ; une étape non datée ne compte pas', () => {
    const debut = new Date('2026-11-01T00:00:00Z');
    assert.ok(dansFenetre(lireSuivi([etape({ le: new Date('2026-10-01') }), etape({ rang: 2, le: new Date('2026-11-02') })]), new Date('2026-09-01'), debut));
    assert.ok(!dansFenetre(lireSuivi([etape({ le: new Date('2026-10-01') })]), new Date('2026-11-05'), debut));
    assert.ok(!dansFenetre(lireSuivi([etape({ le: null })]), new Date('2026-11-05'), debut));
    assert.ok(dansFenetre(lireSuivi([]), new Date('2026-11-05'), debut));
  });
  it('filtres : listes blanches, défauts, et l’adresse les garde d’une page à l’autre (onglet Suivi seulement)', () => {
    assert.deepEqual(lireFiltreSuivi({ periode: '365', mode: 'x', etat: 'rouge', etape: '9', ordre: 'z' }), FILTRE_SUIVI_DEFAUT);
    const f = lireFiltreSuivi({ periode: '7', mode: 'reel', etat: 'bloque', etape: 'suites', ordre: 'regarder' });
    assert.deepEqual(f, { periode: 7, mode: 'reel', etat: 'bloque', etape: 'suites', ordre: 'regarder' });
    assert.deepEqual(lireFiltreSuivi(Object.fromEntries(parametresSuivi(f))), f, 'aller-retour sans perte');
    const href = hrefDemandes({ vue: 'simule', sujet: 'suivi_colis', affichage: 'demandes', tri: 'recentes', verifier: true, suivi: f, page: 2 });
    for (const p of ['vue=simule', 'sujet=suivi_colis', 'verifier=1', 'periode=7', 'mode=reel', 'etat=bloque', 'etape=suites', 'ordre=regarder', 'page=2']) assert.ok(href.includes(p), p);
    assert.doesNotMatch(hrefDemandes({ vue: 'a-vous', sujet: null, affichage: 'demandes', tri: 'recentes', suivi: f }), /periode|etat=|ordre/, 'un autre onglet ne les garde pas');
    assert.equal(hrefDemandes({ vue: 'simule', sujet: null, affichage: 'demandes', tri: 'recentes', suivi: FILTRE_SUIVI_DEFAUT }), '/dossiers?vue=simule');
  });
  it('mode et étapes filtrent la synthèse ; l’état non (ses cartes le posent)', () => {
    const une = lireSuivi([etape({ gravite: 'meme_issue' })]);
    const deux = lireSuivi([etape({ gravite: 'meme_issue' }), etape({ rang: 2 })]);
    assert.ok(garderHorsEtat(une, { ...FILTRE_SUIVI_DEFAUT, etape: 'premiere' }) && !garderHorsEtat(deux, { ...FILTRE_SUIVI_DEFAUT, etape: 'premiere' }));
    assert.ok(!garderHorsEtat(une, { ...FILTRE_SUIVI_DEFAUT, mode: 'reel' }) && garderHorsEtat(une, { ...FILTRE_SUIVI_DEFAUT, etat: 'different' }));
  });
});

describe('lecture du jsonb enrichi', () => {
  it('passage en envoi ou brouillon = réel ; une simulation, un passage simulé = rejoué ; une forme inattendue retire l’étape', () => {
    const brut = {
      etapes: [
        { fil: 1, rang: 1, decision: { source: 'simulation', route: 'modele_brow_x', aujourdhui: 'modele_brow_x', motif: 'm', code: 'T6', actions: [], suivi: { le: '2026-11-20T09:00:00Z', juge: { gravite: 'meme_issue', cause: 'meme_code', processus: 'suivi_info' }, juste: '1', corriger: 0 } } },
        { fil: 2, rang: 1, decision: { source: 'decision', route: 'modele_brow_x', aujourdhui: 'modele_brow_x', motif: 'm', code: 'T6', actions: [], suivi: { le: '2026-11-21T09:00:00Z', passage: 'envoi', envois: ['envoye'] } } },
        { fil: 3, rang: 1, decision: { source: 'decision', route: 'modele_brow_x', aujourdhui: 'modele_brow_x', motif: 'm', code: 'T6', actions: [], suivi: { le: 'pas une date', passage: 'ombre', envois: ['envoye'] } } },
        { fil: 4, rang: 1, decision: { source: 'inconnue' } },
      ],
      fils: [],
    };
    const f = etapesSuiviLues(JSON.stringify(brut));
    assert.equal(f.length, 3);
    assert.deepEqual(f.map((x) => x.mode), ['rejeu', 'reel', 'rejeu']);
    assert.equal(f[0]!.avisJuste, 1);
    assert.equal(f[0]!.gravite, 'meme_issue');
    assert.equal(f[2]!.le, null);
    assert.deepEqual(lireSuivi(f).etapes.map((e) => e.etat), ['comme_equipe', 'fait', 'pas_compare'], 'un envoi d’un passage simulé n’est jamais « fait »');
    assert.deepEqual(etapesSuiviLues('{'), []);
  });
});

// --- Rendu ---

const ligne = (id: number, faits: Partial<FaitsEtape>[], p: Partial<LigneSuivi> = {}): LigneSuivi => ({
  id, client: `empreinte-${id}`, commande: null, sujet: 'suivi_colis', recuLe: new Date('2026-11-20T08:00:00Z'), recuSource: 'gmail',
  lecture: lireSuivi(faits.map((x, i) => etape({ rang: i + 1, ...x }))), ...p,
});
const LIGNES = [
  ligne(1, [{ gravite: 'meme_issue' }, { gravite: 'divergence_grave', processusEquipe: 'suivi_info' }, { gravite: 'meme_issue' }]),
  ligne(2, [{ mode: 'reel', decision: dec({ source: 'decision' }), envois: ['envoye'] }]),
  ligne(3, [{ decision: laisse('intention_inconnue') }]),
  ligne(4, [{ gravite: 'divergence_benigne', avisJuste: 1 }, { decision: laisse('consigne_ia') }]),
  ligne(5, [], { sujet: null }),
];
const DEBUT = new Date('2026-10-24T22:00:00Z');
const LIENS = { comme_equipe: '/dossiers?vue=simule&etat=comme_equipe', different: '/dossiers?vue=simule&etat=different', attend: '/dossiers?vue=simule&etat=attend', bloque: '/dossiers?vue=simule&etat=bloque' };
// Garde sur le HTML entier, sauf les valeurs techniques jamais montrées (classes, data-*, href, id, champs de formulaire name/value) : texte,
// aria-label, title et texte caché restent lus.
const motsDe = (html: string) => trouverMotsInterdits(html.replace(/\s(class|id|href|name|value|for|data-[a-z-]+)="[^"]*"/g, ''));

describe('rendu : synthèse, lignes, bande', () => {
  const s = synthese(LIGNES.map((l) => l.lecture), 30);
  const htmlSynthese = renderToStaticMarkup(createElement(SyntheseSuiviVue, { s, liens: LIENS, etat: 'bloque' }));
  const htmlLignes = renderToStaticMarkup(createElement(LignesSuivi, { lignes: LIGNES, maintenant: MAINTENANT, noms: { 'empreinte-1': { nom: 'Camille Exemple' } }, legende: SUIVI.legende(SUIVI.ordres.recentes), debut: DEBUT }));

  it('synthèse : la phrase d’abord, quatre cartes qui posent le filtre État, la carte du filtre posé est marquée', () => {
    assert.ok(htmlSynthese.indexOf('data-phrase-synthese') < htmlSynthese.indexOf('data-carte-suivi'));
    for (const k of Object.keys(LIENS)) assert.match(htmlSynthese, new RegExp(`data-carte-suivi="${k}"[^>]*href="${LIENS[k as keyof typeof LIENS].replace(/[?&]/g, (c) => (c === '&' ? '&amp;' : '\\?'))}"`));
    assert.match(htmlSynthese, /data-carte-suivi="bloque"[^>]*aria-current="true"/);
    assert.doesNotMatch(htmlSynthese, /data-carte-suivi="comme_equipe"[^>]*aria-current/);
  });

  it('lignes : un lien par demande, mode lisible au filet et au marqueur, bande avec un texte caché par case, phrase de la pire étape', () => {
    assert.equal((htmlLignes.match(/<li class="sv-ligne"/g) ?? []).length, 5);
    assert.match(htmlLignes, /data-demande="2" data-mode="reel" data-etat="fait"/);
    assert.match(htmlLignes, /data-demande="1" data-mode="rejeu" data-etat="different"/);
    assert.match(htmlLignes, /Étape 2 : pas comme votre équipe/);
    assert.match(htmlLignes, /Étape 3 : après une différence/);
    assert.match(htmlLignes, /Pas comme votre équipe à l’étape 2\./);
    assert.match(htmlLignes, /Votre équipe a donné des nouvelles du colis\. Selon la comparaison automatique\./, 'seconde ligne : le service, votre équipe, la source');
    assert.match(htmlLignes, /Mise de côté par sécurité : le service ne la traite jamais seul\./);
    assert.match(htmlLignes, /Camille/);
    assert.match(htmlLignes, /Pas encore rejouée/);
    // Laissée : la raison n'est dite qu'une fois (ligne), jamais répétée en seconde ligne.
    assert.equal((htmlLignes.match(/aucun modèle Brow\.X ne correspond à ce cas/g) ?? []).length, 1);
    // Les verts se lisent vite : aucune seconde ligne pour « fait ».
    assert.doesNotMatch(/<li class="sv-ligne" data-demande="2"[\s\S]*?<\/li>/.exec(htmlLignes)![0], /sv-detail/);
  });

  it('bande : glyphe dessiné caché aux lecteurs d’écran, la couleur jamais seule ; une étape avant la période le dit', () => {
    const html = renderToStaticMarkup(createElement(BandeEtapes, { etapes: [{ etat: 'comme_equipe' }, { etat: 'different' }], horsPeriode: [true, false] }));
    assert.match(html, /^<ol class="sv-bande" aria-label="Étapes">/);
    assert.equal((html.match(/<svg[^>]*aria-hidden="true"/g) ?? []).length, 2);
    assert.match(html, /Étape 1 : comme votre équipe, avant la période/);
    for (const e of ETATS_ETAPE) assert.ok(renderToStaticMarkup(createElement(BandeEtapes, { etapes: [{ etat: e }] })).includes(SUIVI.caseEtape(1, SUIVI.etats[e])), e);
  });

  it('garde des mots : aucun mot interdit dans le HTML entier (texte, aria-label, title, texte caché), ni dans les libellés du Suivi', () => {
    for (const html of [htmlSynthese, htmlLignes]) assert.deepEqual(motsDe(html), []);
    const textes = [SUIVI.explication, SUIVI.note90, SUIVI.noteReel, SUIVI.illisible, ...Object.values(SUIVI.etats), ...Object.values(SUIVI.modes), ...Object.values(SUIVI.ordres), ...Object.values(SUIVI.etapes), SUIVI.vide(30)];
    for (const t of textes) assert.deepEqual(trouverMotsInterdits(t), [], t);
  });
});

describe('rendu : frise de la page d’une demande', () => {
  const carte = (id: number, p: Partial<CarteVue> = {}): CarteVue => ({
    genre: 'simulation', id, cle: `simulation-${id}`, le: new Date('2026-11-13T09:00:00Z'), titre: 'Ce que le service aurait fait', rang: id, rangPhrase: `Étape ${id}`, reponseLe: null,
    headline: 'Le service aurait répondu.', gestes: [], relance: null, nonSimule: [], manque: null, automatiser: null, pourquoi: [], arret: null, faits: [], sortie: 'Rien n’est parti.',
    comparaison: null, avis: { mon: null, autres: 0 }, laissee: false, rien: false, sansReponsesPrecedentes: false, gestesSiAutorise: false, genreGeste: null, ...p,
  } as unknown as CarteVue);
  const rendre = (cartes: CarteVue[], carteRetour: string | null = null) => renderToStaticMarkup(createElement(CartesService, {
    cartes, dossierId: 7, maintenant: new Date('2026-11-14T10:00:00Z'), retour: { carte: carteRetour, refus: null, issue: null, attendu: null },
  }));
  const ouvertes = (html: string) => [...html.matchAll(/data-etape="([^"]+)"[^>]*>[\s\S]*?<details class="sv-frise-details"( open="")?/g)].filter((m) => m[2] !== undefined).map((m) => m[1]);

  it('une étape par carte, son verdict en tête ; seule l’étape à regarder est ouverte, et celle que vise un avis', () => {
    const cartes = [carte(1, { suivi: { etat: 'comme_equipe', source: 'comparaison' } }), carte(2, { suivi: { etat: 'different', source: 'avis' } }), carte(3, { suivi: { etat: 'suite_difference', source: 'deduit' } })];
    const html = rendre(cartes);
    assert.equal((html.match(/<li class="sv-frise-etape"/g) ?? []).length, 3);
    assert.deepEqual(ouvertes(html), ['simulation-2']);
    assert.match(html, /Pas comme votre équipe<\/span><span class="caption secondaire">Selon vous\./);
    assert.deepEqual(ouvertes(rendre(cartes, 'simulation-3')), ['simulation-2', 'simulation-3'], 'l’ancre du retour d’avis est dans une étape ouverte');
    // L'avis reste dans chaque étape (rien de la boucle de correction n'est ajouté ici).
    assert.equal((html.match(/class="dm-service-avis" id="avis-simulation-\d"/g) ?? []).length, 3);
    assert.deepEqual(motsDe(html.replace(/<p data-texte-cliente[\s\S]*?<\/p>/g, '')), []);
  });

  it('sans verdict (carte d’avant le lot) : toutes ouvertes, lues « pas encore comparée », jamais rouges', () => {
    const html = rendre([carte(1), carte(2)]);
    assert.deepEqual(ouvertes(html), ['simulation-1', 'simulation-2']);
    assert.doesNotMatch(html, /data-etat="different"/);
  });

  it('le verdict d’une carte suit la même règle que la liste (avis, comparaison, chaîne)', () => {
    const base = {
      filId: 'f1', messageGmail: 'm', contexteEquipeRetire: false, versionRouteur: 'v', route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T6', actions: [], motif: 'modele', regle: '§',
      urgente: false, flux: null, intentionA: null, intentionB: null, numeroRetenu: null, prenomPresent: false, variante: null, etape: null, signaux: [], familles: [], identiteConfirmee: null,
      clientConnu: null, retrouvePar: null, categorieFormulaire: null, sansClassifieur: null, agi: { envoye: false, ticket: false, brouillon: false }, reponseEquipeLe: null, reponseEquipe: true,
      reponseEquipeGmailId: null, avis: [],
    };
    const juge = (gravite: string) => ({ processusEquipe: null, intentionTraitee: null, confiance: null, verdictJuge: 'x', ecart: 'concordant', reponseEquipeLe: null, jugeLe: new Date(), gravite, causeGravite: null, courante: true });
    const cartes = [
      { ...base, cible: { genre: 'decision', id: 9 }, le: new Date('2026-11-10'), rang: null, motif: 'fil_humain', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, concordance: null },
      { ...base, cible: { genre: 'simulation', id: 1 }, le: new Date('2026-11-11'), rang: 1, concordance: juge('divergence_grave') },
      { ...base, cible: { genre: 'simulation', id: 2 }, le: new Date('2026-11-12'), rang: 2, concordance: juge('meme_issue') },
      { ...base, cible: { genre: 'simulation', id: 3 }, le: new Date('2026-11-13'), rang: 3, concordance: juge('meme_issue'), avis: [{ auteur: 'a@exemple.test', verdict: 'juste', attendu: null, note: null }] },
    ] as unknown as CarteLue[];
    assert.deepEqual(suiviDesCartes(cartes).map((x) => x.etat), ['bloque', 'different', 'suite_difference', 'comme_equipe']);
  });
});

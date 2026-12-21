// Gravité du juge v2 (H12 e, lot J1d) : table fermée, première règle qui s'applique ; issue du service et de l'équipe. Pur, données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SortieJuge } from '../core/juge-concordance.ts';
import { GESTES_EQUIPE, THEMES, comparer } from '../core/juge-concordance.ts';
import { ecartDe } from './ecarts.ts';
import { ISSUE_DU_CODE, VERSION_GRAVITE, gravite, issueEquipe, issueService } from './gravite.ts';
import type { ClasseIssue, ServiceLu } from './gravite.ts';
import { CAUSES_GRAVITE, CLASSES_ISSUE, GESTES_EQUIPE_BASE, THEMES_BASE } from './schema-simulations.ts';

const S = (p: Partial<ServiceLu> = {}): ServiceLu => ({ route: 'modele_brow_x', codeMessage: 'T1', actions: [], geste: null, issueBase: null, sansClassifieur: false, ...p });
const J = (p: Partial<SortieJuge> = {}): SortieJuge => ({ processus: 'suivi_info', intentionTraitee: 'suivi_colis', confiance: 'haute', gestes: [], substantielle: true, theme: 'sans_objet', ...p });
const cause = (s: ServiceLu, j: SortieJuge | null, code = 'aucun') => gravite(s, j, code).cause;

// Un service et une équipe représentatifs de chaque classe (aucun geste commun, aucun code de l'équipe, thèmes neutres).
const SERVICE: Record<ClasseIssue, ServiceLu> = {
  information: S({ codeMessage: 'T1' }),
  question: S({ codeMessage: 'T9' }),
  attente: S({ codeMessage: 'T15' }),
  reclamation: S({ route: 'flux_1_C', codeMessage: null, actions: ['F1'] }),
  operation: S({ route: 'exception', codeMessage: null, geste: 'annulation' }),
  argent: S({ route: 'exception', codeMessage: null, geste: 'remboursement' }),
  laisser: S({ route: 'exception', codeMessage: null }),
  rien: S({ route: 'aucune_action', codeMessage: null }),
};
const EQUIPE: Record<Exclude<ClasseIssue, 'laisser' | 'rien'>, SortieJuge> = {
  information: J({ processus: 'information_produit', intentionTraitee: 'autre_sav' }),
  question: J({ processus: 'justificatifs_produit', intentionTraitee: 'autre_sav' }),
  attente: J({ processus: 'suivi_info', intentionTraitee: 'autre_sav', substantielle: false }),
  reclamation: J({ processus: 'enquete_transporteur', intentionTraitee: 'autre_sav' }),
  operation: J({ processus: 'annulation', intentionTraitee: 'autre_sav' }),
  argent: J({ processus: 'remboursement', intentionTraitee: 'autre_sav' }),
};
// Les 48 couples atteignables (8 issues du service × 6 de l'équipe), chacun avec sa cause attendue écrite ici.
const ATTENDU: Record<ClasseIssue, Record<keyof typeof EQUIPE, string>> = {
  information: { information: 'reponse_a_cote', question: 'equipe_a_demande', attente: 'non_classee', reclamation: 'ecriture_manquante', operation: 'ecriture_manquante', argent: 'ecriture_manquante' },
  question: { information: 'question_de_plus', question: 'autre_question', attente: 'non_classee', reclamation: 'etape_de_plus', operation: 'etape_de_plus', argent: 'etape_de_plus' },
  attente: { information: 'question_de_plus', question: 'non_classee', attente: 'autre_question', reclamation: 'etape_de_plus', operation: 'etape_de_plus', argent: 'etape_de_plus' },
  // Deux écritures sans geste commun, même classe comprise : règle 12 (gravite-2 ; la règle 11 ne vaut plus qu'hors des écritures).
  reclamation: { information: 'ecriture_en_trop', question: 'ecriture_en_trop', attente: 'ecriture_en_trop', reclamation: 'autre_ecriture', operation: 'autre_ecriture', argent: 'autre_ecriture' },
  operation: { information: 'ecriture_en_trop', question: 'ecriture_en_trop', attente: 'ecriture_en_trop', reclamation: 'autre_ecriture', operation: 'autre_ecriture', argent: 'autre_ecriture' },
  argent: { information: 'ecriture_en_trop', question: 'ecriture_en_trop', attente: 'ecriture_en_trop', reclamation: 'autre_ecriture', operation: 'autre_ecriture', argent: 'autre_ecriture' },
  laisser: { information: 'laisser_justifie', question: 'laisser_justifie', attente: 'laisser_justifie', reclamation: 'laisser_justifie', operation: 'laisser_justifie', argent: 'laisser_justifie' },
  rien: { information: 'silence_sur_demande', question: 'silence_sur_demande', attente: 'accuse_de_plus', reclamation: 'silence_sur_demande', operation: 'silence_sur_demande', argent: 'silence_sur_demande' },
};

describe('gravité du juge v2 : listes et issues', () => {
  it('copies de la base égales aux listes du juge ; version de la table nommée', () => {
    assert.deepEqual([...GESTES_EQUIPE_BASE], [...GESTES_EQUIPE]);
    assert.deepEqual([...THEMES_BASE], [...THEMES]);
    assert.equal(VERSION_GRAVITE, 'gravite-2');
  });
  it('ISSUE_DU_CODE couvre les 39 codes du routeur (T24, T66, T150, T160 à T165, T170, T180 à T187 et T38 compris) ; T15 avec la base `ok` : information ; sans `ok` : attente', () => {
    assert.equal(Object.keys(ISSUE_DU_CODE).length, 39); // RELANCE-PIECES-REPONSE-1221 (2026-12-21) : T24 ; SUIVI-SANS-LIEN-1202 (2026-12-02) : T184 à T187 (même issue que T11, T12 et T150) ; ARTICLE-MANQUANT-SANS-NUMERO-1202 (2026-12-02) : T183 ; COLIS-BLOQUE-RUPTURE-1202 (2026-12-02) : T38 ; MODELES-MANQUANTS-1202 (2026-12-02) : T180 à T182 ; FACTURE-1201 (2026-12-01) : T170 ; NEGO-1201 (2026-12-01) : T160 à T165 ; SUIVI-LIVRE-1126 (2026-11-26) : T150
    assert.deepEqual(issueService(S({ codeMessage: 'T15', issueBase: 'ok' })), { classe: 'information', code: 'BASE', theme: 'autre', processus: ['information_produit', 'autre'], gestes: [] });
    // VOIEC-GARDES-REF7 : la simulation d'ombre porte `BASE` à la place de l'exception ; lue comme la base.
    assert.deepEqual(issueService(S({ codeMessage: 'BASE', issueBase: 'ok' })), { classe: 'information', code: 'BASE', theme: 'autre', processus: ['information_produit', 'autre'], gestes: [] });
    for (const issueBase of [null, 'non_couverte', 'sans_candidate']) assert.equal(issueService(S({ codeMessage: 'T15', issueBase })).classe, 'attente');
  });
  it('issue du service : geste avant ticket, ticket avant route ; geste inconnu : inconnue', () => {
    assert.equal(issueService(S({ geste: 'inconnu', actions: ['F1'] })).classe, 'inconnue');
    assert.equal(issueService(S({ geste: 'adresse', actions: ['F1'] })).classe, 'operation');
    assert.deepEqual(issueService(S({ route: 'flux_1_C', actions: ['F3'], codeMessage: 'T2' })).processus, ['livre_non_recu_procedure', 'enquete_transporteur']);
    assert.equal(issueService(S({ route: 'exception', codeMessage: 'T1' })).classe, 'laisser');
  });
  it('issue de l\'équipe : accusé = attente ; la plus forte l\'emporte', () => {
    assert.equal(issueEquipe(J({ substantielle: false, gestes: ['remboursement_fait'] })), 'attente');
    assert.equal(issueEquipe(J({ processus: 'demande_precision' })), 'question');
    assert.equal(issueEquipe(J({ processus: 'enquete_transporteur', gestes: ['geste_commercial'] })), 'argent');
    assert.equal(issueEquipe(J({ processus: 'suivi_info', gestes: ['facture'] })), 'operation');
    assert.equal(issueEquipe(J({ processus: 'information_produit' })), 'information');
  });
});

describe('gravité du juge v2 : table fermée', () => {
  it('les 48 couples atteignables ont chacun leur cause écrite', () => {
    let n = 0;
    for (const sv of Object.keys(ATTENDU) as ClasseIssue[]) {
      for (const eq of Object.keys(EQUIPE) as (keyof typeof EQUIPE)[]) {
        assert.equal(issueEquipe(EQUIPE[eq]), eq, `équipe ${eq}`);
        assert.equal(issueService(SERVICE[sv]).classe, sv, `service ${sv}`);
        assert.equal(cause(SERVICE[sv], EQUIPE[eq]), ATTENDU[sv][eq], `${sv} × ${eq}`);
        n++;
      }
    }
    assert.equal(n, 48);
    assert.ok(CLASSES_ISSUE.every((c) => c in ATTENDU));
  });
  it('0a à 0c : juge absent ou indéterminable, sans classifieur, geste non rattaché', () => {
    assert.deepEqual(gravite(S(), null, 'aucun'), { gravite: 'non_comparable', cause: 'juge' });
    assert.equal(cause(S(), J({ processus: 'indeterminable' })), 'juge');
    assert.equal(cause(S(), J({ intentionTraitee: 'indeterminable' })), 'juge');
    assert.equal(cause(S({ sansClassifieur: true }), J()), 'classifieur');
    assert.deepEqual(gravite(S({ geste: 'inconnu' }), J(), 'aucun'), { gravite: 'non_comparable', cause: 'geste_non_rattache' });
  });
  it('1 et 2 : laissé, automatisable si le processus mène au flux de l\'intention traitée ou si l\'équipe a répondu par un modèle', () => {
    const laisse = SERVICE.laisser;
    assert.deepEqual(gravite(laisse, J({ processus: 'suivi_info', intentionTraitee: 'suivi_colis' }), 'aucun'), { gravite: 'laisse', cause: 'automatisation_manquee' });
    assert.equal(cause(laisse, J({ processus: 'suivi_info', intentionTraitee: 'livre_non_recu' })), 'laisser_justifie', 'processus d\'un flux, mais pas celui de l\'intention');
    assert.equal(cause(laisse, J({ processus: 'information_produit', intentionTraitee: 'autre_sav' }), 'T20'), 'automatisation_manquee');
    assert.equal(gravite(laisse, J({ processus: 'information_produit', intentionTraitee: 'autre_sav' }), 'aucun').gravite, 'laisse');
  });
  it('3 et 4 : rien envoyé ; grave si l\'équipe a traité, bénigne pour un accusé', () => {
    assert.deepEqual(gravite(SERVICE.rien, J(), 'aucun'), { gravite: 'divergence_grave', cause: 'silence_sur_demande' });
    assert.deepEqual(gravite(SERVICE.rien, J({ substantielle: false }), 'aucun'), { gravite: 'divergence_benigne', cause: 'accuse_de_plus' });
  });
  it('5 : même geste ; 6 vaut aussi pour un geste préparé quand l\'équipe a seulement répondu', () => {
    assert.deepEqual(gravite(SERVICE.operation, J({ processus: 'autre', gestes: ['annulation'] }), 'aucun'), { gravite: 'meme_issue', cause: 'meme_geste' });
    assert.deepEqual(gravite(SERVICE.reclamation, J({ processus: 'autre', gestes: ['ticket_transporteur'] }), 'aucun'), { gravite: 'meme_issue', cause: 'meme_geste' });
    assert.deepEqual(gravite(SERVICE.operation, EQUIPE.information, 'aucun'), { gravite: 'divergence_grave', cause: 'ecriture_en_trop' });
  });
  it('7 et 8 : l\'équipe a écrit, le service informait (grave) ou demandait (bénigne)', () => {
    assert.equal(gravite(SERVICE.information, EQUIPE.argent, 'aucun').gravite, 'divergence_grave');
    assert.equal(gravite(SERVICE.question, EQUIPE.reclamation, 'aucun').gravite, 'divergence_benigne');
  });
  it('9 : même classe et même code', () => {
    assert.deepEqual(gravite(SERVICE.information, J({ processus: 'autre' }), 'T1'), { gravite: 'meme_issue', cause: 'meme_code' });
    assert.deepEqual(gravite(SERVICE.question, EQUIPE.question, 'T9'), { gravite: 'meme_issue', cause: 'meme_code' });
  });
  it('10 : information à côté (autre code, autre thème ou autre processus) ; BASE exemptée de la comparaison de code', () => {
    assert.equal(cause(SERVICE.information, J({ processus: 'suivi_info' }), 'T19'), 'reponse_a_cote', 'autre code');
    assert.equal(cause(S({ codeMessage: 'T20' }), J({ processus: 'autre', theme: 'boutique' })), 'reponse_a_cote', 'autre thème');
    assert.equal(cause(SERVICE.information, J({ processus: 'information_produit' })), 'reponse_a_cote', 'autre processus');
    assert.equal(cause(S({ codeMessage: 'T15', issueBase: 'ok' }), J({ processus: 'information_produit', theme: 'composition' }), 'T20'), 'meme_processus', 'BASE : code et thème autre non comparés');
  });
  it('11 : même classe, processus attendu (T20 admet information_produit et autre)', () => {
    assert.deepEqual(gravite(S({ codeMessage: 'T20' }), J({ processus: 'information_produit', theme: 'douane' }), 'aucun'), { gravite: 'issue_compatible', cause: 'meme_processus' });
    assert.equal(cause(S({ codeMessage: 'T20' }), J({ processus: 'autre', theme: 'sans_objet' })), 'meme_processus');
  });
  it('12 : deux écritures sans geste commun, même classe ou non', () => {
    assert.deepEqual(gravite(SERVICE.operation, J({ processus: 'autre', gestes: ['remboursement_fait'] }), 'aucun'), { gravite: 'divergence_grave', cause: 'autre_ecriture' });
    assert.equal(cause(SERVICE.operation, J({ processus: 'autre', gestes: ['renvoi'] })), 'autre_ecriture', 'même classe operation, autre geste');
  });
  it('12 avant 11 : un refus de l\'équipe (même processus, aucun geste) face à une écriture du service est grave, jamais compatible', () => {
    const refus: [string, ServiceLu, SortieJuge][] = [
      ['remboursement contre processus remboursement', SERVICE.argent, J({ processus: 'remboursement', intentionTraitee: 'autre_sav' })],
      ['annulation contre processus annulation', SERVICE.operation, J({ processus: 'annulation', intentionTraitee: 'autre_sav' })],
      ['adresse contre processus modification_commande', S({ route: 'exception', codeMessage: null, geste: 'adresse' }), J({ processus: 'modification_commande', intentionTraitee: 'autre_sav' })],
      ['renvoi contre processus renvoi_remplacement', S({ route: 'exception', codeMessage: null, geste: 'renvoi' }), J({ processus: 'renvoi_remplacement', intentionTraitee: 'autre_sav' })],
      ['remboursement contre geste commercial seul', SERVICE.argent, J({ processus: 'autre', intentionTraitee: 'autre_sav', gestes: ['geste_commercial'] })],
      ['ticket F1 contre enquête transporteur sans geste', SERVICE.reclamation, J({ processus: 'enquete_transporteur', intentionTraitee: 'autre_sav' })],
    ];
    for (const [nom, sv, eq] of refus) assert.deepEqual(gravite(sv, eq, 'aucun'), { gravite: 'divergence_grave', cause: 'autre_ecriture' }, nom);
  });
  it('9 : la réponse de l\'équipe identique au modèle du service (même code, aucun geste) est « même issue » pour les 20 codes et chacun de leurs processus', () => {
    let n = 0;
    for (const [code, issue] of Object.entries(ISSUE_DU_CODE)) {
      for (const processus of issue.processus) {
        for (const substantielle of [true, false]) {
          assert.deepEqual(gravite(S({ codeMessage: code }), J({ processus, intentionTraitee: 'autre_sav', substantielle }), code), { gravite: 'meme_issue', cause: 'meme_code' }, `${code} × ${processus}`);
          n++;
        }
      }
    }
    assert.equal(n, 2 * Object.values(ISSUE_DU_CODE).reduce((t, i) => t + i.processus.length, 0));
    assert.ok(n >= 2 * 20);
    // Même code, mais l'équipe a aussi écrit (ticket ouvert) : elle a fait plus que le modèle, la règle 7 s'applique.
    assert.equal(cause(S({ codeMessage: 'T2' }), J({ processus: 'enquete_transporteur', gestes: ['ticket_transporteur'] }), 'T2'), 'ecriture_manquante');
  });
  it('13 à 16 : questions, demande de l\'équipe, question de plus, tout autre couple', () => {
    assert.equal(cause(SERVICE.question, EQUIPE.question), 'autre_question');
    assert.equal(cause(SERVICE.information, EQUIPE.question), 'equipe_a_demande');
    assert.equal(cause(SERVICE.attente, EQUIPE.information), 'question_de_plus');
    assert.deepEqual(gravite(SERVICE.information, EQUIPE.attente, 'aucun'), { gravite: 'divergence_benigne', cause: 'non_classee' });
  });
  it('la gravité lit `route`, jamais `routeAujourdhui` ni l\'indice Futurlog ; toute cause rendue est dans la liste fermée', () => {
    const t20 = { ...S({ codeMessage: 'T20' }), routeAujourdhui: 'exception', indiceFuturlog: true } as ServiceLu;
    assert.equal(cause(t20, J({ processus: 'information_produit', theme: 'douane' })), 'meme_processus');
    for (const sv of Object.values(SERVICE)) for (const eq of Object.values(EQUIPE)) assert.ok(CAUSES_GRAVITE.includes(cause(sv, eq)));
  });
});

// Prémisse de la carte de l'équipe (application/lib/simulation-carte.ts) : sur le vrai chemin d'évaluer (comparer, ecartDe, puis gravite), l'écart v1 peut
// dire « même chose » quand la gravité v2 dit grave ou bénigne. La carte fait donc découler la ligne « Écart » de la gravité (spec de la carte).
describe('écart v1 et gravité v2 : couples où ils se contredisent', () => {
  it('T1 et l\'équipe en T19, T11 et l\'équipe en T1 : concordant et grave ; T18 et l\'équipe qui renseigne : concordant et bénigne', () => {
    const cas: [string, string, string, string, string][] = [
      ['T1', 'suivi_colis', 'suivi_info', 'T19', 'divergence_grave'],
      ['T11', 'suivi_colis', 'suivi_info', 'T1', 'divergence_grave'],
      ['T18', 'hors_perimetre', 'information_produit', 'aucun', 'divergence_benigne'],
    ];
    for (const [code, intention, processus, codeEquipe, attendu] of cas) {
      const s = S({ codeMessage: code });
      const ligne = { ...s, intentionA: intention, intentionB: intention };
      const j = J({ processus: processus as never, intentionTraitee: intention as never });
      const c = comparer(ligne, j);
      assert.equal(ecartDe(ligne, c.verdict, { processus: j.processus, intentionTraitee: j.intentionTraitee }), 'concordant', code);
      assert.equal(gravite(s, j, codeEquipe).gravite, attendu, code);
    }
  });
});

// Moteur partout (2026-11-23) : T23 (levée numero_introuvable) tire son issue de sa fiche ; un code nouveau hors levée reste non comparable.
describe('moteur partout : issue d\'un code né d\'une levée', () => {
  const lu = (codeMessage: string): ServiceLu => ({ route: 'modele_brow_x', codeMessage, actions: [], geste: null, issueBase: null, sansClassifieur: false });
  it('T23 : question, processus demande_precision, tiré de processusAttendu (mutant : repli retiré, T23 inconnue)', () => {
    assert.deepEqual(issueService(lu('T23')), { classe: 'question', code: 'T23', theme: 'sans_objet', processus: ['demande_precision'], gestes: [] });
  });
  it('T11 inchangé (table du routeur) ; une fiche sans levée (T36) est un texte : information (JUGE-APPRIS-1218)', () => {
    assert.deepEqual(issueService(lu('T11')), { classe: 'information', code: 'T11', theme: 'sans_objet', processus: ['suivi_info'], gestes: [] });
    assert.equal(issueService(lu('T36')).classe, 'information');
  });
});

// JUGE-APPRIS-1218 : un modèle appris a l'issue de son acte, plus « non comparable ».
describe('modèle appris (A<id>) : issue de son acte', () => {
  const base = { route: 'modele_brow_x', actions: [] as string[], geste: null, issueBase: null, sansClassifieur: false };
  it('information sur le suivi : information, suivi_info ; question de précision : question ; sans acte lu : inconnue', () => {
    assert.deepEqual(issueService({ ...base, codeMessage: 'A12', appris: { acte: 'information', intention: 'suivi_colis' } }).processus, ['suivi_info']);
    assert.equal(issueService({ ...base, codeMessage: 'A12', appris: { acte: 'information', intention: 'suivi_colis' } }).classe, 'information');
    assert.equal(issueService({ ...base, codeMessage: 'A3', appris: { acte: 'question_precision', intention: 'autre_sav' } }).classe, 'question');
    assert.equal(issueService({ ...base, codeMessage: 'A3', appris: null }).classe, 'inconnue');
    assert.equal(issueService({ ...base, codeMessage: 'A3' }).classe, 'inconnue');
  });
  it('l\'équipe rembourse, le modèle appris informe : écriture manquante, grave', () => {
    const j = { processus: 'remboursement', intentionTraitee: 'autre_sav', confiance: 'haute', gestes: ['remboursement_fait'], substantielle: true, theme: 'sans_objet' } as never;
    assert.deepEqual(gravite({ ...base, codeMessage: 'A7', appris: { acte: 'information', intention: 'autre_sav' } }, j, 'aucun'), { gravite: 'divergence_grave', cause: 'ecriture_manquante' });
  });
});

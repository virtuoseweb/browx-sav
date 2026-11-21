// Mesure de la mise en service et des écarts (store/mesure-simulations.ts) : module pur, lignes synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FLUX } from './db.ts';
import {
  ECARTS_FREQUENTS_MAX, GROUPES_ATTENDUS, GROUPE_ECRITURE_EXTERNE, SEUIL_ECRITURE_EXTERNE, SEUIL_FLUX, borne3n, comparaison, groupeDe, miseEnService, rapportComparatif,
  typeDeReponse, verdictDeCible, versionDe, versionsCourantes, FIABILITE_ACCORD_MIN, FIABILITE_COUPLES_MIN, fiabiliteJuge, versionJugeCourante,
} from './mesure-simulations.ts';
import type { LigneMesureSimulation } from './revue-simulations.ts';

let n = 0;
const ligne = (p: Partial<LigneMesureSimulation> = {}): LigneMesureSimulation => ({
  cible: { genre: 'simulation', id: ++n }, filId: `f${n}`, dossierId: n, flux: 'flux_4', route: 'modele_brow_x', codeMessage: 'T6', actions: [], regle: 'R4', motif: 'm', version: 'v2', rang: 1,
  le: new Date('2026-11-14T10:00:00Z'), avis: [], concordance: null, ...p,
});
const juste = (auteur = 'a@b.test') => ({ auteur, verdict: 'juste' as const, attendu: null, note: null });
const corriger = (attendu: string, auteur = 'a@b.test') => ({ auteur, verdict: 'a_corriger' as const, attendu: attendu as never, note: 'NOTE SECRETE' });
const conc = (ecart: NonNullable<LigneMesureSimulation['concordance']>['ecart']) => ({ ecart, processusEquipe: 'suivi_info', verdictJuge: 'meme_processus', versionJuge: 'j1' });

describe('types, verdicts, borne', () => {
  it('type de réponse : code du modèle, sinon ticket, laisser, rien, route', () => {
    assert.equal(typeDeReponse({ route: 'modele_brow_x', codeMessage: 'T10', actions: ['F1'] }), 'T10');
    assert.equal(typeDeReponse({ route: 'flux_1_A2', codeMessage: null, actions: ['rattacher', 'F1'] }), 'F1');
    assert.equal(typeDeReponse({ route: 'exception', codeMessage: null, actions: [] }), 'laisser');
    assert.equal(typeDeReponse({ route: 'aucune_action', codeMessage: null, actions: [] }), 'rien');
    assert.equal(typeDeReponse({ route: 'flux_3', codeMessage: null, actions: [] }), 'flux_3');
  });
  it('verdict d\'une carte : un « À corriger » l\'emporte, le désaccord est signalé', () => {
    assert.deepEqual(verdictDeCible({ avis: [] }), { verdict: 'non_juge', divergent: false });
    assert.deepEqual(verdictDeCible({ avis: [juste()] }), { verdict: 'juste', divergent: false });
    assert.deepEqual(verdictDeCible({ avis: [juste(), corriger('T1', 'c@d.test')] }), { verdict: 'a_corriger', divergent: true });
  });
  it('borne 3/n : 3/n sans erreur, absente avec une erreur ou sans carte jugée, plafonnée à 100 %', () => {
    assert.equal(borne3n(100, 0), 0.03);
    assert.equal(borne3n(0, 0), null);
    assert.equal(borne3n(100, 1), null);
    assert.equal(borne3n(2, 0), 1);
  });
  it('le groupe d\'une écriture externe est à part ; sans flux : sans_flux', () => {
    assert.equal(groupeDe(ligne({ route: 'flux_1_A2' })), GROUPE_ECRITURE_EXTERNE);
    assert.equal(groupeDe(ligne({ flux: null })), 'sans_flux');
  });
});

describe('miseEnService', () => {
  it('tous les groupes attendus listés à n = 0, seuils 100 et 300', () => {
    const m = miseEnService([]);
    assert.deepEqual(m.versions, { simulation: null, decision: null });
    assert.deepEqual(m.groupes.map((g) => g.groupe), [...GROUPES_ATTENDUS]);
    assert.ok(FLUX.every((f) => m.groupes.some((g) => g.groupe === f)));
    for (const g of m.groupes) assert.deepEqual([g.vues, g.resteAVoir, g.resteAJuger, g.seuil], [0, g.groupe === GROUPE_ECRITURE_EXTERNE ? 300 : 100, g.groupe === GROUPE_ECRITURE_EXTERNE ? 300 : 100, g.groupe === GROUPE_ECRITURE_EXTERNE ? SEUIL_ECRITURE_EXTERNE : SEUIL_FLUX]);
  });
  it('par flux et type : vues, jugées, part juste, à corriger avec lien (demande) et attendu, borne 3/n sans erreur', () => {
    const ls = [
      ...Array.from({ length: 4 }, () => ligne({ avis: [juste()] })),
      ligne({ avis: [corriger('T7'), corriger('F2', 'c@d.test')], codeMessage: 'T7', dossierId: 42 }),
      ligne({ codeMessage: 'T7' }),
      ...Array.from({ length: 2 }, () => ligne({ flux: 'flux_3', avis: [juste()], codeMessage: 'T3' })),
    ];
    const m = miseEnService(ls);
    const g4 = m.groupes.find((g) => g.groupe === 'flux_4')!;
    assert.deepEqual([g4.vues, g4.jugees, g4.justes, g4.aCorriger, g4.resteAVoir, g4.resteAJuger], [6, 5, 4, 1, 94, 95]);
    assert.equal(g4.partJuste, 0.8);
    assert.equal(g4.borne3n, null, 'une erreur : pas de borne 3/n');
    assert.deepEqual(g4.types.map((t) => [t.type, t.vues, t.jugees]), [['T6', 4, 4], ['T7', 2, 1]]);
    const g3 = m.groupes.find((g) => g.groupe === 'flux_3')!;
    assert.equal(g3.borne3n, 1, '2 cartes jugées sans erreur : 3/2 plafonné à 100 %');
    assert.deepEqual(m.aCorriger.map((a) => [a.dossierId, a.type, a.attendus]), [[42, 'T7', ['F2', 'T7']]]);
  });
  // Revue UX : la liste « À corriger » dit aussi les réclamations du service, ce que l'équipe a fait, l'écart et les phrases de l'équipe (page seule).
  it('à corriger : réclamations, processus de l\'équipe, écart et notes de l\'équipe', () => {
    const l = ligne({ codeMessage: 'T1', actions: ['F1', 'rattachement_pieces'], dossierId: 5, avis: [corriger('T11')], concordance: conc('ticket_en_trop') });
    const [a] = miseEnService([l]).aCorriger;
    assert.deepEqual([a!.type, a!.actions, a!.processusEquipe, a!.ecart, a!.notes], ['T1', ['F1'], 'suivi_info', 'ticket_en_trop', ['NOTE SECRETE']]);
  });
  it('versions séparées : le compte ne porte que sur la version courante, les autres sont listées', () => {
    const ancienne = new Date('2026-11-01T10:00:00Z');
    const ls = [...Array.from({ length: 50 }, () => ligne({ version: 'v1', le: ancienne, avis: [juste()] })), ...Array.from({ length: 3 }, () => ligne({ version: 'v2' }))];
    assert.deepEqual(versionsCourantes(ls), { simulation: 'v2', decision: null });
    const m = miseEnService(ls);
    assert.equal(m.groupes.find((g) => g.groupe === 'flux_4')!.vues, 3);
    assert.deepEqual(m.autresVersions, [{ genre: 'simulation', version: 'v1', vues: 50, jugees: 50, justes: 50, aCorriger: 0 }]);
  });
  // Revue logique, constat 2 : la version de l'ombre (modèles seuls) et celle de la chaîne (modèles et modes, +fil:N pour une relance) ne sont jamais
  // égales ; une ligne d'une population ne retire jamais l'autre du compte.
  it('versions par genre : une décision plus récente ne relègue pas la simulation, une relance +fil:N compte avec sa chaîne', () => {
    const sim = ligne({ version: 'routeur-ombreAAA', le: new Date('2026-11-14T10:00:00Z'), avis: [juste()] });
    const dec = ligne({ cible: { genre: 'decision', id: 9001 }, version: 'routeur-chaineBBB', rang: null, le: new Date('2026-11-14T11:00:00Z'), avis: [corriger('T1')] });
    const m = miseEnService([sim, dec]);
    assert.deepEqual(m.versions, { simulation: 'routeur-ombreAAA', decision: 'routeur-chaineBBB' });
    assert.deepEqual([m.groupes.find((g) => g.groupe === 'flux_4')!.vues, m.autresVersions.length], [2, 0]);
    const relance = ligne({ cible: { genre: 'decision', id: 9002 }, version: 'routeur-chaineBBB+fil:77', rang: null, le: new Date('2026-11-14T12:00:00Z'), avis: [juste()] });
    assert.equal(versionDe(relance), 'routeur-chaineBBB');
    const m2 = miseEnService([sim, dec, relance]);
    assert.deepEqual([m2.groupes.find((g) => g.groupe === 'flux_4')!.vues, m2.autresVersions.length], [3, 0]);
    const c = comparaison([sim, { ...dec, concordance: conc('autre_reponse') }, relance]);
    assert.equal(c.total.jugees, 3);
    assert.deepEqual(c.evolution.map((e) => [e.genre, e.version, e.vues]), [['decision', 'routeur-chaineBBB', 2], ['simulation', 'routeur-ombreAAA', 1]]);
  });
  it('l\'écriture externe se compte à part de son flux', () => {
    const m = miseEnService([ligne({ route: 'flux_1_A2', flux: 'flux_1', codeMessage: null, actions: ['F1'] })]);
    assert.equal(m.groupes.find((g) => g.groupe === GROUPE_ECRITURE_EXTERNE)!.vues, 1);
    assert.equal(m.groupes.find((g) => g.groupe === 'flux_1')!.vues, 0);
  });
});

describe('comparaison et rapport', () => {
  const ls = [
    ligne({ concordance: conc('concordant'), avis: [juste()] }), ligne({ concordance: conc('concordant') }),
    ligne({ concordance: conc('autre_reponse'), codeMessage: 'T7', regle: 'R9' }), ligne({ concordance: conc('autre_reponse'), codeMessage: 'T7', regle: 'R9' }),
    ligne({ concordance: conc('ticket_manquant'), codeMessage: 'T10' }), ligne({ concordance: conc('non_comparable') }), ligne(),
    ligne({ version: 'v1', concordance: conc('autre_reponse'), le: new Date('2026-11-01T10:00:00Z') }),
  ];
  it('taux de concordance sur les comparables (non comparables et lignes non jugées hors dénominateur) ; justesse selon les avis', () => {
    const c = comparaison(ls);
    assert.deepEqual([c.total.lignes, c.total.comparables, c.total.concordants], [6, 5, 2]);
    assert.equal(c.total.tauxConcordance, 0.4);
    assert.equal(c.total.tauxJustesse, 1);
    assert.deepEqual([c.total.parEcart.autre_reponse, c.total.parEcart.ticket_manquant, c.total.parEcart.non_comparable], [2, 1, 1]);
    assert.equal(c.parType.find((t) => t.cle === 'T7')!.tauxConcordance, 0);
  });
  it('écarts fréquents : triés par nombre, sans concordant ni non comparable, bornés', () => {
    const c = comparaison(ls);
    const { cas, ...f0 } = c.frequents[0]!;
    assert.deepEqual(f0, { ecart: 'autre_reponse', type: 'T7', regle: 'R9', n: 2 });
    assert.deepEqual(cas.map((x) => x.cible.genre), ['simulation', 'simulation'], 'chaque écart fréquent garde ses cas (lien vers la demande)');
    assert.ok(cas.every((x) => typeof x.dossierId === 'number'));
    assert.ok(c.frequents.every((f) => f.ecart !== 'concordant' && f.ecart !== 'non_comparable'));
    const beaucoup = Array.from({ length: 30 }, (_, i) => ligne({ concordance: conc('autre_reponse'), regle: `R${i}` }));
    assert.equal(comparaison(beaucoup).frequents.length, ECARTS_FREQUENTS_MAX);
  });
  it('évolution : une ligne par version, jamais mélangées', () => {
    const c = comparaison(ls);
    assert.deepEqual(c.evolution.map((e) => [e.genre, e.version, e.vues, e.comparables, e.concordants]), [['simulation', 'v1', 1, 1, 0], ['simulation', 'v2', 7, 5, 2]]);
  });
  it('rapport : en codes, sans la note d\'un avis ; seuils, borne, À corriger avec la demande', () => {
    const r = rapportComparatif([...ls, ligne({ dossierId: 77, avis: [corriger('laisser')], regle: 'R<x>' })], new Date('2026-11-15T10:00:00Z'));
    assert.doesNotMatch(r, /NOTE SECRETE/);
    assert.match(r, /Concordance selon le juge, à confirmer par Brow\.X/);
    assert.match(r, /- simulation \d+, demande 77, flux_4 T6, règle R\?x\?, rang 1, attendu laisser/);
    assert.match(r, /\| flux_4 \| tous \| 8 \| 2 \| 1 \| 1 \| 50\.0 % \| 100 \| 92 \| 98 \| non affichée \|/);
    assert.match(r, /\| flux_1_A2 \(écriture externe\) \| tous \| 0 \| 0 \| 0 \| 0 \| non estimable \| 300 \| 300 \| 300 \| non affichée \|/);
    assert.match(r, /### Évolution par version du routeur/);
  });
  it('rapport : les règles réelles du routeur restent lisibles (§, virgule, parenthèses)', () => {
    const r = rapportComparatif([ligne({ avis: [corriger('T11')], regle: '§3.1 ligne C, F1 puis T2', concordance: conc('ticket_en_trop') }), ligne({ avis: [corriger('T9')], regle: '§4 (point 4), §5.3 T9' })], new Date('2026-11-15T10:00:00Z'));
    assert.match(r, /règle §3\.1 ligne C, F1 puis T2/);
    assert.match(r, /règle §4 \(point 4\), §5\.3 T9/);
    assert.doesNotMatch(r, /NOTE SECRETE/);
  });
});

describe('fiabilité du juge v2 (H12 e, lot J1f)', () => {
  const v2 = (gravite: string, versionJuge = 'jv2', le = '2026-11-20T10:00:00Z') => ({ ...conc('concordant'), versionJuge, gravite: gravite as never, causeGravite: 'meme_code' as never, jugeLe: new Date(le) });
  const couples = (k: number, gravite: string, avis: 'juste' | 'corriger') => Array.from({ length: k }, () => ligne({ concordance: v2(gravite), avis: [avis === 'juste' ? juste() : corriger('T1')] }));

  it('versionJugeCourante : la v2 au jugement le plus récent ; les lignes v1 ignorées ; null sans v2', () => {
    assert.equal(versionJugeCourante([ligne({ concordance: conc('concordant') })]), null);
    assert.equal(versionJugeCourante([ligne({ concordance: v2('meme_issue', 'a', '2026-11-19T10:00:00Z') }), ligne({ concordance: v2('meme_issue', 'b', '2026-11-20T10:00:00Z') }),
      ligne({ concordance: { ...conc('concordant'), versionJuge: 'v1-plus-recente', jugeLe: new Date('2026-11-21T10:00:00Z') } })]), 'b');
  });
  it('versionJugeCourante : égalité exacte de juge_le départagée par l\'identifiant de la concordance (le plus grand), jamais par l\'ordre des lignes', () => {
    const egal = (versionJuge: string, id: number) => ({ ...v2('meme_issue', versionJuge, '2026-11-20T10:00:00Z'), id });
    // La concordance d'id 7 est lue en premier, celle d'id 9 en dernier, puis l'ordre inverse : même réponse.
    assert.equal(versionJugeCourante([ligne({ concordance: egal('a', 9) }), ligne({ concordance: egal('b', 7) })]), 'a');
    assert.equal(versionJugeCourante([ligne({ concordance: egal('b', 7) }), ligne({ concordance: egal('a', 9) })]), 'a');
    // Un jugement plus récent l'emporte toujours, quel que soit l'identifiant.
    assert.equal(versionJugeCourante([ligne({ concordance: { ...v2('meme_issue', 'recent', '2026-11-20T10:00:01Z'), id: 1 } }), ligne({ concordance: egal('a', 9) })]), 'recent');
  });
  it('couples : laisse, non comparable, bénigne, sans avis et autre version exclus ; accord, faux juste, faux grave comptés', () => {
    const lignes = [
      ...couples(1, 'meme_issue', 'juste'), ...couples(1, 'issue_compatible', 'corriger'), ...couples(1, 'divergence_grave', 'corriger'), ...couples(1, 'divergence_grave', 'juste'),
      ...couples(1, 'laisse', 'juste'), ...couples(1, 'non_comparable', 'juste'), ...couples(1, 'divergence_benigne', 'juste'),
      ligne({ concordance: v2('meme_issue') }), ligne({ concordance: v2('meme_issue', 'autre', '2026-11-01T10:00:00Z'), avis: [corriger('T1')] }),
    ];
    assert.deepEqual(fiabiliteJuge(lignes), { version: 'jv2', couples: 4, accords: 2, accord: 0.5, fauxJustes: 1, fauxGraves: 1, utilisable: false, manque: 'couples' });
  });
  it('seuils : 50 couples, 90 % d\'accord, aucun faux juste', () => {
    assert.deepEqual([FIABILITE_COUPLES_MIN, FIABILITE_ACCORD_MIN], [50, 0.9]);
    assert.equal(fiabiliteJuge(couples(49, 'meme_issue', 'juste')).manque, 'couples');
    assert.deepEqual(fiabiliteJuge(couples(50, 'meme_issue', 'juste')).utilisable, true);
    assert.equal(fiabiliteJuge([...couples(45, 'meme_issue', 'juste'), ...couples(5, 'divergence_grave', 'corriger')]).utilisable, true, 'graves confirmées : accord');
    assert.equal(fiabiliteJuge([...couples(44, 'meme_issue', 'juste'), ...couples(6, 'divergence_grave', 'juste')]).manque, 'accord');
    assert.equal(fiabiliteJuge([...couples(55, 'meme_issue', 'juste'), ...couples(1, 'meme_issue', 'corriger')]).manque, 'faux_juste');
    assert.deepEqual(fiabiliteJuge([]), { version: null, couples: 0, accords: 0, accord: null, fauxJustes: 0, fauxGraves: 0, utilisable: false, manque: 'couples' });
  });
});


// Mesure de la mise en service et des écarts (store/mesure-simulations.ts) : module pur, lignes synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FLUX } from './db.ts';
import {
  ECARTS_FREQUENTS_MAX, GROUPES_ATTENDUS, GROUPE_ECRITURE_EXTERNE, SEUIL_ECRITURE_EXTERNE, SEUIL_FLUX, borne3n, comparaison, groupeDe, miseEnService, rapportComparatif,
  typeDeReponse, verdictDeCible, versionCourante,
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
    assert.equal(m.version, null);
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
  it('versions séparées : le compte ne porte que sur la version courante, les autres sont listées', () => {
    const ancienne = new Date('2026-11-01T10:00:00Z');
    const ls = [...Array.from({ length: 50 }, () => ligne({ version: 'v1', le: ancienne, avis: [juste()] })), ...Array.from({ length: 3 }, () => ligne({ version: 'v2' }))];
    assert.equal(versionCourante(ls), 'v2');
    const m = miseEnService(ls);
    assert.equal(m.groupes.find((g) => g.groupe === 'flux_4')!.vues, 3);
    assert.deepEqual(m.autresVersions, [{ version: 'v1', vues: 50, jugees: 50, justes: 50, aCorriger: 0 }]);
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
    assert.deepEqual(c.frequents[0], { ecart: 'autre_reponse', type: 'T7', regle: 'R9', n: 2 });
    assert.ok(c.frequents.every((f) => f.ecart !== 'concordant' && f.ecart !== 'non_comparable'));
    const beaucoup = Array.from({ length: 30 }, (_, i) => ligne({ concordance: conc('autre_reponse'), regle: `R${i}` }));
    assert.equal(comparaison(beaucoup).frequents.length, ECARTS_FREQUENTS_MAX);
  });
  it('évolution : une ligne par version, jamais mélangées', () => {
    const c = comparaison(ls);
    assert.deepEqual(c.evolution.map((e) => [e.version, e.vues, e.comparables, e.concordants]), [['v1', 1, 1, 0], ['v2', 7, 5, 2]]);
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
});

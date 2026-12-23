// Règles pures des litiges Futurlog (LITIGES-FUTURLOG-1222) : transitions fermées, propositions (dérivées, jamais écrites) et totaux.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deriverPropositions, ETATS_LITIGE, totauxLitiges, transitionPermise } from './litiges.ts';
import type { CoutLu, EtatLitige, ReclamationLue } from './litiges.ts';

const le = (j: number) => new Date(Date.UTC(2026, 11, j));
const rec = (commande: string, code: string | null, extra: Partial<ReclamationLue> = {}): ReclamationLue => ({ commande, code, ticket: '100', dossierId: 1, le: le(1), ...extra });
const cout = (commande: string, centimes: number | null = 1000, genre: CoutLu['genre'] = 'remboursement'): CoutLu => ({ commande, genre, centimes, dossierId: 2 });
const derive = (reclamations: ReclamationLue[], couts: CoutLu[], litigees: string[] = []) => deriverPropositions({ reclamations, couts, litigees: new Set(litigees) });

describe('transitions', () => {
  it('la liste complète des passages permis, tout le reste refusé', () => {
    const permis: [EtatLitige, EtatLitige][] = [
      ['a_reclamer', 'reclame'], ['a_reclamer', 'sans_suite'], ['reclame', 'accepte'], ['reclame', 'refuse'], ['reclame', 'regle'], ['reclame', 'sans_suite'],
      ['accepte', 'regle'], ['accepte', 'sans_suite'], ['refuse', 'reclame'], ['refuse', 'sans_suite'],
    ];
    for (const de of ETATS_LITIGE) for (const vers of ETATS_LITIGE) {
      assert.equal(transitionPermise(de, vers), permis.some(([a, b]) => a === de && b === vers), `${de} → ${vers}`);
    }
  });
});

describe('propositions', () => {
  it('une réclamation ET un coût ; la cause vient du code : F1 colis perdu, F2 erreur de préparation, F3 livré non reçu, rien : autre', () => {
    const r = derive([rec('#1001', 'F1'), rec('#1002', 'F2'), rec('#1003', 'F3'), rec('#1004', null), rec('#1005', 'F1')], ['#1001', '#1002', '#1003', '#1004', '#1006'].map((c) => cout(c)));
    assert.deepEqual(Object.fromEntries(r.map((p) => [p.commande, p.cause])), { '#1001': 'colis_perdu', '#1002': 'erreur_preparation', '#1003': 'livre_non_recu', '#1004': 'autre' });
  });
  it('deux réclamations du même instant : le n° le plus grand l\'emporte, quel que soit l\'ordre rendu par la base', () => {
    const [x, y] = [rec('#1001', 'F1', { ticket: '99' }), rec('#1001', 'F3', { ticket: '100' })];
    for (const ordre of [[x, y], [y, x]]) assert.deepEqual(derive(ordre, [cout('#1001')]).map((p) => [p.cause, p.ticket]), [['livre_non_recu', '100']]);
  });
  it('annulation, adresse et retour (F6, F7, F9) ne sont pas des réclamations', () => {
    assert.deepEqual(derive([rec('#1001', 'F6'), rec('#1002', 'F7'), rec('#1003', 'F9')], ['#1001', '#1002', '#1003'].map((c) => cout(c))), []);
  });
  it('un litige déjà noté, quelle que soit sa cause : plus proposée', () => {
    assert.deepEqual(derive([rec('#1001', 'F1')], [cout('#1001')], ['#1001']), []);
  });
  it('montant : la somme des remboursements ; inconnu en partie, nul ou renvoi seul : aucun montant', () => {
    const r = derive(['#1001', '#1002', '#1003', '#1004'].map((c) => rec(c, 'F1')), [
      cout('#1001', 1000), cout('#1001', 250), cout('#1001', null, 'renvoi'), cout('#1002', 1000), cout('#1002', null), cout('#1003', 0), cout('#1004', null, 'renvoi'),
    ]);
    assert.deepEqual(Object.fromEntries(r.map((p) => [p.commande, p.montantCentimes])), { '#1001': 1250, '#1002': null, '#1003': null, '#1004': null });
    assert.deepEqual(r.find((p) => p.commande === '#1001'), { commande: '#1001', cause: 'colis_perdu', montantCentimes: 1250, ticket: '100', dossierId: 1, rembourse: true, renvoye: true, le: le(1) });
  });
  it('plusieurs réclamations : la cause de la plus récente qui en dit une, son n° de ticket ; la plus récente en tête', () => {
    const r = derive([rec('#1001', 'F1', { ticket: '11', le: le(1) }), rec('#1001', 'F3', { ticket: '12', le: le(5) }), rec('#1001', null, { ticket: '13', le: le(9) }), rec('#1002', 'F1', { le: le(3) })], [cout('#1001'), cout('#1002')]);
    assert.deepEqual(r.map((p) => [p.commande, p.cause, p.ticket]), [['#1001', 'livre_non_recu', '12'], ['#1002', 'colis_perdu', '100']]);
  });
  it('n° de ticket illisible : pas de n° ; dossier pris sur le coût quand le ticket n’en a pas', () => {
    const [p] = derive([rec('#1001', 'F1', { ticket: 'abc', dossierId: null })], [cout('#1001')]);
    assert.deepEqual([p!.ticket, p!.dossierId], [null, 2]);
  });
});

describe('totaux', () => {
  it('à réclamer, en attente (réclamé et accepté), réglé au montant reçu ; refusé et sans suite ne comptent pas ; sans montant compté à part', () => {
    const l = (etat: EtatLitige, montantCentimes: number | null, montantRegleCentimes: number | null = null) => ({ etat, montantCentimes, montantRegleCentimes });
    assert.deepEqual(totauxLitiges([l('a_reclamer', 100), l('a_reclamer', null), l('reclame', 200), l('accepte', 300), l('regle', 999, 400), l('refuse', 5000), l('sans_suite', null)]),
      { nombre: 7, aReclamerCentimes: 100, reclameCentimes: 500, regleCentimes: 400, sansMontant: 1 });
  });
});

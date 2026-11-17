// Rejeu chaîné (lot 3, tranche 1), fonctions pures de jobs/entree.ts : ce que le service aurait laissé après un rang (EtatSimule), sa lecture en base, et le fait
// modifiable non daté. Le chaînage de bout en bout (executerOmbre, vrai executerPassage) est dans jobs/ombre-humain.test.ts, la lecture « non mesurable »
// dans application/lib/simule.spec.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ETAT_SIMULE_VIDE, FAITS_PERIMES_MS, envoiSimule, etatApresRang, etatSimuleLu, etatStockeDeSimule, faitsModifiablesLus, faitsNonDates,
} from './entree.ts';
import type { EtatSimule } from './entree.ts';
import type { CommandeLue } from '../core/route/types.ts';

const LE = new Date('2026-11-10T07:00:00Z');
const envoie = { routeAujourdhui: 'modele_brow_x' as const, codeMessage: 'T6' as const, actions: [] };

describe('etatApresRang : ce que le service aurait laissé après un rang', () => {
  it('un modèle envoyé aujourd\'hui : code, un message sortant de plus, instant du message', () => {
    assert.deepEqual(etatApresRang(null, envoie, LE), { modeleDejaEnvoye: 'T6', messagesSortants: 1, envois: [{ code: 'T6', le: LE.toISOString() }], ticketF1: null });
  });
  it('route prévue mais pas ouverte aujourd\'hui (routeAujourdhui = exception) : rien envoyé, état inchangé', () => {
    const avant: EtatSimule = { ...ETAT_SIMULE_VIDE, modeleDejaEnvoye: 'T9', messagesSortants: 1, envois: [{ code: 'T9', le: LE.toISOString() }] };
    assert.deepEqual(etatApresRang(avant, { routeAujourdhui: 'exception', codeMessage: 'T6', actions: [] }, LE), avant);
    assert.equal(envoiSimule({ routeAujourdhui: 'exception', codeMessage: 'T6' }), false);
    assert.equal(envoiSimule({ routeAujourdhui: 'aucune_action', codeMessage: 'T6' }), false);
    assert.equal(envoiSimule({ routeAujourdhui: 'modele_brow_x', codeMessage: null }), false, 'une route sans modèle n\'envoie rien');
  });
  it('les envois s\'ajoutent, le dernier code fait l\'attente ; une réclamation F1 donne le ticket supposé, qu\'un rang sans F1 ne retire pas', () => {
    const r1 = etatApresRang(null, { routeAujourdhui: 'modele_brow_x', codeMessage: 'T9', actions: [] }, LE);
    const r2 = etatApresRang(r1, { routeAujourdhui: 'flux_1_C', codeMessage: 'T11', actions: ['F1'] }, new Date(LE.getTime() + 3_600_000));
    assert.deepEqual([r2.modeleDejaEnvoye, r2.messagesSortants, r2.envois.map((e) => e.code), r2.ticketF1], ['T11', 2, ['T9', 'T11'], 'confirme']);
    assert.equal(etatApresRang(r2, { routeAujourdhui: 'exception', codeMessage: null, actions: [] }, LE).ticketF1, 'confirme');
  });
  it('les envois gardés sont bornés (20), jamais une liste qui grossit sans fin', () => {
    let e: EtatSimule = ETAT_SIMULE_VIDE;
    for (let i = 0; i < 30; i += 1) e = etatApresRang(e, envoie, LE);
    assert.equal(e.envois.length, 20);
    assert.equal(e.messagesSortants, 30);
  });
});

describe('etatSimuleLu : une forme inattendue n\'est jamais devinée', () => {
  const bon: EtatSimule = { modeleDejaEnvoye: 'T6', messagesSortants: 1, envois: [{ code: 'T6', le: LE.toISOString() }], ticketF1: null };
  it('lit un état valide, aussi en chaîne JSON', () => {
    assert.deepEqual(etatSimuleLu(bon), bon);
    assert.deepEqual(etatSimuleLu(JSON.stringify(bon)), bon);
    assert.deepEqual(etatSimuleLu(ETAT_SIMULE_VIDE), ETAT_SIMULE_VIDE);
  });
  it('null, JSON illisible, champ manquant ou de mauvais type, code hors T1 à T99, instant illisible : null', () => {
    for (const mauvais of [null, undefined, 'x', 3, [], {}, { ...bon, messagesSortants: -1 }, { ...bon, messagesSortants: 1.5 }, { ...bon, modeleDejaEnvoye: 'F1' }, { ...bon, ticketF1: 'ouvert' },
      { ...bon, envois: [{ code: 'T6', le: 'hier' }] }, { ...bon, envois: [{ code: 'x', le: LE.toISOString() }] }, { ...bon, envois: 'T6' }]) {
      assert.equal(etatSimuleLu(mauvais), null, JSON.stringify(mauvais));
    }
  });
});

describe('etatStockeDeSimule : l\'état tient la place des envois lus en base', () => {
  it('dernier envoi, ticket F1 ouvert, historique daté depuis le calcul', () => {
    const e = etatApresRang(null, { routeAujourdhui: 'flux_1_C', codeMessage: 'T11', actions: ['F1'] }, LE);
    const s = etatStockeDeSimule(e, new Date(LE.getTime() + 2 * 86_400_000));
    assert.deepEqual([s.modeleDejaEnvoye, s.ticketF1, s.ticketF1Ouvert, s.envoiTente], ['T11', 'confirme', true, false]);
    assert.deepEqual(s.historiqueEnvois, [{ modele: 'T11', ilYaJours: 2 }]);
    const vide = etatStockeDeSimule(ETAT_SIMULE_VIDE, LE);
    assert.deepEqual([vide.modeleDejaEnvoye, vide.ticketF1, vide.ticketF1Ouvert, vide.historiqueEnvois], [null, null, false, []]);
  });
});

describe('fait modifiable non daté', () => {
  const cmd = { numero: '#15400' } as unknown as CommandeLue;
  it('faitsModifiablesLus : une commande lue ou une autre commande du client ; rien de lu : faux', () => {
    assert.equal(faitsModifiablesLus({ commandes: { '#15400': cmd }, autresCommandes: [] }), true);
    assert.equal(faitsModifiablesLus({ commandes: {}, autresCommandes: [{} as never] }), true);
    assert.equal(faitsModifiablesLus({ commandes: {}, autresCommandes: [] }), false);
    // Revue : une lecture Shopify aboutie mais vide est un fait lu (T20, T22, T6 décident sur l'absence de commande dans une fenêtre qui part de l'instant du calcul).
    assert.equal(faitsModifiablesLus({ commandes: {}, autresCommandes: [], historiqueLu: true }), true);
    assert.equal(faitsModifiablesLus({ commandes: {}, autresCommandes: [], historiqueLu: false }), false);
  });
  it('frontière : plus d\'un jour entre le message et le calcul seulement (exactement un jour : daté)', () => {
    const calcul = new Date('2026-11-12T07:00:00Z');
    assert.equal(faitsNonDates(true, new Date(calcul.getTime() - FAITS_PERIMES_MS), calcul), false);
    assert.equal(faitsNonDates(true, new Date(calcul.getTime() - FAITS_PERIMES_MS - 1), calcul), true);
    assert.equal(faitsNonDates(true, new Date(calcul.getTime() - 3_600_000), calcul), false);
  });
  it('aucun fait lu : jamais non daté ; un message sans date avec un fait lu : non daté', () => {
    const calcul = new Date('2026-11-20T07:00:00Z');
    assert.equal(faitsNonDates(false, new Date('2026-11-01T00:00:00Z'), calcul), false);
    assert.equal(faitsNonDates(true, null, calcul), true);
  });
});

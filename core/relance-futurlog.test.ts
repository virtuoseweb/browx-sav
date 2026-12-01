// Relance des réclamations Futurlog (décision de Brow.X du 2026-11-30, qui remplace H10 c) : règle pure, sans base ni réseau.
// Mutants visés : délai à 0, garde « source illisible » retirée, réponse ignorée, samedi oublié, plafond retiré, piste simulée mêlée à la réelle.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CODES_RELANCES, DELAI_RELANCE_FUTURLOG_DEFAUT, RELANCE_FUTURLOG_MAX_DEFAUT, delaiRelanceFuturlogDeValeur, joursCalendairesParis, prochaineRelanceLe,
  reglagesRelanceDeValeurs, relanceDue, relanceFuturlogMaxDeValeur,
} from './relance-futurlog.ts';
import type { FaitsRelance, LigneRelance, ReglagesRelance } from './relance-futurlog.ts';

// Lundi 30 novembre 2026, 11 h à Paris (créneau du matin).
const CREE = new Date('2026-11-30T10:00:00Z');
// Jours après la création ; les samedis sont 5, 12, 19, 26, 33, 40, 47 (aucune relance ces jours-là).
const jourA = (j: number, heureUtc = 10): Date => new Date(Date.UTC(2026, 10, 30 + j, heureUtc));
const R: ReglagesRelance = { active: true, delaiJours: 4, max: 10 };
const faits = (o: Partial<FaitsRelance> = {}): FaitsRelance => ({
  code: 'F1', statut: 'cree', ticketFuturlog: '123456', creeLe: CREE, relances: [], reponseLe: null, reglee: false, dossierClos: false, gele: false, sourceLisible: true, ...o,
});
const ligne = (rang: number, le: Date, statut: LigneRelance['statut'] = 'envoyee'): LigneRelance => ({ rang, statut, le });

describe('relance Futurlog : cadence de 4 jours calendaires (Brow.X, 2026-11-30)', () => {
  it('défauts : 4 jours, 10 relances, ouverte ; une valeur illisible coupe (jamais le défaut supposé)', () => {
    assert.equal(DELAI_RELANCE_FUTURLOG_DEFAUT, 4);
    assert.equal(RELANCE_FUTURLOG_MAX_DEFAUT, 10);
    assert.deepEqual(reglagesRelanceDeValeurs(() => null), { active: true, delaiJours: 4, max: 10 });
    assert.equal(reglagesRelanceDeValeurs((k) => (k === 'delai_relance_futurlog_jours' ? '0' : null)).active, false);
    assert.equal(reglagesRelanceDeValeurs((k) => (k === 'relance_futurlog_active' ? 'peut-etre' : null)).active, false);
    assert.equal(reglagesRelanceDeValeurs((k) => (k === 'relance_futurlog_active' ? 'non' : null)).active, false);
    assert.throws(() => delaiRelanceFuturlogDeValeur('31'));
    assert.throws(() => delaiRelanceFuturlogDeValeur('0'));
    assert.equal(delaiRelanceFuturlogDeValeur('30'), 30);
    assert.throws(() => relanceFuturlogMaxDeValeur('04'));
    assert.equal(relanceFuturlogMaxDeValeur('1'), 1);
  });
  it('3 jours : rien (trop tôt) ; 4 jours : une relance de rang 1, modèle F8 pour F1', () => {
    const trois = relanceDue(faits(), R, 'reelle', jourA(3));
    assert.equal(trois.relancer, false);
    assert.equal(!trois.relancer && trois.motif, 'trop_tot');
    const quatre = relanceDue(faits(), R, 'reelle', jourA(4));
    assert.equal(quatre.relancer, true);
    assert.equal(quatre.rang, 1);
    assert.equal(CODES_RELANCES.F1, 'F8');
    assert.deepEqual(CODES_RELANCES, { F1: 'F8', F2: 'F4', F3: 'F5' });
  });
  it('jours calendaires de Paris : l’heure du créneau ne décale pas (lundi 11 h → vendredi 0 h 30 compte 4 jours)', () => {
    assert.equal(joursCalendairesParis(CREE, new Date('2026-12-03T23:30:00Z')), 4); // vendredi 0 h 30 à Paris
    assert.equal(joursCalendairesParis(CREE, new Date('2026-12-03T22:30:00Z')), 3); // jeudi 23 h 30 à Paris
    assert.equal(relanceDue(faits({ creeLe: new Date('2026-11-30T18:30:00Z') }), R, 'reelle', jourA(4)).relancer, true, 'créé lundi 19 h 30, relancé vendredi 11 h');
  });
  it('8 jours : deuxième relance (rang 2) quatre jours après la première ; à 7 jours, rien', () => {
    const f = faits({ relances: [ligne(1, jourA(4))] });
    assert.equal(relanceDue(f, R, 'reelle', jourA(7)).relancer, false);
    const v = relanceDue(f, R, 'reelle', jourA(8));
    assert.equal(v.relancer, true);
    assert.equal(v.rang, 2);
  });
  it('réponse de Futurlog lue depuis le dernier envoi : aucune relance, compteur remis à zéro', () => {
    const f = faits({ relances: [ligne(1, jourA(4)), ligne(2, jourA(8))], reponseLe: jourA(9) });
    const v = relanceDue(f, R, 'reelle', jourA(13));
    assert.equal(!v.relancer && v.motif, 'repondu');
    assert.equal(v.relancesDepuisReponse, 0);
    // Réponse antérieure au dernier envoi : elle ne bloque plus, mais le plafond ne compte que les relances d'après elle.
    const apres = relanceDue(faits({ relances: [ligne(1, jourA(4)), ligne(2, jourA(8))], reponseLe: jourA(5) }), { ...R, max: 2 }, 'reelle', jourA(13));
    assert.equal(apres.relancer, true, 'une seule relance depuis la réponse du 5 : plafond de 2 pas atteint');
    assert.equal(apres.relancesDepuisReponse, 1);
  });
  it('source « Futurlog a répondu » illisible : aucune relance, motif compté', () => {
    const v = relanceDue(faits({ sourceLisible: false }), R, 'reelle', jourA(4));
    assert.equal(!v.relancer && v.motif, 'source_illisible');
  });
  it('fil repris par l’équipe, conversation gelée : aucune relance ; dossier clos, réclamation réglée : aucune', () => {
    assert.equal((relanceDue(faits({ gele: true }), R, 'reelle', jourA(4)) as { motif?: string }).motif, 'gele');
    assert.equal((relanceDue(faits({ dossierClos: true }), R, 'reelle', jourA(4)) as { motif?: string }).motif, 'dossier_clos');
    assert.equal((relanceDue(faits({ reglee: true }), R, 'reelle', jourA(4)) as { motif?: string }).motif, 'reglee');
  });
  it('relance d’issue inconnue (ambigu, prevu) ou refusée : jamais rejouée', () => {
    for (const [statut, motif] of [['ambigu', 'relance_ambigue'], ['prevu', 'relance_ambigue'], ['echec', 'relance_refusee']] as const) {
      const v = relanceDue(faits({ relances: [ligne(1, jourA(4), statut)] }), R, 'reelle', jourA(30));
      assert.equal(!v.relancer && v.motif, motif, statut);
    }
  });
  it('plafond atteint : plus de relance (motif plafond, l’exécuteur prévient l’équipe)', () => {
    const dix = Array.from({ length: 10 }, (_, i) => ligne(i + 1, jourA(4 * (i + 1))));
    const v = relanceDue(faits({ relances: dix }), R, 'reelle', jourA(48));
    assert.equal(!v.relancer && v.motif, 'plafond');
    assert.equal(v.rang, 11);
    assert.equal(relanceDue(faits({ relances: dix.slice(0, 9) }), R, 'reelle', jourA(41)).relancer, true);
  });
  it('coupée : rien ; ticket hors champ (F6, statut autre, sans n°) : rien', () => {
    assert.equal((relanceDue(faits(), { ...R, active: false }, 'reelle', jourA(4)) as { motif?: string }).motif, 'coupee');
    for (const o of [{ code: 'F6' }, { code: 'F7' }, { statut: 'ambigu' }, { ticketFuturlog: null }]) {
      assert.equal((relanceDue(faits(o), R, 'reelle', jourA(4)) as { motif?: string }).motif, 'ticket_hors_champ', JSON.stringify(o));
    }
  });
  it('samedi : aucune relance ; le dimanche soir (19 h 30) relance', () => {
    const mardi = faits({ creeLe: new Date('2026-12-01T10:00:00Z') });
    const samedi = relanceDue(mardi, R, 'reelle', new Date('2026-12-05T10:00:00Z'));
    assert.equal(!samedi.relancer && samedi.motif, 'samedi');
    assert.equal(relanceDue(mardi, R, 'reelle', new Date('2026-12-06T18:30:00Z')).relancer, true);
  });
  it('pistes : une relance simulée ne date ni ne range une relance réelle ; une réelle compte pour la simulée', () => {
    const simulee = faits({ relances: [ligne(1, jourA(4), 'simulee')] });
    const reelle = relanceDue(simulee, R, 'reelle', jourA(6));
    assert.equal(reelle.relancer, true, 'la simulation du 4 ne repousse pas la vraie relance');
    assert.equal(reelle.rang, 1);
    assert.equal(relanceDue(simulee, R, 'simulee', jourA(6)).relancer, false, 'piste simulée : 2 jours après sa dernière');
    assert.equal(relanceDue(simulee, R, 'simulee', jourA(8)).rang, 2);
    const vraie = faits({ relances: [ligne(1, jourA(4))] });
    assert.equal(relanceDue(vraie, R, 'simulee', jourA(6)).relancer, false, 'la vraie relance du 4 compte pour la simulée');
  });
  it('prochaine date : premier passage du jour dernier envoi + délai (vendredi 4 décembre, 11 h à Paris)', () => {
    assert.equal(prochaineRelanceLe(CREE, 4).toISOString(), '2026-12-04T10:00:00.000Z');
    // Samedi sans passage : un envoi le mardi 1er décembre donne le dimanche 6 à 19 h 30.
    assert.equal(prochaineRelanceLe(new Date('2026-12-01T10:00:00Z'), 4).toISOString(), '2026-12-06T18:30:00.000Z');
  });
});

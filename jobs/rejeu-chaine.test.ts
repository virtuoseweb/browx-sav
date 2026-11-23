// Rejeu chaîné (lot 3, tranche 1), fonctions pures de jobs/entree.ts : ce que le service aurait laissé après un rang (EtatSimule), sa lecture en base, et le fait
// modifiable non daté. Le chaînage de bout en bout (executerOmbre, vrai executerPassage) est dans jobs/ombre-humain.test.ts, la lecture « non mesurable »
// dans application/lib/simule.spec.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ETAT_SIMULE_VIDE, FAITS_PERIMES_MS, reclamationsDeSimule, envoiSimule, etatApresRang, etatSimuleLu, etatStockeDeSimule, faitsModifiablesLus, faitsNonDates,
} from './entree.ts';
import type { EtatSimule } from './entree.ts';
import type { CommandeLue } from '../core/route/types.ts';

const LE = new Date('2026-11-10T07:00:00Z');
const envoie = { routeAujourdhui: 'modele_brow_x' as const, codeMessage: 'T6' as const, actions: [] };

describe('etatApresRang : ce que le service aurait laissé après un rang', () => {
  it('un modèle envoyé aujourd\'hui : code, un message sortant de plus, instant du message', () => {
    // Lot L1 (D-C3) : T6 demande le n° de commande, la conversation attend la cliente (échéance au 4e jour ouvré, 11 novembre férié).
    const attente = { etape: 'attente_numero', attenteDe: 'cliente', modeleAttendu: 'T6', demandeLe: LE.toISOString(), echeanceLe: '2026-11-17T07:00:00.000Z', relances: 0, gelee: false, reclamationDepuis: null } as const;
    assert.deepEqual(etatApresRang(null, envoie, LE), { conversation: attente, modeleDejaEnvoye: 'T6', messagesSortants: 1, envois: [{ code: 'T6', le: LE.toISOString() }], ticketF1: null });
  });
  it('tranche 3c : la conversation simulée suit les rangs (question T9 : attente de la cliente et échéance ; réponse au rang suivant : l\'équipe ; F1 : Futurlog sans échéance)', () => {
    const r1 = etatApresRang(null, { routeAujourdhui: 'modele_brow_x', codeMessage: 'T9', actions: [] }, LE);
    assert.deepEqual([r1.conversation?.attenteDe, r1.conversation?.modeleAttendu, r1.conversation?.echeanceLe], ['cliente', 'T9', '2026-11-17T07:00:00.000Z'], '11 novembre férié');
    const r2 = etatApresRang(r1, { routeAujourdhui: 'exception', codeMessage: null, actions: [] }, LE);
    assert.deepEqual([r2.conversation?.attenteDe, r2.conversation?.echeanceLe], ['equipe', null]);
    const r3 = etatApresRang(r2, { routeAujourdhui: 'flux_1_C', codeMessage: 'T11', actions: ['F1'] }, LE);
    assert.deepEqual([r3.conversation?.attenteDe, r3.conversation?.echeanceLe], ['futurlog', null], 'H10 c : jamais d\'échéance vers Futurlog');
    assert.deepEqual(etatSimuleLu(JSON.parse(JSON.stringify(r3))), r3, 'relue en base, identique');
  });
  it('RELANCE-SIMULEE : une échéance tombée avant le rang suivant est jouée (relance unique si validée, puis l\'équipe reprend) ; avant l\'échéance : rien', () => {
    const r1 = etatApresRang(null, { routeAujourdhui: 'modele_brow_x', codeMessage: 'T4', actions: [] }, LE);
    assert.equal(r1.conversation?.attenteDe, 'cliente');
    const tard = new Date(LE.getTime() + 60 * 86_400_000);
    const valide = { relanceValidee: () => true, garde: true };
    const r2 = etatApresRang(r1, { routeAujourdhui: 'exception', codeMessage: null, actions: [] }, tard, valide);
    assert.deepEqual([r2.conversation?.relances, r2.conversation?.attenteDe, r2.conversation?.echeanceLe], [1, 'equipe', null], 'une relance, jamais deux, puis l\'équipe');
    const sansPorte = etatApresRang(r1, { routeAujourdhui: 'exception', codeMessage: null, actions: [] }, tard);
    assert.deepEqual([sansPorte.conversation?.relances, sansPorte.conversation?.attenteDe], [0, 'equipe'], 'porte H8 fermée par défaut : aucune relance');
    const tot = etatApresRang(r1, { routeAujourdhui: 'exception', codeMessage: null, actions: [] }, new Date(LE.getTime() + 86_400_000), valide);
    assert.deepEqual([tot.conversation?.relances, tot.conversation?.attenteDe], [0, 'equipe'], 'réponse avant l\'échéance : aucune relance');
    assert.deepEqual(etatSimuleLu(JSON.parse(JSON.stringify(r2))), r2);
  });
  it('RELANCE-SIMULEE-DELAI : la chaîne lit les délais réglés (échéance de la question, puis délai de clôture après la relance) ; absents : défaut du registre', () => {
    const regles = { relance: 2, cloture: 30, fin: 'clore' as const };
    const r1 = etatApresRang(null, { routeAujourdhui: 'modele_brow_x', codeMessage: 'T9', actions: [] }, LE, { relanceValidee: () => false, garde: true, delais: regles });
    assert.equal(r1.conversation?.echeanceLe, '2026-11-13T07:00:00.000Z', 'deux jours ouvrés (11 novembre férié), pas quatre');
    const q = etatApresRang(null, { routeAujourdhui: 'modele_brow_x', codeMessage: 'T4', actions: [] }, LE);
    const tard = new Date(LE.getTime() + 35 * 86_400_000);
    const valide = { relanceValidee: () => true, garde: true };
    const defaut = etatApresRang(q, { routeAujourdhui: 'exception', codeMessage: null, actions: [] }, tard, valide);
    assert.deepEqual([defaut.conversation?.attenteDe, defaut.conversation?.demandeLe], ['equipe', '2026-11-23T07:00:00.000Z'],
      'défaut : relance au 17, fin d\'attente quatre jours ouvrés après, l\'équipe reprend avant le rang');
    const long = etatApresRang(q, { routeAujourdhui: 'exception', codeMessage: null, actions: [] }, tard, { ...valide, delais: regles });
    assert.deepEqual([long.conversation?.attenteDe, long.conversation?.demandeLe], ['equipe', tard.toISOString()],
      'clôture réglée à 30 jours ouvrés : l\'attente court encore, c\'est la réponse du rang qui la termine');
  });
  it('RESERVATION-REFUS-OMBRE : un envoi simulé que reserverEnvoi refuserait (deux questions de suite) est rapporté, l\'état reste inchangé', () => {
    const refus: string[] = [];
    const f = { relanceValidee: () => false, garde: true, refus: (m: string, code: string) => refus.push(`${m}:${code}`) };
    const r1 = etatApresRang(null, { routeAujourdhui: 'modele_brow_x', codeMessage: 'T9', actions: [] }, LE, f);
    assert.deepEqual(refus, []);
    const r2 = etatApresRang(r1, { routeAujourdhui: 'modele_brow_x', codeMessage: 'T9', actions: [] }, new Date(LE.getTime() + 3_600_000), f);
    assert.deepEqual(refus, ['deux_questions:T9'], 'la réponse passe à l\'équipe ; une seconde question est refusée');
    assert.equal(r2.conversation?.attenteDe, 'equipe');
  });
  it('revue adverse 3c : rang 1 T2 et F1, rang 2 T9 (question) : la réclamation ouverte reste dans l\'état simulé, et l\'état tient dans la table', () => {
    const r1 = etatApresRang(null, { routeAujourdhui: 'modele_brow_x', codeMessage: 'T2', actions: ['F1'] }, LE);
    assert.deepEqual([r1.conversation?.attenteDe, r1.conversation?.reclamationDepuis], ['futurlog', LE.toISOString()]);
    const r2 = etatApresRang(r1, { routeAujourdhui: 'modele_brow_x', codeMessage: 'T9', actions: [] }, new Date(LE.getTime() + 86_400_000));
    assert.equal(r2.conversation?.reclamationDepuis, LE.toISOString(), 'G13 : la réclamation ne disparaît pas sous la question');
    assert.deepEqual(etatSimuleLu(JSON.parse(JSON.stringify(r2))), r2);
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
    // Lot R1 : le compte est borné comme la contrainte et le lecteur (20) ; avant, 30 rendait l'état illisible au rang suivant (rang sauté en silence).
    assert.equal(e.messagesSortants, 20);
    assert.deepEqual(etatSimuleLu(JSON.stringify(e)), e);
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
      { ...bon, envois: [{ code: 'T6', le: 'hier' }] }, { ...bon, envois: [{ code: 'x', le: LE.toISOString() }] }, { ...bon, envois: 'T6' },
      { ...bon, conversation: { etape: 'x' } }, { ...bon, conversation: { etape: 'reclamation_ouverte', attenteDe: 'futurlog', modeleAttendu: 'F1', demandeLe: LE.toISOString(), echeanceLe: LE.toISOString(), relances: 0, gelee: false } }]) {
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

describe('reclamationsDeSimule : la réclamation F1 du rejeu vient de l\'état simulé (OMBRE-T66-RECLAMATION-ABSENTE)', () => {
  const avecF1 = etatApresRang(null, { routeAujourdhui: 'flux_1_C', codeMessage: 'T2', actions: ['F1'] }, LE);
  it('F1 simulé et un seul n° lu : une réclamation F1 ouverte, sans mail de Futurlog, T66 pas encore partie', () => {
    assert.deepEqual(reclamationsDeSimule(avecF1, ['#15400']), { '#15400': { code: 'F1', mailDepuis: false, t66Envoye: false } });
    assert.deepEqual(etatStockeDeSimule(avecF1, LE, ['#15400']).reclamations, { '#15400': { code: 'F1', mailDepuis: false, t66Envoye: false } });
  });
  it('jamais de réclamation sans F1 simulé, ni sans n° lu, ni avec plusieurs n° (on ne devine pas lequel)', () => {
    assert.deepEqual(reclamationsDeSimule(ETAT_SIMULE_VIDE, ['#15400']), {});
    assert.deepEqual(reclamationsDeSimule(null, ['#15400']), {});
    assert.deepEqual(reclamationsDeSimule(avecF1, []), {});
    assert.deepEqual(reclamationsDeSimule(avecF1, ['#15400', '#15401']), {});
    assert.deepEqual(reclamationsDeSimule(avecF1, ['#15400', '#15400']), { '#15400': { code: 'F1', mailDepuis: false, t66Envoye: false } });
  });
  it('une T66 déjà simulée : t66Envoye (jamais deux T66)', () => {
    const apres = etatApresRang(avecF1, { routeAujourdhui: 'flux_1_C', codeMessage: 'T66', actions: [] }, new Date(LE.getTime() + 3_600_000));
    assert.equal(reclamationsDeSimule(apres, ['#15400'])['#15400']!.t66Envoye, true);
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

// Lot R1 (rejeu par fil entier) : l'état porté d'un rang au suivant ne perd plus d'étape (A<n>, BASE, fusion, tickets F2 à F5, gestes) et l'enchaînement
// de l'ombre porte la route cible (le service ne paraît plus muet quand le moteur ou le recours choisit, route du jour toujours l'exception).
describe('lot R1 : état porté sans perte et projection de la route cible', () => {
  const choixMoteur = { route: 'modele_brow_x' as const, routeAujourdhui: 'exception' as const, codeMessage: 'T21' as const, actions: [] };
  it('projection : route du jour par défaut (muet), route cible pour l\'enchaînement de l\'ombre', () => {
    assert.equal(envoiSimule(choixMoteur), false);
    assert.equal(envoiSimule(choixMoteur, 'cible'), true);
    assert.equal(envoiSimule({ ...choixMoteur, route: 'exception' }, 'cible'), false, 'une exception visée n\'envoie rien');
    assert.deepEqual(etatApresRang(null, choixMoteur, LE).envois, [], 'défaut inchangé : la production lit la route du jour');
    const r = etatApresRang(null, choixMoteur, LE, undefined, { projection: 'cible' });
    assert.deepEqual([r.modeleDejaEnvoye, r.messagesSortants, r.envois.map((x) => x.code)], ['T21', 1, ['T21']]);
  });
  it('modèle appris, fusion, réponse de la base : codes gardés et relus à l\'identique (avant : état lu nul, rang suivant sauté)', () => {
    const appris = etatApresRang(null, { ...choixMoteur, codeMessage: 'A12' as never }, LE, undefined, { projection: 'cible' });
    assert.equal(appris.modeleDejaEnvoye, 'A12');
    const fusion = etatApresRang(appris, { ...choixMoteur, codeMessage: 'T21', diagnostic: { fusion: { codes: ['T21', 'T22'], intentions: ['autre_sav', 'autre_sav'] } } } as never, LE, undefined, { projection: 'cible' });
    assert.deepEqual([fusion.messagesSortants, fusion.envois.map((x) => x.code)], [2, ['A12', 'T21', 'T22']], 'une fusion : un message, deux modèles');
    const base = etatApresRang(fusion, { route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [] }, LE, undefined, { projection: 'cible', base: true });
    assert.deepEqual([base.modeleDejaEnvoye, base.messagesSortants], ['BASE', 3]);
    for (const e of [appris, fusion, base]) assert.deepEqual(etatSimuleLu(JSON.stringify(e)), e);
  });
  it('tickets F1 à F5 (commande, instant) et gestes préparés : portés au rang suivant et relus', () => {
    const r1 = etatApresRang(null, { route: 'flux_3', routeAujourdhui: 'exception', codeMessage: null, actions: ['F3'], diagnostic: { numeroRetenu: '#15400' } } as never, LE, undefined, { projection: 'cible', geste: 'renvoi' });
    assert.deepEqual([r1.tickets, r1.gestes], [[{ code: 'F3', commande: '#15400', le: LE.toISOString() }], [{ type: 'renvoi', le: LE.toISOString() }]]);
    const r2 = etatApresRang(r1, { route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: ['F1'] }, LE, undefined, { projection: 'cible' });
    assert.deepEqual(r2.tickets!.map((t) => t.code), ['F3', 'F1']);
    assert.equal(r2.ticketF1, 'confirme');
    assert.deepEqual(r2.gestes, r1.gestes);
    assert.deepEqual(etatSimuleLu(JSON.stringify(r2)), r2);
  });
  it('lecteur : une forme inattendue des champs neufs reste refusée (jamais devinée)', () => {
    const ok: EtatSimule = { modeleDejaEnvoye: 'BASE', messagesSortants: 1, envois: [{ code: 'BASE', le: LE.toISOString() }], ticketF1: null };
    for (const mauvais of [
      { ...ok, modeleDejaEnvoye: 'X1' }, { ...ok, envois: [{ code: 'Z9', le: LE.toISOString() }] },
      { ...ok, tickets: [{ code: 'F9', commande: null, le: LE.toISOString() }] }, { ...ok, tickets: [{ code: 'F2', commande: 3, le: LE.toISOString() }] },
      { ...ok, gestes: [{ type: 'remboursement', le: LE.toISOString() }] }, { ...ok, gestes: 'renvoi' },
    ]) assert.equal(etatSimuleLu(mauvais), null, JSON.stringify(mauvais));
    assert.deepEqual(etatSimuleLu(ok), ok);
  });
});

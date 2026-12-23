// Relances des réclamations Futurlog (décision de Brow.X du 2026-11-30) par l'exécuteur : jobs/actions.ts relancerFuturlog, sans base ni réseau.
// Le dépôt est un faux en mémoire qui applique la même règle (core/relance-futurlog.ts relanceDue) et la même unicité (ticket, piste, rang) que la
// base ; la base elle-même (verrou, contrainte, faits relus) est prouvée par store/relances-futurlog.test.ts. Le client Futurlog est injecté.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ErreurFuturlog } from '../connectors/futurlog.ts';
import { relanceDue } from '../core/relance-futurlog.ts';
import type { LigneRelance, ReglagesRelance } from '../core/relance-futurlog.ts';
import type { ContexteLecture, FaitsTicketRelance, ReservationRelance } from '../store/relances-futurlog.ts';
import type { ReglagesEcriture } from '../store/db.ts';
import { creerEcriture } from './actions.ts';
import type { DepotEcriture, DepotRelances, ExceptionEnvoi, OutilsEcriture, SuiviRelu } from './actions.ts';

// Lundi 30 novembre 2026, 11 h à Paris ; jourA(n) : n jours plus tard, même heure (les samedis sont 5, 12, 19).
const CREE = new Date('2026-11-30T10:00:00Z');
const jourA = (j: number, minutes = 0): Date => new Date(CREE.getTime() + j * 86_400_000 + minutes * 60_000);
const OUVERTS: ReglagesEcriture = { arret: false, envoiActif: true, modeFlux: 'envoi', disjoncteurOuvert: false };

interface Ligne { id: number; ticketId: number; rang: number; simulee: boolean; statut: LigneRelance['statut']; le: Date; passage: number }
function monde(o: { reglages?: Partial<ReglagesRelance>; ecriture?: Partial<ReglagesEcriture>; ticket?: Partial<FaitsTicketRelance>; suivi?: SuiviRelu | null } = {}) {
  const lignes: Ligne[] = [];
  const exceptions: ExceptionEnvoi[] = [];
  const appels: { ticket: string; message: string }[] = [];
  const etat = {
    reglages: { active: true, delaiJours: 4, max: 10, ...o.reglages } as ReglagesRelance,
    ecriture: { ...OUVERTS, ...o.ecriture } as ReglagesEcriture,
    ticket: {
      id: 1, code: 'F1', codeAction: 'F1', statut: 'cree', ticketFuturlog: '123456', creeLe: CREE, relances: [], reponseLe: null, reglee: false, dossierClos: false,
      gele: false, sourceLisible: true, commande: '#15400', dossierId: 10, decisionId: 20, filId: 'fil-1', demandeurHache: 'h', ...o.ticket,
    } as FaitsTicketRelance,
    maintenant: jourA(4),
    reponse: async (_t: string, _m: string): Promise<{ logId: number | null }> => ({ logId: 77 }),
    suivi: o.suivi === undefined ? { etats: [30, 30], colise: false, colis: [{ numeroSuivi: 'SUIVI0001', url: null, dateExpedition: '2026-11-20' }] } as SuiviRelu : o.suivi,
    variablesF2: { sku: 'BX-123', produit_et_quantite_recus: '1 pinceau', produit_et_quantite_commandes: '2 pinceaux' } as Record<string, string> | null,
  };
  const faits = (c: ContexteLecture): FaitsTicketRelance => ({
    ...etat.ticket,
    sourceLisible: etat.ticket.sourceLisible && c.mailsLus,
    relances: lignes.filter((l) => l.ticketId === etat.ticket.id).map((l) => ({ rang: l.rang, statut: l.statut, le: l.le })),
  });
  let seq = 0;
  const relances = (passage: number): DepotRelances => ({
    reglages: async () => ({ ...etat.reglages }),
    candidats: async () => [etat.ticket.id],
    faits: async (_id, c) => faits(c),
    async reserver(_id, d): Promise<ReservationRelance> {
      const f = faits(d);
      const v = relanceDue(f, d.reglages, d.piste, d.maintenant);
      if (!v.relancer) return { issue: 'refus', verdict: v };
      const simulee = d.piste === 'simulee';
      // Unicité (ticket, piste, rang) de la migration 0076 : ON CONFLICT DO NOTHING.
      if (lignes.some((l) => l.ticketId === f.id && l.simulee === simulee && l.rang === v.rang)) return { issue: 'pris' };
      const l: Ligne = { id: ++seq, ticketId: f.id, rang: v.rang, simulee, statut: simulee ? 'simulee' : 'prevu', le: d.maintenant, passage };
      lignes.push(l);
      return { issue: 'reservee', id: l.id, rang: l.rang, faits: f };
    },
    async issue(id, i, e) {
      const l = lignes.find((x) => x.id === id && x.statut === 'prevu');
      if (l === undefined) return;
      l.statut = i.statut;
      if (e !== undefined) exceptions.push(e);
    },
    aReconcilier: async () => lignes.filter((l) => l.statut === 'prevu' && l.passage !== passage).map((l) => ({ id: l.id, ticketId: l.ticketId, rang: l.rang, filId: 'fil-1', demandeurHache: 'h' })),
    async exceptionUnique(e) {
      if (exceptions.some((x) => x.cle === e.cle)) return false;
      exceptions.push(e);
      return true;
    },
    variablesF2: async () => etat.variablesF2,
  });
  const depot = { reglages: async (_flux: string) => ({ ...etat.ecriture }) } as unknown as DepotEcriture;
  const outils = {
    horloge: () => etat.maintenant,
    suivi: async () => etat.suivi,
    repondreTicket: async (ticket: string, message: string) => {
      appels.push({ ticket, message });
      return etat.reponse(ticket, message);
    },
  } as unknown as OutilsEcriture;
  let passages = 0;
  const passer = async (p: { mode?: 'ombre' | 'brouillon' | 'envoi'; mailsLus?: boolean; sansOutil?: boolean } = {}) => {
    const e = creerEcriture({
      depot, outils: p.sansOutil === true ? { ...outils, repondreTicket: undefined } : outils, boite: 'sav@boite.test', plafond: 50,
      passageMode: p.mode ?? 'envoi', journal: () => {}, relances: relances(++passages),
    });
    await e.relancerFuturlog!({ mailsLus: p.mailsLus ?? true, depuis: etat.maintenant });
    return e.comptes;
  };
  return { etat, lignes, exceptions, appels, passer, relances };
}

describe('relances Futurlog par l’exécuteur (décision de Brow.X du 2026-11-30)', () => {
  it('3 jours : aucun appel ; 4 jours : une relance F8 sur le n° du ticket, n° de commande et n° de suivi relus, ligne `envoyee`', async () => {
    const w = monde();
    w.etat.maintenant = jourA(3);
    assert.equal((await w.passer()).relances_futurlog_trop_tot, 1);
    assert.equal(w.appels.length, 0);
    w.etat.maintenant = jourA(4);
    const c = await w.passer();
    assert.equal(c.relances_futurlog_envoyees, 1);
    assert.equal(w.appels.length, 1);
    assert.equal(w.appels[0]!.ticket, '123456');
    const m = w.appels[0]!.message;
    assert.match(m, /^Relance – Réclamation commande #15400 – Ticket 123456\n\nBonjour,/);
    assert.match(m, /commande #15400 \(n° de suivi : SUIVI0001\), ouverte sous la référence 123456\./);
    assert.match(m, /L’équipe Brow\.X Professionnel$/);
    assert.doesNotMatch(m, /\{|\}|A_RENSEIGNER/);
    assert.deepEqual(w.lignes.map((l) => [l.rang, l.statut, l.simulee]), [[1, 'envoyee', false]]);
  });
  it('8 jours : deuxième relance (rang 2) ; 7 jours : rien', async () => {
    const w = monde();
    await w.passer();
    w.etat.maintenant = jourA(7);
    await w.passer();
    assert.equal(w.appels.length, 1);
    w.etat.maintenant = jourA(8);
    await w.passer();
    assert.equal(w.appels.length, 2);
    assert.deepEqual(w.lignes.map((l) => l.rang), [1, 2]);
  });
  it('réponse de Futurlog lue entre-temps : aucune relance, comptée `repondu`', async () => {
    const w = monde();
    await w.passer();
    w.etat.ticket.reponseLe = jourA(6);
    w.etat.maintenant = jourA(8);
    assert.equal((await w.passer()).relances_futurlog_repondu, 1);
    assert.equal(w.appels.length, 1);
  });
  it('source illisible (Gmail lu en partie) : aucune relance, comptée', async () => {
    const w = monde();
    assert.equal((await w.passer({ mailsLus: false })).relances_futurlog_source_illisible, 1);
    assert.equal(w.appels.length, 0);
    assert.equal(w.lignes.length, 0);
  });
  it('fil repris par l’équipe : aucune relance', async () => {
    const w = monde({ ticket: { gele: true } });
    assert.equal((await w.passer()).relances_futurlog_gele, 1);
    assert.equal(w.appels.length, 0);
  });
  it('issue ambiguë : ligne `ambigu`, exception urgente, jamais rejouée aux passages suivants', async () => {
    const w = monde();
    w.etat.reponse = async () => { throw new ErreurFuturlog(0, 'réseau coupé', 'ticket_ambigu'); };
    assert.equal((await w.passer()).relances_futurlog_ambigues, 1);
    assert.deepEqual(w.lignes.map((l) => l.statut), ['ambigu']);
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif, e.urgente]), [['ticket:1:relance:1', 'relance_futurlog_ambigue', true]]);
    w.etat.reponse = async () => ({ logId: 1 });
    for (const j of [8, 13, 30]) {
      w.etat.maintenant = jourA(j);
      assert.equal((await w.passer()).relances_futurlog_relance_ambigue, 1, `jour ${j}`);
    }
    assert.equal(w.appels.length, 1, 'un seul appel en tout');
  });
  it('refus sûr de Futurlog : ligne `echec`, exception non urgente, plus de relance', async () => {
    const w = monde();
    w.etat.reponse = async () => { throw new ErreurFuturlog(200, 'refusée', 'reponse_refusee', 5); };
    assert.equal((await w.passer()).relances_futurlog_refusees, 1);
    assert.deepEqual(w.exceptions.map((e) => [e.motif, e.urgente]), [['relance_futurlog_refusee', false]]);
    w.etat.maintenant = jourA(8);
    assert.equal((await w.passer()).relances_futurlog_relance_refusee, 1);
    assert.equal(w.appels.length, 1);
  });
  it('plafond atteint : exception « sans réponse » une seule fois, plus aucun appel', async () => {
    const w = monde({ reglages: { max: 2 } });
    for (const j of [4, 8]) {
      w.etat.maintenant = jourA(j);
      await w.passer();
    }
    assert.equal(w.appels.length, 2);
    w.etat.maintenant = jourA(13);
    const c = await w.passer();
    assert.equal(c.relances_futurlog_plafond, 1);
    assert.equal(c.relances_futurlog_plafond_signale, 1);
    w.etat.maintenant = jourA(20);
    assert.equal((await w.passer()).relances_futurlog_plafond_signale, undefined, 'exception écrite une fois');
    assert.equal(w.appels.length, 2);
    assert.deepEqual(w.exceptions.map((e) => [e.cle, e.motif]), [['ticket:1:relance_plafond:2', 'relance_futurlog_sans_reponse']]);
  });
  it('mode ombre : aucun appel, relance simulée écrite ; envoi coupé ou disjoncteur ouvert sous un passage en envoi : simulée aussi', async () => {
    const w = monde();
    assert.equal((await w.passer({ mode: 'ombre' })).relances_futurlog_simulees, 1);
    assert.equal(w.appels.length, 0);
    assert.deepEqual(w.lignes.map((l) => [l.rang, l.statut, l.simulee]), [[1, 'simulee', true]]);
    for (const e of [{ envoiActif: false }, { disjoncteurOuvert: true }, { modeFlux: 'ombre' as const }, { fluxCoupe: true as const }]) {
      const x = monde({ ecriture: e });
      assert.equal((await x.passer()).relances_futurlog_simulees, 1, JSON.stringify(e));
      assert.equal(x.appels.length, 0, JSON.stringify(e));
    }
  });
  it('interrupteur d’arrêt : rien (ni appel ni ligne) ; relances coupées dans les réglages : rien', async () => {
    const w = monde({ ecriture: { arret: true } });
    assert.equal((await w.passer()).relances_futurlog_arret, 1);
    assert.equal(w.appels.length + w.lignes.length, 0);
    const x = monde({ reglages: { active: false } });
    assert.equal((await x.passer()).relances_futurlog_coupee, 1);
    assert.equal(x.appels.length + x.lignes.length, 0);
  });
  it('deux passages dans la même heure : une seule relance ; deux passages simultanés : une seule aussi', async () => {
    const w = monde();
    await w.passer();
    w.etat.maintenant = jourA(4, 30);
    assert.equal((await w.passer()).relances_futurlog_trop_tot, 1);
    assert.equal(w.appels.length, 1);
    const x = monde();
    await Promise.all([x.passer(), x.passer()]);
    assert.equal(x.appels.length, 1);
    assert.equal(x.lignes.length, 1);
  });
  it('relance `prevu` d’un passage mort : `ambigu` et exception urgente au passage suivant, jamais rejouée', async () => {
    const w = monde();
    w.lignes.push({ id: 99, ticketId: 1, rang: 1, simulee: false, statut: 'prevu', le: jourA(4), passage: -1 });
    w.etat.maintenant = jourA(8);
    const c = await w.passer();
    assert.equal(c.relances_futurlog_ambigues, 1);
    assert.equal(c.relances_futurlog_relance_ambigue, 1);
    assert.deepEqual(w.lignes.map((l) => l.statut), ['ambigu']);
    assert.equal(w.appels.length, 0);
    assert.deepEqual(w.exceptions.map((e) => [e.motif, e.urgente]), [['relance_futurlog_ambigue', true]]);
  });
  it('F2 → F4 (variables de la validation), F3 → F5 ; F1 sans n° de suivi lisible : rien ne part, l’équipe est prévenue', async () => {
    const f2 = monde({ ticket: { code: 'F2', codeAction: 'F2' } });
    await f2.passer();
    assert.match(f2.appels[0]!.message, /^Relance – Réclamation commande n°#15400 – SKU BX-123\n/);
    assert.match(f2.appels[0]!.message, /la cliente a reçu 1 pinceau au lieu de 2 pinceaux\./);
    assert.match(f2.appels[0]!.message, /transmise le 30\/11\/2026\./);
    const f3 = monde({ ticket: { code: 'F3', codeAction: 'F3' } });
    await f3.passer();
    assert.match(f3.appels[0]!.message, /^Relance – Litige livraison commande n° #15400 – Ticket 123456\n/);
    const sans = monde({ suivi: { etats: [30], colise: false, colis: [] } });
    assert.equal((await sans.passer()).relances_futurlog_rendu_impossible, 1);
    assert.equal(sans.appels.length + sans.lignes.length, 0);
    assert.deepEqual(sans.exceptions.map((e) => e.motif), ['relance_futurlog_rendu_impossible']);
    // RENVOI-SUIVI-1223 : le n° relu serait celui du renvoi, le ticket parle du premier colis.
    const renvoyee = monde({ suivi: { etats: [60, 60], colise: false, colis: [{ numeroSuivi: 'SUIVI0002', url: null, dateExpedition: '2026-11-25' }], renvoi: true } });
    assert.equal((await renvoyee.passer()).relances_futurlog_rendu_impossible, 1);
    assert.deepEqual([renvoyee.appels.length + renvoyee.lignes.length, renvoyee.exceptions.map((e) => e.motif)], [0, ['relance_futurlog_rendu_impossible']]);
    const f2Vide = monde({ ticket: { code: 'F2', codeAction: 'F2' } });
    f2Vide.etat.variablesF2 = null;
    assert.equal((await f2Vide.passer()).relances_futurlog_rendu_impossible, 1);
    assert.equal(f2Vide.appels.length, 0);
  });
  it('sans client de relance (outil absent) : aucune relance réelle, comptée', async () => {
    const w = monde();
    assert.equal((await w.passer({ sansOutil: true })).relances_futurlog_sans_outil, 1);
    assert.equal(w.lignes.length, 0);
  });
});

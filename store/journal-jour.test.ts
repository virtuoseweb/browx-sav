// Journal du service (tranche 4, rapport quotidien et page « Journal du jour ») : lectures sur une vraie base Postgres, jouées seulement quand
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée (scripts/tests-base-ci.sh). Données synthétiques, tables vidées au début.
// Le texte de l'e-mail est composé par le vrai chemin (lireJournal puis construireRapportQuotidien de jobs/recapitulatif.ts).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir, requeteEcrireParametre } from './db.ts';
import type { Base } from './db.ts';
import * as s from './schema.ts';
import { reglages } from './tableau.ts';
import { CLE_REPERE_RAPPORT, ecrireRepere, lireJournal, lireRepereEnBase } from './journal-jour.ts';
import { demandesEnAttenteCliente } from '../application/lib/demandes-base.ts';
const LECTURES = { attenteCliente: demandesEnAttenteCliente };
import { nomGenere } from './validations.ts';
import { requeteCloreInactifs } from './dossiers.ts';
import { construireRapportQuotidien, fenetreDuRapport, produireRapport } from '../jobs/recapitulatif.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

// Fenêtre : lundi 16 novembre 17 h 45 → mardi 17 novembre 17 h 45 (Paris).
const DEBUT = new Date('2026-11-16T16:45:00Z');
const FIN = new Date('2026-11-17T16:45:00Z');
const MAINTENANT = FIN;
const DANS = new Date('2026-11-17T09:00:00Z');
const AVANT = new Date('2026-11-16T08:00:00Z');
const JOUR_MS = 86_400_000;
// Seconde fenêtre, une semaine plus tard (revue adverse de la tranche 4) : lundi 23 novembre 17 h 45 → mardi 24 novembre 17 h 45.
const DEBUT2 = new Date('2026-11-23T16:45:00Z');
const FIN2 = new Date('2026-11-24T16:45:00Z');
const DANS2 = new Date('2026-11-24T09:00:00Z');
const AVANT2 = new Date('2026-11-23T08:00:00Z');

describe('journal du service : lectures sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageId = 0;
  let n = 0;

  async function dossier(o: { etat?: string; majLe?: Date; closLe?: Date | null } = {}): Promise<number> {
    const [d] = await base.db.insert(s.dossiers).values({ etat: (o.etat ?? 'AUTO') as 'AUTO', ouvertLe: o.majLe ?? DANS, majLe: o.majLe ?? DANS, closLe: o.closLe ?? null }).returning();
    return d!.id;
  }
  async function decision(o: {
    dossierId: number | null; route?: string; routeAujourdhui?: string; code?: string | null; actions?: string[]; le?: Date; version?: string; urgente?: boolean;
    motif?: string; numero?: string | null; fil?: string; message?: string;
  }): Promise<{ id: number; fil: string }> {
    n += 1;
    const fil = o.fil ?? `fil-${n}`;
    await base.db.insert(s.fils).values({ id: fil, etat: 'AUTO' }).onConflictDoNothing();
    const route = (o.route ?? 'flux_1_A2') as 'flux_1_A2';
    const [d] = await base.db.insert(s.decisions).values({
      passageId, filId: fil, messageGmail: o.message ?? `m-${n}`, versionRouteur: o.version ?? 'v-test', route, routeAujourdhui: (o.routeAujourdhui ?? route) as 'flux_1_A2',
      codeMessage: (o.code === undefined ? null : o.code) as 'T1' | null, actions: (o.actions ?? []) as [], motif: o.motif ?? 'colisee_en_attente', regle: '§4',
      urgente: o.urgente ?? false, dossierId: o.dossierId, decideLe: o.le ?? DANS, numeroRetenu: o.numero ?? null,
    }).returning();
    return { id: d!.id, fil };
  }

  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, tickets, alertes, dossiers, dossiers_fils, ecartes, validations_dossier, parametres, mails_futurlog, brouillons, tickets_simules restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', debut: DANS, fin: DANS, comptes: {} }).returning();
    passageId = p!.id;
  });
  after(async () => { await base?.fermer(); });

  it('une journée en observation : à faire, aurait fait, a fait, attente, anomalies ; hors fenêtre et rejeu exclus', async () => {
    // Réponse par modèle, sans ligne d'envoi : « aurait ».
    const d1 = await dossier();
    await decision({ dossierId: d1, code: 'T1' });
    // Rejeu et décision d'avant la fenêtre : jamais comptés.
    await decision({ dossierId: d1, code: 'T1', version: 'v-test-rejeu' });
    await decision({ dossierId: d1, code: 'T1', le: AVANT });
    // Réponse réellement partie dans la fenêtre : « a envoyé » (sa décision a une ligne d'envoi, elle ne compte pas aussi en « aurait »).
    const d2 = await dossier();
    const dec2 = await decision({ dossierId: d2, code: 'T11' });
    await base.db.insert(s.envois).values({
      passageId, decisionId: dec2.id, filId: dec2.fil, messageGmail: 'm-envoi', codeMessage: 'T11', modele: 'client-colis-en-acheminement', messageId: '<a@test>',
      statut: 'envoye', dossierId: d2, envoyeLe: DANS,
    });
    // Ticket F1 décidé sans ligne de ticket : « aurait ouvert ».
    const d3 = await dossier();
    await decision({ dossierId: d3, route: 'flux_1_C', code: 'T2', actions: ['F1'] });
    // Exception urgente et classement sans réponse.
    const d4 = await dossier();
    await decision({ dossierId: d4, route: 'exception', code: null, urgente: true, motif: 'numero_absent' });
    await decision({ dossierId: null, route: 'aucune_action', code: null, motif: 'sans_demande' });
    // Dossier clos dans la fenêtre, e-mail écarté, alerte, envoi incertain.
    await dossier({ closLe: DANS });
    await base.db.insert(s.ecartes).values({ passageId, filId: 'fil-robot', messageGmail: 'm-robot', raison: 'reponse_automatique', vuLe: DANS });
    await base.db.insert(s.alertes).values({ type: 'passage_manquant', detail: 'creneau 11h absent', creeLe: DANS });
    // Attente de la cliente (ATTENTES-ONGLET-COHERENCE : la définition de l'onglet, l'équipe a répondu et la cliente n'a pas récrit), une trop ancienne
    // (close par inactivité, 40 jours) ; un état « en attente d'une précision » sans réponse partie n'en est pas une ; attente Futurlog : un ticket créé, dossier ouvert.
    const repondue = async (jours: number) => {
      const le = new Date(MAINTENANT.getTime() - jours * JOUR_MS);
      const d = await dossier({ majLe: le });
      const dec = await decision({ dossierId: d, route: 'aucune_action', code: null, le: new Date(le.getTime() - 3_600_000), motif: 'sans_demande' });
      await base.db.insert(s.envoisManuels).values({ filId: dec.fil, dossierId: d, auteur: 'equipe@example.test', messageGmail: `m-rep-${d}`, demandeurHache: 'h',
        empreinte: `e-${d}`, messageId: `<rep${d}@example.test>`, statut: 'envoye', creeLe: le, envoyeLe: le });
    };
    await repondue(2);
    await repondue(40);
    await dossier({ etat: 'EN_ATTENTE_PRECISION', majLe: new Date(MAINTENANT.getTime() - 2 * JOUR_MS) });
    const d5 = await dossier({ majLe: new Date(MAINTENANT.getTime() - 9 * JOUR_MS) });
    const dec5 = await decision({ dossierId: d5, route: 'flux_1_C', code: 'T2', actions: ['F1'], le: new Date(MAINTENANT.getTime() - 9 * JOUR_MS) });
    await base.db.insert(s.tickets).values({ passageId, decisionId: dec5.id, commande: '#10001', codeAction: 'F1', statut: 'cree', dossierId: d5, creeLe: new Date(MAINTENANT.getTime() - 9 * JOUR_MS) });

    const j = await lireJournal(base.db, DEBUT, FIN, MAINTENANT, LECTURES);
    assert.equal(j.observation, 'observation', 'aucun réglage : observation');
    assert.deepEqual(j.reponses.map((r) => `${r.code}:${r.fait}:${r.dossierId}`).sort(), [`T11:true:${d2}`, `T1:false:${d1}`, `T2:false:${d3}`].sort());
    assert.deepEqual(j.tickets.map((t) => `${t.code}:${t.fait}`), ['F1:false']);
    assert.deepEqual(j.laissees, [{ dossierId: d4, urgente: true }]);
    assert.equal(j.classees.length, 1);
    assert.equal(j.clotures.length, 1);
    assert.equal(j.ignores, 1);
    assert.deepEqual(j.anomalies.alertes, ['passage_manquant']);
    assert.equal(j.attenteCliente.length, 1, 'la demande inactive depuis 40 jours est close ; un état du fil sans réponse partie n’attend pas la cliente');
    assert.deepEqual(j.attenteFuturlog.map((t) => [t.dossierId, t.code]), [[d5, 'F1']]);

    const { texte, omises } = construireRapportQuotidien(j);
    assert.equal(omises, 0);
    // Une réponse est réellement partie : l'en-tête ne dit jamais « n'envoie rien », le titre dit « a fait ou aurait fait ».
    assert.doesNotMatch(texte, /n’envoie rien/);
    assert.match(texte, /^Mode observation en ce moment ; des réponses ou des réclamations sont pourtant parties sur cette période\.$/m);
    assert.match(texte, /^Ce que le service a fait ou aurait fait seul$/m);
    assert.match(texte, /^- Demandes laissées à l’équipe : 1, dont 1 urgente\.$/m);
    assert.match(texte, /^- A envoyé « Colis en acheminement » : 1\.$/m);
    assert.match(texte, /^- Aurait envoyé « Colis en attente chez le transporteur » : 1\.$/m);
    assert.match(texte, /^- Aurait ouvert une réclamation Futurlog \(colis immobile\) : 1\.$/m);
    assert.match(texte, /^- À Futurlog de répondre : 1, la plus ancienne depuis 9 jours\./m);
    assert.match(texte, /^- À la cliente de répondre : 1, la plus ancienne depuis 2 jours\.$/m);
    assert.doesNotMatch(texte, /@|#\d|\d{5,}/, 'le n° du ticket (#10001) ne sort pas');
  });

  it('fiche de validation F2 ouverte par la dernière décision du fil : en tête ; une décision plus récente du fil la ferme', async () => {
    const d = await dossier();
    const dec = await decision({ dossierId: d, route: 'flux_3', code: null, actions: ['fiche_validation_humaine'], motif: 'pieces_rattachees', numero: '#10002' });
    let j = await lireJournal(base.db, DEBUT, FIN, MAINTENANT, LECTURES);
    assert.deepEqual(j.fiches.map((f) => [f.dossierId, f.code]), [[d, 'F2']]);
    assert.match(construireRapportQuotidien(j).texte, /^À faire par l’équipe\n- Réclamations Futurlog à valider : 1,/m);
    await decision({ dossierId: d, fil: dec.fil, route: 'exception', code: null, motif: 'numero_absent' });
    j = await lireJournal(base.db, DEBUT, FIN, MAINTENANT, LECTURES);
    assert.deepEqual(j.fiches, []);
  });

  it('réglages : réel quand un sujet peut partir seul ; illisibles sur une valeur inconnue ; sujet coupé compté', async () => {
    for (const [cle, valeur] of [['envoi_actif', 'oui'], ['mode_cron', 'envoi'], ['mode_flux_1', 'envoi']] as const) await requeteEcrireParametre(base.db, cle, valeur);
    assert.equal((await lireJournal(base.db, DEBUT, FIN, MAINTENANT, LECTURES)).observation, 'reel');
    await requeteEcrireParametre(base.db, 'disjoncteur_flux_1', 'ouvert');
    const coupe = await lireJournal(base.db, DEBUT, FIN, MAINTENANT, LECTURES);
    assert.equal(coupe.observation, 'observation', 'le seul sujet en envoi est coupé');
    assert.deepEqual(coupe.anomalies.sujetsCoupes, ['flux_1']);
    await requeteEcrireParametre(base.db, 'mode_cron', 'n_importe');
    assert.equal((await lireJournal(base.db, DEBUT, FIN, MAINTENANT, LECTURES)).observation, 'illisible');
    await base.sql`delete from parametres`;
  });

  it('repère du rapport : écrit dans parametres, relu pour la fenêtre suivante ; les réglages de l’application ignorent la clé', async () => {
    assert.equal(await lireRepereEnBase(base.db), null);
    await requeteEcrireParametre(base.db, CLE_REPERE_RAPPORT, ecrireRepere({ debut: DEBUT, fin: FIN }));
    const repere = await lireRepereEnBase(base.db);
    assert.deepEqual(repere, { debut: DEBUT, fin: FIN });
    const mercredi = new Date('2026-11-18T16:45:00Z');
    assert.deepEqual(fenetreDuRapport(repere, mercredi), { debut: FIN, fin: mercredi });
    const r = await reglages(base.db);
    assert.ok('valeur' in r.arret && 'valeur' in r.envoiActif && 'valeur' in r.modeCron, 'aucun réglage rendu illisible par la clé du repère');
  });

  // Revue adverse de la tranche 4 : comptes par demande, attente Futurlog réglée, fenêtre stricte, clôtures par inactivité, fiches, réglages.
  async function envoi(o: { dossierId: number; statut: string; le: Date; code?: string }): Promise<void> {
    const dec = await decision({ dossierId: o.dossierId, code: o.code ?? 'T1', le: o.le });
    await base.db.insert(s.envois).values({
      passageId, decisionId: dec.id, filId: dec.fil, messageGmail: `m-envoi-${dec.id}`, codeMessage: (o.code ?? 'T1') as 'T1', modele: 'client-colis-en-attente',
      messageId: `<e${dec.id}@test>`, statut: o.statut as 'envoye', dossierId: o.dossierId, creeLe: o.le, envoyeLe: o.statut === 'envoye' ? o.le : null,
    });
  }
  async function ticket(o: { dossierId: number; code?: string; statut?: string; le: Date; commande?: string; numero?: string }): Promise<void> {
    const dec = await decision({ dossierId: o.dossierId, route: 'flux_1_C', code: 'T2', actions: [o.code ?? 'F1'], le: o.le });
    await base.db.insert(s.tickets).values({
      passageId, decisionId: dec.id, commande: o.commande ?? `#2${dec.id}`, codeAction: (o.code ?? 'F1') as 'F1', statut: (o.statut ?? 'cree') as 'cree', dossierId: o.dossierId, creeLe: o.le, ticketFuturlog: o.numero ?? null,
    });
  }

  it('comptes par demande : trois messages d’une même demande laissée comptent 1 ; attente Futurlog par demande, réclamation réglée retirée', async () => {
    const dA = await dossier({ majLe: DANS2 });
    await decision({ dossierId: dA, route: 'exception', code: null, le: DANS2, motif: 'numero_absent' });
    await decision({ dossierId: dA, route: 'exception', code: null, le: DANS2, motif: 'numero_absent', urgente: true });
    await decision({ dossierId: dA, route: 'exception', code: null, le: DANS2, motif: 'numero_absent' });
    await decision({ dossierId: null, route: 'exception', code: null, le: DANS2, motif: 'numero_absent' });
    // Décision redécidée : la plus récente du message tranche (l'exception d'abord, puis une réponse par modèle).
    const dR = await dossier({ majLe: DANS2 });
    await decision({ dossierId: dR, route: 'exception', code: null, le: DANS2, motif: 'numero_absent', message: 'm-redecide' });
    await decision({ dossierId: dR, code: 'T1', le: DANS2, message: 'm-redecide', version: 'v-test-2' });
    const ilYa = (j: number) => new Date(FIN2.getTime() - j * JOUR_MS);
    const dB = await dossier({ majLe: ilYa(1) });
    await ticket({ dossierId: dB, code: 'F1', le: ilYa(6), commande: '#30001' });
    await ticket({ dossierId: dB, code: 'F2', le: ilYa(3), commande: '#30001' });
    const dC = await dossier({ majLe: ilYa(1) });
    await ticket({ dossierId: dC, le: ilYa(5), numero: '40001' }); // le « resolue » de SON numéro le retire (ticket par ticket)
    await base.db.insert(s.mailsFuturlog).values({ ticketFuturlog: '40001', dossierId: dC, statut: 'resolue', recuLe: ilYa(2), messageGmail: 'mf-1' });
    const dD = await dossier({ majLe: ilYa(1) });
    await base.db.insert(s.mailsFuturlog).values({ ticketFuturlog: '40002', dossierId: dD, statut: 'resolue', recuLe: ilYa(4), messageGmail: 'mf-2' });
    await ticket({ dossierId: dD, le: ilYa(2), numero: '40002' });
    const dE = await dossier({ majLe: ilYa(1), closLe: ilYa(1) });
    await ticket({ dossierId: dE, le: ilYa(2) });
    // Deux réclamations, Futurlog n'a réglé que la première : la demande attend toujours (revue adverse du lot 3, ticket par ticket).
    const dF = await dossier({ majLe: ilYa(1) });
    await ticket({ dossierId: dF, le: ilYa(5), numero: '40003', commande: '#30003' });
    await ticket({ dossierId: dF, code: 'F2', le: ilYa(4), numero: '40004', commande: '#30003' });
    await base.db.insert(s.mailsFuturlog).values({ ticketFuturlog: '40003', dossierId: dF, statut: 'resolue', recuLe: ilYa(2), messageGmail: 'mf-3' });
    // Ticket d'issue inconnue (peut-être ouvert chez Futurlog) : la demande attend aussi Futurlog (même règle que G13).
    const dG = await dossier({ majLe: ilYa(1) });
    await ticket({ dossierId: dG, statut: 'ambigu', le: ilYa(7), commande: '#30007' });

    const j = await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES);
    const miens = new Set([dB, dC, dD, dE, dF, dG]);
    assert.deepEqual(j.attenteFuturlog.filter((t) => t.dossierId !== null && miens.has(t.dossierId)).map((t) => t.dossierId), [dG, dB, dF, dD],
      'une demande, deux réclamations : 1 ; réglée par Futurlog : retirée ; réglée avant une nouvelle réclamation : gardée ; close : retirée');
    assert.equal(j.attenteFuturlog.find((t) => t.dossierId === dB)?.depuis.getTime(), ilYa(6).getTime(), 'ancienneté de la plus ancienne réclamation');
    const { texte } = construireRapportQuotidien(j);
    assert.match(texte, /^- Demandes laissées à l’équipe : 2, dont 1 urgente\.$/m, 'trois messages de la même demande, plus une demande sans dossier');
    assert.ok(!j.laissees.some((l) => l.dossierId === dR), 'la décision remplacée ne compte pas');
  });

  it('fenêtre stricte : rien d’avant le début ; anomalies, envois prévus et annulés comptés dans la fenêtre', async () => {
    const dAvant = await dossier({ majLe: AVANT2, closLe: AVANT2 });
    await envoi({ dossierId: dAvant, statut: 'envoye', le: AVANT2 });
    await base.db.insert(s.ecartes).values({ passageId, filId: 'fil-robot-2', messageGmail: 'm-robot-2', raison: 'reponse_automatique', vuLe: AVANT2 });
    await base.db.insert(s.alertes).values({ type: 'passage_manquant', detail: 'creneau absent', creeLe: AVANT2 });
    await base.db.insert(s.passages).values({ statut: 'echec', mode: 'ombre', debut: AVANT2, fin: AVANT2, comptes: {} });
    const d = await dossier({ majLe: DANS2 });
    await envoi({ dossierId: d, statut: 'echec', le: DANS2 });
    await envoi({ dossierId: d, statut: 'ambigu', le: DANS2 });
    await envoi({ dossierId: d, statut: 'ambigu', le: DANS2 });
    await envoi({ dossierId: d, statut: 'planifie', le: DANS2, code: 'T12' });
    await envoi({ dossierId: d, statut: 'annule', le: DANS2 });
    await envoi({ dossierId: d, statut: 'annule', le: DANS2 });
    await ticket({ dossierId: d, code: 'F1', statut: 'echec', le: DANS2 });
    await ticket({ dossierId: d, code: 'F3', statut: 'ambigu', le: DANS2 });
    await ticket({ dossierId: d, code: 'F2', statut: 'ambigu', le: DANS2 });
    await base.db.insert(s.passages).values({ statut: 'echec', mode: 'ombre', debut: DANS2, fin: DANS2, comptes: {} });
    // Mode brouillon : un brouillon posé dans la fenêtre (un autre avant, un en erreur), une réclamation préparée dans la fenêtre (une autre avant).
    for (const [statut, le] of [['cree', DANS2], ['cree', AVANT2], ['erreur', DANS2]] as const) {
      const dec = await decision({ dossierId: d, code: 'T1', le });
      await base.db.insert(s.brouillons).values({ passageId, decisionId: dec.id, filId: dec.fil, messageGmail: `m-br-${dec.id}`, codeMessage: 'T1', modele: 'client-colis-en-attente', statut, creeLe: le });
    }
    for (const le of [DANS2, AVANT2]) {
      const dec = await decision({ dossierId: d, route: 'flux_1_C', code: 'T2', actions: ['F1'], le });
      await base.db.insert(s.ticketsSimules).values({ passageId, decisionId: dec.id, codeAction: 'F1', commande: '#10006', creeLe: le });
    }

    const j = await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES);
    assert.deepEqual(j.reponses.filter((r) => r.fait), [], 'l’envoi d’avant le début n’est pas compté');
    assert.equal(j.ignores, 0);
    assert.deepEqual(j.anomalies.alertes, []);
    assert.ok(!j.clotures.some((c) => c.dossierId === dAvant), 'clos avant le début');
    assert.deepEqual(j.prevues.map((p) => p.code), ['T12']);
    assert.equal(j.annulees, 2);
    assert.deepEqual([j.brouillons, j.ticketsSimules], [1, 1], 'brouillon posé et réclamation préparée de la fenêtre seulement');
    assert.deepEqual([j.anomalies.envoisEchec, j.anomalies.envoisIncertains, j.anomalies.ticketsEchec, j.anomalies.ticketsIncertains, j.anomalies.passagesEchec], [1, 2, 1, 2, 1]);
  });

  it('clôture par inactivité : comptée dans la fenêtre de son échéance même si elle n’est écrite qu’après, jamais deux fois', async () => {
    // Échéance (dernière nouvelle + 30 jours) une heure avant la fin de la fenêtre ; la clôture n'est pas encore écrite.
    const d = await dossier({ majLe: new Date(FIN2.getTime() - 30 * JOUR_MS - 3_600_000) });
    // Témoin : échéance deux heures avant le début, clôture pas encore écrite : elle appartient à la fenêtre précédente. (L'échéance se calcule en
    // jours du calendrier de la base, comme requeteCloreInactifs : 30 jours après le 24 octobre traversent le changement d'heure, d'où la marge.)
    const vieux = await dossier({ majLe: new Date(DEBUT2.getTime() - 30 * JOUR_MS - 3 * 3_600_000) });
    let j = await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES);
    assert.ok(j.clotures.some((c) => c.dossierId === d), 'échéance dans la fenêtre : comptée avant d’être écrite');
    assert.ok(!j.clotures.some((c) => c.dossierId === vieux), 'échéance avant le début : pas dans cette fenêtre');
    await requeteCloreInactifs(base.db, new Date(FIN2.getTime() + 18 * 3_600_000));
    const suivante = await lireJournal(base.db, FIN2, new Date(FIN2.getTime() + JOUR_MS), new Date(FIN2.getTime() + JOUR_MS), LECTURES);
    assert.ok(!suivante.clotures.some((c) => c.dossierId === d), 'écrite le lendemain : pas comptée une seconde fois');
    j = await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES);
    assert.equal(j.clotures.filter((c) => c.dossierId === d).length, 1, 'écrite : toujours dans la fenêtre de son échéance, une fois');
  });

  it('fiches : une demande close ou une fiche déjà validée ne sont pas à valider', async () => {
    const clos = await dossier({ closLe: DANS2 });
    await decision({ dossierId: clos, route: 'flux_3', code: null, actions: ['fiche_validation_humaine'], motif: 'pieces_rattachees', numero: '#10003', le: DANS2 });
    const valide = await dossier();
    const dec = await decision({ dossierId: valide, route: 'flux_3', code: null, actions: ['fiche_validation_humaine'], motif: 'pieces_rattachees', numero: '#10004', le: DANS2 });
    const ouverte = await dossier();
    await decision({ dossierId: ouverte, route: 'flux_3', code: null, actions: ['fiche_validation_humaine'], motif: 'pieces_rattachees', numero: '#10005', le: DANS2 });
    await base.db.insert(s.validationsDossier).values({
      dossierId: valide, filId: dec.fil, codeAction: 'F2', commande: '#10004', auteur: 'equipe', messageVu: 'm', messageCite: 'm',
      variables: { sku: 'AB1234', quantite: '1', produit_et_quantite_commandes: '1 × Teinte brune', produit_et_quantite_recus: '1 × Teinte blonde' },
      pieces: [{ message: 'm', partie: '1', rang: 1, fichier: nomGenere(1, 'jpeg'), format: 'jpeg', taille: 1000 }], statut: 'validee',
    });
    const j = await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES);
    const ids = j.fiches.map((f) => f.dossierId);
    assert.ok(ids.includes(ouverte), 'témoin : la fiche ouverte est lue');
    assert.ok(!ids.includes(clos), 'demande close');
    assert.ok(!ids.includes(valide), 'fiche validée');
  });

  it('réglages : interrupteur d’arrêt posé = observation ; disjoncteur illisible = réglages illisibles', async () => {
    for (const [cle, valeur] of [['envoi_actif', 'oui'], ['mode_cron', 'envoi'], ['mode_flux_1', 'envoi']] as const) await requeteEcrireParametre(base.db, cle, valeur);
    assert.equal((await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES)).observation, 'reel', 'témoin');
    await requeteEcrireParametre(base.db, 'interrupteur_arret', 'oui');
    assert.equal((await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES)).observation, 'observation');
    await requeteEcrireParametre(base.db, 'interrupteur_arret', 'non');
    await requeteEcrireParametre(base.db, 'disjoncteur_flux_1', 'OUVERT');
    assert.equal((await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES)).observation, 'illisible');
    await base.sql`delete from parametres`;
  });

  it('rapport produit : repère écrit après un envoi coupé, inchangé après un refus de Gmail ; tables exigées', async () => {
    await base.sql`delete from parametres`;
    const mercredi = new Date('2026-11-25T16:45:00Z');
    const refuse = await produireRapport(base, mercredi, async () => 'refuse');
    assert.equal(refuse.issue, 'refuse');
    assert.equal(await lireRepereEnBase(base.db), null, 'refus sûr : rien n’est parti, le repère n’avance pas');
    const coupe = await produireRapport(base, mercredi, async () => 'coupe');
    assert.equal(coupe.issue, 'coupe');
    assert.deepEqual(await lireRepereEnBase(base.db), fenetreDuRapport(null, mercredi), 'envoi coupé : le repère avance');
    for (const table of ['validations_dossier', 'mails_futurlog', 'fiches_remboursement', 'gestes']) {
      await base.sql.unsafe(`alter table ${table} rename to ${table}_cache`);
      try {
        await assert.rejects(produireRapport(base, mercredi, async () => 'coupe'), new RegExp(`tables absentes : ${table}`));
      } finally {
        await base.sql.unsafe(`alter table ${table}_cache rename to ${table}`);
      }
    }
    await base.sql`delete from parametres`;
  });

  // H9, tranche 5 : fiches de feu vert du remboursement, par le vrai chemin (vrai magasin, lireJournal, construireRapportQuotidien) : à valider et à faire
  // dans Shopify en tête (état présent), gestes de la fenêtre, fiches d'essai à part ; aucun n° de commande, montant ni motif dans l'e-mail.
  it('remboursements : à valider en tête avec l’ancienneté, gestes de la fenêtre, essais à part, aucune donnée de la fiche dans l’e-mail', async () => {
    const { creerFiche, validerFiche, refuserFiche } = await import('./remboursements.ts');
    await base.sql`truncate envois_manuels_remboursement, fiches_remboursement restart identity`;
    const d1 = await dossier({ majLe: DEBUT2 });
    const d2 = await dossier({ majLe: DEBUT2 });
    const d3 = await dossier({ majLe: DEBUT2 });
    const a = await creerFiche(base.db, { dossierId: d1, commande: '#15432', regle: 'non_retire_revenu', simulee: false, montants: { totalPaye: 5000, portInitial: 590, dejaRembourse: 0 } });
    const b = await creerFiche(base.db, { dossierId: d2, commande: '#15433', regle: 'sans_regle', simulee: false, montants: {} });
    const c = await creerFiche(base.db, { dossierId: d3, commande: '#15434', regle: 'sans_regle', simulee: false, montants: {} });
    await creerFiche(base.db, { dossierId: d3, commande: '#15435', regle: 'sans_regle', simulee: true, montants: {} });
    await base.sql`update fiches_remboursement set cree_le = ${new Date(DANS2.getTime() - 3 * JOUR_MS).toISOString()}::timestamptz where id = ${a.id}`;
    await base.sql`update fiches_remboursement set cree_le = ${DANS2.toISOString()}::timestamptz where id <> ${a.id}`;
    await validerFiche(base.db, { id: b.id, auteur: 'myriam@exemple.test', le: DANS2 });
    await refuserFiche(base.db, { id: c.id, auteur: 'cindy@exemple.test', motif: 'motif interne 15434 à ne jamais montrer', le: DANS2 });
    const j = await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES);
    assert.deepEqual(j.remboursements?.ouvertes.map((o) => [o.dossierId, o.etat]), [[d1, 'a_valider'], [d2, 'a_faire_shopify']]);
    const texte = construireRapportQuotidien(j).texte;
    assert.match(texte, /^À faire par l’équipe\n- Remboursements à valider : 1, le plus ancien depuis 3\sjours\.\n- Remboursements validés, à faire dans Shopify : 1, le plus ancien depuis moins d’un jour\./m);
    assert.match(texte, /- Fiches de remboursement préparées : 2\./, 'créées dans la fenêtre : la plus ancienne en est sortie');
    assert.match(texte, /- Remboursements validés par l’équipe : 1\./);
    assert.match(texte, /- Remboursements refusés par l’équipe : 1\./);
    assert.match(texte, /- Fiches de remboursement en essai \(rien n’est demandé à l’équipe\) : 1\./);
    assert.doesNotMatch(texte, /1543|motif interne|50,00|44,10|exemple\.test/);
    await base.sql`truncate envois_manuels_remboursement, fiches_remboursement restart identity`;
  });

  // H12 b, lot G : gestes par le vrai chemin (vrai magasin, lireJournal, construireRapportQuotidien) : à confirmer par type en tête avec l'ancienneté,
  // réponse de Futurlog à noter, confirmés en cours ; confirmés, faits, refusés et classés dans la fenêtre ; essais à part ; incertains en anomalie ;
  // aucun n°, aucun motif de refus, aucune adresse dans l'e-mail.
  it('gestes (H12 b) : à confirmer en tête par type, réponse de Futurlog à noter, gestes de la fenêtre, essais à part, aucune donnée de la fiche', async () => {
    const { creerGeste, confirmerGeste, refuserGeste } = await import('./gestes.ts');
    await base.sql`truncate gestes restart identity cascade`;
    const fiche = async (commande: string, type: 'annulation' | 'adresse', o: { position?: 'confirme' | 'ombre' } = {}) => {
      const d = await dossier({ majLe: DEBUT2 });
      const x = await decision({ dossierId: d, le: DANS2, route: 'exception', motif: 'intention_annulation_sans_flux' });
      const c = await creerGeste(base.db, { dossierId: d, decisionId: x.id, filId: x.fil, messageGmail: `m-${x.id}`, commande, type, voie: type === 'adresse' ? 'ticket_f7' : 'ticket_f6', position: o.position ?? 'confirme', ...(type === 'adresse' ? { empreinteAdresse: 'b'.repeat(64), paysGarde: 'FR' } : {}) });
      return { id: c.id, d };
    };
    const a = await fiche('#15440', 'annulation');
    const b = await fiche('#15441', 'adresse');
    const c = await fiche('#15442', 'annulation');
    const e = await fiche('#15443', 'adresse');
    const f = await fiche('#15444', 'annulation');
    await fiche('#15445', 'annulation', { position: 'ombre' });
    await base.sql`update gestes set cree_le = ${new Date(DANS2.getTime() - 3 * JOUR_MS).toISOString()}::timestamptz where id = ${a.id}`;
    await base.sql`update gestes set cree_le = ${DANS2.toISOString()}::timestamptz where id <> ${a.id}`;
    await confirmerGeste(base.db, c.id, 'myriam@exemple.test', DANS2);
    await refuserGeste(base.db, e.id, 'cindy@exemple.test', 'motif interne 15443 à ne jamais montrer', DANS2);
    await confirmerGeste(base.db, f.id, 'myriam@exemple.test', DANS2);
    await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, modele_empreinte, statut, dossier_id) values (${passageId}, (select decision_id from gestes where id = ${f.id}), '#15444', 'F6', 'x', 'cree', ${f.d}) returning id`;
    await base.sql`update gestes set etat = 'attente_futurlog', etape = 'attente_constat_f6', ticket_id = (select max(id) from tickets) where id = ${f.id}`;
    const j = await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES);
    assert.deepEqual(j.gestes?.aConfirmer.map((x) => [x.dossierId, x.type]), [[a.d, 'annulation'], [b.d, 'adresse']]);
    assert.deepEqual([j.gestes?.confirmesEnCours, j.gestes?.attenteFuturlog.map((x) => x.dossierId), j.gestes?.simules], [[c.d], [f.d], 1]);
    const texte = construireRapportQuotidien(j).texte;
    assert.match(texte, /- Annulations préparées, à confirmer : 1, la plus ancienne depuis 3\sjours\./);
    assert.match(texte, /- Changements d’adresse préparés, à confirmer : 1, le plus ancien depuis moins d’un jour\./);
    assert.match(texte, /- Demandes faites à Futurlog, réponse à noter : 1, la plus ancienne depuis moins d’un jour\./);
    assert.match(texte, /- Actions confirmées, pas encore faites : 1\./);
    assert.match(texte, /- Actions confirmées par l’équipe : 2\./);
    assert.match(texte, /- Actions refusées par l’équipe : 1\./);
    assert.match(texte, /- Actions préparées en essai \(rien n’est fait\) : 1\./);
    assert.doesNotMatch(texte, /1544|motif interne|exemple\.test|bbbb/);
    // Issue incertaine : en anomalie, en ce moment.
    await base.sql`update gestes set etat = 'ambigu', detail = 'ticket_ambigu' where id = ${c.id}`;
    assert.match(construireRapportQuotidien(await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES)).texte, /- Actions à l’issue incertaine, à vérifier : 1\./);
    await base.sql`truncate gestes restart identity cascade`;
    await base.sql`delete from tickets where code_action = 'F6'`;
  });

  // Lot V5 : une adresse automatique non encore saisie dans Shopify (marqueur `saisie_adresse_attendue`, aucun clic) a sa ligne datée au Journal, hors de
  // « Actions confirmées, pas encore faites » ; la même fiche cliquée par une personne reste une action confirmée.
  it('lot V5 : adresses à saisir dans Shopify, ligne datée ; hors des actions confirmées ; une fiche cliquée n\'y entre pas', async () => {
    const { creerGeste, confirmerGeste } = await import('./gestes.ts');
    await base.sql`truncate gestes restart identity cascade`;
    const adresse = async (commande: string) => {
      const d = await dossier({ majLe: DEBUT2 });
      const x = await decision({ dossierId: d, le: DANS2, route: 'exception', motif: 'intention_modification_sans_flux' });
      const c = await creerGeste(base.db, { dossierId: d, decisionId: x.id, filId: x.fil, messageGmail: `m-${x.id}`, commande, type: 'adresse', voie: 'ticket_f7', position: 'confirme', empreinteAdresse: 'b'.repeat(64), paysGarde: 'FR' } as never);
      return { id: c.id, d };
    };
    const auto = await adresse('#15450');
    const autre = await adresse('#15451');
    const clique = await adresse('#15452');
    await base.sql`update gestes set cree_le = ${DANS2.toISOString()}::timestamptz`;
    await base.sql`update gestes set cree_le = ${new Date(DANS2.getTime() - 4 * JOUR_MS).toISOString()}::timestamptz where id = ${auto.id}`;
    await base.sql`update gestes set position = 'auto', etat = 'confirme', detail = 'saisie_adresse_attendue' where id = ${auto.id}`;
    await base.sql`update gestes set position = 'auto', etat = 'confirme' where id = ${autre.id}`; // automatique, pas encore passée : pas le marqueur
    await confirmerGeste(base.db, clique.id, 'myriam@exemple.test', DANS2);
    await base.sql`update gestes set detail = 'saisie_adresse_attendue' where id = ${clique.id}`;
    const j = await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES);
    assert.deepEqual(j.gestes?.adressesASaisir.map((x) => x.dossierId), [auto.d]);
    assert.deepEqual(j.gestes?.confirmesEnCours.slice().sort(), [autre.d, clique.d].sort());
    const texte = construireRapportQuotidien(j).texte;
    assert.match(texte, /- Adresses à saisir dans Shopify : 1, la plus ancienne depuis 4\sjours\./);
    assert.match(texte, /- Actions confirmées, pas encore faites : 2\./);
    assert.doesNotMatch(texte, /1545|exemple\.test|bbbb/);
    await base.sql`truncate gestes restart identity cascade`;
  });

  it('valeurs proposées (lot V) : à vérifier, à revoir, relecture, « utilisables par le service » à 0 ; rien quand aucune valeur ; aucune valeur dans l’e-mail', async () => {
    const { poserValeurProposee, suspendreValeur, marquerRelue } = await import('./valeurs.ts');
    await base.sql`truncate valeurs_proposees, journal_reglages, alertes restart identity`;
    assert.doesNotMatch(construireRapportQuotidien(await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES)).texte, /[Vv]aleur/);
    const src = (h: string) => [{ type: 'shopify', url: `https://browxprofessionnel.com/products/${h}`, extrait: 'Deux tubes', lu_le: '2026-11-19' }];
    await poserValeurProposee(base.db, { cle: 'contenu_lot', valeur: 'Deux tubes de solution', confiance: 'sur', sources: src('duo') });
    await poserValeurProposee(base.db, { cle: 'organisme_formation', valeur: 'Academie Test', confiance: 'probable', sources: src('formation') });
    await poserValeurProposee(base.db, { cle: 'gamme_pads_coquillage', valeur: 'Perlina', confiance: 'probable', sources: src('perlina') });
    await marquerRelue(base.db, 'contenu_lot', new Date(FIN2.getTime() - 2 * JOUR_MS));
    await suspendreValeur(base.db, 'organisme_formation', 'source_changee', FIN2);
    // Une valeur confirmée par l'équipe n'est plus « à vérifier ».
    await poserValeurProposee(base.db, { cle: 'zone_principale', valeur: 'en Espagne', confiance: 'probable', sources: src('zone') });
    const { verifierValeur } = await import('./valeurs.ts');
    // Instant explicite (revue adverse du lot V, V1) : jamais l'heure de la machine, sinon le test dépend du jour où il tourne.
    await verifierValeur(base.db, { cle: 'zone_principale', version: 1, auteur: 'myriam@example.test' }, DANS2);
    const j = await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES);
    assert.deepEqual(j.valeurs, { total: 4, aVerifier: 2, aRevoir: 1, prets: 0, derniereRelecture: new Date(FIN2.getTime() - 2 * JOUR_MS) });
    const texte = construireRapportQuotidien(j).texte;
    assert.match(texte, /- Réponses avec une valeur proposée, utilisables par le service : 0\.\n- Valeurs proposées, à vérifier : 2\. À voir dans Réponses types\.\n- Valeurs à revoir \(source changée\) : 1\.\n- Relecture des valeurs : pas faite depuis 2 jours\./);
    assert.doesNotMatch(texte, /Deux tubes|Academie|Perlina|[Rr]éponses prêtes/);
    await base.sql`truncate valeurs_proposees, journal_reglages, alertes restart identity`;
  });

  // Revue adverse du lot V (V1) : « C'est juste » n'est pas une relecture. Posée puis confirmée, sans relecture : « jamais faite », jamais « aujourd'hui ».
  it('valeurs proposées : une confirmation de l’équipe ne compte pas comme relecture', async () => {
    const { poserValeurProposee, verifierValeur } = await import('./valeurs.ts');
    await base.sql`truncate valeurs_proposees, journal_reglages, alertes restart identity`;
    const src = [{ type: 'shopify', url: 'https://browxprofessionnel.com/products/zone', extrait: 'Espagne', lu_le: '2026-11-19' }];
    await poserValeurProposee(base.db, { cle: 'zone_principale', valeur: 'en Espagne', confiance: 'probable', sources: src });
    assert.equal(await verifierValeur(base.db, { cle: 'zone_principale', version: 1, auteur: 'myriam@example.test' }, DANS2), 'verifiee');
    const [l] = await base.sql`select relue_le, verifiee_le from valeurs_proposees where cle = 'zone_principale'`;
    assert.equal(l!.relue_le, null);
    assert.notEqual(l!.verifiee_le, null);
    const j = await lireJournal(base.db, DEBUT2, FIN2, FIN2, LECTURES);
    assert.equal(j.valeurs?.derniereRelecture, null);
    assert.equal(j.valeurs?.aVerifier, 0);
    assert.match(construireRapportQuotidien(j).texte, /- Relecture des valeurs : jamais faite\./);
    // Huit jours après la confirmation, sans relecture : de nouveau « à vérifier », dit dans le rapport.
    const plusTard = new Date(DANS2.getTime() + 8 * JOUR_MS);
    const j2 = await lireJournal(base.db, new Date(plusTard.getTime() - JOUR_MS), plusTard, plusTard, LECTURES);
    assert.equal(j2.valeurs?.aVerifier, 1);
    await base.sql`truncate valeurs_proposees, journal_reglages, alertes restart identity`;
  });
});

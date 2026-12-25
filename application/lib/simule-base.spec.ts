// Onglet « Simulé » sur une vraie base (lot L3, puis lot 0) : le compte de l'onglet est une requête SQL indépendante, le parcours de chaque demande suit la règle
// (tous les rangs simulés, repli par conversation sur la dernière décision qui a vraiment lu le message, premier défaut, sinon « pas encore simulée »), les e-mails
// ignorés, les rejeux et les décisions de l'exécuteur n'y comptent pas, et les comptes des quatre onglets existants ne bougent pas. Données synthétiques.
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée (node store/migrer.ts) ; sans elle, ce fichier ne fait rien. Tables vidées au début.
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { concordances, simulations } from '../../store/schema-simulations.ts';
import { lireCartes } from '../../store/revue-simulations.ts';
import { compterDemandes } from './demandes-base.ts';
import { lireBilanSimule, lireLignesSimulees, lirePremiersArrets, parcoursEnBase } from './simule-base.ts';
import { lireParcours, parcoursLu } from './simule.ts';
import type { LectureParcours } from './simule.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-13T14:00:00Z');
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);

let base: Base;
const ids: Record<string, number> = {};
// Lot 3, tranche 1 : une étape ne compte « seule » que prouvée (état du rang précédent posé, fait daté, concordante avec l'équipe). Les fixtures le posent par défaut ;
// chaque test de mesure en retire une.
const ETAT_VIDE = { modeleDejaEnvoye: null, messagesSortants: 0, envois: [], ticketF1: null };
type Ecart = typeof concordances.$inferInsert['ecart'];
const juger = async (db: Base['db'], cible: { decisionId?: number; simulationId?: number }, ecart: Ecart = 'concordant') => {
  await db.insert(concordances).values({ ...cible, versionJuge: 'juge-test', verdictJuge: ecart === 'non_comparable' ? 'non_comparable_route' : 'meme_processus', ecart });
};

describe('onglet « Simulé » en base (lot L3)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, simulations, concordances, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', debut: h(50), fin: h(50), comptes: {} }).returning();
    let n = 0;
    const dossier = async (nom: string) => {
      n += 1;
      const filId = `fil-${n}`;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const [d] = await db.insert(s.dossiers).values({ etat: 'AUTO', flux: null, ouvertLe: h(48), majLe: h(1) }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      ids[nom] = d!.id;
      return { id: d!.id, filId };
    };
    const decision = async (d: { id: number; filId: string }, o: { message?: string; motif: string; le: Date; route?: typeof s.decisions.$inferInsert['route']; aujourdhui?: typeof s.decisions.$inferInsert['route']; code?: typeof s.decisions.$inferInsert['codeMessage']; actions?: typeof s.decisions.$inferInsert['actions']; a?: string; version?: string }) => {
      const [x] = await db.insert(s.decisions).values({
        passageId: p!.id, filId: d.filId, messageGmail: o.message ?? `m-${d.id}-${o.le.getTime()}`, versionRouteur: o.version ?? 'v-test', route: o.route ?? 'exception', routeAujourdhui: o.aujourdhui ?? o.route ?? 'exception',
        codeMessage: o.code ?? null, actions: o.actions ?? [], motif: o.motif, regle: '§test', urgente: false, intentionA: o.a ?? null, dossierId: d.id, decideLe: o.le,
      }).returning();
      await juger(db, { decisionId: x!.id });
      return x!.id;
    };
    const simulation = async (d: { filId: string }, decisionId: number, o: { rang: number; motif: string; route?: typeof s.decisions.$inferInsert['route']; aujourdhui?: typeof s.decisions.$inferInsert['route']; code?: typeof s.decisions.$inferInsert['codeMessage']; version?: string; le?: Date; reponseLe?: Date }) => {
      const [sim] = await db.insert(simulations).values({
        decisionId, filId: d.filId, rang: o.rang, rangsDuFil: o.rang, messageGmail: `sim-${d.filId}-${o.rang}`, contexteEquipeRetire: o.rang > 1, versionOmbre: o.version ?? 'v-ombre', passageId: p!.id,
        route: o.route ?? 'exception', routeAujourdhui: o.aujourdhui ?? o.route ?? 'exception', codeMessage: o.code ?? null, actions: [], urgente: false, motif: o.motif, regle: '§test', prenomPresent: false,
        etape: 'fin', sansClassifieur: false, source: 'chaine', calculeLe: o.le ?? h(10), reponseEquipeLe: o.reponseLe ?? null, etatSimule: ETAT_VIDE, faitsNonDates: false,
      }).returning({ id: simulations.id });
      await juger(db, { simulationId: sim!.id });
    };

    // A : réponse type choisie par le routeur ; une décision de l'exécuteur plus récente ne change rien.
    const a = await dossier('repond');
    await decision(a, { motif: 'modele', le: h(5), route: 'modele_brow_x', code: 'T6' });
    await decision(a, { message: 'envoi:1', motif: 'envoi_echec', le: h(1), route: 'exception' });
    // A bis (lot 5, 2026-11-16) : réponse d'attente (T15, MESSAGES_ATTENTE) puis l'exception que l'exécuteur écrit avec l'envoi (`attente:`) :
    // genre « attente », jamais « répond » ; l'exception de l'exécuteur ne change pas la décision lue.
    const at = await dossier('attente');
    await decision(at, { motif: 'question_produit_attente', le: h(5), route: 'modele_brow_x', code: 'T15', a: 'autre_sav' });
    await decision(at, { message: 'attente:<t15@example.test>', motif: 'reponse_attente_suite_equipe', le: h(4), route: 'exception' });
    // B : réclamation Futurlog.
    const b = await dossier('reclamation');
    await decision(b, { motif: 'colis_immobile_reclamation', le: h(5), route: 'flux_1_C', actions: ['F1'] });
    // C : aucun modèle ne correspond (sujet : facture).
    const c = await dossier('sansModele');
    await decision(c, { motif: 'intention_facture_sans_flux', le: h(5), a: 'facture' });
    // D : fil repris par l'équipe (décision réelle fil_humain), mais une simulation existe : elle l'emporte.
    const d = await dossier('simulationSeule');
    const dd = await decision(d, { motif: 'fil_humain', le: h(5) });
    await simulation(d, dd, { rang: 1, motif: 'modele', route: 'modele_brow_x', code: 'T1' });
    // E : deux simulations (rang 1 puis 2) : le rang le plus récent l'emporte ; pour un même rang, le calcul le plus récent.
    const e = await dossier('rangRecent');
    const ed = await decision(e, { motif: 'fil_humain', le: h(6) });
    await simulation(e, ed, { rang: 1, motif: 'modele', route: 'modele_brow_x', code: 'T1', version: 'v1', reponseLe: h(20) });
    await simulation(e, ed, { rang: 2, motif: 'veto_defaut', route: 'exception', version: 'v1', le: h(9), reponseLe: h(12) });
    await simulation(e, ed, { rang: 1, motif: 'modele', route: 'modele_brow_x', code: 'T1', version: 'v2', le: h(8.5), reponseLe: h(20) });
    await simulation(e, ed, { rang: 2, motif: 'menace', route: 'exception', version: 'v2', le: h(8), reponseLe: h(12) });
    // Deux conversations : un rang n'est comparable qu'au sein d'une conversation. La réponse de l'équipe la plus récente l'emporte, même à un rang plus bas.
    const df = await dossier('deuxFils');
    const dfd = await decision(df, { motif: 'fil_humain', le: h(40) });
    await simulation(df, dfd, { rang: 2, motif: 'menace', route: 'exception', reponseLe: h(30) });
    n += 1;
    await db.insert(s.fils).values({ id: `fil-${n}`, etat: 'AUTO' });
    await db.insert(s.dossiersFils).values({ dossierId: df.id, filId: `fil-${n}` });
    const dfb = await decision({ id: df.id, filId: `fil-${n}` }, { motif: 'fil_humain', le: h(6) });
    await simulation({ filId: `fil-${n}` }, dfb, { rang: 1, motif: 'modele', route: 'modele_brow_x', code: 'T1', reponseLe: h(5) });
    // F : seulement fil_humain, aucune simulation : pas encore simulée.
    const f = await dossier('pasSimulee');
    await decision(f, { motif: 'fil_humain', le: h(5) });
    // G : e-mail ignoré (toutes les décisions sont des exclusions) : hors de l'onglet.
    const g = await dossier('ignoree');
    await decision(g, { motif: 'exclusion_spam', le: h(5), route: 'aucune_action' });
    // H : aucune décision. M : seulement un rejeu. L : seulement l'exécuteur des envois.
    await dossier('sansDecision');
    const m = await dossier('rejeu');
    await decision(m, { motif: 'modele', le: h(5), route: 'modele_brow_x', code: 'T1', version: 'v-test-rejeu' });
    const l = await dossier('executeur');
    await decision(l, { message: 'manuel:3', motif: 'envoi_manuel_echec', le: h(5) });
    // I : rien à faire.
    const i = await dossier('rien');
    await decision(i, { motif: 'sans_demande_clos', le: h(5), route: 'aucune_action' });
    // J : la décision qui a lu le message passe devant une décision fil_humain plus récente.
    const j = await dossier('lectureAvantFilHumain');
    await decision(j, { motif: 'intention_autre_sav_sans_flux', le: h(8) });
    await decision(j, { motif: 'fil_humain', le: h(2) });
    // K : réponse prévue par le routage mais pas encore ouverte au service aujourd'hui.
    const k = await dossier('fermee');
    await decision(k, { motif: 't9_precision', le: h(5), route: 'modele_brow_x', aujourdhui: 'exception', code: 'T9' });
  });
  after(async () => { await base?.fermer(); });

  it('le compte de l\'onglet est celui d\'une requête SQL indépendante (e-mails ignorés, rejeux et exécuteur exclus)', async () => {
    const [{ n }] = await base.sql`
      select count(*)::int as n from dossiers dd
      where exists (select 1 from decisions x where x.dossier_id = dd.id and x.version_routeur not like '%-rejeu' and x.message_gmail !~ '^(envoi|ticket|decision|manuel|attente|geste):')
        and exists (select 1 from decisions y where y.dossier_id = dd.id and y.version_routeur not like '%-rejeu' and y.motif not like 'exclusion\\_%')` as { n: number }[];
    const bilan = await lireBilanSimule(base.db, null);
    assert.equal(bilan.total, n);
    // Attendu à la main : repond, attente (lot 5), reclamation, sansModele, simulationSeule, rangRecent, deuxFils, pasSimulee, rien, lectureAvantFilHumain, fermee, et
    // l'exécuteur (une décision `manuel:` n'est pas une lecture du routeur : hors de l'onglet) n'y est PAS. 11 demandes.
    assert.equal(bilan.total, 11);
    const lues = await lireLignesSimulees(base.db, null, 1);
    assert.equal(lues.lignes.length, 11);
    assert.equal(lues.suivante, false);
    assert.deepEqual(new Set(lues.lignes.map((x) => x.id)), new Set(['repond', 'attente', 'reclamation', 'sansModele', 'simulationSeule', 'rangRecent', 'deuxFils', 'pasSimulee', 'rien', 'lectureAvantFilHumain', 'fermee'].map((x) => ids[x]!)));
    for (const absente of ['ignoree', 'sansDecision', 'rejeu', 'executeur']) assert.ok(!lues.lignes.some((x) => x.id === ids[absente]), absente);
  });

  it('chaque demande a le parcours de la règle : tous les rangs, premier défaut, repli par conversation, sinon pas encore simulée', async () => {
    const { lignes } = await lireLignesSimulees(base.db, null, 1);
    const de = (nom: string): LectureParcours => lignes.find((x) => x.id === ids[nom])!.parcours;
    const resume = (nom: string) => { const p = de(nom); return [p.issue, p.etapes, p.etape, p.cause, p.derniere?.source ?? null]; };
    assert.deepEqual(resume('repond'), ['seul', 1, null, null, 'decision']);
    // Arbitrage 7 : une réclamation dont l'issue n'est pas observée ne compte pas « seul », elle est à part.
    assert.deepEqual([de('reclamation').issue, de('reclamation').etapes], ['reclamationOuverte', 1]);
    // Lot 5 : la décision lue est T15 (l'exception `attente:` de l'exécuteur n'en est pas une) : arrêt « attente », jamais « seul ».
    assert.deepEqual(resume('attente'), ['arrete', 1, 1, 'attente', 'decision']);
    assert.deepEqual(resume('sansModele'), ['arrete', 1, 1, 'sans_modele', 'decision']);
    assert.deepEqual(resume('simulationSeule'), ['seul', 1, null, null, 'simulation']);
    // Une version par demande (la plus récente, v2) : rang 1 et rang 2 de v2 sont lus, jamais le rang 2 de v1 ; l'arrêt est à l'étape 2, pour la raison du calcul v2.
    assert.deepEqual(resume('rangRecent'), ['arrete', 2, 2, 'sensible', 'simulation']);
    // veto_defaut (v1) et menace (v2) donnent la même raison : seul le motif prouve que le calcul le plus récent du rang est retenu (mutant : calcul le plus ancien).
    assert.equal(de('rangRecent').derniere?.motif, 'menace');
    // Deux conversations : la première n'a que le rang 2 (rang 1 manquant), donc non mesurable dès l'étape 1, même si la seconde est simulée.
    assert.deepEqual(resume('deuxFils'), ['nonMesurable', 0, 1, 'nonSimulee', null]);
    assert.deepEqual(resume('pasSimulee'), ['pasSimulee', 0, null, null, null]);
    assert.deepEqual([de('rien').issue, de('rien').sansReponse], ['seul', true]);
    assert.deepEqual(resume('lectureAvantFilHumain'), ['arrete', 1, 1, 'sans_modele', 'decision']);
    assert.deepEqual(resume('fermee'), ['arrete', 1, 1, 'fermee', 'decision']);
  });

  it('le bilan : dénominateur = total, issues, sous-comptes et arrêts correspondent aux demandes ; la somme des issues est le total', async () => {
    const b = await lireBilanSimule(base.db, null);
    assert.deepEqual(b.issues, { seul: 3, reclamationOuverte: 1, arrete: 5, diverge: 0, nonMesurable: 1, pasSimulee: 1 });
    assert.equal(Object.values(b.issues).reduce((x, y) => x + y, 0), b.total);
    assert.equal(b.sansReponse, 1);
    // Dans l'ordre de CAUSES_ARRET (raisons dans l'ordre de RAISONS_SIMULEES : « fermee » avant « sans_modele », puis attente, puis étape non simulée), étape par étape.
    assert.deepEqual(b.arrets, [
      { etape: 1, cause: 'fermee', n: 1 }, { etape: 1, cause: 'sans_modele', n: 2 }, { etape: 1, cause: 'attente', n: 1 }, { etape: 1, cause: 'nonSimulee', n: 1 }, { etape: 2, cause: 'sensible', n: 1 },
    ]);
    assert.equal(b.arrets.reduce((x, a) => x + a.n, 0), b.issues.arrete + b.issues.nonMesurable);
  });

  it('règle du routeur lue sur l\'étape d\'arrêt, qu\'elle vienne d\'une décision ou d\'une simulation (clé d\'un site de sortie)', async () => {
    const { lignes } = await lireLignesSimulees(base.db, null, 1);
    const de = (nom: string): LectureParcours => lignes.find((x) => x.id === ids[nom])!.parcours;
    assert.deepEqual([de('sansModele').derniere?.source, de('sansModele').derniere?.regle], ['decision', '§test']);
    assert.deepEqual([de('rangRecent').derniere?.source, de('rangRecent').derniere?.regle], ['simulation', '§test']);
  });

  it('lirePremiersArrets : une clé [motif, règle] par demande arrêtée ; égal à la lecture demande par demande, aux arrêts du bilan et au compte SQL des arrêts lus sur une décision', async () => {
    const m = await lirePremiersArrets(base.db);
    const k = (motif: string) => JSON.stringify([motif, '§test']);
    assert.deepEqual(new Map([...m].sort((a, b) => a[0] - b[0])), new Map([
      [ids.attente!, k('question_produit_attente')], [ids.sansModele!, k('intention_facture_sans_flux')], [ids.rangRecent!, k('menace')],
      [ids.lectureAvantFilHumain!, k('intention_autre_sav_sans_flux')], [ids.fermee!, k('t9_precision')],
    ].sort((a, b) => (a[0] as number) - (b[0] as number)) as [number, string][]));
    const { lignes } = await lireLignesSimulees(base.db, null, 1);
    const parLigne = new Map(lignes.filter((x) => x.parcours.issue === 'arrete').map((x) => [x.id, JSON.stringify([x.parcours.derniere!.motif, x.parcours.derniere!.regle])]));
    assert.deepEqual(new Map([...m].sort((a, b) => a[0] - b[0])), new Map([...parLigne].sort((a, b) => a[0] - b[0])));
    assert.equal(m.size, (await lireBilanSimule(base.db, null)).issues.arrete);
    // Compte SQL indépendant : demandes dont l'arrêt est lu sur une décision (aucune simulation), par leurs motifs d'arrêt.
    const [{ n }] = await base.sql`select count(distinct d.dossier_id)::int as n from decisions d where d.regle = '§test'
      and d.motif in ('question_produit_attente', 'intention_facture_sans_flux', 'intention_autre_sav_sans_flux', 't9_precision')
      and not exists (select 1 from simulations x join decisions y on y.id = x.decision_id where y.dossier_id = d.dossier_id)` as { n: number }[];
    assert.equal([...m.values()].filter((v) => v !== k('menace')).length, n);
  });

  it('cible élargie : un rang 1 sans réponse de l\'équipe (que les cartes et la mesure écartent) ne fait jamais la décision de l\'onglet ; la décision qui a lu la remplace', async () => {
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    await db.insert(s.fils).values({ id: 'fil-elargi', etat: 'HUMAIN' });
    const [d] = await db.insert(s.dossiers).values({ etat: 'HUMAIN', flux: null, ouvertLe: h(48), majLe: h(1) }).returning();
    await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: 'fil-elargi' });
    const [x] = await db.insert(s.decisions).values({
      passageId: p!.id, filId: 'fil-elargi', messageGmail: 'm-elargi', versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
      motif: 'intention_autre_sav_sans_flux', regle: '§test', urgente: false, dossierId: d!.id, decideLe: h(5),
    }).returning();
    await db.insert(simulations).values({
      decisionId: x!.id, filId: 'fil-elargi', rang: 1, rangsDuFil: 1, messageGmail: 'sim-elargi', contexteEquipeRetire: false, versionOmbre: 'v-ombre', passageId: p!.id,
      route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T6', actions: [], urgente: false, motif: 'modele', regle: '§test', prenomPresent: false,
      etape: 'fin', sansClassifieur: false, source: 'chaine', calculeLe: h(4), reponseEquipeLe: null, etatSimule: ETAT_VIDE, faitsNonDates: false,
    });
    const ligne = (await lireLignesSimulees(db, null, 1)).lignes.find((l) => l.id === d!.id)!;
    assert.deepEqual([ligne.parcours.issue, ligne.parcours.etape, ligne.parcours.cause, ligne.parcours.derniere?.source], ['arrete', 1, 'sans_modele', 'decision']);
    // Avec la réponse de l'équipe en face, la simulation redevient la décision de l'onglet (elle remplace alors la décision sur la page).
    await base.sql`update simulations set reponse_equipe_le = ${h(3).toISOString()} where message_gmail = 'sim-elargi'`;
    const [simE] = await db.select({ id: simulations.id }).from(simulations).where(eq(simulations.messageGmail, 'sim-elargi'));
    await juger(db, { simulationId: simE!.id });
    const apres = (await lireLignesSimulees(db, null, 1)).lignes.find((l) => l.id === d!.id)!;
    assert.deepEqual([apres.parcours.issue, apres.parcours.derniere?.source], ['seul', 'simulation']);
    await base.sql`delete from concordances`;
    await base.sql`delete from simulations where message_gmail = 'sim-elargi'`;
    await base.sql`delete from dossiers_fils where dossier_id = ${d!.id}`;
    await base.sql`delete from decisions where dossier_id = ${d!.id}`;
    await base.sql`delete from dossiers where id = ${d!.id}`;
  });

  it('décision orpheline (sans dossier) sur un fil de la demande : sa simulation répondue est lue (seul, 1 étape), comme sur la page du dossier (mutant : lire par dossier seul)', async () => {
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    await db.insert(s.fils).values({ id: 'fil-orphelin', etat: 'HUMAIN' });
    const [d] = await db.insert(s.dossiers).values({ etat: 'HUMAIN', flux: null, ouvertLe: h(48), majLe: h(1) }).returning();
    await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: 'fil-orphelin' });
    const base1 = { passageId: p!.id, filId: 'fil-orphelin', versionRouteur: 'v-test', route: 'exception' as const, routeAujourdhui: 'exception' as const, codeMessage: null, actions: [], regle: '§test', urgente: false };
    // Décision d'avant la création du dossier : aucun dossier_id ; la simulation s'y accroche (première décision du fil).
    const [orph] = await db.insert(s.decisions).values({ ...base1, messageGmail: 'm-orph', motif: 'fil_humain', dossierId: null, decideLe: h(30) }).returning();
    await db.insert(s.decisions).values({ ...base1, messageGmail: 'm-orph-2', motif: 'fil_humain', dossierId: d!.id, decideLe: h(5) });
    await db.insert(simulations).values({
      decisionId: orph!.id, filId: 'fil-orphelin', rang: 1, rangsDuFil: 1, messageGmail: 'sim-orph', contexteEquipeRetire: false, versionOmbre: 'v-ombre', passageId: p!.id,
      route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T1', actions: [], urgente: false, motif: 'modele', regle: '§test', prenomPresent: false,
      etape: 'fin', sansClassifieur: false, source: 'chaine', calculeLe: h(4), reponseEquipeLe: h(20), etatSimule: ETAT_VIDE, faitsNonDates: false,
    });
    const [simO] = await db.select({ id: simulations.id }).from(simulations).where(eq(simulations.messageGmail, 'sim-orph'));
    await juger(db, { simulationId: simO!.id });
    const ligne = (await lireLignesSimulees(db, null, 1)).lignes.find((l) => l.id === d!.id)!;
    assert.deepEqual([ligne.parcours.issue, ligne.parcours.etapes, ligne.parcours.derniere?.source, ligne.parcours.derniere?.motif], ['seul', 1, 'simulation', 'modele']);
    // Une décision orpheline d'un autre fil (non rattaché à la demande) n'y entre jamais : elle ajouterait une étape (la première conversation est « seul », rien ne l'arrête).
    await db.insert(s.fils).values({ id: 'fil-etranger', etat: 'AUTO' });
    await db.insert(s.decisions).values({ ...base1, filId: 'fil-etranger', messageGmail: 'm-etr', motif: 'modele', route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T6', dossierId: null, decideLe: h(1) });
    const encore = (await lireLignesSimulees(db, null, 1)).lignes.find((l) => l.id === d!.id)!;
    assert.deepEqual([encore.parcours.issue, encore.parcours.etapes, encore.parcours.derniere?.motif], ['seul', 1, 'modele']);
    await base.sql`delete from concordances`;
    await base.sql`delete from simulations where message_gmail = 'sim-orph'`;
    await base.sql`delete from decisions where fil_id in ('fil-orphelin', 'fil-etranger')`;
    await base.sql`delete from dossiers_fils where dossier_id = ${d!.id}`;
    await base.sql`delete from dossiers where id = ${d!.id}`;
  });

  it('le filtre Sujet s\'applique aux comptes et aux lignes, comme aux autres onglets', async () => {
    const b = await lireBilanSimule(base.db, 'facture');
    assert.equal(b.total, 1);
    assert.equal(b.issues.arrete, 1);
    const { lignes } = await lireLignesSimulees(base.db, 'facture', 1);
    assert.deepEqual(lignes.map((x) => x.id), [ids.sansModele]);
  });

  // Garde réelle de « aucun groupe de plus » : lib/demandes-base.spec.ts passe sans changement et GroupeDemandes n'a pas de clé `simule` ; ici, les clés et la somme.
  it('les comptes des quatre onglets (et « Autres ») gardent leurs cinq clés et couvrent chaque demande une seule fois : l\'onglet Simulé n\'ajoute aucun groupe', async () => {
    const avec = await compterDemandes(base.db, null, MAINTENANT);
    await base.sql`delete from concordances`;
    await base.sql`delete from simulations`;
    const sans = await compterDemandes(base.db, null, MAINTENANT);
    assert.deepEqual(avec, sans);
    assert.deepEqual(Object.keys(avec).sort(), ['aConfirmer', 'aVous', 'attente', 'autre', 'futurlog', 'reglees', 'traitees']);
    // Une demande n'a qu'un groupe : la somme des groupes est le nombre de demandes hors e-mails ignorés (15 demandes, une ignorée), quel que soit l'onglet Simulé.
    const [{ n }] = await base.sql`
      select count(*)::int as n from dossiers dd
      where not (exists (select 1 from decisions x where x.dossier_id = dd.id and x.version_routeur not like '%-rejeu')
        and not exists (select 1 from decisions y where y.dossier_id = dd.id and y.version_routeur not like '%-rejeu' and y.motif not like 'exclusion\\_%'))` as { n: number }[];
    assert.equal(n, 14);
    assert.equal(Object.values(avec).reduce((x, y) => x + y, 0), n);
  });
});

// Lot 0 : tous les rangs, repli par conversation, premier défaut. Second bloc, ses propres tables vidées au début (le test des quatre onglets du premier bloc reste intact).
describe('onglet « Simulé » en base : parcours sur tous les rangs (lot 0)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let b2: Base;
  let passageId = 0;
  let compteur = 0;
  type Route = typeof s.decisions.$inferInsert['route'];
  type Code = typeof s.decisions.$inferInsert['codeMessage'];
  interface Demande { id: number; fils: string[] }
  before(async () => {
    b2 = ouvrir(URL_BASE!);
    await b2.sql`truncate passages, fils, decisions, simulations, concordances, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    const [p] = await b2.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', debut: h(50), fin: h(50), comptes: {} }).returning();
    passageId = p!.id;
  });
  after(async () => { await b2?.fermer(); });

  const demande = async (nbFils = 1): Promise<Demande> => {
    const [d] = await b2.db.insert(s.dossiers).values({ etat: 'AUTO', flux: null, ouvertLe: h(48), majLe: h(1) }).returning();
    const fils: string[] = [];
    for (let k = 0; k < nbFils; k += 1) {
      compteur += 1;
      const id = `lot0-fil-${compteur}`;
      await b2.db.insert(s.fils).values({ id, etat: 'AUTO' });
      await b2.db.insert(s.dossiersFils).values({ dossierId: d!.id, filId: id });
      fils.push(id);
    }
    return { id: d!.id, fils };
  };
  const decide = async (dem: Demande, fil: number, o: { motif: string; le: Date; route?: Route; aujourdhui?: Route; code?: Code }): Promise<number> => {
    compteur += 1;
    const [x] = await b2.db.insert(s.decisions).values({
      passageId, filId: dem.fils[fil]!, messageGmail: `m-lot0-${compteur}`, versionRouteur: 'v-test', route: o.route ?? 'exception', routeAujourdhui: o.aujourdhui ?? o.route ?? 'exception',
      codeMessage: o.code ?? null, actions: [], motif: o.motif, regle: '§test', urgente: false, dossierId: dem.id, decideLe: o.le,
    }).returning();
    await juger(b2.db, { decisionId: x!.id });
    return x!.id;
  };
  const humaine = (dem: Demande, fil: number, le: Date) => decide(dem, fil, { motif: 'fil_humain', le });
  // Une simulation répondue par défaut (le rang 1 d'une décision non `fil_humain` n'est lu que répondu) ; `rangs` : rangs vus au calcul.
  const simule = async (dem: Demande, fil: number, decisionId: number, o: { rang: number; motif?: string; route?: Route; code?: Code; version?: string; le?: Date; reponseLe?: Date | null; rangs?: number; etat?: typeof ETAT_VIDE | null; faitsNonDates?: boolean | null; ecart?: Ecart | null }) => {
    const [sim] = await b2.db.insert(simulations).values({
      decisionId, filId: dem.fils[fil]!, rang: o.rang, rangsDuFil: o.rangs ?? o.rang, messageGmail: `sim-${dem.fils[fil]}-${o.rang}-${o.version ?? 'v1'}`, contexteEquipeRetire: o.rang > 1, versionOmbre: o.version ?? 'v1', passageId,
      route: o.route ?? 'modele_brow_x', routeAujourdhui: o.route ?? 'modele_brow_x', codeMessage: o.route === 'exception' ? null : (o.code ?? 'T1'), actions: [], urgente: false, motif: o.motif ?? (o.route === 'exception' ? 'intention_facture_sans_flux' : 'modele'),
      regle: '§test', prenomPresent: false, etape: 'fin', sansClassifieur: false, source: 'chaine', calculeLe: o.le ?? h(10), reponseEquipeLe: o.reponseLe === undefined ? h(20) : o.reponseLe,
      etatSimule: o.etat === undefined ? ETAT_VIDE : o.etat, faitsNonDates: o.faitsNonDates === undefined ? false : o.faitsNonDates,
    }).returning({ id: simulations.id });
    if (o.ecart !== null) await juger(b2.db, { simulationId: sim!.id }, o.ecart ?? 'concordant');
  };
  const parcoursBrut = async (dem: Demande) => (await b2.db.select({ p: parcoursEnBase }).from(s.dossiers).where(eq(s.dossiers.id, dem.id)))[0]!.p;
  const parcoursDe = async (dem: Demande): Promise<LectureParcours> => lireParcours(parcoursLu(await parcoursBrut(dem)));
  const resume = (p: LectureParcours) => [p.issue, p.etapes, p.etape, p.cause];

  it('B8 deux conversations, la seconde n\'a que fil_humain : non mesurable au-delà de l\'étape 1 (le repli par demande est tué par B9)', async () => {
    const d = await demande(2);
    const d1 = await humaine(d, 0, h(30));
    await simule(d, 0, d1, { rang: 1 });
    await humaine(d, 1, h(25));
    assert.deepEqual(resume(await parcoursDe(d)), ['nonMesurable', 1, 2, 'nonSimulee']);
  });

  it('B9 deux conversations, la seconde est lue « menace » sans simulation : non mesurable à l\'étape 2 (sans état), jamais un arrêt affiché (revue : fils non chaînés)', async () => {
    const d = await demande(2);
    const d1 = await humaine(d, 0, h(30));
    await simule(d, 0, d1, { rang: 1 });
    await decide(d, 1, { motif: 'menace', le: h(25) });
    assert.deepEqual(resume(await parcoursDe(d)), ['nonMesurable', 1, 2, 'sansEtat']);
  });

  it('B10 rangs_du_fil 3 avec les rangs 1 et 2 seulement : non mesurable au-delà de l\'étape 2', async () => {
    const d = await demande();
    const d1 = await humaine(d, 0, h(30));
    await simule(d, 0, d1, { rang: 1, rangs: 3 });
    await simule(d, 0, d1, { rang: 2, rangs: 3 });
    assert.deepEqual(resume(await parcoursDe(d)), ['nonMesurable', 2, 3, 'nonSimulee']);
  });

  it('B11 rang 2 manquant avant un « laissé » au rang 3 : non mesurable au-delà de l\'étape 1, jamais un arrêt', async () => {
    const d = await demande();
    const d1 = await humaine(d, 0, h(30));
    await simule(d, 0, d1, { rang: 1, rangs: 3 });
    await simule(d, 0, d1, { rang: 3, rangs: 3, route: 'exception' });
    assert.deepEqual(resume(await parcoursDe(d)), ['nonMesurable', 1, 2, 'nonSimulee']);
  });

  it('B12 un fil_humain postérieur au dernier calcul : non mesurable ; antérieur : seul (mutant : condition retirée)', async () => {
    const apres = await demande();
    const a1 = await humaine(apres, 0, h(30));
    await simule(apres, 0, a1, { rang: 1, le: h(10) });
    await humaine(apres, 0, h(5));
    assert.deepEqual(resume(await parcoursDe(apres)), ['nonMesurable', 1, 2, 'nonSimulee']);
    const avant = await demande();
    const b1 = await humaine(avant, 0, h(30));
    await simule(avant, 0, b1, { rang: 1, le: h(10) });
    await humaine(avant, 0, h(15));
    assert.deepEqual(resume(await parcoursDe(avant)), ['seul', 1, null, null]);
  });

  it('B13 lecture T6 puis fil_humain postérieur : non mesurable au-delà de l\'étape 1 ; sans reprise : seul', async () => {
    const reprise = await demande();
    await decide(reprise, 0, { motif: 'modele', le: h(20), route: 'modele_brow_x', code: 'T6' });
    await humaine(reprise, 0, h(5));
    assert.deepEqual(resume(await parcoursDe(reprise)), ['nonMesurable', 1, 2, 'nonSimulee']);
    const seule = await demande();
    await decide(seule, 0, { motif: 'modele', le: h(20), route: 'modele_brow_x', code: 'T6' });
    assert.deepEqual(resume(await parcoursDe(seule)), ['seul', 1, null, null]);
  });

  it('B14 rangs_du_fil = 8 avec 8 rangs répondus : non mesurable au-delà de l\'étape 8 (RANG_MAX)', async () => {
    const d = await demande();
    const d1 = await humaine(d, 0, h(30));
    for (let rang = 1; rang <= 8; rang += 1) await simule(d, 0, d1, { rang, rangs: 8 });
    assert.deepEqual(resume(await parcoursDe(d)), ['nonMesurable', 8, 9, 'plafond']);
  });

  it('B15 concordance : les étapes simulées d\'une demande sont exactement les cartes de simulation de lireCartes sur ses conversations (versions, masque du rang 1 sans réponse)', async () => {
    const d = await demande(3);
    const d1 = await humaine(d, 0, h(30));
    await simule(d, 0, d1, { rang: 1, version: 'v1' });
    await simule(d, 0, d1, { rang: 1, version: 'v2', motif: 'modele', le: h(9) });
    await simule(d, 0, d1, { rang: 2, version: 'v1', route: 'exception', motif: 'menace', rangs: 2 });
    // Décision élargie (première décision autre que fil_humain) : son rang 1 sans réponse est masqué par les cartes comme par la lecture.
    const d2 = await decide(d, 1, { motif: 'intention_autre_sav_sans_flux', le: h(25) });
    await simule(d, 1, d2, { rang: 1, reponseLe: null });
    // Troisième conversation : le calcul le plus ancien du rang 1 est répondu, le plus récent ne l'est pas. Dédoublonner PUIS masquer : le rang n'existe pas (mutant : masque avant le choix).
    const d3 = await decide(d, 2, { motif: 'intention_autre_sav_sans_flux', le: h(24) });
    await simule(d, 2, d3, { rang: 1, version: 'v1', le: h(12) });
    await simule(d, 2, d3, { rang: 1, version: 'v2', le: h(5), reponseLe: null });
    // Une version par demande (tranche 1) : l'onglet lit la version du calcul le plus récent de la demande (v2) ; les cartes, elles, montrent encore chaque rang de chaque
    // version (le rang 2 de v1 y figure, jamais dans l'onglet : un rang chaîné ne se lit pas avec un rang d'une autre version).
    const cartes = (await lireCartes(b2.db, d.fils)).filter((c) => c.cible.genre === 'simulation' && c.versionRouteur === 'v2').map((c) => `${c.rang}|${c.motif}`).sort();
    const etapes = parcoursLu(await parcoursBrut(d)).etapes.filter((e) => e.decision.source === 'simulation').map((e) => `${e.rang}|${e.decision.motif}`).sort();
    assert.deepEqual(etapes, cartes);
    assert.deepEqual(etapes, ['1|modele']);
    // Écart connu et borné (suivi de tasks/todo.md) : la page montre en plus les rangs des versions plus anciennes ; l'onglet n'en lit qu'une par demande. Rien d'autre ne diffère.
    const toutes = (await lireCartes(b2.db, d.fils)).filter((c) => c.cible.genre === 'simulation').map((c) => `${c.rang}|${c.motif}|${c.versionRouteur}`).sort();
    assert.deepEqual(toutes.filter((x) => !x.endsWith('|v2')), ['2|menace|v1']);
  });

  it('B17 un message de la cliente après un rang supérieur à 1 sans réponse de l\'équipe : non mesurable ; message antérieur : seul (mutant : seconde condition de suite retirée)', async () => {
    const apres = await demande();
    const a1 = await humaine(apres, 0, h(30));
    await simule(apres, 0, a1, { rang: 1 });
    await simule(apres, 0, a1, { rang: 2, le: h(10), reponseLe: null });
    await b2.db.update(s.fils).set({ dernierMessageLe: h(5) }).where(eq(s.fils.id, apres.fils[0]!));
    assert.deepEqual(resume(await parcoursDe(apres)), ['nonMesurable', 2, 3, 'nonSimulee']);
    const avant = await demande();
    const b1 = await humaine(avant, 0, h(30));
    await simule(avant, 0, b1, { rang: 1 });
    await simule(avant, 0, b1, { rang: 2, le: h(10), reponseLe: null });
    await b2.db.update(s.fils).set({ dernierMessageLe: h(15) }).where(eq(s.fils.id, avant.fils[0]!));
    assert.deepEqual(resume(await parcoursDe(avant)), ['seul', 2, null, null]);
  });

  it('B18 une étape qui ouvre une fiche de validation humaine arrête le parcours (cause validation), lue en base comme en pur', async () => {
    const d = await demande();
    await b2.db.insert(s.decisions).values({
      passageId, filId: d.fils[0]!, messageGmail: 'm-lot0-validation', versionRouteur: 'v-test', route: 'flux_3', routeAujourdhui: 'flux_3', codeMessage: null,
      actions: ['rattachement_pieces', 'fiche_validation_humaine'], motif: 'pieces_rattachees', regle: '§test', urgente: false, dossierId: d.id, decideLe: h(20),
    });
    assert.deepEqual(resume(await parcoursDe(d)), ['arrete', 1, 1, 'validation']);
  });

  // --- Lot 3, tranche 1 : mesure honnête, lue en base ---
  const rangsChaines = async (rangs: Parameters<typeof simule>[3][]) => {
    const d = await demande();
    const d1 = await humaine(d, 0, h(30));
    for (const r of rangs) await simule(d, 0, d1, r);
    return parcoursDe(d);
  };

  it('B19 une version par demande : un rang 1 de v1 et un rang 2 de v2 ne se lisent jamais ensemble (non mesurable dès l\'étape 1) ; les deux de v2 : seul', async () => {
    assert.deepEqual(resume(await rangsChaines([{ rang: 1, version: 'v1', le: h(10) }, { rang: 2, version: 'v2', le: h(5) }])), ['nonMesurable', 0, 1, 'nonSimulee']);
    assert.deepEqual(resume(await rangsChaines([{ rang: 1, version: 'v2', le: h(6) }, { rang: 2, version: 'v2', le: h(5) }])), ['seul', 2, null, null]);
  });

  it('B20 une conversation qui n\'a de lignes qu\'à une autre version est un trou, jamais un repli sur sa décision réelle', async () => {
    const d = await demande(2);
    const a = await humaine(d, 0, h(30));
    await simule(d, 0, a, { rang: 1, version: 'v2', le: h(5) });
    const b = await decide(d, 1, { motif: 'modele', le: h(28), route: 'modele_brow_x', code: 'T6' });
    await simule(d, 1, b, { rang: 1, version: 'v1', le: h(10) });
    assert.deepEqual(resume(await parcoursDe(d)), ['nonMesurable', 1, 2, 'nonSimulee']);
    // Une conversation jamais simulée garde son repli (décision réelle lue, concordante) : seul.
    const e = await demande(2);
    const e1 = await humaine(e, 0, h(30));
    await simule(e, 0, e1, { rang: 1, version: 'v2', le: h(5) });
    await decide(e, 1, { motif: 'modele', le: h(28), route: 'modele_brow_x', code: 'T6' });
    assert.deepEqual(resume(await parcoursDe(e)), ['nonMesurable', 1, 2, 'sansEtat'], 'fils non chaînés : jamais seul');
  });

  it('B25 revue : deux conversations d\'un même dossier, chacune simulée au rang 1, concordante et chaînée : jamais « seul » (mutant : garde entre conversations retirée)', async () => {
    const d = await demande(2);
    const d1 = await humaine(d, 0, h(30));
    await simule(d, 0, d1, { rang: 1, code: 'T11', faitsNonDates: false });
    const d2 = await humaine(d, 1, h(25));
    await simule(d, 1, d2, { rang: 1, code: 'T11', faitsNonDates: false });
    assert.deepEqual(resume(await parcoursDe(d)), ['nonMesurable', 1, 2, 'sansEtat']);
    const bilan = await lireBilanSimule(b2.db, null);
    assert.ok(bilan.issues.seul < bilan.total, 'le bilan par la requête du vrai chemin ne compte pas cette demande seule');
  });

  it('B21 un rang > 1 sans état du précédent (etat_simule nul) est non mesurable à cette étape ; avec état : seul (mutant : colonne ignorée)', async () => {
    assert.deepEqual(resume(await rangsChaines([{ rang: 1 }, { rang: 2, etat: null }])), ['nonMesurable', 1, 2, 'sansEtat']);
    assert.deepEqual(resume(await rangsChaines([{ rang: 1 }, { rang: 2 }])), ['seul', 2, null, null]);
    // Le rang 1 n'a pas d'état précédent à prouver.
    assert.deepEqual(resume(await rangsChaines([{ rang: 1, etat: null }])), ['seul', 1, null, null]);
  });

  it('B22 fait modifiable non daté : faits_non_dates vrai ou nul = non mesurable à cette étape ; faux = comptée (mutant : colonne ignorée)', async () => {
    assert.deepEqual(resume(await rangsChaines([{ rang: 1, faitsNonDates: true }])), ['nonMesurable', 0, 1, 'faitsNonDates']);
    assert.deepEqual(resume(await rangsChaines([{ rang: 1, faitsNonDates: null }])), ['nonMesurable', 0, 1, 'faitsNonDates']);
    assert.deepEqual(resume(await rangsChaines([{ rang: 1 }, { rang: 2, faitsNonDates: true }])), ['nonMesurable', 1, 2, 'faitsNonDates']);
  });

  it('B23 jugement de l\'équipe : divergence = arrêt à cette étape (les suivantes ne comptent pas) ; non comparable et non jugé = non mesurable ; concordant = comptée', async () => {
    assert.deepEqual(resume(await rangsChaines([{ rang: 1 }, { rang: 2, ecart: 'autre_reponse' }, { rang: 3, faitsNonDates: true }])), ['diverge', 2, 2, 'divergence']);
    for (const ecart of ['ticket_manquant', 'ticket_en_trop', 'laisse_mais_automatisable', 'rien_mais_equipe_a_repondu'] as const) {
      assert.equal((await rangsChaines([{ rang: 1, ecart }])).cause, 'divergence', ecart);
    }
    assert.deepEqual(resume(await rangsChaines([{ rang: 1, ecart: 'non_comparable' }])), ['nonMesurable', 0, 1, 'nonComparable']);
    assert.deepEqual(resume(await rangsChaines([{ rang: 1, ecart: null }])), ['nonMesurable', 0, 1, 'nonJugee']);
    assert.deepEqual(resume(await rangsChaines([{ rang: 1, ecart: 'concordant' }])), ['seul', 1, null, null]);
  });

  it('B23b une étape dite GRAVE par le juge v2 n\'est jamais « traitée seule » : concordante d\'après l\'écart v1, elle diverge (simulation et décision) ; le jugement suivant, moins grave, la rend au compte', async () => {
    const grave = { versionJuge: 'juge-v2', verdictJuge: 'meme_processus', ecart: 'concordant' as const, codeEquipe: 'T19', gestesEquipe: [] as string[], substantielle: true, theme: 'sans_objet', issueEquipe: 'information', issueService: 'information', gravite: 'divergence_grave' as const, causeGravite: 'reponse_a_cote' as const };
    // Simulation : concordante (v1), puis jugée grave par le juge v2.
    const d = await demande();
    const d1 = await humaine(d, 0, h(30));
    await simule(d, 0, d1, { rang: 1 });
    assert.deepEqual(resume(await parcoursDe(d)), ['seul', 1, null, null], 'avant le juge v2');
    const [sim] = await b2.db.select({ id: simulations.id }).from(simulations).where(eq(simulations.filId, d.fils[0]!));
    await b2.db.insert(concordances).values({ simulationId: sim!.id, ...grave, jugeLe: new Date(Date.now() + 60_000) });
    assert.deepEqual(resume(await parcoursDe(d)), ['diverge', 1, 1, 'divergence'], 'grave : jamais « seul »');
    // Une gravité plus légère au jugement suivant (le dernier jugement fait foi) : l'étape est de nouveau comptée.
    await b2.db.insert(concordances).values({ simulationId: sim!.id, ...grave, versionJuge: 'juge-v3', gravite: 'meme_issue', causeGravite: 'meme_code', jugeLe: new Date(Date.now() + 120_000) });
    assert.deepEqual(resume(await parcoursDe(d)), ['seul', 1, null, null], 'le dernier jugement n\'est plus grave');
    // Décision lue (sans simulation) : même règle.
    const r = await demande();
    const r1 = await decide(r, 0, { motif: 'modele', le: h(30), route: 'modele_brow_x', code: 'T1' });
    assert.equal((await parcoursDe(r)).issue, 'seul');
    await b2.db.insert(concordances).values({ decisionId: r1, ...grave, jugeLe: new Date(Date.now() + 60_000) });
    assert.equal((await parcoursDe(r)).issue, 'diverge', 'décision grave : jamais « seul »');
    const parLigne = lireParcours(parcoursLu(await parcoursBrut(r)));
    assert.equal(parLigne.etape, 1);
  });

  it('B24 le dernier jugement fait foi (un jugement plus récent remplace l\'ancien) ; une réclamation lue en base reste à part', async () => {
    const d = await demande();
    const d1 = await humaine(d, 0, h(30));
    await simule(d, 0, d1, { rang: 1, ecart: 'autre_reponse' });
    const [sim] = await b2.db.select({ id: simulations.id }).from(simulations).where(eq(simulations.filId, d.fils[0]!));
    await b2.db.insert(concordances).values({ simulationId: sim!.id, versionJuge: 'juge-test-2', verdictJuge: 'meme_processus', ecart: 'concordant', jugeLe: new Date(Date.now() + 60_000) });
    assert.deepEqual(resume(await parcoursDe(d)), ['seul', 1, null, null]);
    const r = await demande();
    const r1 = await humaine(r, 0, h(30));
    await simule(r, 0, r1, { rang: 1 });
    await b2.sql`update simulations set actions = '["F1"]'::jsonb, route = 'flux_1_C', route_aujourdhui = 'flux_1_C', code_message = null where decision_id = ${r1}`;
    assert.deepEqual(resume(await parcoursDe(r)), ['reclamationOuverte', 1, null, null]);
  });

  it('B16 lireBilanSimule égale la somme des issues de lireLignesSimulees sur toutes les pages', async () => {
    const bilan = await lireBilanSimule(b2.db, null);
    const issues = { seul: 0, reclamationOuverte: 0, arrete: 0, diverge: 0, nonMesurable: 0, pasSimulee: 0 };
    let page = 1;
    for (;;) {
      const { lignes, suivante } = await lireLignesSimulees(b2.db, null, page);
      for (const l of lignes) issues[l.parcours.issue] += 1;
      if (!suivante) break;
      page += 1;
    }
    assert.deepEqual(bilan.issues, issues);
    assert.equal(bilan.total, Object.values(issues).reduce((x, y) => x + y, 0));
    assert.ok(bilan.total >= 8);
  });
});

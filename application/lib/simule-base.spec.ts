// Onglet « Simulé » sur une vraie base (lot L3) : le compte de l'onglet est une requête SQL indépendante, la décision simulée de chaque demande suit la règle
// (simulation du rang le plus récent, sinon dernière décision qui a vraiment lu le message, sinon « pas encore simulée »), les e-mails ignorés, les rejeux
// et les décisions de l'exécuteur n'y comptent pas, et les comptes des quatre onglets existants ne bougent pas. Données synthétiques.
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée (node store/migrer.ts) ; sans elle, ce fichier ne fait rien. Tables vidées au début.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { simulations } from '../../store/schema-simulations.ts';
import { compterDemandes } from './demandes-base.ts';
import { lireBilanSimule, lireLignesSimulees } from './simule-base.ts';
import { genreSimule } from './simule.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-13T14:00:00Z');
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);

let base: Base;
const ids: Record<string, number> = {};

describe('onglet « Simulé » en base (lot L3)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, simulations, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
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
      return x!.id;
    };
    const simulation = async (d: { filId: string }, decisionId: number, o: { rang: number; motif: string; route?: typeof s.decisions.$inferInsert['route']; aujourdhui?: typeof s.decisions.$inferInsert['route']; code?: typeof s.decisions.$inferInsert['codeMessage']; version?: string; le?: Date; reponseLe?: Date }) => {
      await db.insert(simulations).values({
        decisionId, filId: d.filId, rang: o.rang, rangsDuFil: o.rang, messageGmail: `sim-${d.filId}-${o.rang}`, contexteEquipeRetire: o.rang > 1, versionOmbre: o.version ?? 'v-ombre', passageId: p!.id,
        route: o.route ?? 'exception', routeAujourdhui: o.aujourdhui ?? o.route ?? 'exception', codeMessage: o.code ?? null, actions: [], urgente: false, motif: o.motif, regle: '§test', prenomPresent: false,
        etape: 'fin', sansClassifieur: false, source: 'chaine', calculeLe: o.le ?? h(10), reponseEquipeLe: o.reponseLe ?? null,
      });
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
      where exists (select 1 from decisions x where x.dossier_id = dd.id and x.version_routeur not like '%-rejeu' and x.message_gmail !~ '^(envoi|ticket|decision|manuel|attente):')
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

  it('chaque demande a la décision simulée de la règle : simulation du rang le plus récent, sinon décision qui a lu, sinon pas encore simulée', async () => {
    const { lignes } = await lireLignesSimulees(base.db, null, 1);
    const de = (nom: string) => lignes.find((x) => x.id === ids[nom])!.decision;
    assert.deepEqual([de('repond')?.source, genreSimule(de('repond'))], ['decision', 'repond']);
    assert.equal(genreSimule(de('reclamation')), 'reclamation');
    // Lot 5 : la décision lue est T15 (l'exception `attente:` de l'exécuteur n'en est pas une), rangée « attente », jamais « répond ».
    assert.deepEqual([de('attente')?.source, de('attente')?.code, genreSimule(de('attente'))], ['decision', 'T15', 'attente']);
    assert.equal(de('sansModele')?.motif, 'intention_facture_sans_flux');
    assert.deepEqual([de('simulationSeule')?.source, de('simulationSeule')?.code, genreSimule(de('simulationSeule'))], ['simulation', 'T1', 'repond']);
    // Rang 2 (menace, calcul le plus récent) : ni le rang 1, ni l'ancien calcul du rang 2.
    assert.deepEqual([de('rangRecent')?.source, de('rangRecent')?.motif], ['simulation', 'menace']);
    assert.deepEqual([de('deuxFils')?.source, de('deuxFils')?.code, genreSimule(de('deuxFils'))], ['simulation', 'T1', 'repond']);
    assert.equal(de('pasSimulee'), null);
    assert.equal(genreSimule(de('rien')), 'rien');
    assert.equal(de('lectureAvantFilHumain')?.motif, 'intention_autre_sav_sans_flux');
    assert.deepEqual([de('fermee')?.route, de('fermee')?.aujourdhui], ['modele_brow_x', 'exception']);
  });

  it('les trois comptes et la répartition par raison correspondent aux demandes ; une demande laissée n\'est comptée que dans une raison', async () => {
    const b = await lireBilanSimule(base.db, null);
    assert.deepEqual(b.comptes, { repond: 3, attente: 1, reclamation: 1, laisse: 4, rien: 1, pasSimulee: 1 });
    assert.equal(Object.values(b.comptes).reduce((x, y) => x + y, 0), b.total);
    assert.equal(Object.values(b.raisons).reduce((x, y) => x + y, 0), b.comptes.laisse);
    assert.equal(b.raisons.sans_modele, 2);
    assert.equal(b.raisons.sensible, 1);
    assert.equal(b.raisons.fermee, 1);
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
      etape: 'fin', sansClassifieur: false, source: 'chaine', calculeLe: h(4), reponseEquipeLe: null,
    });
    const ligne = (await lireLignesSimulees(db, null, 1)).lignes.find((l) => l.id === d!.id)!;
    assert.deepEqual([ligne.decision?.source, ligne.decision?.motif, genreSimule(ligne.decision)], ['decision', 'intention_autre_sav_sans_flux', 'laisse']);
    // Avec la réponse de l'équipe en face, la simulation redevient la décision de l'onglet (elle remplace alors la décision sur la page).
    await base.sql`update simulations set reponse_equipe_le = ${h(3).toISOString()} where message_gmail = 'sim-elargi'`;
    const apres = (await lireLignesSimulees(db, null, 1)).lignes.find((l) => l.id === d!.id)!;
    assert.deepEqual([apres.decision?.source, genreSimule(apres.decision)], ['simulation', 'repond']);
    await base.sql`delete from simulations where message_gmail = 'sim-elargi'`;
    await base.sql`delete from dossiers_fils where dossier_id = ${d!.id}`;
    await base.sql`delete from decisions where dossier_id = ${d!.id}`;
    await base.sql`delete from dossiers where id = ${d!.id}`;
  });

  it('décision orpheline (sans dossier) sur un fil de la demande : sa simulation est lue, comme sur la page du dossier (mutant : lire par dossier seul)', async () => {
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
      route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [], urgente: false, motif: 'intention_autre_sav_sans_flux', regle: '§test', prenomPresent: false,
      etape: 'fin', sansClassifieur: false, source: 'chaine', calculeLe: h(4), reponseEquipeLe: h(20),
    });
    const ligne = (await lireLignesSimulees(db, null, 1)).lignes.find((l) => l.id === d!.id)!;
    assert.deepEqual([ligne.decision?.source, ligne.decision?.motif, genreSimule(ligne.decision)], ['simulation', 'intention_autre_sav_sans_flux', 'laisse']);
    // Une décision orpheline d'un autre fil (non rattaché à la demande) n'y entre jamais.
    await db.insert(s.fils).values({ id: 'fil-etranger', etat: 'AUTO' });
    await db.insert(s.decisions).values({ ...base1, filId: 'fil-etranger', messageGmail: 'm-etr', motif: 'modele', route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T6', dossierId: null, decideLe: h(1) });
    const encore = (await lireLignesSimulees(db, null, 1)).lignes.find((l) => l.id === d!.id)!;
    assert.equal(encore.decision?.motif, 'intention_autre_sav_sans_flux');
    assert.ok(!(await lireLignesSimulees(db, null, 1)).lignes.some((l) => l.decision?.motif === 'modele' && l.id === d!.id));
    await base.sql`delete from simulations where message_gmail = 'sim-orph'`;
    await base.sql`delete from decisions where fil_id in ('fil-orphelin', 'fil-etranger')`;
    await base.sql`delete from dossiers_fils where dossier_id = ${d!.id}`;
    await base.sql`delete from dossiers where id = ${d!.id}`;
  });

  it('le filtre Sujet s\'applique aux comptes et aux lignes, comme aux autres onglets', async () => {
    const b = await lireBilanSimule(base.db, 'facture');
    assert.equal(b.total, 1);
    assert.equal(b.comptes.laisse, 1);
    const { lignes } = await lireLignesSimulees(base.db, 'facture', 1);
    assert.deepEqual(lignes.map((x) => x.id), [ids.sansModele]);
  });

  // Garde réelle de « aucun groupe de plus » : lib/demandes-base.spec.ts passe sans changement et GroupeDemandes n'a pas de clé `simule` ; ici, les clés et la somme.
  it('les comptes des quatre onglets (et « Autres ») gardent leurs cinq clés et couvrent chaque demande une seule fois : l\'onglet Simulé n\'ajoute aucun groupe', async () => {
    const avec = await compterDemandes(base.db, null, MAINTENANT);
    await base.sql`delete from simulations`;
    const sans = await compterDemandes(base.db, null, MAINTENANT);
    assert.deepEqual(avec, sans);
    assert.deepEqual(Object.keys(avec).sort(), ['aVous', 'attente', 'autre', 'reglees', 'traitees']);
    // Une demande n'a qu'un groupe : la somme des groupes est le nombre de demandes hors e-mails ignorés (15 demandes, une ignorée), quel que soit l'onglet Simulé.
    const [{ n }] = await base.sql`
      select count(*)::int as n from dossiers dd
      where not (exists (select 1 from decisions x where x.dossier_id = dd.id and x.version_routeur not like '%-rejeu')
        and not exists (select 1 from decisions y where y.dossier_id = dd.id and y.version_routeur not like '%-rejeu' and y.motif not like 'exclusion\\_%'))` as { n: number }[];
    assert.equal(n, 14);
    assert.equal(Object.values(avec).reduce((x, y) => x + y, 0), n);
  });
});

// Affichage « Par cliente » sur une vraie base : une cliente sur deux adresses rattachées au même client Shopify forme une seule cliente, sans
// identité chaque adresse est la sienne, une demande sans adresse reste seule ; tri des clientes et ordre du temps en base ; historique hors du
// segment ; borne par clientes entières ; concordance de la clé SQL (cleClienteEnBase) avec sa version fonction (cleClienteBase).
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée (node store/migrer.ts) ; sans elle, ce fichier ne fait rien. Tables vidées au début.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { BORNE_PAR_CLIENTE, HISTORIQUE_MAX, cleClienteEnBase, compterDemandes, etatsParEmpreintes, groupesDesDemandes, lireDemandes, lireDemandesParCliente, requeteClientesDuSegment } from './demandes-base.ts';
import { cleClienteBase, regrouperParCliente } from './demandes-clientes.ts';
import { comptesDesDemandes, demandesVisibles, nonReglees } from './demandes-etat.ts';
import { clientParEmpreinte, lecteurSql } from '../../store/vue-client.ts';
import { marquerTraitee } from '../../store/traitement.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-15T14:00:00Z');
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);
const E1 = '1'.repeat(64);
const E2 = '2'.repeat(64);
const E3 = '3'.repeat(64);

let base: Base;
const ids: Record<string, number> = {};

describe('affichage par cliente en base', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: h(50), fin: h(50), comptes: {} }).returning();
    let n = 0;
    // Une demande « à vous de répondre » (exception du routeur du jour), ou réglée (close), lue à `le`.
    const demande = async (nom: string, o: { client: string | null; le: number; commande?: string; identite?: { id: string | null; par: 'adresse' | 'nom' | 'commande' }; close?: boolean; spam?: boolean }) => {
      n += 1;
      const filId = `fil-c${n}`;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const [d] = await db.insert(s.dossiers).values({
        demandeurHache: o.client, commande: o.commande ?? null, etat: o.close ? 'CLOS' : 'AUTO', ouvertLe: h(o.le + 1), majLe: h(o.le), closLe: o.close ? h(o.le) : null,
      }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      await db.insert(s.decisions).values({
        passageId: p!.id, filId, messageGmail: `m-c${n}`, versionRouteur: 'v-test', route: o.spam || o.close ? 'aucune_action' : 'exception', routeAujourdhui: o.spam || o.close ? 'aucune_action' : 'exception',
        codeMessage: null, actions: [], motif: o.spam ? 'exclusion_spam' : o.close ? 'aucune_action_requise' : 'formulaire_non_conforme', regle: '§test', urgente: false, intentionA: 'suivi_colis',
        dossierId: d!.id, decideLe: h(o.le), demandeurHache: o.client, numeroRetenu: o.commande ?? null,
        clientShopifyId: o.identite?.id ?? null, retrouvePar: o.identite?.par ?? null,
      });
      ids[nom] = d!.id;
    };
    // Cliente A : deux adresses, deux commandes, le même client Shopify (adresse, puis n° cité au même nom) ; une demande réglée en historique.
    await demande('a1', { client: E1, le: 30, commande: '#15400', identite: { id: '42', par: 'adresse' } });
    await demande('a2', { client: E2, le: 2, commande: '#15211', identite: { id: '42', par: 'commande' } });
    await demande('a3', { client: E2, le: 200, commande: '#14002', close: true });
    // Cliente B : sans identité.
    await demande('b1', { client: E3, le: 10 });
    await demande('spam', { client: E3, le: 1, spam: true });
    // Cliente H : une demande à vous, et 22 réglées : l'historique en lit 20, le compte en dit 22.
    await demande('h1', { client: 'd'.repeat(64), le: 40 });
    for (let i = 0; i < 22; i++) await demande(`h-reglee-${i}`, { client: 'd'.repeat(64), le: 300 + i, close: true });
    // Deux demandes sans adresse lisible : jamais réunies.
    await demande('n1', { client: null, le: 5 });
    await demande('n2', { client: null, le: 6 });
  });
  after(async () => { await base?.sql.end(); });

  it('deux adresses du même client Shopify : une seule cliente ; sans identité ou sans adresse : chacune la sienne', async () => {
    const l = await lireDemandesParCliente(base.db, 'aVous', null, MAINTENANT, 'recentes');
    assert.equal(l.clientes, 5);
    assert.equal(l.coupe, false);
    const g = regrouperParCliente(l.segment, l.historique, 'recentes', {}, l.totaux);
    assert.deepEqual(g.map((x) => x.demandes.map((d) => d.id)), [[ids.a1!, ids.a2!], [ids.n1!], [ids.n2!], [ids.b1!], [ids.h1!]]);
    assert.equal(g[0]!.cle, 's:42');
    assert.equal(g[0]!.commandes, 2);
    assert.ok(!l.segment.some((d) => d.id === ids.spam), 'e-mail ignoré hors de la liste');
  });
  it('tri « en attente depuis le plus longtemps » : celle qui attend depuis le plus longtemps d’abord, en base comme dans les cartes', async () => {
    const l = await lireDemandesParCliente(base.db, 'aVous', null, MAINTENANT, 'attente');
    assert.deepEqual(l.segment.map((d) => d.id), [ids.h1, ids.a1, ids.b1, ids.n2, ids.n1, ids.a2], 'demandes lues dans l’ordre du tri');
    const g = regrouperParCliente(l.segment, l.historique, 'attente', {}, l.totaux);
    assert.deepEqual(g.map((x) => x.demandes[0]!.id), [ids.h1, ids.a1, ids.b1, ids.n2, ids.n1]);
  });
  it('historique : ses autres demandes, réglées comprises, jamais celles de la carte', async () => {
    const l = await lireDemandesParCliente(base.db, 'aVous', null, MAINTENANT, 'recentes');
    const [a] = regrouperParCliente(l.segment, l.historique, 'recentes', {}, l.totaux);
    assert.deepEqual(a!.historique.map((d) => [d.id, d.groupe]), [[ids.a3, 'reglees']]);
    assert.equal(a!.historiqueTotal, 1);
    const h = regrouperParCliente(l.segment, l.historique, 'recentes', {}, l.totaux).find((x) => x.demandes[0]!.id === ids.h1)!;
    assert.equal(h.historique.length, HISTORIQUE_MAX, 'les 20 plus récentes lues');
    assert.equal(h.historiqueTotal, 22, 'le compte dit les 22, même replié');
    assert.deepEqual(h.historique.map((d) => d.id), [...h.historique.map((d) => d.id)].sort((x, y) => y - x), 'dans l’ordre du temps : la plus ancienne (id le plus grand ici) d’abord');
  });
  it('concordance : la clé SQL est celle de cleClienteBase pour chaque demande', async () => {
    const lues = await base.db.select({ id: s.dossiers.id, client: s.dossiers.demandeurHache, cle: cleClienteEnBase }).from(s.dossiers);
    for (const d of lues) {
      const derniere = d.client === null ? null : (await base.db.select({ id: s.decisions.clientShopifyId, par: s.decisions.retrouvePar, le: s.decisions.decideLe }).from(s.decisions)
        .where(eq(s.decisions.demandeurHache, d.client))).filter((x) => x.par !== null).sort((x, y) => y.le.getTime() - x.le.getTime())[0];
      assert.equal(d.cle, cleClienteBase({ empreinte: d.client, idIdentite: derniere?.id ?? null, demande: d.id }), `demande ${d.id}`);
    }
  });
  it(`borne : des clientes entières jusqu’à ${BORNE_PAR_CLIENTE} demandes, la coupe signalée`, async () => {
    const db = base.db;
    // Autres demandes : demandes sans décision (date : maj_le). BORNE - 2 clientes d'une demande, puis une cliente de trois demandes plus anciennes.
    const lignes = Array.from({ length: BORNE_PAR_CLIENTE - 2 }, (_, i) => ({ demandeurHache: `f${String(i).padStart(63, '0')}`, etat: 'AUTO' as const, ouvertLe: h(300), majLe: h(1 + i / 100) }));
    lignes.push(...[0, 1, 2].map((i) => ({ demandeurHache: 'e'.repeat(64), etat: 'AUTO' as const, ouvertLe: h(300), majLe: h(20 + i) })));
    await db.insert(s.dossiers).values(lignes);
    const l = await lireDemandesParCliente(db, 'autre', null, MAINTENANT, 'recentes');
    assert.equal(l.clientes, BORNE_PAR_CLIENTE - 1);
    assert.equal(l.coupe, true);
    assert.equal(l.segment.length, BORNE_PAR_CLIENTE - 2, 'la cliente de trois demandes n’est pas coupée en deux : elle est laissée entière');
    assert.ok(!l.segment.some((d) => d.client === 'e'.repeat(64)));
  });
});

// Spec « états et filtres », lot A : filtre « Demandes non réglées », comptes filtrés, bilan par cliente et par adresse, tri « nombre », sur une vraie
// base et par les vrais lecteurs (lireDemandes, compterDemandes, lireDemandesParCliente). L'état « réglée » du cas (f) est posé par le verbe
// marquerTraitee, jamais par un insert dans exceptions_traitees.
const GROUPES = ['aVous', 'attente', 'traitees', 'reglees', 'autre'] as const;
type G = (typeof GROUPES)[number];
const cl = (c: string) => c.repeat(64);
const ef: Record<string, number> = {}; // demandes
const efDec: Record<string, number> = {}; // décision de chaque demande

describe('état par cliente et filtre « Demandes non réglées » en base', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, envois_manuels, tickets, brouillons, alertes, dossiers, dossiers_fils, exceptions_traitees, journal_reglages restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: h(50), fin: h(50), comptes: {} }).returning();
    let n = 0;
    // Une demande de la cliente `client` dans le groupe `g`, lue à h(le) : aVous = exception du routeur ; attente = réponse de l'équipe partie
    // après ; traitees = réclamation Futurlog ouverte par le service ; reglees = close ; autre = rien à faire.
    // `o.ambigu` : un envoi de l'équipe d'issue inconnue (règle 1 : « À vous de répondre », même close) ; `o.spam` : un e-mail ignoré (exclusion_spam).
    const demande = async (nom: string, client: string, g: G, le: number, identite?: string, intention = 'suivi_colis', o: { ambigu?: boolean; spam?: boolean } = {}) => {
      n += 1;
      const filId = `fil-e${n}`;
      await db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
      const close = g === 'reglees';
      const [d] = await db.insert(s.dossiers).values({ demandeurHache: client, etat: close ? 'CLOS' : 'AUTO', ouvertLe: h(le + 1), majLe: h(le), closLe: close ? h(le) : null }).returning();
      await db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
      const route = g === 'aVous' ? 'exception' : 'aucune_action';
      const [x] = await db.insert(s.decisions).values({
        passageId: p!.id, filId, messageGmail: `m-e${n}`, versionRouteur: 'v-test', route, routeAujourdhui: route, codeMessage: null, actions: [],
        motif: o.spam ? 'exclusion_spam' : g === 'aVous' ? 'formulaire_non_conforme' : 'aucune_action_requise', regle: '§test', urgente: false, intentionA: intention,
        dossierId: d!.id, decideLe: h(le), demandeurHache: client, clientShopifyId: identite ?? null, retrouvePar: identite ? 'adresse' : null,
      }).returning();
      if (g === 'attente') await db.insert(s.envoisManuels).values({
        filId, dossierId: d!.id, auteur: 'equipe@example.test', messageGmail: `m-e${n}`, demandeurHache: 'h', empreinte: 'e', messageId: `<e${n}@example.test>`, statut: 'envoye', creeLe: h(le - 0.5), envoyeLe: h(le - 0.5),
      });
      if (o.ambigu) await db.insert(s.envoisManuels).values({
        filId, dossierId: d!.id, auteur: 'equipe@example.test', messageGmail: `m-e${n}`, demandeurHache: 'h', empreinte: 'e', messageId: `<e${n}@example.test>`, statut: 'ambigu', creeLe: h(le - 0.5),
      });
      if (g === 'traitees') await db.insert(s.tickets).values({ passageId: p!.id, decisionId: x!.id, commande: `#2${n}`, codeAction: 'F1', statut: 'cree', dossierId: d!.id });
      ef[nom] = d!.id;
      efDec[nom] = x!.id;
    };
    // (a) A : 1 à vous + 2 réglées : une seule non réglée.
    await demande('a1', cl('a'), 'aVous', 5); await demande('a2', cl('a'), 'reglees', 60); await demande('a3', cl('a'), 'reglees', 70);
    // (b) B : à vous + en attente + traitée : 3 non réglées ; ses demandes sont les plus anciennes (le tri « nombre » doit la remonter).
    await demande('b1', cl('b'), 'aVous', 40, undefined, 'produit_defectueux'); await demande('b2', cl('b'), 'attente', 41); await demande('b3', cl('b'), 'traitees', 42);
    // (c) C : à vous + autre : une seule non réglée.
    await demande('c1', cl('c'), 'aVous', 3); await demande('c2', cl('c'), 'autre', 4);
    // Bord : D a exactement 2 non réglées.
    await demande('d1', cl('d'), 'aVous', 6); await demande('d2', cl('d'), 'attente', 7);
    // (e) F : à vous + en attente + 3 réglées : son historique sous le filtre garde tout.
    await demande('f1', cl('f'), 'aVous', 8); await demande('f2', cl('f'), 'attente', 9);
    for (const i of [0, 1, 2]) await demande(`f-r${i}`, cl('f'), 'reglees', 100 + i);
    // Deux adresses du même client Shopify : 1 à vous sur chacune ; la cliente (clé s:77) en a 2.
    await demande('g1', cl('1'), 'aVous', 10, '77'); await demande('g2', cl('2'), 'aVous', 11, '77');
    // (f) E : deux exceptions lues il y a 48 h (avant l'horloge réelle : la marque du verbe, posée à now(), les suit).
    await demande('e1', cl('e'), 'aVous', 48); await demande('e2', cl('e'), 'aVous', 49);
    // K : une demande close dont l'envoi est d'issue inconnue (règle 1, avant la clôture : à vous de répondre) + une à vous : 2 non réglées.
    await demande('k1', cl('k'), 'reglees', 80, undefined, 'suivi_colis', { ambigu: true }); await demande('k2', cl('k'), 'aVous', 12);
    // Y : une à vous + un e-mail ignoré de la même adresse : 1 demande, partout.
    await demande('y1', cl('y'), 'aVous', 13); await demande('y-spam', cl('y'), 'autre', 14, undefined, 'suivi_colis', { spam: true });
  });
  after(async () => { await base?.sql.end(); });

  const clesRetenues = async (seuil: 2 | 3, g: G = 'aVous') =>
    new Set((await lireDemandesParCliente(base.db, g, null, MAINTENANT, 'recentes', { nonReglees: seuil })).segment.map((d) => d.cle));

  it('(a) 1 à vous + 2 réglées : pas retenue pour 2 ; (b) à vous + en attente + traitée : retenue pour 3 ; bord : exactement 2 retenue pour 2, pas pour 3', async () => {
    const deux = await clesRetenues(2);
    const trois = await clesRetenues(3);
    assert.ok(!deux.has(`e:${cl('a')}`), '(a) exclue');
    assert.ok(trois.has(`e:${cl('b')}`), '(b) retenue pour 3');
    assert.ok(deux.has(`e:${cl('d')}`), 'bord : 2 non réglées retenue pour 2 (>=)');
    assert.ok(!trois.has(`e:${cl('d')}`), 'bord : pas pour 3');
    assert.ok(deux.has('s:77'), 'deux adresses du même client Shopify : comptées ensemble');
    assert.deepEqual([...trois].sort(), [`e:${cl('b')}`]);
  });
  it('(c) une « autre demande » n’est pas comptée non réglée', async () => {
    assert.ok(!(await clesRetenues(2)).has(`e:${cl('c')}`));
    const l = await lireDemandesParCliente(base.db, 'aVous', null, MAINTENANT, 'recentes');
    assert.deepEqual(l.etats.get(`e:${cl('c')}`), { aVous: 1, enCours: 0, reglees: 0, autres: 1 });
    assert.deepEqual(l.etats.get(`e:${cl('b')}`), { aVous: 1, enCours: 2, reglees: 0, autres: 0 });
    assert.deepEqual(l.etats.get(`e:${cl('f')}`), { aVous: 1, enCours: 1, reglees: 3, autres: 0 });
  });
  it('(d) avec le filtre, les comptes des onglets égalent les lignes listées, par demande et par cliente', async () => {
    const comptes = await compterDemandes(base.db, null, MAINTENANT, { nonReglees: 2 });
    const sans = await compterDemandes(base.db, null, MAINTENANT);
    for (const g of GROUPES) {
      const parDemande = (await lireDemandes(base.db, g, null, MAINTENANT, 1, 'recentes', { nonReglees: 2 })).lignes;
      const parCliente = await lireDemandesParCliente(base.db, g, null, MAINTENANT, 'recentes', { nonReglees: 2 });
      assert.equal(comptes[g], parDemande.length, `onglet ${g}, par demande`);
      assert.equal(comptes[g], parCliente.segment.length, `onglet ${g}, par cliente`);
    }
    // Le filtre retire bien des demandes de chaque onglet concerné (A et C en « à vous », A en « réglées », C en « autre »).
    assert.deepEqual(sans, { aVous: 12, futurlog: 1, attente: 3, aConfirmer: 0, traitees: 0, reglees: 5, autre: 1 });
    assert.deepEqual(comptes, { aVous: 9, futurlog: 1, attente: 3, aConfirmer: 0, traitees: 0, reglees: 3, autre: 0 });
  });
  it('filtre et sujet : le filtre compte toutes les demandes de la cliente, le sujet ne restreint que les lignes', async () => {
    const sujet = 'produit_defectueux';
    const comptes = await compterDemandes(base.db, sujet, MAINTENANT, { nonReglees: 3 });
    assert.deepEqual(comptes, { aVous: 1, futurlog: 0, attente: 0, aConfirmer: 0, traitees: 0, reglees: 0, autre: 0 }, 'B retenue par ses 3 non réglées, une seule sur ce sujet');
    for (const g of GROUPES) {
      const lignes = (await lireDemandes(base.db, g, sujet, MAINTENANT, 1, 'recentes', { nonReglees: 3 })).lignes;
      assert.equal(comptes[g], lignes.length, `onglet ${g}`);
      assert.equal(comptes[g], (await lireDemandesParCliente(base.db, g, sujet, MAINTENANT, 'recentes', { nonReglees: 3 })).segment.length, `onglet ${g}, par cliente`);
    }
    assert.deepEqual((await lireDemandes(base.db, 'aVous', sujet, MAINTENANT, 1, 'recentes', { nonReglees: 3 })).lignes.map((l) => l.id), [ef.b1]);
  });
  it('(e) l’historique d’une cliente retenue ne perd aucune demande', async () => {
    const l = await lireDemandesParCliente(base.db, 'aVous', null, MAINTENANT, 'recentes', { nonReglees: 2 });
    const f = regrouperParCliente(l.segment, l.historique, 'recentes', {}, l.totaux).find((x) => x.cle === `e:${cl('f')}`)!;
    assert.deepEqual(f.historique.map((d) => d.id).sort(), [ef.f2, ef['f-r0'], ef['f-r1'], ef['f-r2']].sort());
    assert.equal(f.historiqueTotal, 4);
  });
  it('tri « nombre » : le plus de demandes non réglées d’abord, en base', async () => {
    const lignes = await requeteClientesDuSegment(base.db, 'aVous', null, MAINTENANT, 'nombre', 50);
    const l = await lireDemandesParCliente(base.db, 'aVous', null, MAINTENANT, 'nombre');
    const suite = lignes.map((x) => nonReglees(l.etats.get(x.cle)!));
    assert.equal(lignes[0]!.cle, `e:${cl('b')}`, 'B (3) d’abord, bien que ses demandes soient les plus anciennes');
    assert.deepEqual(suite, [...suite].sort((x, y) => y - x), 'jamais croissant');
    assert.deepEqual(lignes.map((x) => x.cumul), lignes.map((_, i) => lignes.slice(0, i + 1).reduce((t, y) => t + y.n, 0)), 'cumul dans cet ordre');
    const recentes = await requeteClientesDuSegment(base.db, 'aVous', null, MAINTENANT, 'recentes', 50);
    assert.notEqual(recentes[0]!.cle, `e:${cl('b')}`, 'témoin : l’ordre récent ne la met pas en tête');
  });
  it('bilan par adresse (carnet) : chaque adresse la sienne, une adresse sans demande à zéro', async () => {
    const m = await etatsParEmpreintes(base.db, [cl('1'), cl('b'), cl('9')], MAINTENANT);
    assert.deepEqual(m.get(cl('1')), { aVous: 1, enCours: 0, reglees: 0, autres: 0 });
    assert.deepEqual(m.get(cl('b')), { aVous: 1, enCours: 2, reglees: 0, autres: 0 });
    assert.deepEqual(m.get(cl('9')), { aVous: 0, enCours: 0, reglees: 0, autres: 0 });
  });
  it('une demande close peut rester « À vous de répondre » (envoi d’issue inconnue) : comptée non réglée par le filtre, les onglets, le bilan et le carnet', async () => {
    const g = await groupesDesDemandes(base.db, [ef.k1!], MAINTENANT);
    assert.equal(g.get(ef.k1!)?.groupe, 'aVous', 'prémisse : la règle 1 passe avant la clôture');
    assert.ok((await clesRetenues(2)).has(`e:${cl('k')}`), 'filtre (etatDesDemandes)');
    const lignes = (await lireDemandes(base.db, 'aVous', null, MAINTENANT, 1, 'recentes', { nonReglees: 2 })).lignes.map((l) => l.id);
    assert.ok(lignes.includes(ef.k1!) && lignes.includes(ef.k2!), 'ses deux demandes sous le filtre');
    const l = await lireDemandesParCliente(base.db, 'aVous', null, MAINTENANT, 'recentes');
    assert.deepEqual(l.etats.get(`e:${cl('k')}`), { aVous: 2, enCours: 0, reglees: 0, autres: 0 }, 'bilan (requeteEtatClientes)');
    assert.deepEqual((await etatsParEmpreintes(base.db, [cl('k')], MAINTENANT)).get(cl('k')), { aVous: 2, enCours: 0, reglees: 0, autres: 0 }, 'carnet (etatsParEmpreintes)');
  });
  it('un e-mail ignoré n’est compté nulle part : fiche, carnet et carte disent la même chose', async () => {
    const attendu = { aVous: 1, enCours: 0, reglees: 0, autres: 0 };
    // Fiche par empreinte : le chemin de app/(app)/clients/[empreinte]/page.tsx (clientParEmpreinte, groupesDesDemandes, comptesDesDemandes).
    const dossiers = await clientParEmpreinte(lecteurSql(base.db), cl('y'));
    assert.equal(dossiers.length, 2, 'prémisse : l’e-mail ignoré est bien lu par la fiche');
    const groupes = await groupesDesDemandes(base.db, dossiers.map((d) => d.id), MAINTENANT);
    assert.deepEqual(comptesDesDemandes(dossiers, groupes), attendu, 'fiche');
    assert.deepEqual(demandesVisibles(dossiers, groupes).map((d) => d.id), [ef.y1], 'fiche : la ligne ignorée n’est pas listée');
    assert.deepEqual((await etatsParEmpreintes(base.db, [cl('y')], MAINTENANT)).get(cl('y')), attendu, 'carnet');
    const l = await lireDemandesParCliente(base.db, 'aVous', null, MAINTENANT, 'recentes');
    assert.deepEqual(regrouperParCliente(l.segment, l.historique, 'recentes', {}, l.totaux, l.etats).find((x) => x.cle === `e:${cl('y')}`)?.etat, attendu, 'carte Par cliente');
  });
  it('(f) « C’est réglé » posé par le verbe marquerTraitee : la cliente sort du filtre', async () => {
    assert.ok((await clesRetenues(2)).has(`e:${cl('e')}`), 'avant : 2 à vous de répondre');
    assert.equal(await marquerTraitee(base.db, { auteur: 'equipe@example.test', decisionId: efDec.e1! }), 'fait');
    assert.ok(!(await clesRetenues(2)).has(`e:${cl('e')}`), 'après : 1 seule non réglée');
    const l = await lireDemandesParCliente(base.db, 'reglees', null, MAINTENANT, 'recentes');
    assert.deepEqual(l.etats.get(`e:${cl('e')}`), { aVous: 1, enCours: 0, reglees: 1, autres: 0 });
  });
});

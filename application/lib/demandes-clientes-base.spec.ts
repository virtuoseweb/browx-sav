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
import { BORNE_PAR_CLIENTE, HISTORIQUE_MAX, cleClienteEnBase, lireDemandesParCliente } from './demandes-base.ts';
import { cleClienteBase, regrouperParCliente } from './demandes-clientes.ts';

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
    // Le service s'en occupe : demandes sans décision (date : maj_le). BORNE - 2 clientes d'une demande, puis une cliente de trois demandes plus anciennes.
    const lignes = Array.from({ length: BORNE_PAR_CLIENTE - 2 }, (_, i) => ({ demandeurHache: `f${String(i).padStart(63, '0')}`, etat: 'AUTO' as const, ouvertLe: h(300), majLe: h(1 + i / 100) }));
    lignes.push(...[0, 1, 2].map((i) => ({ demandeurHache: 'e'.repeat(64), etat: 'AUTO' as const, ouvertLe: h(300), majLe: h(20 + i) })));
    await db.insert(s.dossiers).values(lignes);
    const l = await lireDemandesParCliente(db, 'service', null, MAINTENANT, 'recentes');
    assert.equal(l.clientes, BORNE_PAR_CLIENTE - 1);
    assert.equal(l.coupe, true);
    assert.equal(l.segment.length, BORNE_PAR_CLIENTE - 2, 'la cliente de trois demandes n’est pas coupée en deux : elle est laissée entière');
    assert.ok(!l.segment.some((d) => d.client === 'e'.repeat(64)));
  });
});

// Semis de démonstration de la vue client (CRM-AUDIT-VISUEL-1203). Sans base : URL locale seule, données inventées, couverture des cas.
// Avec CRM_DEMO_DATABASE_URL (base LOCALE jetable déjà migrée : le semis la vide) : relu par les vrais lecteurs de l'application.
// Sans elle, le bloc base saute : juger sur le nombre de tests passés (7 avec la base), jamais sur le seul code de sortie.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { fluxDeDecision } from '../core/flux.ts';
import { hacherDemandeur, ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { estClos } from '../store/dossiers.ts';
import { empreintesDuClientShopify } from '../store/identite.ts';
import * as s from '../store/schema.ts';
import { clientParEmpreintes, lecteurSql } from '../store/vue-client.ts';
import { DEMANDES_DEMO, semer, sortieDe, urlLocale } from './semer-crm-demo.ts';

process.env.SAV_CLE_HACHAGE ??= 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = urlLocale(process.env.CRM_DEMO_DATABASE_URL) ?? undefined;

describe('semis CRM de démonstration : données', () => {
  it('URL : localhost ou 127.0.0.1 avec un utilisateur, rien d\'autre (Neon, production refusés)', () => {
    assert.equal(urlLocale('postgres://postgres:postgres@localhost:5432/crm_audit_1203'), 'postgres://postgres:postgres@localhost:5432/crm_audit_1203');
    for (const u of [undefined, '', 'postgres://u@ep-x.eu-central-1.aws.neon.tech:5432/neondb', 'postgres://localhost/x', 'postgres://u@localhost:5432/x;drop']) assert.equal(urlLocale(u), null, String(u));
  });

  it('dix clientes fictives (onze adresses en @exemple.test), aucun nom ni adresse postale', () => {
    const adresses = new Set(DEMANDES_DEMO.map((d) => d.cliente));
    assert.equal(adresses.size, 11);
    assert.ok([...adresses].every((a) => a.endsWith('@exemple.test')));
    const clientes = new Set(DEMANDES_DEMO.map((d) => d.clientShopifyId ?? d.cliente));
    assert.equal(clientes.size, 10);
    assert.doesNotMatch(JSON.stringify(DEMANDES_DEMO.map(({ cliente: _c, ...reste }) => reste)), /@|rue |avenue|nom|telephone|phone/i);
  });

  it('couverture : trois demandes sur deux commandes, deux adresses reliées, exception, envoi, réclamation, clos', () => {
    const c1 = DEMANDES_DEMO.filter((d) => d.cliente === 'cliente01@exemple.test');
    assert.deepEqual([c1.length, new Set(c1.map((d) => d.commande)).size], [3, 2]);
    assert.equal(new Set(DEMANDES_DEMO.filter((d) => d.clientShopifyId === '9100000002').map((d) => d.cliente)).size, 2);
    assert.ok(DEMANDES_DEMO.some((d) => d.route === 'exception' && d.il === 0));
    assert.ok(DEMANDES_DEMO.some((d) => d.envoye === true));
    assert.ok(DEMANDES_DEMO.some((d) => d.ticketF1 !== undefined && (d.actions ?? []).includes('F1')));
    assert.ok(DEMANDES_DEMO.some((d) => d.etat === 'CLOS'));
  });

  it('la sortie semée garde le n° retenu et donne le flux attendu de la route', () => {
    const d = DEMANDES_DEMO.find((x) => x.code === 'T12')!;
    assert.equal(sortieDe(d).diagnostic.numeroRetenu, '#90801');
    assert.equal(fluxDeDecision(sortieDe(d)), 'flux_1'); // modele_brow_x : flux lu sur le code (core/flux.ts)
    assert.equal(fluxDeDecision(sortieDe(DEMANDES_DEMO[0]!)), 'flux_1');
  });
});

describe('semis CRM de démonstration : relu par les lecteurs réels', { skip: URL_BASE ? false : 'CRM_DEMO_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const maintenant = new Date();
  before(async () => {
    base = ouvrir(URL_BASE!);
    await semer(base, maintenant);
  });
  after(async () => { await base?.fermer(); });

  it('cliente 1 : trois dossiers sur deux commandes, le premier clos par inactivité', async () => {
    const ds = await clientParEmpreintes(lecteurSql(base.db), [hacherDemandeur('cliente01@exemple.test')!]);
    assert.equal(ds.length, 3);
    assert.deepEqual([...new Set(ds.flatMap((d) => d.commandes))].sort(), ['#90101', '#90102']);
    assert.equal(ds.filter((d) => estClos({ ...d, demandeurHache: d.client, etat: d.dernierEtat }, maintenant)).length, 1);
  });

  it('cliente 2 : deux adresses rejointes par le client Shopify retrouvé, leurs deux dossiers réunis', async () => {
    const empreintes = await empreintesDuClientShopify(base.db, '9100000002');
    assert.deepEqual(empreintes.sort(), [hacherDemandeur('cliente02@exemple.test')!, hacherDemandeur('cliente02.pro@exemple.test')!].sort());
    assert.equal((await clientParEmpreintes(lecteurSql(base.db), empreintes)).length, 2);
  });

  it('aucune adresse en base ; envois, réclamation, campagne et module marketing (envoi marketing jamais ouvert)', async () => {
    const vidage = JSON.stringify([await base.db.select().from(s.dossiers), await base.db.select().from(s.decisions), await base.db.select().from(s.envois)]);
    assert.doesNotMatch(vidage, /@exemple\.test"/);
    assert.equal((await base.db.select().from(s.envois)).length, 3);
    assert.equal((await base.db.select().from(s.tickets)).length, 1);
    assert.equal((await base.db.select().from(s.campagnesCibles)).length, 2);
    const p = await base.db.select().from(s.parametres);
    assert.equal(p.find((x) => x.cle === 'marketing_actif')?.valeur, 'oui');
    assert.notEqual(p.find((x) => x.cle === 'marketing_envoi')?.valeur, 'oui');
    assert.equal((await base.db.select().from(s.parametres).where(eq(s.parametres.cle, 'envoi_actif'))).length, 0, 'aucun réglage d\'envoi posé');
  });
});

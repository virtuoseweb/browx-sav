// CRM-FICHE-EMPREINTE-RELIEE : la fiche par empreinte réunit les demandes des autres adresses de la même cliente quand le passage les a
// rattachées au même client Shopify (store/identite.ts empreintesReliees, puis clientParEmpreintes comme la page). Vraie base Postgres jetable :
// joué seulement quand SAV_TEST_DATABASE_URL pointe une base locale déjà migrée ; sans elle, ce fichier ne fait rien. Tables vidées au début.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import * as s from './schema.ts';
import { clientsShopifyDeLEmpreinte, empreintesReliees } from './identite.ts';
import { clientParEmpreinte, clientParEmpreintes, lecteurSql } from './vue-client.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const J = 86_400_000;
const il = (jours: number): Date => new Date(Date.now() - jours * J);
const E = (c: string): string => c.repeat(64);
// A1 et A2 : deux adresses d'une même cliente (client 9001) ; SEULE : aucun client ; D1 : rattachée à 9002 puis à 9003 ; D2 : 9002 seulement ;
// NOM : rattachée à 9001 par son nom seul (à confirmer) ; AMB : deux clients 9004 et 9005 ; B1 : seconde adresse de 9004.
const A1 = E('a'), A2 = E('b'), SEULE = E('c'), D1 = E('d'), D2 = E('e'), NOM = E('f'), AMB = E('1'), B1 = E('2');

describe('empreintes reliées par le client Shopify, sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const dossierDe: Record<string, number[]> = {};

  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, envois, tickets, brouillons, alertes, dossiers, dossiers_fils, mails_futurlog restart identity cascade`;
    const db = base.db;
    const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'brouillon', debut: il(1), fin: il(1), comptes: {} }).returning();
    let n = 0;
    // Une demande de l'empreinte, décidée `jours` jours avant, avec son rattachement (client Shopify et chemin) ou aucun.
    const demande = async (hache: string, jours: number, id: string | null, par: 'adresse' | 'nom' | 'commande' | null) => {
      n += 1;
      await db.insert(s.fils).values({ id: `f-${n}`, etat: 'AUTO' });
      const [d] = await db.insert(s.dossiers).values({ demandeurHache: hache, commande: null, flux: 'flux_1', etat: 'AUTO', ouvertLe: il(jours + 1), majLe: il(jours) }).returning();
      await db.insert(s.decisions).values({
        passageId: p!.id, filId: `f-${n}`, messageGmail: `m-${n}`, versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
        motif: 'formulaire_non_conforme', regle: '§test', urgente: false, demandeurHache: hache, dossierId: d!.id, decideLe: il(jours), clientShopifyId: id, retrouvePar: par,
      });
      (dossierDe[hache] ??= []).push(d!.id);
    };
    await demande(A1, 10, '9001', 'adresse');
    await demande(A2, 5, '9001', 'commande');
    await demande(SEULE, 4, null, null);
    await demande(D1, 20, '9002', 'adresse');
    await demande(D1, 3, '9003', 'adresse');
    await demande(D2, 6, '9002', 'adresse');
    await demande(NOM, 2, '9001', 'nom');
    await demande(AMB, 8, '9004', 'adresse');
    await demande(AMB, 7, '9005', 'adresse');
    await demande(B1, 9, '9004', 'adresse');
  });
  after(async () => { await base?.fermer(); });

  // Chemin de la page : app/(app)/clients/[empreinte]/page.tsx (empreintesReliees, puis clientParEmpreintes quand il y en a plusieurs).
  const fiche = async (empreinte: string): Promise<number[]> => {
    const reliees = await empreintesReliees(base.db, empreinte);
    const l = lecteurSql(base.db);
    return (reliees.length > 1 ? await clientParEmpreintes(l, reliees) : await clientParEmpreinte(l, empreinte)).map((d) => d.id).sort((x, y) => x - y);
  };
  const tri = (...hs: string[]): number[] => hs.flatMap((h) => dossierDe[h]!).sort((x, y) => x - y);

  it('une adresse reliée à un client : la fiche réunit les demandes de toutes les adresses de ce client, depuis l\'une comme depuis l\'autre', async () => {
    // NOM, rattachée à 9001 par son nom, est dans l'ensemble que la fiche Shopify de 9001 réunit déjà (empreintesDuClientShopify) : même ensemble ici.
    assert.deepEqual(await fiche(A1), tri(A1, A2, NOM));
    assert.deepEqual(await fiche(A2), tri(A1, A2, NOM));
    assert.deepEqual(await clientsShopifyDeLEmpreinte(base.db, A1), ['9001']);
  });

  it('adresse sans client Shopify, ou rattachée par son nom seul : sa fiche reste à son adresse (le nom seul ne relie pas)', async () => {
    assert.deepEqual(await empreintesReliees(base.db, SEULE), [SEULE]);
    assert.deepEqual(await fiche(SEULE), tri(SEULE));
    assert.deepEqual(await empreintesReliees(base.db, NOM), [NOM], 'rattachement à confirmer : sa propre fiche ne réunit rien');
    assert.deepEqual(await fiche(NOM), tri(NOM));
  });

  it('adresse rattachée à deux clients distincts : rien n\'est réuni, ni de son côté ni du côté des autres adresses de ces clients', async () => {
    assert.deepEqual((await clientsShopifyDeLEmpreinte(base.db, AMB)).sort(), ['9004', '9005']);
    assert.deepEqual(await empreintesReliees(base.db, AMB), [AMB]);
    assert.deepEqual(await fiche(AMB), tri(AMB));
    // D1 : rattachée à 9002 puis à 9003, donc ambiguë aussi ; D2, seulement 9002, ne récupère pas D1 (dernier rattachement de D1 : 9003).
    assert.deepEqual(await fiche(D1), tri(D1));
    assert.deepEqual(await fiche(D2), tri(D2));
  });
});

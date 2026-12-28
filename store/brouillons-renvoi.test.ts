// Brouillons de renvoi Shopify (RENVOI-ARTICLES-1228) sur Postgres jetable (SAV_TEST_DATABASE_URL, locale ; ignoré sans elle) : migration 0109 (contraintes, table
// absente), demande d'une personne (commande citée, doublons, concurrence), réservation par un seul passage. Décor fictif en SQL.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { brouillonDeLaCommande, brouillonsAFaire, cleDesLignes, demanderBrouillon, reserverBrouillon, tableBrouillonsPresente } from './brouillons-renvoi.ts';
import { commandeCiteeParLaDemande } from './commande-citee.ts';
import { ouvrir } from './db.ts';

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);
const MYRIAM = 'myriam@exemple.test';
const LIGNES = [{ sku: 'BX-1', quantite: 1 }, { sku: 'BX-2', quantite: 2 }];

describe('brouillons de renvoi sur base jetable', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: ReturnType<typeof ouvrir>;
  let autre: ReturnType<typeof ouvrir>;
  let dossierId: number;
  before(() => { base = ouvrir(URL_BASE!); autre = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); await autre?.fermer(); });
  beforeEach(async () => {
    await base.sql`truncate brouillons_renvoi, gestes, tickets, envois, decisions, dossiers_fils, dossiers, fils, passages restart identity cascade`;
    dossierId = (await base.sql`insert into dossiers (commande, etat, maj_le) values ('#17754', 'AUTO', now()) returning id`)[0]!.id as number;
  });
  const demander = (p: Partial<Parameters<typeof demanderBrouillon>[1]> = {}, b = base) => demanderBrouillon(b.db, { dossierId, commande: '#17754', lignes: LIGNES, auteur: MYRIAM, malgre: false, ...p });

  it('la migration refuse commande, état, clé et identifiant hors forme ; un brouillon créé porte toujours son identifiant', async () => {
    const poser = (c: Record<string, unknown>) => base.sql`insert into brouillons_renvoi ${base.sql({ dossier_id: dossierId, commande: '#17754', lignes: JSON.stringify(LIGNES), cle: 'a'.repeat(64), demande_par: MYRIAM, ...c } as never)}`;
    for (const [c, motif] of [[{ commande: '17754' }, /_commande/], [{ etat: 'envoye' }, /_etat/], [{ cle: 'x' }, /_cle/], [{ etat: 'cree' }, /_cree/], [{ brouillon_shopify: '12' }, /_cree/],
      [{ etat: 'cree', brouillon_shopify: 'gid://1' }, /_cree/], [{ lignes: '[]' }, /_lignes/], [{ code: 'un texte libre' }, /_code/]] as const) await assert.rejects(poser(c), motif);
    await poser({ etat: 'cree', brouillon_shopify: '12' });
  });

  it('commande de la demande seulement : dossier, décision hors rejeu ; jamais celle d’un rejeu, d’une autre demande ni une forme libre', async () => {
    const [p] = await base.sql`insert into passages (statut, mode) values ('reussi', 'envoi') returning id`;
    await base.sql`insert into fils (id, etat) values ('f1', 'AUTO')`;
    const decision = (version: string, extraits: string[]) => base.sql`insert into decisions (passage_id, fil_id, message_gmail, version_routeur, route, route_aujourdhui, actions, motif, regle, urgente, dossier_id, numeros_extraits)
      values (${p!.id}, 'f1', ${version}, ${version}, 'exception', 'exception', '[]'::jsonb, 'x', '§1', false, ${dossierId}, ${extraits})`;
    await decision('v', ['#17755']);
    await decision('v-rejeu', ['#17756']);
    const cite = (c: string) => commandeCiteeParLaDemande(base.db, dossierId, c);
    assert.deepEqual([await cite('#17754'), await cite('#17755'), await cite('#17756'), await cite('#19999'), await cite("#1' or 1=1")], [true, true, false, false, false]);
    assert.deepEqual(await demander({ commande: '#19999' }), { ok: false, code: 'commande_inconnue' });
    assert.deepEqual(await demander({ lignes: [] }), { ok: false, code: 'sans_lignes' });
    assert.deepEqual(await demander({ lignes: [{ sku: 'A', quantite: 0 }] }), { ok: false, code: 'lignes_invalides' });
  });

  it('mêmes articles, quel que soit l’ordre : une seule demande en attente, même à deux ; refusé par Shopify : on redemande ; créé : dit, sauf choix explicite', async () => {
    assert.equal(cleDesLignes(LIGNES), cleDesLignes([...LIGNES].reverse()));
    const r = await Promise.all([demander(), demander({ lignes: [...LIGNES].reverse() }, autre)]);
    assert.deepEqual(r.map((x) => (x.ok ? 'ok' : x.code)).sort(), ['brouillon_attend', 'ok']);
    await base.sql`update brouillons_renvoi set etat = 'refuse', code = 'ACCESS_DENIED'`;
    assert.equal(await brouillonDeLaCommande(base.db, '#17754'), null);
    assert.equal((await demander()).ok, true);
    await base.sql`update brouillons_renvoi set etat = 'cree', brouillon_shopify = '77' where etat = 'demande'`;
    assert.deepEqual(await demander(), { ok: false, code: 'brouillon_existe', brouillonShopify: '77' });
    assert.deepEqual(await brouillonDeLaCommande(base.db, '#17754'), { brouillonShopify: '77' });
    assert.equal((await demander({ malgre: true })).ok, true);
  });

  it('un seul passage réserve une demande ; table absente : rien à faire, jamais une erreur', async () => {
    const d = await demander();
    const id = (d as { id: number }).id;
    assert.deepEqual((await Promise.all([reserverBrouillon(base.db, id, new Date()), reserverBrouillon(autre.db, id, new Date())])).sort(), [false, true]);
    await base.sql`alter table brouillons_renvoi rename to brouillons_renvoi_cachee`;
    try {
      assert.deepEqual([await tableBrouillonsPresente(base.db), await brouillonsAFaire(base.db), await brouillonDeLaCommande(base.db, '#17754')], [false, [], null]);
    } finally { await base.sql`alter table brouillons_renvoi_cachee rename to brouillons_renvoi`; }
  });
});

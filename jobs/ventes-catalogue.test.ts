// Relevé du catalogue (jobs/ventes-catalogue.ts) par le chemin réel : vrai connecteur, faux fetch (jobs/ventes-boutique-factice.ts), base jetable locale.
// Fraîcheur de 24 h, remplacement en une transaction, curseur `ventes:catalogue`, catalogue illisible ou incomplet sans effet et sans échec de l'appelant.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { reessaisShopify } from '../connectors/shopify.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { CLE_CATALOGUE, lireCurseurVentes } from '../store/ventes.ts';
import { CATALOGUE_FRAICHEUR_MS, rafraichirCatalogue } from './ventes-catalogue.ts';
import { boutique26Mois, boutiqueFactice } from './ventes-boutique-factice.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-15T15:07:00Z');

describe('catalogue sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const { variantes } = boutique26Mois(7, MAINTENANT, { diviseur: 100 });
  const compter = async () => (await base.sql`select (select count(*) from catalogue_produits)::int as p, (select count(*) from catalogue_variantes)::int as v,
    (select count(*) from catalogue_variantes where cout_centimes is null)::int as sans`)[0]!;
  before(() => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    reessaisShopify.max = 0;
    reessaisShopify.attenteBaseMs = 0;
    await base.sql`truncate catalogue_variantes, catalogue_produits`;
    await base.sql`delete from curseurs where cle = ${CLE_CATALOGUE}`;
  });
  after(async () => { await base?.fermer(); });

  it('premier relevé : 40 produits, 120 variantes (3 pages de 50), coût en centimes, curseur posé à maintenant', async () => {
    const b = boutiqueFactice([], { variantes: [...variantes, { ...variantes[0]!, variante: 9999, cout: null }] });
    const r = await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: MAINTENANT });
    assert.deepEqual(r, { lu: true, variantes: 121, sansCout: 1 });
    assert.deepEqual(await compter(), { p: 40, v: 121, sans: 1 });
    assert.equal(b.appels.filter((a) => a.nom === 'CatalogueVariantes').length, 3);
    assert.equal((await lireCurseurVentes(base.db, CLE_CATALOGUE))!.toISOString(), MAINTENANT.toISOString());
    const [v] = await base.sql`select cout_centimes, cout_devise, stock, stock_suivi from catalogue_variantes where variante_id = ${variantes[0]!.variante}`;
    assert.deepEqual({ ...v, cout_centimes: Number(v!.cout_centimes) }, { cout_centimes: Math.round(Number(variantes[0]!.cout) * 100), cout_devise: 'EUR', stock: variantes[0]!.stock, stock_suivi: variantes[0]!.suivi });
  });

  it('moins de 24 h : aucune lecture ; forcer : relu ; plus de 24 h : relu et remplacé (une variante retirée disparaît)', async () => {
    const b = boutiqueFactice([], { variantes });
    await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: MAINTENANT });
    const appels = b.appels.length;
    const r = await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: new Date(MAINTENANT.getTime() + CATALOGUE_FRAICHEUR_MS - 1) });
    assert.equal(r.lu, false);
    assert.equal(b.appels.length, appels);
    b.variantes = variantes.slice(3);
    assert.equal((await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: new Date(MAINTENANT.getTime() + 1000), forcer: true })).lu, true);
    assert.deepEqual(await compter(), { p: 39, v: 117, sans: 0 });
    b.variantes = variantes;
    assert.equal((await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: new Date(MAINTENANT.getTime() + CATALOGUE_FRAICHEUR_MS + 2000) })).lu, true);
    assert.equal((await compter()).v, 120);
  });

  it('catalogue illisible, incomplet (signal coupé) ou vide : rien n\'est remplacé, le curseur ne bouge pas, l\'appelant ne lève pas', async () => {
    const b = boutiqueFactice([], { variantes });
    await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: MAINTENANT });
    const avant = await compter();
    const casse = boutiqueFactice([], { variantes: [{ ...variantes[0]!, titre: '' }] });
    assert.equal((await rafraichirCatalogue({ db: base.db, config: casse.config, jeton: 'j', maintenant: new Date(MAINTENANT.getTime() + 2 * CATALOGUE_FRAICHEUR_MS), forcer: true })).lu, false);
    const coupe = new AbortController();
    coupe.abort();
    assert.equal((await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: new Date(MAINTENANT.getTime() + 2 * CATALOGUE_FRAICHEUR_MS), forcer: true, signal: coupe.signal })).lu, false);
    const vide = boutiqueFactice([], { variantes: [] });
    assert.equal((await rafraichirCatalogue({ db: base.db, config: vide.config, jeton: 'j', maintenant: new Date(MAINTENANT.getTime() + 2 * CATALOGUE_FRAICHEUR_MS), forcer: true })).lu, false);
    assert.deepEqual(await compter(), avant);
    assert.equal((await lireCurseurVentes(base.db, CLE_CATALOGUE))!.toISOString(), MAINTENANT.toISOString());
  });
});

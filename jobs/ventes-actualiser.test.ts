// Fonction « Actualiser » (jobs/ventes-actualiser.ts, §D.8) par le chemin réel : vraie base jetable (SAV_TEST_DATABASE_URL locale, migrée), vrai connecteur
// Shopify, faux fetch seulement (jobs/ventes-boutique-factice.ts : aucun appel réseau). Connexion propre fermée, anti-rafale atomique (MD14), verrou rendu
// même après une erreur (MD15), interrupteur, verrou pris, codes d'erreur courts sans message brut.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { reessaisShopify } from '../connectors/shopify.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { CLE_ACTUALISE, hacheurDeLEnvironnement, lireCurseurVentes, lireMaj } from '../store/ventes.ts';
import { jourPlus, joursDe } from '../store/ventes-calcul.ts';
import { BUDGET_ACTUALISER_MS, INTERVALLE_ACTUALISER_S, JOURS_ACTUALISER, PAGES_MAX_ACTUALISER, actualiserVentes } from './ventes-actualiser.ts';
import { lancerVentes } from './ventes.ts';
import { boutiqueFactice } from './ventes-boutique-factice.ts';
import type { CommandeFactice } from './ventes-boutique-factice.ts';

const DEPART = new Date('2026-11-13T15:07:00Z');
const AUJOURDHUI = '2026-11-13';
const CLE_ESSAI = 'cle-de-test-synthetique-actualiser-0123456789-pas-un-secret';
const plus = (s: number): Date => new Date(DEPART.getTime() + s * 1000);
const commandes = (): CommandeFactice[] => joursDe(jourPlus(AUJOURDHUI, -60), AUJOURDHUI).map((jour, i) => ({
  id: 2000 + i, creeeLe: `${jour}T09:00:00Z`, total: '12.00', lignes: [{ titre: 'Gel', quantite: 1, restante: 1, produit: 7 }],
}));

it('les bornes de la spec : 120 s entre deux actualisations, 3 jours, 20 s, 12 pages', () => {
  assert.deepEqual([INTERVALLE_ACTUALISER_S, JOURS_ACTUALISER, BUDGET_ACTUALISER_MS, PAGES_MAX_ACTUALISER], [120, 3, 20_000, 12]);
});

it('sans configuration Shopify : non_configure, sans ouvrir la base (l\'adresse est invalide)', async () => {
  const r = await actualiserVentes({ url: 'postgres://personne@localhost:1/aucune', config: null, hacheur: hacheurDeLEnvironnement() });
  assert.deepEqual(r, { etat: 'non_configure', majLe: null, joursRecalcules: 0, joursRestants: 0, reessayerDansS: null, code: null });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('Actualiser sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let b: ReturnType<typeof boutiqueFactice>;
  // Connexions ouvertes vers cette base (hors la nôtre), par numéro de processus. Un compte brut serait faux : le processus d'une connexion fermée par un
  // test précédent disparaît de pg_stat_activity avec un retard variable (runner lent), donc un « avant » compté trop tôt dépasse « après » sans fuite.
  const connexions = async (): Promise<Set<number>> => {
    const l = await base.sql`select pid::int as pid from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()`;
    return new Set(l.map((x) => x.pid as number));
  };
  // Les connexions apparues depuis `avant` et encore ouvertes : on attend leur départ (10 s au plus, borne d'une fuite, jamais atteinte sans fuite) ;
  // celles d'avant, qu'elles restent ou partent, ne comptent pas.
  const nouvellesConnexions = async (avant: Set<number>): Promise<number[]> => {
    let restantes: number[] = [];
    for (let i = 0; i < 200; i++) {
      restantes = [...await connexions()].filter((pid) => !avant.has(pid));
      if (restantes.length === 0) return [];
      await new Promise((r) => setTimeout(r, 50));
    }
    return restantes;
  };
  // Le verrou est-il libre ? Pris et rendu aussitôt par une autre session, sous la clé littérale commune avec jobs/ventes.ts.
  const verrouLibre = async (): Promise<boolean> => {
    const [l] = await base.sql`select pg_try_advisory_lock(hashtext('browx-sav:ventes')) as ok`;
    if (l!.ok) await base.sql`select pg_advisory_unlock(hashtext('browx-sav:ventes'))`;
    return l!.ok === true;
  };
  const actualiser = (maintenant: Date, o: Partial<Parameters<typeof actualiserVentes>[0]> = {}) =>
    actualiserVentes({ url: URL_BASE!, config: b.config, maintenant, hacheur: hacheurDeLEnvironnement(), ...o });

  before(async () => { base = ouvrir(URL_BASE!); process.env.SAV_CLE_HACHAGE = CLE_ESSAI; });
  beforeEach(async () => {
    reessaisShopify.max = 0;
    reessaisShopify.attenteBaseMs = 0;
    await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
    await base.sql`delete from curseurs where cle like 'ventes:%'`;
    await base.sql`delete from parametres where cle = 'interrupteur_arret'`;
    await base.sql`drop trigger if exists test_actualiser_refus on ventes_jours`;
    b = boutiqueFactice(commandes(), { maintenant: DEPART });
    await lancerVentes({ db: base.db, config: b.config, maintenant: DEPART, journal: () => {}, hacheur: hacheurDeLEnvironnement(), detail: true }); // état du cron (détail écrit : comportement d'avant)
    b.appels.length = 0;
  });
  after(async () => { if (base) { await base.sql`drop trigger if exists test_actualiser_refus on ventes_jours`; await base.fermer(); } });

  describe('interrupteur du détail par commande (VENTES_DETAIL)', () => {
    const nbCommandes = async () => Number((await base.sql`select count(*) as n from ventes_commandes`)[0]!.n);
    const sansDetail = async () => Number((await base.sql`select count(*) as n from ventes_jours where detail_le is null`)[0]!.n);
    const espion = () => {
      const appels = { n: 0 };
      const h = hacheurDeLEnvironnement();
      return { appels, hacheur: { client: (g: string) => { appels.n++; return h.client(g); }, commande: (x: string) => { appels.n++; return h.commande(x); } } };
    };

    it('coupé (environnement sans la variable) : les 3 jours recalculés n\'ont plus de commandes ni detail_le, aucune clé calculée ; agrégat identique', async () => {
      assert.equal(await nbCommandes(), 61);
      const [avant] = await base.sql`select sum(commandes)::int as c, sum(total_centimes)::bigint as t from ventes_jours`;
      const e = espion();
      const r = await actualiser(plus(20 * 60), { env: {}, hacheur: e.hacheur });
      assert.equal(r.etat, 'ok', JSON.stringify(r));
      assert.equal(e.appels.n, 0, 'GM6 : hacheur non appelé');
      assert.equal(await nbCommandes(), 61 - JOURS_ACTUALISER);
      assert.equal(await sansDetail(), JOURS_ACTUALISER);
      const [apres] = await base.sql`select sum(commandes)::int as c, sum(total_centimes)::bigint as t from ventes_jours`;
      assert.deepEqual({ ...apres }, { ...avant });
    });

    it('« oui » : comportement d\'avant, le détail est réécrit (61 jours au détail, avec clés hachées)', async () => {
      const e = espion();
      const r = await actualiser(plus(20 * 60), { env: { VENTES_DETAIL: 'oui' }, hacheur: e.hacheur });
      assert.equal(r.etat, 'ok', JSON.stringify(r));
      assert.ok(e.appels.n > 0, 'le hacheur sert');
      assert.equal(await nbCommandes(), 61);
      assert.equal(await sansDetail(), 0);
    });

    for (const v of ['Oui', 'OUI', 'true', '1', ' oui', 'oui ', '']) {
      it(`valeur ${JSON.stringify(v)} refusée : détail coupé`, async () => {
        assert.equal((await actualiser(plus(20 * 60), { env: { VENTES_DETAIL: v } })).etat, 'ok');
        assert.equal(await sansDetail(), JOURS_ACTUALISER);
      });
    }

    it('sans environnement donné : lit process.env (l\'appelant de l\'application n\'a rien à passer) ; absente : coupé, « oui » : ouvert', async () => {
      const avant = process.env.VENTES_DETAIL;
      try {
        delete process.env.VENTES_DETAIL;
        assert.equal((await actualiser(plus(20 * 60))).etat, 'ok');
        assert.equal(await sansDetail(), JOURS_ACTUALISER);
        process.env.VENTES_DETAIL = 'oui';
        assert.equal((await actualiser(plus(20 * 60 + 300))).etat, 'ok');
        assert.equal(await sansDetail(), 0);
      } finally {
        if (avant === undefined) delete process.env.VENTES_DETAIL; else process.env.VENTES_DETAIL = avant;
      }
    });
  });

  it('ok : les 3 derniers jours recalculés même sans commande modifiée, la commande de l\'après-midi comptée, curseurs posés, verrou rendu, connexion fermée', async () => {
    const avant = await connexions();
    b.commandes.push({ id: 9_001, creeeLe: `${AUJOURDHUI}T15:20:00Z`, total: '30.00', lignes: [{ titre: 'Gel', quantite: 3, restante: 3, produit: 7 }] });
    const r = await actualiser(plus(20 * 60));
    assert.equal(r.etat, 'ok', JSON.stringify(r));
    assert.equal(r.code, null);
    assert.equal(r.reessayerDansS, null);
    assert.ok(r.joursRecalcules >= JOURS_ACTUALISER, String(r.joursRecalcules));
    assert.equal(r.joursRestants, 0);
    assert.equal(r.majLe?.toISOString(), plus(20 * 60).toISOString());
    assert.equal((await lireMaj(base.db))?.toISOString(), plus(20 * 60).toISOString());
    assert.equal((await lireCurseurVentes(base.db, CLE_ACTUALISE))?.toISOString(), plus(20 * 60).toISOString());
    const [j] = await base.sql`select commandes, total_centimes::int as t from ventes_jours where jour = ${AUJOURDHUI}`;
    assert.deepEqual([j!.commandes, j!.t], [2, 4_200]);
    const forces = await base.sql`select jour::text from ventes_jours where calcule_le >= ${plus(20 * 60).toISOString()}::timestamptz order by jour`;
    assert.deepEqual(forces.map((l) => l.jour), joursDe(jourPlus(AUJOURDHUI, -2), AUJOURDHUI));
    assert.ok(b.appels.every((a) => /^query /.test(a.query)), 'lecture seule');
    assert.equal(await verrouLibre(), true);
    assert.deepEqual(await nouvellesConnexions(avant), [], 'la connexion courte est fermée');
  });

  it('anti-rafale (MD14) : une seconde actualisation dans les 120 s répond trop_tot sans lecture ; deux simultanées : une seule lit ; après 120 s, de nouveau ok', async () => {
    assert.equal((await actualiser(plus(0))).etat, 'ok');
    b.appels.length = 0;
    const r = await actualiser(plus(45));
    assert.deepEqual({ etat: r.etat, dans: r.reessayerDansS, code: r.code }, { etat: 'trop_tot', dans: 75, code: null });
    assert.equal(r.majLe?.toISOString(), plus(0).toISOString());
    assert.equal(b.appels.length, 0);
    assert.equal((await lireCurseurVentes(base.db, CLE_ACTUALISE))?.toISOString(), plus(0).toISOString(), 'le refus ne repousse pas l\'échéance');
    const deux = await Promise.all([actualiser(plus(200)), actualiser(plus(200))]);
    assert.deepEqual(deux.map((x) => x.etat).sort(), ['ok', 'trop_tot']);
    assert.equal((await actualiser(plus(321))).etat, 'ok');
  });

  it('interrupteur d\'arrêt : arret, sans lecture ni curseur ; verrou pris par un autre lancement : occupe, sans lecture Shopify', async () => {
    await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui')`;
    assert.equal((await actualiser(plus(10))).etat, 'arret');
    assert.equal(b.appels.length, 0);
    assert.equal(await lireCurseurVentes(base.db, CLE_ACTUALISE), null);
    await base.sql`delete from parametres where cle = 'interrupteur_arret'`;
    const autre = ouvrir(URL_BASE!);
    try {
      const [pris] = await autre.sql`select pg_try_advisory_lock(hashtext('browx-sav:ventes')) as ok`;
      assert.equal(pris!.ok, true);
      const r = await actualiser(plus(20));
      assert.equal(r.etat, 'occupe');
      assert.equal(r.majLe?.toISOString(), DEPART.toISOString());
      assert.equal(b.appels.length, 0);
    } finally {
      // Verrou rendu par un ordre, pas par la mort du processus : fermer la connexion le libérerait avec un retard, et le test suivant verrait « occupe ».
      await autre.sql`select pg_advisory_unlock(hashtext('browx-sav:ventes'))`;
      await autre.fermer();
    }
    assert.equal(await verrouLibre(), true, 'verrou rendu par l\'autre lancement');
  });

  it('erreurs (MD15) : jeton refusé shopify_auth, base qui refuse base, délai épuisé delai ; jamais de message brut, verrou rendu et connexion fermée chaque fois', async () => {
    const avant = await connexions();
    const fetchVrai = b.config.fetch!;
    b.config.fetch = (async (url: string | URL | Request, init?: RequestInit) =>
      String(url).includes('/oauth/access_token') ? new Response('{"error":"invalid_client secret=abc"}', { status: 401 }) : fetchVrai(url, init)) as typeof fetch;
    const auth = await actualiser(plus(10));
    assert.deepEqual({ etat: auth.etat, code: auth.code }, { etat: 'erreur', code: 'shopify_auth' });
    assert.doesNotMatch(JSON.stringify(auth), /secret|invalid_client|HTTP/);
    assert.equal(await verrouLibre(), true, 'verrou rendu après une erreur');
    assert.deepEqual(await nouvellesConnexions(avant), [], 'aucune connexion laissée ouverte');
    b.config.fetch = fetchVrai;

    await base.sql.unsafe(`create or replace function test_actualiser_refus() returns trigger language plpgsql as $$ begin raise exception 'refus synthétique'; end $$`);
    await base.sql.unsafe('create trigger test_actualiser_refus before insert or update on ventes_jours for each row execute function test_actualiser_refus()');
    const refus = await actualiser(plus(200));
    await base.sql`drop trigger test_actualiser_refus on ventes_jours`;
    assert.deepEqual({ etat: refus.etat, code: refus.code }, { etat: 'erreur', code: 'base' });
    assert.doesNotMatch(JSON.stringify(refus), /refus synthétique|Failed query|ventes_jours/);
    assert.equal(await verrouLibre(), true);

    const delai = await actualiser(plus(400), { signal: AbortSignal.abort() });
    assert.deepEqual({ etat: delai.etat, code: delai.code }, { etat: 'erreur', code: 'delai' });
    assert.equal(await verrouLibre(), true);
    assert.deepEqual(await nouvellesConnexions(avant), [], 'aucune connexion laissée ouverte');
  });

  it('borne : le budget épuisé rend borne, le reste repart au lancement suivant ; jours hors 1 à 7 : erreur usage sans ouvrir la base', async () => {
    const r = await actualiser(plus(10), { budgetMs: 1 });
    assert.equal(r.etat, 'borne', JSON.stringify(r));
    assert.ok(r.joursRestants >= 1);
    for (const jours of [0, 8, 1.5]) {
      const x = await actualiserVentes({ url: 'postgres://personne@localhost:1/aucune', config: b.config, hacheur: hacheurDeLEnvironnement(), jours });
      assert.deepEqual({ etat: x.etat, code: x.code }, { etat: 'erreur', code: 'usage' }, String(jours));
    }
  });
});

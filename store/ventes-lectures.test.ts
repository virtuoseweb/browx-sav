// Lectures de Mes chiffres (store/ventes.ts, §D.9) une par une, sur une base jetable remplie par le chemin réel du job : faux Shopify
// (jobs/ventes-boutique-factice.ts, 26 mois synthétiques), vrai connecteur (commandesDuJour), agregerJour, ecrireJour, rafraichirCatalogue. Les valeurs
// attendues sont recalculées à part depuis les commandes factices (jamais depuis le code lu). Aucune donnée réelle, aucun appel réseau.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { commandesDuJour, reessaisShopify } from '../connectors/shopify.ts';
import { rafraichirCatalogue } from '../jobs/ventes-catalogue.ts';
import { boutique26Mois, boutiqueFactice } from '../jobs/ventes-boutique-factice.ts';
import type { CommandeFactice } from '../jobs/ventes-boutique-factice.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import {
  CLE_ACTUALISE, avancerMaj, ecrireJour, hacheurDeLEnvironnement, joursAMaturer, lireCatalogue, lireCommandes, lireCouverture, lireCoutsVariantes, lireJours, lireLignes,
  lireProduitsDesCommandes, lireProduitsParMois, lireProduitsPeriode, marquerJours,
} from './ventes.ts';
import { agregerJour, bornesDuJour, cleClient, jourDeParis, joursDe } from './ventes-calcul.ts';
import { hmac } from '../core/hachage.ts';
import { enCentimes } from '../core/montant.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-15T15:07:00Z');
const DE = '2026-08-25';
const A = '2026-10-31';
const CLE_ESSAI = 'cle-de-test-synthetique-lectures-0123456789-pas-un-secret';

describe('plages refusées (sans base)', () => {
  it('de > a, jour illisible, plus de 1 200 jours : plage illisible, avant toute requête', async () => {
    const db = { select: () => { throw new Error('aucune requête attendue'); } } as never;
    for (const [de, a] of [['2026-11-02', '2026-11-01'], ['2026-11', '2026-11-30'], ['2023-01-01', '2026-11-01'], ['x', 'y']]) {
      for (const f of [lireJours, lireProduitsPeriode, lireProduitsParMois, lireCommandes, lireLignes]) await assert.rejects(f(db, de!, a!), /plage illisible/, `${f.name} ${de} ${a}`);
    }
    await assert.doesNotReject(async () => { try { await lireJours(db, '2023-08-01', '2026-11-12'); } catch (e) { if (/plage/.test(String(e))) throw e; } });
  });

  it('lireProduitsDesCommandes : plus de 500 numéros refusés (MD20) avant toute requête et tout hachage', async () => {
    const db = { select: () => { throw new Error('aucune requête attendue'); } } as never;
    await assert.rejects(lireProduitsDesCommandes(db, Array.from({ length: 501 }, (_, i) => `#${1000 + i}`)), /500 numéros au plus/);
  });
});

describe('lectures sur Postgres, base remplie par le faux Shopify', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const boutique = boutique26Mois(11, MAINTENANT, { diviseur: 4 });
  // Un produit supprimé dans Shopify (product null) le dernier jour : la clé t:gel test 3 doit rejoindre p:3.
  const supprime: CommandeFactice = { id: 999_001, creeeLe: '2026-10-31T09:00:00Z', total: '24.00', taxe: '4.00', nom: '#999001', client: 9_999_999, lignes: [{ titre: 'Gel test 3', quantite: 2, restante: 2, produit: null, variante: null, montant: '24.00' }] };
  const commandes = [...boutique.commandes, supprime];
  const SANS_DETAIL = '2026-08-25'; // jour calculé avant 0035 : detail_le nul
  const TROU = '2026-09-10'; // jour jamais calculé
  const dansPlage = (c: CommandeFactice) => jourDeParis(c.creeeLe) >= DE && jourDeParis(c.creeeLe) <= A && jourDeParis(c.creeeLe) !== TROU;
  const valides = commandes.filter((c) => dansPlage(c) && !c.annuleeLe);

  before(async () => {
    process.env.SAV_CLE_HACHAGE = CLE_ESSAI;
    reessaisShopify.max = 0;
    base = ouvrir(URL_BASE!);
    await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
    await base.sql`delete from curseurs where cle like 'ventes:%'`;
    const b = boutiqueFactice(commandes, { maintenant: MAINTENANT, variantes: boutique.variantes });
    await rafraichirCatalogue({ db: base.db, config: b.config, jeton: 'j', maintenant: MAINTENANT, journal: () => {} });
    const couts = await lireCoutsVariantes(base.db);
    for (const jour of joursDe(DE, A)) {
      if (jour === TROU) continue;
      const { debut, fin } = bornesDuJour(jour);
      const lu = await commandesDuJour(b.config, 'j', debut, fin, { pagesMax: 50, continuer: () => true });
      assert.ok(lu.complet);
      await ecrireJour(base.db, jour, agregerJour(lu.commandes, hacheurDeLEnvironnement(), couts), new Date(`${jour}T23:30:00Z`), { detail: true });
    }
    await base.sql`update ventes_jours set detail_le = null where jour = ${SANS_DETAIL}`;
    // Ses commandes restent en base : seule la règle « detail_le non nul » des lectures les écarte.
    await avancerMaj(base.db, MAINTENANT);
  });
  after(async () => { await base?.fermer(); });

  it('lireJours : un jour par jour calculé, sommes égales aux commandes factices (total, commandes, annulées), détail dit, ordre croissant', async () => {
    const jours = await lireJours(base.db, DE, A);
    assert.equal(jours.length, joursDe(DE, A).length - 1);
    assert.deepEqual(jours.map((j) => j.jour), joursDe(DE, A).filter((j) => j !== TROU));
    assert.equal(jours.reduce((s, j) => s + j.commandes, 0), valides.length);
    assert.equal(jours.reduce((s, j) => s + j.annulees, 0), commandes.filter((c) => dansPlage(c) && c.annuleeLe).length);
    const eur = jours.filter((j) => j.totalCentimes !== null).reduce((s, j) => s + j.totalCentimes!, 0);
    assert.equal(eur, valides.reduce((s, c) => s + enCentimes(c.total!)!, 0));
    assert.equal(jours.find((j) => j.jour === SANS_DETAIL)!.detail, false);
    assert.ok(jours.filter((j) => j.jour !== SANS_DETAIL).every((j) => j.detail && j.caProduitsCentimes !== null && j.calculeLe instanceof Date));
    assert.deepEqual(Object.keys(jours[0]!).sort(), ['jour', 'commandes', 'annulees', 'totalCentimes', 'devise', 'rembourseCentimes', 'remisesCentimes', 'portCentimes', 'taxeCentimes',
      'caProduitsCentimes', 'coutCentimes', 'caSansCoutCentimes', 'detail', 'aRefaire', 'calculeLe'].sort());
  });

  it('lireCouverture : premier et dernier jour, trou nommé, jours sans détail, curseurs', async () => {
    await base.sql`insert into curseurs (cle, valeur) values (${CLE_ACTUALISE}, ${'2026-11-15T14:00:00.000Z'}) on conflict (cle) do update set valeur = excluded.valeur`;
    await marquerJours(base.db, ['2026-11-14']); // jour de la fenêtre marqué, jamais calculé
    const c = await lireCouverture(base.db, MAINTENANT);
    assert.deepEqual({ ...c, majLe: c.majLe?.toISOString(), actualiseLe: c.actualiseLe?.toISOString(), catalogueLe: c.catalogueLe?.toISOString() }, {
      premierJour: DE, dernierJour: A, joursCalcules: joursDe(DE, A).length - 1, premierJourDetail: '2026-08-26', dernierJourDetail: A, joursSansDetail: 1, trousDetail: 0, premierTrouDetail: null, detailAbsent: false, joursManquants: 1, premierTrou: TROU,
      majLe: MAINTENANT.toISOString(), actualiseLe: '2026-11-15T14:00:00.000Z', catalogueLe: MAINTENANT.toISOString(), joursARefaire: 1,
    });
    await base.sql`delete from ventes_jours where jour = '2026-11-14'`;
  });

  it('lireCouverture : un jour à refaire HORS de la fenêtre suivie n\'est pas compté (MX4b)', async () => {
    await base.sql`update ventes_jours set a_refaire = true where jour in ('2026-09-12', '2026-10-31')`; // 2026-10-31 : avant D − 59 (2026-09-17)
    const c = await lireCouverture(base.db, MAINTENANT);
    await base.sql`update ventes_jours set a_refaire = false where jour in ('2026-09-12', '2026-10-31')`;
    assert.equal(c.joursARefaire, 1, 'seul le jour de la fenêtre (>= D − 59) compte');
  });

  it('lireJours : une ligne marquée à refaire et jamais calculée (calcule_le nul, commandes nulles) est absente (MX9)', async () => {
    await marquerJours(base.db, [TROU]);
    try {
      const jours = await lireJours(base.db, DE, A);
      assert.ok(!jours.some((j) => j.jour === TROU), 'jamais calculé : absent');
      assert.equal(jours.length, joursDe(DE, A).length - 1);
      assert.ok(jours.every((j) => j.commandes !== null && j.commandes !== undefined));
      assert.equal((await lireCouverture(base.db, MAINTENANT)).joursCalcules, joursDe(DE, A).length - 1);
    } finally { await base.sql`delete from ventes_jours where jour = ${TROU}`; }
  });

  it('lireProduitsPeriode : tous les produits, clés fusionnées (t:gel test 3 → p:3), quantités égales aux lignes factices restantes', async () => {
    const p = await lireProduitsPeriode(base.db, '2026-10-01', A);
    assert.ok(!p.some((x) => x.cle.startsWith('t:')), 'clé t: fusionnée');
    const attendu = new Map<number, number>();
    for (const c of valides.filter((c) => jourDeParis(c.creeeLe) >= '2026-10-01')) for (const l of c.lignes!) {
      const id = l.produit ?? Number(l.titre.replace('Gel test ', ''));
      attendu.set(id, (attendu.get(id) ?? 0) + l.restante);
    }
    assert.deepEqual(new Map(p.map((x) => [Number(x.cle.slice(2)), x.quantite])), new Map([...attendu].filter(([, q]) => q > 0)));
    const g3 = p.find((x) => x.cle === 'p:3')!;
    assert.equal(g3.titre, 'Gel test 3');
    assert.equal(g3.dernierJour, A);
    assert.ok(g3.joursAvecVentes >= 1 && g3.premierJour >= '2026-10-01');
    assert.equal(g3.coutCentimes, null, 'la ligne du produit supprimé n\'a pas de coût : le coût du produit sur la plage est inconnu');
  });

  it('lireProduitsParMois : mois AAAA-MM, mêmes totaux que lireProduitsPeriode par produit, null si un jour (avant 0035) a null', async () => {
    const m = await lireProduitsParMois(base.db, '2026-09-01', A);
    assert.deepEqual([...new Set(m.map((x) => x.mois))], ['2026-09', '2026-10']);
    const p = await lireProduitsPeriode(base.db, '2026-09-01', A);
    for (const x of p) assert.equal(m.filter((y) => y.cle === x.cle).reduce((s, y) => s + y.quantite, 0), x.quantite, x.cle);
    const aout = await lireProduitsParMois(base.db, DE, '2026-08-31');
    assert.ok(aout.every((x) => x.mois === '2026-08'));
    await base.sql`update ventes_jours_produits set ca_centimes = null where jour = ${SANS_DETAIL}`;
    const avecNul = await lireProduitsParMois(base.db, DE, '2026-08-31');
    const touches = new Set((await base.sql`select produit_cle from ventes_jours_produits where jour = ${SANS_DETAIL}`).map((x) => x.produit_cle as string));
    for (const x of avecNul) assert.equal(x.caCentimes === null, touches.has(x.cle), x.cle);
  });

  it('lireCommandes : jours au détail seulement, triées par création ; clé de cliente hachée, jamais le gid ; nombre de clientes égal aux comptes factices', async () => {
    const c = await lireCommandes(base.db, DE, A);
    const attendues = valides.filter((x) => jourDeParis(x.creeeLe) !== SANS_DETAIL);
    assert.equal(c.length, attendues.length);
    for (let i = 1; i < c.length; i++) assert.ok(c[i - 1]!.creeeLe.getTime() <= c[i]!.creeeLe.getTime());
    assert.equal(new Set(c.map((x) => x.clientCle).filter((x) => x !== null)).size, new Set(attendues.map((x) => x.client).filter((x) => x !== null)).size);
    assert.equal(c.filter((x) => x.clientCle === null).length, attendues.filter((x) => x.client === null).length);
    const premiere = attendues.find((x) => x.client !== null)!;
    assert.ok(c.some((x) => x.clientCle === cleClient(hmac, `gid://shopify/Customer/${premiere.client}`)));
    assert.doesNotMatch(JSON.stringify(c), /gid:\/\/|#\d/);
    assert.deepEqual(Object.keys(c[0]!).sort(), ['ref', 'jour', 'creeeLe', 'clientCle', 'totalCentimes', 'remisesCentimes', 'portCentimes', 'taxeCentimes', 'rembourseCentimes', 'devise'].sort());
  });

  it('lireLignes : mêmes jours, triées par référence puis rang, clés fusionnées ; quantités égales aux lignes restantes', async () => {
    const l = await lireLignes(base.db, DE, A);
    const attendues = valides.filter((x) => jourDeParis(x.creeeLe) !== SANS_DETAIL).flatMap((x) => x.lignes!).filter((x) => x.restante > 0);
    assert.equal(l.length, attendues.length);
    assert.equal(l.reduce((s, x) => s + x.quantite, 0), attendues.reduce((s, x) => s + x.restante, 0));
    for (let i = 1; i < l.length; i++) assert.ok(l[i - 1]!.ref <= l[i]!.ref);
    assert.ok(!l.some((x) => x.produitCle.startsWith('t:')));
    const jours = await lireJours(base.db, '2026-10-01', A);
    assert.equal(l.filter((x) => x.jour >= '2026-10-01').reduce((s, x) => s + x.caCentimes!, 0), jours.reduce((s, j) => s + j.caProduitsCentimes!, 0), 'CA des lignes = CA produits des jours');
  });

  it('lireCatalogue : 40 produits, 3 variantes chacun, coût moyen, minimum, maximum ; stock des variantes suivies, null sans suivi', async () => {
    const c = await lireCatalogue(base.db);
    assert.equal(c.length, 40);
    const p7 = c.find((x) => x.cle === 'p:7')!;
    const p8 = c.find((x) => x.cle === 'p:8')!;
    const vs8 = boutique.variantes.filter((v) => v.produit === 8);
    assert.deepEqual([p8.variantes, p8.variantesAvecCout, p8.coutMinCentimes, p8.coutMaxCentimes], [3, 3, Math.min(...vs8.map((v) => enCentimes(v.cout!)!)), Math.max(...vs8.map((v) => enCentimes(v.cout!)!))]);
    assert.equal(p8.coutMoyenCentimes, Math.round(vs8.reduce((s, v) => s + enCentimes(v.cout!)!, 0) / 3));
    assert.equal(p8.stock, vs8.reduce((s, v) => s + v.stock!, 0));
    assert.equal(p7.stock, null, 'aucune variante suivie');
    assert.equal(p8.titre, 'Gel test 8');
  });

  it('lireProduitsDesCommandes : numéros normalisés, hachés ; inconnus et illisibles absents ; produits fusionnés et quantités', async () => {
    const une = valides.find((x) => jourDeParis(x.creeeLe) === '2026-10-15')!;
    const r = await lireProduitsDesCommandes(base.db, [` ${une.nom} `, '#999001', '#1', 'EXCH-12', '#99999999']);
    assert.deepEqual([...r.keys()].sort(), [une.nom!, '#999001'].sort());
    assert.deepEqual(r.get('#999001'), [{ cle: 'p:3', quantite: 2 }]);
    const q = new Map<string, number>();
    for (const l of une.lignes!) if (l.restante > 0) q.set(`p:${l.produit}`, (q.get(`p:${l.produit}`) ?? 0) + l.restante);
    assert.deepEqual(new Map(r.get(une.nom!)!.map((x) => [x.cle, x.quantite])), q);
    const avant = process.env.SAV_CLE_HACHAGE;
    delete process.env.SAV_CLE_HACHAGE;
    try { await assert.rejects(lireProduitsDesCommandes(base.db, [une.nom!]), /SAV_CLE_HACHAGE/); } finally { process.env.SAV_CLE_HACHAGE = avant; }
  });

  it('joursAMaturer : jours <= aujourd\'hui − 90 calculés moins de 90 jours après leur date, du plus ancien, limite (MD4 : un jour calculé à jour + 89 y est, à jour + 90 non)', async () => {
    await base.sql`update ventes_jours set calcule_le = (jour + 89)::timestamp at time zone 'Europe/Paris' + interval '12 hours' where jour = '2026-08-26'`;
    await base.sql`update ventes_jours set calcule_le = (jour + 90)::timestamp at time zone 'Europe/Paris' + interval '1 hour' where jour = '2026-08-27'`;
    const aujourdhui = '2026-11-25'; // − 90 = 2026-08-27
    const j = await joursAMaturer(base.db, aujourdhui, 10);
    assert.deepEqual(j, ['2026-08-25', '2026-08-26']);
    assert.deepEqual(await joursAMaturer(base.db, aujourdhui, 1), ['2026-08-25']);
    assert.deepEqual(await joursAMaturer(base.db, '2026-11-23', 10), ['2026-08-25']);
  });
});

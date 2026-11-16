// Job de l'agrégat quotidien des ventes (jobs/ventes.ts) par le chemin réel : vraie base jetable (SAV_TEST_DATABASE_URL locale, migrée), vrai connecteur
// Shopify, faux fetch seulement (jobs/ventes-boutique-factice.ts : aucun appel réseau). Premier lancement, lecture incrémentale, reprise après coupure,
// double lancement, bornes, jour pas lu en entier, portée read_all_orders, changement d'heure, jour de Paris, garde-fous du CLI.
// Sans base : arguments du CLI et bornes de la spec.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { reessaisShopify } from '../connectors/shopify.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { ventesJours, ventesJoursProduits } from '../store/schema-ventes.ts';
import { CLE_CATALOGUE, CLE_MAJ, deverrouillerVentes, hacheurDeLEnvironnement, lireAgregat, lireMaj, verrouillerVentes } from '../store/ventes.ts';
import { evolutionProduits } from '../application/lib/business.ts';
import { jourDeParis, jourPlus, joursDe } from '../store/ventes-calcul.ts';
import { BUDGET_MS, BUDGET_RATTRAPAGE_MS, PAGES_MAX, RATTRAPAGE_JOURS_MAX, codeDeSortie, lancerVentes, lireArguments, optionsDuCli, resumerBilan } from './ventes.ts';
import { boutiqueFactice } from './ventes-boutique-factice.ts';
import type { CommandeFactice } from './ventes-boutique-factice.ts';

const DEPART = new Date('2026-11-13T15:07:00Z'); // vendredi 16 h 07 à Paris
const AUJOURDHUI = '2026-11-13';
const SOIXANTE_ET_UN = joursDe(jourPlus(AUJOURDHUI, -60), AUJOURDHUI);
const CLI = fileURLToPath(new URL('./ventes.ts', import.meta.url));
const CLE_ESSAI = 'cle-de-test-synthetique-job-ventes-0123456789-pas-un-secret';

// Une commande de 10 € le matin de chaque jour suivi, deux unités de Gel.
const habituelles = (): CommandeFactice[] => SOIXANTE_ET_UN.map((jour, i) => ({ id: 1000 + i, creeeLe: `${jour}T10:00:00Z`, total: '10.00', lignes: [{ titre: 'Gel', quantite: 2, restante: 2, produit: 7 }] }));

type RequeteVentes = Parameters<typeof verrouillerVentes>[0];
describe('arguments et bornes (sans base)', () => {
  it('--rattrapage : 1 à 90 jours seulement ; la sonde est une option à part', () => {
    assert.deepEqual(lireArguments([]), { sonde: false });
    assert.deepEqual(lireArguments(['--rattrapage', '90']), { rattrapage: 90, sonde: false });
    assert.deepEqual(lireArguments(['--sonde']), { sonde: true });
    for (const v of ['91', '0', '-3', 'x', '', '1.5', '1000']) assert.throws(() => lireArguments(['--rattrapage', v]), /--rattrapage/, v);
    assert.throws(() => lireArguments(['--rattrapage']), /--rattrapage/);
  });

  it('optionsDuCli (la décision de main, le pas qui tourne en production) : coupé par défaut, ouvert par la seule valeur exacte « oui », hacheur seulement alors', () => {
    for (const env of [{}, { VENTES_DETAIL: '' }, { VENTES_DETAIL: 'Oui' }, { VENTES_DETAIL: 'true' }, { VENTES_DETAIL: '1' }, { VENTES_DETAIL: ' oui' }, { PATH: '/usr/bin', HOME: '/x' }]) {
      const o = optionsDuCli(env);
      assert.equal(o.detail, false, JSON.stringify(env));
      assert.equal('hacheur' in o, false, 'coupé : aucun hacheur');
    }
    const ouvert = optionsDuCli({ VENTES_DETAIL: 'oui' });
    assert.equal(ouvert.detail, true);
    assert.equal(typeof ouvert.hacheur?.client, 'function');
    assert.equal(typeof ouvert.hacheur?.commande, 'function');
  });

  it('les bornes de la spec : 4 minutes, 200 pages, rattrapage de 15 minutes et de 90 jours au plus', () => {
    assert.equal(BUDGET_MS, 240_000);
    assert.equal(PAGES_MAX, 200);
    assert.equal(BUDGET_RATTRAPAGE_MS, 900_000);
    assert.equal(RATTRAPAGE_JOURS_MAX, 90);
  });
});

describe('lancerVentes : hacheur obligatoire à l\'exécution', () => {
  it('sans hacheur (appelant non typé) : lève avant toute lecture ou écriture, au lieu d\'écrire des jours à clés nulles', async () => {
    const b = boutiqueFactice([], { maintenant: DEPART });
    await assert.rejects(
      lancerVentes({ db: undefined as never, config: b.config, maintenant: DEPART, journal: () => {}, detail: true } as never),
      /hacheur obligatoire/,
    );
  });

  it('détail coupé : aucun hacheur n\'est exigé (rien n\'est haché), le lancement ne lève pas pour cette raison', async () => {
    const b = boutiqueFactice([], { maintenant: DEPART });
    await assert.rejects(
      lancerVentes({ db: undefined as never, config: b.config, maintenant: DEPART, journal: () => {}, detail: false } as never),
      (e: Error) => !/hacheur obligatoire/.test(e.message),
    );
  });

});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('job des ventes sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const etat = async () => ({
    maj: (await lireMaj(base.db))?.toISOString() ?? null,
    jours: (await base.db.select().from(ventesJours).orderBy(ventesJours.jour)).map((j) => ({ ...j, calculeLe: j.calculeLe?.toISOString() ?? null })),
    produits: await base.db.select().from(ventesJoursProduits).orderBy(ventesJoursProduits.jour, ventesJoursProduits.produitCle),
  });
  const lancer = (b: ReturnType<typeof boutiqueFactice>, o: Partial<Parameters<typeof lancerVentes>[0]> = {}) =>
    lancerVentes({ db: base.db, config: b.config, maintenant: DEPART, journal: () => {}, hacheur: hacheurDeLEnvironnement(), detail: true, ...o });

  before(async () => { base = ouvrir(URL_BASE!); process.env.SAV_CLE_HACHAGE = CLE_ESSAI; });
  beforeEach(async () => {
    reessaisShopify.max = 0;
    reessaisShopify.attenteBaseMs = 0;
    await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
    await base.sql`delete from curseurs where cle like 'ventes:%'`;
    await base.sql`delete from parametres where cle = 'interrupteur_arret'`;
    await base.sql`drop trigger if exists test_ventes_refus on ventes_jours`;
  });
  after(async () => { if (base) { await base.sql`drop trigger if exists test_ventes_refus on ventes_jours`; await base.fermer(); } });

  it('le signal de l\'appelant (Actualiser) coupe la lecture en vol bien avant le budget : borne, aucune commande lue, rien d\'écrit', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    const bloquee: typeof b.config = { ...b.config, fetch: ((_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((_, rejette) => {
      init?.signal?.addEventListener('abort', () => rejette(new TypeError('coupé')));
    })) as typeof fetch };
    const controle = new AbortController();
    setTimeout(() => controle.abort(), 100);
    const t0 = Date.now();
    const r = await lancer(b, { config: bloquee, signal: controle.signal, budgetMs: 60_000 });
    assert.ok(Date.now() - t0 < 5_000, `coupé par le signal (${Date.now() - t0} ms)`);
    assert.equal(r.etat, 'borne');
    assert.equal(b.appels.filter((x) => x.nom === 'CommandesDuJour').length, 0);
    assert.ok((await etat()).jours.every((x) => x.calculeLe === null), 'aucun jour calculé : seulement marqués à refaire');
  });

  it('premier lancement sans état : curseur = instant de départ, 61 jours calculés (même vides), plus rien à refaire, la page lit l\'agrégat', async () => {
    const b = boutiqueFactice(habituelles().filter((c) => c.id % 7 !== 0), { maintenant: DEPART }); // quelques jours sans commande
    const r = await lancer(b);
    assert.equal(r.amorce, true);
    assert.equal(r.etat, 'ok');
    assert.equal(r.joursRecalcules.length, 61);
    assert.deepEqual(r.joursRestants, []);
    const e = await etat();
    assert.equal(e.maj, DEPART.toISOString());
    assert.equal(e.jours.length, 61);
    assert.ok(e.jours.every((j) => !j.aRefaire && j.calculeLe !== null && j.commandes !== null));
    assert.ok(e.jours.some((j) => j.commandes === 0 && j.totalCentimes === 0), 'un jour sans commande est un zéro calculé, pas un trou');
    const l = await lireAgregat(base.db);
    assert.ok(l.ok, 'aucun jour manquant ni à refaire');
  });

  it('incrémental : un remboursement sur un vieux jour refait CE jour seulement ; les autres ne sont pas relus ni récrits', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    const avant = await etat();
    // Une unité remboursée sur la commande du 20 octobre (currentQuantity 1), modifiée le 13 novembre à 17 h UTC.
    const vieille = b.commandes.find((c) => c.creeeLe.startsWith('2026-10-20'))!;
    vieille.lignes = [{ titre: 'Gel', quantite: 2, restante: 1, produit: 7 }];
    vieille.rembourse = '5.00';
    vieille.misAJourLe = '2026-11-13T17:00:00Z';
    b.appels.length = 0;
    const r = await lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z') });
    assert.equal(r.etat, 'ok');
    assert.deepEqual(r.joursRecalcules, ['2026-10-20']);
    const apres = await etat();
    assert.equal(apres.jours.find((j) => j.jour === '2026-10-20')!.rembourseCentimes, 500);
    assert.deepEqual(apres.produits.filter((p) => p.jour === '2026-10-20').map((p) => p.quantite), [1]);
    for (const j of avant.jours.filter((x) => x.jour !== '2026-10-20' && x.jour !== AUJOURDHUI)) assert.deepEqual(apres.jours.find((x) => x.jour === j.jour), j, j.jour);
    assert.equal(b.appels.filter((a) => a.nom === 'CommandesDuJour').length, 1);
    assert.equal(apres.maj, '2026-11-13T17:30:00.000Z');
  });

  it('une commande annulée est comptée à part ; une commande supprimée n\'est retirée qu\'au recalcul du jour (si une autre commande le touche, ou au rattrapage)', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    const c = b.commandes.find((x) => x.creeeLe.startsWith('2026-10-21'))!;
    b.commandes.push({ id: 5001, creeeLe: '2026-10-21T11:00:00Z', total: '99.00', annuleeLe: '2026-10-21T12:00:00Z', misAJourLe: '2026-11-13T17:00:00Z' });
    c.misAJourLe = '2026-11-13T17:00:00Z';
    const gone = b.commandes.find((x) => x.creeeLe.startsWith('2026-10-22'))!;
    b.commandes.splice(b.commandes.indexOf(gone), 1);
    gone.misAJourLe = '2026-11-13T17:00:00Z'; // supprimée : n'apparaît plus ; son jour n'est refait que si une autre commande le touche
    b.commandes.push({ id: 5002, creeeLe: '2026-10-22T09:00:00Z', total: '1.00', misAJourLe: '2026-11-13T17:00:00Z' });
    await lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z') });
    const j21 = (await etat()).jours.find((j) => j.jour === '2026-10-21')!;
    assert.deepEqual([j21.commandes, j21.annulees, j21.totalCentimes], [1, 1, 1000]);
    const j22 = (await etat()).jours.find((j) => j.jour === '2026-10-22')!;
    assert.deepEqual([j22.commandes, j22.totalCentimes], [1, 100]); // seule la commande restante compte
  });

  it('une suppression sans autre mise à jour du jour n\'est PAS vue par la lecture incrémentale : la commande reste comptée jusqu\'au rattrapage', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    b.commandes.splice(b.commandes.findIndex((x) => x.creeeLe.startsWith('2026-10-22')), 1); // supprimée, aucune autre commande ne bouge
    await lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z') });
    assert.deepEqual((await etat()).jours.find((j) => j.jour === '2026-10-22')!.commandes, 1, 'limite documentée : une suppression ne passe pas par updated_at');
    await lancer(b, { rattrapageJours: 30, maintenant: new Date('2026-11-13T18:00:00Z') });
    assert.equal((await etat()).jours.find((j) => j.jour === '2026-10-22')!.commandes, 0);
  });

  it('produit supprimé dans Shopify (product null) : UN seul produit au classement, pas deux « Gel », et aucune évolution inventée', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    for (const c of b.commandes) c.lignes = c.lignes!.map((l) => ({ ...l, produit: null }));
    b.commandes.find((x) => x.creeeLe.startsWith('2026-11-05'))!.misAJourLe = '2026-11-13T17:00:00Z'; // un seul jour recalculé : il passe en t:gel, les autres restent en p:7
    await lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z') });
    const l = await lireAgregat(base.db);
    assert.ok(l.ok);
    if (!l.ok) return;
    assert.deepEqual(l.agregat.produits.courante.map((p) => [p.titre, p.quantite]), [['Gel', 60]]);
    assert.deepEqual(l.agregat.produits.precedente.map((p) => [p.titre, p.quantite]), [['Gel', 60]]);
    const e = evolutionProduits(l.agregat.produits.courante, l.agregat.produits.precedente);
    assert.deepEqual([e.monte.length, e.baisse.length], [0, 0]);
  });

  it('échec après le marquage : la page reste sur l\'agrégat (jour calculé, seulement à refaire) et dit la date de son dernier calcul', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    b.commandes.find((c) => c.creeeLe.startsWith('2026-11-10'))!.misAJourLe = '2026-11-13T17:00:00Z';
    b.appels.length = 0;
    b.casseAuAppel = 3; // 1 mises à jour, 2 capacité du seau, 3 jour : coupée
    await assert.rejects(lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z') }), /réseau/);
    const j = (await etat()).jours.find((x) => x.jour === '2026-11-10')!;
    assert.deepEqual([j.aRefaire, j.calculeLe !== null], [true, true]);
    const l = await lireAgregat(base.db);
    assert.ok(l.ok, 'jamais « lecture partielle » pour un jour déjà calculé');
    if (l.ok) assert.equal(l.agregat.aRefaireDepuis!.toISOString(), DEPART.toISOString());
  });

  it('un jour de Paris, pas un jour UTC : une commande créée à 23 h 30 UTC marque le lendemain', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    b.commandes.push({ id: 6001, creeeLe: '2026-11-05T23:30:00Z', total: '7.00', misAJourLe: '2026-11-13T17:00:00Z' }); // 00 h 30 le 6 à Paris
    await lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z') });
    assert.equal(jourDeParis('2026-11-05T23:30:00Z'), '2026-11-06');
    const e = await etat();
    const j6 = e.jours.find((j) => j.jour === '2026-11-06')!;
    assert.equal(j6.commandes, 2); // l'habituelle du 6 à 10 h UTC et la commande de 00 h 30
    assert.equal(j6.totalCentimes, 1700);
    assert.equal(e.jours.find((j) => j.jour === '2026-11-05')!.commandes, 1);
  });

  it('25 octobre 2026 (journée de 25 h) : la commande de 23 h 30 Paris (22 h 30 UTC) est dans le 25, pas perdue par un +24 h', async () => {
    const b = boutiqueFactice([...habituelles(), { id: 7001, creeeLe: '2026-10-25T22:30:00Z', total: '3.00' }, { id: 7002, creeeLe: '2026-10-24T22:00:00Z', total: '4.00' }], { maintenant: DEPART });
    await lancer(b);
    const j25 = (await etat()).jours.find((j) => j.jour === '2026-10-25')!;
    assert.equal(j25.commandes, 3); // habituelle 10 h UTC, 22 h 30 UTC (23 h 30 Paris), et 22 h 00 UTC la veille = minuit Paris pile
    assert.equal(j25.totalCentimes, 1000 + 300 + 400);
    assert.equal((await etat()).jours.find((j) => j.jour === '2026-10-26')!.commandes, 1);
  });

  it('11e ligne : une commande de 12 lignes est comptée entière dans l\'agrégat', async () => {
    const lignes = Array.from({ length: 12 }, (_, i) => ({ titre: `P${i}`, quantite: 1, restante: 1, produit: 200 + i }));
    const b = boutiqueFactice([...habituelles(), { id: 8001, creeeLe: '2026-11-02T12:00:00Z', total: '50.00', lignes }], { maintenant: DEPART });
    await lancer(b);
    const du2 = (await etat()).produits.filter((p) => p.jour === '2026-11-02');
    assert.equal(du2.filter((p) => p.produitCle.startsWith('p:2')).length, 12);
    assert.ok(du2.some((p) => p.produitCle === 'p:211'), 'la 12e ligne est là');
  });

  it('reprise : une coupure à la page 3 des mises à jour laisse un état sain (rien d\'avancé sans marquage), et relancer donne le même état final qu\'un lancement sans coupure', async () => {
    const parfait = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(parfait);
    // Six commandes touchées ensuite, deux par page : la page 3 est coupée.
    const touches = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06'];
    const modifie = (b: ReturnType<typeof boutiqueFactice>) => touches.forEach((jour, i) => {
      const c = b.commandes.find((x) => x.creeeLe.startsWith(jour))!;
      c.total = '20.00';
      c.misAJourLe = `2026-11-13T17:0${i}:00Z`;
    });
    modifie(parfait);
    parfait.taillePage = 2;
    await lancer(parfait, { maintenant: new Date('2026-11-13T18:00:00Z') });
    const attendu = await etat();

    await base.sql`truncate ventes_jours_produits, ventes_jours restart identity cascade`;
    await base.sql`delete from curseurs where cle = ${CLE_MAJ}`;
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    modifie(b);
    b.taillePage = 2;
    b.appels.length = 0;
    b.casseAuAppel = 3; // page 3 des mises à jour
    await assert.rejects(lancer(b, { maintenant: new Date('2026-11-13T18:00:00Z') }), /réseau/);
    const milieu = await etat();
    // pages 1 et 2 : jours marqués, curseur avancé au dernier updatedAt de la page 2 (17 h 03), pas au-delà
    assert.equal(milieu.maj, '2026-11-13T17:03:00.000Z');
    assert.deepEqual(milieu.jours.filter((j) => j.aRefaire).map((j) => j.jour), ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04']);
    b.casseAuAppel = undefined;
    await lancer(b, { maintenant: new Date('2026-11-13T18:00:00Z') });
    const final = await etat();
    assert.deepEqual(final.jours.map((j) => ({ ...j, calculeLe: null })), attendu.jours.map((j) => ({ ...j, calculeLe: null })));
    assert.deepEqual(final.produits, attendu.produits);
    assert.equal(final.maj, attendu.maj);
  });

  it('une coupure au milieu de la lecture d\'un jour n\'écrit rien : le jour reste à refaire avec ses anciens chiffres entiers, jamais un demi-jour', async () => {
    const b = boutiqueFactice([...habituelles(), { id: 4001, creeeLe: '2026-10-10T14:00:00Z', total: '20.00' }], { maintenant: DEPART });
    await lancer(b);
    const c = b.commandes.find((x) => x.id === 1000 + SOIXANTE_ET_UN.indexOf('2026-10-10'))!;
    c.total = '55.00';
    c.misAJourLe = '2026-11-13T17:00:00Z';
    b.taillePage = 1; // le jour du 10 octobre (2 commandes) se lit en 2 pages
    b.appels.length = 0;
    b.casseAuAppel = 5; // 1 mises à jour, 2 catalogue (vide, donc relu), 3 capacité du seau, 4 page 1 du jour, 5 page 2 du jour : coupée
    const avant = await etat();
    await assert.rejects(lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z') }), /réseau/);
    assert.deepEqual(b.appels.map((a) => a.nom), ['CommandesMisesAJour', 'CatalogueVariantes', 'CapaciteDuSeau', 'CommandesDuJour', 'CommandesDuJour']);
    const apres = await etat();
    const j10 = apres.jours.find((j) => j.jour === '2026-10-10')!;
    assert.equal(j10.aRefaire, true);
    assert.equal(j10.totalCentimes, 3000, 'les anciens chiffres restent entiers (10 + 20 €)');
    assert.deepEqual(apres.produits.filter((p) => p.jour === '2026-10-10'), avant.produits.filter((p) => p.jour === '2026-10-10'));
    b.casseAuAppel = undefined;
    await lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z') });
    const fin = (await etat()).jours.find((j) => j.jour === '2026-10-10')!;
    assert.equal(fin.aRefaire, false);
    assert.equal(fin.totalCentimes, 7500);
  });

  it('un jour pas lu en entier (borne de pages) n\'est pas écrit et reste à refaire ; sortie normale', async () => {
    const dix = Array.from({ length: 45 }, (_, i) => ({ id: 9000 + i, creeeLe: '2026-11-04T10:00:00Z', total: '1.00' }));
    const b = boutiqueFactice([...habituelles(), ...dix], { maintenant: DEPART, taillePage: 10 });
    await lancer(b); // le 4 : 46 commandes, 5 pages de 10, budget de pages large
    assert.equal((await etat()).jours.find((j) => j.jour === '2026-11-04')!.commandes, 46);
    b.commandes.find((c) => c.id === 9000)!.misAJourLe = '2026-11-13T17:00:00Z';
    const e0 = await etat();
    const r = await lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z'), pagesMax: 3 }); // 1 page de mises à jour, puis le jour (5 pages) dépasse
    assert.equal(r.etat, 'borne');
    const e1 = await etat();
    const j4 = e1.jours.find((j) => j.jour === '2026-11-04')!;
    assert.equal(j4.aRefaire, true);
    assert.deepEqual([j4.commandes, j4.totalCentimes, j4.calculeLe], [e0.jours.find((j) => j.jour === '2026-11-04')!.commandes, e0.jours.find((j) => j.jour === '2026-11-04')!.totalCentimes, e0.jours.find((j) => j.jour === '2026-11-04')!.calculeLe]);
    assert.deepEqual(e1.produits.filter((p) => p.jour === '2026-11-04'), e0.produits.filter((p) => p.jour === '2026-11-04'));
    assert.deepEqual(r.joursRestants.includes('2026-11-04'), true);
  });

  it('bornes atteintes (temps nul) : le reste garde a_refaire et repart au lancement suivant ; aucune lecture de jour', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    const r = await lancer(b, { budgetMs: 0 });
    assert.equal(r.etat, 'borne');
    assert.equal(r.joursRecalcules.length, 0);
    assert.equal(r.joursRestants.length, 61);
    assert.equal(b.appels.filter((a) => a.nom === 'CommandesDuJour').length, 0);
    const r2 = await lancer(b);
    assert.equal(r2.etat, 'ok');
    assert.equal(r2.joursRecalcules.length, 61);
  });

  it('un jour neuf sans aucune commande est créé puis calculé vide : il ne reste pas « absent » et la page garde l\'agrégat', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    // Lundi 16 novembre à 16 h 07 : les 14 et 15 (week-end) n'ont aucune commande, rien ne les touche.
    const r = await lancer(b, { maintenant: new Date('2026-11-16T15:07:00Z') });
    assert.ok(r.joursRecalcules.includes('2026-11-14') && r.joursRecalcules.includes('2026-11-15'));
    const e = await etat();
    for (const jour of ['2026-11-14', '2026-11-15']) {
      const j = e.jours.find((x) => x.jour === jour)!;
      assert.deepEqual([j.commandes, j.totalCentimes, j.aRefaire], [0, 0, false]);
    }
    assert.ok((await lireAgregat(base.db)).ok);
  });

  it('double lancement : le second, dans l\'heure et sans jour à refaire, ne lit rien ; un lancement forcé ensuite donne un état identique', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    const e1 = await etat();
    b.appels.length = 0;
    const r = await lancer(b, { maintenant: new Date(DEPART.getTime() + 30 * 60_000) });
    assert.equal(r.etat, 'rapide');
    assert.equal(b.appels.length, 0);
    assert.deepEqual(await etat(), e1);
    // Plus d'une heure après, sans rien de nouveau : une lecture de mises à jour, aucun jour refait, mêmes tables.
    const r2 = await lancer(b, { maintenant: new Date(DEPART.getTime() + 2 * 3_600_000) });
    assert.equal(r2.etat, 'ok');
    assert.equal(b.appels.filter((a) => a.nom === 'CommandesDuJour').length, 0);
    const e2 = await etat();
    assert.deepEqual({ ...e2, maj: null }, { ...e1, maj: null });
  });

  it('curseur : ni avancé avant le marquage ni sans lui (une transaction) — un marquage refusé par la base laisse le curseur où il était', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    const avant = await lireMaj(base.db);
    b.commandes.find((c) => c.creeeLe.startsWith('2026-10-12'))!.misAJourLe = '2026-11-13T17:00:00Z';
    await base.sql.unsafe(`create or replace function test_ventes_refus() returns trigger language plpgsql as $$ begin if new.jour = '2026-10-12' and new.a_refaire then raise exception 'marquage refuse'; end if; return new; end $$`);
    await base.sql.unsafe('create trigger test_ventes_refus before insert or update on ventes_jours for each row execute function test_ventes_refus()');
    await assert.rejects(lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z') }), /marquage|Failed query/);
    assert.equal((await lireMaj(base.db))!.toISOString(), avant!.toISOString(), 'le curseur n\'a pas avancé : la commande sera relue');
    await base.sql`drop trigger test_ventes_refus on ventes_jours`;
    await lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z') });
    assert.equal((await lireMaj(base.db))!.toISOString(), '2026-11-13T17:30:00.000Z');
  });

  it('sans la portée read_all_orders : un jour de plus de 60 jours n\'est jamais écrit vide (Shopify omet ses commandes sans erreur) ; avec elle, il est lu', async () => {
    const anciennes: CommandeFactice[] = [{ id: 20001, creeeLe: '2026-09-01T10:00:00Z', total: '30.00' }, { id: 20002, creeeLe: '2026-08-20T10:00:00Z', total: '40.00' }];
    const sans = boutiqueFactice([...habituelles(), ...anciennes], { maintenant: DEPART, portees: 'read_orders' });
    await lancer(sans);
    const r = await lancer(sans, { rattrapageJours: 90 });
    assert.ok(r.joursSansPortee.includes('2026-09-01') && r.joursSansPortee.includes('2026-08-20'));
    const e = await etat();
    assert.equal(e.jours.find((j) => j.jour === '2026-09-01')!.aRefaire, true);
    assert.equal(e.jours.find((j) => j.jour === '2026-09-01')!.calculeLe, null, 'jamais un zéro calculé');
    assert.ok(resumerBilan(r).some((l) => l.includes('read_all_orders')));
    const avec = boutiqueFactice([...habituelles(), ...anciennes], { maintenant: DEPART });
    await lancer(avec, { rattrapageJours: 90 });
    const e2 = await etat();
    assert.deepEqual([e2.jours.find((j) => j.jour === '2026-09-01')!.commandes, e2.jours.find((j) => j.jour === '2026-09-01')!.totalCentimes], [1, 3000]);
    assert.equal(e2.jours.find((j) => j.jour === '2026-08-20')!.aRefaire, false);
  });

  it('borne de temps tenue même si Shopify ne répond plus : un appel bloqué est coupé au budget, sortie normale (borne), jamais une erreur', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    const bloquee: typeof b.config = { ...b.config, fetch: ((_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((_, rejette) => {
      init?.signal?.addEventListener('abort', () => rejette(new TypeError('coupé')));
    })) as typeof fetch };
    const apres = new Date(DEPART.getTime() + 2 * 3_600_000);
    for (const jeton of [{ jeton: 'j', expireLe: Date.now() + 3_600_000, portees: ['read_orders', 'read_all_orders'] }, undefined]) {
      const t0 = Date.now();
      const r = await lancerVentes({ db: base.db, config: bloquee, maintenant: apres, journal: () => {}, budgetMs: 300, jeton, hacheur: hacheurDeLEnvironnement() });
      assert.ok(Date.now() - t0 < 5_000, `coupé au budget (${Date.now() - t0} ms)`);
      assert.equal(r.etat, 'borne');
    }
  });

  it('sans read_all_orders : le jour aujourd\'hui − 60 (exigé par la page) n\'est jamais écrit vide ; le job le dit, sort en erreur, et les autres jours sont calculés', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART, portees: 'read_orders' });
    const r = await lancer(b);
    assert.deepEqual(r.joursSansPortee, [jourPlus(AUJOURDHUI, -60)]);
    assert.equal(r.joursRecalcules.length, 60);
    assert.equal(codeDeSortie(r, false), 1, 'la page ne peut pas servir l\'agrégat : ce n\'est pas un succès');
    assert.equal(codeDeSortie({ ...r, joursSansPortee: [] }, false), 0);
    assert.equal(codeDeSortie(r, true), 0, 'un rattrapage de jours anciens ne fait pas échouer le job');
    assert.ok(resumerBilan(r).some((l) => /read_all_orders/.test(l)));
    const j = (await etat()).jours.find((x) => x.jour === jourPlus(AUJOURDHUI, -60))!;
    assert.equal(j.calculeLe, null, 'jamais un zéro calculé');
    const avec = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(avec);
    assert.ok((await lireAgregat(base.db)).ok, 'avec la portée : agrégat complet');
  });

  it('une commande ancienne mise à jour (hors des 61 jours suivis) ne fait pas recalculer son jour ; un jour ancien laissé à refaire n\'empêche pas la sortie rapide', async () => {
    const ancienne: CommandeFactice = { id: 20001, creeeLe: '2026-09-01T10:00:00Z', total: '30.00' };
    const b = boutiqueFactice([...habituelles(), ancienne], { maintenant: DEPART });
    await lancer(b);
    ancienne.misAJourLe = '2026-11-13T17:00:00Z';
    b.appels.length = 0;
    await lancer(b, { maintenant: new Date('2026-11-13T17:30:00Z') });
    assert.equal(b.appels.filter((a) => a.nom === 'CommandesDuJour').length, 0);
    assert.equal((await etat()).jours.some((j) => j.jour === '2026-09-01'), false, 'hors fenêtre : jamais marqué');
    await lancer(b, { rattrapageJours: 90, maintenant: new Date('2026-11-13T17:35:00Z'), budgetMs: 60_000 });
    await base.sql`update ventes_jours set a_refaire = true where jour = '2026-09-01'`;
    b.appels.length = 0;
    const r = await lancer(b, { maintenant: new Date('2026-11-13T17:40:00Z') });
    assert.equal(r.etat, 'rapide');
    assert.equal(b.appels.length, 0);
  });

  it('rattrapage : marque les N derniers jours et les recalcule sans toucher au curseur', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    const avant = await lireMaj(base.db);
    b.commandes.find((c) => c.creeeLe.startsWith('2026-11-01'))!.total = '77.00'; // sans mise à jour : seul un rattrapage le verra
    const r = await lancer(b, { rattrapageJours: 15, maintenant: new Date('2026-11-13T20:00:00Z') });
    assert.equal(r.joursRecalcules.length, 15);
    assert.equal((await etat()).jours.find((j) => j.jour === '2026-11-01')!.totalCentimes, 7700);
    assert.equal((await lireMaj(base.db))!.toISOString(), avant!.toISOString());
    await assert.rejects(lancer(b, { rattrapageJours: 91 }), /--rattrapage/);
  });

  it('page : la lecture d\'une période complète ne dit jamais « à refaire » ; un jour oublié la fait retomber sur le repli', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    assert.ok((await lireAgregat(base.db)).ok);
    await base.sql`delete from ventes_jours where jour = '2026-10-20'`;
    const l = await lireAgregat(base.db);
    assert.deepEqual([l.ok, !l.ok && l.raison], [false, 'jours_manquants']);
  });

  it('Mes chiffres (§D.6) : le recalcul écrit le niveau commande (clés hachées, coût du catalogue relu d\'abord), et le catalogue n\'est relu qu\'une fois par 24 h', async () => {
    const variantes = [{ variante: 71, produit: 7, titre: 'Gel', statut: 'ACTIVE', creeLe: '2025-01-01T00:00:00Z', cout: '3.00', devise: 'EUR', stock: 5, suivi: true }];
    const cmds = habituelles().map((c) => ({ ...c, lignes: c.lignes!.map((l) => ({ ...l, variante: 71, montant: '10.00' })), client: 9_000_001 + (c.id % 4) }));
    const b = boutiqueFactice(cmds, { maintenant: DEPART, variantes });
    await lancer(b);
    assert.equal(b.appels.filter((a) => a.nom === 'CatalogueVariantes').length, 1);
    const [j] = await base.sql`select count(*)::int as n, count(detail_le)::int as d, sum(cout_centimes)::bigint as cout from ventes_jours`;
    assert.deepEqual([j!.n, j!.d, Number(j!.cout)], [61, 61, 61 * 2 * 300]);
    const [c] = await base.sql`select count(*)::int as n, count(distinct client_cle)::int as clientes, bool_and(commande_cle ~ '^[0-9a-f]{64}$') as hex from ventes_commandes`;
    assert.deepEqual([c!.n, c!.clientes, c!.hex], [61, 4, true]);
    assert.ok((await base.sql`select valeur from curseurs where cle = ${CLE_CATALOGUE}`).length === 1);
    await lancer(b, { maintenant: new Date(DEPART.getTime() + 2 * 3_600_000), rattrapageJours: 2 });
    assert.equal(b.appels.filter((a) => a.nom === 'CatalogueVariantes').length, 1, 'relevé de moins de 24 h : pas relu');
  });

  it('forcer et joursForces (Actualiser, §D.8) : dans l\'heure, sans commande modifiée, les N derniers jours sont relus quand même ; sans forcer : rapide', async () => {
    const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
    await lancer(b);
    const plusTard = new Date(DEPART.getTime() + 10 * 60_000);
    assert.equal((await lancer(b, { maintenant: plusTard })).etat, 'rapide');
    const r = await lancer(b, { maintenant: plusTard, forcer: true, joursForces: 3 });
    assert.equal(r.etat, 'ok');
    assert.deepEqual(r.joursRecalcules, [AUJOURDHUI, jourPlus(AUJOURDHUI, -1), jourPlus(AUJOURDHUI, -2)]);
    await assert.rejects(lancer(b, { joursForces: 8 }), /joursForces/);
  });

  describe('interrupteur du détail par commande (VENTES_DETAIL coupé)', () => {
    const avecClients = () => {
      const variantes = [{ variante: 71, produit: 7, titre: 'Gel', statut: 'ACTIVE', creeLe: '2025-01-01T00:00:00Z', cout: '3.00', devise: 'EUR', stock: 5, suivi: true }];
      return { variantes, cmds: habituelles().map((c) => ({ ...c, lignes: c.lignes!.map((l) => ({ ...l, variante: 71, montant: '10.00' })), client: 9_000_001 + (c.id % 4) })) };
    };
    const compte = async (t: 'ventes_commandes' | 'ventes_commandes_lignes') => Number((await base.sql`select count(*) as n from ${base.sql(t)}`)[0]!.n);
    // Hacheur espion : compte chaque appel (une clé de cliente ou de commande calculée, même non écrite, est une donnée traitée).
    const espion = () => {
      const appels = { client: 0, commande: 0 };
      const h = hacheurDeLEnvironnement();
      return { appels, hacheur: { client: (g: string) => { appels.client++; return h.client(g); }, commande: (n: string) => { appels.commande++; return h.commande(n); } } };
    };

    it('coupé : aucune ligne de commande ni de ligne, detail_le nul sur les 61 jours, aucune clé calculée (espion à 0 appel), agrégats écrits', async () => {
      const { variantes, cmds } = avecClients();
      const b = boutiqueFactice(cmds, { maintenant: DEPART, variantes });
      const e = espion();
      const r = await lancer(b, { detail: false, hacheur: e.hacheur });
      assert.equal(r.joursRecalcules.length, 61);
      assert.deepEqual(e.appels, { client: 0, commande: 0 }, 'GM6 : le hacheur n\'est pas appelé');
      assert.deepEqual([await compte('ventes_commandes'), await compte('ventes_commandes_lignes')], [0, 0]);
      const [j] = await base.sql`select count(*)::int as n, count(calcule_le)::int as c, count(detail_le)::int as d, sum(cout_centimes)::bigint as cout from ventes_jours`;
      assert.deepEqual([j!.n, j!.c, j!.d, Number(j!.cout)], [61, 61, 0, 61 * 2 * 300]);
      assert.ok((await base.sql`select 1 from ventes_jours_produits limit 1`).length > 0, 'les produits sont écrits');
      assert.ok((await lireAgregat(base.db)).ok, 'la page lit l\'agrégat');
    });

    it('coupé : sans hacheur du tout, le lancement va au bout (le hacheur n\'est qu\'un moyen du détail)', async () => {
      const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
      const r = await lancer(b, { detail: false, hacheur: undefined });
      assert.equal(r.joursRecalcules.length, 61);
      assert.equal(await compte('ventes_commandes'), 0);
    });

    it('option absente : coupé (jamais ouvert par oubli, GM13)', async () => {
      const b = boutiqueFactice(habituelles(), { maintenant: DEPART });
      await lancerVentes({ db: base.db, config: b.config, maintenant: DEPART, journal: () => {}, hacheur: hacheurDeLEnvironnement() });
      assert.equal(await compte('ventes_commandes'), 0);
      assert.equal((await base.sql`select count(detail_le)::int as d from ventes_jours`)[0]!.d, 0);
    });

    it('agrégats du jour et des produits identiques avec et sans détail (mêmes lignes, hors detail_le)', async () => {
      const { variantes, cmds } = avecClients();
      await lancer(boutiqueFactice(cmds, { maintenant: DEPART, variantes }));
      const avec = await etat();
      assert.equal(await compte('ventes_commandes'), 61);
      await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
      await base.sql`delete from curseurs where cle like 'ventes:%'`;
      await lancer(boutiqueFactice(cmds, { maintenant: DEPART, variantes }), { detail: false });
      const sans = await etat();
      const sansDetail = <T extends { detailLe: Date | null }>(l: T[]) => l.map(({ detailLe, ...reste }) => reste);
      assert.ok(sans.jours.every((j) => j.detailLe === null) && avec.jours.every((j) => j.detailLe !== null));
      assert.deepEqual(sansDetail(sans.jours), sansDetail(avec.jours));
      assert.deepEqual(sans.produits, avec.produits);
      assert.equal(sans.maj, avec.maj);
    });

    it('coupure après une écriture avec détail : un jour recalculé sans détail perd ses lignes de commande (aucun reste de la finalité non validée)', async () => {
      const { variantes, cmds } = avecClients();
      const b = boutiqueFactice(cmds, { maintenant: DEPART, variantes });
      await lancer(b);
      assert.equal(await compte('ventes_commandes'), 61);
      await lancer(b, { maintenant: new Date(DEPART.getTime() + 2 * 3_600_000), rattrapageJours: 5, detail: false });
      assert.equal(await compte('ventes_commandes'), 56, 'les 5 jours rattrapés n\'ont plus de commandes');
      assert.equal((await base.sql`select count(detail_le)::int as d from ventes_jours`)[0]!.d, 56);
    });

    it('rattrapage coupé repris : un lancement coupé en deux (borne de pages) donne le même état que d\'une traite', async () => {
      const { variantes, cmds } = avecClients();
      await lancer(boutiqueFactice(cmds, { maintenant: DEPART, variantes }), { detail: false });
      const entier = await etat();
      await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
      await base.sql`delete from curseurs where cle like 'ventes:%'`;
      const b = boutiqueFactice(cmds, { maintenant: DEPART, variantes });
      const premier = await lancer(b, { detail: false, pagesMax: 8 });
      assert.equal(premier.etat, 'borne');
      assert.ok(premier.joursRestants.length > 0);
      await lancer(b, { detail: false, forcer: true });
      assert.deepEqual(await etat(), entier);
    });
  });

  describe('CLI (processus réel, aucun appel Shopify possible)', () => {
    const lancerCli = (args: string[], env: Record<string, string>) => spawnSync(process.execPath, [CLI, ...args], {
      env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8', timeout: 30_000,
    });
    const ENV = () => ({ DATABASE_URL: URL_BASE!, SAV_CLE_HACHAGE: CLE_ESSAI, SHOPIFY_STORE_HANDLE: 'invalide.invalide', SHOPIFY_CLIENT_ID: 'i', SHOPIFY_CLIENT_SECRET: 's', SHOPIFY_API_VERSION: '2026-07' });

    it('variables manquantes : sortie 1 et le nom de la variable, jamais sa valeur', () => {
      const r = lancerCli([], { DATABASE_URL: URL_BASE! });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /variables manquantes : SAV_CLE_HACHAGE, SHOPIFY_STORE_HANDLE/);
      assert.doesNotMatch(r.stderr + r.stdout, new RegExp(URL_BASE!.split('@')[0]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    });

    it('SAV_CLE_HACHAGE trop courte : sortie 1 avant toute lecture et toute base, sans la valeur', async () => {
      await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui') on conflict (cle) do update set valeur = 'oui'`;
      const r = lancerCli([], { ...ENV(), SAV_CLE_HACHAGE: 'courte-cle' });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /SAV_CLE_HACHAGE/);
      assert.doesNotMatch(r.stdout, /interrupteur/, 'la clé est vérifiée avant la base');
      assert.doesNotMatch(r.stderr + r.stdout, /courte-cle/);
    });

    it('--rattrapage 91 : sortie 1', () => {
      const r = lancerCli(['--rattrapage', '91'], ENV());
      assert.equal(r.status, 1);
      assert.match(r.stderr, /--rattrapage/);
    });

    it('interrupteur d\'arrêt actif : sortie 0, aucune lecture (l\'hôte Shopify est invalide : un appel donnerait 1)', async () => {
      await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui') on conflict (cle) do update set valeur = 'oui'`;
      const r = lancerCli([], ENV());
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /interrupteur/);
      assert.equal(await lireMaj(base.db), null);
    });

    it('un autre lancement tient le verrou des ventes : sortie 0, aucune lecture ; le verrou du passage n\'y change rien', async () => {
      assert.equal(await verrouillerVentes(base.sql as RequeteVentes), true);
      try {
        const r = lancerCli([], ENV());
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.stdout, /autre lancement/);
      } finally {
        await deverrouillerVentes(base.sql as RequeteVentes);
      }
    });

    it('verrou libéré, hôte Shopify injoignable : la panne est une sortie 1 sans valeur secrète, et le verrou est rendu', async () => {
      const r = lancerCli([], ENV());
      assert.equal(r.status, 1);
      assert.doesNotMatch(r.stderr + r.stdout, /invalide\.invalide.*secret|\bs\b.*secret/);
      assert.equal(await verrouillerVentes(base.sql as RequeteVentes), true);
      await deverrouillerVentes(base.sql as RequeteVentes);
    });
  });
});

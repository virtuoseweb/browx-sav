// Job d'historique des ventes (jobs/ventes-histo.ts, §D.5) par le chemin réel : executerHisto (la fonction du CLI : arguments, variables, base, verrou, modes),
// vrai connecteur Shopify, faux fetch (jobs/ventes-boutique-factice.ts, 26 mois synthétiques), base jetable locale. Aucun appel réseau, aucune donnée réelle.
// Le CLI lui-même (processus) est lancé pour l'usage, la clé absente et le verrou.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { reessaisShopify } from '../connectors/shopify.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { deverrouillerVentes, hacheurDeLEnvironnement, verrouillerVentes } from '../store/ventes.ts';
import { jourDeParis, jourPlus, joursDe } from '../store/ventes-calcul.ts';
import type { Hacheur } from '../store/ventes-calcul.ts';
import { HISTO_JOURS_MAX, PREMIER_JOUR_BOUTIQUE, executerHisto, lireArgumentsHisto } from './ventes-histo.ts';
import { boutique26Mois, boutiqueFactice } from './ventes-boutique-factice.ts';
import type { CommandeFactice } from './ventes-boutique-factice.ts';

const MAINTENANT = new Date('2026-11-15T15:07:00Z'); // dimanche 16 h 07 à Paris
const AUJOURDHUI = '2026-11-15';
const FENETRE = jourPlus(AUJOURDHUI, -60); // 2026-09-16 : premier jour suivi par le cron
const CLE_ESSAI = 'cle-de-test-synthetique-histo-0123456789abcdef-pas-un-secret';
const CLI = fileURLToPath(new URL('./ventes-histo.ts', import.meta.url));

type RequeteVentes = Parameters<typeof verrouillerVentes>[0];
describe('arguments (sans base)', () => {
  const lire = (argv: string[]) => lireArgumentsHisto(argv, MAINTENANT);
  it('remplissage par défaut : depuis le 2024-10-22, jusqu\'à aujourd\'hui − 61, budget 45 minutes', () => {
    assert.equal(PREMIER_JOUR_BOUTIQUE, '2024-10-22');
    assert.equal(HISTO_JOURS_MAX, 1_100);
    assert.deepEqual(lire([]), { mode: 'remplir', depuis: '2024-10-22', jusqua: jourPlus(AUJOURDHUI, -61), budgetMin: 45, maxJours: null, reecrire: false, jour: null });
    assert.deepEqual(lire(['--maturite']).mode, 'maturite');
    assert.equal(lire(['--maturite']).maxJours, 10);
    assert.deepEqual(lire(['--essai', '2025-03-04']), { mode: 'essai', depuis: '2024-10-22', jusqua: jourPlus(AUJOURDHUI, -61), budgetMin: 45, maxJours: null, reecrire: false, jour: '2025-03-04' });
    assert.equal(lire(['--reecrire', '--depuis', '2025-01-01', '--budget', '240', '--max-jours', '3']).reecrire, true);
  });

  it('refus d\'usage : avant l\'ouverture, plus de 1 100 jours, fenêtre suivie, --reecrire sans --depuis, budget hors 1 à 240, deux modes, valeur illisible', () => {
    for (const argv of [
      ['--depuis', '2024-10-21'], ['--depuis', '2026-13-01'], ['--depuis'], ['--jusqua', FENETRE], ['--jusqua', AUJOURDHUI], ['--jusqua', jourPlus(AUJOURDHUI, -60)],
      ['--depuis', '2026-01-10', '--jusqua', '2026-01-09'], ['--reecrire'], ['--budget', '241'], ['--budget', '0'], ['--budget', 'x'], ['--max-jours', '0'], ['--max-jours', '1.5'],
      ['--maturite', '--verifier'], ['--essai'], ['--essai', 'hier'], ['--inconnu'],
    ]) assert.throws(() => lire(argv), (e: Error) => e.name === 'ErreurUsage', argv.join(' '));
    // plus de 1 100 jours en arrière : refusé pour un --depuis EXPLICITE (la boutique s'ouvre le 2024-10-22 : ce cas se présente à partir de 2027-10-27)
    assert.throws(() => lireArgumentsHisto(['--depuis', '2024-10-22'], new Date('2027-11-01T12:00:00Z')), (e: Error) => e.name === 'ErreurUsage');
  });

  it('après le 2027-10-27 la borne de 1 100 jours ne touche pas le --depuis par défaut : remplissage, --maturite (pas du workflow), --detail, --verifier restent lisibles', () => {
    const tard = new Date('2027-11-01T12:00:00Z'); // la première commande a 1 108 jours
    const plancher = jourPlus(jourDeParis(tard), -HISTO_JOURS_MAX);
    assert.ok(plancher > PREMIER_JOUR_BOUTIQUE, 'le cas se présente bien');
    for (const argv of [[], ['--maturite'], ['--maturite', '--max-jours', '10'], ['--detail'], ['--verifier'], ['--catalogue']]) {
      const a = lireArgumentsHisto(argv, tard);
      assert.equal(a.depuis, plancher, argv.join(' ') || 'remplissage');
    }
    assert.equal(lireArgumentsHisto(['--maturite', '--max-jours', '10'], new Date('2030-01-01T12:00:00Z')).mode, 'maturite');
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('historique sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const boutique = boutique26Mois(2026, MAINTENANT, { diviseur: 20 });
  const ENV = () => ({ DATABASE_URL: URL_BASE!, SAV_CLE_HACHAGE: CLE_ESSAI, VENTES_DETAIL: 'oui' }); // « oui » : le comportement d'avant
  const ENV_COUPE = (v?: string) => ({ DATABASE_URL: URL_BASE!, SAV_CLE_HACHAGE: CLE_ESSAI, ...(v === undefined ? {} : { VENTES_DETAIL: v }) });
  const fabrique = (o: Parameters<typeof boutiqueFactice>[1] = {}, commandes: CommandeFactice[] = boutique.commandes) =>
    boutiqueFactice(commandes.map((c) => ({ ...c, lignes: c.lignes?.map((l) => ({ ...l })) })), { maintenant: MAINTENANT, variantes: boutique.variantes, ...o });
  const lignes: string[] = [];
  const histo = (argv: string[], b = fabrique(), env: Record<string, string | undefined> = ENV(), o: { hacheur?: Hacheur } = {}) =>
    executerHisto(argv, env, { config: b.config, maintenant: MAINTENANT, journal: (l) => lignes.push(l), ...o });
  const jours = async () => (await base.sql`select jour::text as jour, calcule_le, detail_le, a_refaire from ventes_jours order by jour`).map((j) => ({ ...j }));
  const etat = async () => ({
    jours: (await base.sql`select jour::text, commandes, annulees, total_centimes, remises_centimes, ca_produits_centimes, cout_centimes from ventes_jours order by jour`).map((x) => ({ ...x })),
    commandes: (await base.sql`select jour::text, commande_cle, client_cle, total_centimes from ventes_commandes order by commande_cle`).map((x) => ({ ...x })),
    lignes: Number((await base.sql`select count(*) as n from ventes_commandes_lignes`)[0]!.n),
  });

  before(() => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    reessaisShopify.max = 0;
    reessaisShopify.attenteBaseMs = 0;
    lignes.length = 0;
    await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
    await base.sql`delete from curseurs where cle like 'ventes:%'`;
    await base.sql`delete from parametres where cle = 'interrupteur_arret'`;
  });
  after(async () => { await base?.fermer(); });

  it('reprise : --max-jours 3 écrit les 3 jours les plus récents de la plage ; relancé, la suite sans trou ni doublon ; relancé complet, plus rien n\'est écrit (MD2)', async () => {
    const b = fabrique();
    assert.equal(await histo(['--depuis', '2026-07-01', '--max-jours', '3'], b), 0);
    const j3 = await jours();
    assert.deepEqual(j3.map((j) => j.jour), [jourPlus(AUJOURDHUI, -63), jourPlus(AUJOURDHUI, -62), jourPlus(AUJOURDHUI, -61)]);
    assert.ok(j3.every((j) => j.calcule_le !== null && j.detail_le !== null && j.a_refaire === false));
    assert.equal(await histo(['--depuis', '2026-07-01'], b), 0);
    const tous = await jours();
    assert.deepEqual(tous.map((j) => j.jour), joursDe('2026-07-01', jourPlus(AUJOURDHUI, -61)));
    const avant = await etat();
    const appels = b.appels.length;
    assert.equal(await histo(['--depuis', '2026-07-01'], b), 0);
    assert.deepEqual(await etat(), avant);
    assert.equal(b.appels.filter((a, i) => i >= appels && a.nom === 'CommandesDuJour').length, 0, 'aucun jour relu');
    assert.ok(lignes.some((l) => /0 jour écrit/.test(l)), lignes.join('\n'));
  });

  it('aucun jour de la fenêtre suivie par le cron n\'est écrit (MD1) ; les commandes du jour concordent avec la boutique', async () => {
    assert.equal(await histo(['--depuis', '2026-08-01']), 0);
    const j = await jours();
    assert.ok(j.length > 0);
    assert.ok(j.every((x) => x.jour < FENETRE), `dernier jour écrit : ${j.at(-1)!.jour}`);
    const attendues = boutique.commandes.filter((c) => !c.annuleeLe && jourDeParis(c.creeeLe) >= '2026-08-01' && jourDeParis(c.creeeLe) < FENETRE).length;
    assert.equal(Number((await base.sql`select count(*) as n from ventes_commandes`)[0]!.n), attendues);
  });

  it('sans la portée read_all_orders : sortie 1, message clair, aucun jour écrit (MD8)', async () => {
    assert.equal(await histo(['--depuis', '2026-07-01'], fabrique({ portees: 'read_orders' })), 1);
    assert.deepEqual(await jours(), []);
    assert.ok(lignes.some((l) => /read_all_orders/.test(l)));
  });

  it('sans la portée, --maturite et --detail : sortie 1 et base intacte (Shopify rendrait des jours vides « complets », MD8 sur tous les modes qui écrivent)', async () => {
    assert.equal(await histo(['--depuis', jourPlus(AUJOURDHUI, -130)], fabrique()), 0);
    await base.sql`update ventes_jours set detail_le = null where jour in (${jourPlus(AUJOURDHUI, -100)}, ${jourPlus(AUJOURDHUI, -80)})`;
    await base.sql`update ventes_jours set calcule_le = (jour + 1)::timestamptz where jour <= ${jourPlus(AUJOURDHUI, -90)}`;
    const avant = { e: await etat(), j: await jours() };
    assert.ok(avant.e.commandes.length > 20, 'base remplie');
    for (const mode of [['--maturite', '--max-jours', '4'], ['--detail']]) {
      lignes.length = 0;
      const b = fabrique({ portees: 'read_orders' });
      assert.equal(await histo(mode, b), 1, mode.join(' '));
      assert.ok(lignes.some((l) => /read_all_orders/.test(l)), mode.join(' '));
      assert.equal(b.appels.filter((x) => x.nom === 'CommandesDuJour').length, 0, `${mode.join(' ')} : aucune lecture de jour`);
      assert.deepEqual({ e: await etat(), j: await jours() }, avant, `${mode.join(' ')} : base intacte`);
    }
  });

  it('verrou des ventes pris par un autre lancement : sortie 0 sans aucune lecture Shopify (MD7) ; interrupteur d\'arrêt : sortie 0 sans lecture', async () => {
    const autre = ouvrir(URL_BASE!);
    const b = fabrique();
    try {
      // Clé littérale, pas verrouillerVentes : un verrou pris sous une autre clé (MD7) ne doit pas passer pour le verrou commun avec jobs/ventes.ts.
      const [pris] = await autre.sql`select pg_try_advisory_lock(hashtext('browx-sav:ventes')) as ok`;
      assert.equal(pris!.ok, true);
      assert.equal(await histo(['--depuis', '2026-07-01'], b), 0);
      assert.equal(b.appels.length, 0);
      assert.ok(lignes.some((l) => /autre lancement/.test(l)));
      await autre.sql`select pg_advisory_unlock(hashtext('browx-sav:ventes'))`;
    } finally { await autre.fermer(); }
    await base.sql`insert into parametres (cle, valeur) values ('interrupteur_arret', 'oui')`;
    assert.equal(await histo(['--depuis', '2026-07-01'], b), 0);
    assert.equal(b.appels.length, 0);
    await base.sql`delete from parametres where cle = 'interrupteur_arret'`;
    assert.equal(await histo(['--depuis', jourPlus(AUJOURDHUI, -62)], b), 0);
    assert.equal(await verrouillerVentes(base.sql as RequeteVentes), true, 'verrou rendu après le lancement');
    await deverrouillerVentes(base.sql as RequeteVentes);
  });

  it('--essai : lit un jour sans rien écrire, imprime coût demandé et réel, ordersCount et l\'écart, rapprochement des lignes, lignes au coût connu', async () => {
    const jour = jourDeParis(boutique.commandes.filter((c) => c.creeeLe < '2026-06-01').at(-1)!.creeeLe);
    const b = fabrique();
    assert.equal(await histo(['--essai', jour], b), 0);
    assert.deepEqual(await jours(), []);
    assert.equal(Number((await base.sql`select count(*) as n from catalogue_variantes`)[0]!.n), 0, 'essai : le catalogue n\'est pas écrit non plus');
    const texte = lignes.join('\n');
    for (const motif of [/coût demandé/, /coût réel/, /restauration/, /commandes lues : \d+/, /ordersCount : \d+/, /écart : 0/, /rapprochement/, /lignes au coût connu/]) assert.match(texte, motif);
    assert.deepEqual([...new Set(b.appels.map((a) => a.nom))].sort(), ['CapaciteDuSeau', 'CatalogueVariantes', 'CommandesCompte', 'CommandesDuJour'].sort());
  });

  it('--verifier : agrégat égal à ordersCount mois par mois, annulées comprises (MD18) : sortie 0 ; une commande manquante : sortie 1 et l\'écart nommé', async () => {
    const b = fabrique();
    assert.equal(await histo(['--depuis', '2026-06-01'], b), 0);
    assert.ok(boutique.commandes.some((c) => c.annuleeLe && c.creeeLe >= '2026-06-01' && c.creeeLe < '2026-09-15'), 'des annulées dans la plage');
    lignes.length = 0;
    assert.equal(await histo(['--verifier'], b), 0, lignes.join('\n'));
    assert.ok(lignes.some((l) => /2026-07 : agrégat \d+, Shopify \d+, écart 0/.test(l)), lignes.join('\n'));
    b.commandes.push({ id: 990_001, creeeLe: '2026-07-15T10:00:00Z', total: '10.00', nom: '#990001' }); // créée en retard dans Shopify, absente de l'agrégat
    lignes.length = 0;
    assert.equal(await histo(['--verifier'], b), 1);
    assert.ok(lignes.some((l) => /2026-07 : agrégat \d+, Shopify \d+, écart 1/.test(l)), lignes.join('\n'));
    assert.equal((await jours()).filter((j) => j.jour === '2026-07-15').length, 1, 'lecture seule : rien de réécrit');
  });

  it('--verifier : le jour partiel (calculé avant la fin du jour) n\'est pas comparé à ordersCount, une commande arrivée après le calcul n\'est pas un écart ; le jour exclu est nommé', async () => {
    const b = fabrique();
    assert.equal(await histo(['--depuis', '2026-07-01'], b), 0);
    // Le 15 juillet est calculé à 10 h UTC (jour encore ouvert) ; une commande normale arrive à 11 h UTC, après ce calcul.
    await base.sql`update ventes_jours set calcule_le = '2026-07-15T10:00:00Z' where jour = '2026-07-15'`;
    b.commandes.push({ id: 990_002, creeeLe: '2026-07-15T11:00:00Z', total: '10.00', nom: '#990002' });
    lignes.length = 0;
    assert.equal(await histo(['--verifier'], b), 0, lignes.join('\n'));
    assert.ok(lignes.some((l) => /2026-07-15/.test(l) && /exclu|partiel/.test(l)), `jour exclu nommé : ${lignes.join('\n')}`);
    // Le même manque sur un jour calculé APRÈS sa fin reste un écart.
    await base.sql`update ventes_jours set calcule_le = '2026-07-16T03:00:00Z' where jour = '2026-07-15'`;
    lignes.length = 0;
    assert.equal(await histo(['--verifier'], b), 1);
    assert.ok(lignes.some((l) => /2026-07 : agrégat \d+, Shopify \d+, écart 1/.test(l)), lignes.join('\n'));
  });

  it('remplissage par défaut : un jour calculé avant 0035 (detail_le nul), hors fenêtre, est relu ; un jour complet ne l\'est pas (MX17)', async () => {
    const b = fabrique();
    const depuis = jourPlus(AUJOURDHUI, -70);
    assert.equal(await histo(['--depuis', depuis], b), 0);
    const ancien = jourPlus(AUJOURDHUI, -65);
    await base.sql`update ventes_jours set detail_le = null where jour = ${ancien}`;
    const avant = b.appels.filter((a) => a.nom === 'CommandesDuJour').length;
    assert.equal(await histo(['--depuis', depuis], b), 0);
    assert.equal(b.appels.filter((a) => a.nom === 'CommandesDuJour').length - avant, 1, 'seul le jour sans détail est relu');
    assert.equal((await jours()).filter((j) => j.detail_le === null).length, 0);
  });

  it('le catalogue est relu AVANT l\'écriture : sur un catalogue vide, les coûts des lignes sont en base après l\'historique (MX25)', async () => {
    assert.equal(Number((await base.sql`select count(*) as n from catalogue_variantes`)[0]!.n), 0);
    assert.equal(await histo(['--depuis', jourPlus(AUJOURDHUI, -70)]), 0);
    assert.ok(Number((await base.sql`select count(*) as n from catalogue_variantes`)[0]!.n) > 0, 'catalogue relevé');
    const [l] = await base.sql`select count(*) filter (where cout_centimes is not null)::int as avec, count(*)::int as tous from ventes_commandes_lignes`;
    assert.ok(l!.tous > 0 && l!.avec > 0, `lignes au coût connu : ${l!.avec} sur ${l!.tous}`);
    const [j] = await base.sql`select count(*) filter (where cout_centimes is not null)::int as avec from ventes_jours`;
    assert.ok(j!.avec > 0, 'coût des jours renseigné');
  });

  it('--reecrire : relit et réécrit TOUS les jours de la plage, même déjà calculés (MD21) ; refusé sans --depuis', async () => {
    const b = fabrique();
    assert.equal(await histo(['--depuis', jourPlus(AUJOURDHUI, -70)], b), 0);
    const premiers = (await jours()).map((j) => new Date(j.calcule_le).getTime());
    const plusTard = new Date(MAINTENANT.getTime() + 3_600_000);
    assert.equal(await executerHisto(['--depuis', jourPlus(AUJOURDHUI, -70), '--reecrire'], ENV(), { config: b.config, maintenant: plusTard, journal: () => {} }), 0);
    const apres = await jours();
    assert.equal(apres.length, premiers.length);
    assert.ok(apres.every((j) => new Date(j.calcule_le).getTime() === plusTard.getTime()), 'chaque jour réécrit');
    assert.equal(await histo(['--reecrire'], b), 2);
  });

  it('--detail : relit les jours hors fenêtre calculés avant 0035 (detail_le nul), pas les autres ; --maturite : au plus N jours de joursAMaturer', async () => {
    const b = fabrique();
    assert.equal(await histo(['--depuis', jourPlus(AUJOURDHUI, -130)], b), 0);
    await base.sql`update ventes_jours set detail_le = null where jour in (${jourPlus(AUJOURDHUI, -100)}, ${jourPlus(AUJOURDHUI, -80)})`;
    const avant = b.appels.filter((a) => a.nom === 'CommandesDuJour').length;
    assert.equal(await histo(['--detail'], b), 0);
    assert.equal((await jours()).filter((j) => j.detail_le === null).length, 0);
    assert.equal(b.appels.filter((a) => a.nom === 'CommandesDuJour').length - avant, 2);
    // maturité : jours calculés le jour même (calcule_le = 2026-11-15) et plus vieux que 90 jours ⇒ tous à maturer ; 4 au plus
    const anciens = (await jours()).filter((j) => j.jour <= jourPlus(AUJOURDHUI, -90));
    await base.sql`update ventes_jours set calcule_le = (jour + 1)::timestamptz, detail_le = (jour + 1)::timestamptz where jour <= ${jourPlus(AUJOURDHUI, -90)}`;
    assert.equal(await histo(['--maturite', '--max-jours', '4'], b), 0);
    const remis = (await jours()).filter((j) => new Date(j.calcule_le).getTime() === MAINTENANT.getTime() && j.jour <= jourPlus(AUJOURDHUI, -90));
    assert.deepEqual(remis.map((j) => j.jour), anciens.slice(0, 4).map((j) => j.jour));
  });

  it('preuve de bout en bout : 26 mois depuis l\'ouverture, sommes en base égales à la boutique, idempotence (0 écrit), --verifier 0, aucun gid en base', async () => {
    const b = fabrique();
    assert.equal(await histo([], b), 0, lignes.join('\n'));
    const fin = jourPlus(AUJOURDHUI, -61);
    const j = await jours();
    assert.deepEqual(j.map((x) => x.jour), joursDe(PREMIER_JOUR_BOUTIQUE, fin));
    const dans = boutique.commandes.filter((c) => jourDeParis(c.creeeLe) <= fin);
    const [s] = await base.sql`select sum(commandes)::int as c, sum(annulees)::int as a from ventes_jours`;
    assert.deepEqual([s!.c, s!.a], [dans.filter((c) => !c.annuleeLe).length, dans.filter((c) => c.annuleeLe).length]);
    const [k] = await base.sql`select count(*)::int as n, count(distinct client_cle)::int as clientes from ventes_commandes`;
    assert.equal(k!.n, dans.filter((c) => !c.annuleeLe).length);
    assert.equal(k!.clientes, new Set(dans.filter((c) => !c.annuleeLe && c.client !== null).map((c) => c.client)).size);
    const avant = await etat();
    lignes.length = 0;
    assert.equal(await histo([], b), 0);
    assert.deepEqual(await etat(), avant);
    assert.equal(await histo(['--verifier'], b), 0, lignes.join('\n'));
    // Chaque valeur texte est une clé de 64 hexadécimaux, nulle, ou la devise : jamais un gid, un numéro « #… » ni un identifiant client en clair
    // (un hexadécimal peut contenir « 900… » par hasard : on teste la forme de chaque valeur, pas une sous-chaîne).
    const textes = await base.sql`select commande_cle as c, client_cle as k, devise as d from ventes_commandes`;
    for (const t of textes) {
      for (const v of [t.c, t.k]) assert.ok(v === null || /^[0-9a-f]{64}$/.test(String(v)), String(v).slice(0, 20));
      assert.equal(t.d, 'EUR');
    }
  });

  describe('interrupteur du détail par commande (VENTES_DETAIL coupé)', () => {
    const MESSAGE = 'détail des commandes non écrit (VENTES_DETAIL)';
    const nbCommandes = async () => Number((await base.sql`select count(*) as n from ventes_commandes`)[0]!.n);
    const lectures = (b: ReturnType<typeof fabrique>) => b.appels.filter((a) => a.nom === 'CommandesDuJour').length;
    const espion = () => {
      const appels = { n: 0 };
      const h = hacheurDeLEnvironnement();
      return { appels, hacheur: { client: (g: string) => { appels.n++; return h.client(g); }, commande: (x: string) => { appels.n++; return h.commande(x); } } };
    };
    const DEPUIS = jourPlus(AUJOURDHUI, -70);

    it('remplissage : agrégats et produits écrits, aucune commande ni ligne, detail_le nul, aucune clé calculée (espion), le journal le dit UNE fois', async () => {
      const e = espion();
      assert.equal(await histo(['--depuis', DEPUIS], fabrique(), ENV_COUPE(), { hacheur: e.hacheur }), 0, lignes.join('\n'));
      const j = await jours();
      assert.deepEqual(j.map((x) => x.jour), joursDe(DEPUIS, jourPlus(AUJOURDHUI, -61)));
      assert.ok(j.every((x) => x.calcule_le !== null && x.detail_le === null && x.a_refaire === false));
      assert.equal(await nbCommandes(), 0);
      assert.equal(Number((await base.sql`select count(*) as n from ventes_commandes_lignes`)[0]!.n), 0);
      assert.ok(Number((await base.sql`select count(*) as n from ventes_jours_produits`)[0]!.n) > 0);
      assert.equal(e.appels.n, 0, 'GM6 : aucune clé de cliente ni de commande calculée');
      assert.equal(lignes.filter((l) => l.includes(MESSAGE)).length, 1, `une seule fois : ${lignes.join(' | ')}`);
    });

    it('la phrase du journal n\'est pas répétée par jour (GM10), et absente quand le détail est écrit', async () => {
      assert.equal(await histo(['--depuis', jourPlus(AUJOURDHUI, -80), '--max-jours', '6'], fabrique(), ENV_COUPE()), 0);
      assert.equal(lignes.filter((l) => l.includes('VENTES_DETAIL')).length, 1);
      lignes.length = 0;
      assert.equal(await histo(['--depuis', jourPlus(AUJOURDHUI, -80), '--max-jours', '2'], fabrique(), ENV()), 0);
      assert.equal(lignes.filter((l) => l.includes('VENTES_DETAIL')).length, 0);
    });

    it('agrégats identiques avec et sans détail sur la même plage (hors detail_le)', async () => {
      assert.equal(await histo(['--depuis', DEPUIS], fabrique(), ENV()), 0);
      const avec = await etat();
      await base.sql`truncate ventes_jours_produits, ventes_jours, ventes_commandes, ventes_commandes_lignes, catalogue_variantes, catalogue_produits restart identity cascade`;
      await base.sql`delete from curseurs where cle like 'ventes:%'`; // le catalogue est relu : mêmes coûts qu'au premier passage
      assert.equal(await histo(['--depuis', DEPUIS], fabrique(), ENV_COUPE()), 0);
      const sans = await etat();
      assert.deepEqual(sans.jours, avec.jours);
      assert.deepEqual([sans.commandes.length, sans.lignes], [0, 0]);
      assert.ok(avec.commandes.length > 0);
    });

    it('remplissage reprenable : --max-jours 3, puis la suite, puis complet : un jour calculé SANS détail est sauté (GM8), plus aucune lecture ni écriture', async () => {
      const b = fabrique();
      assert.equal(await histo(['--depuis', '2026-07-01', '--max-jours', '3'], b, ENV_COUPE()), 0);
      const j3 = await jours();
      assert.deepEqual(j3.map((j) => j.jour), [jourPlus(AUJOURDHUI, -63), jourPlus(AUJOURDHUI, -62), jourPlus(AUJOURDHUI, -61)]);
      assert.ok(j3.every((j) => j.calcule_le !== null && j.detail_le === null));
      assert.equal(await histo(['--depuis', '2026-07-01'], b, ENV_COUPE()), 0);
      assert.deepEqual((await jours()).map((j) => j.jour), joursDe('2026-07-01', jourPlus(AUJOURDHUI, -61)));
      const avant = await etat();
      const lu = lectures(b);
      lignes.length = 0;
      assert.equal(await histo(['--depuis', '2026-07-01'], b, ENV_COUPE()), 0);
      assert.deepEqual(await etat(), avant);
      assert.equal(lectures(b) - lu, 0, 'aucun jour relu : sans lui, chaque lancement relirait tout');
      assert.ok(lignes.some((l) => /0 jour écrit/.test(l)), lignes.join('\n'));
      assert.equal(await nbCommandes(), 0);
    });

    it('--detail refusé : sortie 2 et message clair, avant toute lecture Shopify et toute écriture ; autorisé par « oui »', async () => {
      const b = fabrique();
      assert.equal(await histo(['--depuis', DEPUIS], b, ENV_COUPE()), 0);
      const avant = await etat();
      const appels = b.appels.length;
      lignes.length = 0;
      assert.equal(await histo(['--detail'], b, ENV_COUPE()), 2);
      assert.ok(lignes.some((l) => /--detail/.test(l) && /VENTES_DETAIL/.test(l) && /oui/.test(l)), lignes.join(' | '));
      assert.equal(b.appels.length, appels, 'aucun appel Shopify');
      assert.deepEqual(await etat(), avant);
      for (const v of ['Oui', 'true', '1', '']) assert.equal(await histo(['--detail'], b, ENV_COUPE(v)), 2, JSON.stringify(v));
      assert.equal(await histo(['--detail'], b, ENV()), 0, 'avec « oui » : le mode existe toujours');
    });

    it('--maturite coupé : relit les jours à maturer, les écrit sans détail', async () => {
      const b = fabrique();
      assert.equal(await histo(['--depuis', jourPlus(AUJOURDHUI, -130)], b, ENV()), 0);
      await base.sql`update ventes_jours set calcule_le = (jour + 1)::timestamptz`;
      assert.equal(await histo(['--maturite', '--max-jours', '4'], b, ENV_COUPE()), 0);
      const remis = (await jours()).filter((j) => new Date(j.calcule_le).getTime() === MAINTENANT.getTime());
      assert.equal(remis.length, 4);
      assert.ok(remis.every((j) => j.detail_le === null), 'recalculés sans détail');
      const [c] = await base.sql`select count(*)::int as n from ventes_commandes c where c.jour in ${base.sql(remis.map((j) => j.jour))}`;
      assert.equal(c!.n, 0);
    });

    it('--reecrire coupé : relit et réécrit la plage et PURGE le détail déjà écrit ; --verifier fonctionne sur les agrégats', async () => {
      const b = fabrique();
      assert.equal(await histo(['--depuis', DEPUIS], b, ENV()), 0);
      assert.ok(await nbCommandes() > 0);
      assert.equal(await histo(['--depuis', DEPUIS, '--reecrire'], b, ENV_COUPE()), 0);
      assert.equal(await nbCommandes(), 0);
      assert.ok((await jours()).every((j) => j.detail_le === null));
      lignes.length = 0;
      assert.equal(await histo(['--verifier'], b, ENV_COUPE()), 0, lignes.join('\n'));
      assert.ok(lignes.some((l) => /Cohérence : \d+ mois sans écart/.test(l)), lignes.join('\n'));
    });

    it('--essai coupé : aucune clé calculée (espion), sortie 0, rien d\'écrit ; avec « oui » les lignes au coût connu restent imprimées', async () => {
      const e = espion();
      assert.equal(await histo(['--essai', jourPlus(AUJOURDHUI, -70)], fabrique(), ENV_COUPE(), { hacheur: e.hacheur }), 0);
      assert.equal(e.appels.n, 0);
      assert.equal((await jours()).length, 0);
      assert.ok(lignes.some((l) => /lignes au coût connu/.test(l)));
      const o = espion();
      assert.equal(await histo(['--essai', jourPlus(AUJOURDHUI, -70)], fabrique(), ENV(), { hacheur: o.hacheur }), 0);
      assert.ok(o.appels.n > 0);
    });

    for (const v of ['Oui', 'OUI', 'true', '1', 'yes', ' oui', 'oui ']) {
      it(`valeur ${JSON.stringify(v)} refusée : aucune ligne de commande`, async () => {
        assert.equal(await histo(['--depuis', jourPlus(AUJOURDHUI, -70), '--max-jours', '2'], fabrique(), ENV_COUPE(v)), 0);
        assert.equal(await nbCommandes(), 0);
        assert.ok((await jours()).every((j) => j.detail_le === null));
      });
    }

    it('« oui » exact : détail écrit (jours au detail_le posé, commandes et lignes)', async () => {
      assert.equal(await histo(['--depuis', jourPlus(AUJOURDHUI, -70), '--max-jours', '2'], fabrique(), ENV_COUPE('oui')), 0);
      assert.ok(await nbCommandes() > 0);
      assert.ok((await jours()).every((j) => j.detail_le !== null));
    });
  });

  describe('CLI (processus réel)', () => {
    const lancerCli = (args: string[], env: Record<string, string>) => spawnSync(process.execPath, [CLI, ...args], { env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8', timeout: 30_000 });
    const ENV_CLI = () => ({ DATABASE_URL: URL_BASE!, SAV_CLE_HACHAGE: CLE_ESSAI, SHOPIFY_STORE_HANDLE: 'invalide.invalide', SHOPIFY_CLIENT_ID: 'i', SHOPIFY_CLIENT_SECRET: 's', SHOPIFY_API_VERSION: '2026-07' });

    it('usage : sortie 2 ; SAV_CLE_HACHAGE absente : sortie 1 sans lecture ; verrou pris : sortie 0 (l\'hôte Shopify est invalide : une lecture donnerait 1)', async () => {
      assert.equal(lancerCli(['--budget', '999'], ENV_CLI()).status, 2);
      const sansCle = lancerCli([], { ...ENV_CLI(), SAV_CLE_HACHAGE: '' });
      assert.equal(sansCle.status, 1);
      assert.match(sansCle.stderr, /SAV_CLE_HACHAGE/);
      assert.equal(await verrouillerVentes(base.sql as RequeteVentes), true);
      try {
        const r = lancerCli([], ENV_CLI());
        assert.equal(r.status, 0, r.stderr);
        assert.match(r.stdout, /autre lancement/);
      } finally { await deverrouillerVentes(base.sql as RequeteVentes); }
      const panne = lancerCli(['--depuis', jourPlus(jourDeParis(new Date()), -65)], ENV_CLI());
      assert.equal(panne.status, 1);
      assert.doesNotMatch(panne.stderr + panne.stdout, new RegExp(CLE_ESSAI));
    });
  });
});

// Ventes et produits des trois écrans (lib/ventes-agregees.ts) : l'agrégat quotidien est lu en base, jamais « partiel » ; tant qu'il est vide ou incomplet, la lecture
// directe sert de repli ANNONCÉ ; le rôle équipe ne voit aucun détail technique ; et les chiffres de l'agrégat sont ceux de ventes() et produitsVendus() sur les mêmes
// commandes (équivalence). Base jetable locale (SAV_TEST_DATABASE_URL, migrée) remplie par le vrai job (jobs/ventes.ts) avec un faux fetch : aucun appel réseau.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { reessaisShopify } from '../../connectors/shopify.ts';
import type { CommandeLegere } from '../../connectors/shopify.ts';
import { instantParis } from '../../core/route/calendrier.ts';
import { lancerVentes } from '../../jobs/ventes.ts';
import { boutiqueFactice } from '../../jobs/ventes-boutique-factice.ts';
import type { CommandeFactice } from '../../jobs/ventes-boutique-factice.ts';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import { ecrireJour, hacheurDeLEnvironnement, lireAgregat, marquerJours } from '../../store/ventes.ts';
import { agregerJour, jourPlus, joursDe, periodesDe } from '../../store/ventes-calcul.ts';
import { phraseVentes, produitsVendus, ventes } from './business.ts';
import { AUJOURDHUI, CHIFFRES_EQUIPE } from './vocabulaire-equipe.ts';
import { viderJetons } from './lecture-directe.ts';
import {
  PHRASES_VENTES, fraicheurAgregat, fraicheurRepli, jusquauEnMots, libelleVentesAujourdhui, periodeChiffres, instantEnMots, jourEnMots, lignesDetailsTechniques, lireAgregatEquipe, lireVentesEquipe, phraseFraicheur, produitsDeLAgregat, produitsEquipe, ventesDeLAgregat, ventesEquipe,
} from './ventes-agregees.ts';

const ENV = { SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'id-fictif', SHOPIFY_CLIENT_SECRET: 'secret-fictif', SHOPIFY_API_VERSION: '2026-07' };
const DEPART = new Date('2027-01-08T15:07:00Z'); // vendredi 16 h 07 à Paris, hiver : aucune journée de 23 ou 25 h dans la fenêtre
const { jusquau, courante, precedente } = periodesDe(DEPART);
const SOIXANTE = joursDe(precedente[0], jusquau);
const SUIVIS = joursDe(jourPlus(jourPlus(DEPART.toISOString().slice(0, 10), 0), -60), DEPART.toISOString().slice(0, 10));
const N = ' ';

describe('phrases pour l\'équipe', () => {
  it('jour et heure en français : « 14 novembre », « 1er décembre », « 15 novembre à 16 h 07 » (espaces insécables, heure de Paris)', () => {
    assert.equal(jourEnMots('2026-11-14'), `14${N}novembre`);
    assert.equal(jourEnMots('2026-12-01'), `1er${N}décembre`);
    assert.equal(instantEnMots(new Date('2026-11-15T15:07:00Z')), `15${N}novembre à 16${N}h${N}07`);
    assert.equal(instantEnMots(new Date('2026-07-15T07:05:00Z')), `15${N}juillet à 9${N}h${N}05`); // heure d'été
    assert.throws(() => jourEnMots('14/11/2026'), /illisible/);
  });

  it('agrégat : « 30 jours, jusqu\'au 14 novembre » et « Chiffres à jour au 15 novembre à 16 h 07. » ; repli : la mise en garde, sans mot technique', () => {
    const agregat = { source: 'agregat' as const, jusquau: '2026-11-14', majLe: new Date('2026-11-15T15:07:00Z'), joursARefaire: 0, rembourseCentimes: null, calculeLe: null, raisonRepli: null };
    assert.equal(phraseFraicheur(agregat), `30${N}jours, jusqu’au 14${N}novembre. Chiffres à jour au 15${N}novembre à 16${N}h${N}07.`);
    assert.equal(phraseFraicheur(fraicheurRepli('agrégat vide')), 'Chiffres lus en direct dans Shopify : ils peuvent être incomplets.');
    assert.equal(PHRASES_VENTES.repli, 'Chiffres lus en direct dans Shopify : ils peuvent être incomplets.');
    for (const t of [phraseFraicheur(agregat), phraseFraicheur(fraicheurRepli('jours à refaire'))]) assert.doesNotMatch(t, /agrégat|a_refaire|ventes:maj|—|–|jours à refaire|repli/i);
  });
});

describe('période et fraîcheur dites sur les trois écrans (sans base)', () => {
  const agregat = { source: 'agregat' as const, jusquau: '2026-11-12', majLe: new Date('2026-11-13T15:07:00Z'), joursARefaire: 0, rembourseCentimes: null, calculeLe: null, raisonRepli: null };
  const repli = fraicheurRepli('agrégat vide');
  const sansNbsp = (t: string): string => t.replace(/[\u00a0\u202f]/g, ' ');

  it('Aujourd\'hui : avec l\'agrégat, le libellé dit jusqu\'à quand (le vendredi soir, les ventes s\'arrêtent au jeudi) ; en repli, la mise en garde', () => {
    const a = libelleVentesAujourdhui(agregat);
    assert.equal(sansNbsp(a.libelle), 'Ventes des 30 jours jusqu’au 12 novembre');
    assert.equal(a.mention, null);
    const r = libelleVentesAujourdhui(repli);
    assert.equal(r.libelle, AUJOURDHUI.ventes);
    assert.equal(r.mention, PHRASES_VENTES.repli);
    for (const t of [a.libelle, r.libelle, r.mention ?? '']) assert.doesNotMatch(t, /agrégat|a_refaire|ventes:maj|—|–|repli/i);
  });

  it('Mes chiffres : l\'en-tête et la phrase d\'ouverture disent la même période que la ligne de fraîcheur, jamais « 30 derniers jours » sous un agrégat qui s\'arrête avant', () => {
    assert.equal(sansNbsp(periodeChiffres(agregat)), '30 jours, jusqu’au 12 novembre');
    assert.equal(periodeChiffres(repli), CHIFFRES_EQUIPE.periode);
    assert.equal(periodeChiffres(null), CHIFFRES_EQUIPE.periode);
    assert.equal(sansNbsp(jusquauEnMots(agregat) ?? ''), '12 novembre');
    assert.equal(jusquauEnMots(repli), null);
    const v = (total: number) => ({ commandes: 10, annulees: 0, total, devise: 'EUR', panier: total / 10, jours: 30, partiel: false });
    const avec = sansNbsp(phraseVentes(v(120_000), v(100_000), jusquauEnMots(agregat)!));
    assert.match(avec, /^Sur les 30 jours jusqu’au 12 novembre, vos ventes sont en avance de 20 % sur les 30 jours d’avant\.$/);
    assert.doesNotMatch(avec, /derniers/);
    assert.match(sansNbsp(phraseVentes(v(100_000), null, '12 novembre')), /^Ventes des 30 jours jusqu’au 12 novembre : /);
  });

  it('un jour à refaire : la fraîcheur dite est le dernier calcul de ce jour, pas ventes:maj', () => {
    const base = { majLe: new Date('2026-11-13T15:07:00Z'), jusquau: '2026-11-12', courante: { commandes: 1, annulees: 0, totalCentimes: 100, devise: 'EUR', rembourseCentimes: 0 }, precedente: { commandes: 1, annulees: 0, totalCentimes: 100, devise: 'EUR', rembourseCentimes: 0 },
      produits: { courante: [], precedente: [] }, calculeLe: new Date('2026-11-13T15:07:00Z') };
    assert.equal(fraicheurAgregat({ ...base, joursARefaire: 0, aRefaireDepuis: null }).majLe!.toISOString(), '2026-11-13T15:07:00.000Z');
    const f = fraicheurAgregat({ ...base, joursARefaire: 1, aRefaireDepuis: new Date('2026-11-12T09:07:00Z') });
    assert.equal(f.majLe!.toISOString(), '2026-11-12T09:07:00.000Z');
    assert.equal(sansNbsp(phraseFraicheur(f)), '30 jours, jusqu’au 12 novembre. Chiffres à jour au 12 novembre à 10 h 07.');
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

// Commandes de la boutique factice : quelques-unes par jour, annulées, deux produits, un supprimé, plusieurs lignes, des quantités remboursées.
function commandesDeTest(): CommandeFactice[] {
  const liste: CommandeFactice[] = [];
  let id = 100;
  for (const [i, jour] of SOIXANTE.entries()) {
    liste.push({ id: id++, creeeLe: `${jour}T09:${String(10 + (i % 40)).padStart(2, '0')}:00Z`, total: `${20 + (i % 7)}.${i % 2 === 0 ? '50' : '05'}`, lignes: [{ titre: 'Gel sourcils', quantite: 2, restante: 2, produit: 7 }, { titre: 'Pinceau', quantite: 1, restante: 1, produit: 8 }] });
    if (i % 3 === 0) liste.push({ id: id++, creeeLe: `${jour}T22:30:00Z`, total: '12.00', lignes: [{ titre: 'Henné', quantite: 3, restante: 2, produit: 9 }] }); // une unité remboursée ; 22 h 30 UTC = 23 h 30 Paris
    if (i % 5 === 0) liste.push({ id: id++, creeeLe: `${jour}T12:00:00Z`, total: '99.00', annuleeLe: `${jour}T13:00:00Z`, lignes: [{ titre: 'Gel sourcils', quantite: 40, restante: 40, produit: 7 }] });
    if (i % 4 === 0) liste.push({ id: id++, creeeLe: `${jour}T15:00:00Z`, total: '5.00', lignes: [{ titre: 'Ancien produit', quantite: 1, restante: 1, produit: null }] });
  }
  return liste;
}

describe('agrégat des ventes lu par la page', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); process.env.SAV_CLE_HACHAGE = 'cle-de-test-synthetique-agregat-ventes-0123456789-pas-un-secret'; });
  beforeEach(async () => {
    reessaisShopify.max = 0;
    viderJetons();
    await base.sql`truncate ventes_jours_produits, ventes_jours restart identity cascade`;
    await base.sql`delete from curseurs where cle = 'ventes:maj'`;
  });
  after(async () => { await base?.fermer(); });

  const remplir = async (commandes: CommandeFactice[]) => {
    const b = boutiqueFactice(commandes, { maintenant: DEPART });
    await lancerVentes({ db: base.db, config: b.config, maintenant: DEPART, journal: () => {}, hacheur: hacheurDeLEnvironnement() });
    return b;
  };
  const enLegeres = (cs: CommandeFactice[], de: string, a: string): CommandeLegere[] => {
    const debut = instantParis(...(de.split('-').map(Number) as [number, number, number]), 0, 0); // eslint-disable-line
    const [ya, ym, yj] = jourPlus(a, 1).split('-').map(Number) as [number, number, number];
    const fin = instantParis(ya, ym, yj, 0, 0);
    return cs.filter((c) => Date.parse(c.creeeLe) >= debut.getTime() && Date.parse(c.creeeLe) < fin.getTime())
      .map((c) => ({ numero: `#${c.id}`, creeeLe: c.creeeLe, annuleeLe: c.annuleeLe ?? null, total: { montant: c.total ?? '10.00', devise: 'EUR' } }));
  };

  it('ÉQUIVALENCE : mêmes commandes, ventes() et produitsVendus() donnent les chiffres de l\'agrégat (commandes, annulées, total, devise, panier, classement, évolution)', async () => {
    const cs = commandesDeTest();
    await remplir(cs);
    const l = await lireAgregat(base.db);
    assert.ok(l.ok);
    if (!l.ok) return;
    const page = ventesDeLAgregat(l.agregat);
    for (const [periode, [de, a]] of [['courante', courante], ['precedente', precedente]] as const) {
      const attendu = ventes(enLegeres(cs, de, a));
      assert.deepEqual({ commandes: page[periode].commandes, annulees: page[periode].annulees, total: page[periode].total, devise: page[periode].devise, panier: page[periode].panier },
        { commandes: attendu.commandes, annulees: attendu.annulees, total: attendu.total, devise: attendu.devise, panier: attendu.panier }, periode);
      assert.equal(page[periode].partiel, false);
      // classement : mêmes titres et mêmes quantités (les titres sont uniques par produit dans ce jeu)
      const lignes = cs.filter((c) => enLegeres([c], de, a).length === 1 && !c.annuleeLe).flatMap((c) => c.lignes ?? []).map((x) => ({ titre: x.titre, quantite: x.restante }));
      const direct: unknown[][] = produitsVendus(lignes).map((p) => [p.titre, p.quantite]);
      const agrege: unknown[][] = l.agregat.produits[periode].map((p) => [p.titre, p.quantite]);
      assert.deepEqual(agrege, direct, `produits ${periode}`);
    }
    // une unité de Henné remboursée n'est pas comptée (currentQuantity), 3 commandes à 12 € de la période comptent comme dans ventes()
    assert.ok(page.comparaison !== null);
  });

  it('le classement n\'est plus un minimum : TOUS les produits, pas seulement ceux des dix premières lignes de chaque commande', async () => {
    const lignes = Array.from({ length: 13 }, (_, i) => ({ titre: `Produit ${i}`, quantite: 1, restante: 1, produit: 300 + i }));
    await remplir([...commandesDeTest(), { id: 9999, creeeLe: `${jusquau}T10:00:00Z`, total: '80.00', lignes }]);
    const l = await lireAgregat(base.db);
    assert.ok(l.ok);
    if (!l.ok) return;
    assert.ok(l.agregat.produits.courante.some((p) => p.titre === 'Produit 12'));
    assert.equal(produitsDeLAgregat(l.agregat).courante.tronquees, 0);
  });

  it('agrégat complet : jamais « partiel », jamais « calcul partiel », période et fraîcheur dites ; produits sans coût de lecture Shopify', async () => {
    const b = await remplir(commandesDeTest());
    const appelsAvant = b.appels.length;
    const agregat = await lireAgregatEquipe(base.db);
    const v = await ventesEquipe(agregat, {}, DEPART); // aucune variable Shopify : si l'agrégat ne servait pas, ce serait « indisponible »
    assert.ok(v.etat === 'ok');
    if (v.etat !== 'ok') return;
    assert.equal(v.valeur.fraicheur.source, 'agregat');
    assert.equal(v.valeur.courante.partiel, false);
    assert.equal(v.valeur.precedente.partiel, false);
    assert.doesNotMatch(phraseVentes(v.valeur.courante, v.valeur.precedente), /partiel/);
    assert.match(phraseFraicheur(v.valeur.fraicheur), /^30 jours, jusqu’au 7 janvier\. Chiffres à jour au 8 janvier à 16 h 07\.$/);
    const p = await produitsEquipe(agregat, {}, DEPART);
    assert.ok(p.etat === 'ok');
    if (p.etat === 'ok') {
      assert.equal(p.valeur.cout, null);
      assert.equal(p.valeur.courante.partiel || p.valeur.precedente.partiel, false);
      assert.ok(p.valeur.evolution !== null);
    }
    assert.equal(b.appels.length, appelsAvant, 'aucune requête Shopify à l\'affichage');
  });

  it('une seule fonction, le même chiffre : lireVentesEquipe (Aujourd\'hui, agent SAV) = ventesEquipe (Mes chiffres)', async () => {
    await remplir(commandesDeTest());
    const a = await lireVentesEquipe({}, base.db, DEPART);
    const b = await ventesEquipe(await lireAgregatEquipe(base.db), {}, DEPART);
    assert.deepEqual(a, b);
  });

  // Repli : la lecture directe (faux fetch), annoncée comme telle.
  const reponduDirect = (nombre: number) => {
    const appels: string[] = [];
    const f = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes('/oauth/access_token')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600, scope: 'read_orders' }), { status: 200 });
      appels.push(String(init?.body));
      const nodes = Array.from({ length: nombre }, (_, i) => ({ name: `#${i + 1}`, createdAt: '2027-01-01T10:00:00Z', cancelledAt: null, totalPriceSet: { shopMoney: { amount: '10.00', currencyCode: 'EUR' } }, lineItems: { nodes: [{ title: 'Gel', currentQuantity: 1 }], pageInfo: { hasNextPage: false } } }));
      return new Response(JSON.stringify({ data: { orders: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } }, extensions: { cost: { requestedQueryCost: 10, actualQueryCost: 5, throttleStatus: { maximumAvailable: 1000, currentlyAvailable: 990, restoreRate: 50 } } } }), { status: 200 });
    }) as typeof fetch;
    return { fetch: f, appels };
  };

  it('agrégat VIDE : repli sur la lecture directe, annoncé comme tel (et le total reste celui de Shopify)', async () => {
    const d = reponduDirect(3);
    const agregat = await lireAgregatEquipe(base.db);
    assert.ok(agregat !== null && !agregat.ok && agregat.raison === 'vide');
    const v = await ventesEquipe(agregat, ENV, DEPART, { fetch: d.fetch });
    assert.ok(v.etat === 'ok');
    if (v.etat !== 'ok') return;
    assert.equal(v.valeur.fraicheur.source, 'direct');
    assert.equal(v.valeur.courante.commandes, 3);
    assert.equal(phraseFraicheur(v.valeur.fraicheur), 'Chiffres lus en direct dans Shopify : ils peuvent être incomplets.');
    assert.ok(d.appels.length > 0);
  });

  it('un jour À REFAIRE mais déjà calculé : l\'agrégat reste servi, la fraîcheur dit le dernier calcul de ce jour ; un jour JAMAIS calculé : repli annoncé, puis l\'agrégat reprend', async () => {
    await remplir(commandesDeTest());
    await marquerJours(base.db, [courante[0]]);
    const servi = await lireVentesEquipe({}, base.db, DEPART); // aucune variable Shopify : si le repli servait, ce serait « indisponible »
    assert.ok(servi.etat === 'ok' && servi.valeur.fraicheur.source === 'agregat');
    if (servi.etat === 'ok') {
      assert.equal(servi.valeur.courante.partiel, false);
      assert.ok(servi.valeur.fraicheur.majLe !== null && servi.valeur.fraicheur.majLe.getTime() <= DEPART.getTime());
    }
    await base.sql`delete from ventes_jours where jour = ${courante[0]}`;
    await marquerJours(base.db, [courante[0]]);
    const d = reponduDirect(2);
    const agregat = await lireAgregatEquipe(base.db);
    assert.ok(agregat !== null && !agregat.ok && agregat.raison === 'a_refaire');
    const v = await ventesEquipe(agregat, ENV, DEPART, { fetch: d.fetch });
    assert.ok(v.etat === 'ok');
    if (v.etat !== 'ok') return;
    assert.equal(v.valeur.fraicheur.source, 'direct');
    assert.equal(v.valeur.fraicheur.joursARefaire, 1);
    assert.match(lignesDetailsTechniques('admin', v.valeur).map((x) => x.texte).join(' | '), /repli : jours à refaire/);
    await ecrireJour(base.db, courante[0], agregerJour([]), DEPART);
    const apres = await lireVentesEquipe(ENV, base.db, DEPART, { fetch: d.fetch });
    assert.ok(apres.etat === 'ok' && apres.valeur.fraicheur.source === 'agregat');
  });

  it('un jour ABSENT (jamais tenu pour un zéro couvert) : repli annoncé', async () => {
    await remplir(commandesDeTest());
    await base.sql`delete from ventes_jours where jour = ${precedente[0]}`;
    const d = reponduDirect(1);
    const v = await lireVentesEquipe(ENV, base.db, DEPART, { fetch: d.fetch });
    assert.ok(v.etat === 'ok' && v.valeur.fraicheur.source === 'direct');
    assert.ok(d.appels.length > 0);
  });

  it('table absente ou base illisible : pas une panne de l\'écran, repli annoncé', async () => {
    const d = reponduDirect(1);
    const casse = { select: () => { throw new Error('base illisible'); } } as unknown as Base['db'];
    const v = await lireVentesEquipe(ENV, casse, DEPART, { fetch: d.fetch });
    assert.ok(v.etat === 'ok' && v.valeur.fraicheur.source === 'direct' && v.valeur.fraicheur.raisonRepli === 'lecture de l’agrégat en échec');
  });

  it('rôle équipe : aucun détail technique ; administration : source, à jour au, jours à refaire, total remboursé', async () => {
    await remplir(commandesDeTest());
    const v = await ventesEquipe(await lireAgregatEquipe(base.db), {}, DEPART);
    assert.ok(v.etat === 'ok');
    if (v.etat !== 'ok') return;
    assert.deepEqual(lignesDetailsTechniques('equipe', v.valeur), []);
    const admin = lignesDetailsTechniques('admin', v.valeur);
    assert.deepEqual(admin.map((x) => x.cle), ['source', 'a-jour', 'a-refaire', 'rembourse']);
    assert.match(admin[0]!.texte, /agrégat quotidien/);
    assert.match(admin[1]!.texte, /^À jour au 8 janvier à 16 h 07$/);
    assert.equal(admin[2]!.texte, 'Jours à refaire : 0');
    // Le texte vu par l'équipe (phrase d'ouverture et fraîcheur) ne contient aucun terme technique.
    const vue = `${phraseVentes(v.valeur.courante, v.valeur.precedente)} ${phraseFraicheur(v.valeur.fraicheur)}`;
    assert.doesNotMatch(vue, /agrégat|à refaire|repli|source|SQL|base/i);
  });

  it('produit renommé : un seul produit dans l\'agrégat (écart voulu avec la lecture directe par titre, qui en comptait deux)', async () => {
    const jours = SOIXANTE.slice(-3);
    const cs: CommandeFactice[] = [
      ...SOIXANTE.map((j, i) => ({ id: 500 + i, creeeLe: `${j}T09:00:00Z`, total: '10.00', lignes: [{ titre: 'Fixateur', quantite: 1, restante: 1, produit: 5 }] })),
      { id: 800, creeeLe: `${jours[0]}T10:00:00Z`, total: '10.00', lignes: [{ titre: 'Gel sourcils', quantite: 1, restante: 1, produit: 7 }] },
      { id: 801, creeeLe: `${jours[2]}T10:00:00Z`, total: '10.00', lignes: [{ titre: 'Gel sourcils nouvelle formule', quantite: 1, restante: 1, produit: 7 }] },
    ];
    await remplir(cs);
    const l = await lireAgregat(base.db);
    assert.ok(l.ok);
    if (!l.ok) return;
    const gel = l.agregat.produits.courante.filter((p) => p.cle === 'p:7');
    assert.deepEqual(gel.map((p) => [p.titre, p.quantite]), [['Gel sourcils nouvelle formule', 2]]);
    const direct = produitsVendus(cs.filter((c) => c.lignes![0]!.produit === 7).flatMap((c) => c.lignes!).map((x) => ({ titre: x.titre, quantite: x.restante })));
    assert.equal(direct.length, 2);
  });
});

void SUIVIS;

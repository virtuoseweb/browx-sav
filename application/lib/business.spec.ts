// Calculs du CRM business (lot L17) et paramètres de la liste des clients : fonctions pures, valeurs calculées à la main.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { requeteSegment } from '../../connectors/shopify.ts';
import type { CommandeLegere } from '../../connectors/shopify.ts';
import { activite, adresseShopify, comparerVentes, ecartPourcent, enCentimes, evolutionProduits, hrefListe, lireEtatListe, panierMoyen, produitsVendus, tauxSav, ventes } from './business.ts';
import type { VentesLues } from './business.ts';

const cmd = (numero: string, creeeLe: string, montant: string | null, annulee = false, devise = 'EUR'): CommandeLegere => ({
  numero, creeeLe, annuleeLe: annulee ? creeeLe : null, total: montant === null ? null : { montant, devise },
});
const MAINTENANT = new Date('2026-11-13T12:00:00Z');

describe('montants et panier', () => {
  it('enCentimes : décimales de Shopify en centimes entiers ; forme illisible : null', () => {
    assert.equal(enCentimes('245.5'), 24550);
    assert.equal(enCentimes('39.90'), 3990);
    assert.equal(enCentimes('12'), 1200);
    assert.equal(enCentimes('0.0'), 0);
    assert.equal(enCentimes('-5.25'), -525);
    for (const x of ['', 'abc', '1,5', '1e3', ' 12']) assert.equal(enCentimes(x), null, x);
  });

  it('panier moyen : total ÷ commandes, arrondi au centime ; aucune commande : null', () => {
    assert.equal(panierMoyen(24550, 3), 8183);
    assert.equal(panierMoyen(1000, 4), 250);
    assert.equal(panierMoyen(1000, 0), null);
    assert.equal(panierMoyen(null, 3), null);
    assert.equal(panierMoyen(1000, null), null);
  });

  it('ventes : les commandes annulées ne comptent ni dans le CA ni dans le panier ; deux devises : total inconnu', () => {
    const v = ventes([cmd('#3', '2026-11-01T00:00:00Z', '100.00'), cmd('#2', '2026-10-01T00:00:00Z', '50.50'), cmd('#1', '2026-09-01T00:00:00Z', '999.00', true)]);
    assert.deepEqual(v, { commandes: 2, annulees: 1, total: 15050, devise: 'EUR', panier: 7525 });
    assert.deepEqual(ventes([cmd('#1', '2026-11-01T00:00:00Z', '10.00'), cmd('#2', '2026-11-02T00:00:00Z', '10.00', false, 'USD')]).total, null);
    assert.deepEqual(ventes([cmd('#1', '2026-11-01T00:00:00Z', null)]).panier, null, 'montant absent : pas de panier inventé');
    assert.deepEqual(ventes([]), { commandes: 0, annulees: 0, total: 0, devise: null, panier: null });
  });
});

describe('cadence, prochaine commande, taux de SAV', () => {
  it('cadence = (dernière − première) ÷ (n − 1) ; prochaine = dernière + cadence ; jours depuis la dernière', () => {
    // 1er septembre, 1er octobre (30 j), 10 novembre (40 j) : cadence 35 j.
    const a = activite([cmd('#3', '2026-11-10T00:00:00Z', '1'), cmd('#1', '2026-09-01T00:00:00Z', '1'), cmd('#2', '2026-10-01T00:00:00Z', '1')], MAINTENANT);
    assert.equal(a.cadenceJours, 35);
    assert.equal(a.joursDepuis, 3);
    assert.equal(a.premiere?.toISOString(), '2026-09-01T00:00:00.000Z');
    assert.equal(a.derniere?.toISOString(), '2026-11-10T00:00:00.000Z');
    assert.equal(a.prochaine?.toISOString(), '2026-12-15T00:00:00.000Z');
  });

  it('une commande annulée ne fait pas la cadence ; une seule commande : ni cadence ni prochaine ; aucune : tout inconnu', () => {
    const a = activite([cmd('#2', '2026-11-10T00:00:00Z', '1', true), cmd('#1', '2026-11-01T00:00:00Z', '1')], MAINTENANT);
    assert.deepEqual([a.cadenceJours, a.prochaine, a.joursDepuis], [null, null, 12]);
    assert.deepEqual(activite([], MAINTENANT), { premiere: null, derniere: null, cadenceJours: null, joursDepuis: null, prochaine: null });
  });

  it('cadence non entière : une décimale', () => {
    const a = activite([cmd('#1', '2026-11-01T00:00:00Z', '1'), cmd('#2', '2026-11-02T00:00:00Z', '1'), cmd('#3', '2026-11-03T12:00:00Z', '1')], MAINTENANT);
    assert.equal(a.cadenceJours, 1.3);
  });

  it('taux de SAV = dossiers ÷ commandes en pour cent ; aucune commande : null', () => {
    assert.equal(tauxSav(1, 4), 25);
    assert.equal(tauxSav(2, 3), 66.7);
    assert.equal(tauxSav(0, 5), 0);
    assert.equal(tauxSav(3, 0), null);
    assert.equal(tauxSav(3, null), null);
  });
});

describe('paramètres de la liste : liste blanche, rien d\'autre n\'atteint le ShopifyQL', () => {
  it('valeurs connues lues ; valeurs hors liste ignorées (défaut), jamais transmises', () => {
    assert.deepEqual(lireEtatListe({ segment: 'fideles', tri: 'commandes', sens: 'asc', cmin: '3', dmin: '500', derniere: 'moins_90j', apres: 'abc==' }), {
      segment: 'fideles', tri: 'commandes', inverse: false, filtres: { commandesMin: 3, depenseMin: 500, derniere: 'moins_90j' }, taille: 25, page: 1, apres: 'abc==',
    });
    const e = lireEtatListe({ segment: "acheteurs' OR 1", tri: 'nom', cmin: '3 OR x', dmin: '-5', derniere: 'last_order_date >= -1d', apres: 'a b' });
    assert.deepEqual(e, { segment: 'acheteurs', tri: 'depense', inverse: true, filtres: {}, taille: 25, page: 1, apres: null });
    assert.deepEqual(lireEtatListe({ segment: ['pros', 'fideles'], cmin: '0', dmin: '99999999999' }).filtres, {});
    assert.equal(lireEtatListe({ segment: '__proto__' }).segment, 'acheteurs');
    assert.equal(lireEtatListe({ derniere: 'toString' }).filtres.derniere, undefined);
  });

  it('chaque état lu donne une requête de la grammaire ; l\'adresse rejouée rend le même état', () => {
    const e = lireEtatListe({ segment: 'a_risque', tri: 'derniere', cmin: '4', derniere: 'plus_365j' });
    assert.equal(requeteSegment(e.segment, e.filtres), 'number_of_orders >= 2 AND last_order_date < -180d AND number_of_orders >= 4 AND last_order_date < -365d');
    const href = hrefListe(e);
    assert.equal(href, '/clients?segment=a_risque&tri=derniere&cmin=4&derniere=plus_365j');
    assert.deepEqual(lireEtatListe(Object.fromEntries(new URL(href, 'http://x').searchParams)), e);
    assert.equal(hrefListe(lireEtatListe({})), '/clients');
  });
});

describe('U2 · comparaison de deux périodes', () => {
  const v = (total: number | null, commandes: number, partiel = false, devise: string | null = 'EUR'): VentesLues => ({ commandes, annulees: 0, total, devise, panier: total === null || commandes === 0 ? null : Math.round(total / commandes), partiel });

  it('écart en pour cent, une décimale ; période d\'avant nulle, négative ou inconnue : null', () => {
    assert.equal(ecartPourcent(18400, 15082), 22);
    assert.equal(ecartPourcent(100, 300), -66.7);
    assert.equal(ecartPourcent(5, 0), null);
    assert.equal(ecartPourcent(5, null), null);
    assert.equal(ecartPourcent(null, 5), null);
    assert.equal(ecartPourcent(0, 100), -100);
    assert.equal(ecartPourcent(Number.NaN, 100), null);
  });

  it('comparerVentes : écarts des commandes (en nombre), du total et du panier (en %)', () => {
    assert.deepEqual(comparerVentes(v(18400, 124), v(15082, 108)), { commandes: 16, total: 22, panier: 5.7 });
  });

  it('jamais comparée : une période partielle, deux devises, un total illisible, une période d\'avant sans vente', () => {
    assert.equal(comparerVentes(v(18400, 124, true), v(15082, 108)), null);
    assert.equal(comparerVentes(v(18400, 124), v(15082, 108, true)), null);
    assert.equal(comparerVentes(v(18400, 124), v(15082, 108, false, 'USD')), null);
    assert.equal(comparerVentes(v(null, 124, false, null), v(15082, 108)), null);
    assert.deepEqual(comparerVentes(v(100, 2), v(0, 0)), { commandes: 2, total: null, panier: null });
  });
});

describe('U2 · produits vendus et évolution', () => {
  it('quantités par titre (casse et espaces ignorés), les plus vendus d\'abord, puis par titre ; quantité nulle écartée', () => {
    assert.deepEqual(produitsVendus([{ titre: 'Henné brun', quantite: 2 }, { titre: ' henné brun', quantite: 3 }, { titre: 'Fixateur', quantite: 5 }, { titre: 'Alpha', quantite: 5 }, { titre: 'Vide', quantite: 0 }]).map((p) => [p.titre, p.quantite]),
      [['Alpha', 5], ['Fixateur', 5], ['Henné brun', 5]]);
  });

  it('monte et baisse : produit absent d\'une période compté 0 ; égalité ignorée ; limite appliquée', () => {
    const c = produitsVendus([{ titre: 'A', quantite: 10 }, { titre: 'B', quantite: 5 }, { titre: 'N', quantite: 4 }, { titre: 'Stable', quantite: 3 }]);
    const p = produitsVendus([{ titre: 'A', quantite: 4 }, { titre: 'B', quantite: 9 }, { titre: 'Disparu', quantite: 7 }, { titre: 'Stable', quantite: 3 }]);
    const e = evolutionProduits(c, p);
    assert.deepEqual(e.monte.map((x) => [x.titre, x.courante, x.precedente, x.ecart]), [['A', 10, 4, 6], ['N', 4, 0, 4]]);
    assert.deepEqual(e.baisse.map((x) => [x.titre, x.ecart]), [['Disparu', -7], ['B', -4]]);
    assert.deepEqual(evolutionProduits(c, p, 1).monte.map((x) => x.titre), ['A']);
    assert.deepEqual(evolutionProduits([], []), { monte: [], baisse: [] });
  });
});

describe('U2 · adresse « Ouvrir dans Shopify »', () => {
  const H = 'boutique-fictive';
  it('commande, cliente, segment, Shopify Email : identifiants numériques et handle seulement', () => {
    assert.equal(adresseShopify(H, { type: 'commande', id: '6012345678' }), 'https://admin.shopify.com/store/boutique-fictive/orders/6012345678');
    assert.equal(adresseShopify(H, { type: 'commande_numero', numero: '#15400' }), 'https://admin.shopify.com/store/boutique-fictive/orders?query=15400');
    assert.equal(adresseShopify(H, { type: 'commande_numero', numero: '15400' }), 'https://admin.shopify.com/store/boutique-fictive/orders?query=15400');
    assert.equal(adresseShopify(H, { type: 'cliente', id: '1001' }), 'https://admin.shopify.com/store/boutique-fictive/customers/1001');
    assert.equal(adresseShopify(H, { type: 'segment' }), 'https://admin.shopify.com/store/boutique-fictive/customers');
    assert.equal(adresseShopify(H, { type: 'segment', id: '77' }), 'https://admin.shopify.com/store/boutique-fictive/customers?segment_id=77');
    assert.equal(adresseShopify(H, { type: 'shopify_email' }), 'https://admin.shopify.com/store/boutique-fictive/apps/shopify-email');
  });

  it('entrée hors forme : null, jamais une adresse « au mieux » (handle, identifiant, numéro, type)', () => {
    for (const h of ['', 'a b', 'x/../y', 'boutique.myshopify.com', '-x', 'a'.repeat(62), 'x?y']) assert.equal(adresseShopify(h, { type: 'shopify_email' }), null, h);
    for (const id of ['', '0', '012', '1/2', 'abc', '1?x=2', '9'.repeat(21), '-5']) {
      assert.equal(adresseShopify(H, { type: 'commande', id }), null, id);
      assert.equal(adresseShopify(H, { type: 'cliente', id }), null, id);
      assert.equal(adresseShopify(H, { type: 'segment', id }), null, id);
    }
    for (const numero of ['', '#', '#abc', '#1 2', '#1&x=2', '##1', '1234567890123']) assert.equal(adresseShopify(H, { type: 'commande_numero', numero }), null, numero);
    assert.equal(adresseShopify(H, { type: 'autre' } as never), null);
    assert.equal(adresseShopify(undefined as never, { type: 'shopify_email' }), null);
  });
});

// ---------- Lot U6 : Mes chiffres et E-mails clientes ----------
import {
  GROUPES_EMAIL, QUI_RELANCER, cacheCourt, clientes, compterDemandes, demandesParSujet, ecartEnMots, euros, groupeRefuse, hrefClientesDuGroupe, hrefEmails,
  lireGroupe, nomGroupe, phraseConsentement, phraseEvolution, phraseVentes,
} from './business.ts';
import type { LigneDemande } from './business.ts';
import { estSurPourEquipe } from './mots-equipe.ts';

const vl = (total: number | null, commandes: number, partiel = false, devise: string | null = 'EUR'): VentesLues =>
  ({ commandes, annulees: 0, total, devise, panier: total === null || commandes === 0 ? null : Math.round(total / commandes), partiel });
const propre = (t: string) => assert.ok(estSurPourEquipe(t), `mot interdit : ${t}`);
const sansEspacesFines = (t: string) => t.replace(/[\u202f\u00a0]/g, ' ');
const parCle = (cle: string) => GROUPES_EMAIL.find((g) => g.cle === cle)!;

describe('U6 · groupes de /emails', () => {
  it('lireGroupe : seulement une clé de la liste ; absent : null sans refus ; hors liste : null et refus dit en mots', () => {
    assert.equal(lireGroupe({ groupe: 'a_risque' }), parCle('a_risque'));
    assert.equal(lireGroupe({ groupe: 'pros', derniere: 'plus_90j' }), parCle('pros:plus_90j'));
    assert.equal(lireGroupe({ groupe: 'pros:plus_90j' }), parCle('pros:plus_90j'));
    assert.deepEqual(parCle('nouveaux:une_commande').filtres, { commandesExactes: 1 });
    for (const g of GROUPES_EMAIL) assert.equal(lireGroupe(Object.fromEntries(new URL(hrefEmails(g), 'http://x').searchParams)), g, g.cle);
    // Un couple segment-période hors de la liste n'est plus reconstruit : le select ne pourrait pas le montrer.
    for (const p of [
      { groupe: 'fideles:plus_90j' }, { groupe: 'fideles', derniere: 'plus_90j' }, { groupe: 'pros', derniere: 'plus_2j' }, { groupe: 'pros:plus_2j' },
      { groupe: 'pros:plus_90j:x' }, { groupe: 'tous' }, { groupe: ['a_risque', 'pros'] }, { groupe: 'a_risque OR 1' }, { groupe: 'nouveaux:une_commande', derniere: 'plus_90j' },
    ]) {
      assert.equal(lireGroupe(p), null, JSON.stringify(p));
      assert.equal(groupeRefuse(p), true, JSON.stringify(p));
    }
    for (const p of [{}, { groupe: '' }, { segment: 'a_risque' }]) {
      assert.equal(lireGroupe(p), null, JSON.stringify(p));
      assert.equal(groupeRefuse(p), false, JSON.stringify(p));
    }
    assert.equal(groupeRefuse({ groupe: 'a_risque' }), false);
  });

  it('Nouvelles sans 2e achat : Nouvelles et exactement une commande, même condition pour le compte et pour la liste Clientes', () => {
    const g = parCle('nouveaux:une_commande');
    assert.equal(requeteSegment(g.segment, g.filtres), 'first_order_date >= -90d AND number_of_orders = 1');
    assert.equal(hrefClientesDuGroupe(g), '/clients?segment=nouveaux&cnb=1');
    const e = lireEtatListe(Object.fromEntries(new URL(hrefClientesDuGroupe(g), 'http://x').searchParams));
    assert.deepEqual([e.segment, e.filtres], ['nouveaux', { commandesExactes: 1 }]);
    for (const cnb of ['0', 'x', '1 OR 2', '100001']) assert.deepEqual(lireEtatListe({ cnb }).filtres, {}, cnb);
    assert.equal(hrefClientesDuGroupe(parCle('pros:plus_90j')), '/clients?segment=pros&derniere=plus_90j');
    assert.equal(hrefClientesDuGroupe(parCle('a_risque')), '/clients?segment=a_risque');
  });

  it('Qui relancer : À relancer, Nouvelles sans 2e achat, Pros sans commande depuis 90 jours ; noms sans mot interdit, clés uniques', () => {
    // Lot P : QUI_RELANCER reste aux trois groupes d'avant (voir plus bas), avec les mêmes noms.
    for (const [cle, nom] of [['a_risque', 'À relancer'], ['nouveaux:une_commande', 'Nouvelles sans 2e achat'], ['pros:plus_90j', 'Pros sans commande depuis 90 jours']] as const) {
      assert.equal(nomGroupe(QUI_RELANCER.find((g) => g.cle === cle)!), nom);
    }
    for (const g of QUI_RELANCER) assert.ok(GROUPES_EMAIL.includes(g), g.cle);
    for (const g of GROUPES_EMAIL) propre(nomGroupe(g));
    assert.equal(new Set(GROUPES_EMAIL.map((g) => g.cle)).size, GROUPES_EMAIL.length);
  });
});

describe('U6 · demandes de la période', () => {
  const jour = (j: number) => new Date(MAINTENANT.getTime() - j * 86_400_000);
  const l = (j: number, categorie: string, intention: string | null = 'suivi_colis'): LigneDemande => ({ ouvertLe: jour(j), categorie, intention });
  const lignes = [
    l(1, 'sav_flux_1'), l(2, 'urgente', 'livre_non_recu'), l(3, 'pris_equipe', null), l(4, 'spam', null), l(5, 'automatique', null), l(6, 'prospect', 'hors_perimetre'),
    l(7, 'sans_demande', 'sans_demande'), l(8, 'exception'), l(40, 'sav_autre'), l(41, 'spam'), l(42, 'automatique'), l(43, 'sav_flux_1'),
  ];

  it('spams, notifications, prospects et messages sans demande ne sont pas des demandes SAV', () => {
    const d = compterDemandes(lignes, MAINTENANT, jour(365));
    assert.equal(d.courante, 4);
    assert.equal(d.precedente, 2);
    assert.deepEqual(d.intentions, ['suivi_colis', 'livre_non_recu', null, 'suivi_colis']);
  });

  it('période d\'avant non couverte par le service (premier passage après son début, ou aucun) : pas de comparaison', () => {
    assert.equal(compterDemandes(lignes, MAINTENANT, jour(45)).precedente, null);
    assert.equal(compterDemandes(lignes, MAINTENANT, null).precedente, null);
    assert.equal(compterDemandes(lignes, MAINTENANT, jour(60)).precedente, 2);
    assert.equal(compterDemandes([], MAINTENANT, jour(365)).precedente, 0);
  });
});

describe('U6 · cache court des lectures', () => {
  it('une lecture réussie sert cinq minutes ; un échec n\'est pas gardé ; deux appels simultanés : une lecture', async () => {
    let t = 0;
    let n = 0;
    const cache = cacheCourt(5 * 60_000, () => t);
    const ok = async () => { n++; return { etat: 'ok' as const, valeur: n }; };
    const [a, b] = await Promise.all([cache('ventes', ok), cache('ventes', ok)]);
    assert.deepEqual([a, b, n], [{ etat: 'ok', valeur: 1 }, { etat: 'ok', valeur: 1 }, 1]);
    t = 299_999;
    assert.deepEqual(await cache('ventes', ok), { etat: 'ok', valeur: 1 });
    t = 300_000;
    assert.deepEqual(await cache('ventes', ok), { etat: 'ok', valeur: 2 });
    assert.deepEqual(await cache('produits', ok), { etat: 'ok', valeur: 3 });
    const panne = async () => { n++; return { etat: 'indisponible' as const, raison: 'erreur' as const }; };
    await cache('autre', panne);
    await cache('autre', panne);
    assert.equal(n, 5);
    const leve = async (): Promise<{ etat: 'ok'; valeur: number }> => { n++; throw new Error('x'); };
    await assert.rejects(cache('leve', leve));
    await assert.rejects(cache('leve', leve));
    assert.equal(n, 7);
  });
});

describe('U6 · nombres et phrases', () => {
  it('écarts signés (moins typographique), montants à l\'euro, pluriels', () => {
    assert.equal(ecartEnMots(22, '%'), '+22\u202f%');
    assert.equal(ecartEnMots(-8.4, '%'), '−8\u202f%');
    assert.equal(ecartEnMots(-0.8, '%'), '−1\u202f%');
    assert.equal(ecartEnMots(2.5, '%'), '+3\u202f%');
    assert.equal(ecartEnMots(0.3, '%'), '0\u202f%');
    assert.equal(ecartEnMots(15), '+15');
    assert.equal(ecartEnMots(0), '0');
    assert.equal(ecartEnMots(null), null);
    assert.equal(sansEspacesFines(euros(1_840_050, 'EUR')), '18 401 €');
    assert.equal(euros(500, 'XXX1'), '5 XXX1');
    assert.deepEqual([clientes(0), clientes(1), clientes(96)], ['aucune cliente', '1 cliente', '96 clientes']);
  });

  it('phraseEvolution : quantités puis écart entre parenthèses, jamais collés', () => {
    const e = (courante: number, precedente: number) => ({ cle: 'x', titre: 'X', courante, precedente, ecart: courante - precedente });
    assert.equal(phraseEvolution(e(8, 15)), '8 vendus, contre 15 (−7)');
    assert.equal(phraseEvolution(e(0, 6)), '0 vendu, contre 6 (−6)');
    assert.equal(phraseEvolution(e(1, 0)), '1 vendu, contre 0 (+1)');
    assert.equal(sansEspacesFines(phraseEvolution(e(1200, 1000))), '1 200 vendus, contre 1 000 (+200)');
  });

  it('phraseVentes : avance, retard, même niveau ; sans comparaison (partielle, période d\'avant vide, deux devises) : la somme seule', () => {
    assert.equal(sansEspacesFines(phraseVentes(vl(1_840_000, 124), vl(1_508_200, 109))), 'Ces 30 derniers jours, vos ventes sont en avance de 22 % sur les 30 jours d’avant.');
    assert.equal(sansEspacesFines(phraseVentes(vl(920_000, 50), vl(1_000_000, 60))), 'Ces 30 derniers jours, vos ventes sont en retard de 8 % sur les 30 jours d’avant.');
    assert.equal(sansEspacesFines(phraseVentes(vl(1_000_400, 50), vl(1_000_000, 60))), 'Ces 30 derniers jours, vos ventes sont au même niveau que les 30 jours d’avant : 10 004 €.');
    assert.equal(sansEspacesFines(phraseVentes(vl(1_840_000, 124, true), vl(1_000_000, 60))), 'Ventes des 30 derniers jours : au moins 18 400 €, calcul partiel.');
    assert.equal(sansEspacesFines(phraseVentes(vl(1_840_000, 124), vl(0, 0))), 'Ventes des 30 derniers jours : 18 400 €.');
    assert.equal(sansEspacesFines(phraseVentes(vl(1_840_000, 124), null)), 'Ventes des 30 derniers jours : 18 400 €.');
    assert.equal(sansEspacesFines(phraseVentes(vl(1_840_000, 124), vl(1_000_000, 60, false, 'USD'))), 'Ventes des 30 derniers jours : 18 400 €.');
    assert.match(phraseVentes(vl(null, 3, false, null), vl(1, 1)), /^Je n’arrive pas/);
    for (const t of [phraseVentes(vl(1, 1), vl(2, 2)), phraseVentes(vl(null, 1, false, null), null)]) propre(t);
  });

  it('phraseConsentement : 0, 1, toutes, aucune, mélange ; groupe vide : null', () => {
    assert.equal(phraseConsentement({ total: 0, abonnees: 0, nonAbonnees: 0 }), null);
    assert.equal(phraseConsentement({ total: 96, abonnees: 71, nonAbonnees: 25 }), '71 acceptent les e-mails. Shopify ne l’enverra pas aux 25 autres.');
    assert.equal(phraseConsentement({ total: 2, abonnees: 1, nonAbonnees: 1 }), '1 accepte les e-mails. Shopify ne l’enverra pas à la cliente qui les refuse.');
    assert.equal(phraseConsentement({ total: 12, abonnees: 12, nonAbonnees: 0 }), 'Les 12 acceptent les e-mails.');
    assert.equal(phraseConsentement({ total: 1, abonnees: 1, nonAbonnees: 0 }), 'Elle accepte les e-mails.');
    assert.equal(phraseConsentement({ total: 5, abonnees: 0, nonAbonnees: 5 }), 'Aucune des 5 n’accepte les e-mails : Shopify n’enverrait rien.');
    assert.equal(phraseConsentement({ total: 1, abonnees: 0, nonAbonnees: 1 }), 'Elle n’accepte pas les e-mails : Shopify n’enverrait rien.');
  });

  it('demandesParSujet : sujets de l\'équipe, regroupés, Autre en dernier ; intention absente ou inconnue : Autre', () => {
    assert.deepEqual(demandesParSujet(['suivi_colis', 'livre_non_recu', 'suivi_colis', 'hors_perimetre', null, 'inconnue', 'sans_demande', 'facture']), [
      { sujet: 'Suivi de colis', n: 2 }, { sujet: 'Facture', n: 1 }, { sujet: 'Livré non reçu', n: 1 }, { sujet: 'Autre', n: 4 },
    ]);
    assert.deepEqual(demandesParSujet([]), []);
  });

  it('demandesParSujet : « Autre » détaillé par la sous-catégorie, jamais un sujet précis ; sans détail, Autre en dernier', () => {
    const sous = (sousCategorie: string | null, intention: string | null = null) => ({ sousCategorie, intention });
    assert.deepEqual(
      demandesParSujet(
        [null, null, null, 'hors_perimetre', 'autre_sav', 'suivi_colis', null, null],
        [sous('repondu_dans_gmail'), sous('repondu_dans_gmail'), sous(null, 'livre_non_recu'), sous('demarchage_commercial'), sous('autre'), sous('remerciement'), null, sous(null)],
      ),
      [
        { sujet: 'Répondu dans Gmail avant ma lecture', n: 2 }, { sujet: 'Démarchage commercial', n: 1 }, { sujet: 'Livré non reçu', n: 1 },
        { sujet: 'Suivi de colis', n: 1 }, { sujet: 'Autre', n: 3 },
      ],
      'suivi_colis garde son sujet malgré une sous-catégorie ; « autre », null et vide restent « Autre »',
    );
    // Sans le second argument (ancien appel), le résultat est celui d'avant.
    assert.deepEqual(demandesParSujet([null, 'suivi_colis']), [{ sujet: 'Suivi de colis', n: 1 }, { sujet: 'Autre', n: 1 }]);
  });

  it('compterDemandes : la sous-catégorie de chaque demande de la période suit ses intentions', () => {
    const maintenant = new Date('2026-11-15T10:00:00Z');
    const r = compterDemandes([
      { ouvertLe: new Date('2026-11-10T10:00:00Z'), categorie: 'pris_equipe', intention: null, sous: { sousCategorie: 'repondu_dans_gmail', intention: null } },
      { ouvertLe: new Date('2026-11-11T10:00:00Z'), categorie: 'sav_autre', intention: 'facture' },
    ], maintenant, null);
    assert.deepEqual(r.intentions, [null, 'facture']);
    assert.deepEqual(r.sous, [{ sousCategorie: 'repondu_dans_gmail', intention: null }, null]);
  });
});

describe('Shopify fiable · cache commun des lectures bon marché', () => {
  it('lectureCourteShopify : une lecture réussie est partagée entre les pages (clé commune), un échec n\'est pas gardé', async () => {
    const { lectureCourteShopify } = await import('./business.ts');
    const cle = `test-${Math.random()}`;
    let n = 0;
    const ok = async () => { n++; return { etat: 'ok' as const, valeur: n }; };
    assert.deepEqual(await lectureCourteShopify(cle, ok), { etat: 'ok', valeur: 1 });
    assert.deepEqual(await lectureCourteShopify(cle, ok), { etat: 'ok', valeur: 1 });
    const panne = async () => { n++; return { etat: 'indisponible' as const, raison: 'quota' as const }; };
    await lectureCourteShopify(`${cle}-b`, panne);
    await lectureCourteShopify(`${cle}-b`, panne);
    assert.equal(n, 3);
  });

  it('les pages Mes chiffres et Clientes lisent leurs compteurs par ce cache', () => {
    const lire = (f: string): string => readFileSync(new URL(f, import.meta.url), 'utf8');
    const business = lire('../app/(app)/business/page.tsx');
    const clients = lire('../app/(app)/clients/(liste)/page.tsx');
    for (const appel of ['lireConsentementSegment', 'lireComptesSegments', 'lireNombreCommandes']) {
      assert.match(business, new RegExp(`lectureCourteShopify\\([^\\n]*${appel}`), `business : ${appel}`);
    }
    assert.match(clients, /lectureCourteShopify\([^\n]*lireComptesSegments/);
  });

  it('les classements « dix meilleurs » portent des noms de clientes : jamais dans le cache de processus (nom vivant le temps du rendu)', () => {
    const business = readFileSync(new URL('../app/(app)/business/page.tsx', import.meta.url), 'utf8');
    assert.match(business, /lireSegment\(/);
    assert.doesNotMatch(business, /lectureCourteShopify\([^\n]*lireSegment/);
    assert.doesNotMatch(business, /cacheCourt\([^\n]*lireSegment/);
  });
});


// ---------- Lot P : groupes e-mail élargis (« Mes chiffres », §G.5) ----------
import { PROPOSITIONS_EMAIL, PRIORITE_BUT, definitionGroupe, estGroupeProduit, groupeReachatProduit, groupesPeuventSeRecouper } from './business.ts';
import { lireConsentementSegment, viderJetons } from './lecture-directe.ts';
import { ANGLES_GROUPES_EMAIL, EMAILS_EQUIPE, GROUPES_EMAIL_EQUIPE } from './vocabulaire-equipe.ts';
import { trouverMotsInterdits } from './mots-equipe.ts';

const CLES_PROPOSITIONS = ['a_risque', 'acheteurs:ralentissent', 'grands_comptes:sommeil', 'acheteurs:une_commande_3_12_mois', 'nouveaux:une_commande', 'pros:plus_90j', 'fideles:actives', 'reachat_produit', 'paniers_abandonnes'];
const CLES_GROUPES = CLES_PROPOSITIONS.slice(0, 7);
const REQUETES: Record<string, string> = {
  a_risque: 'number_of_orders >= 2 AND last_order_date < -180d',
  'acheteurs:ralentissent': 'number_of_orders >= 1 AND number_of_orders >= 2 AND last_order_date >= -180d AND last_order_date < -60d',
  'grands_comptes:sommeil': 'amount_spent >= 1000 AND number_of_orders >= 2 AND last_order_date < -90d',
  'acheteurs:une_commande_3_12_mois': 'number_of_orders >= 1 AND number_of_orders = 1 AND last_order_date >= -365d AND last_order_date < -90d',
  'nouveaux:une_commande': 'first_order_date >= -90d AND number_of_orders = 1',
  'pros:plus_90j': "customer_tags CONTAINS 'pro' AND last_order_date < -90d",
  'fideles:actives': 'number_of_orders >= 3 AND last_order_date >= -365d AND last_order_date >= -90d',
};

describe('P · propositions d\'e-mail', () => {
  it('neuf propositions dans l\'ordre du tableau : sept groupes, un réachat paramétré, un compte seul', () => {
    assert.deepEqual(PROPOSITIONS_EMAIL.map((p) => p.cle ?? ''), CLES_PROPOSITIONS.map((c) => c));
    assert.deepEqual(PROPOSITIONS_EMAIL.map((p) => p.type), ['groupe', 'groupe', 'groupe', 'groupe', 'groupe', 'groupe', 'groupe', 'produit', 'compte']);
    assert.deepEqual(PROPOSITIONS_EMAIL.map((p) => p.but), ['relancer', 'retenir', 'relancer', 'relancer', 'retenir', 'relancer', 'remercier', 'relancer', 'relancer']);
    for (const p of PROPOSITIONS_EMAIL) if (p.type === 'groupe') assert.equal(p.groupe.cle, p.cle);
  });

  it('aucun groupe de la liste ne porte abonneesEmail : seul le compte des abonnées l\'ajoute (lireConsentementSegment), la liste et les liens restent ceux de /clients', () => {
    for (const g of GROUPES_EMAIL) assert.equal(Object.hasOwn(g.filtres, 'abonneesEmail'), false, g.cle);
    for (const p of PROPOSITIONS_EMAIL) if (p.type === 'groupe') assert.equal(Object.hasOwn(p.groupe.filtres, 'abonneesEmail'), false, p.cle);
  });

  it('QUI_RELANCER : les trois groupes d\'origine, À relancer en premier, tant que la sonde de comptage des groupes 2, 4 et 8 n\'est pas faite', () => {
    // /business lit ce que contient QUI_RELANCER à chaque rendu (deux comptes par groupe) : les groupes aux conditions ShopifyQL pas encore sondées n'y entrent pas.
    assert.deepEqual(QUI_RELANCER.map((g) => g.cle), ['a_risque', 'nouveaux:une_commande', 'pros:plus_90j']);
    for (const g of QUI_RELANCER) assert.ok(GROUPES_EMAIL.includes(g), g.cle);
    // ... mais /emails propose toujours les sept groupes
    assert.deepEqual(PROPOSITIONS_EMAIL.flatMap((p) => (p.type === 'groupe' ? [p.cle] : [])), CLES_GROUPES);
  });

  it('chaque groupe compose la requête fermée attendue, chaque clé se lit, toute autre est refusée', () => {
    for (const cle of CLES_GROUPES) {
      const g = parCle(cle);
      assert.equal(requeteSegment(g.segment, g.filtres), REQUETES[cle], cle);
      assert.equal(lireGroupe({ groupe: cle }), g, cle);
    }
    for (const p of [
      { groupe: 'acheteurs:ralentissent2' }, { groupe: 'acheteurs:ralentissent:x' }, { groupe: 'acheteurs' , derniere: 'entre_60j_180j' }, { groupe: 'fideles:actives ' },
      { groupe: 'paniers_abandonnes' }, { groupe: 'reachat_produit' }, { groupe: 'grands_comptes:sommeil', derniere: 'plus_90j' },
    ]) {
      assert.equal(lireGroupe(p), null, JSON.stringify(p));
      assert.equal(groupeRefuse(p), true, JSON.stringify(p));
    }
  });

  it('même Groupe que /clients : la liste Clientes relue depuis le lien rend le segment et les filtres du groupe', () => {
    for (const cle of CLES_GROUPES) {
      const g = parCle(cle);
      const e = lireEtatListe(Object.fromEntries(new URL(hrefClientesDuGroupe(g), 'http://x').searchParams));
      assert.deepEqual([e.segment, e.filtres], [g.segment, g.filtres], cle);
    }
    assert.equal(hrefClientesDuGroupe(parCle('fideles:actives')), '/clients?segment=fideles&derniere=moins_90j');
    assert.equal(hrefClientesDuGroupe(parCle('acheteurs:ralentissent')), '/clients?cmin=2&derniere=entre_60j_180j');
  });

  it('noms, définitions et angles : ceux de la spécification, sans mot refusé', () => {
    assert.deepEqual(CLES_GROUPES.map((c) => nomGroupe(parCle(c))), ['À relancer', 'Fidèles qui ralentissent', 'Fortes valeurs en sommeil', 'Une seule commande, il y a 3 à 12 mois', 'Nouvelles sans 2e achat', 'Pros sans commande depuis 90 jours', 'Fidèles actives']);
    for (const cle of CLES_GROUPES) { propre(nomGroupe(parCle(cle))); propre(definitionGroupe(parCle(cle))); }
    assert.deepEqual(Object.keys(ANGLES_GROUPES_EMAIL).sort(), [...CLES_GROUPES, 'reachat_produit'].sort());
    for (const [cle, phrase] of Object.entries(ANGLES_GROUPES_EMAIL)) assert.deepEqual(trouverMotsInterdits(phrase), [], cle);
    assert.equal(ANGLES_GROUPES_EMAIL['grands_comptes:sommeil'], 'Un mot personnel, sans remise d’office');
    for (const [cle, v] of Object.entries(GROUPES_EMAIL_EQUIPE)) { propre(v.nom); propre(v.definition); assert.ok(CLES_PROPOSITIONS.includes(cle), cle); }
    for (const t of [EMAILS_EQUIPE.chevauchement, EMAILS_EQUIPE.paniersPhrase, EMAILS_EQUIPE.etiquetteAConfirmer, EMAILS_EQUIPE.angleTitre]) propre(t);
    assert.equal(EMAILS_EQUIPE.chevauchement, 'Une cliente peut être dans deux groupes. Ne pas écrire à deux groupes le même jour.');
  });

  it('priorité si deux groupes se recoupent : retenir, puis relancer, puis remercier', () => {
    assert.ok(PRIORITE_BUT.retenir < PRIORITE_BUT.relancer && PRIORITE_BUT.relancer < PRIORITE_BUT.remercier);
  });

  it('paires de groupes qui peuvent se recouper et paires disjointes par construction', () => {
    const peuvent: string[] = []; const disjointes: string[] = [];
    for (let i = 0; i < CLES_GROUPES.length; i++) for (let j = i + 1; j < CLES_GROUPES.length; j++) {
      (groupesPeuventSeRecouper(parCle(CLES_GROUPES[i]!), parCle(CLES_GROUPES[j]!)) ? peuvent : disjointes).push(`${i + 1}-${j + 1}`);
    }
    assert.deepEqual(peuvent, ['1-3', '1-6', '2-3', '2-6', '2-7', '3-6', '4-6']);
    assert.equal(disjointes.length, 14);
    for (const d of ['1-2', '1-4', '4-5', '5-7', '3-7', '1-7']) assert.ok(disjointes.includes(d), d);
    assert.equal(groupesPeuventSeRecouper(parCle('a_risque'), parCle('a_risque')), true);
    assert.equal(groupesPeuventSeRecouper(parCle('fideles:actives'), parCle('acheteurs:ralentissent')), groupesPeuventSeRecouper(parCle('acheteurs:ralentissent'), parCle('fideles:actives')), 'symétrique');
  });
});

describe('P · réachat d\'un produit', () => {
  const p = (produit: string, depuis: string, jusqua: string) => ({ groupe: 'reachat_produit', produit, depuis, jusqua });
  it('accepté seulement avec un identifiant et deux bornes en jours entiers dans les limites, depuis ≥ jusqua', () => {
    const g = lireGroupe(p('123', '60', '32'))!;
    assert.deepEqual([g.cle, g.segment, g.filtres], ['reachat_produit', 'acheteurs', { produit: { id: 123, depuisJours: 60, jusquaJours: 32 } }]);
    assert.equal(requeteSegment(g.segment, g.filtres), 'number_of_orders >= 1 AND products_purchased MATCHES (id = 123, date BETWEEN -60d AND -32d)');
    assert.notEqual(lireGroupe(p('999999999999999', '1095', '1')), null);
    assert.notEqual(lireGroupe(p('1', '5', '5')), null, 'bornes égales');
    for (const [produit, depuis, jusqua] of [
      ['0', '60', '32'], ['-1', '60', '32'], ['1.5', '60', '32'], ['abc', '60', '32'], ['1000000000000000', '60', '32'], ['', '60', '32'], ['1 OR 1', '60', '32'],
      ['123', '0', '1'], ['123', '1096', '1'], ['123', 'x', '32'], ['123', '60', '0'], ['123', '60', '1096'], ['123', '30', '40'], ['123', '60.5', '32'], ['123', '060', '32'],
    ] as const) {
      assert.equal(lireGroupe(p(produit, depuis, jusqua)), null, `${produit}/${depuis}/${jusqua}`);
      assert.equal(groupeRefuse(p(produit, depuis, jusqua)), true);
    }
    assert.equal(lireGroupe({ groupe: 'reachat_produit', produit: ['1', '2'], depuis: '60', jusqua: '32' }), null);
    assert.equal(lireGroupe({ groupe: 'reachat_produit', produit: '123' }), null);
  });

  it('le lien /emails du groupe se relit à l\'identique ; pas de lien Clientes pour ce groupe', () => {
    const g = lireGroupe(p('123', '60', '32'))!;
    assert.equal(hrefEmails(g), '/emails?groupe=reachat_produit&produit=123&depuis=60&jusqua=32');
    assert.deepEqual(lireGroupe(Object.fromEntries(new URL(hrefEmails(g), 'http://x').searchParams)), g);
    assert.equal(estGroupeProduit(g), true);
    assert.equal(estGroupeProduit(parCle('a_risque')), false);
    assert.equal(hrefClientesDuGroupe(g as Parameters<typeof hrefClientesDuGroupe>[0]), null);
    assert.equal(nomGroupe(g), 'Réachat d’un produit');
  });

  it('bornes tirées du délai médian : 1,5 et 0,8 fois, arrondies, dans les limites ; sans délai : aucun groupe', () => {
    assert.deepEqual(groupeReachatProduit(123, 40)!.filtres.produit, { id: 123, depuisJours: 60, jusquaJours: 32 });
    assert.deepEqual(groupeReachatProduit(123, 41)!.filtres.produit, { id: 123, depuisJours: 62, jusquaJours: 33 });
    assert.deepEqual(groupeReachatProduit(123, 1)!.filtres.produit, { id: 123, depuisJours: 2, jusquaJours: 1 });
    assert.deepEqual(groupeReachatProduit(123, 1200)!.filtres.produit, { id: 123, depuisJours: 1095, jusquaJours: 960 }, 'borne haute ramenée à 1 095 jours');
    assert.equal(groupeReachatProduit(123, 2000), null, 'fenêtre entière hors des 1 095 jours');
    assert.equal(groupeReachatProduit(123, null), null);
    assert.equal(groupeReachatProduit(0, 40), null);
    assert.equal(groupeReachatProduit(123, 0), null);
  });
});

describe('P · comptes des groupes par un faux connecteur', () => {
  const ENV = { SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'id-fictif', SHOPIFY_CLIENT_SECRET: 'secret-fictif', SHOPIFY_API_VERSION: '2026-07' };
  const json = (corps: unknown): Response => new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });
  // Le faux Shopify ne répond que du JSON fictif : un jeton, puis un total selon la requête reçue.
  function faux(total: (requete: string) => number): { fetch: typeof fetch; requetes: string[] } {
    const requetes: string[] = [];
    const f = (async (url: string | URL | Request, init?: RequestInit) => {
      if (/oauth/.test(String(url))) return json({ access_token: 'jeton-fictif', expires_in: 86399 });
      const requete = String((JSON.parse(String(init?.body)) as { variables: { requete: string } }).variables.requete);
      requetes.push(requete);
      return json({ data: { customerSegmentMembers: { totalCount: total(requete) } }, extensions: { cost: { requestedQueryCost: 5, actualQueryCost: 5, throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 1990, restoreRate: 100 } } } });
    }) as typeof fetch;
    return { fetch: f, requetes };
  }

  it('chaque groupe est compté deux fois : tous, puis abonnées aux e-mails (la requête du groupe plus SUBSCRIBED)', async () => {
    const attendu: Record<string, [number, number]> = { 'acheteurs:ralentissent': [140, 90], 'grands_comptes:sommeil': [33, 20], 'acheteurs:une_commande_3_12_mois': [310, 200], 'fideles:actives': [75, 70] };
    for (const [cle, [total, abonnees]] of Object.entries(attendu)) {
      viderJetons();
      const { fetch, requetes } = faux((r) => (r.includes("email_subscription_status = 'SUBSCRIBED'") ? abonnees : total));
      const g = parCle(cle);
      assert.deepEqual(await lireConsentementSegment(ENV, g.segment, g.filtres, { fetch }), { etat: 'ok', valeur: { total, abonnees, nonAbonnees: total - abonnees } }, cle);
      assert.deepEqual(requetes.sort(), [REQUETES[cle]!, `${REQUETES[cle]} AND email_subscription_status = 'SUBSCRIBED'`].sort(), cle);
    }
  });

  it('le groupe de réachat est compté avec le filtre produit, jamais sans', async () => {
    viderJetons();
    const { fetch, requetes } = faux((r) => (r.includes('SUBSCRIBED') ? 4 : 9));
    const g = groupeReachatProduit(123, 40)!;
    const r = await lireConsentementSegment(ENV, g.segment, g.filtres, { fetch });
    assert.deepEqual(r, { etat: 'ok', valeur: { total: 9, abonnees: 4, nonAbonnees: 5 } });
    assert.ok(requetes.every((q) => q.includes('products_purchased MATCHES (id = 123, date BETWEEN -60d AND -32d)')));
  });
});

describe('P · page /emails (lecture du source : la page ne se rend pas sous node --test)', () => {
  const page = readFileSync(new URL('../app/(app)/emails/page.tsx', import.meta.url), 'utf8');
  it('l\'angle de message et le rappel de chevauchement suivent le groupe choisi', () => {
    assert.match(page, /ANGLES_GROUPES_EMAIL\[g\.cle\]/);
    assert.match(page, /M\.chevauchement/);
  });
  it('carte « Paniers abandonnés » : le nombre lu (« au moins » si plafonné), sinon « indisponible », jamais 0 ; aucun bouton ni lien ; avant le choix d\'un groupe', () => {
    const carte = page.slice(page.indexOf('async function CartePaniers'), page.indexOf('export default'));
    assert.match(carte, /lirePaniersAbandonnes\(process\.env, new Date\(\)\)/);
    assert.match(carte, /l\.etat === 'ok' \?[\s\S]*: <SourceIndisponible source="Shopify" lecture=\{l\}/);
    assert.match(carte, /l\.valeur\.exact \? '' : 'Au moins '/);
    assert.match(carte, /\{M\.paniersPhrase\}/);
    assert.doesNotMatch(carte, /<Link|<a |bouton|href=/);
    assert.match(page, /\{g === null && !refuse && <Suspense[^\n]*<CartePaniers role=\{role\} \/>/);
    assert.equal(Object.hasOwn(EMAILS_EQUIPE, 'paniersSansNombre'), false);
    assert.ok(PROPOSITIONS_EMAIL.some((p) => p.type === 'compte' && p.cle === 'paniers_abandonnes'), 'la proposition reste dans la liste');
  });
  it('le groupe de réachat dit que le compte Shopify inclut les clientes qui ont déjà racheté ; le groupe n\'existe pas d\'avance', () => {
    assert.match(page, /estGroupeProduit\(g\) && <p[^>]*data-reachat-limite[^>]*>\{M\.reachatInclutRacheteuses\}/);
    assert.match(page, /estGroupeProduit\(g\) \? M\.groupeReachatAbsent/);
    assert.deepEqual(trouverMotsInterdits(EMAILS_EQUIPE.reachatInclutRacheteuses), []);
    assert.deepEqual(trouverMotsInterdits(EMAILS_EQUIPE.groupeReachatAbsent), []);
    assert.match(EMAILS_EQUIPE.reachatInclutRacheteuses, /déjà racheté/);
  });
  it('le groupe de réachat n\'a jamais de lien vers la page Clientes ni de choix dans la liste', () => {
    assert.match(page, /!estGroupeProduit\(g\) && <Link href=\{hrefClientesDuGroupe\(g\)\}/);
    assert.match(page, /estGroupeProduit\(g\)\) \{\s*return \(\s*<p className="em-phrase" data-groupe-produit>/);
  });
});

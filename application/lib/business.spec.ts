// Calculs du CRM business (lot L17) et paramètres de la liste des clients : fonctions pures, valeurs calculées à la main.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { requeteSegment } from '../../connectors/shopify.ts';
import type { CommandeLegere } from '../../connectors/shopify.ts';
import { activite, enCentimes, hrefListe, lireEtatListe, panierMoyen, tauxSav, ventes } from './business.ts';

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
      segment: 'fideles', tri: 'commandes', inverse: false, filtres: { commandesMin: 3, depenseMin: 500, derniere: 'moins_90j' }, apres: 'abc==',
    });
    const e = lireEtatListe({ segment: "acheteurs' OR 1", tri: 'nom', cmin: '3 OR x', dmin: '-5', derniere: 'last_order_date >= -1d', apres: 'a b' });
    assert.deepEqual(e, { segment: 'acheteurs', tri: 'depense', inverse: true, filtres: {}, apres: null });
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

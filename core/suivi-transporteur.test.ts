// Fait « suivi transporteur » (SUIVI-COLIS-1202) : chaque phrase relevée sur la page Colis Privé (60 colis), chaque statut Shopify, date citable et
// rejeu à la date. Données synthétiques seulement.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dateLivraisonCitable, etapeColisPrive, etapeShopify, evenementsALaDate, faitDeSuivi, jourParisDe } from './suivi-transporteur.ts';

describe('phrases de la page Colis Privé', () => {
  const cas: [string, string][] = [
    ['Votre colis est en cours de préparation par l\'expéditeur. Il nous sera confié prochainement.', 'preparation'],
    ['Votre colis est pris en charge par Colis Privé. Il va être expédié vers notre agence régionale de distribution.', 'pris_en_charge'],
    ['Votre colis est arrivé sur notre agence régionale de distribution.', 'en_transit'],
    ['Votre colis est arrivé sur notre agence régionale de distribution, il va être remis à votre livreur.', 'en_transit'],
    ['Votre colis est en cours de distribution par le livreur', 'en_livraison'],
    ['Votre Colis a été livré avec signature', 'livre'],
    ['Nous avons tenté de livrer votre colis.', 'tentative_echouee'],
    ['Nous n\'avons pas pu livrer votre colis, il sera présenté dans les meilleurs délais', 'tentative_echouee'],
    ['Votre demande de mise en relais est confirmée', 'en_transit'],
    ['Votre rendez-vous est confirmé. le 12/11/2026 ', 'en_transit'],
    ['Votre colis vous attend au relais', 'point_relais'],
    ['Votre colis vous a été remis au relais', 'livre'],
    ['Votre colis va être livré dans un autre relais. Vous serez informé de l\'adresse et horaires par mail.', 'en_transit'],
    // Apostrophe typographique, espaces doublées : même classement.
    ['Nous n’avons  pas pu livrer votre colis', 'tentative_echouee'],
  ];
  for (const [phrase, etape] of cas) it(`« ${phrase.slice(0, 60)} » : ${etape}`, () => assert.equal(etapeColisPrive(phrase), etape));
  it('phrase inconnue : inconnu, jamais devinée', () => {
    assert.equal(etapeColisPrive('Votre colis est retourné à l\'expéditeur'), 'inconnu');
    assert.equal(etapeColisPrive('Livré'), 'inconnu');
    assert.equal(etapeColisPrive(''), 'inconnu');
  });
});

describe('statuts Shopify (FulfillmentEventStatus)', () => {
  it('table fermée ; DELAYED, FAILURE et tout statut inconnu : inconnu', () => {
    assert.equal(etapeShopify('IN_TRANSIT'), 'en_transit');
    assert.equal(etapeShopify('OUT_FOR_DELIVERY'), 'en_livraison');
    assert.equal(etapeShopify('ATTEMPTED_DELIVERY'), 'tentative_echouee');
    assert.equal(etapeShopify('READY_FOR_PICKUP'), 'point_relais');
    assert.equal(etapeShopify('DELIVERED'), 'livre');
    assert.equal(etapeShopify('CONFIRMED'), 'preparation');
    for (const s of ['DELAYED', 'FAILURE', 'NOUVEAU', 'toString', '__proto__']) assert.equal(etapeShopify(s), 'inconnu', s);
  });
});

describe('fait, date citable et rejeu', () => {
  it('fait : le premier événement ; livraison datée seulement si le dernier est une livraison ; vide : null', () => {
    assert.equal(faitDeSuivi('colis_prive', []), null);
    assert.deepEqual(faitDeSuivi('colis_prive', [{ etape: 'en_livraison', le: '2026-11-12' }, { etape: 'livre', le: '2026-11-11' }]),
      { source: 'colis_prive', etape: 'en_livraison', dernierEvenementLe: '2026-11-12', livreLe: null });
  });
  it('date citable : passée ou du jour, au format JJ/MM/AAAA ; jamais à venir ni sans livraison', () => {
    const f = faitDeSuivi('colis_prive', [{ etape: 'livre', le: '2026-11-12' }]);
    assert.equal(dateLivraisonCitable(f, new Date('2026-11-20T10:00:00+01:00')), '12/11/2026');
    assert.equal(dateLivraisonCitable(f, new Date('2026-11-12T10:00:00+01:00')), '12/11/2026');
    assert.equal(dateLivraisonCitable(f, new Date('2026-11-11T10:00:00+01:00')), null);
    assert.equal(dateLivraisonCitable(faitDeSuivi('shopify', [{ etape: 'en_transit', le: '2026-11-12T08:00:00Z' }]), new Date('2026-11-20')), null);
    assert.equal(dateLivraisonCitable(null, new Date('2026-11-20')), null);
    // Instant Shopify : jour de Paris (23 h 30 UTC le 11 = le 12 à Paris).
    assert.equal(dateLivraisonCitable(faitDeSuivi('shopify', [{ etape: 'livre', le: '2026-11-11T23:30:00Z' }]), new Date('2026-11-20')), '12/11/2026');
  });
  it('jour de Paris : jour lisible gardé, jour impossible ou texte : null', () => {
    assert.equal(jourParisDe('2026-11-12'), '2026-11-12');
    assert.equal(jourParisDe('2026-02-31'), null);
    assert.equal(jourParisDe('hier'), null);
  });
  it('rejeu : un jour du même jour que le message ou après est retiré ; un instant postérieur aussi', () => {
    const t = new Date('2026-11-12T10:00:00+01:00');
    const ev = [
      { etape: 'livre' as const, le: '2026-11-12' }, { etape: 'en_livraison' as const, le: '2026-11-11' },
      { etape: 'en_transit' as const, le: '2026-11-12T11:00:00+01:00' }, { etape: 'pris_en_charge' as const, le: '2026-11-12T09:00:00+01:00' },
    ];
    assert.deepEqual(evenementsALaDate(ev, t).map((e) => e.etape), ['en_livraison', 'pris_en_charge']);
    assert.deepEqual(faitDeSuivi('colis_prive', evenementsALaDate(ev.slice(0, 2), t))?.etape, 'en_livraison');
  });
});

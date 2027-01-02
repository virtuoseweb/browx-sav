// Fiche Shopify → information (lot K1), pur : bornes de la réponse, déclinaisons tronquées dites, lien https seul, empreinte de fiche.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { controlerInformation, REPONSE_MAX } from './connaissance-controle.ts';
import { informationDeFiche, lignesQuiTiennent, phrasesQuiTiennent, UTILISATION_MAX } from './connaissance-fiche.ts';
import type { FicheSource } from './connaissance-fiche.ts';

const LU = new Date('2026-11-19T10:00:00Z');
const fiche = (f: Partial<FicheSource> = {}): FicheSource => ({
  produitId: 7, titre: 'Kit rehaussement de cils', type: 'Kits', marque: 'Brow.X', urlEnLigne: 'https://boutique.exemple.test/products/kit',
  description: 'Kit complet pour dix poses. Contient les lotions et les pads.', variantes: ['Taille S', 'Taille M'], declinaisonsTronquees: false, ...f,
});

describe('connaissance : fiche Shopify en information', () => {
  it('question, réponse (marque, description, déclinaisons), sujet = type, source shopify https, écrivable', () => {
    const i = informationDeFiche(fiche(), LU);
    assert.equal(i.question, 'Que contient et à quoi sert Kit rehaussement de cils ?');
    assert.equal(i.reponse, 'Marque : Brow.X. Kit complet pour dix poses. Contient les lotions et les pads. Déclinaisons : Taille S, Taille M.');
    assert.equal(i.sujet, 'Kits');
    assert.equal(i.produitEnLigne, true);
    assert.deepEqual(i.sources, [{ type: 'shopify', url: 'https://boutique.exemple.test/products/kit', titre: 'Kit rehaussement de cils', lu_le: LU.toISOString() }]);
    assert.deepEqual(controlerInformation('fiche_shopify', i.question, i.reponse, i.sources, i.sujet), []);
  });

  it('sans type : sujet « Produit » ; non publié ou lien non https : pas en ligne, source sans lien', () => {
    assert.equal(informationDeFiche(fiche({ type: null }), LU).sujet, 'Produit');
    for (const u of [null, 'http://boutique.exemple.test/p']) {
      const i = informationDeFiche(fiche({ urlEnLigne: u }), LU);
      assert.equal(i.produitEnLigne, false);
      assert.equal(i.sources[0]!.url, null);
    }
  });

  it('plus de 25 déclinaisons : la réponse dit « et d’autres déclinaisons »', () => {
    assert.match(informationDeFiche(fiche({ declinaisonsTronquees: true }), LU).reponse, /Taille M, et d’autres déclinaisons\.$/);
    assert.doesNotMatch(informationDeFiche(fiche(), LU).reponse, /autres déclinaisons/);
  });

  it('description longue : réponse ≤ 2 000 signes, coupée à une phrase entière, déclinaisons gardées', () => {
    const phrase = 'Une phrase de description assez longue pour remplir la fiche du produit. ';
    const i = informationDeFiche(fiche({ description: phrase.repeat(60), variantes: Array.from({ length: 80 }, (_, k) => `Teinte numéro ${k}`) }), LU);
    assert.ok([...i.reponse].length <= REPONSE_MAX, String([...i.reponse].length));
    assert.match(i.reponse, /produit\. Déclinaisons : Teinte numéro 0,/);
    assert.match(i.reponse, /et d’autres déclinaisons\.$/);
    assert.equal(phrasesQuiTiennent('Un. Deux trois.', 5), 'Un.');
    assert.equal(phrasesQuiTiennent('Une seule phrase bien trop longue', 5), '');
  });

  it('empreinte de fiche : stable, change avec la description, le lien ou les déclinaisons ; la date de lecture n’y entre pas', () => {
    const a = informationDeFiche(fiche(), LU).empreinteFiche;
    assert.equal(informationDeFiche(fiche(), new Date('2027-01-01T00:00:00Z')).empreinteFiche, a);
    for (const f of [{ description: 'Autre.' }, { urlEnLigne: null }, { variantes: ['Taille S'] }, { declinaisonsTronquees: true }]) {
      assert.notEqual(informationDeFiche(fiche(f), LU).empreinteFiche, a, JSON.stringify(f));
    }
  });

  it('UTILISATION-FICHE-0102 : l’utilisation passe avant la description, même longue ; coupée à une ligne entière', () => {
    const i = informationDeFiche(fiche({ utilisation: 'Temps de pose\nÉtape A : 4 à 5 minutes', description: 'Une phrase de description. '.repeat(120) }), LU);
    assert.match(i.reponse, /^Marque : Brow\.X\. Utilisation :\nTemps de pose\nÉtape A : 4 à 5 minutes\nUne phrase/);
    assert.match(i.reponse, /Déclinaisons : Taille S, Taille M\.$/);
    assert.ok([...i.reponse].length <= REPONSE_MAX);
    const longue = informationDeFiche(fiche({ utilisation: Array.from({ length: 90 }, (_, k) => `• Point numéro ${k} sans ponctuation finale`).join('\n') }), LU).reponse;
    assert.ok([...longue].length <= UTILISATION_MAX + 200);
    assert.match(longue, /sans ponctuation finale\nKit complet/);
    assert.equal(lignesQuiTiennent('Un. Deux trois.\nQuatre', 5), 'Un.');
  });

  it('UTILISATION-FICHE-0102 : sans utilisation, texte et empreinte inchangés ; une ligne à coordonnées est laissée de côté, la fiche reste écrivable', () => {
    const sans = informationDeFiche(fiche(), LU);
    assert.deepEqual(informationDeFiche(fiche({ utilisation: ' \n ' }), LU), sans);
    const i = informationDeFiche(fiche({ utilisation: 'Laisser poser 5 minutes.\nÉcrire à aide@exemple.test' }), LU);
    assert.notEqual(i.empreinteFiche, sans.empreinteFiche);
    assert.match(i.reponse, /Laisser poser 5 minutes/);
    assert.doesNotMatch(i.reponse, /@/);
    assert.deepEqual(controlerInformation('fiche_shopify', i.question, i.reponse, i.sources, i.sujet), []);
  });
});

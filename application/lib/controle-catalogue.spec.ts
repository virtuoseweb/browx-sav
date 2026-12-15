import assert from 'node:assert/strict';
import { describe, it, test } from 'node:test';
import { controlerCatalogue, controlerFiches, eanValide } from './controle-catalogue.ts';
import type { StockEntrepot, VarianteBoutique } from './controle-catalogue.ts';

const v = (sku: string, titreProduit: string, titreVariante: string | null = null, statut: string | null = 'ACTIVE'): VarianteBoutique => ({ sku, produitId: 1, titreProduit, titreVariante, statut });
const s = (code: string, codeBarre: string | null, disponible: number | null = 5): StockEntrepot => ({ code, codeBarre, disponible });

test('EAN : 13 et 8 chiffres valides, clé fausse, longueur et lettres refusées', () => {
  assert.equal(eanValide('4006381333931'), true);
  assert.equal(eanValide('96385074'), true);
  assert.equal(eanValide('4006381333932'), false);
  assert.equal(eanValide('96385075'), false);
  assert.equal(eanValide('400638133393'), false);
  assert.equal(eanValide('40063813339A1'), false);
  assert.equal(eanValide(''), false);
});

test('sans EAN : vide, absent de l’entrepôt, longueur, clé fausse ; EAN valide non signalé', () => {
  const r = controlerCatalogue(
    [v('A', 'P1'), v('B', 'P2'), v('C', 'P3'), v('D', 'P4'), v('E', 'P5'), v('F', 'P6')],
    [s('A', ''), s('B', null), s('C', '123'), s('D', '4006381333932'), s('E', '4006381333931')],
  );
  assert.deepEqual(r.sansEan.map((l) => l.sku), ['A', 'B', 'C', 'D', 'F']);
  assert.match(r.sansEan.find((l) => l.sku === 'C')?.probleme ?? '', /8 ou 13/);
  assert.match(r.sansEan.find((l) => l.sku === 'D')?.probleme ?? '', /clé de contrôle/);
});

test('jointure par SKU normalisé (casse et espaces)', () => {
  const r = controlerCatalogue([v('AB12', 'P')], [s('ab 12', '4006381333931')]);
  assert.equal(r.sansEan.length, 0);
  assert.equal(r.entrepotSeul.length, 0);
  assert.equal(r.boutiqueSeule.length, 0);
});

test('doublons : même code-barres, et même titre sans casse ni accents ni espaces doublés', () => {
  const r = controlerCatalogue(
    [v('A', 'Crème Hydratante', 'Rouge'), v('B', 'creme  hydratante', ' rouge'), v('C', 'Autre'), v('D', 'Autre 2')],
    [s('A', '4006381333931'), s('B', '96385074'), s('C', '5012345678900'), s('D', '5012345678900')],
  );
  const titre = r.doublons.filter((l) => l.probleme.startsWith('Même titre')).map((l) => l.sku);
  const ean = r.doublons.filter((l) => l.probleme.startsWith('Même code-barres')).map((l) => l.sku);
  assert.deepEqual([...titre].sort(), ['A', 'B']);
  assert.deepEqual(ean, ['C', 'D']);
});

test('actif sans stock : ≤ 0, absent, illisible ; brouillon et stock positif ignorés', () => {
  const r = controlerCatalogue(
    [v('A', 'P1'), v('B', 'P2'), v('C', 'P3'), v('D', 'P4', null, 'DRAFT'), v('E', 'P5')],
    [s('A', null, 0), s('C', null, null), s('D', null, 0), s('E', null, 3)],
  );
  assert.deepEqual(r.sansStock.map((l) => l.sku), ['A', 'B', 'C']);
});

test('entrepôt sans boutique et inverse', () => {
  const r = controlerCatalogue([v('A', 'P1'), v('B', 'P2')], [s('A', null), s('Z', null)]);
  assert.deepEqual(r.entrepotSeul.map((l) => l.sku), ['Z']);
  assert.deepEqual(r.boutiqueSeule.map((l) => l.sku), ['B']);
});

describe('controlerFiches', () => {
  it('prix à 0 par variante active, fiche abîmée une fois par produit, brouillons ignorés', () => {
    const v = (varianteId: number, produitId: number, statut = 'ACTIVE') => ({ varianteId, sku: `S${varianteId}`, produitId, titreProduit: `P${produitId}`, titreVariante: null, statut });
    const fiches = new Map([[1, { prix: '0.00', description: 10, image: true }], [2, { prix: '12.00', description: 10, image: true }], [3, { prix: '0', description: 0, image: false }], [4, { prix: '9.90', description: 300, image: true }]]);
    const r = controlerFiches([v(1, 10), v(2, 10), v(3, 30, 'DRAFT'), v(4, 40)], fiches);
    assert.deepEqual(r.prixNul.map((l) => [l.sku, l.probleme]), [['S1', 'Prix à 0 €']]);
    assert.deepEqual(r.ficheAbimee.map((l) => [l.produit, l.probleme]), [['P10', 'Description très courte']]);
  });
});

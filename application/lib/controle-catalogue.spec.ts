import assert from 'node:assert/strict';
import { test } from 'node:test';
import { controlerCatalogue, eanValide } from './controle-catalogue.ts';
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

// Couverture des stocks : calcul pur (statut, couverture, quantité suggérée, tri, filtre).
import assert from 'node:assert/strict';
import { describe, it, test } from 'node:test';
import { SANS_FOURNISSEUR, aCommander, calculerCouverture, filtreCouverture, fournisseursParCode, lignesAffichees, parFournisseur, statutDe, suggereDe } from './couverture.ts';
import type { VarianteEntrante } from './couverture.ts';

const v = (sku: string, varianteId: number, titre = `Produit ${sku}`, variante: string | null = null): VarianteEntrante => ({ sku, varianteId, produitId: varianteId * 10, titreProduit: titre, titreVariante: variante, statut: 'ACTIVE' });

describe('couverture', () => {
  it('statut : rupture = stock ≤ 0 avec ventes ; à commander sous 30 jours ; ok sinon ; inconnu sans stock lu ou sans variante', () => {
    assert.equal(statutDe(0, 5, true), 'rupture');
    assert.equal(statutDe(-2, 1, true), 'rupture');
    assert.equal(statutDe(0, 0, true), 'ok'); // plus de stock mais rien ne se vend : pas une rupture à signaler
    assert.equal(statutDe(29, 30, true), 'commander'); // 29 jours
    assert.equal(statutDe(30, 30, true), 'ok'); // 30 jours pile
    assert.equal(statutDe(5, 0, true), 'ok');
    assert.equal(statutDe(null, 10, true), 'inconnu');
    assert.equal(statutDe(10, 10, false), 'inconnu');
  });
  it('quantité suggérée : ceil(moyenne × 60 − disponible), jamais négative', () => {
    assert.equal(suggereDe(10, 30), 50); // 1/jour : 60 − 10
    assert.equal(suggereDe(0, 7), 14); // 7/30×60 = 14
    assert.equal(suggereDe(0, 1), 2); // 2 exact
    assert.equal(suggereDe(0, 31), 62);
    assert.equal(suggereDe(500, 30), 0);
    assert.equal(suggereDe(-4, 30), 64);
    assert.equal(suggereDe(null, 30), 0);
    assert.equal(Math.ceil((1 * 60) / 30 - 0), 2);
  });
  it('lignes : jointure par SKU normalisé, moyenne, couverture en jours, « — » (null) sans vente, code non relié', () => {
    const l = calculerCouverture(
      [{ code: 'ab 1', disponible: 20 }, { code: 'ZZ', disponible: 4 }, { code: 'CD2', disponible: 9 }, { code: 'EF3', disponible: 0 }],
      [v('AB1', 1, 'Mascara', 'Noir'), v('CD2', 2), v('EF3', 3)],
      new Map([[1, 60], [3, 3]]),
    );
    const [a, z, c, e] = l;
    assert.deepEqual([a.produit, a.variante, a.vendus, a.moyenneParJour, a.couvertureJours, a.statut, a.suggere], ['Mascara', 'Noir', 60, 2, 10, 'commander', 100]);
    assert.deepEqual([z.relie, z.produit, z.statut, z.couvertureJours, z.suggere], [false, 'ZZ', 'inconnu', null, 0]);
    assert.deepEqual([c.vendus, c.couvertureJours, c.statut], [0, null, 'ok']);
    assert.deepEqual([e.statut, e.couvertureJours, e.suggere], ['rupture', 0, 6]);
  });
  it('« À commander » : ruptures puis couverture croissante, ok et inconnu exclus', () => {
    const l = calculerCouverture(
      [{ code: 'A', disponible: 10 }, { code: 'B', disponible: 0 }, { code: 'C', disponible: 3 }, { code: 'D', disponible: 500 }, { code: 'E', disponible: 1 }],
      [v('A', 1), v('B', 2), v('C', 3), v('D', 4)],
      new Map([[1, 30], [2, 5], [3, 30], [4, 30]]),
    );
    assert.deepEqual(aCommander(l).map((x) => x.code), ['B', 'C', 'A']);
  });
  it('filtre : paramètres sur liste fermée, recherche sans casse ni accent sur produit, variante et code', () => {
    assert.deepEqual(filtreCouverture({ q: '  Crème ', statut: 'rupture' }), { recherche: 'Crème', statut: 'rupture' });
    assert.deepEqual(filtreCouverture({ statut: 'x; drop' }), { recherche: '', statut: 'tous' });
    const l = calculerCouverture([{ code: 'AB1', disponible: 1 }, { code: 'CD2', disponible: 50 }], [v('AB1', 1, 'Crème mains', 'Rose'), v('CD2', 2, 'Sérum')], new Map([[1, 30], [2, 30]]));
    assert.deepEqual(lignesAffichees(l, filtreCouverture({ q: 'creme rose' })).map((x) => x.code), ['AB1']);
    assert.deepEqual(lignesAffichees(l, filtreCouverture({ statut: 'ok' })).map((x) => x.code), ['CD2']);
    assert.deepEqual(lignesAffichees(l, filtreCouverture({})).map((x) => x.code), ['AB1', 'CD2']);
  });
});

test('à commander regroupé par fournisseur, sans fournisseur en dernier', () => {
  const v = [{ sku: 'A1', varianteId: 1, produitId: 1, titreProduit: 'A', titreVariante: null, statut: 'ACTIVE' }, { sku: 'b 2', varianteId: 2, produitId: 2, titreProduit: 'B', titreVariante: null, statut: 'ACTIVE' }];
  const parCode = fournisseursParCode(v, new Map([[1, 'ZOLA'], [2, ' ']]));
  const l = (code: string) => ({ code, produit: code, variante: null, relie: true, disponible: 0, vendus: 3, moyenneParJour: 0.1, couvertureJours: 0, statut: 'rupture' as const, suggere: 6 });
  assert.deepEqual(parFournisseur([l('B2'), l('A1'), l('C3')], parCode).map((g) => [g.fournisseur, g.lignes.map((x) => x.code)]), [['ZOLA', ['A1']], [SANS_FOURNISSEUR, ['B2', 'C3']]]);
});

// Fait « stock du produit » (COLIS-BLOQUE-RUPTURE-1202, décision 37) : rupture, disponible, inconnu ; jamais de devinette. Données synthétiques.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { etatStockProduit, FRAICHEUR_STOCK_MS, produitUnique } from './stock-produit.ts';
import type { LigneStockProduit } from './stock-produit.ts';

const maintenant = new Date('2026-11-10T10:00:00Z');
const il = (ms: number) => new Date(maintenant.getTime() - ms);
const ligne = (disponible: number | null, luLe = il(3_600_000), titreProduit = 'Produit fictif'): LigneStockProduit => ({ titreProduit, stock: { disponible, luLe } });
const nonReliee: LigneStockProduit = { titreProduit: 'Produit fictif', stock: null };

describe('etatStockProduit', () => {
  it('rupture : toutes les variantes reliées à zéro ou moins ; une variante non reliée ne compte pas', () => {
    assert.deepEqual(etatStockProduit([ligne(0), ligne(-2), nonReliee], maintenant), { etat: 'rupture', titre: 'Produit fictif' });
  });
  it('disponible : au moins une variante reliée au-dessus de zéro', () => {
    assert.deepEqual(etatStockProduit([ligne(0), ligne(1)], maintenant), { etat: 'disponible', titre: 'Produit fictif' });
  });
  it('inconnu : aucune variante reliée, disponible illisible, titre vide', () => {
    assert.equal(etatStockProduit([], maintenant).etat, 'inconnu');
    assert.equal(etatStockProduit([nonReliee], maintenant).etat, 'inconnu');
    assert.equal(etatStockProduit([ligne(0), ligne(null)], maintenant).etat, 'inconnu');
    assert.equal(etatStockProduit([ligne(0, il(1), '  ')], maintenant).etat, 'inconnu');
  });
  it('fraîcheur : 24 h pile lu, au-delà inconnu ; relevé daté après maintenant ou illisible : inconnu', () => {
    assert.equal(etatStockProduit([ligne(0, il(FRAICHEUR_STOCK_MS))], maintenant).etat, 'rupture');
    assert.equal(etatStockProduit([ligne(0, il(FRAICHEUR_STOCK_MS + 1))], maintenant).etat, 'inconnu');
    assert.equal(etatStockProduit([ligne(5), ligne(0, il(FRAICHEUR_STOCK_MS + 1))], maintenant).etat, 'inconnu');
    assert.equal(etatStockProduit([ligne(0, il(-1))], maintenant).etat, 'inconnu');
    assert.equal(etatStockProduit([ligne(0, new Date('x'))], maintenant).etat, 'inconnu');
  });
});

describe('produitUnique', () => {
  it('exactement un produit identifié, sinon rien', () => {
    assert.equal(produitUnique([42]), 42);
    assert.equal(produitUnique([]), null);
    assert.equal(produitUnique([42, 43]), null);
  });
});

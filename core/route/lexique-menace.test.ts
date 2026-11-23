// S0 du lot suites (2026-11-23) : `avocat*` ne lit plus l'ingrédient cosmétique ; toute autre écriture d'un avocat reste une menace (et un litige).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lire, litigeLu, vetosFaq } from './lexiques.ts';

const INGREDIENT = [
  "Votre huile d'avocat est-elle bio ?", 'Huile d’avocat en rupture ?', "J'adore la crème à l'avocat", 'le beurre d avocat sent fort',
  "un soin à base d'avocat", "extrait d'avocat et karité", 'shampooing avocat', 'les masques à l’avocat', "Votre baume à l'huile d'avocat est-il vegan ?", "De l'huile d'avocat",
];
const MENACES = [
  'Mon avocat vous contactera.', "J'ai contacté un avocat", "Je transmets au cabinet d'avocats", 'mes avocats sont prévenus', 'Mon avocate est au courant',
  'avocat saisi', "Je vais voir un avocat pour l'huile", "L'avocat de ma famille s'en occupe",
];

describe('menace : avocat borné par le contexte de l\'ingrédient', () => {
  it('l\'ingrédient cosmétique n\'est ni une menace ni un litige', () => {
    for (const t of INGREDIENT) {
      assert.equal(lire(t).menace, false, t);
      assert.equal(litigeLu(t), false, t);
      assert.ok(!vetosFaq(t).includes('paiement_ou_plainte'), t);
    }
  });
  it('toute autre écriture d\'un avocat reste une menace et un litige (rien d\'assoupli)', () => {
    for (const t of MENACES) {
      assert.equal(lire(t).menace, true, t);
      assert.equal(litigeLu(t), true, t);
    }
  });
  it('les autres menaces ne changent pas', () => {
    for (const t of ['Ceci est une mise en demeure', 'je vais faire opposition', "opposition bancaire lancée"]) assert.equal(lire(t).menace, true, t);
  });
});

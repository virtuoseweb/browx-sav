// FACTURE-1201 : extraction pure du n° de TVA. Données synthétiques (SIREN 123456789 : clé 32).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleFrancaiseValide, extraireTva, tvaCanonique } from './tva.ts';

const ok = (t: string) => {
  const r = extraireTva(t);
  assert.ok(r.ok, `attendu ok : ${t} -> ${JSON.stringify(r)}`);
  return r;
};
const ko = (t: string, motif: string) => assert.deepEqual(extraireTva(t), { ok: false, motif }, t);

describe('extraireTva', () => {
  it('FR valide, collée ou groupée, séparateurs variés, espaces insécables', () => {
    for (const t of ['Mon n° de TVA : FR32123456789', 'TVA fr 32 123 456 789 merci', 'TVA FR32.123.456.789', 'TVA FR32 123456789', 'tva FR-32-123456789.']) {
      const r = ok(t);
      assert.equal(r.valeur, 'FR32123456789');
      assert.equal(r.pays, 'FR');
    }
  });
  it('clé fausse, clé alphabétique ou SIREN trop court : refusés', () => {
    ko('TVA FR33123456789', 'invalide');
    ko('TVA FR3212345678', 'invalide');
    assert.equal(cleFrancaiseValide('32123456789'), true);
    assert.equal(cleFrancaiseValide('33123456789'), false);
    assert.equal(cleFrancaiseValide('AB123456789'), false);
  });
  it('autres pays de l\'Union : forme et longueur', () => {
    assert.equal(ok('VAT DE123456789').valeur, 'DE123456789');
    assert.equal(ok('VAT BE0123456789').pays, 'BE');
    assert.equal(ok('VAT NL123456789B01').valeur, 'NL123456789B01');
    assert.equal(ok('IVA IT12345678901').pays, 'IT');
    assert.equal(ok('VAT ATU12345678').pays, 'AT');
    assert.equal(ok('VAT ESB12345678').pays, 'ES');
    ko('VAT DE12345678', 'invalide'); // 8 chiffres : moins de 9
    ko('VAT BE2123456789', 'invalide'); // BE commence par 0 ou 1
    ko('VAT NL123456789X01', 'invalide');
  });
  it('un mot français ou un n° de commande ne fait jamais un candidat', () => {
    ko('Bonjour, de la facture de la commande #20073, merci de la refaire avec ma TVA', 'aucune');
    ko('TVA de 20073', 'aucune');
  });
  it('la même valeur deux fois est un candidat, deux valeurs distinctes non', () => {
    assert.equal(ok('TVA FR32123456789 soit FR 32 123 456 789').valeur, 'FR32123456789');
    ko('TVA FR32123456789 ou DE123456789', 'plusieurs');
    ko('TVA FR32123456789 ou FR33123456789', 'plusieurs');
  });
  it('un SIRET ou un SIREN seul : siret_seul ; avec une TVA : plusieurs', () => {
    ko('Mon SIRET 123 456 789 00012', 'siret_seul');
    ko('Mon SIREN 123456789', 'siret_seul');
    ko('TVA FR32123456789 et SIRET 12345678900012', 'plusieurs');
    ko('TVA FR32123456789 et SIREN 123 456 789', 'plusieurs');
  });
  it('le n° de commande et un téléphone restent dehors', () => {
    assert.equal(ok('Commande #20073, TVA FR32123456789, tel 06 12 34 56 78').valeur, 'FR32123456789');
    assert.equal(ok('TVA FR 32 123456789 20073').valeur, 'FR32123456789');
  });
  it('tvaCanonique replie casse, espaces, points et tirets', () => {
    assert.equal(tvaCanonique(' fr 32.123-456 789 '), 'FR32123456789');
  });
});

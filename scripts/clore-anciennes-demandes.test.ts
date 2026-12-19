// Options du script de clôture des anciennes demandes : essai par défaut, appliquer exige un auteur, jamais de date future.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lireOptions } from './clore-anciennes-demandes.ts';

const maintenant = new Date('2026-12-19T21:00:00Z');
describe('clore-anciennes-demandes : options', () => {
  it('par défaut : essai, jusqu\'à maintenant', () => {
    assert.deepEqual(lireOptions([], maintenant), { avant: maintenant, appliquer: false, auteur: undefined });
    assert.deepEqual(lireOptions(['--essai', '--avant', '2026-12-01'], maintenant), { avant: new Date('2026-12-01'), appliquer: false, auteur: undefined });
  });
  it('appliquer : auteur obligatoire, en adresse', () => {
    assert.equal(typeof lireOptions(['--appliquer'], maintenant), 'string');
    assert.equal(typeof lireOptions(['--appliquer', '--auteur', 'pas-une-adresse'], maintenant), 'string');
    assert.deepEqual(lireOptions(['--appliquer', '--auteur', 'Simon@Exemple.test'], maintenant), { avant: maintenant, appliquer: true, auteur: 'simon@exemple.test' });
  });
  it('refus : date future ou illisible, option inconnue, essai et appliquer ensemble', () => {
    for (const a of [['--avant', '2027-01-01'], ['--avant', 'demain'], ['--tout'], ['--essai', '--appliquer', '--auteur', 'a@b.c']]) {
      assert.equal(typeof lireOptions(a, maintenant), 'string', a.join(' '));
    }
  });
});

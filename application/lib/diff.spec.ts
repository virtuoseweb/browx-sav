import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { diffLignes, diffResume } from './diff.ts';

describe('diff ligne à ligne', () => {
  it('identiques : tout égal ; une ligne changée : retirée puis ajoutée, le reste égal', () => {
    assert.deepEqual(diffLignes('a\nb', 'a\nb').map((l) => l.sorte), ['egale', 'egale']);
    assert.deepEqual(diffLignes('a\nb\nc', 'a\nB\nc'), [
      { sorte: 'egale', texte: 'a' }, { sorte: 'retiree', texte: 'b' }, { sorte: 'ajoutee', texte: 'B' }, { sorte: 'egale', texte: 'c' },
    ]);
  });

  it('ajout et retrait en fin et en tête', () => {
    assert.deepEqual(diffLignes('a', 'a\nb').map((l) => `${l.sorte}:${l.texte}`), ['egale:a', 'ajoutee:b']);
    assert.deepEqual(diffLignes('x\na', 'a').map((l) => `${l.sorte}:${l.texte}`), ['retiree:x', 'egale:a']);
  });

  it('résumé : changements avec une ligne de contexte, coupures pour le reste', () => {
    const r = diffResume(diffLignes('1\n2\n3\n4\n5\n6', '1\n2\n3\n4\nCINQ\n6'));
    assert.deepEqual(r.map((l) => l.sorte === 'coupure' ? '…' : `${l.sorte}:${l.texte}`), ['…', 'egale:4', 'retiree:5', 'ajoutee:CINQ', 'egale:6']);
  });
});

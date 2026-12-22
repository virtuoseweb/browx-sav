import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LIGNE_MANUEL, LIGNE_TEST } from '../../connectors/gmail-brouillons.ts';
import { brouillonDeLEquipe } from './brouillon-gmail.ts';

const m = (date: number, brouillon: boolean, texte = 'Bonjour') => ({ id: `m${date}`, date, de: 'X', adresse: 'x@example.test', objet: '', texte, brouillon, piecesJointes: false });
const lus = (...fils: ReturnType<typeof m>[][]) => ({ fils: fils.map((messages, i) => ({ id: `f${i}`, messages })) });

describe('avertissement du brouillon Gmail (BROUILLON-PREVENIR-1222)', () => {
  it('le brouillon plus récent que le dernier message est montré, même sur une autre conversation', () => {
    assert.equal(brouillonDeLEquipe(lus([m(1, false)], [m(5, true, 'En cours')]))?.texte, 'En cours');
  });
  it('un brouillon plus ancien qu’un message reçu ou envoyé depuis, ou aucun : rien', () => {
    assert.equal(brouillonDeLEquipe(lus([m(1, false), m(2, true), m(3, false)])), null);
    assert.equal(brouillonDeLEquipe(lus([m(1, false)])), null);
    assert.equal(brouillonDeLEquipe(lus()), null);
  });
  it('nos brouillons (essai, réponse en attente de départ) ne sont jamais montrés', () => {
    assert.equal(brouillonDeLEquipe(lus([m(1, false), m(2, true, `${LIGNE_TEST}\nx`), m(3, true, `${LIGNE_MANUEL}\nx`)])), null);
  });
});

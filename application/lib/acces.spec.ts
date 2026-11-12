// Tests de l'accès (node --test, lancés par `npm test` dans application/ ; le suffixe .spec.ts les tient hors du `node --test` racine).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { accesDevActif, adressesAutorisees, estAutorisee } from './acces.ts';

describe('liste blanche', () => {
  it('ignore la casse et les espaces', () => {
    const liste = adressesAutorisees(' Simon@Example.test , equipe@example.test');
    assert.equal(estAutorisee('simon@example.test', liste), true);
    assert.equal(estAutorisee('  SIMON@EXAMPLE.TEST ', liste), true);
    assert.equal(estAutorisee('Equipe@Example.Test', liste), true);
  });

  it('refuse une adresse hors liste', () => {
    assert.equal(estAutorisee('autre@example.test', adressesAutorisees('simon@example.test')), false);
  });

  it('liste vide ou absente : personne', () => {
    for (const valeur of [undefined, '', '  ', ',', ' , ,']) {
      const liste = adressesAutorisees(valeur);
      assert.equal(liste.size, 0);
      assert.equal(estAutorisee('simon@example.test', liste), false);
    }
  });

  it('adresse vide ou absente : refusée, même avec une entrée vide dans la liste', () => {
    const liste = adressesAutorisees('simon@example.test,,');
    for (const adresse of [undefined, null, '', '   ']) assert.equal(estAutorisee(adresse, liste), false);
  });
});

describe('accès de développement', () => {
  it('actif hors production avec ACCES_DEV=oui', () => {
    assert.equal(accesDevActif({ NODE_ENV: 'development', ACCES_DEV: 'oui' }), true);
    assert.equal(accesDevActif({ ACCES_DEV: 'oui' }), true);
  });

  it('refusé en production, même avec ACCES_DEV=oui', () => {
    assert.equal(accesDevActif({ NODE_ENV: 'production', ACCES_DEV: 'oui' }), false);
  });

  it('refusé sans la variable ou avec une autre valeur', () => {
    for (const ACCES_DEV of [undefined, '', 'non', 'OUI', '1', 'true']) assert.equal(accesDevActif({ NODE_ENV: 'development', ACCES_DEV }), false);
  });
});

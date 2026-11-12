// Tests des paramètres d'URL (node --test, lancés par `npm test` dans application/).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chaineFile, filtresDe, lireId, lireParametresFile } from './filtres.ts';

describe('paramètres de la file', () => {
  it('valeurs des listes fermées : lues', () => {
    const p = lireParametresFile({ periode: '30j', flux: 'flux_4', route: 'modele_brow_x', exception: 'oui', urgente: 'oui', avant: '120' });
    assert.deepEqual(p, { periode: '30j', flux: 'flux_4', route: 'modele_brow_x', exception: true, urgente: true, motif: null, regle: null, routeur: false, avant: 120 });
    assert.equal(chaineFile(p, 99), 'periode=30j&flux=flux_4&route=modele_brow_x&exception=oui&urgente=oui&avant=99');
  });

  it('toute autre valeur est ignorée et ne revient jamais dans un lien (aucune adresse, aucun texte)', () => {
    const p = lireParametresFile({ periode: 'cliente@example.test', flux: 'flux_9', route: 'DROP', exception: 'true', urgente: '1', avant: '-3', q: 'cliente@example.test' });
    assert.deepEqual(p, { periode: '7j', flux: null, route: null, exception: false, urgente: false, motif: null, regle: null, routeur: false, avant: null });
    assert.equal(chaineFile(p), 'periode=7j');
    assert.equal(lireParametresFile({}, 'jour').periode, 'jour');
  });

  it('valeur répétée : la première seulement', () => {
    assert.equal(lireParametresFile({ flux: ['flux_1', 'flux_2'] }).flux, 'flux_1');
  });

  it('période → début de la fenêtre', () => {
    const maintenant = new Date('2026-11-12T10:00:00Z');
    assert.deepEqual(filtresDe(lireParametresFile({ periode: 'tout' }), maintenant).depuis, null);
    assert.deepEqual(filtresDe(lireParametresFile({}), maintenant).depuis, new Date('2026-11-05T10:00:00Z'));
  });
});

describe('motif et règle du canvas', () => {
  it('motif et règle du graphe : lus, et l\'aller-retour par l\'URL garde espaces, §, virgules, parenthèses et apostrophes', () => {
    const regle = '§4 point 7 (divergence_ab), §5.3 T9';
    const p = lireParametresFile({ motif: 't9_precision', regle });
    assert.equal(p.motif, 't9_precision');
    assert.equal(p.regle, regle);
    const relu = lireParametresFile(Object.fromEntries(new URLSearchParams(chaineFile(p))));
    assert.deepEqual(relu, p);
    const apostrophe = "spec silencieuse : le défaut sûr est l'humain";
    assert.equal(lireParametresFile(Object.fromEntries(new URLSearchParams(chaineFile(lireParametresFile({ regle: apostrophe }))))).regle, apostrophe);
    assert.deepEqual(filtresDe(p, new Date('2026-11-12T10:00:00Z')).motif, 't9_precision');
  });

  it('origine=routeur : lue, recopiée, passée au filtre ; toute autre valeur ignorée', () => {
    const p = lireParametresFile({ motif: 'menace', origine: 'routeur' });
    assert.equal(p.routeur, true);
    assert.equal(chaineFile(p), 'periode=7j&motif=menace&origine=routeur');
    assert.equal(filtresDe(p, new Date('2026-11-12T10:00:00Z')).routeur, true);
    assert.equal(lireParametresFile({ origine: 'executeur' }).routeur, false);
  });

  it('hors du graphe : ignorés, jamais recopiés dans un lien', () => {
    const p = lireParametresFile({ motif: 'cliente@example.test', regle: 'R0' });
    assert.equal(p.motif, null);
    assert.equal(p.regle, null);
    assert.equal(chaineFile(p), 'periode=7j');
  });
});

describe('ids', () => {
  it('id : entier positif dans les entiers de Postgres', () => {
    assert.equal(lireId('42'), 42);
    for (const v of [undefined, '', '0', '-1', '1.5', '1e3', '042', '2147483648', '99999999999', 'abc']) assert.equal(lireId(v), null, String(v));
    assert.equal(lireId('2147483647'), 2_147_483_647);
  });
});

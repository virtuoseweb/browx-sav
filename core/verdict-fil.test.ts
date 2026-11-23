// Verdict d'un fil entier (lot R2) et tirage de l'échantillon de contrôle : rupture à la première étape non verte, chaîne divergente après elle, jamais rouge
// par défaut ; contrôle stable quand des fils s'ajoutent, environ 20 %. Données fictives.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import type { EtapeComparee, StatutEtape } from './comparateur-etape.ts';
import { dansControle, PART_CONTROLE, verdictFil, VERDICTS_FIL } from './verdict-fil.ts';
import { ETAPES_MAX, VERDICTS_FIL_BASE } from '../store/schema-mesure.ts';
import { RANG_MAX } from '../store/schema-simulations.ts';

const e = (rang: number, statut: StatutEtape, cause: EtapeComparee['cause'] = statut === 'vert' ? null : 'modele_different'): EtapeComparee & { rang: number } => ({
  rang, statut, cause, memeFinalite: null, memesActions: null, resolutionCorrecte: null, actionsService: [], actionsEquipe: [], source: 'code', rougeMasque: false, masques: [],
});

describe('verdict d\'un fil entier', () => {
  it('listes égales à leurs copies du schéma ; étapes au plus RANG_MAX', () => {
    assert.deepEqual([...VERDICTS_FIL], [...VERDICTS_FIL_BASE]);
    assert.equal(ETAPES_MAX, RANG_MAX);
  });
  it('aucune étape : non joué ; toutes vertes : vert sans rupture', () => {
    assert.deepEqual(verdictFil([]), { verdict: 'non_joue', etapeRupture: null, cause: null, etapes: [] });
    const v = verdictFil([e(2, 'vert'), e(1, 'vert')]);
    assert.deepEqual([v.verdict, v.etapeRupture, v.etapes.map((x) => x.rang), v.etapes.some((x) => x.chaineDivergente)], ['vert', null, [1, 2], false]);
  });
  it('rupture à la première étape non verte (dans l\'ordre des rangs), cause de l\'étape, étapes suivantes en chaîne divergente', () => {
    const v = verdictFil([e(3, 'rouge', 'action_manquante'), e(1, 'vert'), e(2, 'ecart', 'chemin_different')]);
    assert.deepEqual([v.verdict, v.etapeRupture, v.cause], ['ecart', 2, 'chemin_different'], 'le rouge de l\'étape 3 est indicatif');
    assert.deepEqual(v.etapes.map((x) => x.chaineDivergente), [false, false, true]);
  });
  it('jamais rouge par défaut : bloqué, mis de côté, non mesurable, panne passent avant un rouge plus loin', () => {
    for (const s of ['bloque', 'mis_de_cote', 'non_mesurable', 'panne'] as const) {
      assert.equal(verdictFil([e(1, s, null), e(2, 'rouge')]).verdict, s);
    }
    assert.equal(verdictFil([e(1, 'rouge', 'silence'), e(2, 'vert')]).verdict, 'rouge');
  });
  it('étape non jugée : non joué en tête, non mesurable ensuite (cause etape_non_jugee), jamais rouge', () => {
    assert.deepEqual([verdictFil([e(1, 'non_joue', null)]).verdict, verdictFil([e(1, 'non_joue', null)]).etapeRupture], ['non_joue', 1]);
    const v = verdictFil([e(1, 'vert'), e(2, 'non_joue', null), e(3, 'rouge')]);
    assert.deepEqual([v.verdict, v.etapeRupture, v.cause], ['non_mesurable', 2, 'etape_non_jugee']);
  });
});

describe('échantillon de contrôle', () => {
  before(() => { process.env.SAV_CLE_HACHAGE ??= 'cle-de-test-fictive-pour-le-controle-0123456789'; });
  it('stable : un fil garde son tirage quels que soient les fils ajoutés ; environ 20 % sur 2 000 fils fictifs', () => {
    const fils = Array.from({ length: 2000 }, (_, i) => `fil-fictif-${i.toString(16)}`);
    const avant = fils.slice(0, 500).map((f) => dansControle(f));
    const n = fils.filter((f) => dansControle(f)).length;
    assert.deepEqual(fils.slice(0, 500).map((f) => dansControle(f)), avant);
    assert.ok(n > 2000 * PART_CONTROLE * 0.8 && n < 2000 * PART_CONTROLE * 1.2, `${n} sur 2000`);
    assert.equal(fils.filter((f) => dansControle(f, 0)).length, 0);
    assert.equal(fils.filter((f) => dansControle(f, 1)).length, 2000);
  });
  it('à clé : une autre clé donne un autre tirage (un sha256 nu se retrouverait)', () => {
    const fils = Array.from({ length: 300 }, (_, i) => `fil-${i}`);
    const a = fils.map((f) => dansControle(f));
    const cle = process.env.SAV_CLE_HACHAGE;
    process.env.SAV_CLE_HACHAGE = 'une-autre-cle-de-test-fictive-0123456789abcdef';
    try {
      assert.notDeepEqual(fils.map((f) => dansControle(f)), a);
    } finally {
      process.env.SAV_CLE_HACHAGE = cle;
    }
  });
});

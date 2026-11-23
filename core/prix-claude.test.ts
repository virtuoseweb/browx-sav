// Tarifs de la clé API Claude (core/prix-claude.ts) : valeurs de la page officielle relue le 2026-11-15, coût à quatre compteurs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MODELE_A, MODELE_B } from './classifieurs.ts';
import { MODELE_ENQUETE } from './enquete.ts';
import { PRICES, PRIX_RECHERCHE_WEB_USD, VERSION_TARIF, coutUsd, modeleConnu } from './prix-claude.ts';
import { PRICES as PRICES_EVAL, costUsd, journaliserEvaluation } from '../eval/classify-run.ts';

const U = { inputTokens: 1_000_000, cacheCreationTokens: 1_000_000, cacheReadTokens: 1_000_000, outputTokens: 1_000_000 };

describe('prix Claude', () => {
  it('tarifs par million de jetons : Haiku 5.5 et Sonnet 5.5 (page officielle du 2026-11-15)', () => {
    assert.deepEqual(PRICES['claude-haiku-5-5'], { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 });
    assert.deepEqual(PRICES['claude-sonnet-5-5'], { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 });
    // Voie C (2026-11-23) : le juge du second avis, Opus 5.5 (lecture de cache 0,05 fois l'entrée).
    assert.deepEqual(PRICES['claude-opus-5-5'], { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 });
    assert.deepEqual(Object.keys(PRICES).sort(), ['claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5']);
    assert.equal(VERSION_TARIF, '2026-11-19');
    assert.equal(PRIX_RECHERCHE_WEB_USD, 0.01); // 10 $ par 1 000 recherches (page officielle de l'outil web_search, relue le 2026-11-19)
  });

  it('le coût compte chacun des quatre compteurs à son prix', () => {
    assert.ok(Math.abs(coutUsd('claude-haiku-5-5', U) - (0.1 + 0.125 + 0.01 + 0.5)) < 1e-12);
    assert.ok(Math.abs(coutUsd('claude-sonnet-5-5', U) - (2 + 2.5 + 0.1 + 10)) < 1e-12);
    for (const k of Object.keys(U) as (keyof typeof U)[]) {
      const seul = { inputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, outputTokens: 0, [k]: 1_000_000 };
      assert.ok(coutUsd('claude-sonnet-5-5', seul) > 0, k);
    }
    assert.equal(coutUsd('claude-haiku-5-5', { inputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, outputTokens: 0 }), 0);
  });

  it('modèle sans prix : lève ; les noms hérités de Object ne sont pas des modèles', () => {
    assert.throws(() => coutUsd('claude-fable-5-2', U), /sans prix connu/);
    for (const m of ['__proto__', 'constructor', 'toString', '']) {
      assert.equal(modeleConnu(m), false, m);
      assert.throws(() => coutUsd(m, U), m);
    }
  });

  it('eval/classify-run.ts réimporte les mêmes tarifs (un seul endroit) ; les modèles du service ont un prix', () => {
    assert.equal(PRICES_EVAL, PRICES);
    assert.equal(costUsd('claude-sonnet-5-5', { ...U }), coutUsd('claude-sonnet-5-5', U));
    for (const m of [MODELE_A, MODELE_B, MODELE_ENQUETE]) assert.ok(modeleConnu(m), m);
  });

  it('classify-run : sans DATABASE_URL rien n\'est ouvert ni écrit (il imprime comme avant) ; avec, une ligne `evaluation` ; un échec ne lève pas', async () => {
    const usage = { inputTokens: 1000, outputTokens: 100, cacheCreationTokens: 0, cacheReadTokens: 5000 };
    let ouvertures = 0;
    const lignes: Record<string, unknown>[] = [];
    let ferme = 0;
    const faux = (insert: () => unknown) => () => { ouvertures++; return { db: { insert } as never, fermer: async () => { ferme++; } }; };
    const ecrit = () => ({ values: async (v: Record<string, unknown>) => { lignes.push(v); } });
    assert.equal(await journaliserEvaluation(undefined, 'claude-haiku-5-5', usage, faux(ecrit)), 'non_demande');
    assert.equal(await journaliserEvaluation('', 'claude-haiku-5-5', usage, faux(ecrit)), 'non_demande');
    assert.equal(ouvertures, 0);
    assert.equal(await journaliserEvaluation('postgres://x@localhost/b', 'claude-haiku-5-5', usage, faux(ecrit)), 'journalise');
    assert.equal(lignes.length, 1);
    assert.deepEqual([lignes[0]!.usage, lignes[0]!.modele, lignes[0]!.jetonsEntree, lignes[0]!.jetonsCacheLecture, lignes[0]!.jetonsSortie, lignes[0]!.versionTarif], ['evaluation', 'claude-haiku-5-5', 1000, 5000, 100, VERSION_TARIF]);
    assert.equal(lignes[0]!.coutUsd, coutUsd('claude-haiku-5-5', usage).toFixed(6));
    assert.equal(ferme, 1, 'la base est fermée');
    const casse = faux(() => { throw new Error('refus'); });
    assert.equal(await journaliserEvaluation('postgres://x@localhost/b', 'claude-haiku-5-5', usage, casse), 'echec');
    assert.equal(await journaliserEvaluation('postgres://x@localhost/b', 'claude-haiku-5-5', usage, () => { throw new Error('connexion'); }), 'echec');
  });
});

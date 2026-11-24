// Cadence des lectures Gmail du jugement (scripts/rapport-rejeu-fil.ts cadencer) : horloge et attente doublées, aucun réseau.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PAUSE_LECTURE_FIL_MS, cadencer } from './rapport-rejeu-fil.ts';

describe('cadence des lectures du jugement', () => {
  const monter = (duree: number) => {
    let t = 1_000; const debuts: number[] = []; const attentes: number[] = []; let enCours = 0; let simultanes = 0;
    const lire = cadencer(async (id: string) => {
      debuts.push(t); enCours++; simultanes = Math.max(simultanes, enCours);
      await Promise.resolve(); t += duree; enCours--;
      if (id === 'casse') throw new Error('refus');
      return id.toUpperCase();
    }, 1500, async (ms) => { attentes.push(ms); t += ms; }, () => t);
    return { lire, debuts, attentes, simultanes: () => simultanes };
  };
  it('jamais deux débuts à moins de la pause, jamais deux lectures à la fois, résultats dans l\'ordre des appels', async () => {
    const m = monter(100);
    assert.deepEqual(await Promise.all(['a', 'b', 'c'].map(m.lire)), ['A', 'B', 'C']);
    assert.deepEqual(m.debuts, [1_000, 2_500, 4_000]);
    assert.deepEqual(m.attentes, [1_400, 1_400]);
    assert.equal(m.simultanes(), 1);
  });
  it('une lecture plus longue que la pause n\'ajoute aucune attente', async () => {
    const m = monter(2_000);
    await Promise.all(['a', 'b'].map(m.lire));
    assert.deepEqual([m.debuts, m.attentes], [[1_000, 3_000], []]);
  });
  it('un échec est rendu à son appelant et ne bloque pas les lectures suivantes', async () => {
    const m = monter(100);
    const [a, b] = await Promise.allSettled([m.lire('casse'), m.lire('b')]);
    assert.equal(a.status, 'rejected');
    assert.deepEqual(b, { status: 'fulfilled', value: 'B' });
  });
  it('la pause du jugement est celle qui a été sondée', () => assert.equal(PAUSE_LECTURE_FIL_MS, 1500));
});

// RENVOI-PROPOSE-1219 : commande seule de l'expéditrice d'avant son message, posée en rejeu pour la préparation simulée d'un renvoi (core/preparation.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commandeSeuleAvant } from './passage.ts';

describe('commandeSeuleAvant (rejeu)', () => {
  const c = (n: string, creeeLe: string) => ({ numero: n, creeeLe }) as Parameters<typeof commandeSeuleAvant>[0][number];
  it('la seule commande créée avant le message ; celle créée après (renvoi de l\'équipe) ne compte pas ; deux avant : aucune', () => {
    assert.equal(commandeSeuleAvant([c('#1', '2026-11-01T10:00:00Z'), c('#2', '2026-11-12T10:00:00Z')], '2026-11-10T09:00:00Z')?.numero, '#1');
    assert.equal(commandeSeuleAvant([c('#1', '2026-11-01T10:00:00Z'), c('#3', '2026-11-05T10:00:00Z')], '2026-11-10T09:00:00Z'), null);
    assert.equal(commandeSeuleAvant([c('#1', '2026-11-01T10:00:00Z')], null), null);
  });
});

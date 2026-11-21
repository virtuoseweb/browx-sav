// Lot B (h12/auto-futurlog.md §5) : table des cas de suiteDuSuivi. Mutants à tuer : `>=` au lieu de `>` sur etatDepuis, t2Envoye ignoré (défaut 5),
// mailALire ignoré (défaut 10), gel ignoré.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { suiteDuSuivi } from './suivi-reclamation.ts';

const TICKET = new Date('2030-11-04T08:00:00Z');
const APRES = new Date('2030-11-06T08:00:00Z');
const base = { etat: 90, etatDepuis: APRES, ticketCreeLe: TICKET, t2Envoye: true, mailALire: false, gelee: false, position: 'lever' as const };

describe('suiteDuSuivi : colis livré pendant une réclamation', () => {
  it('livré après le ticket, T2 parti, rien à lire : lever en position lever, exception en position equipe', () => {
    assert.equal(suiteDuSuivi(base), 'lever');
    assert.equal(suiteDuSuivi({ ...base, position: 'equipe' }), 'exception');
  });
  it('conversation reprise par l\'équipe (gelée) : exception, jamais une levée', () => {
    assert.equal(suiteDuSuivi({ ...base, gelee: true }), 'exception');
    assert.equal(suiteDuSuivi({ ...base, gelee: true, position: 'equipe' }), 'exception');
  });
  it('rien : état autre que 90 (40, 50, 55, 60, 91)', () => {
    for (const etat of [40, 50, 55, 60, 91]) assert.equal(suiteDuSuivi({ ...base, etat }), 'rien', String(etat));
  });
  it('rien : livré avant le ticket, ou à l\'instant même du ticket (comparaison stricte)', () => {
    assert.equal(suiteDuSuivi({ ...base, etatDepuis: new Date(TICKET.getTime() - 1) }), 'rien');
    assert.equal(suiteDuSuivi({ ...base, etatDepuis: new Date(TICKET.getTime()) }), 'rien');
    assert.equal(suiteDuSuivi({ ...base, etatDepuis: new Date(TICKET.getTime() + 1) }), 'lever');
  });
  it('rien : T2 pas parti (défaut 5), ou une réponse de Futurlog à lire (défaut 10), dans les deux positions', () => {
    for (const position of ['lever', 'equipe'] as const) {
      assert.equal(suiteDuSuivi({ ...base, position, t2Envoye: false }), 'rien', position);
      assert.equal(suiteDuSuivi({ ...base, position, mailALire: true }), 'rien', position);
    }
  });
});

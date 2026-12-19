// Tri et filtres des notifications (urgentes d'abord, catégories) et date de « Clore jusqu'au » (2026-12-19).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CLASSEMENT, filtrerNotifications, trierNotifications } from './notifications.ts';
import type { TypeNotification } from './notifications.ts';
import { finDuJourParis } from './clore-anciennes.ts';

const n = (type: TypeNotification, jour: number) => ({ type, le: new Date(Date.UTC(2026, 11, jour)) });

describe('notifications : urgence et catégorie', () => {
  it('urgentes d\'abord, puis à traiter, puis pour info ; à urgence égale la plus ancienne', () => {
    const l = trierNotifications([n('regler_attente', 1), n('technique', 2), n('rappel_a_vous', 3), n('cliente_reecrit', 10), n('urgente', 5)]);
    assert.deepEqual(l.map((x) => x.type), ['urgente', 'cliente_reecrit', 'rappel_a_vous', 'regler_attente', 'technique']);
  });
  it('filtres par urgence et par catégorie', () => {
    const l = [n('regler_attente', 1), n('technique', 2), n('rappel_a_vous', 3), n('urgente', 5)];
    assert.deepEqual(filtrerNotifications(l, { urgence: 'urgent' }).map((x) => x.type), ['urgente']);
    assert.deepEqual(filtrerNotifications(l, { categorie: 'technique' }).map((x) => x.type), ['technique']);
    assert.deepEqual(filtrerNotifications(l, { urgence: 'info', categorie: 'a_clore' }).map((x) => x.type), ['regler_attente']);
    assert.equal(filtrerNotifications(l, {}).length, 4);
  });
  it('les alertes techniques ont leur catégorie à part (montrée à l\'administration seule)', () => {
    assert.equal(CLASSEMENT.technique.categorie, 'technique');
    for (const [t, c] of Object.entries(CLASSEMENT)) if (t !== 'technique') assert.notEqual(c.categorie, 'technique');
  });
});

describe('clore jusqu\'au : fin du jour à Paris', () => {
  const maintenant = new Date('2026-12-19T21:00:00Z');
  it('un jour passé : minuit à Paris le lendemain (heure d\'hiver)', () => {
    assert.equal(finDuJourParis('2026-12-17', maintenant)?.toISOString(), '2026-12-17T23:00:00.000Z');
  });
  it('heure d\'été', () => {
    assert.equal(finDuJourParis('2026-07-01', maintenant)?.toISOString(), '2026-07-01T22:00:00.000Z');
  });
  it('aujourd\'hui : maintenant ; demain, date fausse ou illisible : null', () => {
    assert.equal(finDuJourParis('2026-12-19', maintenant)?.toISOString(), maintenant.toISOString());
    assert.equal(finDuJourParis('2026-12-21', maintenant), null);
    assert.equal(finDuJourParis('2026-02-30', maintenant), null);
    assert.equal(finDuJourParis('hier', maintenant), null);
  });
});

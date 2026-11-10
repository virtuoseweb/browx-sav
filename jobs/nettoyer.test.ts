import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { nettoyer, verifier } from './nettoyer.ts';
import type { DepotNettoyage } from './nettoyer.ts';
import { ErreurGmail } from '../connectors/gmail.ts';

// Faux dépôt et faux Gmail : aucune base ni réseau.
function faux(lignes: { id: number; brouillonGmailId: string }[], sansResultat = 0) {
  const marques: [number, string | null][] = [];
  const depot: DepotNettoyage = {
    aSupprimer: async () => lignes.filter((l) => !marques.some(([id]) => id === l.id)),
    marquer: async (id, detail) => {
      marques.push([id, detail]);
    },
    sansResultat: async () => sansResultat,
  };
  return { depot, marques };
}

describe('nettoyage des brouillons de test', () => {
  it('supprime chaque brouillon enregistré, marque supprimé ; déjà absent : marqué aussi', async () => {
    const f = faux([{ id: 1, brouillonGmailId: 'd1' }, { id: 2, brouillonGmailId: 'd2' }]);
    const appels: string[] = [];
    const b = await nettoyer(f.depot, async (id) => {
      appels.push(id);
      return id === 'd1' ? 'supprime' : 'absent';
    }, () => {});
    assert.deepEqual(appels, ['d1', 'd2']);
    assert.deepEqual(f.marques, [[1, null], [2, 'deja_absent']]);
    assert.deepEqual(b, { supprimes: 1, dejaAbsents: 1, refuses: 0, echecs: 0, restants: 0, sansResultat: 0 });
  });

  it('brouillon qui n\'est pas à nous : refusé, ligne gardée ; panne : comptée, ligne gardée', async () => {
    const f = faux([{ id: 1, brouillonGmailId: 'd1' }, { id: 2, brouillonGmailId: 'd2' }], 1);
    const b = await nettoyer(f.depot, async (id) => {
      throw id === 'd1' ? new ErreurGmail(0, 'x', 'brouillon_etranger') : new ErreurGmail(500, 'x', 'backendError');
    }, () => {});
    assert.deepEqual(f.marques, []);
    assert.deepEqual(b, { supprimes: 0, dejaAbsents: 0, refuses: 1, echecs: 1, restants: 2, sansResultat: 1 });
  });

  it('accès refusé (401, 403) : arrêt', async () => {
    const f = faux([{ id: 1, brouillonGmailId: 'd1' }]);
    await assert.rejects(nettoyer(f.depot, async () => {
      throw new ErreurGmail(401, 'x', 'unauthorized');
    }, () => {}), (e: ErreurGmail) => e.statut === 401);
  });

  it('--verifier : lignes restantes, dont encore présentes dans Gmail, et créations sans résultat connu', async () => {
    const f = faux([{ id: 1, brouillonGmailId: 'd1' }, { id: 2, brouillonGmailId: 'd2' }], 3);
    assert.deepEqual(await verifier(f.depot, async (id) => id === 'd1'), { restants: 2, encoreDansGmail: 1, sansResultat: 3 });
    assert.deepEqual(f.marques, []);
  });
});

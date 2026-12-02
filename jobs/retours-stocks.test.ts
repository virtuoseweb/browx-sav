// Relevé des retours et des stocks (STOCKS-RETOURS-1202) sans base : il ne lève jamais, ses deux moitiés sont indépendantes, une réponse de stocks vide
// ne remplace rien, la fenêtre des retours est de 90 jours. Le chemin réel (main, base, faux fetch) : jobs/parcours/retours-stocks.test.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ErreurAuthFuturlog, ErreurFuturlog } from '../connectors/futurlog.ts';
import type { RetourFuturlog } from '../connectors/futurlog.ts';
import type { StockFuturlog } from '../connectors/futurlog-stocks.ts';
import { releverRetoursEtStocks } from './retours-stocks.ts';
import type { DepotLogistique, LecteursLogistique } from './retours-stocks.ts';

const T = new Date('2026-12-02T10:05:00Z');
const R: RetourFuturlog = { commande: '#15400', etat: 'Retour annoncé', codeEtat: 200, annonceLe: new Date('2026-11-30T09:00:00Z'), revenuLe: null, transporteur: 'X', numeroSuivi: null, lignes: [] };
const S: StockFuturlog = { code: 'LL1', codeBarre: null, disponible: 0, reserve: 0, lots: [] };
const muet = (): void => {};

function depot(o: { retours?: () => never } = {}) {
  const ecrits: string[] = [];
  const d: DepotLogistique = {
    async garderRetours(r) {
      o.retours?.();
      ecrits.push(`retours:${r.length}`);
      return r.length;
    },
    async remplacerStocks(s) {
      ecrits.push(`stocks:${s.length}`);
      return s.length > 0;
    },
  };
  return { d, ecrits };
}

describe('relevé des retours et des stocks', () => {
  it('lecture réussie : comptes lus, retours lus depuis 90 jours', async () => {
    const depuis: Date[] = [];
    const lecteurs: LecteursLogistique = { lireRetours: async (x) => (depuis.push(x), [R, R]), lireStocks: async () => [S] };
    const { d, ecrits } = depot();
    assert.deepEqual(await releverRetoursEtStocks(d, lecteurs, T, muet), { retours_futurlog_lus: 2, stocks_futurlog_lus: 1 });
    assert.deepEqual(ecrits, ['retours:2', 'stocks:1']);
    assert.equal(depuis[0]!.toISOString(), '2026-09-03T10:05:00.000Z');
  });

  it('une panne de lecture ne lève jamais, refus d\'accès compris ; l\'autre moitié est relevée', async () => {
    const lignes: string[] = [];
    const lecteurs: LecteursLogistique = {
      lireRetours: async () => { throw new ErreurFuturlog(500, 'x', 'HTTP_500'); },
      lireStocks: async () => { throw new ErreurAuthFuturlog(200, 'x', 'E_UNKNOWN_USER_OR_KEY'); },
    };
    const { d, ecrits } = depot();
    assert.deepEqual(await releverRetoursEtStocks(d, lecteurs, T, (l) => lignes.push(l)), { retours_futurlog_echec_HTTP_500: 1, stocks_futurlog_echec_E_UNKNOWN_USER_OR_KEY: 1 });
    assert.deepEqual(ecrits, []);
    assert.equal(lignes.length, 2);
    const autre: LecteursLogistique = { lireRetours: async () => { throw new TypeError('imprévu'); }, lireStocks: async () => [S] };
    assert.deepEqual(await releverRetoursEtStocks(depot().d, autre, T, muet), { retours_futurlog_echec_interne: 1, stocks_futurlog_lus: 1 });
  });

  it('écriture en base refusée : compte `base`, jamais levée', async () => {
    const lecteurs: LecteursLogistique = { lireRetours: async () => [R], lireStocks: async () => [S] };
    const { d } = depot({ retours: () => { throw new Error('contrainte'); } });
    assert.deepEqual(await releverRetoursEtStocks(d, lecteurs, T, muet), { retours_futurlog_echec_base: 1, stocks_futurlog_lus: 1 });
  });

  it('stocks vides : rien n\'est remplacé, compte `stocks_futurlog_vides` ; sans lecteurs : un compte, aucun appel', async () => {
    const lecteurs: LecteursLogistique = { lireRetours: async () => [], lireStocks: async () => [] };
    assert.deepEqual(await releverRetoursEtStocks(depot().d, lecteurs, T, muet), { retours_futurlog_lus: 0, stocks_futurlog_vides: 1 });
    assert.deepEqual(await releverRetoursEtStocks(depot().d, null, T, muet), { retours_stocks_sans_configuration: 1 });
  });
});

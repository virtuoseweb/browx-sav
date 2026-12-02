// Relevé des variantes Shopify dans le relevé du passage (NOMS-PRODUITS-SKU-1202), sans base : troisième moitié indépendante, coupée par le réglage AVANT tout appel,
// jamais d'écriture sur une lecture incomplète ou vide, une panne ne lève jamais. Chemin réel (base) : store/variantes-shopify.test.ts. Données fictives.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ErreurAuthShopify } from '../connectors/shopify.ts';
import type { LectureVariantes, VarianteShopify } from '../connectors/shopify-variantes.ts';
import { releverRetoursEtStocks } from './retours-stocks.ts';
import type { DepotLogistique, LecteursLogistique } from './retours-stocks.ts';

const T = new Date('2026-12-02T10:05:00Z');
const muet = (): void => {};
const V: VarianteShopify = { varianteId: 1, sku: 'LL1', titreVariante: null, produitId: 101, titreProduit: 'Produit fictif', statut: 'ACTIVE' };
const complete = (variantes: VarianteShopify[] = [V]): LectureVariantes => ({ variantes, complet: true, pages: 1, coutDemande: 502 });

function montage(o: { actives?: boolean | Error; bilan?: { gardees: number; doublons: number; sansSku: number } | null; ecriture?: Error; lecture?: () => Promise<LectureVariantes> } = {}) {
  const appels: string[] = [];
  const d: DepotLogistique = {
    async garderRetours() { return 0; },
    async remplacerStocks() { return true; },
    variantes: {
      async actives() { appels.push('actives'); if (o.actives instanceof Error) throw o.actives; return o.actives ?? true; },
      async remplacer(v) { appels.push(`remplacer:${v.length}`); if (o.ecriture) throw o.ecriture; return o.bilan === undefined ? { gardees: v.length, doublons: 0, sansSku: 0 } : o.bilan; },
    },
  };
  const l: LecteursLogistique = { lireRetours: async () => [], lireStocks: async () => [], lireVariantes: o.lecture ?? (async () => { appels.push('lire'); return complete(); }) };
  return { d, l, appels };
}
// Seuls les comptes des variantes : les deux autres moitiés sont jugées par jobs/retours-stocks.test.ts.
const variantes = (c: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(c).filter(([k]) => k.startsWith('variantes_')));

describe('relevé des variantes Shopify', () => {
  it('réglage ouvert, lecture complète : relevé remplacé ; doublons et sans SKU comptés seulement s\'il y en a', async () => {
    const m = montage();
    assert.deepEqual(variantes(await releverRetoursEtStocks(m.d, m.l, T, muet)), { variantes_shopify_lues: 1 });
    assert.deepEqual(m.appels, ['actives', 'lire', 'remplacer:1']);
    const n = montage({ bilan: { gardees: 3, doublons: 2, sansSku: 5 } });
    assert.deepEqual(variantes(await releverRetoursEtStocks(n.d, n.l, T, muet)), { variantes_shopify_lues: 3, variantes_shopify_doublons: 2, variantes_shopify_sans_sku: 5 });
  });
  it('réglage coupé : un compte, AUCUNE lecture (ni jeton ni requête Shopify), aucune écriture ; réglage illisible : échec compté, rien lu', async () => {
    const m = montage({ actives: false });
    assert.deepEqual(variantes(await releverRetoursEtStocks(m.d, m.l, T, muet)), { variantes_shopify_coupees: 1 });
    assert.deepEqual(m.appels, ['actives']);
    const n = montage({ actives: new Error('valeur inconnue') });
    assert.deepEqual(variantes(await releverRetoursEtStocks(n.d, n.l, T, muet)), { variantes_shopify_echec_interne: 1 });
    assert.deepEqual(n.appels, ['actives']);
  });
  it('lecture incomplète : rien n\'est écrit, compte `incompletes` ; aucun SKU : rien n\'est remplacé, compte `vides`', async () => {
    const m = montage({ lecture: async () => ({ variantes: [V], complet: false, pages: 10, coutDemande: null }) });
    assert.deepEqual(variantes(await releverRetoursEtStocks(m.d, m.l, T, muet)), { variantes_shopify_incompletes: 1 });
    assert.deepEqual(m.appels, ['actives']);
    const n = montage({ bilan: null });
    assert.deepEqual(variantes(await releverRetoursEtStocks(n.d, n.l, T, muet)), { variantes_shopify_vides: 1 });
  });
  it('une panne ne lève jamais : refus d\'accès, réseau, écriture en base ; les deux autres moitiés sont relevées quand même', async () => {
    const refus = montage({ lecture: async () => { throw new ErreurAuthShopify(403, 'x', 'HTTP_403'); } });
    const lignes: string[] = [];
    const c = await releverRetoursEtStocks(refus.d, { ...refus.l, lireStocks: async () => [{ code: 'LL1', codeBarre: null, disponible: 0, reserve: 0, lots: [] }] }, T, (l) => lignes.push(l));
    assert.deepEqual(variantes(c), { variantes_shopify_echec_HTTP_403: 1 });
    assert.equal(c.stocks_futurlog_lus, 1);
    assert.ok(lignes.some((l) => /variantes Shopify : relevé en échec \(HTTP_403\)/.test(l)));
    const reseau = montage({ lecture: async () => { throw new TypeError('imprévu'); } });
    assert.deepEqual(variantes(await releverRetoursEtStocks(reseau.d, reseau.l, T, muet)), { variantes_shopify_echec_interne: 1 });
    const base = montage({ ecriture: new Error('contrainte') });
    assert.deepEqual(variantes(await releverRetoursEtStocks(base.d, base.l, T, muet)), { variantes_shopify_echec_base: 1 });
  });
  it('sans lecteur de variantes ou sans dépôt de variantes : aucune moitié, aucun compte (fermé par construction)', async () => {
    const m = montage();
    const { lireVariantes: _l, ...sans } = m.l;
    assert.deepEqual(variantes(await releverRetoursEtStocks(m.d, sans, T, muet)), {});
    assert.deepEqual(m.appels, []);
    const { variantes: _v, ...depotSans } = m.d;
    assert.deepEqual(variantes(await releverRetoursEtStocks(depotSans, m.l, T, muet)), {});
    assert.deepEqual(m.appels, []);
  });
});

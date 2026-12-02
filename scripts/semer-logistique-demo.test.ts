// Semis de démonstration des écrans « Colis revenus » et « Stocks » : URL locale seulement, données inventées qui couvrent chaque état et chaque pastille.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pastilleStock, etatRetour } from '../application/lib/logistique.ts';
import { normaliserSku } from '../core/sku.ts';
import { donneesDemo, urlLocale } from './semer-logistique-demo.ts';

describe('semis de démonstration', () => {
  it('URL : localhost ou 127.0.0.1 avec un utilisateur, rien d\'autre', () => {
    assert.equal(urlLocale('postgres://moi@localhost:5432/demo_locale'), 'postgres://moi@localhost:5432/demo_locale');
    for (const u of [undefined, '', 'postgres://moi@db.exemple.test:5432/x', 'postgres://localhost/x', 'postgres://moi@127.0.0.1/x;drop']) assert.equal(urlLocale(u), null, String(u));
  });
  it('chaque état de retour et chaque pastille de stock sont représentés ; aucun champ de cliente', () => {
    const d = donneesDemo(new Date('2026-12-02T10:00:00Z'));
    assert.deepEqual(new Set(d.retours.map((r) => etatRetour(r.codeEtat))), new Set(['annonce', 'livre', 'en_stock']));
    assert.deepEqual(new Set(d.stocks.map((s) => pastilleStock(s.disponible))), new Set(['rupture', 'bas', null]));
    assert.doesNotMatch(JSON.stringify(d), /@|adresse|address|nom|phone|telephone/i);
  });
  it('variantes (NOMS-PRODUITS-SKU-1202) : chaque code DEMO-* en a une sauf DEMO-BROSSE, laissé sans variante ; un SKU écrit autrement que sa clé', () => {
    const d = donneesDemo(new Date('2026-12-02T10:00:00Z'));
    const cles = new Set(d.variantes.map((v) => normaliserSku(v.sku)));
    assert.deepEqual(d.stocks.filter((s) => !cles.has(normaliserSku(s.code))).map((s) => s.code), ['DEMO-BROSSE']);
    assert.ok(d.variantes.some((v) => normaliserSku(v.sku) !== v.sku), 'un SKU écrit autrement que la clé');
  });
});

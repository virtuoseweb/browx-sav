// Ventes attribuées (lot M3) : règle pure (core/marketing-attribution.ts). Fenêtre, chevauchement (dernière campagne reçue), annulée, remboursée en
// tout ou en partie, ombre contre réel, sans compte, devises.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { attribuer, campagneGagnante, clientDuGid, montantAttribuable, tauxAttribution } from './marketing-attribution.ts';
import type { CommandeAttribuable, EnvoiAttribuable } from './marketing-attribution.ts';

const H = 3_600_000;
const T0 = Date.parse('2026-11-10T09:00:00Z');
const envoi = (campagneId: number, heures: number, o: Partial<EnvoiAttribuable> = {}): EnvoiAttribuable => ({ campagneId, client: '42', le: new Date(T0 + heures * H), mode: 'reel', ...o });
const commande = (heures: number, o: Partial<CommandeAttribuable> = {}): CommandeAttribuable => ({
  client: '42', creeeLe: new Date(T0 + heures * H), annulee: false, total: { montant: '120.50', devise: 'EUR' }, rembourse: '0.00', ...o,
});

describe('ventes attribuées : règle pure', () => {
  it('fenêtre : strictement après l\'envoi et au plus N × 24 h après', () => {
    const e = [envoi(1, 0)];
    assert.equal(campagneGagnante(commande(0), e, 'reel', 7), null, 'même instant que l\'envoi : avant');
    assert.equal(campagneGagnante(commande(-1), e, 'reel', 7), null, 'avant l\'envoi');
    assert.equal(campagneGagnante(commande(0.001), e, 'reel', 7), 1);
    assert.equal(campagneGagnante(commande(7 * 24), e, 'reel', 7), 1, 'borne incluse');
    assert.equal(campagneGagnante(commande(7 * 24 + 0.001), e, 'reel', 7), null, 'au-delà de 7 jours');
    assert.equal(campagneGagnante(commande(2 * 24), e, 'reel', 1), null, 'fenêtre d\'un jour');
  });

  it('chevauchement : la dernière campagne reçue avant la commande gagne ; un envoi après la commande ne compte pas', () => {
    const e = [envoi(1, 0), envoi(2, 48), envoi(3, 200)];
    assert.equal(campagneGagnante(commande(24), e, 'reel', 7), 1);
    assert.equal(campagneGagnante(commande(72), e, 'reel', 7), 2, 'la plus récente des deux fenêtres ouvertes');
    // Ordre des envois sans effet (la règle ne dépend pas de l'ordre de lecture).
    assert.equal(campagneGagnante(commande(72), [...e].reverse(), 'reel', 7), 2);
    // Même instant : la campagne la plus récente.
    assert.equal(campagneGagnante(commande(10), [envoi(5, 1), envoi(4, 1)], 'reel', 7), 5);
    const r = attribuer([commande(24), commande(72)], e, 7);
    assert.deepEqual(r.map((a) => [a.campagneId, a.commandes]), [[1, 1], [2, 1]]);
  });

  it('commande d\'une autre cliente, ou sans compte : jamais attribuée', () => {
    assert.deepEqual(attribuer([commande(5, { client: '43' }), commande(5, { client: null })], [envoi(1, 0)], 7), []);
  });

  it('annulée ou intégralement remboursée : exclue ; en partie remboursée : le total moins le remboursé', () => {
    assert.equal(montantAttribuable(commande(1, { annulee: true })), 'exclue');
    assert.equal(montantAttribuable(commande(1, { rembourse: '120.50' })), 'exclue');
    assert.equal(montantAttribuable(commande(1, { rembourse: '130' })), 'exclue');
    assert.equal(montantAttribuable(commande(1, { rembourse: '20.50' })), 10_000);
    assert.equal(montantAttribuable(commande(1, { rembourse: null })), 12_050, 'rien de lu : rien de remboursé');
    assert.equal(montantAttribuable(commande(1, { total: { montant: '0.00', devise: 'EUR' } })), 0, 'commande offerte (total nul) : comptée, montant nul');
    const r = attribuer([commande(1, { annulee: true }), commande(2, { rembourse: '120.50' }), commande(3, { rembourse: '20.50' }), commande(4)], [envoi(1, 0)], 7);
    assert.deepEqual(r, [{ campagneId: 1, mode: 'reel', commandes: 2, centimes: 10_000 + 12_050, sansMontant: 0, devise: 'EUR' }]);
  });

  it('ombre contre réel : deux attributions séparées, une simulation ne prend jamais une commande à une campagne réelle', () => {
    // Campagne 1 réelle (envoi parti), campagne 2 simulée plus tard : la commande va à 1 en réel et, à part, à 2 en ombre.
    const e = [envoi(1, 0), envoi(2, 24, { mode: 'ombre' })];
    const r = attribuer([commande(48)], e, 7);
    assert.deepEqual(r.map((a) => [a.campagneId, a.mode, a.commandes]), [[1, 'reel', 1], [2, 'ombre', 1]]);
    // Sans envoi réel : rien en réel, même si une simulation la couvre.
    assert.deepEqual(attribuer([commande(48)], [envoi(2, 24, { mode: 'ombre' })], 7).map((a) => a.mode), ['ombre']);
    assert.equal(campagneGagnante(commande(48), [envoi(2, 24, { mode: 'ombre' })], 'reel', 7), null);
  });

  it('montant illisible ou d\'une autre devise : la commande compte, son montant non', () => {
    const r = attribuer([commande(1), commande(2, { total: { montant: '10.00', devise: 'USD' } }), commande(3, { total: null }), commande(4, { rembourse: 'x' })], [envoi(1, 0)], 7);
    assert.deepEqual(r, [{ campagneId: 1, mode: 'reel', commandes: 4, centimes: 12_050, sansMontant: 3, devise: 'EUR' }]);
  });

  it('gid client, taux, fenêtre invalide', () => {
    assert.equal(clientDuGid('gid://shopify/Customer/42'), '42');
    for (const g of [null, 'gid://shopify/Order/42', '42', 'gid://shopify/Customer/0']) assert.equal(clientDuGid(g), null, String(g));
    assert.equal(tauxAttribution(3, 30), 0.1);
    assert.equal(tauxAttribution(0, 0), null);
    for (const n of [0, 1.5, -1]) assert.throws(() => attribuer([], [], n), /fenêtre/);
  });
});

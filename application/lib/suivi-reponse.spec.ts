// Suivi du colis posé dans une réponse de l'équipe (lib/suivi-reponse.ts) : fonctions pures, données inventées.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ExpeditionShopify, LivraisonShopify } from '../../connectors/shopify.ts';
import type { ColisGarde } from '../../store/schema.ts';
import { SANS_SUIVI, futurlogDesCommandes, suiviPourReponse } from './suivi-reponse.ts';

const lien = (n: string): string => `https://www.laposte.fr/outils/suivre-vos-envois?code=${n}`;
const exp = (numero: string | null, creeeLe: string, statut = 'SUCCESS', url: string | null = numero === null ? null : lien(numero)): ExpeditionShopify =>
  ({ statut, creeeLe, suivis: [{ numero, url, transporteur: 'Colissimo' }] }) as unknown as ExpeditionShopify;
const commande = (...expeditions: ExpeditionShopify[]): LivraisonShopify => ({ expeditions }) as unknown as LivraisonShopify;

describe('suiviPourReponse', () => {
  it('une commande expédiée : n°, lien et transporteur', () => {
    const s = suiviPourReponse([commande(exp('S1', '2026-12-10T10:00:00Z'))], []);
    assert.deepEqual([s.numero, s.lien, s.transporteur], ['S1', lien('S1'), 'Colissimo']);
  });
  it('un renvoi remplace le premier envoi ; une expédition annulée ne compte jamais', () => {
    assert.equal(suiviPourReponse([commande(exp('S1', '2026-12-10T10:00:00Z'), exp('S2', '2026-12-18T10:00:00Z'))], []).numero, 'S2');
    assert.equal(suiviPourReponse([commande(exp('S1', '2026-12-10T10:00:00Z'), exp('S2', '2026-12-18T10:00:00Z', 'CANCELLED'))], []).numero, 'S1');
  });
  it('deux commandes parties, ou rien de parti : aucune valeur devinée', () => {
    assert.deepEqual(suiviPourReponse([commande(exp('S1', '2026-12-10T10:00:00Z')), commande(exp('S2', '2026-12-11T10:00:00Z'))], []), SANS_SUIVI);
    assert.deepEqual(suiviPourReponse([commande(exp(null, '2026-12-10T10:00:00Z'))], []), SANS_SUIVI);
  });
  it('lien hors de la liste des transporteurs : le n° reste, le lien non', () => {
    const s = suiviPourReponse([commande(exp('S1', '2026-12-10T10:00:00Z', 'SUCCESS', 'https://suivi.example.test/S1'))], []);
    assert.deepEqual([s.numero, s.lien], ['S1', null]);
  });
  it('Shopify sans suivi : le n° gardé de Futurlog, sans lien', () => {
    const s = suiviPourReponse([], [{ numeroSuivi: 'F1', transporteur: null } as unknown as ColisGarde]);
    assert.deepEqual([s.numero, s.lien], ['F1', null]);
    const connu = suiviPourReponse([], [{ numeroSuivi: '8R12345678901', transporteur: 'COL_DOM' } as unknown as ColisGarde]);
    assert.deepEqual([connu.numero, connu.lien], ['8R12345678901', lien('8R12345678901')], 'transporteur connu : le lien est reconstruit');
  });
  it('commande renvoyée : le colis du renvoi remplace le premier ; pas encore parti, rien ; une autre commande partie, rien', () => {
    const renvoi = [{ numeroSuivi: '8R12345678901', transporteur: 'COL_DOM' } as unknown as ColisGarde];
    const s = suiviPourReponse([], [], renvoi);
    assert.deepEqual([s.numero, s.lien], ['8R12345678901', lien('8R12345678901')]);
    assert.deepEqual(suiviPourReponse([], [], []), SANS_SUIVI);
    assert.deepEqual(suiviPourReponse([commande(exp('S1', '2026-12-10T10:00:00Z'))], [], renvoi), SANS_SUIVI);
  });
  it('n° cité qui n\'est pas à la cliente : son suivi et son renvoi ne sortent jamais', () => {
    const lignes = [{ commande: '#1' }, { commande: '#2', renvoi: '2BIS' }, { commande: '#3', renvoi: '3BIS' }];
    assert.deepEqual(futurlogDesCommandes(lignes, ['#1', '#3']), { lignes: [lignes[0], lignes[2]], renvois: [lignes[2]] });
    assert.deepEqual(futurlogDesCommandes(lignes, []), { lignes: [], renvois: [] });
  });
});

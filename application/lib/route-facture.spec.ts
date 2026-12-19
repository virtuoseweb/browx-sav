import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decoderCommandeDocument } from '../../connectors/shopify-facture.ts';
import { creerGetFacture, lireDemande } from './route-facture.ts';

const commande = decoderCommandeDocument(JSON.parse(readFileSync(new URL('../../fixtures/factures/commande-exemple.json', import.meta.url), 'utf8')));
const get = (o: { adresse?: string; lecture?: 'ok' | 'absente' | 'muet' } = {}) => creerGetFacture({
  session: async () => o.adresse ?? 'equipe@browx.test',
  autorise: (a) => a === 'equipe@browx.test',
  lireCommande: async () => (o.lecture === 'muet' ? { etat: 'indisponible', raison: 'delai', code: null } : { etat: 'ok', valeur: o.lecture === 'absente' ? null : commande }),
});

describe('route « Voir la facture » (FACTURES-1219)', () => {
  it('lit la demande : n° strict, type de la liste fermée, correction', () => {
    assert.equal(lireDemande(new URLSearchParams('commande=19749'))!.numero, '#19749');
    assert.equal(lireDemande(new URLSearchParams('commande=%2319749&type=avoir'))!.type, 'avoir');
    assert.equal(lireDemande(new URLSearchParams('commande=19749&type=html')), null);
    assert.equal(lireDemande(new URLSearchParams('commande=19749 OR 1')), null);
    assert.equal(lireDemande(new URLSearchParams('commande=19749&tva=FR1&societe='))!.correction.tva, 'FR1');
  });
  it('sert le PDF en ligne, nom de fichier de la facture rectificative', async () => {
    const r = await creerGetFacture({ session: async () => 'equipe@browx.test', autorise: () => true, lireCommande: async () => ({ etat: 'ok', valeur: commande }), mode: async () => 'pro' })(new Request('https://app.test/api/facture?commande=19749&societe=Institut'));
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/pdf');
    assert.equal(r.headers.get('content-disposition'), 'inline; filename="Facture-19749-R1.pdf"');
    assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 5).toString('latin1'), '%PDF-');
  });
  it('refus : hors équipe 401, commande absente 404, Shopify muet 503', async () => {
    assert.equal((await get({ adresse: 'x@y.z' })(new Request('https://app.test/api/facture?commande=19749'))).status, 401);
    assert.equal((await get({ lecture: 'absente' })(new Request('https://app.test/api/facture?commande=19749'))).status, 404);
    assert.equal((await get({ lecture: 'muet' })(new Request('https://app.test/api/facture?commande=19749'))).status, 503);
  });
});

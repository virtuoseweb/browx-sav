// Livraison et suivi d'une commande (Lot A, 2026-11-15) : décodage de l'adresse, du mode de livraison, du point relais et du suivi des expéditions.
// Fixtures synthétiques : aucune donnée réelle.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ErreurShopify, decoderLivraison, detecterPointRelais, livraisonDeCommande } from './shopify.ts';
import type { AdresseShopify, ConfigShopify } from './shopify.ts';

const adresse = (o: Partial<AdresseShopify> = {}): AdresseShopify => ({
  destinataire: 'Camille Exemple', societe: null, ligne1: '1 rue Fictive', ligne2: null, codePostal: '75000', ville: 'Ville-Test', pays: 'France', telephone: null, ...o,
});
const brutAdresse = (o: Record<string, unknown> = {}) => ({ name: 'Camille Exemple', company: null, address1: '1 rue Fictive', address2: null, zip: '75000', city: 'Ville-Test', country: 'France', phone: null, ...o });
const brut = (o: Record<string, unknown> = {}) => ({
  name: '#15400', email: 'Cliente@Example.test', phone: null, shippingAddress: brutAdresse(), billingAddress: brutAdresse(),
  shippingLines: { nodes: [{ title: 'Livraison standard', code: 'standard', source: 'shopify' }] }, customAttributes: [], fulfillments: [], ...o,
});

describe('detecterPointRelais', () => {
  const mode = (titre: string | null, code: string | null = null) => [{ titre, code, source: null }];
  it('reconnu au titre, au code ou à un attribut ; sinon rien', () => {
    assert.equal(detecterPointRelais(mode('Mondial Relay - Point Relais 24R'), adresse(), [])?.indice, 'titre');
    assert.equal(detecterPointRelais(mode('Livraison', 'MR_RELAY_24R'), adresse(), [])?.indice, 'code');
    assert.equal(detecterPointRelais(mode('Livraison'), adresse(), [{ cle: 'ID du point relais', valeur: '123456' }])?.indice, 'attribut');
    assert.equal(detecterPointRelais(mode('Livraison standard', 'standard'), adresse({ societe: 'Salon Exemple' }), [{ cle: 'note', valeur: 'merci' }]), null);
    assert.equal(detecterPointRelais(mode('Mondial Relay'), null, []), null, 'sans adresse, pas de point');
  });
  it('faux positifs écartés : consigne de livraison, société « Relais » seule, clé de relais sans valeur', () => {
    assert.equal(detecterPointRelais(mode('Livraison'), adresse(), [{ cle: 'Consignes de livraison', valeur: 'sonner deux fois' }]), null);
    assert.equal(detecterPointRelais(mode('Livraison standard'), adresse({ societe: 'Le Relais Beauté' }), []), null);
    assert.equal(detecterPointRelais(mode('Livraison'), adresse(), [{ cle: 'Point relais', valeur: '  ' }]), null);
  });
  it('transporteurs de point de retrait nommés autrement : UPS Access Point, Chrono Pickup', () => {
    assert.equal(detecterPointRelais(mode('UPS Access Point'), adresse(), [])?.indice, 'titre');
    assert.equal(detecterPointRelais(mode('Chrono Pickup'), adresse(), [])?.indice, 'titre');
  });
  it('le nom du point est la société de l\'adresse, jamais un texte deviné', () => {
    assert.equal(detecterPointRelais(mode('Point Relais'), adresse({ societe: 'Tabac Test' }), [])?.nom, 'Tabac Test');
    assert.equal(detecterPointRelais(mode('Point Relais'), adresse(), [])?.nom, null);
  });
});

describe('decoderLivraison', () => {
  it('adresse complète, contact, mode de livraison ; facturation identique : absente', () => {
    const l = decoderLivraison(brut({ phone: '+33100000000' }));
    assert.deepEqual(l.adresse, adresse());
    assert.equal(l.email, 'cliente@example.test');
    assert.equal(l.telephone, '+33100000000');
    assert.equal(l.facturation, null);
    assert.deepEqual(l.modes, [{ titre: 'Livraison standard', code: 'standard', source: 'shopify' }]);
    assert.equal(l.pointRelais, null);
  });
  it('facturation différente gardée ; téléphone de l\'adresse en repli', () => {
    const l = decoderLivraison(brut({ billingAddress: brutAdresse({ address1: '2 avenue Autre', city: 'Autre-Ville' }), shippingAddress: brutAdresse({ phone: '0600000000' }) }));
    assert.equal(l.facturation?.ligne1, '2 avenue Autre');
    assert.equal(l.telephone, '0600000000');
  });
  it('facturation identique aux champs postaux, seul le téléphone diffère : absente', () => {
    const l = decoderLivraison(brut({ billingAddress: brutAdresse({ phone: '0600' }) }));
    assert.equal(l.facturation, null);
  });
  it('point relais : titre du mode, société = nom, adresse du point', () => {
    const l = decoderLivraison(brut({
      shippingLines: { nodes: [{ title: 'Mondial Relay Point Relais', code: 'MR', source: 'app' }] },
      shippingAddress: brutAdresse({ company: 'Tabac Test', address1: '5 place Fictive' }),
    }));
    assert.equal(l.pointRelais?.nom, 'Tabac Test');
    assert.equal(l.pointRelais?.adresse.ligne1, '5 place Fictive');
  });
  it('attribut de commande : le point relais est reconnu sans titre ni société', () => {
    const l = decoderLivraison(brut({ customAttributes: [{ key: 'Point relais', value: 'Tabac Test 123' }] }));
    assert.equal(l.pointRelais?.indice, 'attribut');
  });
  it('expéditions : transporteur, n°, lien, état et dates tels que Shopify les donne', () => {
    const l = decoderLivraison(brut({ fulfillments: [{ status: 'SUCCESS', displayStatus: 'IN_TRANSIT', createdAt: '2026-11-10T09:00:00Z', deliveredAt: null, trackingInfo: [{ company: 'Colissimo', number: 'AB123', url: 'https://www.laposte.fr/suivi?code=AB123' }, { company: null, number: null, url: null }] }] }));
    assert.deepEqual(l.expeditions[0], {
      statut: 'SUCCESS', etat: 'IN_TRANSIT', creeeLe: '2026-11-10T09:00:00Z', livreeLe: null,
      suivis: [{ transporteur: 'Colissimo', numero: 'AB123', url: 'https://www.laposte.fr/suivi?code=AB123' }, { transporteur: null, numero: null, url: null }],
    });
  });
  it('réponse incomplète : la lecture échoue, aucune valeur inventée', () => {
    assert.throws(() => decoderLivraison({ name: '#1' }), ErreurShopify);
    assert.throws(() => decoderLivraison(brut({ shippingLines: null })), ErreurShopify);
    assert.throws(() => decoderLivraison(null), ErreurShopify);
  });
});

describe('livraisonDeCommande', () => {
  it('refuse un n° mal formé avant tout appel', async () => {
    const config = { fetch: (async () => { throw new Error('aucun appel attendu'); }) as typeof fetch } as unknown as ConfigShopify;
    await assert.rejects(livraisonDeCommande(config, 'jeton', '#15400; drop'), ErreurShopify);
  });
});

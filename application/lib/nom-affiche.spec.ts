// Nom affiché d'une cliente (lib/nom-affiche.ts, lot U1) : « Cliente sans compte Shopify » seulement si l'absence est vérifiée ; tout autre
// défaut de nom donne « Nom indisponible » à l'équipe, jamais l'empreinte ; l'administration garde son affichage (nom ou empreinte courte).
// Dernier cas : le dictionnaire produit par lireNomsClients (Shopify simulé), avec un n° au-delà de NUMEROS_MAX.
process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NUMEROS_MAX, reessaisShopify } from '../../connectors/shopify.ts';
import { hacherDemandeur } from '../../store/db.ts';
import { lireNomsClients } from './lecture-directe.ts';
import { nomAffiche, nomPourCarte } from './nom-affiche.ts';
import type { NomsClients } from './nom-affiche.ts';

const E = 'a'.repeat(64);
const COURTE = `Client ${E.slice(0, 12)}`;
const cas = (noms: NomsClients, empreinte: string | null) => [nomAffiche(noms, empreinte, 'equipe'), nomAffiche(noms, empreinte, 'admin'), nomAffiche(noms, empreinte)];

describe('nomAffiche', () => {
  it('nom retrouvé : le nom, pour les deux rôles', () => {
    assert.deepEqual(cas({ [E]: { id: '1', nom: 'Léa Martin' } }, E), ['Léa Martin', 'Léa Martin', 'Léa Martin']);
  });
  it('absence vérifiée (commande de la cliente lue, sans client Shopify) : « Cliente sans compte Shopify » pour l\'équipe', () => {
    assert.deepEqual(cas({ [E]: { id: null, nom: null } }, E), ['Cliente sans compte Shopify', COURTE, COURTE]);
  });
  it('absence non vérifiée : « Nom indisponible » pour l\'équipe, jamais « sans compte », jamais l\'empreinte', () => {
    const neutres: Array<[string, NomsClients, string | null]> = [
      ['Shopify sans réponse', null, E],
      ['empreinte absente d\'un dictionnaire non nul (aucun n° cité, n° au-delà de NUMEROS_MAX, commande d\'une autre)', { ['b'.repeat(64)]: { id: '2', nom: 'Autre' } }, E],
      ['dictionnaire vide', {}, E],
      ['client Shopify sans nom', { [E]: { id: '3', nom: null } }, E],
      ['expéditrice sans adresse lue', {}, null],
    ];
    for (const [nom, noms, empreinte] of neutres) {
      const equipe = nomAffiche(noms, empreinte, 'equipe');
      assert.equal(equipe, 'Nom indisponible', nom);
      assert.ok(empreinte === null || !equipe.includes(empreinte.slice(0, 12)), nom);
    }
  });
  it('administration inchangée (défaut) : empreinte courte, ou « Client inconnu » sans empreinte', () => {
    assert.deepEqual(cas(null, E).slice(1), [COURTE, COURTE]);
    assert.deepEqual(cas({}, null).slice(1), ['Client inconnu', 'Client inconnu']);
  });

  it('dictionnaire réel (Shopify simulé) : n° au-delà de NUMEROS_MAX, aucun n° cité, commande sans compte, nom', async () => {
    reessaisShopify.max = 0;
    const adresse = (i: number) => `cliente${i}@example.test`;
    const h = (i: number) => hacherDemandeur(adresse(i))!;
    // NUMEROS_MAX + 1 clientes citant chacune un n° : la dernière n'est pas lue. La cliente 0 a commandé sans compte, la 1 a un nom.
    const citations = Array.from({ length: NUMEROS_MAX + 1 }, (_, i) => ({ empreinte: h(i), numeros: [`#${20000 + i}`] }));
    citations.push({ empreinte: h(999), numeros: [] });
    const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (/oauth/.test(u)) return Response.json({ access_token: 'jeton-fictif', expires_in: 86399 });
      const recherche = String((JSON.parse(String(init?.body)) as { variables: { recherche: string } }).variables.recherche);
      const nodes = recherche.split(' OR ').map((n) => n.replace('name:', '')).map((name) => {
        const i = Number(name.slice(1)) - 20000;
        return { name, email: adresse(i), customer: i === 0 ? null : { id: `gid://shopify/Customer/${i}`, displayName: i === 1 ? 'Léa Martin' : `Cliente ${i}` } };
      });
      return Response.json({ data: { orders: { nodes } } });
    }) as typeof globalThis.fetch;
    const env = { SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'id-fictif', SHOPIFY_CLIENT_SECRET: 'secret-fictif', SHOPIFY_API_VERSION: '2026-07' };
    const r = await lireNomsClients(env, citations, { fetch });
    assert.ok(r.etat === 'ok');
    const noms = r.valeur;
    assert.equal(nomAffiche(noms, h(0), 'equipe'), 'Cliente sans compte Shopify');
    assert.equal(nomAffiche(noms, h(1), 'equipe'), 'Léa Martin');
    assert.equal(nomAffiche(noms, h(NUMEROS_MAX), 'equipe'), 'Nom indisponible', 'au-delà de NUMEROS_MAX : non lue');
    assert.equal(nomAffiche(noms, h(999), 'equipe'), 'Nom indisponible', 'aucun n° cité');
  });
});

// Carte de notification (T3, 2026-12-19) : une carte montrait « Client 0fea99430594 » à l'administration ; le nom, sinon un libellé humain.
describe('nomPourCarte', () => {
  it('nom Shopify, puis nom lu dans son message, sinon « Une cliente, demande n° … » ; jamais l\'empreinte', () => {
    assert.equal(nomPourCarte({ [E]: { id: '1', nom: 'Léa Martin' } }, E, 'Autre Nom', 12), 'Léa Martin');
    assert.equal(nomPourCarte({ [E]: { id: '1', nom: 'lea@exemple.test' } }, E, 'Léa M', 12), 'Léa M');
    for (const n of [nomPourCarte({}, E, null, 12), nomPourCarte(null, E, null, 12), nomPourCarte({ [E]: { id: null, nom: null } }, E, null, 12), nomPourCarte({}, null, null, 12)]) {
      assert.equal(n, 'Une cliente, demande n° 12');
      assert.ok(!n.includes(E.slice(0, 12)));
    }
  });
});

// identifierClient, nomPlausible, categorieCanonique : fonctions du lot « identité de la cliente », sans base. Aucune donnée réelle.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ErreurAuthShopify, ErreurShopify } from '../connectors/shopify.ts';
import { categorieCanonique } from '../core/route.ts';
import { identifierClient, NOMS_MAX_PAR_PASSAGE } from './identite.ts';
import { nomPlausible } from './entree.ts';

const cmd = (n: string) => ({ numero: n }) as never;
// Seul un arrêt du passage (authentification refusée) remonte : toute autre erreur de cette lecture, facultative, laisse le fil sans identité.
const donnee = (e: unknown) => e instanceof ErreurAuthShopify;
const D = 'cliente@exemple.test';

describe('identifierClient', () => {
  it('Shopify illisible (historique non lu) : rien, aucune recherche par le nom', async () => {
    let appels = 0;
    const s = { clientParNom: async () => { appels++; return null; } };
    assert.equal(await identifierClient(s, { demandeur: D, nomLu: 'Vanessa Exemple' }, [], false, [], donnee, { restant: 5 }), null);
    assert.equal(appels, 0);
  });

  it('adresse : un seul client sur les commandes de l\'adresse ⇒ identifiant ; commandes distinctes des n° cités, au plus cinq', async () => {
    const s = { clientsDesCommandes: async (n: string[]) => n.map((numero) => ({ numero, email: D, clientId: '12' })) };
    const h = ['#6', '#5', '#4', '#3', '#2', '#1'].map(cmd);
    const r = await identifierClient(s, { demandeur: D.toUpperCase() }, h, true, ['#5'], donnee, { restant: 5 });
    assert.deepEqual(r, { clientShopifyId: '12', commandesRetrouvees: ['#6', '#4', '#3', '#2', '#1'], retrouvePar: 'adresse' });
  });

  it('adresse : deux clients différents, ou un client d\'une autre adresse, ou commande sans compte ⇒ aucun identifiant, commandes gardées', async () => {
    const deux = { clientsDesCommandes: async () => [{ numero: '#2', email: D, clientId: '1' }, { numero: '#1', email: D, clientId: '2' }] };
    assert.equal((await identifierClient(deux, { demandeur: D }, [cmd('#2'), cmd('#1')], true, [], donnee, { restant: 1 }))!.clientShopifyId, null);
    const autre = { clientsDesCommandes: async () => [{ numero: '#2', email: 'autre@exemple.test', clientId: '1' }] };
    assert.equal((await identifierClient(autre, { demandeur: D }, [cmd('#2')], true, [], donnee, { restant: 1 }))!.clientShopifyId, null);
    const sansCompte = { clientsDesCommandes: async () => [{ numero: '#2', email: D, clientId: null }] };
    const r = await identifierClient(sansCompte, { demandeur: D }, [cmd('#2')], true, [], donnee, { restant: 1 });
    assert.deepEqual(r, { clientShopifyId: null, commandesRetrouvees: ['#2'], retrouvePar: 'adresse' });
  });

  it('erreur de lecture (donnée, panne, délai) : identifiant inconnu, commandes gardées, jamais d\'exception ; seul un arrêt du passage remonte', async () => {
    for (const e of [new ErreurShopify(0, 'x', 'argument_invalide'), new ErreurShopify(500, 'x', 'HTTP_500'), new Error('réseau')]) {
      const s = { clientsDesCommandes: async () => { throw e; } };
      assert.deepEqual(await identifierClient(s, { demandeur: D }, [cmd('#2')], true, [], donnee, { restant: 1 }), { clientShopifyId: null, commandesRetrouvees: ['#2'], retrouvePar: 'adresse' });
      const n = { clientParNom: async () => { throw e; } };
      assert.equal(await identifierClient(n, { demandeur: D, nomLu: 'Vanessa Exemple' }, [], true, [], donnee, { restant: 1 }), null);
    }
    const arret = { clientsDesCommandes: async () => { throw new ErreurAuthShopify(401, 'x', 'HTTP_401'); } };
    await assert.rejects(identifierClient(arret, { demandeur: D }, [cmd('#2')], true, [], donnee, { restant: 1 }));
  });

  it('aucune commande à l\'adresse : le nom est cherché ; un client exact ⇒ « nom » ; sans nom, sans source ou budget épuisé ⇒ rien', async () => {
    const noms: string[] = [];
    const s = { clientParNom: async (n: string) => { noms.push(n); return { id: '9', numeros: ['#8', '#7'] }; } };
    const budget = { restant: 1 };
    assert.deepEqual(await identifierClient(s, { demandeur: D, nomLu: 'Vanessa Exemple' }, [], true, ['#7'], donnee, budget), { clientShopifyId: '9', commandesRetrouvees: ['#8'], retrouvePar: 'nom' });
    assert.equal(await identifierClient(s, { demandeur: D, nomLu: 'Autre Personne' }, [], true, [], donnee, budget), null, 'budget du passage épuisé');
    assert.deepEqual(noms, ['Vanessa Exemple']);
    assert.equal(await identifierClient(s, { demandeur: D, nomLu: null }, [], true, [], donnee, { restant: 3 }), null);
    assert.equal(await identifierClient({}, { demandeur: D, nomLu: 'Vanessa Exemple' }, [], true, [], donnee, { restant: 3 }), null);
    assert.ok(NOMS_MAX_PAR_PASSAGE > 0);
  });
});

describe('nomPlausible et categorieCanonique', () => {
  it('une adresse, un chiffre ou rien de lisible n\'est pas un nom', () => {
    assert.equal(nomPlausible(' "Vanessa  Giunta Meza" '), 'Vanessa Giunta Meza');
    for (const x of ['amel@gmail.com', 'Client 66', '', null, undefined, '12', 'x'.repeat(81)]) assert.equal(nomPlausible(x), null);
  });

  it('libellé du jeu fermé ramené au français, dans toutes les langues ; hors liste ou absent : null', () => {
    assert.equal(categorieCanonique('Delivery / Parcel tracking'), 'Livraison / Suivi de colis');
    assert.equal(categorieCanonique('livraison / suivi de colis'), 'Livraison / Suivi de colis');
    assert.equal(categorieCanonique('Lieferung / Sendungsverfolgung'), 'Livraison / Suivi de colis');
    assert.equal(categorieCanonique('texte libre'), null);
    assert.equal(categorieCanonique(null), null);
  });
});

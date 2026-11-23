// Identité de la cliente (lot « identité de la cliente ») : nom affiché (Shopify gardé, puis nom de l'e-mail, puis « Nom indisponible »), message du
// formulaire de contact, noms par identifiant (fetch simulé), faits « commande retrouvée », sujet par catégorie du formulaire.
process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { reessaisShopify } from '../../connectors/shopify.ts';
import type { MessageGmail } from '../../connectors/gmail.ts';
import { auteurAffiche, lireNomsParIds, viderJetons } from './lecture-directe.ts';
import { faitsVerifies, nomCourt } from './demandes.ts';
import type { EntreesVerifiees } from './demandes.ts';
import { sujetDemandeEquipe } from './fiche-cliente.ts';
import { fusionnerIdentites, nomAffiche, nomLuDansUnMessage, nomLuDuFil } from './nom-affiche.ts';
import { NOM_INDISPONIBLE } from './vocabulaire-equipe.ts';

const E = 'b'.repeat(64);
const nous = (a: string) => a === 'sav@boite.test';

describe('nom affiché : le client Shopify gardé, sinon le nom de l\'e-mail, sinon « Nom indisponible »', () => {
  it('ordre des sources, pour l\'équipe comme pour l\'administration ; jamais l\'empreinte à l\'équipe, jamais une adresse', () => {
    const shopify = { [E]: { id: '5', nom: 'Vanessa Giunta Meza' } };
    assert.equal(nomAffiche(shopify, E, 'equipe', 'Nom Du Mail'), 'Vanessa Giunta Meza');
    assert.equal(nomAffiche({}, E, 'equipe', 'Vanessa Giunta Meza'), 'Vanessa Giunta Meza');
    assert.equal(nomAffiche({}, E, 'admin', 'Vanessa Giunta Meza'), 'Vanessa Giunta Meza');
    assert.equal(nomAffiche({}, E, 'equipe', null), NOM_INDISPONIBLE);
    assert.equal(nomAffiche(null, E, 'equipe'), NOM_INDISPONIBLE);
    assert.equal(nomAffiche({}, E, 'admin'), `Client ${E.slice(0, 12)}`, 'sans aucun nom, l\'administration garde son repli');
    assert.equal(nomLuDansUnMessage('amel.exemple@gmail.com'), null, 'une adresse n\'est pas un nom');
    assert.equal(nomCourt('amel.exemple@gmail.com'), null);
  });

  it('nom lu dans le fil : le dernier message de la cliente qui porte un nom ; ni brouillon, ni Brow.X, ni adresse', () => {
    const m = (de: string, adresse: string, date: number, brouillon = false) => ({ de, adresse, date, brouillon });
    assert.equal(nomLuDuFil([m('amel@gmail.com', 'amel@gmail.com', 3), m('Amel Exemple', 'amel@gmail.com', 2), m('Équipe Brow.X', 'sav@boite.test', 4), m('Brouillon Test', 'x@y.test', 5, true)], nous), 'Amel Exemple');
    assert.equal(nomLuDuFil([m('sav@boite.test', 'sav@boite.test', 1)], nous), null);
    assert.equal(nomLuDuFil([], nous), null);
  });

  it('identités : le nom du client gardé complète les empreintes sans nom ; un nom connu n\'est pas écrasé ; client supprimé : rien', () => {
    const A = 'a'.repeat(64);
    const noms = { [A]: { id: '1', nom: 'Déjà Connue' }, [E]: { id: null, nom: null } };
    const r = fusionnerIdentites(noms, new Map([[A, { clientShopifyId: '9' }], [E, { clientShopifyId: '5' }], ['c'.repeat(64), { clientShopifyId: '404' }], ['d'.repeat(64), { clientShopifyId: null }]]), { '9': 'Autre Nom', '5': 'Vanessa Giunta Meza' });
    assert.deepEqual(r[A], { id: '1', nom: 'Déjà Connue' });
    assert.deepEqual(r[E], { id: '5', nom: 'Vanessa Giunta Meza' });
    assert.equal(r['c'.repeat(64)], undefined);
    assert.equal(r['d'.repeat(64)], undefined);
  });
});

describe('une adresse e-mail n\'est jamais un nom affiché', () => {
  const ADRESSE = 'amel.x@gmail.com';
  it('Shopify rend l\'adresse comme displayName (fiche sans prénom ni nom) : le nom lu dans l\'e-mail prend la place, sinon « Nom indisponible »', () => {
    const noms = { [E]: { id: '1', nom: ADRESSE } };
    for (const role of ['equipe', 'admin'] as const) assert.equal(nomAffiche(noms, E, role, 'Amel Exemple'), 'Amel Exemple');
    assert.equal(nomAffiche(noms, E, 'equipe'), 'Nom indisponible');
    assert.equal(nomAffiche(noms, E, 'admin'), `Client ${E.slice(0, 12)}`);
  });
  it('identités : un nom Shopify qui est une adresse ne complète pas et n\'écrase pas un nom', () => {
    const A = 'a'.repeat(64);
    const r = fusionnerIdentites({ [A]: { id: '1', nom: ADRESSE }, [E]: { id: null, nom: null } }, new Map([[A, { clientShopifyId: '9' }], [E, { clientShopifyId: '5' }]]), { '9': 'Léa Martin', '5': ADRESSE });
    assert.deepEqual(r[A], { id: '9', nom: 'Léa Martin' }, 'l\'adresse gardée comme nom est remplacée par le vrai nom du client');
    assert.equal(nomAffiche(r, E, 'equipe'), 'Nom indisponible');
  });
});

describe('message du formulaire de contact : la cliente, pas la boutique', () => {
  const message = (o: Partial<MessageGmail>): MessageGmail => ({
    id: 'm', objet: 'Nouveau message de client', texte: 'Nom: Vanessa Giunta Meza\nE-mail: v@example.test\nMessage: bonjour', de: { nom: 'Brow.X (.', adresse: 'mailer@shopify.com' },
    repondreA: { nom: 'v', adresse: 'v@example.test' }, ...o,
  }) as MessageGmail;
  it('formulaire : le champ « Nom » et l\'adresse de Reply-To ; sans nom lisible, l\'adresse reste dans `de` (détails techniques) ; autre message : l\'en-tête', () => {
    assert.deepEqual(auteurAffiche(message({})), { de: 'Vanessa Giunta Meza', adresse: 'v@example.test' });
    assert.deepEqual(auteurAffiche(message({ texte: 'E-mail: v@example.test\nMessage: bonjour', repondreA: { nom: '', adresse: 'v@example.test' } })), { de: 'v@example.test', adresse: 'v@example.test' });
    assert.deepEqual(auteurAffiche(message({ objet: 'Ma commande', de: { nom: 'Amel Exemple', adresse: 'amel@gmail.com' }, repondreA: null })), { de: 'Amel Exemple', adresse: 'amel@gmail.com' });
    assert.equal(nomCourt(auteurAffiche(message({ texte: 'E-mail: v@example.test\nMessage: bonjour', repondreA: { nom: '', adresse: 'v@example.test' } })).de), null, 'jamais montrée comme un nom');
  });
});

describe('noms par identifiant (Shopify simulé)', () => {
  const ENV = { SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'id-fictif', SHOPIFY_CLIENT_SECRET: 'secret-fictif', SHOPIFY_API_VERSION: '2026-07' };
  const json = (corps: unknown) => new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });
  const reseau = globalThis.fetch;
  beforeEach(() => { viderJetons(); reessaisShopify.max = 0; });
  afterEach(() => { globalThis.fetch = reseau; });

  it('une requête pour toute la liste ; un identifiant sans client est absent ; aucun identifiant : aucun appel ; non configuré : indisponible', async () => {
    const requetes: { ids: string[] }[] = [];
    const faux = (async (url: string | URL | Request, init?: RequestInit) => {
      if (/oauth/.test(String(url))) return json({ access_token: 'j', expires_in: 3600 });
      requetes.push((JSON.parse(String(init?.body)) as { variables: { ids: string[] } }).variables);
      return json({ data: { nodes: [{ id: 'gid://shopify/Customer/5', displayName: 'Vanessa Giunta Meza', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', numberOfOrders: '1', tags: [] }, null] } });
    }) as typeof fetch;
    const r = await lireNomsParIds(ENV, ["5", "404", "5"], { fetch: faux });
    assert.deepEqual(r, { etat: 'ok', valeur: { '5': 'Vanessa Giunta Meza' } });
    assert.equal(requetes.length, 1);
    assert.deepEqual(requetes[0]!.ids, ['gid://shopify/Customer/5', 'gid://shopify/Customer/404']);
    assert.deepEqual(await lireNomsParIds(ENV, [], { fetch: faux }), { etat: 'ok', valeur: {} });
    assert.equal(requetes.length, 1, 'aucun identifiant : aucun appel');
    assert.equal((await lireNomsParIds({}, ['5'])).etat, 'indisponible');
  });
});

describe('« Ce que j\'ai vérifié » : commande retrouvée', () => {
  const MAINTENANT = new Date('2026-11-13T14:00:00Z');
  const base: EntreesVerifiees = {
    numeros: ['#15300'], shopify: [{ numero: '#15300', commande: { creeeLe: '2026-11-05T09:00:00Z', annuleeLe: null, statutExpedition: 'FULFILLED' }, duClient: true }],
    futurlog: [], observations: [], tickets: [],
  };
  it('par l\'adresse : la phrase dit comment elle a été retrouvée, avec la date et l\'état ; citée : la phrase ordinaire', () => {
    const [cite] = faitsVerifies(base, MAINTENANT);
    assert.match(cite!.faits[0]!.texte, /^Commande #15300 du /);
    const [trouvee] = faitsVerifies({ ...base, retrouvee: 'adresse' }, MAINTENANT);
    assert.match(trouvee!.faits[0]!.texte, /^Commande retrouvée par son adresse e-mail : #15300 du .+, /);
    assert.equal(trouvee!.faits[0]!.source, 'shopify');
  });
  it('par le nom : « à confirmer », et la commande n\'est pas écartée comme « d\'une autre adresse » ; une commande citée d\'une autre adresse l\'est toujours', () => {
    const autre = { ...base, shopify: [{ ...base.shopify![0]!, duClient: false }] };
    const [nom] = faitsVerifies({ ...autre, retrouvee: 'nom' }, MAINTENANT);
    assert.match(nom!.faits[0]!.texte, /^Commande retrouvée par son nom, à confirmer : #15300 du /);
    const [citee] = faitsVerifies(autre, MAINTENANT);
    assert.match(citee!.faits[0]!.texte, /n’est pas à son adresse e-mail/);
  });  it('par le n° cité et le même nom (autre adresse) : la commande est la sienne, la phrase dit « autre adresse e-mail à son nom »', () => {
    const autre = { ...base, shopify: [{ ...base.shopify![0]!, duClient: false }] };
    const [c] = faitsVerifies({ ...autre, retrouvee: 'commande' }, MAINTENANT);
    assert.match(c!.faits[0]!.texte, /^Commande #15300 du .+, passée avec une autre adresse e-mail à son nom$/);
    const [meme] = faitsVerifies({ ...base, retrouvee: 'commande' }, MAINTENANT);
    assert.match(meme!.faits[0]!.texte, /^Commande #15300 du /);
  });
  it('lot « faits de la demande » : le chemin suivi (n° de suivi, adresse écrite, téléphone) est dit, la commande n\'est pas écartée comme « d\'une autre adresse »', () => {
    const autre = { ...base, shopify: [{ ...base.shopify![0]!, duClient: false }] };
    for (const [par, motif] of [
      ['suivi', /^Commande retrouvée par le n° de suivi donné dans le message : #15300 du /],
      ['email_cite', /^Commande retrouvée par l’adresse e-mail écrite dans le message, à confirmer : #15300 du /],
      ['telephone', /^Commande retrouvée par le téléphone écrit dans le message, à confirmer : #15300 du /],
    ] as const) {
      const [c] = faitsVerifies({ ...autre, retrouvee: par }, MAINTENANT);
      assert.match(c!.faits[0]!.texte, motif, par);
    }
  });
});

describe('sujet d\'une demande : la catégorie du formulaire quand rien de mieux', () => {
  it('flux ou intention précis : inchangé ; sujet inconnu ou « Autre » : la catégorie en mots d\'équipe ; catégorie hors liste : ignorée', () => {
    assert.equal(sujetDemandeEquipe('flux_1', null, 'Retour / Remboursement'), 'Suivi de colis');
    assert.equal(sujetDemandeEquipe(null, 'retractation', 'Livraison / Suivi de colis'), 'Rétractation');
    assert.equal(sujetDemandeEquipe(null, null, 'Livraison / Suivi de colis'), 'Livraison et suivi');
    assert.equal(sujetDemandeEquipe(null, 'autre_sav', 'Retour / Remboursement'), 'Retour ou remboursement');
    assert.equal(sujetDemandeEquipe(null, null, 'texte libre'), 'Demande');
    assert.equal(sujetDemandeEquipe(null, null), 'Demande');
  });
});

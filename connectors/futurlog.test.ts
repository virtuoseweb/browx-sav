import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ErreurAuthFuturlog,
  ErreurFuturlog,
  indexerParNumero,
  lireExpeditions,
  normaliserNumero,
  normaliserReponse,
  reessaisFuturlog,
  type ConfigFuturlog,
} from './futurlog.ts';

// Valeurs fictives : aucune donnée réelle.
const CLE = 'cle-fictive-9f8e7d6c';
const LOGIN = 'login.fictif@exemple.test';

interface Appel {
  url: string;
  init: RequestInit;
}

const json = (corps: unknown, statut = 200, entetes: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json', ...entetes } });

function fauxFetch(reponses: Array<Response | Error>): { fetch: typeof fetch; appels: Appel[] } {
  const appels: Appel[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    appels.push({ url: String(url), init: init ?? {} });
    const r = reponses[Math.min(appels.length - 1, reponses.length - 1)]!;
    if (r instanceof Error) throw r;
    return r.clone();
  }) as typeof fetch;
  return { fetch: f, appels };
}

const config = (f: typeof fetch): ConfigFuturlog => ({
  baseUrl: 'https://jws.exemple.test/',
  merchantCode: 'BRW',
  login: LOGIN,
  apiKey: CLE,
  fetch: f,
});

const commande = (extra: Record<string, unknown> = {}) => ({
  OrderNumber: '15400',
  State: 'Préparée',
  StateCode: 30,
  OrderLines: [{ ProductCode: 'LL0000001', InitialQuantity: 2, ShippedBatchesReturn: [] }],
  Parcels: [
    {
      CarrierCode: 'MRE_24R',
      TrackingNumber: '1234567890',
      TrackingUrl: 'https://suivi.exemple.test/1234567890',
      ShippingDate: '2026-11-03',
      State: 'Colisé',
      StateCode: 30,
      ParcelLines: [{ ProductCode: 'LL0000001', Quantity: 2 }],
    },
  ],
  ...extra,
});

beforeEach(() => {
  reessaisFuturlog.attenteBaseMs = 0;
  reessaisFuturlog.max = 2;
});

describe('requête Futurlog', () => {
  it('GET sur GetShipments, en-têtes présents, ni clé ni login dans l\'URL', async () => {
    const { fetch, appels } = fauxFetch([json([commande()])]);
    await lireExpeditions(config(fetch), new Date('2026-11-01T08:30:15.123Z'));
    assert.equal(appels.length, 1);
    const { url, init } = appels[0]!;
    assert.equal(url, 'https://jws.exemple.test/v2/Order/GetShipments/BRW/2026-11-01T08:30:15');
    assert.equal(init.method, 'GET');
    assert.equal(init.body, undefined);
    const h = init.headers as Record<string, string>;
    assert.equal(h['X-FuturLog-Login'], LOGIN);
    assert.equal(h['X-FuturLog-Key'], CLE);
    assert.ok(!url.includes(CLE) && !url.includes(LOGIN));
  });

  it('encode le code marchand et refuse une date invalide sans appel', async () => {
    const { fetch, appels } = fauxFetch([json([])]);
    await lireExpeditions({ ...config(fetch), merchantCode: 'A/B' }, new Date('2026-11-01T00:00:00Z'));
    assert.match(appels[0]!.url, /GetShipments\/A%2FB\//);
    await assert.rejects(lireExpeditions(config(fetch), new Date('pas une date')), (e: ErreurFuturlog) => e.code === 'date_invalide');
    assert.equal(appels.length, 1);
  });
});

describe('forme de la réponse', () => {
  it('accepte le tableau nu et { Data, LogId } avec le même résultat', async () => {
    const a = normaliserReponse([commande()]);
    const b = normaliserReponse({ Data: [commande()], LogId: 42 });
    assert.deepEqual(a, b);
    assert.equal(a.length, 1);
  });

  it('normalise une commande complète', () => {
    const [c] = normaliserReponse([commande()]);
    assert.deepEqual(c, {
      numero: '#15400',
      etat: 'Préparée',
      codeEtat: 30,
      lignesCommande: [{ codeProduit: 'LL0000001', quantite: 2 }],
      colis: [
        {
          transporteur: 'MRE_24R',
          numeroSuivi: '1234567890',
          urlSuivi: 'https://suivi.exemple.test/1234567890',
          dateExpedition: '2026-11-03',
          etat: 'Colisé',
          codeEtat: 30,
          lignes: [{ codeProduit: 'LL0000001', quantite: 2 }],
        },
      ],
    });
  });

  it('champs absents : null, jamais une valeur inventée ; commande sans colis acceptée', () => {
    const [c] = normaliserReponse([{ OrderNumber: '#15401', Parcels: [{}] }]);
    assert.deepEqual(c, {
      numero: '#15401',
      etat: null,
      codeEtat: null,
      lignesCommande: null,
      colis: [{ transporteur: null, numeroSuivi: null, urlSuivi: null, dateExpedition: null, etat: null, codeEtat: null, lignes: null }],
    });
    assert.deepEqual(normaliserReponse([{ OrderNumber: '15402', StateCode: '25' }])[0]!.colis, []);
    assert.equal(normaliserReponse([{ OrderNumber: '15402', StateCode: '25' }])[0]!.codeEtat, 25);
  });

  it('liste omise ou vide : aucune commande modifiée', () => {
    assert.deepEqual(normaliserReponse([]), []);
    assert.deepEqual(normaliserReponse({ LogId: 1 }), []);
    assert.deepEqual(normaliserReponse({ Data: [], LogId: 1 }), []);
  });

  it('forme inconnue ou élément sans numéro : erreur, jamais de saut silencieux', () => {
    for (const mauvais of ['texte', 12, null, { Data: { OrderNumber: '1' } }, [{ State: 'x' }], [{ OrderNumber: '  ' }], [{ OrderNumber: '15 400' }], [null], [commande({ Parcels: 'x' })], [commande({ OrderLines: [3] })]]) {
      assert.throws(() => normaliserReponse(mauvais), (e: ErreurFuturlog) => e instanceof ErreurFuturlog && e.code === 'forme_inattendue');
    }
  });

  it('corps JSON illisible en HTTP 200 : erreur de forme', async () => {
    const { fetch } = fauxFetch([new Response('<html>', { status: 200 })]);
    await assert.rejects(lireExpeditions(config(fetch), new Date()), (e: ErreurFuturlog) => e.code === 'forme_inattendue');
  });
});

describe('numéros', () => {
  it('avec ou sans # donnent la même clé, les lettres sont gardées', () => {
    assert.equal(normaliserNumero('15400'), '#15400');
    assert.equal(normaliserNumero(' #15400 '), '#15400');
    assert.equal(normaliserNumero('15400bis'), '#15400BIS');
    assert.notEqual(normaliserNumero('15400BIS'), normaliserNumero('15400'));
    assert.equal(normaliserNumero(''), null);
    assert.equal(normaliserNumero('#'), null);
    assert.equal(normaliserNumero('15 400'), null);
  });

  it('indexe par #n°, accepte les deux écritures d\'OrderNumber et garde les doublons', () => {
    const lues = normaliserReponse([
      commande({ OrderNumber: '#15400' }),
      commande({ OrderNumber: '15401' }),
      commande({ OrderNumber: '15400', StateCode: 40 }),
      commande({ OrderNumber: '15400BIS' }),
    ]);
    const index = indexerParNumero(lues);
    assert.deepEqual([...index.keys()], ['#15400', '#15401', '#15400BIS']);
    assert.deepEqual(index.get('#15400')!.map((e) => e.codeEtat), [30, 40]);
    assert.equal(index.get('#15400BIS')!.length, 1);
    assert.equal(index.get('#99999'), undefined);
    assert.deepEqual(indexerParNumero([]), new Map());
  });
});

describe('erreurs Futurlog', () => {
  for (const code of ['E_UNKNOWN_USER_OR_KEY', 'E_METHOD_NOT_ALLOWED', 'E_UNKNOWN_MERCHANT']) {
    it(`${code} en HTTP 200 : erreur d'authentification distincte, sans réessai ni secret`, async () => {
      const { fetch, appels } = fauxFetch([json({ Error: { Message: `texte libre ${CLE}`, Code: code, Data: [] }, LogId: 77 })]);
      await assert.rejects(lireExpeditions(config(fetch), new Date()), (e: ErreurFuturlog) => {
        assert.ok(e instanceof ErreurAuthFuturlog);
        assert.equal(e.code, code);
        assert.equal(e.logId, 77);
        assert.ok(!e.message.includes(CLE) && !e.message.includes('texte libre'));
        return true;
      });
      assert.equal(appels.length, 1);
    });
  }

  it('autre erreur métier : ErreurFuturlog non authentification, code non sûr écarté', async () => {
    const { fetch } = fauxFetch([json({ Error: { Message: 'x', Code: 'E_UNKNOWN_ERROR' }, LogId: 5 })]);
    await assert.rejects(lireExpeditions(config(fetch), new Date()), (e: ErreurFuturlog) => {
      return e instanceof ErreurFuturlog && !(e instanceof ErreurAuthFuturlog) && e.code === 'E_UNKNOWN_ERROR' && e.logId === 5;
    });
    assert.throws(() => normaliserReponse({ Error: { Code: 'texte avec espaces' } }), (e: ErreurFuturlog) => e.code === 'inconnue');
    assert.throws(() => normaliserReponse({ Error: 'chaîne' }), (e: ErreurFuturlog) => e.code === 'inconnue');
  });

  it('HTTP 401 et 403 : erreur d\'authentification, sans réessai', async () => {
    for (const statut of [401, 403]) {
      const { fetch, appels } = fauxFetch([json({}, statut)]);
      await assert.rejects(lireExpeditions(config(fetch), new Date()), (e: ErreurFuturlog) => e instanceof ErreurAuthFuturlog && e.statut === statut);
      assert.equal(appels.length, 1);
    }
  });

  it('5xx puis succès : réessai ; Retry-After en secondes respecté', async () => {
    const { fetch, appels } = fauxFetch([json({}, 503, { 'retry-after': '0' }), json({}, 500), json([commande()])]);
    const lues = await lireExpeditions(config(fetch), new Date());
    assert.equal(lues.length, 1);
    assert.equal(appels.length, 3);
  });

  it('erreur réseau puis succès ; réseau coupé en continu : ErreurFuturlog après les réessais', async () => {
    const ok = fauxFetch([new Error('coupé'), json([])]);
    assert.deepEqual(await lireExpeditions(config(ok.fetch), new Date()), []);
    const ko = fauxFetch([new Error('coupé')]);
    await assert.rejects(lireExpeditions(config(ko.fetch), new Date()), (e: ErreurFuturlog) => e.code === 'reseau' && e.statut === 0);
    assert.equal(ko.appels.length, reessaisFuturlog.max + 1);
  });

  it('HTTP 400 : pas de réessai ; 500 persistant : erreur après les réessais', async () => {
    const a = fauxFetch([json({}, 400)]);
    await assert.rejects(lireExpeditions(config(a.fetch), new Date()), (e: ErreurFuturlog) => e.statut === 400 && e.code === 'HTTP_400');
    assert.equal(a.appels.length, 1);
    const b = fauxFetch([json({}, 500)]);
    await assert.rejects(lireExpeditions(config(b.fetch), new Date()), (e: ErreurFuturlog) => e.statut === 500);
    assert.equal(b.appels.length, reessaisFuturlog.max + 1);
  });
});

describe('lecture seule par construction', () => {
  const source = readFileSync(new URL('./futurlog.ts', import.meta.url), 'utf8');
  for (const interdit of ['Create', 'Reply', 'POST', 'PUT', 'DELETE']) {
    it(`le source ne contient pas « ${interdit} »`, () => assert.ok(!source.includes(interdit)));
  }
  it('une seule méthode HTTP : GET', () => {
    assert.deepEqual([...source.matchAll(/method:\s*'([A-Z]+)'/g)].map((m) => m[1]), ['GET']);
  });
  it('un seul chemin d\'API : GetShipments', () => {
    assert.deepEqual([...source.matchAll(/\/v2\/([A-Za-z]+\/[A-Za-z]+)/g)].map((m) => m[1]), ['Order/GetShipments']);
  });
});

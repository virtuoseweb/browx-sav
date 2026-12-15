// Déclencheur de passage avec un fetch simulé : aucun appel réseau (le fetch global est remplacé par un refus pendant chaque test).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { URL_DISPATCH, autoriseCron, corpsDispatch, jetonDeclencheur, lancerPassage } from './declencheur.ts';

const JETON = 'jeton-fictif-0123456789';
interface Appel { url: string; init: RequestInit }

function simule(reponse: (a: Appel) => Response | Promise<Response>): { fetch: typeof fetch; appels: Appel[] } {
  const appels: Appel[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const a = { url: String(url), init: init ?? {} };
    appels.push(a);
    return reponse(a);
  }) as typeof fetch;
  return { fetch: f, appels };
}

const reseauReel = globalThis.fetch;
let appelsGlobaux = 0;
beforeEach(() => {
  appelsGlobaux = 0;
  globalThis.fetch = (async () => {
    appelsGlobaux++;
    throw new Error('réseau interdit dans les tests');
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = reseauReel;
});

describe('lancer un passage (workflow_dispatch)', () => {
  it('jeton : absent, vide ou au modèle = aucun (bouton désactivé)', () => {
    for (const v of [undefined, '', '  ', 'REMPLACER_jeton']) assert.equal(jetonDeclencheur({ GITHUB_JETON_DECLENCHEUR: v }), null, String(v));
    assert.equal(jetonDeclencheur({ GITHUB_JETON_DECLENCHEUR: ` ${JETON} ` }), JETON);
  });

  it('POST sur passage.yml, en-têtes de l\'API GitHub, corps { ref: main, inputs: { mode, force: "true" } } ; 204 = accepté', async () => {
    const { fetch, appels } = simule(() => new Response(null, { status: 204 }));
    assert.equal(await lancerPassage(JETON, 'brouillon', fetch), 'accepte');
    assert.equal(appels.length, 1);
    assert.equal(appels[0]!.url, 'https://api.github.com/repos/virtuoseweb/browx-sav/actions/workflows/passage.yml/dispatches');
    assert.equal(appels[0]!.url, URL_DISPATCH);
    assert.equal(appels[0]!.init.method, 'POST');
    assert.deepEqual(appels[0]!.init.headers, {
      Authorization: `Bearer ${JETON}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json',
    });
    assert.deepEqual(JSON.parse(String(appels[0]!.init.body)), { ref: 'main', inputs: { mode: 'brouillon', force: 'true' } });
    assert.equal(String(appels[0]!.init.body), corpsDispatch('brouillon'));
    assert.ok(appels[0]!.init.signal instanceof AbortSignal, 'appel borné');
    assert.ok(!appels[0]!.url.includes(JETON), 'jamais le jeton dans l\'URL');
    assert.equal(appelsGlobaux, 0);
  });

  it('refus sûr : HTTP_n, sans le jeton ni le corps de GitHub ; 5xx, délai ou réseau : ambigu, un seul appel (jamais réessayé)', async () => {
    for (const statut of [401, 403, 404, 422]) {
      const s = simule(() => new Response(JSON.stringify({ message: `Bad credentials ${JETON}` }), { status: statut }));
      const issue = await lancerPassage(JETON, 'ombre', s.fetch);
      assert.equal(issue, `refus_HTTP_${statut}`);
      assert.ok(!issue.includes(JETON));
    }
    const panne = simule(() => new Response('', { status: 502 }));
    assert.equal(await lancerPassage(JETON, 'envoi', panne.fetch), 'ambigu');
    assert.equal(panne.appels.length, 1);
    const reseau = simule(() => { throw new TypeError(`fetch failed ${JETON}`); });
    assert.equal(await lancerPassage(JETON, 'envoi', reseau.fetch), 'ambigu');
    assert.equal(reseau.appels.length, 1);
    const lent = simule((a) => new Promise<Response>((_, rejeter) => a.init.signal?.addEventListener('abort', () => rejeter(new Error('abandon')))));
    const debut = Date.now();
    assert.equal(await lancerPassage(JETON, 'envoi', lent.fetch, 50), 'ambigu');
    assert.ok(Date.now() - debut < 1000);
    assert.equal(appelsGlobaux, 0);
  });

  it('lot L7a, relance d\'un fil : corps { mode: fil, force, fil } ; fil absent ou invalide = refus sûr, aucun appel', async () => {
    const ID = '18c2a3b4d5e6f708';
    const { fetch, appels } = simule(() => new Response(null, { status: 204 }));
    assert.equal(await lancerPassage(JETON, { mode: 'fil', fil: ID }, fetch), 'accepte');
    assert.deepEqual(JSON.parse(String(appels[0]!.init.body)), { ref: 'main', inputs: { mode: 'fil', force: 'true', fil: ID } });
    assert.equal(corpsDispatch('courant'), JSON.stringify({ ref: 'main', inputs: { mode: 'courant', force: 'true' } }));
    for (const fil of ['', '18C2A3B4D5E6F708', `${ID}0`, '18c2a3b4d5e6f70', "x', \"mode\": \"envoi"]) {
      assert.equal(await lancerPassage(JETON, { mode: 'fil', fil }, fetch), 'refus_fil_invalide', fil);
    }
    assert.equal(await lancerPassage(JETON, 'fil', fetch), 'refus_fil_invalide', 'le mode fil sans fil');
    assert.equal(appels.length, 1, 'un seul appel : celui du fil valide');
    assert.equal(appelsGlobaux, 0);
  });
});

describe('cron de Vercel (DECLENCHEUR-VERCEL-1215)', () => {
  it('planifie n’est jamais forcé ; les autres modes le restent', () => {
    assert.deepEqual(JSON.parse(corpsDispatch('planifie')), { ref: 'main', inputs: { mode: 'planifie', force: 'false' } });
    assert.equal(JSON.parse(corpsDispatch('courant')).inputs.force, 'true');
  });
  it('le secret doit exister, faire 16 caractères au moins et être exact', () => {
    const S = 'secret-de-cron-0123456789';
    assert.equal(autoriseCron(`Bearer ${S}`, S), true);
    assert.equal(autoriseCron(`Bearer ${S}x`, S), false);
    assert.equal(autoriseCron(null, S), false);
    assert.equal(autoriseCron('Bearer ', ''), false);
    assert.equal(autoriseCron('Bearer undefined', undefined), false);
    assert.equal(autoriseCron('Bearer court', 'court'), false);
  });
});

// Suivi Colis Privé (SUIVI-COLIS-1202) : parseur sur trois extraits réels réduits au tableau (aucune donnée personnelle, fixtures/colis-prive/) et
// connecteur par un faux fetch (aucun appel réseau) : une seule tentative, délai qui coupe vraiment la requête, panne rendue en issue, jamais levée.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CHEMIN_DETAIL_COLIS, lireHistoriqueColisPrive, lireSuiviColisPrive, urlDetailColis } from './colis-prive-suivi.ts';
import { faitDeSuivi } from '../core/suivi-transporteur.ts';

const fixture = (n: number): string => readFileSync(new URL(`../fixtures/colis-prive/suivi-${n}.html`, import.meta.url), 'utf8');

describe('page Colis Privé : tableau d\'historique', () => {
  it('extrait 0 : neuf lignes dans l\'ordre de la page, la plus récente en premier (remis au relais = livré, le 16/11)', () => {
    const r = lireHistoriqueColisPrive(fixture(0));
    assert.equal(r.issue, 'lu');
    if (r.issue !== 'lu') return;
    assert.deepEqual(r.evenements.map((e) => e.etape), [
      'livre', 'point_relais', 'en_livraison', 'en_transit', 'tentative_echouee', 'en_transit', 'tentative_echouee', 'pris_en_charge', 'preparation',
    ]);
    assert.deepEqual(r.evenements.map((e) => e.le).slice(0, 3), ['2026-11-16', '2026-11-13', '2026-11-13']);
    assert.deepEqual(faitDeSuivi('colis_prive', r.evenements), { source: 'colis_prive', etape: 'livre', dernierEvenementLe: '2026-11-16', livreLe: '2026-11-16' });
  });
  it('extrait 1 : une seule ligne, colis en préparation chez l\'expéditeur', () => {
    const r = lireHistoriqueColisPrive(fixture(1));
    assert.deepEqual(r, { issue: 'lu', evenements: [{ etape: 'preparation', le: '2026-11-24' }] });
  });
  it('extrait 2 : livré avec signature le 12/11, aucune phrase ni nom gardé', () => {
    const r = lireHistoriqueColisPrive(fixture(2));
    assert.equal(r.issue, 'lu');
    if (r.issue !== 'lu') return;
    assert.deepEqual(r.evenements[0], { etape: 'livre', le: '2026-11-12' });
    assert.deepEqual(Object.keys(r.evenements[0]!).sort(), ['etape', 'le']);
    assert.equal(r.evenements.length, 5);
  });
  it('tableau sans ligne : sans_ligne ; aucun tableau ou date illisible : illisible', () => {
    const vide = fixture(1).replace(/<tr\s+class="bandeauText">[\s\S]*?<\/tr>/g, '');
    assert.deepEqual(lireHistoriqueColisPrive(vide), { issue: 'sans_ligne' });
    assert.deepEqual(lireHistoriqueColisPrive('<html><body>Erreur</body></html>'), { issue: 'illisible' });
    assert.deepEqual(lireHistoriqueColisPrive(fixture(1).replace('24/11/2026', '31/02/2026')), { issue: 'illisible' });
    assert.deepEqual(lireHistoriqueColisPrive(fixture(1).replace('24/11/2026', 'hier')), { issue: 'illisible' });
  });
  it('entités HTML décodées avant la comparaison (&eacute;, &#39;)', () => {
    const html = fixture(1).replace('Votre colis est en cours de préparation par l\'expéditeur.', 'Votre colis est en cours de pr&eacute;paration par l&#39;exp&eacute;diteur.');
    assert.deepEqual(lireHistoriqueColisPrive(html), { issue: 'lu', evenements: [{ etape: 'preparation', le: '2026-11-24' }] });
  });
});

describe('connecteur Colis Privé : une tentative, délai, aucune exception', () => {
  const page = (corps: string, statut = 200, url = 'https://colisprive.com/moncolis/pages/detailColis.aspx?numColis=AB12345678'): Response => {
    const r = new Response(corps, { status: statut, headers: { 'content-type': 'text/html' } });
    Object.defineProperty(r, 'url', { value: url });
    return r;
  };
  it('URL construite depuis le n° validé seulement ; n° invalide : aucun appel', async () => {
    assert.equal(urlDetailColis('AB12345678'), `https://colisprive.com${CHEMIN_DETAIL_COLIS}?numColis=AB12345678`);
    assert.equal(urlDetailColis('AB1234&x=1'), null);
    let appels = 0;
    const f = (async () => { appels++; return page(fixture(2)); }) as typeof fetch;
    assert.deepEqual(await lireSuiviColisPrive('../../etc', { fetchImpl: f }), { issue: 'numero_invalide' });
    assert.equal(appels, 0);
  });
  it('page 200 : événements lus ; une seule requête GET, agent utilisateur de navigateur, sans cookie', async () => {
    const appels: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string | URL | Request, init?: RequestInit) => { appels.push({ url: String(url), init: init ?? {} }); return page(fixture(2)); }) as typeof fetch;
    const r = await lireSuiviColisPrive('AB12345678', { fetchImpl: f });
    assert.equal(r.issue, 'lu');
    assert.equal(appels.length, 1);
    assert.equal(appels[0]!.init.method, 'GET');
    const h = appels[0]!.init.headers as Record<string, string>;
    assert.match(h['User-Agent']!, /^Mozilla\/5\.0 /);
    assert.equal(Object.keys(h).some((k) => k.toLowerCase() === 'cookie'), false);
  });
  it('403, 500 ou redirection hors du domaine : http, une seule tentative', async () => {
    for (const rep of [page('captcha', 403), page('', 500), page(fixture(2), 200, 'https://autre.exemple.test/')]) {
      let appels = 0;
      const f = (async () => { appels++; return rep; }) as typeof fetch;
      assert.deepEqual(await lireSuiviColisPrive('AB12345678', { fetchImpl: f }), { issue: 'http' });
      assert.equal(appels, 1);
    }
  });
  it('redirection vers www.colisprive.com (cas réel, mesuré le 2026-12-02) : lue ; faux domaine qui finit pareil ou http : refusé', async () => {
    const vers = (url: string) => (async () => page(fixture(2), 200, url)) as typeof fetch;
    assert.equal((await lireSuiviColisPrive('AB12345678', { fetchImpl: vers('https://www.colisprive.com/moncolis/pages/detailColis.aspx?numColis=AB12345678') })).issue, 'lu');
    for (const u of ['https://www.colisprive.com.exemple.test/x', 'https://fauxcolisprive.com/x', 'http://www.colisprive.com/x', 'https://suivi.colisprive.com/x']) {
      assert.deepEqual(await lireSuiviColisPrive('AB12345678', { fetchImpl: vers(u) }), { issue: 'http' }, u);
    }
  });
  it('lien de Futurlog : la valeur entière de numColis part (n° suivi de chiffres), reconstruite ; tout lien douteux retombe sur le n° seul', async () => {
    const appele = async (lien: string | null): Promise<string> => {
      let vu = '';
      await lireSuiviColisPrive('AB12345678', { lien, fetchImpl: (async (u: string | URL | Request) => { vu = String(u); return page(fixture(2)); }) as typeof fetch });
      return vu;
    };
    const base = `https://colisprive.com${CHEMIN_DETAIL_COLIS}?numColis=`;
    assert.equal(await appele(`${base}AB1234567899999`), `${base}AB1234567899999`);
    assert.equal(await appele(`https://www.colisprive.com${CHEMIN_DETAIL_COLIS}?numColis=AB1234567899999`), `${base}AB1234567899999`);
    for (const douteux of [null, 'pas une url', `${base}ZZ1234567899999`, `${base}AB1234567899999&x=1`, `http://colisprive.com${CHEMIN_DETAIL_COLIS}?numColis=AB1234567899999`,
      `https://colisprive.com.exemple.test${CHEMIN_DETAIL_COLIS}?numColis=AB1234567899999`, `https://colisprive.com/autre?numColis=AB1234567899999`, `${base}AB12345678%2F..`]) {
      assert.equal(await appele(douteux), `${base}AB12345678`, String(douteux));
    }
  });
  it('panne réseau : reseau ; page sans ligne : sans_ligne', async () => {
    const panne = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;
    assert.deepEqual(await lireSuiviColisPrive('AB12345678', { fetchImpl: panne }), { issue: 'reseau' });
    const vide = (async () => page('<table class="tableHistoriqueColis"><tr class="bandeauTitre"><th>Date</th></tr></table>')) as typeof fetch;
    assert.deepEqual(await lireSuiviColisPrive('AB12345678', { fetchImpl: vide }), { issue: 'sans_ligne' });
  });
  it('délai dépassé : le signal coupe la requête qui ne répondrait jamais, issue delai', async () => {
    let coupee = false;
    const lent = ((_u: string | URL | Request, init?: RequestInit) => new Promise<Response>((_r, refuser) => {
      init?.signal?.addEventListener('abort', () => { coupee = true; refuser(new DOMException('abandon', 'AbortError')); }, { once: true });
    })) as typeof fetch;
    const debut = Date.now();
    assert.deepEqual(await lireSuiviColisPrive('AB12345678', { fetchImpl: lent, delaiMs: 30 }), { issue: 'delai' });
    assert.equal(coupee, true);
    assert.ok(Date.now() - debut < 2_000);
  });
});

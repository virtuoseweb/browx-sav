// Relevé des retours et des stocks par le vrai passage (STOCKS-RETOURS-1202) : le vrai main, le vrai stockage, une base locale jetable
// (SAV_TEST_DATABASE_URL), les vrais connecteurs Futurlog (lireRetours, lireStocks) sur un faux fetch injecté. Le relevé écrit les deux tables et la date
// de la dernière lecture réussie ; une panne des deux lectures ne fait pas échouer le passage, elle est comptée et l'écran garde le relevé d'avant.
// INVARIANT : l'adresse et la facturation de la réponse doublée n'apparaissent nulle part en base.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lecteursReels } from '../retours-stocks.ts';
import { baseDuHarnais, creneauSuivant, monde, passer } from './harnais.test.ts';
import type { BaseHarnais, Monde } from './harnais.test.ts';

process.env.SAV_CLE_HACHAGE = 'cle-de-test-fictive-de-32-caracteres-au-moins';
const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && ['localhost', '127.0.0.1'].includes(new URL(URL_BASE).hostname);

const PERSO = ['Prenomfictif', 'Nomfictif', 'rue Fictive 12', '99123', 'cliente.fictive@exemple.test', '+33600000099', 'CUST-998877', 'laposte'];
const retourBrut = (numero: string, etat: number, revenu: string | null) => ({
  OrderNumber: numero, CustomerNumber: 'CUST-998877', MerchantCarrierCode: 'COL_RET', MerchantCarrierLabel: 'Colissimo retour', State: 'x', StateCode: etat,
  CreationDateUtc: '2026-11-20T09:15:00', DateUtc: revenu, TrackingNumber: '8R000000001', TrackingUrl: 'https://www.laposte.fr/suivi?code=8R000000001&cp=99123',
  ReturnLines: [{ ProductCode: 'LL0000001', QuantityReturned: 2, QuantityReturnedDamaged: 1, ReturnReasonCode: 'R03', ReturnReasonLabel: 'Ne convient pas' }],
  Address: { FirstName: 'Prenomfictif', LastName: 'Nomfictif', Street: 'rue Fictive 12', ZipCode: '99123', Email: 'cliente.fictive@exemple.test', Phone: '+33600000099' },
  Billing: { FirstName: 'Prenomfictif', LastName: 'Nomfictif', Address1: 'rue Fictive 12', ZipCode: '99123', Email: 'cliente.fictive@exemple.test', Phone: '+33600000099' },
});
const json = (corps: unknown, statut = 200): Response => new Response(JSON.stringify(corps), { status: statut, headers: { 'content-type': 'application/json' } });

interface Appel { url: string; methode: string; corps: unknown }
function futurlog(o: { retours: () => Response; stocks: () => Response }): { fetch: typeof fetch; appels: Appel[] } {
  const appels: Appel[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    appels.push({ url: u, methode: init?.method ?? 'GET', corps: init?.body });
    if (u.includes('/v2/Order/GetReturns/')) return o.retours();
    if (u.includes('/v2/Product/GetStocks/')) return o.stocks();
    throw new Error(`appel inattendu ${u}`);
  }) as typeof fetch;
  return { fetch: f, appels };
}

// Le monde du harnais, plus les lecteurs réels de Futurlog sur la configuration du passage (env factice de main) et ce faux fetch.
const avecLogistique = (m: Monde, f: typeof fetch): Monde => ({
  ...m, deps: { ...m.deps, logistique: (c) => lecteursReels({ baseUrl: c.FUTURLOG_API_BASE_URL, merchantCode: c.FUTURLOG_MERCHANT_CODE, login: c.FUTURLOG_LOGIN, apiKey: c.FUTURLOG_API_KEY, fetch: f }) },
});

describe('relevé des retours et des stocks par le vrai passage', { skip: locale ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let h: BaseHarnais;
  before(async () => {
    h = await baseDuHarnais(URL_BASE!);
    await h.horloge.aller(new Date('2026-12-01T06:00:00Z'));
  });
  after(async () => { await h?.fermer(); });
  const comptes = async (id: number | null) => ((await h.sql`select statut, comptes from passages where id = ${id}`)[0] ?? {}) as { statut: string; comptes: Record<string, number> };

  it('lecture réussie : retours et stocks gardés, date de lecture, comptes du passage ; GetReturns en GET sur 90 jours, GetStocks en POST `{}` ; rien de la cliente en base', async () => {
    const ff = futurlog({
      retours: () => json({ Data: [retourBrut('29701', 300, '2026-11-26T14:02:31'), retourBrut('29702', 200, null)], LogId: 1 }),
      stocks: () => json({ Data: [{ Code: 'LL0000001', AvailableQuantity: 0, ReservedQuantity: 2, BatchesStock: [] }, { Code: 'LL0000002', AvailableQuantity: 40, ReservedQuantity: 0 }] }),
    });
    await h.horloge.aller(creneauSuivant(new Date(), 11));
    const t = new Date();
    const r = await passer(h, avecLogistique(monde(h, {}), ff.fetch));
    assert.equal(r.code, 0, r.journal.slice(-3).join(' | '));
    const p = await comptes(r.passageId);
    assert.equal(p.statut, 'reussi');
    assert.deepEqual([p.comptes.retours_futurlog_lus, p.comptes.stocks_futurlog_lus], [2, 2]);
    assert.deepEqual(ff.appels.map((a) => [a.methode, a.url.replace(/\/[0-9T:-]{19}$/, '/<depuis>'), a.corps]), [
      ['GET', 'https://futurlog.invalid/v2/Order/GetReturns/valeur-fictive-futurlog_merchant_code/<depuis>', undefined],
      ['POST', 'https://futurlog.invalid/v2/Product/GetStocks/valeur-fictive-futurlog_merchant_code', '{}'],
    ]);
    const depuis = new Date(`${/\/([0-9T:-]{19})$/.exec(ff.appels[0]!.url)![1]}Z`);
    assert.ok(Math.abs(t.getTime() - depuis.getTime() - 90 * 86_400_000) < 120_000, depuis.toISOString());
    const retours = await h.sql`select commande, etat_code, revenu_le from retours_futurlog order by commande`;
    assert.deepEqual(retours.map((x) => [x.commande, x.etat_code, x.revenu_le === null]), [['#29701', 300, false], ['#29702', 200, true]]);
    const stocks = await h.sql`select code, disponible from stocks_futurlog order by code`;
    assert.deepEqual(stocks.map((x) => [x.code, x.disponible]), [['LL0000001', 0], ['LL0000002', 40]]);
    const curseurs = await h.sql`select cle from curseurs where cle like 'futurlog:%' order by cle`;
    assert.deepEqual(curseurs.map((x) => x.cle), ['futurlog:retours', 'futurlog:stocks']);
    const tout = JSON.stringify([...await h.sql`select to_jsonb(r) as j from retours_futurlog r`, ...await h.sql`select to_jsonb(s) as j from stocks_futurlog s`, p.comptes]);
    for (const x of PERSO) assert.ok(!tout.includes(x), x);
    const journal = r.journal.join('\n');
    for (const x of PERSO) assert.ok(!journal.includes(x), `journal : ${x}`);
  });

  it('GetReturns en 500 et GetStocks coupé : passage réussi, pannes comptées, relevé d\'avant gardé avec sa date', async () => {
    const [avant] = await h.sql`select valeur from curseurs where cle = 'futurlog:stocks'`;
    const ff = futurlog({ retours: () => json({}, 500), stocks: () => { throw new Error('coupé'); } });
    await h.horloge.aller(creneauSuivant(new Date(), 19));
    const r = await passer(h, avecLogistique(monde(h, {}), ff.fetch));
    assert.equal(r.code, 0, r.journal.slice(-3).join(' | '));
    const p = await comptes(r.passageId);
    assert.equal(p.statut, 'reussi');
    assert.deepEqual([p.comptes.retours_futurlog_echec_HTTP_500, p.comptes.stocks_futurlog_echec_reseau], [1, 1]);
    assert.equal(p.comptes.retours_futurlog_lus, undefined);
    assert.equal(ff.appels.length, 4, 'un appel et un réessai par lecture');
    const [n] = await h.sql`select (select count(*)::int from retours_futurlog) as r, (select count(*)::int from stocks_futurlog) as s`;
    assert.deepEqual([n!.r, n!.s], [2, 2]);
    const [apres] = await h.sql`select valeur from curseurs where cle = 'futurlog:stocks'`;
    assert.equal(apres!.valeur, avant!.valeur);
  });

  it('les dépendances réelles branchent les lecteurs sur la configuration Futurlog du passage, comme l\'écriture', () => {
    const source = readFileSync(new URL('../passage.ts', import.meta.url), 'utf8');
    const reelles = source.slice(source.indexOf('export const DEPS_PASSAGE_REELLES'), source.indexOf('function passageManuelsSeuls('));
    assert.match(reelles, /logistique: \(c\) => lecteursReels\(\s*\{ baseUrl: c\.FUTURLOG_API_BASE_URL, merchantCode: c\.FUTURLOG_MERCHANT_CODE, login: c\.FUTURLOG_LOGIN, apiKey: c\.FUTURLOG_API_KEY \},\s*\{ handle: c\.SHOPIFY_STORE_HANDLE, clientId: c\.SHOPIFY_CLIENT_ID, clientSecret: c\.SHOPIFY_CLIENT_SECRET, version: c\.SHOPIFY_API_VERSION \},\s*\),/);
    assert.match(source, /retoursStocksDuPassage\(base\.db, \{ rejeu, fil: filCible, campagne: campagneCible \}, d\.logistique\?\.\(config\) \?\? null, new Date\(\), \{ id: passageId, versionRouteur \}\)/);
  });
});

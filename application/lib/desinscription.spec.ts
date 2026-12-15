// Désinscription marketing (lot M1) : la logique de la route publique POST /desinscription/<jeton>/confirmer (lib/desinscription.ts) sur une base
// Postgres locale jetable (M1_TEST_DATABASE_URL ; sans elle, le bloc base saute) et le matcher du proxy (route publique, sans session).
// Données fictives.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { sql } from 'drizzle-orm';
import { traiterDesinscription } from './desinscription.ts';
import { readFileSync } from 'node:fs';
import { jetonDesinscription } from '../../core/marketing.ts';
import { hacherDemandeur, ouvrir } from '../../store/db.ts';
import { appliquerMigrations } from '../../store/migrer.ts';
import { creerBrouillon } from '../../store/marketing.ts';
import { marketingDestinataires, marketingOppositions } from '../../store/schema-marketing.ts';

process.env.SAV_CLE_HACHAGE ??= 'cle-de-hachage-du-test-desinscription-0123456789';

describe('proxy : la désinscription est publique, le reste reste gardé', () => {
  // proxy.ts charge next-auth (hors node --test) : le matcher est lu dans son source. Sa partie entre parenthèses se lit comme une expression régulière.
  const matcher = JSON.parse(`"${/matcher: \['([^']+)'\]/.exec(readFileSync(new URL('../proxy.ts', import.meta.url), 'utf8'))![1]!}"`) as string;
  const garde = new RegExp(`^${matcher.replace('/((?!', '/(?!(?:').replace(').*)', ')).*')}$`);
  it('sans proxy : /desinscription/<jeton> et son POST ; avec proxy : /marketing, /desinscription seul ou prolongé, la page d’accueil', () => {
    for (const p of ['/desinscription/1.abc', '/desinscription/1.abc/confirmer', '/connexion', '/api/auth/session', '/api/cron/passage']) assert.ok(!garde.test(p), p);
    for (const p of ['/marketing', '/marketing/campagnes/1', '/desinscription', '/desinscriptionx/1', '/', '/reglages', '/api/cron/passagex', '/api/cron/passage/x', '/api/cron/autre']) assert.ok(garde.test(p), p);
  });
});

const URL_BASE = process.env.M1_TEST_DATABASE_URL;
const locale = URL_BASE !== undefined && /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(URL_BASE);
describe('POST /desinscription/<jeton>/confirmer sur base réelle', { skip: locale ? false : 'M1_TEST_DATABASE_URL absente ou non locale' }, () => {
  let b: ReturnType<typeof ouvrir>;
  let id = 0;
  const adresse = 'cliente.desinscription@exemple.test';
  before(async () => {
    b = ouvrir(URL_BASE!);
    await appliquerMigrations(b.db);
  });
  after(async () => { await b.fermer(); });
  beforeEach(async () => {
    await b.db.execute(sql`truncate marketing_destinataires, marketing_campagnes, marketing_oppositions restart identity cascade`);
    const c = await creerBrouillon(b.db, { role: 'admin', auteur: 'admin@exemple.test', liste: 'reachat', intitule: 'Essai', sujet: 'Essai', contenu: 'Bonjour' });
    assert.ok(c.ok);
    const [d] = await b.db.insert(marketingDestinataires).values({ campagneId: c.id, clientShopify: '42', empreinte: hacherDemandeur(adresse), rang: 0 }).returning({ id: marketingDestinataires.id });
    id = d!.id;
  });
  const poster = (jeton: string, corps = '') => traiterDesinscription(new Request(`http://localhost/desinscription/${jeton}/confirmer`, {
    method: 'POST', body: corps, headers: { 'content-type': 'application/x-www-form-urlencoded' },
  }), jeton, () => b.db);
  const oppositions = async () => (await b.db.select().from(marketingOppositions)).map((o) => [o.empreinte, o.source]);

  it('bouton de la page : opposition écrite, 303 vers la page « c’est fait » ; rejouer ne change rien (idempotent)', async () => {
    const jeton = jetonDesinscription(id);
    const r = await poster(jeton);
    assert.deepEqual([r.status, r.headers.get('location')], [303, `/desinscription/${jeton}?fait=1`]);
    assert.ok(!String(r.headers.get('location')).includes('exemple.test'), 'jamais l’adresse dans l’URL');
    assert.deepEqual(await oppositions(), [[hacherDemandeur(adresse), 'lien']]);
    const deux = await poster(jeton, 'List-Unsubscribe=One-Click');
    assert.equal(deux.status, 200);
    assert.deepEqual(await oppositions(), [[hacherDemandeur(adresse), 'lien']], 'la première désinscription reste, une seule ligne');
  });

  it('un clic des messageries (RFC 8058) : 200, source « un_clic »', async () => {
    const r = await poster(jetonDesinscription(id), 'List-Unsubscribe=One-Click');
    assert.deepEqual([r.status, await r.text()], [200, 'Désinscription enregistrée.']);
    assert.deepEqual(await oppositions(), [[hacherDemandeur(adresse), 'un_clic']]);
  });

  it('jeton falsifié, tronqué ou d’un autre id : 400 AVANT la base ; destinataire inconnu bien signé : même réponse qu’un connu, rien d’écrit', async () => {
    const jeton = jetonDesinscription(id);
    const sansBase = () => { throw new Error('la base ne doit pas être lue'); };
    for (const faux of [`${id + 1}.${jeton.split('.')[1]}`, jeton.slice(0, -1), 'abc', `${jeton}0`]) {
      const r = await traiterDesinscription(new Request('http://localhost/x', { method: 'POST', body: 'List-Unsubscribe=One-Click' }), faux, sansBase);
      assert.equal(r.status, 400, faux);
    }
    const inconnu = await poster(jetonDesinscription(999_999));
    assert.deepEqual([inconnu.status, inconnu.headers.get('location')], [303, `/desinscription/${jetonDesinscription(999_999)}?fait=1`]);
    assert.deepEqual(await oppositions(), []);
  });

  it('base en panne : 503, jamais « c’est fait »', async () => {
    const r = await traiterDesinscription(new Request('http://localhost/x', { method: 'POST', body: '' }), jetonDesinscription(id), () => { throw new Error('base'); });
    assert.equal(r.status, 503);
  });
});

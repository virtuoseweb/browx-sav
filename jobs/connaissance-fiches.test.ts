// Relevé des fiches (lot K1) par le chemin réel : vrai connecteur (connectors/shopify-fiches.ts), faux fetch Shopify, base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées). Données synthétiques, aucune donnée de cliente, aucun appel réseau.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { reessaisShopify } from '../connectors/shopify.ts';
import type { ConfigShopify } from '../connectors/shopify.ts';
import { modifierInformation, ecarterInformation } from '../store/connaissance.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { CLE_CURSEUR_FICHES, FICHES_FRAICHEUR_MS, main, releverFiches } from './connaissance-fiches.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-19T10:00:00Z');

interface ProduitFactice { id: number; titre: string; type: string | null; description: string; url: string | null; variantes: number; prix?: string }
interface Faux { config: ConfigShopify; produits: ProduitFactice[]; compte: { count: number; precision: string } | null; appels: { nom: string; query: string; apres: unknown }[]; cout: number }

function fauxShopify(produits: ProduitFactice[]): Faux {
  const f: Faux = { produits, compte: null, appels: [], cout: 420, config: { handle: 'boutique-fictive', clientId: 'id', clientSecret: 'secret', version: '2026-07' } };
  const json = (corps: unknown) => new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });
  const extensions = () => ({ cost: { requestedQueryCost: f.cout, actualQueryCost: 50, throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 1900, restoreRate: 100 } } });
  f.config.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).includes('/oauth/access_token')) return json({ access_token: 'jeton-factice', expires_in: 86399, scope: 'read_products' });
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
    const nom = /^query (\w+)/.exec(query)?.[1] ?? '?';
    f.appels.push({ nom, query, apres: variables.apres });
    if (nom === 'CompteProduits') return json({ data: { productsCount: f.compte ?? { count: f.produits.length, precision: 'EXACT' } }, extensions: extensions() });
    if (nom === 'FichesProduits') {
      const debut = typeof variables.apres === 'string' ? Number(variables.apres.slice(1)) : 0;
      const tranche = f.produits.slice(debut, debut + 10);
      const suite = debut + 10 < f.produits.length;
      return json({
        data: { products: {
          nodes: tranche.map((p) => ({
            id: `gid://shopify/Product/${p.id}`, title: p.titre, handle: `p-${p.id}`, productType: p.type, vendor: 'Brow.X', tags: [], status: 'ACTIVE',
            updatedAt: '2026-11-18T10:00:00Z', onlineStoreUrl: p.url, description: p.description,
            variants: { nodes: Array.from({ length: Math.min(p.variantes, 25) }, (_, k) => ({ title: `Teinte ${k}`, sku: null, selectedOptions: [] })), pageInfo: { hasNextPage: p.variantes > 25 } },
          })),
          pageInfo: { hasNextPage: suite, endCursor: suite ? `c${debut + 10}` : null },
        } },
        extensions: extensions(),
      });
    }
    return json({ errors: [{ message: 'inconnu' }] });
  }) as typeof fetch;
  return f;
}

const produits = (n: number): ProduitFactice[] => Array.from({ length: n }, (_, k) => ({
  id: 1000 + k, titre: `Produit ${k}`, type: k % 2 === 0 ? 'Kits' : 'Lotions', description: `Description du produit ${k}. Pour les sourcils.`,
  url: `https://boutique.exemple.test/products/p-${k}`, variantes: 2,
}));

describe('relevé des fiches Shopify sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const ouvrirFiches = () => base.sql`insert into parametres (cle, valeur) values ('connaissance_fiches_actives', 'oui') on conflict (cle) do update set valeur = 'oui'`;
  const lignes = () => base.sql<{ produit_id: string; etat: string; version: number; produit_en_ligne: boolean; produit_retire_le: Date | null; fiche_changee_le: Date | null; reponse: string }[]>`
    select produit_id, etat, version, produit_en_ligne, produit_retire_le, fiche_changee_le, reponse from connaissance_entrees where origine = 'fiche_shopify' order by produit_id`;
  before(() => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    reessaisShopify.max = 0;
    reessaisShopify.attenteBaseMs = 0;
    await base.sql`truncate reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions cascade`;
    await base.sql`delete from curseurs where cle = ${CLE_CURSEUR_FICHES}`;
    await base.sql`delete from parametres where cle = 'connaissance_fiches_actives'`;
  });
  after(async () => { await base?.fermer(); });

  it('coupé par défaut : aucun appel à Shopify, rien d’écrit', async () => {
    const f = fauxShopify(produits(3));
    const b = await releverFiches({ db: base.db, config: f.config, jeton: 'j', maintenant: MAINTENANT, journal: () => {} });
    assert.equal(b.etat, 'coupe');
    assert.equal(f.appels.length, 0);
    assert.equal((await lignes()).length, 0);
  });

  it('CLI coupé : ni jeton ni lecture (réglage lu avant obtenirJeton)', async () => {
    const appels: string[] = [];
    const fetchOrigine = globalThis.fetch;
    globalThis.fetch = (async (u: string | URL | Request) => { appels.push(String(u)); throw new Error('aucun appel attendu'); }) as typeof fetch;
    try {
      const code = await main([], { DATABASE_URL: URL_BASE!, SHOPIFY_STORE_HANDLE: 'boutique-fictive', SHOPIFY_CLIENT_ID: 'i', SHOPIFY_CLIENT_SECRET: 's', SHOPIFY_API_VERSION: '2026-07' });
      assert.equal(code, 0);
    } finally { globalThis.fetch = fetchOrigine; }
    assert.deepEqual(appels, []);
  });

  it('pagination complète (23 produits, 3 pages), compte égal : 23 créées À vérifier, coût demandé relu, curseur posé, gammes comptées', async () => {
    await ouvrirFiches();
    const liste = produits(23);
    liste[4] = { ...liste[4]!, url: null, variantes: 30, description: 'En cas d’irritation, rincez. Contient des ingrédients doux.' };
    const f = fauxShopify(liste);
    const b = await releverFiches({ db: base.db, config: f.config, jeton: 'j', maintenant: MAINTENANT, journal: () => {} });
    assert.equal(b.etat, 'ecrit');
    assert.equal(f.appels.filter((a) => a.nom === 'FichesProduits').length, 3);
    assert.equal(b.coutDemande, 420);
    assert.ok(b.coutDemande! <= 1000);
    assert.equal(b.issues.creee, 23);
    assert.equal(b.declinaisonsTronquees, 1);
    assert.deepEqual(b.parGamme.Kits, { fiches: 12, refusees: 0, sensibles: 1, listeSensible: 1 });
    const l = await lignes();
    assert.equal(l.length, 23);
    assert.ok(l.every((x) => x.etat === 'proposee' && x.version === 1));
    const cinq = l.find((x) => Number(x.produit_id) === 1004)!;
    assert.equal(cinq.produit_en_ligne, false);
    assert.match(cinq.reponse, /et d’autres déclinaisons\.$/);
    const [c] = await base.sql`select valeur from curseurs where cle = ${CLE_CURSEUR_FICHES}`;
    assert.equal(c!.valeur, MAINTENANT.toISOString());
    // Aucun prix ni stock demandé à Shopify.
    assert.ok(f.appels.every((a) => !/price|inventory|cost\b|amount/i.test(a.query)));
  });

  it('écart avec productsCount, compte non exact, lecture incomplète : rien n’est écrit, curseur inchangé', async () => {
    await ouvrirFiches();
    const f = fauxShopify(produits(12));
    f.compte = { count: 13, precision: 'EXACT' };
    assert.equal((await releverFiches({ db: base.db, config: f.config, jeton: 'j', maintenant: MAINTENANT, journal: () => {} })).etat, 'ecart');
    f.compte = { count: 12, precision: 'AT_LEAST' };
    assert.equal((await releverFiches({ db: base.db, config: f.config, jeton: 'j', maintenant: MAINTENANT, journal: () => {} })).etat, 'compte_non_exact');
    f.compte = null;
    const coupe = new AbortController();
    coupe.abort();
    assert.equal((await releverFiches({ db: base.db, config: f.config, jeton: 'j', maintenant: MAINTENANT, signal: coupe.signal, journal: () => {} })).etat, 'incomplet');
    assert.equal((await lignes()).length, 0);
    assert.equal((await base.sql`select 1 from curseurs where cle = ${CLE_CURSEUR_FICHES}`).length, 0);
  });

  it('fraîcheur 24 h ; fiche inchangée : aucune version ; changée : relue À vérifier ; après l’équipe : texte gardé ; écartée jamais rétablie ; absente : retirée', async () => {
    await ouvrirFiches();
    const liste = produits(4);
    const f = fauxShopify(liste);
    await releverFiches({ db: base.db, config: f.config, jeton: 'j', maintenant: MAINTENANT, journal: () => {} });
    const appels = f.appels.length;
    assert.equal((await releverFiches({ db: base.db, config: f.config, jeton: 'j', maintenant: new Date(MAINTENANT.getTime() + FICHES_FRAICHEUR_MS - 1), journal: () => {} })).etat, 'frais');
    assert.equal(f.appels.length, appels);
    // Équipe : vérifie la 0, modifie la 1, écarte la 2.
    const [e0, e1, e2] = await base.sql<{ id: number; empreinte: string; sujet: string; question: string; sources: [] }[]>`
      select id, empreinte, sujet, question, sources from connaissance_entrees order by produit_id limit 3`;
    await base.sql`update connaissance_entrees set etat = 'verifiee', verifiee_par = 'myriam@exemple.test', verifiee_le = now() where id = ${e0!.id}`;
    await modifierInformation(base.db, {
      id: e1!.id, empreinteVue: e1!.empreinte, auteur: 'myriam@exemple.test', sujet: e1!.sujet, question: e1!.question, reponse: 'Texte de l’équipe.', sources: e1!.sources,
    });
    await ecarterInformation(base.db, { id: e2!.id, empreinteVue: e2!.empreinte, auteur: 'myriam@exemple.test' });
    // Toutes les fiches changent ; le produit 3 disparaît de la boutique.
    f.produits = liste.slice(0, 3).map((p) => ({ ...p, description: `${p.description} Nouveau texte.` }));
    const b = await releverFiches({ db: base.db, config: f.config, jeton: 'j', maintenant: new Date(MAINTENANT.getTime() + FICHES_FRAICHEUR_MS + 1), journal: () => {} });
    assert.deepEqual([b.issues.relue, b.issues.changee_apres_equipe, b.issues.ecartee_changee, b.retires], [1, 1, 1, 1]);
    const l = await lignes();
    assert.deepEqual(l.map((x) => [x.etat, x.version]), [['proposee', 2], ['proposee', 2], ['ecartee', 2], ['proposee', 1]]);
    assert.match(l[0]!.reponse, /Nouveau texte/);
    assert.equal(l[1]!.reponse, 'Texte de l’équipe.');
    assert.ok(l[1]!.fiche_changee_le !== null && l[2]!.fiche_changee_le !== null);
    assert.ok(l[3]!.produit_retire_le !== null);
    // Relu sans changement : aucune version de plus.
    const versions = Number((await base.sql`select count(*) from connaissance_versions`)[0]!.count);
    await releverFiches({ db: base.db, config: f.config, jeton: 'j', maintenant: MAINTENANT, forcer: true, journal: () => {} });
    assert.equal(Number((await base.sql`select count(*) from connaissance_versions`)[0]!.count), versions);
  });
});

describe('connecteur des fiches : forme', () => {
  it('une seule retouche de connectors/shopify.ts (quatre exports) ; le passage n’importe pas shopify-fiches', () => {
    const passage = readFileSync(new URL('./passage.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(passage, /shopify-fiches/);
    const fiches = readFileSync(new URL('../connectors/shopify-fiches.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(fiches, /price|inventory|unitCost/i);
    assert.match(fiches, /products\(first: \$\{PRODUITS_PAR_PAGE_FICHES\}/);
  });
});

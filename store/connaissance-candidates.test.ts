// KB-CANDIDATES-1126 sur Postgres réel jetable (SAV_TEST_DATABASE_URL ; ignoré sans elle, base migrée par store/migrer.ts) : candidates de la réponse
// tirée de la base. En ombre (jeu `confirme`, drapeau `ombre`), TOUTES les fiches générales admissibles (origine `equipe`, sans produit) sont montrées,
// même sans aucun mot commun avec la question, en plus des 8 fiches classées comme avant ; hors ombre, les vérifiées seules ; plafond GENERALES_MAX,
// les plus récemment modifiées d'abord ; ordre déterministe ; borne de reponses_base.entrees (migration 0074). Données synthétiques.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import { candidates, creerInformation, depotBase, ecrireReponseBase, semerFichesGenerales, verifierInformation } from './connaissance.ts';
import { CANDIDATES_MAX, ENTREES_MAX, GENERALES_MAX } from '../core/connaissance-controle.ts';
import { FICHES_GENERALES } from '../core/connaissance-generales.ts';

const URL_BASE = process.env.SAV_TEST_DATABASE_URL;
const CANARIES = 'Livrez-vous aux îles Canaries et aux îles Baléares ?';
const EQUIPE = 'equipe@exemple.test';
const LETTRES ='abcdefghijklmnopqrstuvwxyz';
const nomDe = (i: number): string => `${LETTRES[Math.floor(i / 26) % 26]}${LETTRES[i % 26]}`; // jamais cinq chiffres de suite (CHECK question)

describe('candidates élargies aux fiches générales (base réelle)', { skip: URL_BASE === undefined ? 'SAV_TEST_DATABASE_URL absente : base jetable requise' : false }, () => {
  let base: ReturnType<typeof ouvrir>;
  before(() => { base = ouvrir(URL_BASE!); });
  after(async () => { await base?.fermer(); });

  const shopify = async (n: number) => {
    for (let i = 0; i < n; i++) {
      await creerInformation(base.db, {
        origine: 'fiche_shopify', sujet: 'Sérums', produitId: 9000 + i, produitTitre: `Sérum ${nomDe(i)}`, produitEnLigne: true, empreinteFiche: 'f'.repeat(64),
        question: `Que contient et à quoi sert le sérum ${nomDe(i)} ?`, reponse: `Le sérum ${nomDe(i)} nourrit les cils. Sérum sérum sérum.`,
        sources: [{ type: 'shopify', url: `https://boutique.exemple.test/products/serum-${nomDe(i)}`, titre: `Sérum ${nomDe(i)}`, lu_le: '2026-11-26T10:00:00.000Z' }],
        auteur: EQUIPE, etat: 'verifiee',
      });
    }
  };

  beforeEach(async () => {
    await base.sql`truncate appels_ia, reponses_base, connaissance_versions, connaissance_entrees, connaissance_questions restart identity cascade`;
    await semerFichesGenerales(base.db, FICHES_GENERALES);
    await shopify(12);
  });

  it('ombre : toutes les fiches générales (même sans mot commun), par id croissant, puis 8 fiches Shopify classées, le produit nommé en tête', async () => {
    const [nomme] = await base.sql`select id, produit_id from connaissance_entrees where produit_id = 9011`;
    const l = await candidates(base.db, { mots: ['canaries', 'serum'], produitIds: [9011], jeu: 'confirme', ombre: true, limite: CANDIDATES_MAX });
    const generales = l.filter((c) => c.generale === true);
    const classees = l.filter((c) => c.generale !== true);
    assert.equal(generales.length, FICHES_GENERALES.length);
    assert.deepEqual(generales.map((c) => c.id), [...generales.map((c) => c.id)].sort((a, b) => a - b));
    assert.ok(generales.every((c) => c.origine === 'equipe' && c.produitId === null && c.etat === 'proposee'));
    assert.equal(classees.length, CANDIDATES_MAX);
    assert.ok(classees.every((c) => c.origine === 'fiche_shopify'), JSON.stringify(classees.map((c) => c.question)));
    assert.equal(classees[0]!.id, nomme!.id, 'produit nommé d\'abord');
    assert.equal(l.findIndex((c) => c.generale !== true), generales.length, 'générales d\'abord, classées ensuite');
    // Aucun mot commun : la fiche des Canaries est candidate pour une question qui ne parle que de sérum.
    const sansMot = await candidates(base.db, { mots: ['serum'], produitIds: [], jeu: 'confirme', ombre: true, limite: CANDIDATES_MAX });
    assert.ok(sansMot.some((c) => c.question === CANARIES && c.generale === true));
    assert.equal(sansMot.filter((c) => c.generale !== true).length, CANDIDATES_MAX);
    // Une générale que le plein texte classe en tête (« canaries », « livraison ») ne prend jamais une des 8 places ni n'apparaît deux fois.
    for (const mots of [['canaries'], ['livraison', 'commande', 'canaries', 'serum']]) {
      const m = await candidates(base.db, { mots, produitIds: [], jeu: 'confirme', ombre: true, limite: CANDIDATES_MAX });
      assert.equal(new Set(m.map((c) => c.id)).size, m.length, JSON.stringify(mots));
      assert.ok(m.filter((c) => c.generale !== true).every((c) => c.origine === 'fiche_shopify'), JSON.stringify(mots));
    }
    // Le dépôt marque les deux groupes (bloc stable, mesure des « À vérifier ») ; ordre déterministe d'un appel à l'autre.
    const depot = depotBase(base.db, async () => true);
    const d = { mots: ['canaries', 'serum'], produitIds: [9011], jeu: 'confirme' as const, ombre: true, limite: CANDIDATES_MAX };
    const [a, b] = [await depot.candidates(d), await depot.candidates(d)];
    assert.deepEqual(a.map((c) => c.id), b.map((c) => c.id));
    assert.deepEqual(a.map((c) => c.id), l.map((c) => c.id));
    assert.equal(a.filter((c) => c.generale === true && c.proposee === true).length, FICHES_GENERALES.length);
  });

  it('hors ombre : jamais une fiche « À vérifier » ; une fiche générale vérifiée est toujours montrée (jeu confirme et auto), même sans mot commun', async () => {
    for (const d of [{ jeu: 'confirme' as const }, { jeu: 'auto' as const }, { jeu: 'auto' as const, ombre: true }]) {
      const l = await candidates(base.db, { mots: ['canaries', 'serum'], produitIds: [], limite: CANDIDATES_MAX, ...d });
      assert.ok(!l.some((c) => c.etat === 'proposee' && c.origine === 'equipe'), JSON.stringify(d));
      assert.equal(l.filter((c) => c.generale === true).length, 0, JSON.stringify(d));
      assert.equal(l.length, CANDIDATES_MAX, JSON.stringify(d));
    }
    const [f] = await base.sql`select id, empreinte from connaissance_entrees where question = ${CANARIES}`;
    await verifierInformation(base.db, { id: f!.id, empreinteVue: f!.empreinte, auteur: EQUIPE });
    for (const jeu of ['confirme', 'auto'] as const) {
      const l = await candidates(base.db, { mots: ['serum'], produitIds: [], jeu, limite: CANDIDATES_MAX });
      assert.deepEqual(l.filter((c) => c.generale === true).map((c) => c.id), [f!.id], jeu);
      assert.equal(l.filter((c) => c.generale !== true).length, CANDIDATES_MAX, jeu);
    }
  });

  it('plafond GENERALES_MAX : les plus récemment modifiées d\'abord, les plus anciennes hors du bloc ; une fiche avec produit reste classée', async () => {
    const ajoutees = GENERALES_MAX + 6 - FICHES_GENERALES.length; // total = GENERALES_MAX + 5 quel que soit le nombre de fiches semées
    for (let i = 0; i < ajoutees; i++) {
      await creerInformation(base.db, { origine: 'equipe', sujet: 'Divers', question: `Question générale ${nomDe(i)} de la boutique ?`, reponse: `Réponse générale ${nomDe(i)}.`, sources: [], auteur: EQUIPE });
    }
    const anciennes = await base.sql`update connaissance_entrees set modifie_le = now() - interval '30 days'
      where id in (select id from connaissance_entrees where origine = 'equipe' and question <> ${CANARIES} order by id limit 5) returning id`;
    await base.sql`update connaissance_entrees set produit_id = 9500, produit_titre = 'Sérum zz' where question = ${CANARIES}`;
    const [total] = await base.sql`select count(*)::int as n from connaissance_entrees where origine = 'equipe' and produit_id is null`;
    assert.equal(total!.n, FICHES_GENERALES.length + ajoutees - 1);
    assert.ok(total!.n > GENERALES_MAX);
    const l = await candidates(base.db, { mots: ['tortue'], produitIds: [9500], jeu: 'confirme', ombre: true, limite: CANDIDATES_MAX });
    const generales = l.filter((c) => c.generale === true);
    assert.equal(generales.length, GENERALES_MAX);
    const exclues = new Set(anciennes.map((x) => x.id as number));
    assert.equal(total!.n - GENERALES_MAX, exclues.size);
    assert.equal(generales.filter((c) => exclues.has(c.id)).length, 0, 'les cinq plus anciennes hors du bloc');
    assert.deepEqual(l.filter((c) => c.generale !== true).map((c) => c.question), [CANARIES], 'fiche de l\'équipe avec produit : classée, pas générale');
  });

  it('migration 0074 : reponses_base.entrees accepte ENTREES_MAX informations, refuse une de plus', async () => {
    const ids = Array.from({ length: ENTREES_MAX }, (_, i) => i + 1);
    const ligne = (entrees: number[], rang: number) => ({ chemin: 'ombre' as const, jeu: 'confirme' as const, issue: 'non_couverte' as const, entrees, simulation: { filId: 'kbc', rang, versionOmbre: 'v' } });
    assert.ok(await ecrireReponseBase(base.db, ligne(ids, 1)) > 0);
    await assert.rejects(ecrireReponseBase(base.db, ligne([...ids, ENTREES_MAX + 1], 2)), (e: unknown) => /reponses_base_entrees/.test(String((e as { cause?: unknown }).cause)));
  });
});

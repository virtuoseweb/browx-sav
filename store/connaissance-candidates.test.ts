// KB-PERTINENCE-1202 (décision 43) sur Postgres réel jetable (SAV_TEST_DATABASE_URL ; ignoré sans elle, base migrée par store/migrer.ts) : candidates de la
// réponse tirée de la base. Les fiches générales admissibles (origine `equipe`, sans produit) sont CLASSÉES par pertinence (union des mots, rang, au plus
// GENERALES_CLASSEES_MAX) en plus des 8 fiches classées ; hors ombre, les vérifiées seules ; aucun mot commun, aucune fiche générale ; recherche en français
// (pluriels, accents) ; ordre déterministe ; borne de reponses_base.entrees (migration 0074). Données synthétiques.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ouvrir } from './db.ts';
import { candidates, creerInformation, depotBase, ecrireReponseBase, fichesGeneralesConnues, relireFichesSemees, semerFichesGenerales, verifierInformation } from './connaissance.ts';
import { CANDIDATES_MAX, ENTREES_MAX, GENERALES_CLASSEES_MAX, GENERALES_MAX, motsPlies } from '../core/connaissance-controle.ts';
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

  // Décision du 2026-12-15 : seule une fiche « Vérifiée » est candidate ; les fiches semées et créées ici le sont d'abord « À vérifier ».
  const validerGenerales = async () => { await base.sql`update connaissance_entrees set etat = 'verifiee', verifiee_par = 'equipe@exemple.test', verifiee_le = now() where origine = 'equipe' and produit_id is null`; };
  const generale = (question: string, reponse: string) => creerInformation(base.db, { origine: 'equipe', sujet: 'Divers', question, reponse, sources: [], auteur: EQUIPE });
  const generalesDe = async (mots: string[], d: { jeu?: 'confirme' | 'auto'; ombre?: boolean } = { ombre: true }) =>
    (await candidates(base.db, { mots, produitIds: [], jeu: 'confirme', limite: CANDIDATES_MAX, ...d })).filter((c) => c.generale === true);

  it('ombre : seules les fiches générales vérifiées qui partagent un mot avec la question, classées ; puis 8 fiches Shopify classées, le produit nommé en tête', async () => {
    const avant = await candidates(base.db, { mots: ['canaries', 'serum'], produitIds: [9011], jeu: 'confirme', ombre: true, limite: CANDIDATES_MAX });
    // BASE-NON-VALIDEE-1221 : une fiche générale semée dont le texte est celui du dépôt est candidate « À vérifier ».
    assert.ok(avant.filter((c) => c.generale === true).length >= 1, 'fiches générales du dépôt « À vérifier » : candidates');
    await validerGenerales();
    const [nomme] = await base.sql`select id, produit_id from connaissance_entrees where produit_id = 9011`;
    const l = await candidates(base.db, { mots: ['canaries', 'serum'], produitIds: [9011], jeu: 'confirme', ombre: true, limite: CANDIDATES_MAX });
    const generales = l.filter((c) => c.generale === true);
    const classees = l.filter((c) => c.generale !== true);
    assert.ok(generales.length >= 1 && generales.length <= GENERALES_CLASSEES_MAX && generales.length < FICHES_GENERALES.length, String(generales.length));
    assert.equal(generales[0]!.question, CANARIES, 'la fiche qui parle des Canaries est en tête');
    assert.ok(generales.every((c) => c.origine === 'equipe' && c.produitId === null && c.etat === 'verifiee'));
    assert.equal(classees.length, CANDIDATES_MAX);
    assert.ok(classees.every((c) => c.origine === 'fiche_shopify'), JSON.stringify(classees.map((c) => c.question)));
    assert.equal(classees[0]!.id, nomme!.id, 'produit nommé d\'abord');
    assert.equal(l.findIndex((c) => c.generale !== true), generales.length, 'générales d\'abord, classées ensuite');
    // Fiche non pertinente absente : une question sur les Canaries seule ne ramène pas les 91 fiches semées.
    const canaries = await generalesDe(['canaries']);
    assert.ok(canaries.some((c) => c.question === CANARIES));
    assert.ok(canaries.length < FICHES_GENERALES.length / 2, String(canaries.length));
    // Une fiche générale ne prend jamais une des 8 places ni n'apparaît deux fois.
    for (const mots of [['canaries'], ['livraison', 'commande', 'canaries', 'serum']]) {
      const m = await candidates(base.db, { mots, produitIds: [], jeu: 'confirme', ombre: true, limite: CANDIDATES_MAX });
      assert.equal(new Set(m.map((c) => c.id)).size, m.length, JSON.stringify(mots));
      assert.ok(m.filter((c) => c.generale !== true).every((c) => c.origine === 'fiche_shopify'), JSON.stringify(mots));
    }
    // Le dépôt marque les deux groupes ; ordre déterministe d'un appel à l'autre.
    const depot = depotBase(base.db, async () => true);
    const d = { mots: ['canaries', 'serum'], produitIds: [9011], jeu: 'confirme' as const, ombre: true, limite: CANDIDATES_MAX };
    const [a, b] = [await depot.candidates(d), await depot.candidates(d)];
    assert.deepEqual(a.map((c) => c.id), b.map((c) => c.id));
    assert.deepEqual(a.map((c) => c.id), l.map((c) => c.id));
    assert.equal(a.filter((c) => c.generale === true && c.proposee === true).length, 0, 'plus aucune fiche « À vérifier » dans les candidates');
  });

  it('limite connue : une question sans aucun mot commun (langue étrangère) ne reçoit aucune fiche générale ; sans mot utile non plus', async () => {
    await validerGenerales();
    for (const texte of ['Cuando llegara mi pedido, por favor', 'Wann kommt meine Bestellung an', 'Zzqxw plokij']) {
      assert.equal((await generalesDe(motsPlies(texte))).length, 0, texte);
    }
    assert.equal((await generalesDe([])).length, 0);
    // Les fiches Shopify, elles, restent classées par les mots (inchangé).
    const l = await candidates(base.db, { mots: ['serum'], produitIds: [], jeu: 'confirme', ombre: true, limite: CANDIDATES_MAX });
    assert.equal(l.filter((c) => c.generale !== true).length, CANDIDATES_MAX);
  });

  it('hors ombre (BASE-NON-VALIDEE-1221) : une fiche « À vérifier » écrite par une personne de l\'équipe ou semée du dépôt est candidate ; ni une fiche semée d\'un texte ancien ni une recherche web « À vérifier » ; une fiche générale vérifiée est montrée (jeu confirme et auto) quand la question la touche', async () => {
    await creerInformation(base.db, { origine: 'recherche_web', sujet: 'Divers', question: 'Livrez-vous aux Canaries depuis le web ?', reponse: 'Selon le web, oui.', sources: [], auteur: EQUIPE });
    for (const d of [{ jeu: 'confirme' as const }, { jeu: 'auto' as const }, { jeu: 'auto' as const, ombre: true }]) {
      const l = await candidates(base.db, { mots: ['canaries', 'serum'], produitIds: [], limite: CANDIDATES_MAX, ...d });
      assert.ok(l.filter((c) => c.generale === true).length >= 1, `semées, texte du dépôt : ${JSON.stringify(d)}`);
      assert.ok(!l.some((c) => c.etat === 'proposee' && c.origine === 'recherche_web'), JSON.stringify(d));
    }
    // Semée d'un texte plus ancien du dépôt (empreinte qui n'est plus celle du dépôt) : jamais candidate avant sa vérification.
    await base.sql`update connaissance_entrees set empreinte = md5('ancienne' || id) || md5(id::text) where origine = 'equipe' and cree_par = 'service'`;
    for (const jeu of ['confirme', 'auto'] as const) {
      assert.equal((await candidates(base.db, { mots: ['canaries', 'serum'], produitIds: [], jeu, limite: CANDIDATES_MAX })).filter((c) => c.generale === true).length, 0, `texte ancien : ${jeu}`);
    }
    const ecrite = await generale('Livrez-vous les îles Canaries en express ?', 'Non, la livraison express ne dessert pas les Canaries.');
    for (const jeu of ['confirme', 'auto'] as const) {
      const l = await candidates(base.db, { mots: ['canaries', 'express'], produitIds: [], jeu, limite: CANDIDATES_MAX });
      assert.ok(l.some((c) => c.id === ecrite.id && c.etat === 'proposee'), `écrite par une personne, « À vérifier » : candidate (${jeu})`);
    }
    const [f] = await base.sql`select id, empreinte from connaissance_entrees where question = ${CANARIES}`;
    await verifierInformation(base.db, { id: f!.id, empreinteVue: f!.empreinte, auteur: EQUIPE });
    for (const jeu of ['confirme', 'auto'] as const) {
      const l = await candidates(base.db, { mots: ['canaries'], produitIds: [], jeu, limite: CANDIDATES_MAX });
      assert.ok(l.filter((c) => c.generale === true).map((c) => c.id).includes(f!.id), jeu);
      const sans = await candidates(base.db, { mots: ['pestanas'], produitIds: [], jeu, limite: CANDIDATES_MAX });
      assert.equal(sans.filter((c) => c.generale === true).length, 0, `${jeu} : aucun mot commun`);
    }
  });

  it('plus de GENERALES_MAX fiches générales : la pertinente est retenue même ancienne, les autres absentes, plafond GENERALES_CLASSEES_MAX ; une fiche avec produit reste classée', async () => {
    const ajoutees = GENERALES_MAX + 20 - FICHES_GENERALES.length; // total > GENERALES_MAX quel que soit le nombre de fiches semées
    for (let i = 0; i < ajoutees; i++) await generale(`Question ${nomDe(i)} sur la tortue de la boutique ?`, `Réponse ${nomDe(i)} sur la tortue.`);
    await generale('Que dit la fiche ancienne sur le narval ?', 'Le narval est une fiche ancienne.');
    await generale('Question sans rapport avec la recherche ?', 'Réponse sans rapport.');
    await validerGenerales();
    await base.sql`update connaissance_entrees set modifie_le = now() - interval '400 days' where question = 'Que dit la fiche ancienne sur le narval ?'`;
    await base.sql`update connaissance_entrees set produit_id = 9500, produit_titre = 'Sérum zz' where question = ${CANARIES}`;
    const [total] = await base.sql`select count(*)::int as n from connaissance_entrees where origine = 'equipe' and produit_id is null`;
    assert.ok(total!.n > GENERALES_MAX, String(total!.n));
    const narval = await generalesDe(['narval']);
    assert.deepEqual(narval.map((c) => c.question), ['Que dit la fiche ancienne sur le narval ?'], 'ancienne mais pertinente : retenue, seule');
    const tortue = await generalesDe(['tortue']);
    assert.equal(tortue.length, GENERALES_CLASSEES_MAX, 'plafond');
    assert.ok(tortue.every((c) => /tortue/.test(c.question)) && !tortue.some((c) => /sans rapport/.test(c.question)));
    assert.equal((await generalesDe(['rapport'])).length, 1);
    const l = await candidates(base.db, { mots: ['tortue'], produitIds: [9500], jeu: 'confirme', ombre: true, limite: CANDIDATES_MAX });
    assert.deepEqual(l.filter((c) => c.generale !== true).map((c) => c.question), [CANARIES], 'fiche de l\'équipe avec produit : classée, pas générale');
    // Le plafond de lecture entière (voie C, correcteur) ne change pas : GENERALES_MAX au plus.
    assert.equal((await fichesGeneralesConnues(base.db)).length, GENERALES_MAX);
  });

  it('rang : la fiche qui partage le plus de mots passe devant', async () => {
    await generale('Narval licorne dauphin ?', 'Trois animaux.');
    await generale('Narval seul ?', 'Un animal.');
    await validerGenerales();
    const l = await generalesDe(['narval', 'licorne', 'dauphin']);
    assert.deepEqual(l.map((c) => c.question), ['Narval licorne dauphin ?', 'Narval seul ?']);
  });

  it('français : pluriel, accent absent ou présent, mot d\'une même famille', async () => {
    await generale('Quel est le délai d\'expédition ?', 'Nous soignons chaque livraison avec un colis protégé.');
    await validerGenerales();
    const q = async (texte: string) => (await generalesDe(motsPlies(texte))).map((c) => c.question);
    assert.ok((await q('Mes livraisons sont en retard')).includes('Quel est le délai d\'expédition ?'), 'livraisons trouve livraison');
    assert.ok((await q('Mon colis protégé')).includes('Quel est le délai d\'expédition ?'), 'colis, accent saisi');
    assert.ok((await q('delai expedition')).includes('Quel est le délai d\'expédition ?'), 'sans accent trouve avec accent');
    assert.ok((await q('Les délais d\'expédition')).includes('Quel est le délai d\'expédition ?'), 'pluriel + accent');
    assert.ok((await q('EXPÉDITIONS')).includes('Quel est le délai d\'expédition ?'), 'majuscules, accent, pluriel');
    // Limite nommée : la racinisation `french` ne rapproche pas « expédiez » (racine exped) de « expédition » (racine expedit).
    assert.ok(!(await q('Pouvez-vous expédiez')).includes('Quel est le délai d\'expédition ?'), 'limite : expédiez / expédition');
  });

  it('migration 0074 : reponses_base.entrees accepte ENTREES_MAX informations, refuse une de plus', async () => {
    const ids = Array.from({ length: ENTREES_MAX }, (_, i) => i + 1);
    const ligne = (entrees: number[], rang: number) => ({ chemin: 'ombre' as const, jeu: 'confirme' as const, issue: 'non_couverte' as const, entrees, simulation: { filId: 'kbc', rang, versionOmbre: 'v' } });
    assert.ok(await ecrireReponseBase(base.db, ligne(ids, 1)) > 0);
    await assert.rejects(ecrireReponseBase(base.db, ligne([...ids, ENTREES_MAX + 1], 2)), (e: unknown) => /reponses_base_entrees/.test(String((e as { cause?: unknown }).cause)));
  });

  it('FICHES-COMPLETEES-1221 : une fiche semée « À vérifier » reprend le texte du dépôt s\'il a changé ; vérifiée par une personne, jamais touchée', async () => {
    const [a, b] = FICHES_GENERALES.slice(0, 2);
    await base.sql`update connaissance_entrees set reponse = 'Ancien texte du dépôt.', empreinte = md5('a' || id) || md5(id::text) where question = ${a!.question}`;
    await base.sql`update connaissance_entrees set reponse = 'Ancien texte vérifié.', empreinte = md5('b' || id) || md5(id::text), etat = 'verifiee', verifiee_par = ${EQUIPE}, verifiee_le = now() where question = ${b!.question}`;
    assert.deepEqual(await relireFichesSemees(base.db, FICHES_GENERALES), { relues: 1 });
    const [ra] = await base.sql`select reponse, version, etat from connaissance_entrees where question = ${a!.question}`;
    assert.deepEqual([ra!.reponse, ra!.version, ra!.etat], [a!.reponse, 2, 'proposee']);
    const [v] = await base.sql`select motif, auteur from connaissance_versions v join connaissance_entrees e on e.id = v.entree_id where e.question = ${a!.question} and v.version = 2`;
    assert.deepEqual([v!.motif, v!.auteur], ['fiche_relue', 'service']);
    const [rb] = await base.sql`select reponse from connaissance_entrees where question = ${b!.question}`;
    assert.equal(rb!.reponse, 'Ancien texte vérifié.');
    assert.deepEqual(await relireFichesSemees(base.db, FICHES_GENERALES), { relues: 0 }, 'idempotente');
  });
});

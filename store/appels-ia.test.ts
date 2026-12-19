// Coûts IA (store/appels-ia.ts) : règles pures (comptes en lignes, historique estimé, fenêtres, plafond) puis, sur une base Postgres jetable
// (SAV_TEST_DATABASE_URL, locale seulement), écriture par le chemin réel (clôture du passage, enregistrerAppel), lecture de l'écran et plafond journalisé.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { MODELE_A, MODELE_B, MODELE_TRI_B as MODELE_TRI_B_MOTEUR } from '../core/classifieurs.ts';
import { MODELE_SUITE } from '../core/suite-classifieur.ts';
import { MODELE_ENQUETE } from '../core/enquete.ts';
import { MODELE_SOUS_CATEGORIE } from '../core/sous-categorie.ts';
import { MODELE_PIECES } from '../core/lecture-pieces.ts';
import { VERSION_TARIF, coutUsd } from '../core/prix-claude.ts';
import { clorePassage, proposerApresVerrou } from '../jobs/passage.ts';
import {
  CLE_PLAFOND_COUT, MODELE_ENQUETE_COUTS, appelsMoteurDuJour, MODELE_PIECES_COUTS, MODELE_SOUS_CATEGORIE_COUTS, MODELE_SUITE_COUTS, MODELE_TRI_A, MODELE_TRI_B, appelsDesComptes, appelsManquants, enregistrerAppel, etatPlafond,
  journaliserCoutsDuPassage, lireCouts, lignesHistoriques, lirePlafondCout, plafondDeValeur, synthetiser,
} from './appels-ia.ts';
import type { LigneCout } from './appels-ia.ts';
import { demarrerPassage, ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { passages } from './schema.ts';
import { RefusReglage, changerPlafondCout, validerPlafondCout } from './reglages.ts';

const SANS = { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };

describe('coûts IA : règles pures', () => {
  it('les modèles recopiés égalent ceux du moteur (aucun client Claude chargé dans l\'application)', () => {
    assert.equal(MODELE_TRI_A, MODELE_A);
    assert.equal(MODELE_TRI_B, MODELE_TRI_B_MOTEUR);
    assert.equal(MODELE_TRI_B, 'claude-haiku-5-5');
    assert.equal(MODELE_SUITE_COUTS, MODELE_SUITE);
    assert.equal(MODELE_SUITE_COUTS, MODELE_B);
    assert.equal(MODELE_ENQUETE_COUTS, MODELE_ENQUETE);
    assert.equal(MODELE_SOUS_CATEGORIE_COUTS, MODELE_SOUS_CATEGORIE);
    assert.equal(MODELE_PIECES_COUTS, MODELE_PIECES);
  });

  it('lecture des pièces : pieces_jetons_* jamais tirés des comptes (la ligne est écrite à l\'appel, aucun double compte)', () => {
    assert.deepEqual(appelsDesComptes({ pieces_appels: 2, pieces_jetons_entree: 3000, pieces_jetons_cache_lecture: 500, pieces_jetons_sortie: 120 }), []);
  });

  it('lecture des pièces : un appel dont la ligne n\'a pas pu s\'écrire est tiré de pieces_cout_en_echec_jetons_* (ligne exacte, usage pieces)', () => {
    const comptes = { pieces_appels: 3, pieces_jetons_entree: 4500, pieces_jetons_sortie: 240, pieces_cout_en_echec: 1, pieces_cout_en_echec_jetons_entree: 1500, pieces_cout_en_echec_jetons_sortie: 80 };
    const jetons = { inputTokens: 1500, outputTokens: 80, cacheCreationTokens: 0, cacheReadTokens: 0 };
    assert.deepEqual(appelsDesComptes(comptes), [{ usage: 'pieces', modele: MODELE_PIECES_COUTS, jetons }]);
    assert.deepEqual(appelsManquants(comptes, []).map((a) => a.usage), ['pieces']);
    assert.deepEqual(appelsManquants(comptes, [{ usage: 'pieces', modele: MODELE_PIECES_COUTS, jetons }]), []); // écrite à la clôture : aucun double compte
    const [l] = lignesHistoriques({ debut: new Date('2026-11-15T10:00:00Z'), comptes });
    assert.equal(l!.usage, 'pieces');
    assert.equal(l!.exact, true);
    assert.ok(l!.bas > 0);
  });

  it('comptes d\'un passage : A et B (Haiku), détail de « Autre », enquête avec cache séparé, proposition ; rien quand rien n\'est facturé', () => {
    assert.deepEqual(appelsDesComptes({ appels_classifieur: 2, decisions: 3 }), []);
    const a = appelsDesComptes({
      jetons_A_entree: 100, jetons_A_cache_lecture: 5000, jetons_A_sortie: 20, jetons_B_entree: 10, jetons_B_cache_ecriture: 300, jetons_B_sortie: 5,
      jetons_sous_categorie_entree: 7, jetons_sous_categorie_sortie: 2, enquete_jetons_entree: 50, enquete_jetons_cache_lecture: 900, enquete_jetons_sortie: 40,
      proposition_jetons_entree: 600, proposition_jetons_sortie: 30,
    });
    assert.deepEqual(a.map((x) => [x.usage, x.modele]), [
      ['tri_A', 'claude-haiku-5-5'], ['tri_B', 'claude-haiku-5-5'], ['sous_categorie', 'claude-haiku-5-5'], ['enquete', 'claude-haiku-5-5'], ['enquete', 'claude-haiku-5-5'],
    ]);
    assert.deepEqual(a[0]!.jetons, { inputTokens: 100, cacheCreationTokens: 0, cacheReadTokens: 5000, outputTokens: 20 });
    assert.deepEqual(a[1]!.jetons, { inputTokens: 10, cacheCreationTokens: 300, cacheReadTokens: 0, outputTokens: 5 });
    assert.deepEqual(a[3]!.jetons, { inputTokens: 50, cacheCreationTokens: 0, cacheReadTokens: 900, outputTokens: 40 });
    assert.deepEqual(a[4]!.jetons, { inputTokens: 600, cacheCreationTokens: 0, cacheReadTokens: 0, outputTokens: 30 });
  });

  it('TOUT-HAIKU-1219 : le classifieur de suite et le second tri sont chiffrés en Haiku', () => {
    const a = appelsDesComptes({ jetons_B_entree: 10, jetons_suite_entree: 20 });
    assert.deepEqual(a.map((x) => [x.usage, x.modele]), [['tri_B', 'claude-haiku-5-5'], ['suite', 'claude-haiku-5-5']]);
  });

  it('TRI-B-HAIKU-1129 : un passage d\'avant, dont la ligne tri_B écrite est en Sonnet, n\'est pas chiffré une seconde fois en Haiku ; une ligne absente reste manquante', () => {
    const comptes = { jetons_A_entree: 100, jetons_B_entree: 10, jetons_B_cache_ecriture: 300, jetons_B_sortie: 5 };
    const [tA, tB] = appelsDesComptes(comptes);
    const ecrites = [
      { usage: 'tri_A', modele: tA!.modele, jetons: tA!.jetons },
      { usage: 'tri_B', modele: 'claude-sonnet-5-5', jetons: tB!.jetons }, // écrite avant le changement
    ];
    assert.deepEqual(appelsManquants(comptes, ecrites), []);
    assert.deepEqual(appelsManquants(comptes, [ecrites[0]!]).map((x) => [x.usage, x.modele]), [['tri_B', 'claude-haiku-5-5']]);
    // Les lignes écrites gardent leur prix : lignesHistoriques ne rend rien de plus pour ce passage.
    assert.deepEqual(lignesHistoriques({ debut: new Date('2026-11-10T10:00:00Z'), comptes }, ecrites), []);
    // TOUT-HAIKU-1219 : même règle pour l'enquête, les pièces et la suite (lignes d'avant écrites en Sonnet) ; seuls les compteurs, eux, doivent concorder.
    for (const [usage, comptesUsage] of [['suite', { jetons_suite_entree: 5 }], ['enquete', { enquete_jetons_entree: 5 }], ['pieces', { pieces_cout_en_echec_jetons_entree: 5 }]] as const) {
      const jetons = appelsDesComptes(comptesUsage)[0]!.jetons;
      assert.deepEqual(appelsManquants(comptesUsage, [{ usage, modele: 'claude-sonnet-5-5', jetons }]), [], `${usage} : ligne Sonnet d'avant`);
      assert.equal(appelsManquants(comptesUsage, [{ usage, modele: 'claude-sonnet-5-5', jetons: { ...jetons, inputTokens: 6 } }]).length, 1, `${usage} : autres compteurs`);
    }
    // tri_A n'a jamais changé de modèle : rapproché avec lui.
    const triA = { jetons_A_entree: 5 };
    assert.equal(appelsManquants(triA, [{ usage: 'tri_A', modele: 'claude-sonnet-5-5', jetons: appelsDesComptes(triA)[0]!.jetons }]).length, 1);
  });

  it('proposition : cache séparé = ligne exacte ; comptes d\'avant (entrée et cache additionnés) = jamais une ligne exacte, fourchette entre lecture et écriture de cache', () => {
    const exacte = appelsDesComptes({ proposition_jetons_entree: 1000, proposition_jetons_cache_lecture: 9000, proposition_jetons_sortie: 50, proposition_tokens_entree: 10_000, proposition_tokens_sortie: 50 });
    assert.deepEqual(exacte.map((x) => [x.usage, x.modele, x.jetons]), [['enquete', 'claude-haiku-5-5', { inputTokens: 1000, cacheCreationTokens: 0, cacheReadTokens: 9000, outputTokens: 50 }]]);
    const comptes = { proposition_tokens_entree: 10_000, proposition_tokens_sortie: 0 };
    assert.deepEqual(appelsDesComptes(comptes), [], 'rien n\'est écrit comme exact sans le détail du cache');
    const [l, ...reste] = lignesHistoriques({ debut: new Date('2026-11-10T10:00:00Z'), comptes });
    assert.equal(reste.length, 0);
    assert.equal(l!.exact, false);
    assert.ok(Math.abs(l!.bas - 10_000 * 0.1 / 1e6) < 1e-12 && Math.abs(l!.haut - 10_000 * 2.5 / 1e6) < 1e-12, `${l!.bas} ${l!.haut}`);
    const reel = coutUsd('claude-sonnet-5-5', { ...SANS, inputTokens: 1000, cacheReadTokens: 9000 });
    assert.ok(l!.bas <= reel && reel <= l!.haut);
  });

  it('historique : exact quand jetons_A et jetons_B existent ; sinon fourchette basse (tout Haiku) et haute (tout Sonnet, entrée x 1,25), marquée estimée', () => {
    const debut = new Date('2026-11-10T10:00:00Z');
    const exact = lignesHistoriques({ debut, comptes: { jetons_A_entree: 1_000_000, jetons_B_sortie: 1_000_000, tokens_entree: 9, tokens_sortie: 9 } });
    assert.deepEqual(exact.map((l) => [l.usage, l.exact, l.bas === l.haut]), [['tri_A', true, true], ['tri_B', true, true]]);
    assert.ok(Math.abs(exact[0]!.haut - 0.1) < 1e-12 && Math.abs(exact[1]!.haut - coutUsd('claude-haiku-5-5', { ...SANS, outputTokens: 1_000_000 })) < 1e-12, 'B chiffré au prix de Haiku');
    const vieux = lignesHistoriques({ debut, comptes: { tokens_entree: 1_000_000, tokens_sortie: 100_000 } });
    assert.equal(vieux.length, 1);
    assert.equal(vieux[0]!.exact, false);
    // Minimum réel : les classifieurs mettent leur prompt en cache ; tout l'entrée en lecture de cache de Haiku (0,01 $ le million), pas au prix plein.
    assert.ok(Math.abs(vieux[0]!.bas - (0.01 + 0.05)) < 1e-12, String(vieux[0]!.bas));
    assert.ok(Math.abs(vieux[0]!.haut - (2 * 1.25 + 1)) < 1e-12, String(vieux[0]!.haut));
    // Le minimum affiché ne dépasse jamais le coût réel : 1 000 000 jetons d'entrée, moitié Haiku moitié Sonnet, tout en lecture de cache = 0,055 $.
    const reel = coutUsd('claude-haiku-5-5', { ...SANS, cacheReadTokens: 500_000 }) + coutUsd('claude-sonnet-5-5', { ...SANS, cacheReadTokens: 500_000 });
    const sonde = lignesHistoriques({ debut, comptes: { tokens_entree: 1_000_000, tokens_sortie: 0 } })[0]!;
    assert.ok(sonde.bas <= reel + 1e-12 && reel <= sonde.haut, `bas ${sonde.bas} réel ${reel} haut ${sonde.haut}`);
    const enqueteVieille = lignesHistoriques({ debut, comptes: { enquete_tokens_entree: 1_000_000, enquete_tokens_sortie: 0 } });
    assert.deepEqual([enqueteVieille[0]!.usage, enqueteVieille[0]!.exact, enqueteVieille[0]!.bas, enqueteVieille[0]!.haut], ['enquete', false, 0.1, 2.5]);
    assert.deepEqual(lignesHistoriques({ debut, comptes: null }), []);
    assert.deepEqual(lignesHistoriques({ debut, comptes: { enquete_jetons_entree: 10, enquete_tokens_entree: 5_000_000 } }).map((l) => l.exact), [true], 'enquête déjà détaillée : pas de double compte');
  });

  const L = (le: string, usage: LigneCout['usage'], bas: number, haut = bas, modele = 'claude-sonnet-5-5'): LigneCout => ({ le: new Date(le), usage, modele, bas, haut, exact: bas === haut });
  const BORNES = { debutJour: new Date('2026-11-14T23:00:00Z'), debutMois: new Date('2026-10-31T23:00:00Z'), il_y_a_30_jours: new Date('2026-10-16T12:00:00Z') };

  it('fenêtres : jour, mois, 30 jours ; par usage et par modèle ; coût moyen du tri par demande classée', () => {
    const s = synthetiser([
      L('2026-11-15T08:00:00Z', 'tri_A', 1, 1, 'claude-haiku-5-5'), L('2026-11-15T09:00:00Z', 'tri_B', 3), L('2026-11-10T09:00:00Z', 'agent', 10),
      L('2026-10-20T09:00:00Z', 'enquete', 100), L('2026-10-01T09:00:00Z', 'enquete', 1000), L('2026-11-12T09:00:00Z', 'tri_estime', 2, 4, 'mixte'),
    ], BORNES, 4);
    assert.equal(s.jour.haut, 4);
    assert.equal(s.mois.haut, 4 + 10 + 4);
    assert.equal(s.trenteJours.haut, 4 + 10 + 100 + 4);
    assert.equal(s.trenteJours.bas, 4 + 10 + 100 + 2);
    assert.equal(s.trenteJours.exact, false);
    assert.equal(s.jour.exact, true);
    assert.equal(s.parUsage.enquete!.haut, 100, 'les 1000 d\'octobre sont hors des 30 jours');
    assert.equal(s.parModele['claude-sonnet-5-5']!.haut, 3 + 10 + 100);
    assert.deepEqual(s.coutTriParDemande, { bas: (1 + 3 + 2) / 4, haut: (1 + 3 + 4) / 4, exact: false });
    assert.equal(synthetiser([], BORNES, 0).coutTriParDemande, null);
  });

  it('plafond : alerte à 80 % puis à 100 %, jamais sans plafond ; valeur illisible = aucun plafond', () => {
    assert.equal(etatPlafond(10, null), 'aucun');
    assert.equal(etatPlafond(10, 0), 'aucun');
    assert.equal(etatPlafond(79.99, 100), 'ok');
    assert.equal(etatPlafond(80, 100), 'quatre_vingts');
    assert.equal(etatPlafond(99.99, 100), 'quatre_vingts');
    assert.equal(etatPlafond(100, 100), 'atteint');
    assert.equal(etatPlafond(250, 100), 'atteint');
    assert.deepEqual(['50', '12.5', '0', '', 'abc', '-3', null].map((v) => plafondDeValeur(v)), [50, 12.5, null, null, null, null, null]);
  });

  it('saisie du plafond : virgule française acceptée, montant canonique ; refus des autres formes', () => {
    assert.equal(validerPlafondCout('12,50'), '12.50');
    assert.equal(validerPlafondCout(' 50 '), '50');
    assert.equal(validerPlafondCout('0'), '0');
    assert.equal(validerPlafondCout('0,00'), '0');
    for (const v of ['', 'abc', '-1', '1e3', '12,345', '007', '1000000']) assert.throws(() => validerPlafondCout(v), RefusReglage, v);
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

describe('coûts IA sur base réelle', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  before(async () => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    await base.sql`truncate appels_ia, journal_reglages, parametres, passages restart identity cascade`;
  });
  after(async () => { await base?.fermer(); });

  const lignes = async () => base.sql`select usage, modele, jetons_entree, jetons_cache_ecriture, jetons_cache_lecture, jetons_sortie, cout_usd::float8 as cout, version_tarif, passage_id from appels_ia order by id`;
  const COMPTES = { appels_classifieur: 2, jetons_A_entree: 2000, jetons_A_cache_lecture: 10_000, jetons_A_sortie: 100, jetons_B_entree: 500, jetons_B_cache_ecriture: 4000, jetons_B_sortie: 60 };

  it('enregistrerAppel : coût calculé à l\'écriture au tarif du modèle, version de tarif gardée ; modèle sans prix ou rien de facturé : pas de ligne', async () => {
    const jetons = { inputTokens: 1000, cacheCreationTokens: 200, cacheReadTokens: 4000, outputTokens: 50 };
    assert.equal(await enregistrerAppel(base.db, { usage: 'agent', modele: 'claude-sonnet-5-5', jetons }), true);
    const [l] = await lignes();
    assert.deepEqual([l!.usage, l!.modele, l!.jetons_entree, l!.jetons_cache_ecriture, l!.jetons_cache_lecture, l!.jetons_sortie, l!.version_tarif], ['agent', 'claude-sonnet-5-5', 1000, 200, 4000, 50, VERSION_TARIF]);
    assert.ok(Math.abs((l!.cout as number) - coutUsd('claude-sonnet-5-5', jetons)) < 1e-9);
    assert.equal(await enregistrerAppel(base.db, { usage: 'autre', modele: 'claude-fable-5-2', jetons }, () => {}), false);
    assert.equal(await enregistrerAppel(base.db, { usage: 'autre', modele: 'claude-sonnet-5-5', jetons: SANS }), true);
    assert.equal((await lignes()).length, 1);
  });

  // Moteur partout (2026-11-23) : plafond d'appels du moteur par jour, appels comptés depuis minuit à Paris (core/moteur.ts PLAFOND_APPELS_MOTEUR_JOUR).
  it('appelsMoteurDuJour : appels `moteur` depuis minuit à Paris seulement, autres usages et veille exclus (mutant : borne UTC)', async () => {
    const jetons = { inputTokens: 100, cacheCreationTokens: 0, cacheReadTokens: 0, outputTokens: 10 };
    for (const [le, usage] of [['2026-11-22T22:59:00Z', 'moteur'], ['2026-11-22T23:01:00Z', 'moteur'], ['2026-11-23T10:00:00Z', 'moteur'], ['2026-11-23T10:00:00Z', 'agent']] as const) {
      assert.equal(await enregistrerAppel(base.db, { usage, modele: 'claude-sonnet-5-5', jetons, le: new Date(le) }), true);
    }
    assert.equal(await appelsMoteurDuJour(base.db, new Date('2026-11-23T12:00:00Z')), 2);
    assert.equal(await appelsMoteurDuJour(base.db, new Date('2026-11-22T23:30:00Z')), 2, 'minuit de Paris passé : la veille UTC compte déjà dans le jour');
    assert.equal(await appelsMoteurDuJour(base.db, new Date('2026-11-24T12:00:00Z')), 0);
  });

  it('enregistrerAppel ne lève jamais : base qui refuse l\'écriture = faux, un code court au journal, aucune cause', async () => {
    const vus: string[] = [];
    const casse = { insert: () => { throw new Error('connexion perdue : postgres://secret@hote/base'); } } as never;
    assert.equal(await enregistrerAppel(casse, { usage: 'juge', modele: 'claude-sonnet-5-5', jetons: { ...SANS, inputTokens: 5 } }, (x) => vus.push(x)), false);
    assert.deepEqual(vus, ['appels_ia_echec']);
  });

  it('clôture du passage (chemin réel) : une ligne par classifieur et par usage rattachée au passage, la décision et le statut inchangés', async () => {
    const id = await demarrerPassage(base.db, 'ombre');
    await clorePassage(base.db, id, { statut: 'reussi', comptes: COMPTES });
    const [p] = await base.sql`select statut, comptes from passages where id = ${id}`;
    assert.equal(p!.statut, 'reussi');
    assert.deepEqual(p!.comptes, COMPTES, 'les comptes du passage ne changent pas');
    const l = await lignes();
    assert.deepEqual(l.map((x) => [x.usage, x.modele, x.passage_id]), [['tri_A', 'claude-haiku-5-5', id], ['tri_B', 'claude-haiku-5-5', id]]);
    const a = coutUsd('claude-haiku-5-5', { inputTokens: 2000, cacheCreationTokens: 0, cacheReadTokens: 10_000, outputTokens: 100 });
    const b = coutUsd('claude-haiku-5-5', { inputTokens: 500, cacheCreationTokens: 4000, cacheReadTokens: 0, outputTokens: 60 });
    assert.ok(Math.abs((l[0]!.cout as number) - a) < 1e-9 && Math.abs((l[1]!.cout as number) - b) < 1e-9);
  });

  it('propositions (après le verrou) : leurs comptes rejoignent le passage et une ligne `enquete` est écrite ; sans table, rien ne lève', async () => {
    const id = await demarrerPassage(base.db, 'ombre');
    await clorePassage(base.db, id, { statut: 'reussi', comptes: {} });
    const suite = { enquetes: async () => ({}), proposer: async (c: Record<string, number>) => { c.proposition_jetons_entree = 1000; c.proposition_jetons_sortie = 100; } };
    const c = await proposerApresVerrou(base.db, id, suite, () => {});
    assert.deepEqual(c, { proposition_jetons_entree: 1000, proposition_jetons_sortie: 100 });
    const l = await lignes();
    assert.deepEqual(l.map((x) => [x.usage, x.modele, x.jetons_entree, x.jetons_sortie, x.passage_id]), [['enquete', 'claude-haiku-5-5', 1000, 100, id]]);
    await base.sql`alter table appels_ia rename to appels_ia_absente`;
    try {
      assert.deepEqual(await proposerApresVerrou(base.db, id, suite, () => {}), c, 'les comptes sont rendus même si le journal des coûts échoue');
    } finally {
      await base.sql`alter table appels_ia_absente rename to appels_ia`;
    }
  });

  it('journal des coûts en échec (table absente) : le passage se clôt quand même, statut et comptes intacts, rien ne lève', async () => {
    const id = await demarrerPassage(base.db, 'ombre');
    await base.sql`alter table appels_ia rename to appels_ia_absente`;
    try {
      await clorePassage(base.db, id, { statut: 'reussi', comptes: COMPTES });
      assert.equal(await journaliserCoutsDuPassage(base.db, id, COMPTES, () => {}), 0);
    } finally {
      await base.sql`alter table appels_ia_absente rename to appels_ia`;
    }
    const [p] = await base.sql`select statut, comptes from passages where id = ${id}`;
    assert.equal(p!.statut, 'reussi');
    assert.deepEqual(p!.comptes, COMPTES);
    assert.equal((await lignes()).length, 0);
  });

  it('écran : table + passages sans ligne (exact par classifieur, estimé avant) ; un passage déjà journalisé n\'est pas compté deux fois', async () => {
    const maintenant = new Date('2026-11-15T12:00:00Z');
    const jour = new Date('2026-11-15T09:00:00Z');
    const [journalise] = await base.db.insert(passages).values({ statut: 'reussi', mode: 'ombre', debut: jour, comptes: COMPTES }).returning({ id: passages.id });
    await journaliserCoutsDuPassage(base.db, journalise!.id, COMPTES);
    await base.db.insert(passages).values({ statut: 'reussi', mode: 'ombre', debut: jour, comptes: { appels_classifieur: 2, jetons_A_entree: 1_000_000 } });
    await base.db.insert(passages).values({ statut: 'reussi', mode: 'ombre', debut: new Date('2026-11-01T09:00:00Z'), comptes: { appels_classifieur: 6, tokens_entree: 1_000_000, tokens_sortie: 0 } });
    const a = coutUsd('claude-haiku-5-5', { inputTokens: 2000, cacheCreationTokens: 0, cacheReadTokens: 10_000, outputTokens: 100 });
    const b = coutUsd('claude-haiku-5-5', { inputTokens: 500, cacheCreationTokens: 4000, cacheReadTokens: 0, outputTokens: 60 });
    const c = await lireCouts(base.db, maintenant);
    assert.ok(Math.abs(c.synthese.jour.haut - (a + b + 0.1)) < 1e-9, `jour ${c.synthese.jour.haut}`);
    assert.equal(c.synthese.jour.exact, true);
    assert.equal(c.synthese.mois.exact, false, 'le passage du 1er est estimé');
    assert.ok(Math.abs(c.synthese.mois.bas - (a + b + 0.1 + 0.01)) < 1e-9, `mois bas ${c.synthese.mois.bas}`);
    assert.ok(Math.abs(c.synthese.mois.haut - (a + b + 0.1 + 2.5)) < 1e-9, `mois haut ${c.synthese.mois.haut}`);
    assert.equal(c.synthese.demandesClassees, (2 + 2 + 6) / 2);
    assert.equal(c.plafond, null);
    assert.equal(c.etat, 'aucun');
  });

  it('écriture partielle : la dépense d\'une ligne qui a échoué n\'est pas perdue (comptée depuis les comptes du passage), jamais comptée deux fois', async () => {
    const maintenant = new Date('2026-11-15T12:00:00Z');
    const jour = new Date('2026-11-15T09:00:00Z');
    const a = coutUsd('claude-haiku-5-5', { inputTokens: 2000, cacheCreationTokens: 0, cacheReadTokens: 10_000, outputTokens: 100 });
    const b = coutUsd('claude-haiku-5-5', { inputTokens: 500, cacheCreationTokens: 4000, cacheReadTokens: 0, outputTokens: 60 });
    // Chemin réel : la deuxième écriture (tri B) échoue, la première (tri A) est écrite.
    const [p1] = await base.db.insert(passages).values({ statut: 'reussi', mode: 'ombre', debut: jour, comptes: COMPTES }).returning({ id: passages.id });
    let n = 0;
    const coupeALaDeuxieme = { insert: (t: never) => { if (++n === 2) throw new Error('coupure'); return base.db.insert(t); } } as never;
    assert.equal(await journaliserCoutsDuPassage(coupeALaDeuxieme, p1!.id, COMPTES, () => {}), 1);
    assert.deepEqual((await lignes()).map((x) => x.usage), ['tri_A']);
    const c = await lireCouts(base.db, maintenant);
    assert.ok(Math.abs(c.synthese.jour.haut - (a + b)) < 1e-9, `jour ${c.synthese.jour.haut} attendu ${a + b}`);
    assert.equal(c.synthese.jour.exact, true);
    // Passage dont la clôture n'a rien écrit puis dont la proposition (après le verrou) s'écrit : le tri ne disparaît pas.
    const comptes2 = { ...COMPTES, proposition_jetons_entree: 1000, proposition_jetons_sortie: 100 };
    const [p2] = await base.db.insert(passages).values({ statut: 'reussi', mode: 'ombre', debut: jour, comptes: comptes2 }).returning({ id: passages.id });
    await journaliserCoutsDuPassage(base.db, p2!.id, { proposition_jetons_entree: 1000, proposition_jetons_sortie: 100 });
    const prop = coutUsd('claude-haiku-5-5', { ...SANS, inputTokens: 1000, outputTokens: 100 });
    const c2 = await lireCouts(base.db, maintenant);
    assert.ok(Math.abs(c2.synthese.jour.haut - ((a + b) + (a + b + prop))) < 1e-9, `jour ${c2.synthese.jour.haut}`);
    // Un passage entièrement écrit n'est pas compté deux fois.
    await journaliserCoutsDuPassage(base.db, p2!.id, COMPTES);
    const c3 = await lireCouts(base.db, maintenant);
    assert.ok(Math.abs(c3.synthese.jour.haut - ((a + b) + (a + b + prop))) < 1e-9, `jour ${c3.synthese.jour.haut}`);
  });

  it('plafond : administration seule, confirmation exigée, valeur et avant journalisés ; même valeur = inchangé sans ligne de journal ; alerte lue sur la dépense du mois', async () => {
    const equipe = { auteur: 'cindy@equipe.test', role: 'equipe' as const, valeur: '50', confirme: true };
    await assert.rejects(changerPlafondCout(base.db, equipe), (e: unknown) => e instanceof RefusReglage && e.code === 'reserve_admin');
    const admin = { ...equipe, auteur: 'simon@admin.test', role: 'admin' as const };
    await assert.rejects(changerPlafondCout(base.db, { ...admin, confirme: false }), (e: unknown) => e instanceof RefusReglage && e.code === 'confirmation_requise');
    await assert.rejects(changerPlafondCout(base.db, { ...admin, valeur: 'beaucoup' }), (e: unknown) => e instanceof RefusReglage && e.code === 'valeur_invalide');
    assert.equal(await lirePlafondCout(base.db), null);
    assert.deepEqual(await changerPlafondCout(base.db, { ...admin, valeur: '1,00' }), { issue: 'change', avant: null, apres: '1.00' });
    assert.deepEqual(await changerPlafondCout(base.db, { ...admin, valeur: '1.00' }), { issue: 'inchange' });
    assert.equal(await lirePlafondCout(base.db), 1);
    const j = await base.sql`select auteur, cle, avant, apres from journal_reglages order by id`;
    assert.deepEqual(j.map((x) => [x.auteur, x.cle, x.avant, x.apres]), [['simon@admin.test', CLE_PLAFOND_COUT, null, '1.00']]);
    // Dépense du mois 0,10 $ (1 000 000 jetons d'entrée Haiku) : 10 % de 1 $.
    const maintenant = new Date('2026-11-15T12:00:00Z');
    await base.db.insert(passages).values({ statut: 'reussi', mode: 'ombre', debut: new Date('2026-11-15T09:00:00Z'), comptes: { jetons_A_entree: 1_000_000 } });
    assert.equal((await lireCouts(base.db, maintenant)).etat, 'ok');
    await changerPlafondCout(base.db, { ...admin, valeur: '0.12' });
    assert.equal((await lireCouts(base.db, maintenant)).etat, 'quatre_vingts');
    await changerPlafondCout(base.db, { ...admin, valeur: '0.10' });
    assert.equal((await lireCouts(base.db, maintenant)).etat, 'atteint');
    await changerPlafondCout(base.db, { ...admin, valeur: '0' });
    assert.equal((await lireCouts(base.db, maintenant)).etat, 'aucun');
  });

  it('table sans donnée client : colonnes de coût seulement', async () => {
    const cols = (await base.sql`select column_name from information_schema.columns where table_name = 'appels_ia' order by ordinal_position`).map((c) => c.column_name);
    assert.deepEqual(cols, ['id', 'le', 'usage', 'modele', 'jetons_entree', 'jetons_cache_ecriture', 'jetons_cache_lecture', 'jetons_sortie', 'cout_usd', 'version_tarif', 'passage_id',
      'recherches_web']); // 0050 (lot K) : un nombre de recherches web facturées, aucun texte
  });
});

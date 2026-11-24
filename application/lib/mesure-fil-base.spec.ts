// Mesure par conversation entière sur une vraie base (lib/mesure-fil-base.ts) : écrite par le vrai écrivain du rejeu (store/mesure-fil.ts ouvrirExecution,
// ecrireVerdictFil, cloreExecution), relue comme la page la lit. La dernière mesure est la plus récente RÉUSSIE en mode rejeu (jamais une exécution en
// échec, en cours ni du banc) ; les verdicts sont comptés par la requête agrégée ; aucune table : « vide », jamais une levée. Données synthétiques.
// SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée (node store/migrer.ts) ; sans elle, ce fichier ne fait rien. Tables vidées au début.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { cloreExecution, ecrireVerdictFil, ouvrirExecution } from '../../store/mesure-fil.ts';
import type { EtapeMesuree } from '../../store/schema-mesure.ts';
import { lectureMesureFil, lireMesureFil } from './mesure-fil-base.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;

const etape = (rang: number, statut: EtapeMesuree['statut'], cause: EtapeMesuree['cause'] = null): EtapeMesuree => ({
  rang, simulation_id: null, statut, cause, meme_finalite: null, memes_actions: null, resolution_correcte: null, actions_service: [], actions_equipe: [],
  source_verdict: 'code', chaine_divergente: false, rouge_masque: false, masques: [],
});
const execution = { mode: 'rejeu' as const, versionOmbre: 'v-ombre', versionJuge: 'juge-v2', versionComparateur: 'comparateur-v1' };

describe('Mesure par conversation entière en base', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const ids: Record<string, number> = {};

  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate verdicts_fil, executions_mesure, fils restart identity cascade`;
    const db = base.db;
    for (let i = 1; i <= 6; i++) await db.insert(s.fils).values({ id: `fil-mesure-${i}`, etat: 'AUTO' });
    const verdict = (executionId: number, filId: string, o: { verdict: string; etapes: EtapeMesuree[]; rupture: number | null; cause: string | null; echantillon?: 'mesure' | 'controle'; controle?: string; flux?: string | null }) =>
      ecrireVerdictFil(db, {
        executionId, filId, echantillon: o.echantillon ?? 'mesure', etapes: o.etapes, etapeRupture: o.rupture, causeRupture: o.cause, verdict: o.verdict,
        verdictControle: o.controle ?? null, accordControle: o.controle === undefined ? null : o.controle === o.verdict, flux: o.flux === undefined ? 'flux_1' : o.flux, coutUsd: 0,
      });
    // Ancienne réussie : 1 vert, 1 rouge.
    ids.ancienne = await ouvrirExecution(db, { ...execution, etiquette: 'ancienne' });
    await verdict(ids.ancienne, 'fil-mesure-1', { verdict: 'vert', etapes: [etape(1, 'vert')], rupture: null, cause: null });
    await verdict(ids.ancienne, 'fil-mesure-2', { verdict: 'rouge', etapes: [etape(1, 'rouge', 'silence')], rupture: 1, cause: 'silence' });
    await cloreExecution(db, ids.ancienne, { statut: 'reussi', coutUsd: 0, comptes: {} });
    // Récente réussie : 2 verts, 1 écart rompu à l'étape 2, 1 non joué, 2 de contrôle (un accord).
    ids.recente = await ouvrirExecution(db, { ...execution, etiquette: 'recente' });
    await verdict(ids.recente, 'fil-mesure-1', { verdict: 'vert', etapes: [etape(1, 'vert')], rupture: null, cause: null });
    await verdict(ids.recente, 'fil-mesure-2', { verdict: 'vert', etapes: [etape(1, 'vert'), etape(2, 'vert')], rupture: null, cause: null, flux: 'question_produit' });
    await verdict(ids.recente, 'fil-mesure-3', { verdict: 'ecart', etapes: [etape(1, 'vert'), etape(2, 'ecart', 'chemin_different')], rupture: 2, cause: 'chemin_different' });
    await verdict(ids.recente, 'fil-mesure-4', { verdict: 'non_joue', etapes: [], rupture: null, cause: null, flux: null });
    await verdict(ids.recente, 'fil-mesure-5', { verdict: 'vert', etapes: [etape(1, 'vert')], rupture: null, cause: null, echantillon: 'controle', controle: 'vert' });
    await verdict(ids.recente, 'fil-mesure-6', { verdict: 'rouge', etapes: [etape(1, 'rouge', 'modele_different')], rupture: 1, cause: 'modele_different', echantillon: 'controle', controle: 'ecart' });
    await cloreExecution(db, ids.recente, { statut: 'reussi', coutUsd: 0, comptes: {} });
    // Plus récentes mais jamais « la dernière mesure » : en échec, en cours, du banc.
    ids.echec = await ouvrirExecution(db, { ...execution, etiquette: 'echec' });
    await verdict(ids.echec, 'fil-mesure-1', { verdict: 'rouge', etapes: [etape(1, 'rouge', 'silence')], rupture: 1, cause: 'silence' });
    await cloreExecution(db, ids.echec, { statut: 'echec', coutUsd: 0, comptes: {} });
    ids.enCours = await ouvrirExecution(db, { ...execution, etiquette: 'en-cours' });
    await verdict(ids.enCours, 'fil-mesure-1', { verdict: 'rouge', etapes: [etape(1, 'rouge', 'silence')], rupture: 1, cause: 'silence' });
    ids.banc = await ouvrirExecution(db, { ...execution, mode: 'banc', versionOmbre: null, etiquette: 'banc' });
    await cloreExecution(db, ids.banc, { statut: 'reussi', coutUsd: 0, comptes: {} });
  });
  after(async () => { await base?.fermer(); });

  it('dernière = la plus récente réussie en mode rejeu ; évolution : réussies seulement, de la plus récente à la plus ancienne', async () => {
    const m = (await lireMesureFil(base.db))!;
    assert.equal(m.derniere.id, ids.recente);
    assert.deepEqual(m.evolution.map((e) => e.etiquette), ['recente', 'ancienne']);
  });
  it('comptes de la dernière : mesure seule pour les verdicts, contrôle en compte et accord, cause et étape de rupture', async () => {
    const d = (await lireMesureFil(base.db))!.derniere;
    assert.deepEqual([d.fils, d.mesure, d.controle, d.accords], [6, 4, 2, 1]);
    assert.deepEqual(d.verdicts, { vert: 2, ecart: 1, rouge: 0, bloque: 0, mis_de_cote: 0, non_mesurable: 0, panne: 0, non_joue: 1 });
    assert.deepEqual(d.causes.map((c) => [c.cause, c.n]), [['chemin_different', 1]]);
    assert.deepEqual(d.etapes, [{ etape: 2, n: 1 }]);
    assert.deepEqual(d.sujets.map((x) => [x.flux, x.n]), [['flux_1', 2], [null, 1], ['question_produit', 1]]);
  });
  it('borne du nombre d’exécutions lues', async () => {
    assert.deepEqual((await lireMesureFil(base.db, 1))!.evolution.map((e) => e.etiquette), ['recente']);
  });
  it('aucune exécution réussie : vide ; table absente : vide, jamais une levée', async () => {
    await base.sql`update executions_mesure set statut = 'echec' where statut = 'reussi' and mode = 'rejeu'`;
    assert.deepEqual(await lectureMesureFil(base.db), { etat: 'vide' });
    await base.sql`create schema if not exists vide_mesure`;
    // Une seule connexion (ouvrir : max 1) : le search_path posé vaut pour la lecture qui suit, sur un schéma sans les tables de la migration 0068.
    const sansTable = ouvrir(URL_BASE!);
    try {
      await sansTable.sql`set search_path to vide_mesure`;
      await assert.rejects(sansTable.sql`select 1 from executions_mesure`, { code: '42P01' });
      assert.deepEqual(await lectureMesureFil(sansTable.db), { etat: 'vide' });
    } finally {
      await sansTable.fermer();
    }
  });
});

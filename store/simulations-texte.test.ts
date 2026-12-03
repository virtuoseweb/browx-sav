// Sous-raison du texte par simulation (migration 0034, simulations.texte_inattendu) : migration additive, colonne nullable, contrainte (jamais remplie hors du
// motif piece_jointe_inattendue), relecture par requeteLignesJuge, comparaison du texte à la réponse de l'équipe (ecartTexteDe). Base jetable locale
// (SAV_TEST_DATABASE_URL, migrations appliquées) ; données synthétiques.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { PgDialect, getTableConfig } from 'drizzle-orm/pg-core';
import { router } from '../core/route.ts';
import type { Entree } from '../core/route/types.ts';
import { estPieceOmbre, reglePieceOmbre } from '../core/route/pieces.ts';
import { stockageOmbre } from '../jobs/ombre-humain.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { ecartTexteDe } from './ecarts.ts';
import * as s from './schema.ts';
import { simulations } from './schema-simulations.ts';
import { ecrireSimulation, motifTexteBorne, requeteLignesJuge } from './simulations.ts';
import type { LigneSimulation } from './simulations.ts';

const MIGRATION = readFileSync(new URL('./migrations/0034_simulations_texte_inattendu.sql', import.meta.url), 'utf8');

describe('migration 0034', () => {
  it('additive : une colonne nullable et une contrainte sur simulations, ni DROP, ni UPDATE, ni table neuve ; journal idx 34 après 0033', () => {
    assert.doesNotMatch(MIGRATION, /\b(DROP|RENAME|CREATE TABLE)\b|\b(UPDATE "|DELETE FROM|INSERT INTO)/i);
    assert.deepEqual([...MIGRATION.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]), ['simulations', 'simulations']);
    assert.match(MIGRATION, /ADD COLUMN "texte_inattendu" jsonb;/);
    assert.doesNotMatch(MIGRATION, /NOT NULL|DEFAULT/i, 'colonne nullable, sans défaut : les lignes existantes ne changent pas');
    const e = (JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] }).entries;
    const i = e.findIndex((x) => x.tag === '0034_simulations_texte_inattendu');
    assert.equal(e[i]!.idx, 34);
    assert.equal(e[i - 1]!.tag, '0033_ventes_jours');
    assert.ok(e[i]!.when > e[i - 1]!.when);
    assert.ok(existsSync(new URL('./migrations/0034_simulations_texte_inattendu.sql', import.meta.url)));
  });
});

describe('contrainte 0034 : le schéma Drizzle et le SQL de la migration disent la même chose', () => {
  it('le CHECK du schéma rendu en SQL est identique à celui de 0034 (clés en plus comprises)', () => {
    const c = getTableConfig(simulations).checks.find((x) => x.name === 'simulations_texte_inattendu')!;
    const rendu = new PgDialect().sqlToQuery(c.value).sql;
    const dansMigration = /CHECK \((.*)\);\s*$/s.exec(MIGRATION)![1]!;
    assert.equal(rendu, dansMigration);
    assert.match(dansMigration, /- array\['route', 'motif', 'lu'\]\) = '\{\}'::jsonb/);
  });
});

describe('ecartTexteDe : la route du texte contre ce que l\'équipe a fait', () => {
  const lu = (intentionTraitee: string) => ({ processus: 'suivi_info' as const, intentionTraitee });
  const t = (route: 'flux_1_C' | 'flux_4' | 'exception' | 'aucune_action', l = true) => ({ route, motif: 'm', lu: l });
  it('texte non lu, intentions absentes ou différentes, juge absent ou indéterminable : non comparable', () => {
    assert.deepEqual(ecartTexteDe(t('flux_1_C', false), 'suivi_colis', 'suivi_colis', lu('suivi_colis')), { verdict: 'non_comparable_texte_non_lu', ecart: 'non_comparable' });
    assert.equal(ecartTexteDe(t('flux_1_C'), null, null, lu('suivi_colis')).verdict, 'non_comparable_intention');
    assert.equal(ecartTexteDe(t('flux_1_C'), 'suivi_colis', 'retractation', lu('suivi_colis')).verdict, 'non_comparable_intention');
    assert.equal(ecartTexteDe(t('flux_1_C'), 'suivi_colis', 'suivi_colis', null).verdict, 'non_comparable_juge');
    assert.equal(ecartTexteDe(t('flux_1_C'), 'suivi_colis', 'suivi_colis', lu('indeterminable')).verdict, 'non_comparable_juge');
  });
  it('route de flux : concordant si l\'équipe a traité la même intention, sinon autre réponse ; exception : règle de l\'exception ; aucune action : rien mais l\'équipe a répondu', () => {
    assert.equal(ecartTexteDe(t('flux_1_C'), 'suivi_colis', 'suivi_colis', lu('suivi_colis')).ecart, 'concordant');
    assert.equal(ecartTexteDe(t('flux_4'), 'livre_non_recu', 'livre_non_recu', lu('suivi_colis')).ecart, 'autre_reponse');
    assert.equal(ecartTexteDe(t('exception'), 'suivi_colis', 'suivi_colis', lu('suivi_colis')).ecart, 'laisse_mais_automatisable');
    assert.equal(ecartTexteDe(t('exception'), 'suivi_colis', 'suivi_colis', lu('retractation')).ecart, 'autre_reponse');
    assert.equal(ecartTexteDe(t('aucune_action'), 'suivi_colis', 'suivi_colis', lu('suivi_colis')).ecart, 'rien_mais_equipe_a_repondu');
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const rejetteBase = (f: () => PromiseLike<unknown>, motif: RegExp) => assert.rejects(async () => { await f(); }, (e: unknown) => motif.test(String((e as { cause?: { message?: string } }).cause?.message ?? e)), String(motif));

describe('simulations.texte_inattendu sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageId = 0;
  let decisionId = 0;
  const sim = (filId: string, p: Partial<LigneSimulation> = {}): LigneSimulation => ({
    decisionId, filId, rang: 1, rangsDuFil: 1, messageGmail: `${filId}-1`, messageLe: new Date('2026-11-10T08:00:00Z'), contexteEquipeRetire: false, versionOmbre: 'v', passageId,
    route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [], urgente: false, motif: 'piece_jointe_inattendue', regle: 'R2.2', prenomPresent: false, etape: 'fin',
    sansClassifieur: false, source: 'chaine', ...p,
  });
  before(async () => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    await base.sql`truncate passages, fils, decisions, dossiers, simulations, avis_simulations, concordances restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    passageId = p!.id;
    for (const id of ['F1', 'F2', 'F3']) await base.db.insert(s.fils).values({ id });
    const [d] = await base.db.insert(s.decisions).values({
      passageId, filId: 'F1', messageGmail: 'F1-0', versionRouteur: 'reel', route: 'exception', routeAujourdhui: 'exception', actions: [], motif: 'fil_humain', regle: 'R11 a', urgente: false,
    }).returning({ id: s.decisions.id });
    decisionId = d!.id;
  });
  after(async () => { await base?.fermer(); });

  it('colonne nullable, sans défaut : une ligne écrite sans texte la garde nulle', async () => {
    const [c] = await base.sql`select is_nullable, column_default from information_schema.columns where table_name = 'simulations' and column_name = 'texte_inattendu'`;
    assert.deepEqual([c?.is_nullable, c?.column_default], ['YES', null]);
    await ecrireSimulation(base.db, sim('F1', { motif: 'modele', route: 'modele_brow_x', codeMessage: 'T6' }));
    const [l] = await base.db.select().from(simulations);
    assert.equal(l!.texteInattendu, null);
  });

  it('un fil sans pièce n\'a jamais la colonne remplie : refusée par la base hors du motif piece_jointe_inattendue', async () => {
    await rejetteBase(() => ecrireSimulation(base.db, sim('F1', { motif: 'modele', route: 'modele_brow_x', codeMessage: 'T6', texteInattendu: { route: 'flux_1_C', motif: 'x', lu: true } })), /simulations_texte_inattendu/);
    await rejetteBase(() => ecrireSimulation(base.db, sim('F2', { motif: 'intention_autre_sav_sans_flux', texteInattendu: { route: 'exception', motif: 'x', lu: true } })), /simulations_texte_inattendu/);
    assert.equal((await base.db.select().from(simulations)).length, 0);
  });

  it('sous le motif de la pièce : écrite et relue (route, motif, lu) ; route hors liste, motif libre ou lu absent refusés', async () => {
    assert.equal(await ecrireSimulation(base.db, sim('F1', { texteInattendu: { route: 'flux_1_C', motif: 'colis_en_acheminement', lu: true } })), true);
    const [l] = await base.db.select().from(simulations);
    assert.deepEqual(l!.texteInattendu, { route: 'flux_1_C', motif: 'colis_en_acheminement', lu: true });
    await rejetteBase(() => ecrireSimulation(base.db, sim('F2', { texteInattendu: { route: 'inconnue' as 'exception', motif: 'x', lu: true } })), /simulations_texte_inattendu/);
    await rejetteBase(() => ecrireSimulation(base.db, sim('F2', { texteInattendu: { route: 'exception', motif: 'Bonjour Madame Martin', lu: true } })), /simulations_texte_inattendu/);
    await rejetteBase(() => ecrireSimulation(base.db, sim('F3', { texteInattendu: { route: 'exception', motif: 'x' } as never })), /simulations_texte_inattendu/);
  });

  it('aucune clé en plus de route, motif et lu : un texte libre dans une autre clé est refusé par la base (écrivain et SQL direct)', async () => {
    await rejetteBase(() => ecrireSimulation(base.db, sim('F1', { texteInattendu: { route: 'exception', motif: 'x', lu: true, nom: 'CNI_Canari.jpg Mme Fictive' } as never })), /simulations_texte_inattendu/);
    await rejetteBase(() => ecrireSimulation(base.db, sim('F2', { texteInattendu: { route: 'exception', motif: 'x', lu: true, texte: 'Bonjour je suis Madame Fictive' } as never })), /simulations_texte_inattendu/);
    assert.equal((await base.db.select().from(simulations)).length, 0);
    assert.equal(await ecrireSimulation(base.db, sim('F1', { texteInattendu: { route: 'exception', motif: 'x', lu: true } })), true, 'les trois clés seules restent acceptées');
    // Même refus par SQL direct (la contrainte, pas l'écrivain, est la garantie).
    await rejetteBase(() => base.sql`update simulations set texte_inattendu = ${'{"route":"exception","motif":"x","lu":true,"nom":"CNI_Fictive.jpg"}'}::jsonb`, /simulations_texte_inattendu/);
  });

  it('requeteLignesJuge transmet la sous-raison de la simulation ; null pour une autre simulation et pour une décision réelle', async () => {
    await ecrireSimulation(base.db, sim('F1', { texteInattendu: { route: 'flux_4', motif: 'livre_non_recu', lu: true } }));
    await ecrireSimulation(base.db, sim('F2', { motif: 'modele', route: 'modele_brow_x', codeMessage: 'T6' }));
    await base.db.insert(s.decisions).values({
      passageId, filId: 'F3', messageGmail: 'F3-1', versionRouteur: 'reel', route: 'exception', routeAujourdhui: 'exception', actions: [], motif: 'intention_autre_sav_sans_flux', regle: 'R', urgente: false,
    });
    const lignes = await requeteLignesJuge(base.db, 'juge-test');
    assert.deepEqual(lignes.map((l) => [l.filId, l.cible.genre, l.texteInattendu]), [
      ['F1', 'simulation', { route: 'flux_4', motif: 'livre_non_recu', lu: true }], ['F2', 'simulation', null], ['F3', 'decision', null],
    ]);
  });
  // PIECE-JOINTE-OMBRE-PERSISTANCE : la ligne du rejeu complet pour une photo ignorée (route modèle, motif de la garde, règle marquée) passe les contraintes ;
  // la même ligne avec une exclusion dure (réservée aux exceptions) est refusée ; la règle marquée est relue par requeteLignesJuge.
  const ombre = (filId: string, p: Partial<LigneSimulation> = {}): LigneSimulation => sim(filId, {
    route: 'modele_brow_x', codeMessage: 'T11', regle: reglePieceOmbre({ motif: 'colis_en_route_lu', regle: '§3.1 suivi' }), texteInattendu: { route: 'modele_brow_x', motif: 'colis_en_route_lu', lu: true }, ...p,
  });

  it('photo ignorée en ombre : route modèle sous le motif de la pièce, règle marquée et texte lu acceptés ; exclusion dure refusée avec cette route', async () => {
    assert.equal(await ecrireSimulation(base.db, ombre('F1')), true);
    const [l] = await base.db.select().from(simulations);
    assert.deepEqual([l!.route, l!.routeAujourdhui, l!.codeMessage, l!.motif, estPieceOmbre(l!.regle)], ['modele_brow_x', 'exception', 'T11', 'piece_jointe_inattendue', true]);
    await rejetteBase(() => ecrireSimulation(base.db, ombre('F2', { exclusionDure: 'non_authentifie' })), /simulations_exclusion_dure/);
    await rejetteBase(() => ecrireSimulation(base.db, ombre('F3', { texteInattendu: null, route: 'modele_brow_x', motif: 'piece_jointe_inattendue', regle: 'x'.repeat(201) })), /simulations_codes|value too long/);
  });

  it('photo ignorée en ombre, chemin réel : stockageOmbre écrit la ligne par la vraie base au rejeu complet seulement, requeteLignesJuge relit la règle marquée', async () => {
    const reference = JSON.parse(readFileSync(new URL('../fixtures/routage/sorties-reference.json', import.meta.url), 'utf8')) as { scenarios: { id: string; entree: Entree }[] };
    const entree = reference.scenarios.find((c) => c.id === 'r293')!.entree;
    const sortie = router(entree);
    assert.equal(sortie.diagnostic.pieceIgnoreeOmbre?.code, 'T11');
    for (const [filId, complet] of [['F2', false], ['F3', true]] as const) {
      const st = stockageOmbre(
        { lireObservations: async () => [], ecrire: async () => true, ecrireSimulation: (l) => ecrireSimulation(base.db, l) },
        { cibles: [{ decisionId, filId, messageGmail: `${filId}-1`, versionRouteur: 'reel' }], versionOmbre: 'v~x', source: 'chaine', reponses: new Map(), rejeuComplet: complet,
          rang: { rang: 1, reponseId: null, reponseLe: null, contexteEquipeRetire: false, fil: { id: filId, messages: [] } }, rangsDuFil: 1, ecrites: { n: 0, simulations: 0 } },
      );
      await st.enregistrer({ passageId, filId, messageGmail: `${filId}-1`, versionRouteur: 'reel', sortie, A: null, B: null, tokens: null, demandeurHache: null, numerosExtraits: [], entree } as never, null, {} as never);
    }
    const lignes = await requeteLignesJuge(base.db, 'juge-test');
    assert.deepEqual(lignes.map((l) => [l.filId, l.route, l.codeMessage, estPieceOmbre(l.regle)]), [['F2', 'exception', null, false], ['F3', 'modele_brow_x', 'T11', true]]);
    assert.deepEqual((await base.db.select().from(simulations)).map((l) => l.routeAujourdhui), ['exception', 'exception']);
  });
});

describe('motifTexteBorne : le motif du texte tient toujours dans la classe de la contrainte', () => {
  it('remplace tout caractère hors classe, borne à 200, jamais vide ; un motif conforme est inchangé', () => {
    assert.equal(motifTexteBorne('colis_en_acheminement:T6.a-b'), 'colis_en_acheminement:T6.a-b');
    assert.equal(motifTexteBorne('Bonjour Madame é'), 'Bonjour_Madame__');
    assert.equal(motifTexteBorne('x'.repeat(250)).length, 200);
    assert.equal(motifTexteBorne(''), '_');
    for (const v of ['a b', 'é', '\n', '"; drop', '']) assert.match(motifTexteBorne(v), /^[A-Za-z0-9_.:-]{1,200}$/);
  });
});

// Route d'ombre « première lecture » : table routes_ombre (migration 0023), sélection des cibles, écriture unique, interrupteur, isolement des
// vues, et mesure (scripts/mesure-ombre.ts). Sans base : migration relue, concordance des listes, rapport de mesure. Sur base jetable
// (SAV_TEST_DATABASE_URL locale, migrée par node store/migrer.ts) : le reste. Données synthétiques, tables vidées.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { ROUTES } from '../core/route/types.ts';
import { controlerDisjoncteur, depotDisjoncteurReel } from '../jobs/disjoncteur.ts';
import { MARQUEUR_OMBRE } from '../jobs/ombre-humain.ts';
import { EN_TETE, GROUPES_ATTENDUS, RACINE_DEPOT, rapportOmbre, sortiePermise } from '../scripts/mesure-ombre.ts';
import type { LigneMesure } from '../scripts/mesure-ombre.ts';
import { compteurs } from './canvas.ts';
import { miseEnService } from './mesure-simulations.ts';
import type { LigneMesureSimulation } from './revue-simulations.ts';
import { deverrouiller, ouvrir, requeteDecisionsDepuis, requetePassagesDepuis, verrouiller } from './db.ts';
import { empreinteConfiguration } from './modeles.ts';
import type { Base } from './db.ts';
import {
  CLE_OMBRE, ESPACEMENT_ESSAIS_H, ESSAIS_OMBRE_MAX, compterCiblesOmbre, deverrouillerOmbre, lireCouvertureHumain, ecrireOmbre, empreinteOmbre, lireInterrupteurOmbre, noterEssais,
  requeteAbandonsOmbre, requeteCiblesOmbre, requeteComptesOmbre, requeteConcordance, requeteRoutesOmbre, tableOmbrePresente, verrouillerOmbre,
} from './ombre-humain.ts';
import type { LigneOmbre } from './ombre-humain.ts';
import { ecrireSimulation, fermerRangOuvert, rangsOuverts, requeteLignesJuge } from './simulations.ts';
import type { LigneSimulation } from './simulations.ts';
import * as s from './schema.ts';
import { SOURCES_OMBRE, essaisOmbre, routesOmbre } from './schema-ombre.ts';
import { SANS_FILTRE, requeteComptesExceptions, requeteExceptions, requeteFile, requetePassages } from './tableau.ts';

const V = 'routeur-ombre';
const MIGRATION = readFileSync(new URL('./migrations/0023_routes_ombre.sql', import.meta.url), 'utf8');

describe('migration 0023 et listes fermées', () => {
  it('purement additive : deux tables neuves, leurs clés étrangères et un index ; rien sur decisions ni aucune autre table', () => {
    assert.doesNotMatch(MIGRATION, /\b(DROP|RENAME)\b|\b(UPDATE "|DELETE FROM|INSERT INTO)/i);
    const instructions = MIGRATION.split('--> statement-breakpoint').map((x) => x.trim().replace(/;$/, ''));
    assert.deepEqual(instructions.map((x) => /^(CREATE TABLE|ALTER TABLE|CREATE INDEX) "(\w+)"/.exec(x)?.slice(1, 3).join(' ')), [
      'CREATE TABLE essais_ombre', 'CREATE TABLE routes_ombre', 'ALTER TABLE essais_ombre', 'ALTER TABLE routes_ombre', 'ALTER TABLE routes_ombre',
      'ALTER TABLE routes_ombre', 'CREATE INDEX routes_ombre_calcule_le',
    ]);
    assert.doesNotMatch(MIGRATION, /ALTER TABLE "decisions"|"decisions" (ADD|DROP|ALTER)/);
    assert.deepEqual([...MIGRATION.matchAll(/REFERENCES "public"\."(\w+)"\("id"\) ON DELETE no action/g)].map((m) => m[1]), ['decisions', 'decisions', 'fils', 'passages']);
    assert.match(MIGRATION, /"decision_id" integer PRIMARY KEY NOT NULL/);
  });

  it('les CHECK reprennent ROUTES (core/route/types.ts) et SOURCES_OMBRE, mot pour mot', () => {
    const liste = (nom: string) => /CONSTRAINT "routes_ombre_(\w+)" CHECK \("routes_ombre"\."\w+" in \(([^)]*)\)\)/g;
    const checks = Object.fromEntries([...MIGRATION.matchAll(liste(''))].map((m) => [m[1], m[2]!.split(', ').map((v) => v.slice(1, -1))]));
    assert.deepEqual(checks.route, [...ROUTES]);
    assert.deepEqual(checks.route_aujourdhui, [...ROUTES]);
    assert.deepEqual(checks.source, [...SOURCES_OMBRE]);
  });

  it('l\'interrupteur n\'est pas réglable depuis l\'application (absent de CLES_REGLABLES, aucun écran)', () => {
    const reglages = readFileSync(new URL('./reglages.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(reglages, /ombre_humain|CLE_OMBRE/);
    assert.equal(CLE_OMBRE, 'ombre_humain_active');
  });
});

describe('mesure (scripts/mesure-ombre.ts), sans base', () => {
  const ligne = (p: Partial<LigneMesure>): LigneMesure => ({
    filId: 'f', memeMessage: true, route: 'modele_brow_x', codeMessage: 'T6', motif: 'm', flux: 'flux_4', reponseEquipeGmailId: 'e1',
    reponseEquipeLe: new Date('2026-11-12T09:00:00Z'), source: 'chaine', versionOmbre: 'v1', decideLe: new Date('2026-11-12T09:30:00Z'),
    calculeLe: new Date('2026-11-12T10:00:00Z'), ...p,
  });
  const maintenant = new Date('2026-11-13T12:00:00Z');
  it('en-tête fixe ; chaîne et rattrapage jamais agrégés ; meme_message faux exclu ; seuil 300 pour flux_1_A2 ; débit nul = non estimable', () => {
    const r = rapportOmbre([
      ligne({ filId: 'a' }), ligne({ filId: 'b' }), ligne({ filId: 'c', memeMessage: false }),
      ligne({ filId: 'd', route: 'flux_1_A2', codeMessage: 'T1', flux: 'flux_1' }),
      ligne({ filId: 'e', route: 'exception', codeMessage: null, motif: 'intention_autre_sav_sans_flux', flux: null }),
      ligne({ filId: 'g', source: 'rattrapage', calculeLe: new Date('2026-10-01T10:00:00Z') }),
    ], maintenant);
    assert.ok(r.includes(EN_TETE));
    assert.match(r, /## Source chaine, version courante v1 : 5 ligne\(s\), dont 1 exclue\(s\)/);
    assert.match(r, /\| flux_4 \| 2 \| 0 \| 98 \| [0-9.]+ \| \d+ \|/);
    assert.match(r, /\| flux_1_A2 \(écriture externe\) \| 1 \| 0 \| 299 \|/);
    assert.match(r, /## Source rattrapage, version courante v1 : 1 ligne\(s\)/);
    assert.match(r, /\| flux_4 \| 1 \| 0 \| 99 \| 0\.00 \| non estimable \|/, 'rattrapage : sa propre ligne, hors de la fenêtre de débit');
    assert.match(r, /- exception intention_autre_sav_sans_flux : 1/);
    assert.doesNotMatch(r, /\| chaine \| c \|/, 'la ligne réécrite n\'entre pas dans la feuille de revue');
    assert.match(r, /\| chaine \| v1 \| a \| modele_brow_x \| T6 \| 1\.0 \| e1 \| 2026-11-12T09:00:00\.000Z \|/);
  });
  it('coût : jetons A et B additionnés sur les passages d\'ombre, prix par demande classée ; non mesurable sans jetons par classifieur', () => {
    const lignes = [ligne({ filId: 'a', sansClassifieur: false }), ligne({ filId: 'b', sansClassifieur: false }), ligne({ filId: 'c', sansClassifieur: true })];
    const r = rapportOmbre(lignes, maintenant, [], [
      { jetons_A_entree: 1_000_000, jetons_B_sortie: 100_000, tokens_entree: 5 },
      null,
      { jetons_B_cache_lecture: 1_000_000, jetons_A_sortie: 0 },
    ]);
    assert.match(r, /\| A \| 1000000 \| 0 \| 0 \| 0 \| 0\.1000 \|/);
    assert.match(r, /\| B \| 0 \| 0 \| 1000000 \| 100000 \| 1\.1000 \|/);
    assert.match(r, /Total 1\.2000 \$ pour 3 passage\(s\) et 3 ligne\(s\), dont 2 classée\(s\) par A et B : 0\.60000 \$ par demande classée\./);
    assert.match(rapportOmbre(lignes, maintenant, [], [{ tokens_entree: 5 }]), /Non mesurable : aucun passage d'ombre ne porte les jetons par classifieur\./);
  });
  it('version : le compte repart à zéro au changement de version (60 en v1 puis 40 en v2 : reste 60, pas 0) ; v1 listée en historique', () => {
    const v1 = Array.from({ length: 60 }, (_, i) => ligne({ filId: `a${i}`, versionOmbre: 'v1', calculeLe: new Date('2026-11-05T10:00:00Z') }));
    const v2 = Array.from({ length: 40 }, (_, i) => ligne({ filId: `b${i}`, versionOmbre: 'v2' }));
    const r = rapportOmbre([...v1, ...v2], maintenant);
    assert.match(r, /## Source chaine, version courante v2 : 40 ligne\(s\)/);
    assert.match(r, /\| flux_4 \| 40 \| 0 \| 60 \|/);
    assert.match(r, /Versions antérieures \(historique, hors compte\) : v1 \(60\)/);
  });
  it('débit après changement de version : compté depuis le premier calcul de la version courante, pas sur dix jours', () => {
    const v1 = Array.from({ length: 30 }, (_, i) => ligne({ filId: `a${i}`, versionOmbre: 'v1', calculeLe: new Date('2026-11-05T10:00:00Z') }));
    const v2 = Array.from({ length: 6 }, (_, i) => ligne({ filId: `b${i}`, versionOmbre: 'v2', calculeLe: new Date('2026-11-12T10:00:00Z') }));
    const r = rapportOmbre([...v1, ...v2], maintenant); // jeudi 12 puis vendredi 13 : 2 jours ouvrés
    assert.match(r, /Débit compté depuis le 2026-11-12 \(2 jour\(s\) ouvré\(s\)\)/);
    assert.match(r, /\| flux_4 \| 6 \| 0 \| 94 \| 3\.00 \| 32 \|/);
  });
  it('flux attendus listés même jamais observés (n = 0, reste 100 ou 300, non estimable), sans ligne comme avec des lignes', () => {
    for (const lignes of [[], [ligne({})]]) {
      const tout = rapportOmbre(lignes, maintenant);
      const r = tout.slice(tout.indexOf('## Source chaine'), tout.indexOf('## Source rattrapage')); // section non vide quand une ligne existe
      for (const g of GROUPES_ATTENDUS) {
        if (lignes.length === 1 && g === 'flux_4') continue;
        const reste = g.startsWith('flux_1_A2') ? 300 : 100;
        assert.ok(r.includes(`| ${g} | 0 | 0 | ${reste} | 0.00 | non estimable |`), `${g} (${lignes.length} ligne)`);
      }
    }
    assert.ok(GROUPES_ATTENDUS.includes('flux_1') && GROUPES_ATTENDUS.includes('flux_4') && GROUPES_ATTENDUS.includes('flux_1_A2 (écriture externe)'));
  });
  it('délai de lecture : une ligne calculée 3 jours après la décision est comptée « lue tard » et son délai figure dans la feuille ; abandons comptés', () => {
    const r = rapportOmbre([ligne({ filId: 't', decideLe: new Date('2026-11-09T10:00:00Z') })], maintenant, [{ decisionId: 7, essais: 3 }, { decisionId: 8, essais: 3 }]);
    assert.match(r, /\| flux_4 \| 1 \| 1 \| 99 \|/);
    assert.match(r, /\| chaine \| v1 \| t \| modele_brow_x \| T6 \| 72\.0 \|/);
    assert.match(r, /Cibles perdues \(tentées sans ligne d'ombre, hors mesure\) : 2, dont 2 après 3 tentatives et 0 sorties de la fenêtre de 3 jours/);
    assert.match(rapportOmbre([], maintenant, [{ decisionId: 9, essais: 2 }]), /: 1, dont 0 après 3 tentatives et 1 sorties de la fenêtre/);
    const avant = rapportOmbre([ligne({ filId: 'w', reponseEquipeLe: new Date('2026-11-10T09:00:00Z') })], maintenant);
    assert.match(avant, /\| flux_4 \| 1 \| 1 \| 99 \|/, 'décision récente mais équipe ayant répondu 2 jours plus tôt : lue tard');
    assert.match(avant, /\| chaine \| v1 \| w \| modele_brow_x \| T6 \| 49\.0 \|/);
  });
  it('borne 3/n : lue dans les avis de l\'équipe (jamais inventée) ; sans avis lus, sans carte jugée, avec une erreur : le motif', () => {
    const avis = (verdict: 'juste' | 'a_corriger') => [{ auteur: 'a@b.test', verdict, attendu: verdict === 'juste' ? null : 'T1' as const, note: null }];
    const carte = (i: number, a: ReturnType<typeof avis>): LigneMesureSimulation => ({
      cible: { genre: 'simulation', id: i }, filId: `f${i}`, dossierId: i, flux: 'flux_4', route: 'modele_brow_x', codeMessage: 'T6', actions: [], regle: 'R', motif: 'm', version: 'v1', rang: 1,
      le: new Date('2026-11-12T10:00:00Z'), avis: a, concordance: null,
    });
    const lignes = [ligne({ filId: 'a' })];
    const sans = rapportOmbre(lignes, maintenant);
    assert.match(sans, /\| flux_4 \| 1 \| 0 \| 99 \| [0-9.]+ \| \d+ \| non affichée \(avis non lus\) \|/);
    assert.doesNotMatch(sans, /aucune revue enregistrée|non persisté/);
    const zero = rapportOmbre(lignes, maintenant, [], [], miseEnService([carte(1, [])]));
    assert.match(zero, /non affichée \(aucune carte jugée\)/);
    const juges = Array.from({ length: 30 }, (_, i) => carte(i + 1, avis('juste')));
    assert.match(rapportOmbre(lignes, maintenant, [], [], miseEnService(juges)), /\| flux_4 \| 1 \| 0 \| 99 \| [0-9.]+ \| \d+ \| 10\.0 % \(3\/30\) \|/);
    assert.match(rapportOmbre(lignes, maintenant, [], [], miseEnService([...juges, carte(99, avis('a_corriger'))])), /non affichée \(1 à corriger sur 31 jugée\(s\)\)/);
  });
  it('sortie : hors du dépôt ou sous data/ seulement', () => {
    assert.equal(sortiePermise(join(tmpdir(), 'mesure.md')), true);
    assert.equal(sortiePermise(join(RACINE_DEPOT, 'data', 'mesure.md')), true);
    assert.equal(sortiePermise(join(RACINE_DEPOT, 'docs', 'mesure.md')), false);
    assert.equal(sortiePermise(join(RACINE_DEPOT, '..x.md')), false, 'nom qui commence par « .. », dans le dépôt');
    assert.equal(sortiePermise(join(RACINE_DEPOT.toUpperCase(), 'docs', 'mesure.md')), false, 'casse différente, même dossier sur APFS');
    assert.equal(sortiePermise(join(RACINE_DEPOT, '..', 'voisin.md')), true);
    assert.equal(sortiePermise(join(RACINE_DEPOT, 'mesure.md')), false);
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const JOUR = 86_400_000;
const ilYa = (h: number) => new Date(Date.now() - h * 3_600_000);

describe('routes_ombre sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageId = 0;
  async function decision(filId: string, messageGmail: string, o: { motif?: string; version?: string; le?: Date; route?: 'exception' | 'modele_brow_x' } = {}): Promise<number> {
    await base.db.insert(s.fils).values({ id: filId }).onConflictDoNothing();
    const [d] = await base.db.insert(s.decisions).values({
      passageId, filId, messageGmail, versionRouteur: o.version ?? 'routeur-reel', route: o.route ?? 'exception', routeAujourdhui: o.route ?? 'exception',
      codeMessage: o.route === 'modele_brow_x' ? 'T6' : null, actions: [], motif: o.motif ?? 'fil_humain', regle: 'R11 a', urgente: false, decideLe: o.le ?? ilYa(1),
    }).returning({ id: s.decisions.id });
    return d!.id;
  }
  const ligne = (decisionId: number, filId: string, p: Partial<LigneOmbre> = {}): LigneOmbre => ({
    decisionId, filId, messageGmail: `${filId}-1`, memeMessage: true, versionDecision: 'routeur-reel', versionOmbre: 'routeur-ombre', passageId,
    route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T6', motif: 'modele', regle: 'R', flux: 'flux_4', sansClassifieur: false,
    source: 'chaine', ...p,
  });

  const simulation = (decisionId: number, filId: string, rang: number, p: Partial<LigneSimulation> = {}): LigneSimulation => ({
    decisionId, filId, rang, rangsDuFil: rang, messageGmail: `${filId}-${rang}`, contexteEquipeRetire: rang > 1, versionOmbre: V, passageId, route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x',
    codeMessage: 'T6', actions: [], urgente: false, motif: 'modele', regle: 'R', prenomPresent: false, etape: 'fin', sansClassifieur: false, source: 'chaine', ...p,
  });

  before(async () => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    await base.sql`truncate passages, fils, decisions, dossiers, parametres, routes_ombre, essais_ombre, simulations, alertes, exceptions_traitees restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    passageId = p!.id;
  });
  after(async () => { await base?.fermer(); });

  it('table présente (migration appliquée) ; interrupteur : absent, non, OUI = coupé ; oui seul ouvre', async () => {
    assert.equal(await tableOmbrePresente(base.db), true);
    assert.equal(await lireInterrupteurOmbre(base.db), false);
    for (const [v, attendu] of [['non', false], ['OUI', false], [' oui', false], ['oui', true]] as const) {
      await base.sql`delete from parametres where cle = ${CLE_OMBRE}`;
      await base.db.insert(s.parametres).values({ cle: CLE_OMBRE, valeur: v });
      assert.equal(await lireInterrupteurOmbre(base.db), attendu, v);
    }
  });

  it('requeteConcordance : une ligne par ligne d\'ombre, treize champs de codes et d\'identifiants (ni flux, ni texte), plus anciennes d\'abord, lecture seule', async () => {
    const a = await decision('A', 'a1', { le: ilYa(30) });
    const b = await decision('B', 'b1', { le: ilYa(29), route: 'modele_brow_x' });
    await ecrireOmbre(base.db, ligne(b, 'B', { intentionA: 'livre_non_recu', intentionB: 'livre_non_recu', reponseEquipeGmailId: 'rep-b', memeMessage: false, source: 'rattrapage' }));
    await ecrireOmbre(base.db, ligne(a, 'A', { route: 'exception', routeAujourdhui: 'exception', codeMessage: null, motif: 'fil_humain', flux: null, sansClassifieur: true }));
    const avant = await base.sql`select (select count(*) from routes_ombre) as r, (select count(*) from decisions) as d, (select count(*) from essais_ombre) as e, (select count(*) from passages) as p`;
    const lues = await requeteConcordance(base.db);
    assert.deepEqual(lues.map((x) => x.decisionId), [b, a], 'ordre de calcul puis identifiant');
    assert.deepEqual(Object.keys(lues[0]!).sort(), [
      'codeMessage', 'decisionId', 'filId', 'intentionA', 'intentionB', 'memeMessage', 'messageGmail', 'motif', 'reponseEquipeGmailId', 'route', 'sansClassifieur', 'source', 'versionOmbre',
    ]);
    assert.deepEqual(lues[0], {
      decisionId: b, filId: 'B', messageGmail: 'B-1', memeMessage: false, route: 'modele_brow_x', codeMessage: 'T6', motif: 'modele', intentionA: 'livre_non_recu',
      intentionB: 'livre_non_recu', sansClassifieur: false, reponseEquipeGmailId: 'rep-b', source: 'rattrapage', versionOmbre: 'routeur-ombre',
    });
    assert.deepEqual([lues[1]!.motif, lues[1]!.codeMessage, lues[1]!.sansClassifieur, lues[1]!.reponseEquipeGmailId], ['fil_humain', null, true, null]);
    assert.deepEqual(await base.sql`select (select count(*) from routes_ombre) as r, (select count(*) from decisions) as d, (select count(*) from essais_ombre) as e, (select count(*) from passages) as p`, avant);
  });

  it('i. cibles : première décision du routeur du fil, fil_humain, réelle, récente, sans simulation de cette version ; ni exécuteur, ni rejeu, ni relance ; plus anciennes d\'abord, limite', async () => {
    const a = await decision('A', 'a1', { le: ilYa(30) });
    await decision('B', 'b0', { motif: 'intention_autre_sav_sans_flux', le: ilYa(29) });
    await decision('B', 'b1', { le: ilYa(28) }); // pas la première du fil
    await decision('C', 'c1', { version: 'routeur-reel-rejeu', le: ilYa(27) }); // rejeu
    await decision('D', 'envoi:12', { le: ilYa(26) }); // exécuteur : jamais cible, jamais « décision antérieure »
    const d = await decision('D', 'd1', { le: ilYa(25) });
    await decision('E', 'e0', { motif: 'intention_autre_sav_sans_flux', version: 'routeur-x-rejeu', le: ilYa(24) }); // rejeu antérieur : ne compte pas
    const e = await decision('E', 'e1', { le: ilYa(23) });
    await decision('F', 'f1', { version: 'routeur-reel+fil:9', le: ilYa(22) }); // relance
    await decision('G', 'g1', { le: new Date(Date.now() - 4 * JOUR) }); // hors fenêtre
    const h = await decision('H', 'h1', { le: ilYa(21) });
    await ecrireSimulation(base.db, simulation(h, 'H', 1)); // déjà simulée à cette version
    await decision('I', 'i1', { motif: 'intention_autre_sav_sans_flux', le: ilYa(20) }); // autre motif
    assert.deepEqual((await requeteCiblesOmbre(base.db, { jours: 3, limite: 6, version: V })).map((c) => [c.decisionId, c.filId, c.messageGmail, c.versionRouteur]),
      [[a, 'A', 'a1', 'routeur-reel'], [d, 'D', 'd1', 'routeur-reel'], [e, 'E', 'e1', 'routeur-reel']]);
    assert.deepEqual((await requeteCiblesOmbre(base.db, { jours: 3, limite: 2, version: V })).map((c) => c.decisionId), [a, d]);
    assert.equal((await requeteCiblesOmbre(base.db, { jours: 5, limite: 10, version: V })).length, 4, 'fenêtre de 5 jours : G entre');
  });

  // Rejeu restreint (lot REJEU-AUTOCORRECTION-1126) : seuls les fils non verts de la dernière exécution RÉUSSIE de mesure de l'étiquette source.
  it('i6. rejeu restreint : fils non verts de la dernière exécution réussie de l\'étiquette source seulement, contrôle compris ; hors rejeu complet, sans effet', async () => {
    const a = await decision('A', 'a1', { le: ilYa(30) });
    const b = await decision('B', 'b1', { le: ilYa(29) });
    const c = await decision('C', 'c1', { le: ilYa(28) });
    const d = await decision('D', 'd1', { le: ilYa(27) });
    const execution = async (etiquette: string, statut: 'reussi' | 'echec', verdicts: [string, string, string][]): Promise<void> => {
      const [x] = await base.sql`insert into executions_mesure (mode, etiquette, version_juge, version_comparateur, statut, fin) values ('rejeu', ${etiquette}, 'j', 'c', ${statut}, now()) returning id`;
      for (const [filId, verdict, echantillon] of verdicts) {
        await base.sql`insert into verdicts_fil (execution_id, fil_id, echantillon, etapes, nb_etapes, verdict, etape_rupture, cause_rupture)
          values (${x!.id}, ${filId}, ${echantillon}, ${JSON.stringify([{ rang: 1, statut: verdict }])}::jsonb, 1, ${verdict}, ${verdict === 'vert' ? null : 1}, ${verdict === 'vert' ? null : 'modele_different'})`;
      }
    };
    await base.sql`truncate executions_mesure restart identity cascade`;
    await execution('ref1', 'reussi', [['A', 'vert', 'mesure'], ['B', 'vert', 'mesure'], ['C', 'vert', 'mesure'], ['D', 'vert', 'mesure']]);
    await execution('ref1', 'reussi', [['A', 'rouge', 'mesure'], ['B', 'vert', 'mesure'], ['C', 'ecart', 'controle'], ['D', 'vert', 'mesure']]);
    await execution('ref1', 'echec', [['B', 'rouge', 'mesure'], ['D', 'rouge', 'mesure']]); // plus récente, en échec : jamais lue
    await execution('autre', 'reussi', [['D', 'rouge', 'mesure']]); // autre étiquette
    const restreint = { jours: 60, limite: 10, version: `${V}~ref2`, complet: true, nonVertsDe: 'ref1' };
    assert.deepEqual((await requeteCiblesOmbre(base.db, restreint)).map((x) => x.decisionId), [a, c]);
    assert.equal(await compterCiblesOmbre(base.db, restreint), 2);
    assert.deepEqual((await requeteCiblesOmbre(base.db, { ...restreint, nonVertsDe: 'inconnue' })).map((x) => x.decisionId), [], 'étiquette sans exécution : aucune cible');
    assert.deepEqual((await requeteCiblesOmbre(base.db, { ...restreint, nonVertsDe: undefined })).map((x) => x.decisionId), [a, b, c, d], 'sans restriction : tout');
    assert.deepEqual((await requeteCiblesOmbre(base.db, { ...restreint, complet: false })).map((x) => x.decisionId), [a, b, c, d], 'chaîne : la restriction ne s\'applique jamais');
  });

  // Cible élargie : fil devenu HUMAIN dont la première décision n'est pas fil_humain, sans envoi, ticket ni brouillon réel du service.
  it('i5. cible élargie : fil HUMAIN quelle que soit sa première décision ; écartée par un envoi, un ticket ou un brouillon réel (fil ou dossier) ; ni NOUVEAU ni annulé/échec ne l\'écartent', async () => {
    const humain = async (filId: string, o: { motif?: string; route?: 'exception' | 'modele_brow_x'; etat?: string } = {}) => {
      const id = await decision(filId, `${filId}-1`, { motif: o.motif ?? 'classification_absente', route: o.route ?? 'exception', le: ilYa(2) });
      await base.sql`update fils set etat = ${o.etat ?? 'HUMAIN'} where id = ${filId}`;
      return id;
    };
    const envoi = async (decisionId: number, filId: string, statut: string) => base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut)
      values (${passageId}, ${decisionId}, ${filId}, 'm', 'T6', 'T6', ${`<${filId}-${statut}@x>`}, ${statut})`;
    const origine = await decision('O', 'o1', { le: ilYa(5) }); // cible d'origine : fil_humain, état NOUVEAU
    const h1 = await humain('H1');
    const h2 = await humain('H2'); await envoi(h2, 'H2', 'envoye');
    const h3 = await humain('H3');
    const h4 = await humain('H4'); await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut) values (${passageId}, ${h4}, '#1', 'F1', 'cree')`;
    const h5 = await humain('H5'); await base.sql`insert into brouillons (passage_id, decision_id, fil_id, message_gmail, code_message, modele, statut) values (${passageId}, ${h5}, 'H5', 'm', 'T6', 'T6', 'cree')`;
    const h6 = await humain('H6'); await envoi(h6, 'H6', 'annule');
    const h7 = await humain('H7'); await base.sql`insert into tickets (passage_id, decision_id, commande, code_action, statut) values (${passageId}, ${h7}, '#2', 'F1', 'echec')`;
    await humain('H8', { etat: 'NOUVEAU' }); // pas HUMAIN : jamais cible
    const h9 = await humain('H9', { motif: 'modele', route: 'modele_brow_x' });
    const cibles = await requeteCiblesOmbre(base.db, { jours: 3, limite: 50, version: V });
    assert.deepEqual(cibles.map((c) => [c.decisionId, c.etendue]), [[origine, false], [h1, true], [h3, true], [h6, true], [h7, true], [h9, true]]);
    // H3 : aucun envoi sur son fil ; un envoi sur un AUTRE fil de son dossier l'écarte.
    await base.sql`insert into dossiers default values`;
    await base.sql`update decisions set dossier_id = 1 where id = ${h3}`;
    const autre = await decision('H3b', 'h3b1', { motif: 'x', le: ilYa(40) });
    await base.sql`insert into envois (passage_id, decision_id, fil_id, message_gmail, code_message, modele, message_id, statut, dossier_id) values (${passageId}, ${autre}, 'H3b', 'm', 'T6', 'T6', '<h3b@x>', 'prevu', 1)`;
    assert.deepEqual((await requeteCiblesOmbre(base.db, { jours: 3, limite: 50, version: V })).map((c) => c.decisionId), [origine, h1, h6, h7, h9]);
    assert.equal(await compterCiblesOmbre(base.db, { jours: 3, version: V }), 5, 'le compte ignore le plafond');
    assert.deepEqual((await requeteCiblesOmbre(base.db, { jours: 3, limite: 2, version: V })).map((c) => c.decisionId), [origine, h1]);
    // Ticket rattaché au DOSSIER seulement (décision d'un autre fil du même dossier) : écarte aussi.
    const h10 = await humain('H10');
    const [{ id: dossier10 }] = await base.sql`insert into dossiers default values returning id` as unknown as { id: number }[];
    await base.sql`update decisions set dossier_id = ${dossier10!} where id = ${h10}`;
    assert.ok((await requeteCiblesOmbre(base.db, { jours: 3, limite: 50, version: V })).some((c) => c.decisionId === h10), 'avant le ticket : cible');
    const ailleurs = await decision('H10b', 'h10b1', { motif: 'x', le: ilYa(40) });
    await base.sql`insert into tickets (passage_id, decision_id, dossier_id, commande, code_action, statut) values (${passageId}, ${ailleurs}, ${dossier10!}, '#3', 'F1', 'cree')`;
    assert.ok(!(await requeteCiblesOmbre(base.db, { jours: 3, limite: 50, version: V })).some((c) => c.decisionId === h10), 'ticket du dossier : écartée');
  });

  it('i5b. cible élargie : seule la PREMIÈRE décision du fil est cible ; l\'abandon ne compte pas une cible simulée (pas de ligne routes_ombre)', async () => {
    const premiere = await decision('P', 'p1', { motif: 'classification_absente', le: ilYa(3) });
    await decision('P', 'p2', { motif: 'fil_humain', le: ilYa(1) }); // la cliente a réécrit : la 346 du dossier 54
    await base.sql`update fils set etat = 'HUMAIN' where id = 'P'`;
    assert.deepEqual((await requeteCiblesOmbre(base.db, { jours: 3, limite: 5, version: V })).map((c) => [c.decisionId, c.etendue]), [[premiere, true]]);
    await noterEssais(base.db, [premiere]);
    assert.deepEqual((await requeteAbandonsOmbre(base.db)).map((a) => a.decisionId), [], 'une tentative récente n\'est pas un abandon');
    await base.sql`update decisions set decide_le = now() - interval '4 days' where fil_id = 'P'`;
    assert.deepEqual((await requeteAbandonsOmbre(base.db)).map((a) => a.decisionId), [premiere], 'sortie de la fenêtre sans simulation : perdue');
    await ecrireSimulation(base.db, simulation(premiere, 'P', 1, { reponseEquipeGmailId: 'e1', reponseEquipeLe: ilYa(2) }));
    assert.deepEqual(await requeteAbandonsOmbre(base.db), [], 'simulée : plus perdue, bien que sans ligne routes_ombre');
  });

  it('i6. ligne ouverte (rang > 1 sans réponse) : remplacée tant qu\'elle est ouverte, fermée par la réponse, jamais touchée ensuite ; une ligne avec réponse et le rang 1 : premier calcul gagnant', async () => {
    const d = await decision('R', 'r1');
    await ecrireSimulation(base.db, simulation(d, 'R', 1, { reponseEquipeGmailId: 'e1', reponseEquipeLe: ilYa(2) }));
    assert.equal(await ecrireSimulation(base.db, simulation(d, 'R', 2, { rangsDuFil: 2, messageGmail: 'c2' })), true);
    assert.deepEqual([...(await rangsOuverts(base.db, 'R', V)).keys()], [2]);
    // La cliente réécrit : même ligne, nouveau message, nouveau calcul, rangs du fil à jour.
    await base.sql`update simulations set calcule_le = calcule_le - interval '1 hour'`;
    assert.equal(await ecrireSimulation(base.db, simulation(d, 'R', 2, { rangsDuFil: 3, messageGmail: 'c3', codeMessage: 'T7' })), true);
    const [l] = await base.sql`select message_gmail, code_message, rangs_du_fil, calcule_le > now() - interval '1 minute' as frais, id from simulations where rang = 2`;
    assert.deepEqual([l!.message_gmail, l!.code_message, l!.rangs_du_fil, l!.frais], ['c3', 'T7', 3, true]);
    // Rang 1 : jamais remplacé.
    assert.equal(await ecrireSimulation(base.db, simulation(d, 'R', 1, { codeMessage: 'T9' })), false);
    // L'équipe répond sans que l'entrée change : seules les deux colonnes de réponse, même identifiant de ligne.
    assert.equal(await fermerRangOuvert(base.db, 'R', V, 2, { id: 'e2', le: ilYa(1) }), true);
    assert.equal(await fermerRangOuvert(base.db, 'R', V, 2, { id: 'e3', le: ilYa(1) }), false, 'ligne déjà fermée');
    assert.equal(await fermerRangOuvert(base.db, 'R', V, 1, { id: 'e3', le: ilYa(1) }), false, 'rang 1 : jamais');
    const [f] = await base.sql`select id, message_gmail, reponse_equipe_gmail_id from simulations where rang = 2`;
    assert.deepEqual([f!.id, f!.message_gmail, f!.reponse_equipe_gmail_id], [l!.id, 'c3', 'e2']);
    assert.equal((await rangsOuverts(base.db, 'R', V)).size, 0);
    assert.equal(await ecrireSimulation(base.db, simulation(d, 'R', 2, { messageGmail: 'c9' })), false, 'fermée : plus remplacée');
    // Une réponse dont l'identifiant est trop long (id null, date posée) n'est pas ouverte.
    assert.equal(await ecrireSimulation(base.db, simulation(d, 'R', 3, { reponseEquipeGmailId: null, reponseEquipeLe: ilYa(1) })), true);
    assert.equal(await ecrireSimulation(base.db, simulation(d, 'R', 3, { messageGmail: 'zz' })), false);
  });

  it('i7. ligne ouverte : le fil redevient cible quand un message arrive après son calcul (fils.dernier_message_le) ; sans ligne ouverte, un message de l\'équipe seul ne le rend pas cible', async () => {
    const d = await decision('Q', 'q1');
    await ecrireSimulation(base.db, simulation(d, 'Q', 1, { reponseEquipeGmailId: 'e1', reponseEquipeLe: ilYa(2) }));
    const cibles = async () => (await requeteCiblesOmbre(base.db, { jours: 3, limite: 5, version: V })).map((c) => c.decisionId);
    await base.sql`update fils set dernier_message_le = now() + interval '1 hour' where id = 'Q'`;
    assert.deepEqual(await cibles(), [], 'aucune ligne ouverte : rien à refaire');
    await ecrireSimulation(base.db, simulation(d, 'Q', 2, { rangsDuFil: 2 }));
    await base.sql`update simulations set rangs_du_fil = 2`;
    assert.deepEqual(await cibles(), [d], 'ligne ouverte calculée avant le dernier message');
    await base.sql`update fils set dernier_message_le = now() - interval '1 hour' where id = 'Q'`;
    assert.deepEqual(await cibles(), [], 'calculée après le dernier message : stable');
  });

  it('i8. juge : une décision réelle qui a sa simulation n\'est plus listée (jamais deux lignes pour le même moment) ; une autre reste', async () => {
    const a = await decision('J', 'j1', { motif: 'classification_absente' });
    const b = await decision('K', 'k1', { motif: 'classification_absente' });
    assert.deepEqual((await requeteLignesJuge(base.db, 'v')).map((l) => l.cible), [{ genre: 'decision', id: a }, { genre: 'decision', id: b }]);
    await ecrireSimulation(base.db, simulation(a, 'J', 1, { reponseEquipeGmailId: 'e1', reponseEquipeLe: ilYa(1) }));
    const lignes = await requeteLignesJuge(base.db, 'v');
    assert.deepEqual(lignes.map((l) => [l.cible.genre, l.decisionId]), [['simulation', a], ['decision', b]]);
  });

  it('i9. couverture des fils HUMAIN : couverts, non couverts, dernier message de la cliente, lignes ouvertes', async () => {
    const a = await decision('A', 'a1');
    await decision('B', 'b1');
    await decision('C', 'c1');
    await base.sql`update fils set etat = 'HUMAIN' where id in ('A', 'B', 'C')`;
    await base.sql`update fils set dernier_auteur = 'cliente' where id = 'B'`;
    await ecrireSimulation(base.db, simulation(a, 'A', 1, { reponseEquipeGmailId: 'e1', reponseEquipeLe: ilYa(1) }));
    await ecrireSimulation(base.db, simulation(a, 'A', 2, { rangsDuFil: 2 }));
    assert.deepEqual(await lireCouvertureHumain(base.db), { humain: 3, couverts: 1, nonCouverts: 2, nonCouvertsClienteDerniere: 1, lignesOuvertes: 1 });
  });

  it('i2. essais : espacés de 12 h ; une cible tentée cède sa place aux jamais tentées ; à ESSAIS_OMBRE_MAX elle sort des cibles, abandon compté', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 8; i += 1) ids.push(await decision(`F${i}`, `f${i}`, { le: ilYa(30 - i) }));
    const cibles = async (limite = 6) => (await requeteCiblesOmbre(base.db, { jours: 3, limite, version: V })).map((c) => c.decisionId);
    const vieillir = async (h: number) => { await base.sql`update essais_ombre set derniere_tentative = derniere_tentative - make_interval(hours => ${h}::int)`; };
    assert.deepEqual(await cibles(), ids.slice(0, 6));
    await noterEssais(base.db, ids.slice(0, 6)); // six cibles sans issue (aucune ligne écrite)
    assert.deepEqual(await cibles(), [ids[6], ids[7]], 'tentées il y a moins de 12 h : écartées (panne globale, cron doublé)');
    await vieillir(ESPACEMENT_ESSAIS_H - 1);
    assert.deepEqual(await cibles(), [ids[6], ids[7]], '11 h : toujours écartées');
    await vieillir(2);
    assert.deepEqual(await cibles(), [ids[6], ids[7], ...ids.slice(0, 4)], 'au-delà de 12 h : les jamais tentées d\'abord, puis les plus anciennes');
    for (let n = 1; n < ESSAIS_OMBRE_MAX; n += 1) { await noterEssais(base.db, ids.slice(0, 2)); await vieillir(13); }
    assert.deepEqual(await cibles(50), [ids[6], ids[7], ...ids.slice(2, 6)], 'abandonnées : plus jamais cibles, même sans limite');
    await ecrireOmbre(base.db, ligne(ids[2]!, 'F2'));
    for (let n = 1; n < ESSAIS_OMBRE_MAX; n += 1) await noterEssais(base.db, [ids[2]!]);
    assert.deepEqual((await requeteAbandonsOmbre(base.db)).map((a) => [a.decisionId, a.essais]), [[ids[0], ESSAIS_OMBRE_MAX], [ids[1], ESSAIS_OMBRE_MAX]],
      'une cible calculée n\'est jamais un abandon');
    // Tentée deux fois puis sortie de la fenêtre de 3 jours sans ligne : perdue, comptée (l'espacement de 12 h n'a pas laissé de 3e tentative).
    const vieille = await decision('V', 'v1', { le: new Date(Date.now() - 4 * JOUR) });
    await noterEssais(base.db, [vieille]);
    await noterEssais(base.db, [vieille]);
    assert.deepEqual((await requeteAbandonsOmbre(base.db)).map((a) => [a.decisionId, a.essais]), [[ids[0], 3], [ids[1], 3], [vieille, 2]]);
    await noterEssais(base.db, [ids[3]!]);
    const [e] = await base.db.select().from(essaisOmbre).where(eq(essaisOmbre.decisionId, ids[3]!));
    assert.deepEqual([e!.essais, e!.derniereTentative.getTime() > Date.now() - 60_000], [2, true], 'derniere_tentative remise à maintenant');
    await assert.rejects(base.db.insert(essaisOmbre).values({ decisionId: ids[7]!, essais: 0 }), (x: Error & { cause?: { message?: string } }) => /essais_ombre_positifs/.test(`${x.message} ${x.cause?.message ?? ''}`));
  });

  it('i2d. simulations : un fil déjà simulé à cette version n\'est cible que s\'une décision fil_humain plus récente que sa dernière simulation arrive (nouvelle réponse possible) ; une autre version le redevient ; plus limité en essais', async () => {
    const a = await decision('A', 'a1', { le: ilYa(30) });
    await ecrireSimulation(base.db, simulation(a, 'A', 1));
    const cibles = async (version = V) => (await requeteCiblesOmbre(base.db, { jours: 3, limite: 10, version })).map((c) => c.decisionId);
    assert.deepEqual(await cibles(), [], 'simulé à cette version, rien de neuf');
    assert.deepEqual(await cibles('routeur-corrige'), [a], 'une version corrigée : le fil est à simuler de nouveau, sans perdre les simulations de l\'ancienne');
    await decision('A', 'a2', { le: new Date(Date.now() + 60_000) }); // nouvelle demande, l'équipe a repris la main : peut-être une réponse de plus
    assert.deepEqual(await cibles(), [a], 'la cible reste la PREMIÈRE décision du fil, jamais la suivante');
    await noterEssais(base.db, [a]);
    await noterEssais(base.db, [a]);
    await noterEssais(base.db, [a]);
    await base.sql`update essais_ombre set derniere_tentative = derniere_tentative - make_interval(hours => 13)`;
    assert.deepEqual(await cibles(), [a], 'trois tentatives passées, mais le fil est déjà simulé : seulement espacé');
    await base.sql`delete from simulations`;
    assert.deepEqual(await cibles(), [], 'sans simulation, ESSAIS_OMBRE_MAX s\'applique : abandonnée');
  });

  it('i2e. fenêtre : un fil ancien dont une décision récente est arrivée reste cible ; sans activité dans la fenêtre, non', async () => {
    const vieux = await decision('V', 'v1', { le: new Date(Date.now() - 10 * JOUR) });
    assert.deepEqual((await requeteCiblesOmbre(base.db, { jours: 3, limite: 10, version: V })).map((c) => c.decisionId), []);
    await decision('V', 'v2', { le: ilYa(1) });
    assert.deepEqual((await requeteCiblesOmbre(base.db, { jours: 3, limite: 10, version: V })).map((c) => c.decisionId), [vieux]);
  });

  it('i2b. verrou de l\'ombre : une seconde exécution (autre connexion) ne le prend pas ; il ne bloque pas le verrou du passage', async () => {
    const autre = ouvrir(URL_BASE!);
    try {
      assert.equal(await verrouillerOmbre(base.db), true);
      assert.equal(await verrouillerOmbre(autre.db), false);
      assert.equal(await verrouiller(autre.sql), true, 'clé distincte de celle du passage');
      await deverrouiller(autre.sql);
      assert.equal(await deverrouillerOmbre(base.db), true);
      assert.equal(await verrouillerOmbre(autre.db), true);
      await deverrouillerOmbre(autre.db);
    } finally {
      await autre.fermer();
    }
  });

  it('i2c. version de l\'ombre : indépendante des réglages mode_<flux> (le passage réel, lui, en dépend)', async () => {
    const [ombre, reel] = [await empreinteOmbre(base.db), await empreinteConfiguration(base.db)];
    await base.db.insert(s.parametres).values({ cle: 'mode_flux_4', valeur: 'brouillon' });
    assert.equal(await empreinteOmbre(base.db), ombre);
    assert.notEqual(await empreinteConfiguration(base.db), reel);
  });

  it('i3. mesure : la ligne lue porte sa version d\'ombre et la date de la décision réelle', async () => {
    const le = ilYa(5);
    const id = await decision('A', 'a1', { le });
    await ecrireOmbre(base.db, ligne(id, 'A', { versionOmbre: 'routeur-v2' }));
    const [l] = await requeteRoutesOmbre(base.db);
    assert.deepEqual([l!.versionOmbre, l!.decideLe.toISOString()], ['routeur-v2', le.toISOString()]);
  });

  it('i4. coût : seuls les passages marqués ombre_humain sont lus, réussis ou en échec', async () => {
    await base.db.insert(s.passages).values([
      { statut: 'echec', mode: 'ombre', comptes: { ombre_humain: 1, jetons_A_entree: 7 } },
      { statut: 'reussi', mode: 'ombre', comptes: { jetons_A_entree: 1000 } },
      { statut: 'reussi', mode: 'ombre', comptes: { ombre_humain: 1, jetons_B_sortie: 3 } },
    ]);
    assert.deepEqual((await requeteComptesOmbre(base.db)).map((p) => p.comptes), [{ ombre_humain: 1, jetons_A_entree: 7 }, { ombre_humain: 1, jetons_B_sortie: 3 }]);
  });

  it('j. écriture unique : relancer ne réécrit jamais la ligne (premier calcul gagnant)', async () => {
    const id = await decision('A', 'a1');
    assert.equal(await ecrireOmbre(base.db, ligne(id, 'A')), true);
    assert.equal(await ecrireOmbre(base.db, ligne(id, 'A', { route: 'exception', codeMessage: null, motif: 'fil_humain', memeMessage: false })), false);
    const lignes = await base.db.select().from(routesOmbre);
    assert.deepEqual(lignes.map((l) => [l.route, l.codeMessage, l.memeMessage]), [['modele_brow_x', 'T6', true]]);
    assert.deepEqual((await requeteRoutesOmbre(base.db)).map((l) => [l.filId, l.source]), [['A', 'chaine']]);
  });

  it('k. contraintes : route ou source hors liste, réponse trop longue, décision absente : refusées', async () => {
    const id = await decision('A', 'a1');
    const refus = async (l: LigneOmbre, motif: RegExp) => {
      await assert.rejects(base.db.insert(routesOmbre).values(l), (e: Error & { cause?: { message?: string } }) => motif.test(`${e.message} ${e.cause?.message ?? ''}`));
    };
    await refus(ligne(id, 'A', { route: 'inconnue' as 'exception' }), /routes_ombre_route/);
    await refus(ligne(id, 'A', { routeAujourdhui: 'inconnue' as 'exception' }), /routes_ombre_route_aujourdhui/);
    await refus(ligne(id, 'A', { source: 'cron' as 'chaine' }), /routes_ombre_source/);
    await refus(ligne(id, 'A', { reponseEquipeGmailId: 'x'.repeat(101) }), /routes_ombre_reponse_courte/);
    await refus(ligne(999_999, 'A'), /routes_ombre_decision_id_decisions_id_fk/);
  });

  it('l. vues inchangées par l\'ombre : canvas, décisions, exceptions, file, passages, disjoncteur (passages d\'ombre en échec classifieur, l\'un tué en cours)', async () => {
    const a = await decision('A', 'a1');
    await decision('B', 'b1', { route: 'modele_brow_x', motif: 'modele' });
    const depuis = new Date(Date.now() - 2 * JOUR);
    const vues = async () => JSON.stringify([
      await compteurs(base.db, null), await requeteDecisionsDepuis(base.db, depuis), await requeteComptesExceptions(base.db, depuis),
      await requeteExceptions(base.db, null, null, 100, 'a_traiter'), await requeteExceptions(base.db, null, null, 100, 'toutes'),
      await requeteFile(base.db, SANS_FILTRE, null, 100), await requetePassagesDepuis(base.db, depuis, 50), await requetePassages(base.db, null, 50),
    ]);
    const avant = await vues();
    const ombre = { ...MARQUEUR_OMBRE, echec_classifieur_A_api: 1 };
    const passagesOmbre = await base.db.insert(s.passages).values([
      { statut: 'echec', mode: 'ombre', comptes: ombre, erreur: 'ErreurArret:classifieur_api' },
      { statut: 'echec', mode: 'ombre', comptes: ombre, erreur: 'ErreurArret:classifieur_api' },
      { statut: 'en_cours', mode: 'ombre', comptes: { ...MARQUEUR_OMBRE } },
    ]).returning({ id: s.passages.id });
    await ecrireOmbre(base.db, ligne(a, 'A', { passageId: passagesOmbre[0]!.id }));
    assert.equal(await vues(), avant);
    assert.deepEqual(await controlerDisjoncteur(depotDisjoncteurReel(base.db), new Date()), [], 'aucune ouverture');
    // Témoin : les mêmes passages sans le marqueur ouvrent le disjoncteur (la vérification n'est pas vide).
    await base.sql`update passages set comptes = comptes - 'rejeu' where id = any(${passagesOmbre.map((p) => p.id)})`;
    assert.ok((await controlerDisjoncteur(depotDisjoncteurReel(base.db), new Date())).length > 0, 'témoin sans marqueur : ouverture');
  });
});

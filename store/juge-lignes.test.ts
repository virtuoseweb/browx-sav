// Juge v2, lot J1c (H12 e) : issue du service lue en base par requeteLignesJuge (geste et fiche simulés rattachés par instant, antériorité par commande,
// issue de la base de connaissance) et écriture des huit colonnes v2 par ecrireConcordance. Base jetable locale (SAV_TEST_DATABASE_URL, migrations
// appliquées), données synthétiques seulement.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { ecrireReponseBase } from './connaissance.ts';
import { creerGeste } from './gestes.ts';
import { creerFiche } from './remboursements.ts';
import * as s from './schema.ts';
import { concordances } from './schema-simulations.ts';
import { ecrireConcordance, ecrireSimulation, requeteLignesJuge } from './simulations.ts';
import { cartesAVerifier, graviteParType } from './mesure-juge.ts';
import { versionJugeCourante, versionsCourantes } from './mesure-simulations.ts';
import { lireCartes, lireLignesMesure, versionJugeEnBase } from './revue-simulations.ts';
import type { LigneSimulation } from './simulations.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T0 = new Date('2026-11-18T08:00:00Z');
const apres = (min: number) => new Date(T0.getTime() + min * 60_000);

describe('requeteLignesJuge v2 et ecrireConcordance v2 sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageId = 0;
  let dossierId = 0;
  async function decision(filId: string, messageGmail: string, o: { numero?: string | null; le?: Date } = {}): Promise<number> {
    await base.db.insert(s.fils).values({ id: filId }).onConflictDoNothing();
    const [d] = await base.db.insert(s.decisions).values({
      passageId, dossierId, filId, messageGmail, versionRouteur: 'routeur-reel', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
      motif: 'intention_annulation_sans_flux', regle: 'R', urgente: false, numeroRetenu: o.numero ?? null, decideLe: o.le ?? T0,
    }).returning({ id: s.decisions.id });
    return d!.id;
  }
  const sim = (decisionId: number, filId: string, p: Partial<LigneSimulation> = {}): LigneSimulation => ({
    decisionId, filId, rang: 1, rangsDuFil: 1, messageGmail: `${filId}-m`, messageLe: T0, contexteEquipeRetire: false, versionOmbre: 'v1', passageId,
    route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [], urgente: false, motif: 'intention_annulation_sans_flux', regle: 'R', prenomPresent: false,
    etape: 'fin', sansClassifieur: false, source: 'chaine', numeroRetenu: '#12345', calculeLe: T0, ...p,
  });
  const geste = async (decisionId: number, filId: string, messageGmail: string, le: Date, o: { commande?: string; simule?: boolean } = {}) => {
    const g = await creerGeste(base.db, { dossierId, decisionId, filId, messageGmail, commande: o.commande ?? '#12345', type: 'annulation', voie: 'ticket_f6', position: o.simule === false ? 'confirme' : 'ombre' });
    await base.sql`update gestes set cree_le = ${le.toISOString()}::timestamptz where id = ${g.id}`;
  };
  const fiche = async (commande: string, le: Date, simulee = true) => {
    const f = await creerFiche(base.db, { dossierId, commande, regle: 'sans_regle', simulee, montants: {} });
    await base.sql`update fiches_remboursement set cree_le = ${le.toISOString()}::timestamptz where id = ${f.id}`;
  };
  const parCible = async () => new Map((await requeteLignesJuge(base.db, 'j')).map((l) => [`${l.cible.genre}:${l.cible.id}`, l]));

  before(async () => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    await base.sql`truncate passages, fils, decisions, dossiers, simulations, avis_simulations, concordances, gestes, fiches_remboursement, reponses_base restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    passageId = p!.id;
    const [d] = await base.db.insert(s.dossiers).values({}).returning({ id: s.dossiers.id });
    dossierId = d!.id;
  });
  after(async () => { await base?.fermer(); });

  const idSim = async (filId: string, version: string) => (await base.sql`select id from simulations where fil_id = ${filId} and version_ombre = ${version}`)[0]!.id as number;

  it('geste simulé écrit après le calcul : rattaché ; second calcul du même message (autre version) : inconnu, jamais hérité', async () => {
    const d = await decision('A', 'A-m');
    await ecrireSimulation(base.db, sim(d, 'A'));
    await geste(d, 'A', 'A-m', apres(1));
    await ecrireSimulation(base.db, sim(d, 'A', { versionOmbre: 'v2', calculeLe: apres(10) }));
    const l = await parCible();
    assert.equal(l.get(`simulation:${await idSim('A', 'v1')}`)!.geste, 'annulation');
    assert.equal(l.get(`simulation:${await idSim('A', 'v2')}`)!.geste, 'inconnu');
    assert.equal(l.get(`simulation:${await idSim('A', 'v1')}`)!.numeroRetenu, '#12345');
  });

  it('geste d\'un autre message du fil : jamais rattaché ; antériorité d\'un geste seulement sous les motifs qui en préparent un', async () => {
    const d = await decision('B', 'B-m');
    await ecrireSimulation(base.db, sim(d, 'B', { messageGmail: 'B-autre', calculeLe: T0 }));
    await geste(d, 'B', 'B-m', apres(1));
    await ecrireSimulation(base.db, sim(d, 'B', { versionOmbre: 'v2', messageGmail: 'B-autre', calculeLe: apres(5), motif: 'intention_autre_sav_sans_flux' }));
    const l = await parCible();
    assert.equal(l.get(`simulation:${await idSim('B', 'v1')}`)!.geste, null, 'autre message, geste écrit après : ni rattaché ni antérieur');
    assert.equal(l.get(`simulation:${await idSim('B', 'v2')}`)!.geste, null, 'motif sans geste : l\'antériorité du geste ne compte pas');
  });

  it('fiche simulée par dossier et commande ; antérieure par commande : inconnu ; autre commande : rien', async () => {
    const d = await decision('C', 'C-m');
    await ecrireSimulation(base.db, sim(d, 'C', { motif: 'intention_autre_sav_sans_flux' }));
    await fiche('#12345', apres(1));
    await ecrireSimulation(base.db, sim(d, 'C', { versionOmbre: 'v2', calculeLe: apres(10), motif: 'intention_autre_sav_sans_flux' }));
    await ecrireSimulation(base.db, sim(d, 'C', { versionOmbre: 'v3', calculeLe: apres(20), motif: 'intention_autre_sav_sans_flux', numeroRetenu: '#99999' }));
    const l = await parCible();
    assert.equal(l.get(`simulation:${await idSim('C', 'v1')}`)!.geste, 'remboursement');
    assert.equal(l.get(`simulation:${await idSim('C', 'v2')}`)!.geste, 'inconnu');
    assert.equal(l.get(`simulation:${await idSim('C', 'v3')}`)!.geste, null);
  });

  it('issue de la base lue par fil, rang et version ; décision réelle : geste et fiche réels, jamais inconnu, issueBase nulle', async () => {
    const d = await decision('D', 'D-m');
    await ecrireSimulation(base.db, sim(d, 'D', { route: 'modele_brow_x', codeMessage: 'T15', motif: 'modele' }));
    await ecrireReponseBase(base.db, { chemin: 'ombre', jeu: 'confirme', issue: 'non_couverte', simulation: { filId: 'D', rang: 1, versionOmbre: 'v1' } });
    const r = await decision('E', 'E-m', { numero: '#54321' });
    await fiche('#54321', apres(2), false);
    const r2 = await decision('F', 'F-m');
    await geste(r2, 'F', 'F-m', apres(3), { simule: false, commande: '#55555' });
    const l = await parCible();
    assert.equal(l.get(`simulation:${await idSim('D', 'v1')}`)!.issueBase, 'non_couverte');
    assert.deepEqual([l.get(`decision:${r}`)!.geste, l.get(`decision:${r}`)!.issueBase, l.get(`decision:${r}`)!.numeroRetenu], ['remboursement', null, '#54321']);
    assert.equal(l.get(`decision:${r2}`)!.geste, 'annulation');
  });

  it('fiche simulée par dossier et commande : un calcul plus récent d\'un autre fil du même dossier la prend ; la simulation plus ancienne n\'en hérite pas', async () => {
    const d1 = await decision('B1', 'B1-m');
    const d2 = await decision('B2', 'B2-m');
    await ecrireSimulation(base.db, sim(d1, 'B1', { motif: 'intention_autre_sav_sans_flux' }));
    await ecrireSimulation(base.db, sim(d2, 'B2', { motif: 'intention_autre_sav_sans_flux', calculeLe: apres(60) }));
    await fiche('#12345', apres(61));
    const l = await parCible();
    assert.equal(l.get(`simulation:${await idSim('B1', 'v1')}`)!.geste, null, 'fil B1 : un calcul de B2 sur la même commande s\'intercale');
    assert.equal(l.get(`simulation:${await idSim('B2', 'v1')}`)!.geste, 'remboursement');
  });

  it('fiche réelle : rattachée à la décision la plus proche avant elle sur la même commande, jamais à une décision plus ancienne', async () => {
    const d1 = await decision('H1', 'H1-m', { numero: '#54321', le: T0 });
    const d2 = await decision('H2', 'H2-m', { numero: '#54321', le: apres(14 * 24 * 60) });
    await fiche('#54321', apres(14 * 24 * 60 + 5), false);
    // Une décision de l'exécuteur ou un rejeu intercalés ne prennent jamais la fiche (ils ne sont jamais jugés).
    await base.db.insert(s.decisions).values({ passageId, dossierId, filId: 'H1', messageGmail: 'envoi:9', versionRouteur: 'routeur-reel', route: 'exception', routeAujourdhui: 'exception',
      codeMessage: null, actions: [], motif: 'envoi_echec', regle: 'R', urgente: false, numeroRetenu: '#54321', decideLe: apres(14 * 24 * 60 + 1) });
    const l = await parCible();
    assert.equal(l.get(`decision:${d1}`)!.geste, null, 'décision d\'il y a quatorze jours : la fiche suit la décision d2');
    assert.equal(l.get(`decision:${d2}`)!.geste, 'remboursement');
  });

  it('ecrireConcordance écrit les huit colonnes v2 ; sans v2, ligne v1 (huit colonnes nulles)', async () => {
    const d = await decision('G', 'G-m');
    await ecrireSimulation(base.db, sim(d, 'G'));
    const id = await idSim('G', 'v1');
    const commun = { cible: { genre: 'simulation' as const, id }, processusEquipe: 'annulation', intentionTraitee: 'annulation', confiance: 'haute', verdictJuge: 'meme_intention', ecart: 'concordant' as const, reponseEquipeLe: null };
    await ecrireConcordance(base.db, { ...commun, versionJuge: 'j1' });
    await ecrireConcordance(base.db, { ...commun, versionJuge: 'j2', v2: { codeEquipe: 'T13', gestesEquipe: ['annulation'], substantielle: true, theme: 'sans_objet', issueEquipe: 'operation', issueService: 'laisser', gravite: 'laisse', causeGravite: 'automatisation_manquee' } });
    const [v1] = await base.db.select().from(concordances).where(eq(concordances.versionJuge, 'j1'));
    const [v2] = await base.db.select().from(concordances).where(eq(concordances.versionJuge, 'j2'));
    assert.deepEqual([v1!.codeEquipe, v1!.gestesEquipe, v1!.substantielle, v1!.theme, v1!.issueEquipe, v1!.issueService, v1!.gravite, v1!.causeGravite], [null, null, null, null, null, null, null, null]);
    assert.deepEqual([v2!.codeEquipe, v2!.gestesEquipe, v2!.substantielle, v2!.theme, v2!.issueEquipe, v2!.issueService, v2!.gravite, v2!.causeGravite],
      ['T13', ['annulation'], true, 'sans_objet', 'operation', 'laisser', 'laisse', 'automatisation_manquee']);
  });

  it('versions du juge en base : J2, puis J3 sur la même cible, puis J2 ailleurs ; la mesure et la carte lisent la concordance J2, jamais la J3 plus récente', async () => {
    const commun = { processusEquipe: 'suivi_info', intentionTraitee: 'suivi_colis', confiance: 'haute', verdictJuge: 'meme_processus', ecart: 'concordant' as const, reponseEquipeLe: null };
    const v2 = (gravite: 'divergence_grave' | 'meme_issue', cause: 'reponse_a_cote' | 'meme_code') =>
      ({ codeEquipe: 'T19', gestesEquipe: [], substantielle: true, theme: 'sans_objet', issueEquipe: 'information', issueService: 'information', gravite, causeGravite: cause });
    const ids: number[] = [];
    for (const f of ['K1', 'K2', 'K3']) {
      const d = await decision(f, `${f}-m`);
      await ecrireSimulation(base.db, sim(d, f, { route: 'modele_brow_x', codeMessage: 'T1', motif: 'modele', reponseEquipeLe: apres(5) }));
      ids.push(await idSim(f, 'v1'));
    }
    const cible = (id: number) => ({ genre: 'simulation' as const, id });
    const poser = async (id: number, version: string, gravite: 'divergence_grave' | 'meme_issue', cause: 'reponse_a_cote' | 'meme_code', le: Date) => {
      await ecrireConcordance(base.db, { ...commun, cible: cible(id), versionJuge: version, v2: v2(gravite, cause) });
      await base.sql`update concordances set juge_le = ${le.toISOString()}::timestamptz where simulation_id = ${id} and version_juge = ${version}`;
    };
    await poser(ids[0]!, 'J2', 'divergence_grave', 'reponse_a_cote', apres(10));
    await poser(ids[0]!, 'J3', 'meme_issue', 'meme_code', apres(20));
    await poser(ids[1]!, 'J2', 'meme_issue', 'meme_code', apres(30));
    await poser(ids[2]!, 'J2', 'meme_issue', 'meme_code', apres(31));
    const lignes = await lireLignesMesure(base.db);
    assert.equal(versionJugeCourante(lignes), 'J2');
    const [tous] = graviteParType(lignes, versionsCourantes(lignes), 'J2');
    assert.deepEqual([tous!.jugees, tous!.gravesSoupconnees, tous!.meme], [3, 1, 2], 'la J2 de la première cible compte');
    assert.ok(cartesAVerifier(lignes, versionsCourantes(lignes), 'J2', '2026-S47').some((c) => c.cible.id === ids[0] && c.raison === 'grave'));
    const [carte] = (await lireCartes(base.db, ['K1'])).filter((c) => c.cible.genre === 'simulation');
    assert.deepEqual([carte!.concordance!.gravite, carte!.concordance!.courante], ['divergence_grave', true], 'la carte montre le jugement de la version courante');
    // Une version plus ancienne seule : la carte la montre, marquée non courante (aucune phrase de contrôle).
    const d4 = await decision('K4', 'K4-m');
    await ecrireSimulation(base.db, sim(d4, 'K4', { route: 'modele_brow_x', codeMessage: 'T1', motif: 'modele', reponseEquipeLe: apres(5) }));
    await poser(await idSim('K4', 'v1'), 'J1', 'divergence_grave', 'reponse_a_cote', apres(1));
    const [k4] = (await lireCartes(base.db, ['K4'])).filter((c) => c.cible.genre === 'simulation');
    assert.deepEqual([k4!.concordance!.gravite, k4!.concordance!.courante], ['divergence_grave', false]);
  });

  it('JUGE-DEPARTAGE-VERSION : égalité exacte de juge_le entre deux cibles (décision d\'id plus petit, simulation écrite après) : la page, la mesure et la carte lisent la même version', async () => {
    const commun = { processusEquipe: 'suivi_info', intentionTraitee: 'suivi_colis', confiance: 'haute', verdictJuge: 'meme_processus', ecart: 'concordant' as const, reponseEquipeLe: null };
    const v2 = { codeEquipe: 'T19', gestesEquipe: [], substantielle: true, theme: 'sans_objet', issueEquipe: 'information', issueService: 'information', gravite: 'meme_issue' as const, causeGravite: 'meme_code' as const };
    const dDec = await decision('E1', 'E1-m'); // décision réelle jugée : sa concordance est écrite la première (id 1)
    const dSim = await decision('E2', 'E2-m');
    await ecrireSimulation(base.db, sim(dSim, 'E2', { route: 'modele_brow_x', codeMessage: 'T1', motif: 'modele', reponseEquipeLe: apres(5) }));
    const idS = await idSim('E2', 'v1');
    await ecrireConcordance(base.db, { ...commun, cible: { genre: 'decision', id: dDec }, versionJuge: 'JD', v2 });
    await ecrireConcordance(base.db, { ...commun, cible: { genre: 'simulation', id: idS }, versionJuge: 'JS', v2 }); // id 2, écrite après
    // Même instant à la milliseconde (une Date ne va pas plus loin), la décision seulement 400 microsecondes plus tard : la lecture SQL brute la dirait plus récente.
    await base.sql`update concordances set juge_le = '2026-11-20T10:00:00.000500Z'::timestamptz where version_juge = 'JD'`;
    await base.sql`update concordances set juge_le = '2026-11-20T10:00:00.000100Z'::timestamptz where version_juge = 'JS'`;
    const lignes = await lireLignesMesure(base.db);
    assert.equal(await versionJugeEnBase(base.db), 'JS', 'la plus grande identité l\'emporte à égalité');
    assert.equal(versionJugeCourante(lignes), 'JS', 'la mesure lit la même version que la page');
    const [carte] = (await lireCartes(base.db, ['E2'])).filter((c) => c.cible.genre === 'simulation');
    assert.equal(carte!.concordance!.courante, true, 'la carte de la simulation montre un jugement courant');
  });

  it('JUGE-DEPARTAGE-VERSION, mêmes cibles : une décision jugée puis remplacée par sa simulation de rang 1 ne fixe la version ni de la page ni de la carte', async () => {
    const commun = { processusEquipe: 'suivi_info', intentionTraitee: 'suivi_colis', confiance: 'haute', verdictJuge: 'meme_processus', ecart: 'concordant' as const, reponseEquipeLe: null };
    const v2 = { codeEquipe: 'T19', gestesEquipe: [], substantielle: true, theme: 'sans_objet', issueEquipe: 'information', issueService: 'information', gravite: 'divergence_grave' as const, causeGravite: 'reponse_a_cote' as const };
    const dA = await decision('R1', 'R1-m');
    await ecrireSimulation(base.db, sim(dA, 'R1', { route: 'modele_brow_x', codeMessage: 'T1', motif: 'modele', reponseEquipeLe: apres(5) }));
    await ecrireConcordance(base.db, { ...commun, cible: { genre: 'simulation', id: await idSim('R1', 'v1') }, versionJuge: 'JA', v2 });
    await base.sql`update concordances set juge_le = ${apres(10).toISOString()}::timestamptz where version_juge = 'JA'`;
    // Décision élargie jugée plus tard par JB ; ensuite l'ombre écrit sa simulation de rang 1 avec la réponse de l'équipe : la décision n'a plus de carte ni de ligne.
    const dB = await decision('R2', 'R2-m');
    await ecrireConcordance(base.db, { ...commun, cible: { genre: 'decision', id: dB }, versionJuge: 'JB', v2 });
    await base.sql`update concordances set juge_le = ${apres(20).toISOString()}::timestamptz where version_juge = 'JB'`;
    await ecrireSimulation(base.db, sim(dB, 'R2', { route: 'modele_brow_x', codeMessage: 'T1', motif: 'modele', reponseEquipeLe: apres(25), calculeLe: apres(30) }));
    const lignes = await lireLignesMesure(base.db);
    assert.ok(!lignes.some((l) => l.cible.genre === 'decision' && l.cible.id === dB), 'la décision remplacée n’est pas une ligne de mesure');
    assert.equal(versionJugeCourante(lignes), 'JA');
    assert.equal(await versionJugeEnBase(base.db), 'JA', 'la page et la carte lisent les mêmes cibles que la mesure');
    const [carte] = (await lireCartes(base.db, ['R1'])).filter((c) => c.cible.genre === 'simulation');
    assert.equal(carte!.concordance!.courante, true, 'la carte A, comptée sous JA par la page et le filtre, se dit courante');
  });
});

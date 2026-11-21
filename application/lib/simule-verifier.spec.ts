// Filtre « À vérifier » de l'onglet Simulé (JUGE-A-VERIFIER) sur une vraie base : les cibles de store/mesure-juge.ts cartesAVerifier (graves soupçonnées sans avis et
// cinq étapes de la semaine) sont les seules demandes listées ; une grave déjà jugée par l'équipe, une autre version du juge et une demande sans carte ne le sont pas ;
// une liste de cibles vide ne liste rien. Données synthétiques. SAV_TEST_DATABASE_URL pointe une base locale jetable déjà migrée ; sans elle, ce fichier ne fait rien.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ouvrir } from '../../store/db.ts';
import type { Base } from '../../store/db.ts';
import * as s from '../../store/schema.ts';
import { avisSimulations, concordances, simulations } from '../../store/schema-simulations.ts';
import { cartesAVerifier, ECHANTILLON_SEMAINE, semaineIso } from '../../store/mesure-juge.ts';
import { versionJugeCourante, versionsCourantes } from '../../store/mesure-simulations.ts';
import { lireLignesMesure } from '../../store/revue-simulations.ts';
import { lireCiblesAVerifier, lireLignesSimulees, lireSimuleesDeLaVue } from './simule-base.ts';

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const MAINTENANT = new Date('2026-11-18T10:00:00Z');
const h = (heures: number) => new Date(MAINTENANT.getTime() - heures * 3_600_000);
const V2 = (gravite: 'divergence_grave' | 'meme_issue', cause: 'ecriture_manquante' | 'meme_code') =>
  ({ codeEquipe: 'T19', gestesEquipe: [] as string[], substantielle: true, theme: 'sans_objet', issueEquipe: 'information', issueService: 'information', gravite, causeGravite: cause });

describe('filtre « À vérifier » en base', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  const ids: Record<string, number> = {};
  let n = 0;
  async function demande(nom: string, o: { juge?: 'grave' | 'meme' | null; version?: string; avis?: boolean; orpheline?: boolean; jugeLe?: Date }) {
    n += 1;
    const filId = `fil-v-${n}`;
    await base.db.insert(s.fils).values({ id: filId, etat: 'AUTO' });
    const [d] = await base.db.insert(s.dossiers).values({ etat: 'AUTO', flux: null, ouvertLe: h(48), majLe: h(1) }).returning();
    await base.db.insert(s.dossiersFils).values({ dossierId: d!.id, filId });
    ids[nom] = d!.id;
    const [p] = await base.db.select().from(s.passages).limit(1);
    const [dec] = await base.db.insert(s.decisions).values({
      passageId: p!.id, filId, messageGmail: `m-${n}`, versionRouteur: 'v-test', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [], motif: 'modele', regle: '§test',
      urgente: false, dossierId: o.orpheline ? null : d!.id, decideLe: h(10 + n),
    }).returning();
    let cible: { decisionId?: number; simulationId?: number };
    if (o.orpheline) cible = { decisionId: dec!.id };
    else {
      const [sim] = await base.db.insert(simulations).values({
        decisionId: dec!.id, filId, rang: 1, rangsDuFil: 1, messageGmail: `sim-${n}`, contexteEquipeRetire: false, versionOmbre: 'v-ombre', passageId: p!.id, route: 'modele_brow_x',
        routeAujourdhui: 'modele_brow_x', codeMessage: 'T1', actions: [], urgente: false, motif: 'modele', regle: '§test', prenomPresent: false, etape: 'fin', sansClassifieur: false,
        source: 'chaine', calculeLe: h(10 + n), reponseEquipeLe: h(5), faitsNonDates: false,
      }).returning({ id: simulations.id });
      cible = { simulationId: sim!.id };
    }
    if (o.juge !== null && o.juge !== undefined) {
      await base.db.insert(concordances).values({
        ...cible, versionJuge: o.version ?? 'juge-v2', verdictJuge: 'meme_processus', ecart: 'concordant', processusEquipe: 'suivi_info', intentionTraitee: 'suivi_colis', confiance: 'haute',
        // Jugée avant le lundi 16/11 de MAINTENANT (le tirage de la semaine est figé à ce lundi, store/mesure-juge.ts) ; l'ancienne version, plus tôt encore.
        jugeLe: o.jugeLe ?? h(o.version === undefined ? 24 * 10 : 24 * 11),
        ...(o.juge === 'grave' ? V2('divergence_grave', 'ecriture_manquante') : V2('meme_issue', 'meme_code')),
      });
    }
    if (o.avis === true) await base.db.insert(avisSimulations).values({ ...cible, auteur: 'myriam@exemple.test', verdict: 'juste' });
  }

  before(async () => {
    base = ouvrir(URL_BASE!);
    await base.sql`truncate passages, fils, decisions, simulations, concordances, avis_simulations, dossiers, dossiers_fils restart identity cascade`;
    await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', debut: h(50), fin: h(50), comptes: {} });
    await demande('grave', { juge: 'grave' });
    await demande('graveAvis', { juge: 'grave', avis: true });
    await demande('graveOrpheline', { juge: 'grave', orpheline: true });
    await demande('graveAutreVersion', { juge: 'grave', version: 'juge-ancien' });
    await demande('nonJugee', { juge: null });
    for (let i = 0; i < 7; i += 1) await demande(`meme${i}`, { juge: 'meme' });
    // Jugée mercredi, après le lundi de la semaine : le tirage de la semaine est figé, elle n'y entre pas, quelle que soit son empreinte.
    for (let i = 0; i < 12; i += 1) await demande(`tardive${i}`, { juge: 'meme', jugeLe: h(1) });
  });
  after(async () => { await base?.fermer(); });

  const listees = async (cibles?: readonly { genre: 'decision' | 'simulation'; id: number }[]) => {
    const toutes: number[] = [];
    for (let page = 1; ; page += 1) {
      const r = await lireLignesSimulees(base.db, null, page, cibles === undefined ? undefined : { cibles });
      toutes.push(...r.lignes.map((l) => l.id));
      if (!r.suivante) return toutes.sort((a, b) => a - b);
    }
  };

  it('sans filtre : toutes les demandes simulées ou lues', async () => {
    assert.equal((await listees()).length, 24);
  });

  it('les cibles passées sont les seules demandes listées : grave sans avis (simulation et décision orpheline), cinq étapes de la semaine ; ni grave avec avis, ni autre version, ni non jugée', async () => {
    const cibles = await lireCiblesAVerifier(base.db, MAINTENANT);
    const lignes = await lireLignesMesure(base.db);
    const attendues = cartesAVerifier(lignes, versionsCourantes(lignes), versionJugeCourante(lignes), semaineIso(MAINTENANT)).map((c) => c.cible);
    assert.deepEqual(cibles, attendues, 'même source que la mesure');
    // Identifiants attendus écrits à part (pas cartesAVerifier comparé à lui-même) : les deux graves sans avis, simulation puis décision orpheline.
    assert.deepEqual(cibles.slice(0, 2).map((c) => c.genre), ['simulation', 'decision']);
    assert.equal(cibles.length, 2 + ECHANTILLON_SEMAINE);
    const l = await listees(cibles);
    assert.equal(l.length, 2 + ECHANTILLON_SEMAINE, 'deux graves sans avis plus cinq de l’échantillon');
    assert.ok(l.includes(ids.grave!) && l.includes(ids.graveOrpheline!), 'les graves soupçonnées sont toujours là');
    for (const absente of ['graveAvis', 'graveAutreVersion', 'nonJugee', ...Array.from({ length: 12 }, (_, i) => `tardive${i}`)]) assert.ok(!l.includes(ids[absente]!), `${absente} ne se vérifie pas`);
    assert.equal(l.filter((id) => Object.entries(ids).some(([k, v]) => v === id && k.startsWith('meme'))).length, ECHANTILLON_SEMAINE);
  });

  it('câblage de la page : lireSimuleesDeLaVue avec « À vérifier » ne liste que les demandes des cibles ; sans lui, toutes', async () => {
    const lues = async (verifier: boolean) => (await lireSimuleesDeLaVue(base.db, null, 1, verifier, MAINTENANT)).lignes.map((x) => x.id).sort((a, b) => a - b);
    const filtre = await lues(true);
    assert.deepEqual(filtre, await listees(await lireCiblesAVerifier(base.db, MAINTENANT)));
    assert.equal(filtre.length, 2 + ECHANTILLON_SEMAINE);
    for (const absente of ['graveAvis', 'graveAutreVersion', 'nonJugee', ...Array.from({ length: 12 }, (_, i) => `tardive${i}`)]) assert.ok(!filtre.includes(ids[absente]!), absente);
    assert.equal((await lues(false)).length, 24);
  });

  it('une liste de cibles vide ne liste rien (jamais toute la liste)', async () => {
    assert.deepEqual(await listees([]), []);
  });

  it('une cible inconnue ne liste rien', async () => {
    assert.deepEqual(await listees([{ genre: 'simulation', id: 987654 }, { genre: 'decision', id: 987655 }]), []);
  });
});

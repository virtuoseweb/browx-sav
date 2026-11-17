// Simulations, avis et concordances (migration 0031) : écart calculé en code (store/ecarts.ts), avis valide (avisValide), et sur base jetable locale
// (SAV_TEST_DATABASE_URL) : contraintes, unicité par personne, cible XOR, lecture des cartes. Données synthétiques.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { and, eq } from 'drizzle-orm';
import { INTENTIONS, ROUTES } from '../core/route/types.ts';
import { PROCESSUS_EQUIPE, VERDICTS } from '../core/juge-concordance.ts';
import type { Verdict } from '../core/juge-concordance.ts';
import { ouvrir } from './db.ts';
import type { Base } from './db.ts';
import { ecartDe } from './ecarts.ts';
import type { ActionSimulee, ProcessusLu } from './ecarts.ts';
import { RefusAvis, avisValide, ecrireAvis, lireCartes, lireLignesMesure } from './revue-simulations.ts';
import * as s from './schema.ts';
import { SOURCES_OMBRE } from './schema-ombre.ts';
import {
  ATTENDUS, CONFIANCES_BASE, ECARTS, INTENTIONS_TRAITEES_BASE, NOTE_MAX, PROCESSUS_EQUIPE_BASE, RANG_MAX, SOURCES_SIMULATION, VERDICTS_AVIS, VERDICTS_JUGE_BASE, avisSimulations,
  concordances, simulations,
} from './schema-simulations.ts';
import { ecrireConcordance, ecrireSimulation, rangsSimules, requeteLignesJuge } from './simulations.ts';
import type { LigneSimulation } from './simulations.ts';

const NOTES_COORDONNEES = [
  'rappeler Mme Martin au 06 12 34 56 78', 'tel 06.12.34.56.78', 'tel 06-12-34-56-78', 'tel ０６１２３４５６７８', 'marie.martin＠gmail.com', 'marie.martin (at) gmail.com',
  'marie.martin [AT] gmail.com', 'marie point martin arobase gmail', '12 rue des Lilas 75 011 Paris', 'commande 12345',
];
const MIGRATION = readFileSync(new URL('./migrations/0031_simulations_avis.sql', import.meta.url), 'utf8');

describe('migration 0031 et listes fermées', () => {
  // Revue sécurité, constat de collision : le migrateur drizzle saute une migration dont le `when` n'est pas strictement supérieur au dernier appliqué.
  // Ce lot passe après 0030_sous_categorie_avant_achat (main, when 1795000000000) : fichier 0031, when plus grand (drizzle ne lit que l'ordre, le tag et
  // le when ; l'idx consécutif est gardé par store/db.test.ts, à renuméroter en 31 à la fusion). Le test ne voit que le journal de cet arbre.
  it('journal : idx uniques, when strictement croissants, un fichier par tag ; 0031 après 1795000000000', () => {
    const journal = JSON.parse(readFileSync(new URL('./migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };
    const e = journal.entries;
    assert.equal(new Set(e.map((x) => x.idx)).size, e.length, 'idx uniques');
    for (const x of e) {
      assert.ok(existsSync(new URL(`./migrations/${x.tag}.sql`, import.meta.url)), x.tag);
    }
    for (let i = 1; i < e.length; i++) assert.ok(e[i]!.when > e[i - 1]!.when, `${e[i]!.tag} : when strictement croissant`);
    const lot = e.find((x) => x.tag === '0031_simulations_avis');
    assert.ok(lot !== undefined && lot.when > 1795000000000);
  });

  it('purement additive : trois tables neuves, aucun UPDATE ni DROP, rien sur les tables existantes', () => {
    assert.doesNotMatch(MIGRATION, /\b(DROP|RENAME)\b|\b(UPDATE "|DELETE FROM|INSERT INTO)/i);
    const creations = [...MIGRATION.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]).sort();
    assert.deepEqual(creations, ['avis_simulations', 'concordances', 'simulations']);
    const alter = [...MIGRATION.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]);
    assert.ok(alter.every((t) => creations.includes(t!)), 'aucune table existante modifiée');
  });

  it('les listes copiées sont égales à leurs sources (core/ et schema-ombre)', () => {
    assert.deepEqual([...SOURCES_SIMULATION], [...SOURCES_OMBRE]);
    assert.deepEqual([...PROCESSUS_EQUIPE_BASE], [...PROCESSUS_EQUIPE]);
    assert.deepEqual([...VERDICTS_JUGE_BASE], [...VERDICTS]);
    assert.deepEqual([...INTENTIONS_TRAITEES_BASE], [...INTENTIONS, 'indeterminable']);
    assert.deepEqual([...CONFIANCES_BASE], ['haute', 'moyenne', 'basse']);
    const checks = Object.fromEntries([...MIGRATION.matchAll(/CONSTRAINT "(\w+)" CHECK \("\w+"\."\w+" in \(([^)]*)\)\)/g)].map((m) => [m[1], m[2]!.split(', ').map((v) => v.slice(1, -1))]));
    assert.deepEqual(checks.simulations_route, [...ROUTES]);
    assert.deepEqual(checks.simulations_route_aujourdhui, [...ROUTES]);
    assert.deepEqual(checks.concordances_ecart, [...ECARTS]);
    assert.deepEqual(checks.avis_verdict, [...VERDICTS_AVIS]);
  });

  it('attendus : T1 à T12, puis T13, T15, T16, T18 (lot 1, 2026-11-16), T19 à T22 (lot 12, 2026-11-17), F1 à F5, laisser, rien ; jamais T14 ni T17', () => {
    assert.deepEqual([...ATTENDUS], [...Array.from({ length: 12 }, (_, i) => `T${i + 1}`), 'T13', 'T15', 'T16', 'T18', 'T19', 'T20', 'T21', 'T22', ...Array.from({ length: 5 }, (_, i) => `F${i + 1}`), 'laisser', 'rien']);
    assert.equal(RANG_MAX, 8);
  });

  // Migration 0036 (lot 1) : la contrainte avis_attendu de 0031 est réécrite avec la liste du schéma ; rien d'autre ne change.
  it('0036 : seule la contrainte avis_attendu est réécrite, à la liste ATTENDUS du schéma', () => {
    const m = readFileSync(new URL('./migrations/0036_avis_attendu_modeles_lot1.sql', import.meta.url), 'utf8');
    const ordres = m.split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
    assert.equal(ordres.length, 2);
    assert.equal(ordres[0], 'ALTER TABLE "avis_simulations" DROP CONSTRAINT "avis_attendu";');
    assert.match(ordres[1]!, /^ALTER TABLE "avis_simulations" ADD CONSTRAINT "avis_attendu" CHECK \(/);
    const liste = /"attendu" in \(([^)]*)\)/.exec(ordres[1]!)![1]!.split(', ').map((v) => v.slice(1, -1));
    // Liste figée de 0036 (ATTENDUS d'alors) ; 0039 la réécrit avec T19 à T22 (test suivant).
    assert.deepEqual(liste, ATTENDUS.filter((a) => !['T19', 'T20', 'T21', 'T22'].includes(a)));
    // Même texte que 0031 hors de la liste.
    const de0031 = /CONSTRAINT "avis_attendu" CHECK \((.*)\),?$/m.exec(MIGRATION)![1]!.replace(/in \([^)]*\)\)$/, '');
    assert.ok(de0031.length > 100 && !de0031.includes("'T1'"), 'texte de 0031 sans sa liste');
    assert.ok(ordres[1]!.includes(de0031), 'texte de la contrainte de 0031');
  });
});

describe('migration 0039 (lot 12, 2026-11-17) : avis_attendu à la liste ATTENDUS, T19 à T22 compris', () => {
  it('0039 : seule la contrainte avis_attendu est réécrite, à la liste ATTENDUS du schéma ; texte identique à 0036 hors de la liste', () => {
    const m = readFileSync(new URL('./migrations/0039_modeles_versions_codes_t19_t22.sql', import.meta.url), 'utf8');
    const ordres = m.split('--> statement-breakpoint').map((x) => x.trim()).filter((x) => x !== '');
    assert.equal(ordres.length, 4);
    assert.equal(ordres[2], 'ALTER TABLE "avis_simulations" DROP CONSTRAINT "avis_attendu";');
    const ajout = ordres[3]!;
    assert.match(ajout, /^ALTER TABLE "avis_simulations" ADD CONSTRAINT "avis_attendu" CHECK \(/);
    const liste = /"attendu" in \(([^)]*)\)/.exec(ajout)![1]!.split(', ').map((v) => v.slice(1, -1));
    assert.deepEqual(liste, [...ATTENDUS]);
    const de0036 = readFileSync(new URL('./migrations/0036_avis_attendu_modeles_lot1.sql', import.meta.url), 'utf8').split('--> statement-breakpoint')[1]!.trim();
    const sansListe = (t: string): string => t.replace(/"attendu" in \([^)]*\)/, '"attendu" in ()');
    assert.equal(sansListe(ajout), sansListe(de0036));
    assert.doesNotMatch(m, /\b(DELETE|UPDATE|RENAME|TRUNCATE)\b/);
  });
});

describe('ecartDe : nature de l\'écart calculée en code', () => {
  const modele = (code: string, actions: string[] = []): ActionSimulee => ({ route: 'modele_brow_x', codeMessage: code, actions });
  const lu = (processus: ProcessusLu['processus'], intentionTraitee = 'suivi_colis'): ProcessusLu => ({ processus, intentionTraitee });
  const ecart = (a: ActionSimulee, v: Verdict, j: ProcessusLu | null) => ecartDe(a, v, j);

  it('non comparable : classifieur absent, intention non comparable, juge en échec ou absent', () => {
    for (const v of ['non_comparable_sans_classifieur', 'non_comparable_intention', 'non_comparable_juge'] as const) assert.equal(ecart(modele('T6'), v, lu('suivi_info')), 'non_comparable', v);
    assert.equal(ecart(modele('T6'), 'meme_processus', null), 'non_comparable');
  });
  it('même processus : concordant', () => assert.equal(ecart(modele('T6'), 'meme_processus', lu('suivi_info')), 'concordant'));
  it('processus différent : autre réponse ; enquête de l\'équipe sans ticket du service : ticket manquant ; avec un ticket : autre réponse', () => {
    assert.equal(ecart(modele('T6'), 'processus_different', lu('remboursement')), 'autre_reponse');
    assert.equal(ecart(modele('T6'), 'processus_different', lu('enquete_transporteur')), 'ticket_manquant');
    assert.equal(ecart(modele('T6', ['F2']), 'processus_different', lu('enquete_transporteur')), 'autre_reponse');
  });
  it('ticket sans modèle (route non comparable) : enquête de l\'équipe = concordant, autre chose = ticket en trop ; sans ticket = autre réponse', () => {
    const f1: ActionSimulee = { route: 'flux_1_A2', codeMessage: null, actions: ['F1'] };
    assert.equal(ecart(f1, 'non_comparable_route', lu('enquete_transporteur')), 'concordant');
    assert.equal(ecart(f1, 'non_comparable_route', lu('suivi_info')), 'ticket_en_trop');
    assert.equal(ecart({ route: 'flux_1_A2', codeMessage: null, actions: [] }, 'non_comparable_route', lu('suivi_info')), 'autre_reponse');
  });
  it('T10 à T12 : même geste si l\'équipe donne le suivi, ticket manquant si elle enquête, sinon autre réponse', () => {
    for (const c of ['T10', 'T11', 'T12']) {
      assert.equal(ecart(modele(c), 'non_comparable_route', lu('suivi_info')), 'concordant', c);
      assert.equal(ecart(modele(c), 'non_comparable_route', lu('enquete_transporteur')), 'ticket_manquant', c);
      assert.equal(ecart(modele(c), 'non_comparable_route', lu('facture')), 'autre_reponse', c);
    }
  });
  it('T16 (lot 6) : concordant si l\'équipe demande des photos ou justificatifs, sinon autre réponse (jamais ticket)', () => {
    assert.equal(ecart(modele('T16'), 'non_comparable_route', lu('justificatifs_produit', 'produit_defectueux')), 'concordant');
    assert.equal(ecart(modele('T16'), 'non_comparable_route', lu('renvoi_remplacement', 'produit_defectueux')), 'autre_reponse');
    assert.equal(ecart(modele('T16'), 'non_comparable_route', lu('enquete_transporteur', 'produit_defectueux')), 'autre_reponse');
  });
  it('T18 (lot 6) : concordant si l\'équipe a traité une demande hors du SAV, quel que soit son geste ; sinon autre réponse', () => {
    assert.equal(ecart(modele('T18'), 'non_comparable_route', lu('autre', 'hors_perimetre')), 'concordant');
    assert.equal(ecart(modele('T18'), 'non_comparable_route', lu('suivi_info', 'hors_perimetre')), 'concordant');
    assert.equal(ecart(modele('T18'), 'non_comparable_route', lu('autre', 'question_produit')), 'autre_reponse');
  });
  it('T19 (lot 12) : comme T11 ; T20 à T22 : concordant si l\'équipe a traité une demande autre_sav, sinon autre réponse', () => {
    assert.equal(ecart(modele('T19'), 'non_comparable_route', lu('suivi_info')), 'concordant');
    assert.equal(ecart(modele('T19'), 'non_comparable_route', lu('enquete_transporteur')), 'ticket_manquant');
    for (const c of ['T20', 'T21', 'T22']) {
      assert.equal(ecart(modele(c), 'non_comparable_route', lu('autre', 'autre_sav')), 'concordant', c);
      assert.equal(ecart(modele(c), 'non_comparable_route', lu('autre', 'suivi_colis')), 'autre_reponse', c);
    }
  });
  it('« il vous l\'aurait laissée » : automatisable si l\'équipe a exécuté un processus d\'un flux existant de la même intention ; sinon concordant', () => {
    const exc: ActionSimulee = { route: 'exception', codeMessage: null, actions: [] };
    assert.equal(ecart(exc, 'meme_intention', lu('suivi_info', 'suivi_colis')), 'laisse_mais_automatisable');
    assert.equal(ecart(exc, 'meme_intention', lu('autre', 'suivi_colis')), 'concordant');
    assert.equal(ecart(exc, 'intention_differente', lu('suivi_info', 'suivi_colis')), 'autre_reponse');
  });
  it('« rien à faire » alors que l\'équipe a répondu', () => assert.equal(ecart({ route: 'aucune_action', codeMessage: null, actions: [] }, 'non_comparable_route', lu('suivi_info')), 'rien_mais_equipe_a_repondu'));
  it('toute sortie est dans la liste fermée', () => {
    for (const p of PROCESSUS_EQUIPE) for (const v of VERDICTS) for (const a of [modele('T6'), modele('T10'), modele('T6', ['F1']), { route: 'exception', codeMessage: null, actions: [] }, { route: 'aucune_action', codeMessage: null, actions: [] }] as ActionSimulee[]) {
      assert.ok((ECARTS as readonly string[]).includes(ecart(a, v, lu(p))));
    }
  });
});

describe('avisValide (sans base)', () => {
  const base = { auteur: 'Myriam@Exemple.test', cible: { genre: 'simulation' as const, id: 4 } };
  const refus = (a: Parameters<typeof avisValide>[0], code: string) => assert.throws(() => avisValide(a), (e: unknown) => e instanceof RefusAvis && e.code === code, code);
  it('C\'est juste : ni attendu ni note gardés, auteur en minuscules', () => {
    assert.deepEqual(avisValide({ ...base, verdict: 'juste', attendu: 'T3', note: 'x' }), { auteur: 'myriam@exemple.test', cible: base.cible, verdict: 'juste', attendu: null, note: null });
  });
  it('À corriger : attendu de la liste fermée obligatoire, note normalisée ou absente', () => {
    assert.deepEqual(avisValide({ ...base, verdict: 'a_corriger', attendu: 'F2', note: '  il fallait   un ticket ' }).note, 'il fallait un ticket');
    assert.equal(avisValide({ ...base, verdict: 'a_corriger', attendu: 'laisser', note: '   ' }).note, null);
    refus({ ...base, verdict: 'a_corriger' }, 'attendu_invalide');
    refus({ ...base, verdict: 'a_corriger', attendu: 'T14' }, 'attendu_invalide');
    refus({ ...base, verdict: 'a_corriger', attendu: 'T17' }, 'attendu_invalide');
    refus({ ...base, verdict: 'a_corriger', attendu: 'F6' }, 'attendu_invalide');
  });
  it('note : 280 caractères au plus, ni arobase, ni URL, ni suite de 5 chiffres', () => {
    assert.equal(avisValide({ ...base, verdict: 'a_corriger', attendu: 'T1', note: 'x'.repeat(NOTE_MAX) }).note?.length, NOTE_MAX);
    for (const note of ['x'.repeat(NOTE_MAX + 1), 'a@b', 'voir https://x', 'www.exemple', 'cmd 12345', '#12345']) refus({ ...base, verdict: 'a_corriger', attendu: 'T1', note }, 'note_invalide');
    assert.equal(avisValide({ ...base, verdict: 'a_corriger', attendu: 'T1', note: 'cmd 1234' }).note, 'cmd 1234');
  });
  // Revue sécurité : coordonnées écrites autrement (espaces, points, pleine largeur, « (at) », code postal coupé) ; le nom, lui, n'est pas filtrable.
  it('note : téléphone et code postal séparés, chiffres et arobase pleine largeur, (at), [at], arobase : refusés', () => {
    for (const note of NOTES_COORDONNEES) refus({ ...base, verdict: 'a_corriger', attendu: 'T1', note }, 'note_invalide');
    assert.equal(avisValide({ ...base, verdict: 'a_corriger', attendu: 'T1', note: 'le 12 rue n’existe pas, 3 jours de retard' }).note, 'le 12 rue n’existe pas, 3 jours de retard');
  });
  it('auteur, cible et verdict invalides refusés par un code', () => {
    refus({ ...base, auteur: 'pas une adresse', verdict: 'juste' }, 'auteur_invalide');
    refus({ ...base, cible: { genre: 'simulation', id: 0 }, verdict: 'juste' }, 'cible_invalide');
    refus({ ...base, cible: { genre: 'simulation', id: 1.5 }, verdict: 'juste' }, 'cible_invalide');
    refus({ ...base, cible: { genre: 'autre' as 'decision', id: 1 }, verdict: 'juste' }, 'cible_invalide');
    refus({ ...base, verdict: 'peut-etre' }, 'verdict_invalide');
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const V = 'routeur-ombre';
// Refus de la base : drizzle enveloppe l'erreur, le nom de la contrainte est dans `cause`.
const rejetteBase = (f: () => PromiseLike<unknown>, motif: RegExp) => assert.rejects(async () => { await f(); }, (e: unknown) => motif.test(String((e as { cause?: { message?: string } }).cause?.message ?? e)), String(motif));

describe('simulations, avis et concordances sur Postgres', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageId = 0;
  let dossierId = 0;
  async function decision(filId: string, messageGmail: string, o: { motif?: string; route?: 'exception' | 'modele_brow_x'; version?: string; le?: Date } = {}): Promise<number> {
    await base.db.insert(s.fils).values({ id: filId }).onConflictDoNothing();
    const [d] = await base.db.insert(s.decisions).values({
      passageId, dossierId, filId, messageGmail, versionRouteur: o.version ?? 'routeur-reel', route: o.route ?? 'exception', routeAujourdhui: o.route ?? 'exception',
      codeMessage: o.route === 'modele_brow_x' ? 'T6' : null, actions: [], motif: o.motif ?? 'fil_humain', regle: 'R11 a', urgente: false, ...(o.le ? { decideLe: o.le } : {}),
    }).returning({ id: s.decisions.id });
    return d!.id;
  }
  const sim = (decisionId: number, filId: string, rang: number, p: Partial<LigneSimulation> = {}): LigneSimulation => ({
    decisionId, filId, rang, rangsDuFil: rang, messageGmail: `${filId}-${rang}`, messageLe: new Date(`2026-11-1${rang}T08:00:00Z`), contexteEquipeRetire: rang > 1, versionOmbre: V, passageId,
    route: 'modele_brow_x', routeAujourdhui: 'modele_brow_x', codeMessage: 'T6', actions: [], urgente: false, motif: 'modele', regle: 'R', prenomPresent: false, etape: 'fin',
    sansClassifieur: false, source: 'chaine', ...p,
  });

  before(async () => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    await base.sql`truncate passages, fils, decisions, dossiers, simulations, avis_simulations, concordances restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    passageId = p!.id;
    const [d] = await base.db.insert(s.dossiers).values({}).returning({ id: s.dossiers.id });
    dossierId = d!.id;
  });
  after(async () => { await base?.fermer(); });

  it('ecrireSimulation : premier calcul gagnant par (fil, rang, version) ; rangsSimules ; une autre version écrit sa propre ligne', async () => {
    const d = await decision('F', 'f1');
    assert.equal(await ecrireSimulation(base.db, sim(d, 'F', 1)), true);
    assert.equal(await ecrireSimulation(base.db, sim(d, 'F', 1, { codeMessage: 'T7' })), false);
    assert.equal(await ecrireSimulation(base.db, sim(d, 'F', 2)), true);
    assert.equal(await ecrireSimulation(base.db, sim(d, 'F', 1, { versionOmbre: 'routeur-ombre-2' })), true);
    assert.deepEqual([...await rangsSimules(base.db, 'F', V)].sort(), [1, 2]);
    const [l] = await base.db.select().from(simulations).where(and(eq(simulations.rang, 1), eq(simulations.versionOmbre, V)));
    assert.equal(l!.codeMessage, 'T6', 'le premier calcul n\'est pas remplacé');
  });

  it('contraintes des simulations : contexte retiré = rang > 1, rang de 1 à 8, route et source dans la liste', async () => {
    const d = await decision('F', 'f1');
    await rejetteBase(() => ecrireSimulation(base.db, sim(d, 'F', 1, { contexteEquipeRetire: true })), /simulations_contexte/);
    await rejetteBase(() => ecrireSimulation(base.db, sim(d, 'F', 2, { contexteEquipeRetire: false })), /simulations_contexte/);
    await rejetteBase(() => ecrireSimulation(base.db, sim(d, 'F', 9)), /simulations_rang/);
    await rejetteBase(() => ecrireSimulation(base.db, sim(d, 'F', 3, { route: 'inconnue' as 'exception' })), /simulations_route/);
    await rejetteBase(() => ecrireSimulation(base.db, sim(d, 'F', 3, { source: 'autre' as 'chaine' })), /source/);
  });

  it('avis : un par personne et par cible, modifiable (le second remplace le premier) ; deux personnes = deux avis', async () => {
    const d = await decision('F', 'f1');
    await ecrireSimulation(base.db, sim(d, 'F', 1));
    const [{ id }] = await base.db.select({ id: simulations.id }).from(simulations) as [{ id: number }];
    const cible = { genre: 'simulation' as const, id };
    assert.equal(await ecrireAvis(base.db, { auteur: 'myriam@exemple.test', cible, verdict: 'juste' }), 'cree');
    assert.equal(await ecrireAvis(base.db, { auteur: 'MYRIAM@exemple.test', cible, verdict: 'a_corriger', attendu: 'F2', note: 'il fallait un ticket' }), 'modifie');
    assert.equal(await ecrireAvis(base.db, { auteur: 'cindy@exemple.test', cible, verdict: 'juste' }), 'cree');
    const lignes = await base.db.select().from(avisSimulations);
    assert.equal(lignes.length, 2);
    const m = lignes.find((l) => l.auteur === 'myriam@exemple.test')!;
    assert.deepEqual([m.verdict, m.attendu, m.note], ['a_corriger', 'F2', 'il fallait un ticket']);
    assert.ok(m.modifieLe.getTime() >= m.creeLe.getTime());
    // retour à « C'est juste » : l'attendu et la note repartent à null (contrainte avis_attendu)
    assert.equal(await ecrireAvis(base.db, { auteur: 'myriam@exemple.test', cible, verdict: 'juste', attendu: 'T1', note: 'x' }), 'modifie');
    const m2 = (await base.db.select().from(avisSimulations)).find((l) => l.auteur === 'myriam@exemple.test')!;
    assert.deepEqual([m2.verdict, m2.attendu, m2.note], ['juste', null, null]);
  });

  it('avis : cible inconnue refusée ; avis sur une décision réelle ; XOR imposé par la base', async () => {
    const d = await decision('G', 'g1', { route: 'modele_brow_x', motif: 'modele' });
    await assert.rejects(ecrireAvis(base.db, { auteur: 'a@b.test', cible: { genre: 'simulation', id: 999 }, verdict: 'juste' }), (e: unknown) => e instanceof RefusAvis && e.code === 'cible_inconnue');
    await assert.rejects(ecrireAvis(base.db, { auteur: 'a@b.test', cible: { genre: 'decision', id: 999 }, verdict: 'juste' }), (e: unknown) => e instanceof RefusAvis && e.code === 'cible_inconnue');
    assert.equal(await ecrireAvis(base.db, { auteur: 'a@b.test', cible: { genre: 'decision', id: d }, verdict: 'juste' }), 'cree');
    await rejetteBase(() => base.sql`insert into avis_simulations (auteur, verdict) values ('a@b.test', 'juste')`, /avis_cible/);
    await ecrireSimulation(base.db, sim(d, 'G', 1));
    await rejetteBase(() => base.sql`insert into avis_simulations (decision_id, simulation_id, auteur, verdict) values (${d}, 1, 'a@b.test', 'juste')`, /avis_cible/);
  });

  it('lot 1 : « à corriger » vers T13, T15, T16 ou T18 écrit par ecrireAvis et accepté par la base ; T14 et T17 refusés par la base', async () => {
    const d = await decision('G', 'g1');
    for (const attendu of ['T13', 'T15', 'T16', 'T18']) {
      await ecrireAvis(base.db, { auteur: 'a@b.test', cible: { genre: 'decision', id: d }, verdict: 'a_corriger', attendu, note: null });
      const [l] = await base.db.select().from(avisSimulations).where(eq(avisSimulations.decisionId, d));
      assert.equal(l!.attendu, attendu);
    }
    for (const attendu of ['T14', 'T17']) {
      await rejetteBase(() => base.sql`insert into avis_simulations (decision_id, auteur, verdict, attendu) values (${d}, 'c@d.test', 'a_corriger', ${attendu})`, /avis_attendu/);
    }
  });

  it('la base refuse, même sans passer par avisValide : note avec arobase, À corriger sans attendu, juste avec note', async () => {
    const d = await decision('G', 'g1');
    await rejetteBase(() => base.sql`insert into avis_simulations (decision_id, auteur, verdict, attendu, note) values (${d}, 'a@b.test', 'a_corriger', 'T1', 'x@y')`, /avis_note/);
    for (const note of NOTES_COORDONNEES) await rejetteBase(() => base.sql`insert into avis_simulations (decision_id, auteur, verdict, attendu, note) values (${d}, 'a@b.test', 'a_corriger', 'T1', ${note})`, /avis_note/);
    await base.sql`insert into avis_simulations (decision_id, auteur, verdict, attendu, note) values (${d}, 'a@b.test', 'a_corriger', 'T1', 'cmd 1234, 3 jours')`;
    await rejetteBase(() => base.sql`insert into avis_simulations (decision_id, auteur, verdict) values (${d}, 'a@b.test', 'a_corriger')`, /avis_attendu/);
    await rejetteBase(() => base.sql`insert into avis_simulations (decision_id, auteur, verdict, note) values (${d}, 'a@b.test', 'juste', 'x')`, /avis_attendu/);
  });

  it('concordances : cible XOR, un jugement par cible et par version du juge, listes fermées', async () => {
    const d = await decision('G', 'g1');
    const ins = (v: string, ecart = 'concordant', verdict = 'meme_processus') => base.sql`insert into concordances (decision_id, version_juge, verdict_juge, ecart) values (${d}, ${v}, ${verdict}, ${ecart})`;
    await ins('juge-1');
    await rejetteBase(() => ins('juge-1'), /concordances_decision_juge/);
    await ins('juge-2');
    await rejetteBase(() => ins('juge-3', 'inconnu'), /concordances_ecart/);
    await rejetteBase(() => ins('juge-3', 'concordant', 'inconnu'), /concordances_verdict/);
    await rejetteBase(() => base.sql`insert into concordances (version_juge, verdict_juge, ecart) values ('j', 'meme_processus', 'concordant')`, /concordances_cible/);
  });

  it('lireCartes : décision réelle ordinaire + simulations d\'un fil repris ; la décision fil_humain est remplacée par ses simulations, une seule par rang ; avis et concordance joints', async () => {
    const t = (j: number) => new Date(`2026-11-${10 + j}T08:00:00Z`);
    const ordinaire = await decision('A', 'a1', { route: 'modele_brow_x', motif: 'modele', le: t(1) });
    const humaine = await decision('B', 'b1', { le: t(2) });
    const seule = await decision('C', 'c1', { le: t(3) }); // fil repris par l'équipe sans simulation : la décision réelle reste visible
    await ecrireSimulation(base.db, sim(humaine, 'B', 1, { messageLe: t(2) }));
    await ecrireSimulation(base.db, sim(humaine, 'B', 2, { messageLe: t(4), route: 'exception', codeMessage: null, motif: 'x', flux: null, actions: ['F2'], reponseEquipeGmailId: 'rep2' }));
    const [r1, r2] = await base.db.select().from(simulations);
    await ecrireAvis(base.db, { auteur: 'a@b.test', cible: { genre: 'simulation', id: r2!.id }, verdict: 'a_corriger', attendu: 'laisser', note: 'trop tôt' });
    await base.sql`insert into concordances (simulation_id, version_juge, processus_equipe, intention_traitee, verdict_juge, ecart) values (${r1!.id}, 'j1', 'suivi_info', 'suivi_colis', 'meme_processus', 'concordant')`;
    const cartes = await lireCartes(base.db, ['A', 'B', 'C']);
    assert.deepEqual(cartes.map((c) => [c.cible.genre, c.filId, c.rang]), [['decision', 'A', null], ['simulation', 'B', 1], ['decision', 'C', null], ['simulation', 'B', 2]]);
    assert.ok(!cartes.some((c) => c.cible.genre === 'decision' && c.cible.id === humaine), 'décision fil_humain remplacée');
    assert.ok(cartes.some((c) => c.cible.id === seule && c.cible.genre === 'decision'));
    const k2 = cartes.find((c) => c.rang === 2)!;
    assert.deepEqual([k2.route, k2.actions, k2.contexteEquipeRetire, k2.reponseEquipe, k2.avis.map((a) => [a.auteur, a.verdict, a.attendu, a.note])], ['exception', ['F2'], true, true, [['a@b.test', 'a_corriger', 'laisser', 'trop tôt']]]);
    assert.equal(cartes.find((c) => c.rang === 1)!.concordance?.ecart, 'concordant');
    assert.deepEqual(cartes.find((c) => c.cible.id === ordinaire)!.agi, { envoye: false, ticket: false, brouillon: false });
    assert.deepEqual(await lireCartes(base.db, []), []);
  });

  it('lireCartes : une simulation sans n° retenu reprend la commande retrouvée par l\'adresse sur le même fil ; sans décision qui l\'a retrouvée, rien', async () => {
    // Forme de la production : la simulation porte sur la PREMIÈRE décision du fil (requeteCiblesOmbre, premiereDuFil) ; fil devenu HUMAIN après une
    // première lecture (cible élargie), donc avec la réponse de l'équipe en face (sans elle, rien n'est écrit).
    const avecReponse = { reponseEquipeGmailId: 'rep-b', reponseEquipeLe: new Date('2026-11-10T09:00:00Z') };
    const lue = await decision('B', 'b0', { motif: 'modele', route: 'modele_brow_x', le: new Date('2026-11-10T08:00:00Z') });
    await base.sql`update decisions set retrouve_par = 'adresse', commandes_retrouvees = array['#15400'] where id = ${lue}`;
    await ecrireSimulation(base.db, sim(lue, 'B', 1, avecReponse));
    const z = await decision('Z', 'z0', { le: new Date('2026-11-10T08:00:00Z') });
    await ecrireSimulation(base.db, sim(z, 'Z', 1, { ...avecReponse, reponseEquipeGmailId: 'rep-z' }));
    const sims = (await lireCartes(base.db, ['B', 'Z'])).filter((c) => c.cible.genre === 'simulation');
    const deB = sims.find((c) => c.filId === 'B')!;
    assert.deepEqual([deB.retrouvePar, deB.commandesRetrouvees], ['adresse', ['#15400']]);
    const deZ = sims.find((c) => c.filId === 'Z')!;
    assert.deepEqual([deZ.retrouvePar, deZ.commandesRetrouvees ?? null], [null, null]);
  });

  // Revue UX : deux versions du routeur pour la même réponse de l'équipe donnaient deux cartes contradictoires ; seule la plus récente reste.
  it('lireCartes : une carte par réponse de l\'équipe (fil, rang), la simulation la plus récente ; l\'ancienne version n\'a plus de carte', async () => {
    const d = await decision('B', 'b1');
    await ecrireSimulation(base.db, sim(d, 'B', 1, { versionOmbre: 'v-2026-11-01', route: 'exception', routeAujourdhui: 'exception', codeMessage: null }));
    await base.sql`update simulations set calcule_le = now() - interval '2 days'`;
    await ecrireSimulation(base.db, sim(d, 'B', 1, { versionOmbre: 'v-2026-11-14', codeMessage: 'T11' }));
    await ecrireSimulation(base.db, sim(d, 'B', 2, { versionOmbre: 'v-2026-11-01' }));
    const cartes = (await lireCartes(base.db, ['B'])).filter((c) => c.cible.genre === 'simulation');
    assert.deepEqual(cartes.map((c) => [c.rang, c.versionRouteur, c.codeMessage]), [[1, 'v-2026-11-14', 'T11'], [2, 'v-2026-11-01', 'T6']]);
  });

  it('lireCartes : ni décision d\'un exécuteur (envoi:, ticket:...), ni décision de rejeu ; lecture seule', async () => {
    await decision('A', 'envoi:1');
    await decision('A', 'a1', { version: 'routeur-reel-rejeu' });
    const d = await decision('A', 'a2', { route: 'modele_brow_x', motif: 'modele' });
    const avant = await base.sql`select (select count(*) from decisions) as d, (select count(*) from simulations) as s, (select count(*) from avis_simulations) as a`;
    const cartes = await lireCartes(base.db, ['A']);
    assert.deepEqual(cartes.map((c) => c.cible.id), [d]);
    assert.deepEqual(await base.sql`select (select count(*) from decisions) as d, (select count(*) from simulations) as s, (select count(*) from avis_simulations) as a`, avant);
  });

  it('lireLignesMesure : simulations et décisions avec avis ou concordance, avec leur dossier ; rien d\'autre', async () => {
    const d = await decision('B', 'b1');
    const seule = await decision('Z', 'z1', { route: 'modele_brow_x', motif: 'modele' });
    await ecrireSimulation(base.db, sim(d, 'B', 1));
    await ecrireAvis(base.db, { auteur: 'a@b.test', cible: { genre: 'decision', id: d }, verdict: 'juste' });
    const lignes = await lireLignesMesure(base.db);
    assert.deepEqual(lignes.map((l) => [l.cible.genre, l.filId, l.dossierId]), [['simulation', 'B', dossierId], ['decision', 'B', dossierId]]);
    assert.ok(!lignes.some((l) => l.cible.id === seule && l.cible.genre === 'decision'));
    assert.equal(lignes[1]!.avis.length, 1);
  });

  const REPONSE = { reponseEquipeGmailId: 'rep-1', reponseEquipeLe: new Date('2026-11-12T09:00:00Z') };

  it('fil devenu HUMAIN (première décision autre que fil_humain) : sans réponse, la décision reste jugée, vue et comptée ; avec réponse, sa simulation la remplace partout', async () => {
    const d = await decision('E', 'e1', { motif: 'intention_autre_sav_sans_flux' });
    await ecrireSimulation(base.db, sim(d, 'E', 1));
    await ecrireAvis(base.db, { auteur: 'a@b.test', cible: { genre: 'decision', id: d }, verdict: 'juste' });
    const genres = async () => ({
      juge: (await requeteLignesJuge(base.db, 'j')).filter((l) => l.filId === 'E').map((l) => l.cible.genre),
      cartes: (await lireCartes(base.db, ['E'])).map((c) => c.cible.genre),
      mesure: (await lireLignesMesure(base.db)).filter((l) => l.filId === 'E').map((l) => l.cible.genre),
    });
    assert.deepEqual(await genres(), { juge: ['simulation', 'decision'], cartes: ['decision'], mesure: ['decision'] }, 'sans réponse : la décision porte le moment');
    await base.db.update(simulations).set(REPONSE).where(eq(simulations.decisionId, d));
    assert.deepEqual(await genres(), { juge: ['simulation'], cartes: ['simulation'], mesure: ['simulation'] }, 'avec réponse : une seule ligne par moment');
  });

  it('fil devenu HUMAIN puis la cliente réécrit (décision fil_humain plus récente) : une simulation masquée ne fait jamais disparaître la carte de ce message', async () => {
    const d = await decision('G', 'g1', { motif: 'intention_autre_sav_sans_flux', le: new Date('2026-11-12T08:00:00Z') });
    await ecrireSimulation(base.db, sim(d, 'G', 1)); // rang 1 sans réponse : masqué
    await decision('G', 'g2', { motif: 'fil_humain', le: new Date('2026-11-12T10:00:00Z') });
    const cartes = (await lireCartes(base.db, ['G'])).map((c) => [c.cible.genre, c.messageGmail]);
    assert.deepEqual(cartes, [['decision', 'g1'], ['decision', 'g2']]);
  });

  it('ecrireSimulation : la ligne ouverte remplacée perd ses avis et son jugement ; une ligne avec réponse n\'est jamais touchée', async () => {
    const d = await decision('G', 'g1');
    await ecrireSimulation(base.db, sim(d, 'G', 1, REPONSE));
    assert.equal(await ecrireSimulation(base.db, sim(d, 'G', 2)), true);
    const [ouverte] = await base.db.select().from(simulations).where(eq(simulations.rang, 2));
    await ecrireAvis(base.db, { auteur: 'a@b.test', cible: { genre: 'simulation', id: ouverte!.id }, verdict: 'juste' });
    await ecrireConcordance(base.db, { cible: { genre: 'simulation', id: ouverte!.id }, versionJuge: 'j', processusEquipe: null, intentionTraitee: null, confiance: null, verdictJuge: 'non_comparable_juge', ecart: 'non_comparable', reponseEquipeLe: null });
    assert.equal(await ecrireSimulation(base.db, sim(d, 'G', 2, { codeMessage: 'T7' })), true, 'la cliente a réécrit : remplacée');
    assert.equal((await base.db.select().from(avisSimulations)).length, 0);
    assert.equal((await base.db.select().from(concordances)).length, 0);
    assert.equal((await base.db.select().from(simulations).where(eq(simulations.rang, 2)))[0]!.codeMessage, 'T7');
    assert.equal(await ecrireSimulation(base.db, sim(d, 'G', 1, { codeMessage: 'T7' })), false, 'ligne avec réponse : intacte');
  });

  it('requeteLignesJuge : simulations puis exceptions réelles laissées à l\'équipe (ni fil_humain, ni exécuteur, ni rejeu, ni modèle envoyé) ; ecrireConcordance remplace le jugement de la même version', async () => {
    const humaine = await decision('B', 'b1');
    await ecrireSimulation(base.db, sim(humaine, 'B', 1));
    await ecrireSimulation(base.db, sim(humaine, 'B', 2));
    const laissee = await decision('C', 'c1', { motif: 'intention_autre_sav_sans_flux' });
    await decision('D', 'd1', { route: 'modele_brow_x', motif: 'modele' });
    await decision('E', 'envoi:e1', { motif: 'x' });
    await decision('F', 'f1', { motif: 'x', version: 'routeur-reel-rejeu' });
    const lignes = await requeteLignesJuge(base.db, 'juge-1');
    assert.deepEqual(lignes.map((l) => [l.cible.genre, l.filId, l.rang, l.reponseEquipeGmailId]), [['simulation', 'B', 1, null], ['simulation', 'B', 2, null], ['decision', 'C', null, null]]);
    assert.deepEqual(lignes.map((l) => l.jugeeParCetteVersion), [false, false, false]);
    const k1 = lignes[0]!.cible;
    const c = { cible: k1, versionJuge: 'juge-1', processusEquipe: 'suivi_info', intentionTraitee: 'suivi_colis', confiance: 'haute', verdictJuge: 'meme_processus', ecart: 'concordant' as const, reponseEquipeLe: new Date('2026-11-12T09:00:00Z') };
    await ecrireConcordance(base.db, c);
    await ecrireConcordance(base.db, { ...c, ecart: 'autre_reponse', verdictJuge: 'processus_different' });
    await ecrireConcordance(base.db, { cible: { genre: 'decision', id: laissee }, versionJuge: 'juge-1', processusEquipe: null, intentionTraitee: null, confiance: null, verdictJuge: 'non_comparable_juge', ecart: 'non_comparable', reponseEquipeLe: null });
    const lues = await base.db.select().from(concordances);
    assert.equal(lues.length, 2, 'une ligne par cible et par version');
    assert.equal(lues.find((l) => l.simulationId === k1.id)!.ecart, 'autre_reponse');
    assert.deepEqual((await requeteLignesJuge(base.db, 'juge-1')).map((l) => l.jugeeParCetteVersion), [true, false, true]);
    assert.deepEqual((await requeteLignesJuge(base.db, 'juge-2')).map((l) => l.jugeeParCetteVersion), [false, false, false], 'une autre version du juge rejuge');
    await rejetteBase(() => ecrireConcordance(base.db, { ...c, ecart: 'inconnu' as 'concordant', versionJuge: 'juge-3' }), /concordances_ecart/);
  });
});

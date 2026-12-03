// Rejeu par fil entier, phase de comparaison (scripts/rapport-rejeu-fil.ts, lots R2 et R3) : le vrai evaluer, le vrai juger (client Claude doublé qui capture
// ses entrées), la vraie gravité, le vrai comparateur et le vrai verdict ; seuls Gmail, le client Claude et le stockage sont doublés hors Postgres. Puis, sur
// base jetable locale (SAV_TEST_DATABASE_URL), le vrai stockage : seules executions_mesure, verdicts_fil et appels_ia changent ; la vue ne montre pas le
// contrôle ; les gardes refusent une base non marquée. Données fictives.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ResultatStructure } from '../core/classifieurs.ts';
import type { EntreeComparateur, SortieComparateur } from '../core/comparateur-etape.ts';
import { juger } from '../core/juge-concordance.ts';
import { gabaritsDeCodes, parseTemplate } from '../eval/team-label.ts';
import { hacherId } from '../eval/extract.ts';
import { REJEU_COMPLET_MARQUE } from '../jobs/ombre-humain.ts';
import { enregistrerAppel, CLE_PLAFOND_COUT } from '../store/appels-ia.ts';
import { ouvrir } from '../store/db.ts';
import type { Base } from '../store/db.ts';
import { cloreExecution, ecrireVerdictFil, extrasSimulations, ouvrirExecution } from '../store/mesure-fil.ts';
import type { NouveauVerdictFil } from '../store/mesure-fil.ts';
import * as s from '../store/schema.ts';
import { ecrireSimulation, requeteLignesJuge } from '../store/simulations.ts';
import type { LigneAJuger, LigneSimulation } from '../store/simulations.ts';
import { reglePieceOmbre } from '../core/route/pieces.ts';
import { regleSuiteAutre } from '../core/suite.ts';
import { compteursRejeu, lancementReel, lancerRejeuFil, lireOptionsRejeuFil, mesurerFils, rapportRejeuFil, VARIABLES_REJEU } from './rapport-rejeu-fil.ts';
import type { DepsRejeuFil, Lancement } from './rapport-rejeu-fil.ts';

process.env.SAV_CLE_HACHAGE ??= 'cle-de-test-fictive-pour-le-rejeu-0123456789abcdef';

const BOITE = 'sav@browx.example';
const CLIENTE = 'cliente@exemple.test';
const SENT = 'ZORGLUBREJEUFIL'; // dans chaque réponse de l'équipe
const PHRASE_T13 = 'narval cryogénique orange';
const SUBSTANTIEL = 'SUBSTANTIEL'; // réponse de l'équipe jugée substantielle
const LEGER = 'LEGER'; // réponse de l'équipe jugée non substantielle

const msg = (id: string, de: string, date: string, texte: string): MessageGmail => ({
  id, labelIds: [], date: Date.parse(date), entetes: {}, de: { nom: 'Nom Test', adresse: de }, repondreA: null, a: [], objet: 'Objet de test', texte, piecesJointes: false,
});
// Fil à deux unités : cliente, équipe (T13), cliente, équipe (texte libre) ; `ouvert` : la cliente a écrit en dernier.
const fil = (id: string, o: { reponse2?: string; ouvert?: boolean; reponse1?: string } = {}): FilGmail => ({
  id, messages: [
    msg(`${id}-c1`, CLIENTE, '2026-11-10T07:00:00Z', 'Bonjour, où en est mon colis ?'),
    msg(`${id}-e1`, BOITE, '2026-11-10T08:00:00Z', o.reponse1 ?? `Bonjour, ${PHRASE_T13}. ${SENT} Cordialement.`),
    msg(`${id}-c2`, CLIENTE, '2026-11-11T07:00:00Z', 'Merci, et pour ma facture que faut-il faire ?'),
    ...(o.ouvert ? [] : [msg(`${id}-e2`, BOITE, '2026-11-11T08:00:00Z', o.reponse2 ?? `Bonjour, ${SUBSTANTIEL} voici la marche à suivre ${SENT}.`)]),
  ],
});
const ligne = (filId: string, rang: number, p: Partial<LigneAJuger> = {}): LigneAJuger => ({
  cible: { genre: 'simulation', id: Number(filId.replace(/\D/g, '')) * 10 + rang }, decisionId: 1, dossierId: 1, filId, rang, messageGmail: `${filId}-c${rang}`, memeMessage: true,
  route: 'modele_brow_x', codeMessage: 'T13', actions: [], motif: 'colis_en_acheminement', regle: 'R1', flux: 'flux_1', intentionA: 'suivi_colis', intentionB: 'suivi_colis',
  sansClassifieur: false, reponseEquipeGmailId: `${filId}-e${rang}`, reponseEquipeLe: null, source: 'chaine', versionOmbre: 'v-ombre~ref1', texteInattendu: null,
  jugeeParCetteVersion: false, numeroRetenu: null, geste: null, issueBase: null, ...p,
});
const MUET = { route: 'aucune_action', codeMessage: null, motif: 'cloture_formule' } as const;

const USAGE = { input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const fiche = (substantielle: boolean) => ({ processus: 'suivi_info', intention_traitee: 'suivi_colis', confiance: 'haute', gestes: [], substantielle, theme: 'sans_objet' });
// Client Claude du juge : capture chaque requête ; la fiche dépend du texte de l'équipe (aucune logique de test dans le juge lui-même).
function clientJuge() {
  const params: unknown[] = [];
  return { params, messages: { create: async (p: unknown) => {
    params.push(p);
    const t = JSON.stringify(p);
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(fiche(!t.includes(LEGER))) }], usage: USAGE };
  } } };
}
const GABARITS = gabaritsDeCodes([{ code: 'T13', contenu: `\`\`\`\nBonjour, ${PHRASE_T13}. ${SENT} Cordialement.\n\`\`\`` }]);
const MODELES = parseTemplate('client-colisee-en-attente.fr.md', '```\nVotre colis est actuellement en cours acheminement chez le transporteur nous revenons vers vous\n```');

interface Faux {
  deps: DepsRejeuFil;
  verdicts: NouveauVerdictFil[];
  comparees: EntreeComparateur[];
  claude: ReturnType<typeof clientJuge>;
  clotures: unknown[];
  couts: unknown[];
  appelsJuge: number;
}
function faux(lignes: LigneAJuger[], fils: Record<string, FilGmail>, o: { controle?: (f: string) => boolean; comparer?: SortieComparateur['memeFinalite'] } = {}): Faux {
  const claude = clientJuge();
  const f: Faux = { verdicts: [], comparees: [], claude, clotures: [], couts: [], appelsJuge: 0, deps: undefined as never };
  f.deps = {
    juge: { boite: BOITE, lireFil: async (id) => fils[id]!, modeles: MODELES, versionJuge: 'juge-v2-test', gabarits: GABARITS },
    lignes: async () => lignes,
    juger: (entree, options) => { f.appelsJuge += 1; return juger(claude as never, entree, { ...options, sleep: async () => {} }); },
    comparer: async (entree): Promise<ResultatStructure<SortieComparateur>> => {
      f.comparees.push(entree);
      return { ok: true, modele: 'faux', usage: { inputTokens: 10, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 }, sortie: { memeFinalite: o.comparer ?? 'oui', resolutionCorrecte: true, confiance: 'haute' } } as never;
    },
    extras: async (ids) => new Map(ids.map((id) => [id, { faitsMasques: [], exclusionDure: null }])),
    gabarit: async () => 'Bonjour, {{prenom}}. Gabarit fictif.',
    controle: o.controle ?? (() => false),
    ouvrir: async () => 7,
    ecrireVerdict: async (v) => { f.verdicts.push(v); },
    clore: async (_id, c) => { f.clotures.push(c); },
    journaliserCouts: async (u) => { f.couts.push(u); },
  };
  return f;
}
const OPTIONS = { etiquette: 'ref1', maxFils: 50, budgetUsd: 25 };

describe('rejeu par fil : options et lancement', () => {
  const ENV = Object.fromEntries(VARIABLES_REJEU.map((k) => [k, `valeur-fictive-${k.toLowerCase()}`])) as Record<string, string>;
  ENV.SAV_CLE_HACHAGE = process.env.SAV_CLE_HACHAGE!;
  it('refus : GitHub, sans --rejeu-complet, étiquette absente ou invalide, bornes, sortie dans le dépôt hors data/ ; défauts', () => {
    assert.throws(() => lireOptionsRejeuFil(['--rejeu-complet', '--etiquette', 'ref1'], { GITHUB_ACTIONS: 'true' }), /hors lancement manuel/);
    assert.throws(() => lireOptionsRejeuFil(['--rejeu-complet', '--etiquette', 'ref1'], { GITHUB_EVENT_NAME: 'workflow_dispatch' }), /hors lancement manuel/);
    assert.throws(() => lireOptionsRejeuFil(['--etiquette', 'ref1'], {}), /--rejeu-complet exigé/);
    assert.throws(() => lireOptionsRejeuFil(['--rejeu-complet'], {}), /--etiquette requise/);
    assert.throws(() => lireOptionsRejeuFil(['--rejeu-complet', '--etiquette', 'Ref_1'], {}), /--etiquette requise/);
    assert.throws(() => lireOptionsRejeuFil(['--rejeu-complet', '--etiquette', 'ref1', '--max-fils', '501'], {}), /--max-fils hors bornes/);
    assert.throws(() => lireOptionsRejeuFil(['--rejeu-complet', '--etiquette', 'ref1', '--budget-usd', '61'], {}), /--budget-usd hors bornes/);
    assert.throws(() => lireOptionsRejeuFil(['--rejeu-complet', '--etiquette', 'ref1', '--sortie', 'docs/rejeu.md'], {}), /--sortie/);
    assert.equal(lireOptionsRejeuFil(['--rejeu-complet', '--etiquette', 'ref1', '--sortie', 'data/rejeu.md'], {}).sortie, 'data/rejeu.md', 'data/ est ignoré par git');
    assert.deepEqual(lireOptionsRejeuFil(['--rejeu-complet', '--etiquette=ref1'], {}), { etiquette: 'ref1', sortie: null, maxFils: 50, budgetUsd: 25 });
  });
  it('variables manquantes : refus avant toute fabrique ; garde refusée : rien n\'est mesuré, code 1, base fermée', async () => {
    let fabriques = 0;
    const lancement = (refus: string | null, deps: () => Promise<DepsRejeuFil>) => (): Lancement => { fabriques += 1; return { gardes: async () => refus, deps, fermer: async () => { fermee += 1; } }; };
    let fermee = 0;
    await assert.rejects(lancerRejeuFil(['--rejeu-complet', '--etiquette', 'ref1'], { ...ENV, ANTHROPIC_API_KEY: '' }, { ecrire() {}, journal() {} }, lancement(null, async () => { throw new Error('jamais'); })), /variables manquantes : ANTHROPIC_API_KEY/);
    assert.equal(fabriques, 0);
    const journal: string[] = [];
    let depsDemandees = 0;
    const rc = await lancerRejeuFil(['--rejeu-complet', '--etiquette', 'ref1'], ENV, { ecrire() { throw new Error('jamais'); }, journal: (x) => journal.push(x) },
      lancement('marque absente', async () => { depsDemandees += 1; throw new Error('jamais'); }));
    assert.deepEqual([rc, depsDemandees, fermee], [1, 0, 1]);
    assert.match(journal.join('\n'), /marque absente, rien n'est fait/);
  });
});

describe('rejeu par fil : comparaison étape par étape et verdict du fil', () => {
  it('vert puis silence : rupture à l\'étape 2 (rouge, silence) ; exception : bloqué ; dernière étape ouverte retirée ; muet face à une réponse légère : écart, jamais vert', async () => {
    const lignes = [
      ligne('fil1', 1), ligne('fil1', 2, MUET),
      ligne('fil2', 1, { route: 'exception', codeMessage: null, motif: 'intention_autre_sav_sans_flux', flux: 'flux_3' }),
      ligne('fil3', 1), ligne('fil3', 2, { ...MUET, reponseEquipeGmailId: null }),
      ligne('fil4', 1), ligne('fil4', 2, MUET),
      ligne('fil5', 1, { versionOmbre: 'v-ombre~autre' }), // autre étiquette : jamais lue
    ];
    const fils = { fil1: fil('fil1'), fil2: fil('fil2'), fil3: fil('fil3', { ouvert: true }), fil4: fil('fil4', { reponse2: `D'accord ${LEGER} ${SENT}.` }) };
    const f = faux(lignes, fils);
    const b = await mesurerFils(f.deps, OPTIONS);
    const v = Object.fromEntries(f.verdicts.map((x) => [x.filId, x]));
    assert.deepEqual(Object.keys(v).sort(), ['fil1', 'fil2', 'fil3', 'fil4']);
    assert.deepEqual([v.fil1!.verdict, v.fil1!.etapeRupture, v.fil1!.causeRupture, v.fil1!.etapes.map((e) => e.statut)], ['rouge', 2, 'silence', ['vert', 'rouge']]);
    assert.deepEqual([v.fil2!.verdict, v.fil2!.etapeRupture, v.fil2!.flux], ['bloque', 1, 'flux_3']);
    assert.deepEqual([v.fil3!.verdict, v.fil3!.etapes.length, v.fil3!.etapeRupture], ['vert', 1, null]);
    assert.deepEqual([v.fil4!.verdict, v.fil4!.etapeRupture, v.fil4!.causeRupture], ['ecart', 2, 'silence']);
    assert.deepEqual(v.fil1!.etapes[0], { rang: 1, simulation_id: 11, statut: 'vert', cause: null, meme_finalite: 'oui', memes_actions: true, resolution_correcte: true, actions_service: [], actions_equipe: [], source_verdict: 'code', chaine_divergente: false, rouge_masque: false, masques: [] });
    assert.equal(f.comparees.length, 0, 'le code a tranché chaque étape : aucun repli');
    assert.deepEqual([b.statut, b.comptes.fils_etiquette, b.comptes.etapes_ouvertes_retirees, f.clotures.length], ['reussi', 4, 1, 1]);
    assert.equal(f.couts.length, 4, 'un coût journalisé par fil (appels_ia)');
  });
  it('un service muet n\'obtient jamais un vert, même face à un repli qui répond toujours « oui » et une réponse légère', async () => {
    const lignes = [ligne('fil1', 1, MUET), ligne('fil2', 1, { ...MUET, route: 'modele_brow_x' })];
    const fils = { fil1: fil('fil1', { reponse1: `Merci ${LEGER} ${SENT}.` }), fil2: fil('fil2', { reponse1: `Merci ${LEGER} ${SENT}.` }) };
    const f = faux(lignes, fils, { comparer: 'oui' });
    await mesurerFils(f.deps, OPTIONS);
    assert.equal(f.verdicts.length, 2);
    for (const x of f.verdicts) assert.notEqual(x.verdict, 'vert', `${x.filId} : ${x.verdict}`);
  });
  it('fil de contrôle : rejugé une seconde fois (accord noté), absent de la mesure du rapport ; agrégat seulement', async () => {
    const lignes = [ligne('fil1', 1), ligne('fil1', 2, MUET), ligne('fil2', 1)];
    const f = faux(lignes, { fil1: fil('fil1'), fil2: fil('fil2') }, { controle: (id) => id === 'fil1' });
    const b = await mesurerFils(f.deps, OPTIONS);
    assert.equal(f.appelsJuge, 3 + 2, 'deux étapes du fil de contrôle rejugées');
    const c = f.verdicts.find((x) => x.filId === 'fil1')!;
    assert.deepEqual([c.echantillon, c.verdict, c.verdictControle, c.accordControle], ['controle', 'rouge', 'rouge', true]);
    assert.deepEqual(f.verdicts.find((x) => x.filId === 'fil2')!.verdictControle, null);
    const r = rapportRejeuFil(b);
    assert.match(r, /fils de contrôle : 1/);
    assert.match(r, /fiabilité du juge \(même verdict et même rupture au second jugement\) : 1 sur 1 \(100\.0 %\)/);
    assert.doesNotMatch(r, new RegExp(hacherId('fil1')), 'aucune chaîne du fil de contrôle dans le rapport');
    assert.match(compteursRejeu(b), /mesure=1 controle=1 vert=1 /);
  });
  it('photo ignorée en ombre : fils portant une ligne à règle marquée comptés par verdict dans une section du rapport, sans identifiant ; autres fils et fils de contrôle non comptés', async () => {
    const marque = { regle: reglePieceOmbre({ motif: 'colis_en_route_lu', regle: '§3.1 suivi' }), motif: 'piece_jointe_inattendue' };
    const lignes = [
      ligne('fil1', 1, marque), ligne('fil1', 2, MUET), // photo, puis silence : rouge
      ligne('fil2', 1, { ...marque, route: 'exception', codeMessage: null, flux: 'flux_3' }), // photo, ombre sans réponse : bloqué
      ligne('fil3', 1), // sans photo : vert, hors de la section
      ligne('fil4', 1, marque), // photo, vert
      ligne('fil5', 1, marque), // photo, fil de contrôle : compté à part
    ];
    const f = faux(lignes, { fil1: fil('fil1'), fil2: fil('fil2'), fil3: fil('fil3'), fil4: fil('fil4'), fil5: fil('fil5') }, { controle: (id) => id === 'fil5' });
    const b = await mesurerFils(f.deps, OPTIONS);
    const r = rapportRejeuFil(b);
    const debut = r.indexOf('## Photo ignorée en ombre');
    const section = r.slice(debut, r.indexOf('\n## ', debut + 5));
    assert.match(section, /- fils : 3 \(mesure\), 1 \(contrôle, hors verdicts\)/);
    assert.deepEqual(['vert', 'ecart', 'rouge', 'bloque'].map((v) => new RegExp(`- ${v} : (\\d+)`).exec(section)![1]), ['1', '0', '1', '1']);
    assert.doesNotMatch(section, /fil\d|[0-9a-f]{16}/, 'la section ne porte aucun identifiant');
    assert.doesNotMatch(r, new RegExp(hacherId('fil5')), 'fil de contrôle absent du rapport');
  });
  it('SUITE-AUTRE-OMBRE-1203 : causes des suites `autre` par cause et par issue de levée, fils de mesure traités seuls (contrôle et --max-fils exclus), codes seuls ; aucune : « aucune »', async () => {
    const R = '§3.1 A2, T1';
    const autre = (cause: Parameters<typeof regleSuiteAutre>[0], levee?: Parameters<typeof regleSuiteAutre>[2], p: Partial<LigneAJuger> = {}) => ({ regle: regleSuiteAutre(cause, R, levee), ...p });
    const EXC = { route: 'exception' as const, codeMessage: null, motif: 'reponse_apres_modele' };
    const lignes = [
      ligne('fil1', 1), ligne('fil1', 2, autre('ia_autre', 'modele')), ligne('fil1', 3, autre('ia_autre', 'sans_action', { route: 'aucune_action', codeMessage: null })),
      ligne('fil1', 4, autre('ia_autre', undefined, EXC)),
      ligne('fil2', 1), ligne('fil2', 2, autre('consigne', undefined, EXC)),
      ligne('fil2', 3, { ...EXC, regle: `suite_autre_consigne levee_modele : ${R}` }), // marque d'issue forgée sur une cause non levable : jamais une levée
      ligne('fil2', 4, autre('reponse_sans_question', 'base')),
      ligne('fil3', 1, { regle: '§4 ligne réponse après un autre modèle', ...EXC }), // sans marque : hors de la section
      ligne('fil4', 1), ligne('fil4', 2, autre('ia_autre', 'modele')), // fil de contrôle : exclu
      ligne('fil5', 1), ligne('fil5', 2, autre('ia_autre', 'modele')), // au-delà de --max-fils : exclu
    ];
    const f = faux(lignes, { fil1: fil('fil1'), fil2: fil('fil2'), fil3: fil('fil3'), fil4: fil('fil4'), fil5: fil('fil5') }, { controle: (id) => id === 'fil4' });
    const b = await mesurerFils(f.deps, { ...OPTIONS, maxFils: 4 });
    assert.equal(b.comptes.fils_hors_max, 1, 'témoin : fil5 hors --max-fils');
    assert.deepEqual(b.causesSuiteAutre, {
      ia_autre: { lignes: 3, levees: 2, modele: 1, sans_action: 1 },
      consigne: { lignes: 2, levees: 0 },
      reponse_sans_question: { lignes: 1, levees: 1, base: 1 },
    });
    const r = rapportRejeuFil(b);
    const debut = r.indexOf('## Suites `autre` par cause');
    const section = r.slice(debut, r.indexOf('\n## ', debut + 5));
    assert.match(section, /\| Cause \| Levable \| Étapes \| Levées \| Modèle \(routeur\) \| Base \| Voie C \| Accusé seul \| Recours \| Aucune action \| Sans modèle \| Équipe \|/);
    assert.match(section, /\| consigne \| non \| 2 \| 0 \| 0 \| 0 \| 0 \| 0 \| 0 \| 0 \| 0 \| 0 \|/);
    assert.match(section, /\| ia_autre \| oui \| 3 \| 2 \| 1 \| 0 \| 0 \| 0 \| 0 \| 1 \| 0 \| 0 \|/);
    assert.match(section, /\| reponse_sans_question \| oui \| 1 \| 1 \| 0 \| 1 \| 0 \| 0 \| 0 \| 0 \| 0 \| 0 \|/);
    assert.ok(section.indexOf('consigne') < section.indexOf('ia_autre'), 'ordre du code fermé');
    assert.doesNotMatch(section, /fil\d|[0-9a-f]{16}/, 'aucun identifiant');
    const vide = rapportRejeuFil(await mesurerFils(faux([ligne('fil1', 1)], { fil1: fil('fil1') }).deps, OPTIONS));
    assert.match(vide, /## Suites `autre` par cause[^#]*\| aucune \|( \|){11}/);
  });
  it('budget atteint : fils suivants comptés hors budget ; --max-fils ; deux versions sous une étiquette : refus ; aucune ligne : aucun_fil sans exécution', async () => {
    const lignes = [ligne('fil1', 1), ligne('fil2', 1), ligne('fil3', 1)];
    const fils = { fil1: fil('fil1'), fil2: fil('fil2'), fil3: fil('fil3') };
    const budget = faux(lignes, fils);
    const b = await mesurerFils(budget.deps, { ...OPTIONS, budgetUsd: 0.000001 });
    assert.deepEqual([budget.verdicts.length, b.comptes.fils_hors_budget], [1, 2]);
    const max = faux(lignes, fils);
    assert.equal((await mesurerFils(max.deps, { ...OPTIONS, maxFils: 2 })).comptes.fils_hors_max, 1);
    const deux = faux([ligne('fil1', 1), ligne('fil2', 1, { versionOmbre: 'w-ombre~ref1' })], fils);
    await assert.rejects(mesurerFils(deux.deps, OPTIONS), /2 versions de l'ombre sous l'étiquette ref1/);
    const vide = faux([ligne('fil1', 1, { versionOmbre: 'v~autre' })], fils);
    const bv = await mesurerFils(vide.deps, OPTIONS);
    assert.deepEqual([bv.statut, bv.executionId, vide.verdicts.length, vide.clotures.length], ['aucun_fil', null, 0, 0]);
  });
});

// Étanchéité étendue au comparateur : le service (ses colonnes, le gabarit de son modèle) ne porte jamais la réponse de l'équipe ; le juge et le repli la
// lisent (témoin : la capture n'est pas muette) ; les verdicts écrits, les comptes et le rapport n'en portent rien, ni l'identifiant brut d'un fil.
describe('rejeu par fil : étanchéité, la réponse de l\'équipe lue seulement par le juge', () => {
  it('mot repère : capté par le juge et par la part « équipe » du repli ; absent de la part « service », des verdicts, des comptes et du rapport', async () => {
    // fil1 : T13 au rang 1 puis un T5 du service face à un texte libre de l'équipe au rang 2 (le code ne tranche pas : repli).
    const lignes = [ligne('fil1', 1), ligne('fil1', 2, { codeMessage: 'T5' })];
    const f = faux(lignes, { fil1: fil('fil1') }, { comparer: 'partiel' });
    const b = await mesurerFils(f.deps, OPTIONS);
    assert.ok(JSON.stringify(f.claude.params).includes(SENT), 'témoin : le juge lit la réponse de l\'équipe');
    assert.ok(f.comparees.length > 0, 'le repli a été appelé (sinon le test serait muet pour lui)');
    assert.ok(f.comparees.every((c) => c.reponseEquipe.includes(SENT)), 'le repli lit la réponse de l\'équipe');
    assert.ok(!JSON.stringify(f.comparees.map((c) => c.service)).includes(SENT), 'la part « service » du repli ne porte jamais la réponse de l\'équipe');
    const ecrit = JSON.stringify([f.verdicts, f.clotures, b.comptes]);
    assert.ok(!ecrit.includes(SENT) && !ecrit.includes(PHRASE_T13), 'aucun texte dans les lignes écrites');
    const r = rapportRejeuFil(b);
    assert.ok(!r.includes(SENT) && !r.includes(PHRASE_T13) && !r.includes('fil1'), 'rapport en codes et empreintes seulement');
    assert.ok(r.includes(hacherId('fil1')), 'la chaîne divergente est nommée par son empreinte');
  });
});

const BRUTE = process.env.SAV_TEST_DATABASE_URL;
const URL_BASE = BRUTE && /^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1)(:\d+)?\//.test(BRUTE) ? BRUTE : undefined;
const T0 = new Date('2026-11-10T07:00:00Z');

describe('rejeu par fil sur Postgres (vrai stockage)', { skip: URL_BASE ? false : 'SAV_TEST_DATABASE_URL absente ou non locale' }, () => {
  let base: Base;
  let passageId = 0;
  async function etat(): Promise<Record<string, string>> {
    const tables = (await base.sql`select tablename from pg_tables where schemaname = 'public' order by tablename`).map((r) => r.tablename as string);
    const sortie: Record<string, string> = {};
    for (const t of tables) sortie[t] = JSON.stringify((await base.sql.unsafe(`select * from "${t}"`)).map((l) => JSON.stringify(l)).sort());
    return sortie;
  }
  async function simuler(filId: string, rang: number, p: Partial<LigneSimulation> = {}): Promise<void> {
    await base.db.insert(s.fils).values({ id: filId }).onConflictDoNothing();
    const [d] = rang > 1 ? await base.sql`select id from decisions where fil_id = ${filId}` as unknown as { id: number }[] : await base.db.insert(s.decisions).values({
      passageId, filId, messageGmail: `${filId}-c1`, versionRouteur: 'routeur-reel', route: 'exception', routeAujourdhui: 'exception', codeMessage: null, actions: [],
      motif: 'fil_humain', regle: 'R11 a', urgente: false, decideLe: T0,
    }).returning({ id: s.decisions.id });
    const ok = await ecrireSimulation(base.db, {
      decisionId: d!.id, filId, rang, rangsDuFil: 2, messageGmail: `${filId}-c${rang}`, messageLe: T0, contexteEquipeRetire: rang > 1, versionOmbre: 'v-ombre~ref1', passageId,
      route: 'modele_brow_x', routeAujourdhui: 'exception', codeMessage: 'T13', actions: [], urgente: false, motif: 'colis_en_acheminement', regle: 'R1', prenomPresent: false,
      etape: 'fin', sansClassifieur: false, source: 'chaine', numeroRetenu: null, calculeLe: T0, intentionA: 'suivi_colis', intentionB: 'suivi_colis', flux: 'flux_1',
      reponseEquipeGmailId: `${filId}-e${rang}`, reponseEquipeLe: T0, faitsMasques: [], ...p,
    } as LigneSimulation);
    assert.ok(ok);
  }
  const depsBase = (f: Faux): DepsRejeuFil => ({
    ...f.deps, lignes: () => requeteLignesJuge(base.db, 'juge-v2-test'), extras: (ids) => extrasSimulations(base.db, ids),
    ouvrir: (e) => ouvrirExecution(base.db, e), ecrireVerdict: (x) => ecrireVerdictFil(base.db, x), clore: (id, c) => cloreExecution(base.db, id, c),
    journaliserCouts: async (u) => { await enregistrerAppel(base.db, { usage: 'juge', modele: 'claude-sonnet-5-5', jetons: u }); },
  });

  before(async () => { base = ouvrir(URL_BASE!); });
  beforeEach(async () => {
    await base.sql`truncate passages, fils, decisions, simulations, concordances, parametres, appels_ia, executions_mesure, verdicts_fil restart identity cascade`;
    const [p] = await base.db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', comptes: {} }).returning();
    passageId = p!.id;
  });
  after(async () => { await base?.fermer(); });

  it('vraies lignes et vrai stockage : seules executions_mesure, verdicts_fil et appels_ia changent ; masques relus ; vue sans le contrôle', async () => {
    await simuler('fil1', 1);
    await simuler('fil1', 2, { route: 'aucune_action', codeMessage: null, motif: 'cloture_formule', faitsMasques: ['futurlog_non_date'] });
    await simuler('fil2', 1);
    const avant = await etat();
    const f = faux([], { fil1: fil('fil1'), fil2: fil('fil2') }, { controle: (id) => id === 'fil2' });
    const b = await mesurerFils(depsBase(f), OPTIONS);
    const apres = await etat();
    const changees = Object.keys(apres).filter((t) => apres[t] !== avant[t]).sort();
    assert.deepEqual(changees, ['appels_ia', 'executions_mesure', 'verdicts_fil']);
    assert.equal(b.statut, 'reussi');
    const [x] = await base.sql`select statut, mode, etiquette, version_ombre, fin is not null as close, (cout_usd > 0) as coute from executions_mesure`;
    assert.deepEqual({ ...x }, { statut: 'reussi', mode: 'rejeu', etiquette: 'ref1', version_ombre: 'v-ombre~ref1', close: true, coute: true });
    const v = await base.sql`select fil_id, echantillon, verdict, etape_rupture, cause_rupture, verdict_controle, accord_controle from verdicts_fil order by fil_id`;
    // Rang 2 muet face à une réponse substantielle, sous un fait masqué relu en base : jamais rouge, non mesurable (fait_masque).
    assert.deepEqual(v.map((r) => ({ ...r })), [
      { fil_id: 'fil1', echantillon: 'mesure', verdict: 'non_mesurable', etape_rupture: 2, cause_rupture: 'fait_masque', verdict_controle: null, accord_controle: null },
      { fil_id: 'fil2', echantillon: 'controle', verdict: 'vert', etape_rupture: null, cause_rupture: null, verdict_controle: 'vert', accord_controle: true },
    ]);
    const vue = await base.sql`select fil_id, etape, statut, chaine_divergente, memes_actions from etapes_mesurees order by fil_id, etape`;
    assert.deepEqual(vue.map((r) => ({ ...r })), [
      { fil_id: 'fil1', etape: 1, statut: 'vert', chaine_divergente: false, memes_actions: true },
      { fil_id: 'fil1', etape: 2, statut: 'non_mesurable', chaine_divergente: false, memes_actions: true },
    ]);
    const [a] = await base.sql`select count(*)::int as n, bool_and(usage = 'juge') as juge from appels_ia`;
    assert.deepEqual({ ...a }, { n: 2, juge: true });
  });
  it('gardes du lancement réel : base non marquée refusée ; marquée sans plafond mensuel refusée ; marquée, plafond posé : permis', async () => {
    const v = Object.fromEntries(VARIABLES_REJEU.map((k) => [k, 'inutilise'])) as Record<(typeof VARIABLES_REJEU)[number], string>;
    const l = lancementReel({ ...v, DATABASE_URL: URL_BASE! });
    try {
      assert.match((await l.gardes())!, new RegExp(`marque ${REJEU_COMPLET_MARQUE} absente`));
      await base.db.insert(s.parametres).values({ cle: REJEU_COMPLET_MARQUE, valeur: 'non' });
      assert.match((await l.gardes())!, /marque .* absente/, 'seul « oui » marque une base jetable');
      await base.sql`update parametres set valeur = 'oui' where cle = ${REJEU_COMPLET_MARQUE}`;
      assert.match((await l.gardes())!, /plafond mensuel d'IA/);
      await base.db.insert(s.parametres).values({ cle: CLE_PLAFOND_COUT, valeur: '100' });
      assert.equal(await l.gardes(), null);
      await base.db.insert(s.parametres).values({ cle: 'interrupteur_arret', valeur: 'oui' });
      assert.match((await l.gardes())!, /interrupteur d'arrêt actif/);
    } finally {
      await l.fermer();
    }
  });
});

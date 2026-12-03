// Rejeu à l'aveugle par fil entier, phase de comparaison et rapport (lots R2 et R3, conception du rejeu, 2026-11-23).
// `node --env-file=<fichier> scripts/rapport-rejeu-fil.ts --rejeu-complet --etiquette <x> [--max-fils N] [--budget-usd N] [--sortie <chemin>]`
// Phase 1 (le service, sans rien de l'équipe) : `jobs/ombre-humain.ts --rejeu-complet --etiquette <x>`, répété jusqu'à « aucune cible » ; elle écrit les
// simulations sous la version `…~<x>`. Phase 2 (ce script, APRÈS) : pour chaque fil de l'étiquette, relit Gmail, fait lire chaque réponse de l'équipe par le
// juge aveugle (scripts/juge-concordance.ts evaluer, inchangé), compare étape par étape (core/comparateur-etape.ts), rend le verdict du fil
// (core/verdict-fil.ts), écrit `executions_mesure` et `verdicts_fil` (store/mesure-fil.ts) et sort le rapport des chaînes divergentes (par flux, par cause,
// première étape divergente), en codes, compteurs et empreintes de fil : aucun texte, aucune adresse. Les fils de contrôle (20 %, core/verdict-fil.ts
// dansControle) sont rejugés une seconde fois (fiabilité du juge) et ne sortent qu'en agrégat.
// Gardes, toutes avant de fabriquer un client Gmail ou Claude : jamais sur GitHub ; base sans la marque `rejeu_complet_base_jetable` = `oui` refusée ;
// interrupteur d'arrêt posé ou illisible : rien ; plafond mensuel d'IA atteint, absent ou illisible : rien. Budget de l'exécution en dollars (--budget-usd,
// 25 par défaut, 60 au plus), coût écrit dans `appels_ia` (usage `juge`, comme le juge de l'ombre). Écrit seulement les tables de mesure et `appels_ia`.
import { writeFileSync } from 'node:fs';
import { accessToken, getThread } from '../connectors/gmail.ts';
import { sansNosBrouillons } from '../connectors/gmail-brouillons.ts';
import type { ClassifyOptions } from '../core/classify.ts';
import type { ResultatStructure, UsageClassifieur } from '../core/classifieurs.ts';
import { comparerEtape, comparerParIa, MODELE_COMPARATEUR, VERSION_COMPARATEUR } from '../core/comparateur-etape.ts';
import type { EntreeComparateur, EtapeComparee, ServiceEtape, SortieComparateur } from '../core/comparateur-etape.ts';
import { exigerCleHachage } from '../core/hachage.ts';
import { juger, MODELE_JUGE } from '../core/juge-concordance.ts';
import type { EntreeJuge, ResultatJuge } from '../core/juge-concordance.ts';
import { CODES_MODELE } from '../core/modeles.ts';
import { estPieceOmbre } from '../core/route/pieces.ts';
import { CAUSES_AUTRE, causeDeRegle, causeLevee, leveeDeRegle } from '../core/suite.ts';
import type { IssueLevee } from '../core/suite.ts';
import type { CodeModele } from '../core/modeles.ts';
import { coutUsd } from '../core/prix-claude.ts';
import { dansControle, verdictFil, VERDICTS_FIL } from '../core/verdict-fil.ts';
import type { ResultatFil, VerdictFil } from '../core/verdict-fil.ts';
import { createClient } from '../eval/classify-run.ts';
import { hacherId } from '../eval/extract.ts';
import { REJEU_COMPLET_MARQUE } from '../jobs/ombre-humain.ts';
import { enregistrerAppel, lireCouts } from '../store/appels-ia.ts';
import type { EtatPlafond } from '../store/appels-ia.ts';
import { erreurCourte, lireInterrupteur, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { gravite } from '../store/gravite.ts';
import { cloreExecution, ecrireVerdictFil, extrasSimulations, gabaritAppris, gabaritEcrit, marqueePourRejeu, ouvrirExecution } from '../store/mesure-fil.ts';
import type { ClotureExecution, ExtraSimulation, NouveauVerdictFil, NouvelleExecution } from '../store/mesure-fil.ts';
import type { EtapeMesuree } from '../store/schema-mesure.ts';
import { contenuActif } from '../store/modeles.ts';
import { requeteLignesJuge } from '../store/simulations.ts';
import type { LigneAJuger } from '../store/simulations.ts';
import { evaluer, gabaritsEtVersion, lireVariables } from './juge-concordance.ts';
import type { DepsJuge } from './juge-concordance.ts';
import { RACINE_DEPOT, sortiePermise } from './mesure-ombre.ts';
import { loadTemplates } from '../eval/team-label.ts';
import { join } from 'node:path';

export const MAX_FILS_DEFAUT = 50;
export const MAX_FILS_PLAFOND = 500;
export const BUDGET_DEFAUT_USD = 25;
export const BUDGET_PLAFOND_USD = 60;
const ETIQUETTE = /^[a-z0-9][a-z0-9-]{0,23}$/; // jobs/ombre-humain.ts ETIQUETTE
const REQUETES_PAR_FIL = 40; // 8 rangs au plus, 4 essais par appel du juge, plus une marge
const PLAFOND_PERMIS: readonly EtatPlafond[] = ['ok', 'quatre_vingts'];
export const VARIABLES_REJEU = ['DATABASE_URL', 'ANTHROPIC_API_KEY', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SAV_MAILBOX', 'SAV_CLE_HACHAGE'] as const;

// Cadence des lectures Gmail du jugement (2026-11-24, rejeu ref5) : lus d'affilée, une cinquantaine de fils suffisent à faire refuser les suivants
// (403 rateLimitExceeded), et le juge compte alors l'étape « fil illisible » (241 étapes sur 303). Une lecture toutes les 1,5 s passe (167 sur 167, sondé).
// Les appels sont mis en file : jamais deux lectures à la fois, jamais deux débuts à moins de `ms` d'écart ; un échec ne bloque pas la file.
export const PAUSE_LECTURE_FIL_MS = 1500;
export function cadencer<A, R>(f: (a: A) => Promise<R>, ms: number, attendre: (ms: number) => Promise<void> = (n) => new Promise((r) => setTimeout(r, n)), maintenant: () => number = Date.now): (a: A) => Promise<R> {
  let file: Promise<unknown> = Promise.resolve();
  let dernier = -Infinity;
  return (a) => {
    const suite = file.then(async () => {
      const reste = dernier + ms - maintenant();
      if (reste > 0) await attendre(reste);
      dernier = maintenant();
      return f(a);
    });
    file = suite.catch(() => undefined);
    return suite;
  };
}

export interface OptionsRejeuFil { etiquette: string; maxFils: number; budgetUsd: number; sortie: string | null }

function valeur(argv: string[], nom: string): string | undefined {
  const i = argv.findIndex((a) => a === nom || a.startsWith(`${nom}=`));
  if (i < 0) return undefined;
  return argv[i]!.includes('=') ? argv[i]!.slice(nom.length + 1) : argv[i + 1] ?? '';
}
const borne = (v: string | undefined, min: number, max: number, defaut: number, nom: string): number => {
  if (v === undefined) return defaut;
  if (!/^\d+$/.test(v) || Number(v) < min || Number(v) > max) throw new Error(`rejeu fil : ${nom} hors bornes (${min} à ${max})`);
  return Number(v);
};
export function lireOptionsRejeuFil(argv: string[], env: Record<string, string | undefined>): OptionsRejeuFil {
  if (env.GITHUB_EVENT_NAME !== undefined || env.GITHUB_ACTIONS === 'true') throw new Error('rejeu fil : refusé hors lancement manuel local');
  if (!argv.includes('--rejeu-complet')) throw new Error('rejeu fil : --rejeu-complet exigé');
  const etiquette = valeur(argv, '--etiquette');
  if (etiquette === undefined || !ETIQUETTE.test(etiquette)) throw new Error('rejeu fil : --etiquette requise (a à z, 0 à 9, tiret ; 1 à 24 caractères)');
  const sortie = valeur(argv, '--sortie') ?? null;
  if (sortie !== null && (sortie === '' || !sortiePermise(sortie))) throw new Error('rejeu fil : --sortie hors du dépôt ou sous data/');
  return {
    etiquette, sortie,
    maxFils: borne(valeur(argv, '--max-fils'), 1, MAX_FILS_PLAFOND, MAX_FILS_DEFAUT, '--max-fils'),
    budgetUsd: borne(valeur(argv, '--budget-usd'), 1, BUDGET_PLAFOND_USD, BUDGET_DEFAUT_USD, '--budget-usd'),
  };
}

// --- Phase de comparaison (dépendances injectables) ---

export interface DepsRejeuFil {
  juge: Pick<DepsJuge, 'boite' | 'lireFil' | 'modeles' | 'versionJuge' | 'gabarits'>;
  lignes(): Promise<LigneAJuger[]>;
  juger(entree: EntreeJuge, options?: ClassifyOptions): Promise<ResultatJuge>;
  comparer(entree: EntreeComparateur): Promise<ResultatStructure<SortieComparateur>>;
  extras(ids: readonly number[]): Promise<Map<number, ExtraSimulation>>;
  gabarit(code: string, simulationId: number): Promise<string | null>; // texte écrit pour la simulation s'il existe, sinon texte du modèle
  controle(filId: string): boolean;
  ouvrir(e: NouvelleExecution): Promise<number>;
  ecrireVerdict(v: NouveauVerdictFil): Promise<void>;
  clore(id: number, c: ClotureExecution): Promise<void>;
  journaliserCouts(usage: UsageClassifieur): Promise<void>;
}

export interface FilMesure {
  filId: string;
  flux: string | null;
  echantillon: 'mesure' | 'controle';
  resultat: ResultatFil;
  controle: ResultatFil | null;
  // PIECE-JOINTE-OMBRE-PERSISTANCE : une étape du fil porte la décision d'ombre posée à la place de la garde des pièces (règle marquée, estPieceOmbre).
  photoOmbre?: boolean;
}
export interface BilanRejeuFil {
  etiquette: string;
  executionId: number | null;
  versionOmbre: string | null;
  versionJuge: string;
  fils: FilMesure[];
  comptes: Record<string, number>;
  usage: UsageClassifieur;
  coutUsd: number;
  statut: 'reussi' | 'echec' | 'aucun_fil';
  // SUITE-AUTRE-OMBRE-1203 : étapes des fils de MESURE traités (sous --max-fils et le budget, contrôle exclu) dont la suite `autre` porte sa cause (règle marquée,
  // core/suite.ts causeDeRegle) : `lignes` marquées, `levees` (marque d'issue, leveeDeRegle) et, par issue de la levée (ISSUES_LEVEE), leur nombre. Absent : aucune.
  causesSuiteAutre?: Record<string, { lignes: number; levees: number } & Partial<Record<IssueLevee, number>>>;
}

const USAGE_NUL = (): UsageClassifieur => ({ inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 });
const ajouter = (u: UsageClassifieur, v: UsageClassifieur): void => {
  u.inputTokens += v.inputTokens; u.outputTokens += v.outputTokens; u.cacheCreationTokens += v.cacheCreationTokens; u.cacheReadTokens += v.cacheReadTokens;
};
// Le juge et le comparateur sont le même modèle (Sonnet 5.5) : un seul coût.
const cout = (u: UsageClassifieur): number => coutUsd(MODELE_JUGE, u);
const codeFlux = (f: string | null): string | null => (f !== null && /^[a-z0-9_]{1,60}$/.test(f) ? f : null);

const serviceDe = (l: LigneAJuger, x: ExtraSimulation | undefined): ServiceEtape => ({
  route: l.route, codeMessage: l.codeMessage, actions: l.actions, geste: l.geste, issueBase: l.issueBase,
  faitsMasques: x?.faitsMasques ?? null, exclusionDure: x?.exclusionDure ?? null,
});

const ETAPE_NON_JUGEE = (rang: number): EtapeComparee & { rang: number } => ({
  rang, statut: 'non_joue', cause: 'etape_non_jugee', memeFinalite: null, memesActions: null, resolutionCorrecte: null, actionsService: [], actionsEquipe: [],
  source: 'code', rougeMasque: false, masques: [],
});

// Un jugement complet d'un fil (étapes jugées par le juge, comparées en code, repli si le code ne tranche pas) ; `jugees` est fourni par evaluer au premier
// jugement, rejugé (nouvel appel du juge sur la même entrée) pour le contrôle.
async function etapesDuFil(
  d: DepsRejeuFil, lignes: readonly LigneAJuger[], jugees: Map<number, { ligne: LigneAJuger; juge: ResultatJuge | null; entree: EntreeJuge; codeEquipe: string; gravite: { gravite: string; cause: string } }>,
  extras: Map<number, ExtraSimulation>, usage: UsageClassifieur, comptes: Record<string, number>,
): Promise<(EtapeComparee & { rang: number })[]> {
  const etapes: (EtapeComparee & { rang: number })[] = [];
  for (const l of lignes) {
    const j = jugees.get(l.cible.id);
    if (j === undefined) { etapes.push(ETAPE_NON_JUGEE(l.rang!)); continue; }
    const s = serviceDe(l, extras.get(l.cible.id));
    const sortieJuge = j.juge !== null && j.juge.ok ? j.juge.sortie : null;
    const e = await comparerEtape(s, { juge: sortieJuge, codeEquipe: j.codeEquipe, gravite: j.gravite }, async (provisoire) => {
      comptes.appels_comparateur = (comptes.appels_comparateur ?? 0) + 1;
      let r: ResultatStructure<SortieComparateur>;
      try {
        r = await d.comparer({
          service: { route: s.route, codeMessage: s.codeMessage, actions: provisoire.actionsService, gabarit: s.codeMessage === null ? null : await d.gabarit(s.codeMessage, l.cible.id) },
          reponseEquipe: j.entree.reponseEquipe, demandeCliente: j.entree.demandeCliente,
        });
      } catch {
        comptes.comparateur_en_echec = (comptes.comparateur_en_echec ?? 0) + 1;
        return null;
      }
      ajouter(usage, r.usage);
      if (!r.ok) comptes.comparateur_en_echec = (comptes.comparateur_en_echec ?? 0) + 1;
      return r.ok ? r.sortie : null;
    });
    etapes.push({ ...e, rang: l.rang! });
  }
  return etapes;
}

const versMesuree = (r: ResultatFil, lignes: readonly LigneAJuger[]): EtapeMesuree[] => r.etapes.map((e) => ({
  rang: e.rang, simulation_id: lignes.find((l) => l.rang === e.rang)?.cible.id ?? null, statut: e.statut, cause: e.cause, meme_finalite: e.memeFinalite,
  memes_actions: e.memesActions, resolution_correcte: e.resolutionCorrecte, actions_service: [...e.actionsService], actions_equipe: [...e.actionsEquipe],
  source_verdict: e.source, chaine_divergente: e.chaineDivergente, rouge_masque: e.rougeMasque, masques: [...e.masques],
}));

export async function mesurerFils(d: DepsRejeuFil, o: Pick<OptionsRejeuFil, 'etiquette' | 'maxFils' | 'budgetUsd'>): Promise<BilanRejeuFil> {
  const suffixe = `~${o.etiquette}`;
  const toutes = (await d.lignes()).filter((l) => l.cible.genre === 'simulation' && l.versionOmbre.endsWith(suffixe));
  const versions = [...new Set(toutes.map((l) => l.versionOmbre))];
  const comptes: Record<string, number> = {};
  const usage = USAGE_NUL();
  const bilan: BilanRejeuFil = { etiquette: o.etiquette, executionId: null, versionOmbre: versions[0] ?? null, versionJuge: d.juge.versionJuge, fils: [], comptes, usage, coutUsd: 0, statut: 'aucun_fil' };
  if (toutes.length === 0) return bilan;
  // Une étiquette = une version du service : deux versions mêlées ne mesurent rien (réglages ou routeur changés entre deux tours de la phase 1).
  if (versions.length > 1) throw new Error(`rejeu fil : ${versions.length} versions de l'ombre sous l'étiquette ${o.etiquette}, prendre une étiquette neuve`);
  const parFil = new Map<string, LigneAJuger[]>();
  for (const l of toutes) parFil.set(l.filId, [...(parFil.get(l.filId) ?? []), l]);
  const extras = await d.extras(toutes.map((l) => l.cible.id));
  const executionId = await d.ouvrir({ mode: 'rejeu', etiquette: o.etiquette, versionOmbre: versions[0]!, versionJuge: d.juge.versionJuge, versionComparateur: VERSION_COMPARATEUR });
  bilan.executionId = executionId;
  comptes.fils_etiquette = parFil.size;
  let statut: 'reussi' | 'echec' = 'reussi';
  let n = 0;
  try {
    for (const [filId, brutes] of parFil) {
      if (n >= o.maxFils) { comptes.fils_hors_max = (comptes.fils_hors_max ?? 0) + 1; continue; }
      if (cout(usage) >= o.budgetUsd) { comptes.fils_hors_budget = (comptes.fils_hors_budget ?? 0) + 1; continue; }
      n += 1;
      const triees = [...brutes].sort((a, b) => a.rang! - b.rang!);
      // Dernière étape ouverte (la cliente a écrit après la dernière réponse de l'équipe) : rien à comparer, retirée et comptée.
      const lignes = triees.length > 0 && triees.at(-1)!.reponseEquipeGmailId === null ? triees.slice(0, -1) : triees;
      if (lignes.length !== triees.length) comptes.etapes_ouvertes_retirees = (comptes.etapes_ouvertes_retirees ?? 0) + 1;
      const usageFil = USAGE_NUL();
      // Juge aveugle (evaluer, inchangé) : chaque entrée qu'il lit est notée dans l'ordre de ses appels ; evaluer range une ligne jugée par appel.
      const entrees: EntreeJuge[] = [];
      const resultats: ResultatJuge[] = [];
      const b = await evaluer({
        ...d.juge, lignes: async () => lignes,
        juger: async (entree, options) => { entrees.push(entree); const r = await d.juger(entree, options); resultats.push(r); return r; },
      }, { max: REQUETES_PAR_FIL });
      ajouter(usageFil, b.usage);
      if (b.fatale) {
        comptes.arret_erreur_fatale = 1;
        statut = 'echec';
        ajouter(usage, usageFil);
        await d.journaliserCouts(usageFil).catch(() => undefined);
        break;
      }
      if (entrees.length !== b.jugees.length) throw new Error('rejeu fil : appels du juge et lignes jugées désaccordés');
      for (const [cle, k] of Object.entries(b.exclues)) if (k > 0) comptes[`etapes_exclues_${cle}`] = (comptes[`etapes_exclues_${cle}`] ?? 0) + k;
      const jugees = new Map(b.jugees.map((x, i) => [x.ligne.cible.id, { ligne: x.ligne, juge: resultats[i]!, entree: entrees[i]!, codeEquipe: x.codeEquipe, gravite: x.gravite }]));
      const resultat = verdictFil(await etapesDuFil(d, lignes, jugees, extras, usageFil, comptes));
      // Contrôle : second jugement indépendant de chaque étape (même entrée, nouvel appel), même comparaison ; seul l'accord des verdicts est gardé.
      let controle: ResultatFil | null = null;
      const echantillon = d.controle(filId) ? 'controle' : 'mesure';
      if (echantillon === 'controle') {
        const rejugees = new Map<number, typeof jugees extends Map<number, infer V> ? V : never>();
        for (const [id, j] of jugees) {
          const r = await d.juger(j.entree, { maxAttempts: 4 });
          ajouter(usageFil, r.usage);
          rejugees.set(id, { ...j, juge: r, gravite: gravite(j.ligne, r.ok ? r.sortie : null, j.codeEquipe) });
        }
        controle = verdictFil(await etapesDuFil(d, lignes, rejugees, extras, usageFil, comptes));
      }
      ajouter(usage, usageFil);
      await d.journaliserCouts(usageFil).catch(() => { comptes.couts_non_journalises = (comptes.couts_non_journalises ?? 0) + 1; });
      const flux = codeFlux(lignes[0]?.flux ?? triees[0]?.flux ?? null);
      await d.ecrireVerdict({
        executionId, filId, echantillon, etapes: versMesuree(resultat, lignes), etapeRupture: resultat.etapeRupture, causeRupture: resultat.cause, verdict: resultat.verdict,
        verdictControle: controle?.verdict ?? null,
        accordControle: controle === null ? null : controle.verdict === resultat.verdict && controle.etapeRupture === resultat.etapeRupture,
        flux, coutUsd: cout(usageFil),
      });
      bilan.fils.push({ filId, flux, echantillon, resultat, controle, photoOmbre: triees.some((l) => estPieceOmbre(l.regle)) });
      if (echantillon === 'mesure') for (const l of lignes) {
        const c = causeDeRegle(l.regle);
        if (c === null) continue;
        const k = (bilan.causesSuiteAutre ??= {})[c] ??= { lignes: 0, levees: 0 };
        k.lignes += 1;
        const issue = leveeDeRegle(l.regle);
        if (issue !== null) { k.levees += 1; k[issue] = (k[issue] ?? 0) + 1; }
      }
    }
  } catch (e) {
    statut = 'echec';
    comptes.erreur = 1;
    bilan.coutUsd = cout(usage);
    await d.clore(executionId, { statut, coutUsd: bilan.coutUsd, comptes }).catch(() => undefined);
    bilan.statut = statut;
    throw e;
  }
  bilan.coutUsd = cout(usage);
  bilan.statut = statut;
  await d.clore(executionId, { statut, coutUsd: bilan.coutUsd, comptes });
  return bilan;
}

// --- Rapport : codes, compteurs et empreintes de fil seulement ---

const code = (v: string | null | undefined): string => (v == null ? '' : v.replace(/[^A-Za-z0-9_.:+~-]/g, '?').slice(0, 100));
const compter = <T>(xs: readonly T[], cle: (x: T) => string): [string, number][] => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(cle(x), (m.get(cle(x)) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};
const pourcent = (a: number, b: number): string => (b === 0 ? 'non estimable' : `${a} sur ${b} (${((100 * a) / b).toFixed(1)} %)`);

export const LIMITE_CHAINE = 'Limite : à l\'étape k, le message de la cliente répond à la vraie réponse de l\'équipe, pas à celle du service ; après la première étape '
  + 'divergente, les étapes suivantes sont une chaîne divergente, indicative, jamais comptée dans le verdict.';

export function rapportRejeuFil(b: BilanRejeuFil): string {
  const mesure = b.fils.filter((f) => f.echantillon === 'mesure');
  const ctrl = b.fils.filter((f) => f.echantillon === 'controle');
  const l: string[] = [`# Rejeu par fil entier, étiquette ${code(b.etiquette)}`, ''];
  l.push(`- exécution : ${b.executionId ?? 'aucune'} ; statut : ${b.statut}`, `- version de l'ombre : ${code(b.versionOmbre)}`, `- version du juge : ${code(b.versionJuge)}`,
    `- version du comparateur : ${VERSION_COMPARATEUR}`, '');
  l.push('## Population', '', `- fils sous l'étiquette : ${b.comptes.fils_etiquette ?? 0}`, `- fils jugés : ${b.fils.length} (mesure ${mesure.length}, contrôle ${ctrl.length})`);
  for (const [k, n] of Object.entries(b.comptes).sort()) if (k !== 'fils_etiquette') l.push(`- ${code(k)} : ${n}`);
  l.push('', '## Verdicts des fils de mesure', '');
  for (const v of VERDICTS_FIL) l.push(`- ${v} : ${mesure.filter((f) => f.resultat.verdict === v).length}`);
  // PIECE-JOINTE-OMBRE-PERSISTANCE : fils dont une étape est la décision d'ombre posée à la place de la garde des pièces (image jointe, rejeu complet) ; verdicts de
  // ces fils de mesure seulement (le contrôle n'entre qu'en nombre). Comptes seulement : aucun fil, aucun texte.
  const photo = mesure.filter((f) => f.photoOmbre === true);
  l.push('', '## Photo ignorée en ombre (image jointe, garde des pièces non levée)', '', `- fils : ${photo.length} (mesure), ${ctrl.filter((f) => f.photoOmbre === true).length} (contrôle, hors verdicts)`,
    ...VERDICTS_FIL.map((v) => `- ${v} : ${photo.filter((f) => f.resultat.verdict === v).length}`));
  // SUITE-AUTRE-OMBRE-1203 : causes du type `autre` des suites (étapes des fils de mesure traités, contrôle exclu), levées en ombre ou restées à l'équipe. Codes seulement.
  // « Modèle (routeur) » : la sortie du routeur porte un modèle ; base, voie C, accusé seul et recours : ce qui a répondu à l'exception du routeur, à part ;
  // aucune action et route sans modèle ne répondent pas. Une cause non levable n'a jamais de levée.
  const causes = b.causesSuiteAutre ?? {};
  const COLONNES: [IssueLevee, string][] = [['modele', 'Modèle (routeur)'], ['base', 'Base'], ['voie_c', 'Voie C'], ['accuse', 'Accusé seul'], ['recours', 'Recours'],
    ['sans_action', 'Aucune action'], ['sans_modele', 'Sans modèle'], ['equipe', 'Équipe']];
  l.push('', '## Suites `autre` par cause (étapes des fils de mesure)', '',
    `| Cause | Levable | Étapes | Levées | ${COLONNES.map(([, t]) => t).join(' | ')} |`, `| --- | --- | --- | --- | ${COLONNES.map(() => '---').join(' | ')} |`,
    ...CAUSES_AUTRE.filter((c) => causes[c] !== undefined).map((c) => {
      const k = causes[c]!;
      return `| ${c} | ${causeLevee(c) ? 'oui' : 'non'} | ${k.lignes} | ${k.levees} | ${COLONNES.map(([i]) => k[i] ?? 0).join(' | ')} |`;
    }));
  if (Object.keys(causes).length === 0) l.push(`| aucune |${' |'.repeat(3 + COLONNES.length)}`);
  l.push('', '## Par flux', '', '| Flux | ' + VERDICTS_FIL.join(' | ') + ' |', '| --- | ' + VERDICTS_FIL.map(() => '---').join(' | ') + ' |');
  for (const flux of [...new Set(mesure.map((f) => f.flux ?? 'sans_flux'))].sort()) {
    const du = mesure.filter((f) => (f.flux ?? 'sans_flux') === flux);
    l.push(`| ${code(flux)} | ${VERDICTS_FIL.map((v) => du.filter((f) => f.resultat.verdict === v).length).join(' | ')} |`);
  }
  const divergents = mesure.filter((f) => f.resultat.verdict !== 'vert' && f.resultat.etapeRupture !== null);
  l.push('', '## Par cause de rupture', '', ...compter(divergents, (f) => `${f.resultat.verdict} / ${f.resultat.cause ?? 'aucune'}`).map(([k, n]) => `- ${k} : ${n}`));
  if (divergents.length === 0) l.push('- aucune');
  l.push('', '## Première étape divergente', '', ...compter(divergents, (f) => `étape ${f.resultat.etapeRupture}`).map(([k, n]) => `- ${k} : ${n}`));
  if (divergents.length === 0) l.push('- aucune');
  const masquees = mesure.flatMap((f) => f.resultat.etapes.filter((e) => e.rougeMasque));
  l.push('', '## Rouges rendus non mesurables par un fait masqué à la date', '', `- étapes : ${masquees.length}`,
    ...compter(masquees.flatMap((e) => (e.masques.length === 0 ? ['non_releves'] : e.masques)), (m) => m).map(([k, n]) => `  - ${code(k)} : ${n}`));
  l.push('', '## Chaînes divergentes (fils de mesure)', '', '| Fil (empreinte) | Flux | Étapes | Rupture | Verdict | Cause | Chaîne |', '| --- | --- | --- | --- | --- | --- | --- |');
  for (const f of divergents) {
    l.push(`| ${hacherId(f.filId)} | ${code(f.flux) || 'sans_flux'} | ${f.resultat.etapes.length} | ${f.resultat.etapeRupture} | ${f.resultat.verdict} | ${code(f.resultat.cause)} | `
      + `${f.resultat.etapes.map((e) => `${e.statut}${e.chaineDivergente ? '*' : ''}`).join(' > ')} |`);
  }
  if (divergents.length === 0) l.push('| aucune | | | | | | |');
  l.push('', '\\* étape après la rupture (chaîne divergente, indicative).', '', LIMITE_CHAINE);
  const accords = ctrl.filter((f) => f.controle !== null && f.controle.verdict === f.resultat.verdict && f.controle.etapeRupture === f.resultat.etapeRupture).length;
  l.push('', '## Échantillon de contrôle (agrégat seulement, jamais pour corriger)', '', `- fils de contrôle : ${ctrl.length}`,
    `- fiabilité du juge (même verdict et même rupture au second jugement) : ${pourcent(accords, ctrl.length)}`,
    ...VERDICTS_FIL.map((v) => `- ${v} : ${ctrl.filter((f) => f.resultat.verdict === v).length}`));
  const u = b.usage;
  l.push('', '## Coût (juge et comparateur, ' + MODELE_COMPARATEUR + ')', '', `- jetons : entrée ${u.inputTokens}, écriture de cache ${u.cacheCreationTokens}, lecture de cache ${u.cacheReadTokens}, sortie ${u.outputTokens}`,
    `- coût : ${b.coutUsd.toFixed(4)} $`);
  return `${l.join('\n')}\n`;
}

export function compteursRejeu(b: BilanRejeuFil): string {
  const m = b.fils.filter((f) => f.echantillon === 'mesure');
  const par = (v: VerdictFil): number => m.filter((f) => f.resultat.verdict === v).length;
  return `statut=${b.statut} execution=${b.executionId ?? 0} fils=${b.fils.length} mesure=${m.length} controle=${b.fils.length - m.length} `
    + `${VERDICTS_FIL.map((v) => `${v}=${par(v)}`).join(' ')} cout_usd=${b.coutUsd.toFixed(4)}`;
}

// --- Lancement ---

export interface Lancement {
  // Gardes lues sur la base, avant toute fabrique de client externe : null si tout est permis, sinon la raison (rien n'est fait).
  gardes(): Promise<string | null>;
  deps(): Promise<DepsRejeuFil>;
  fermer(): Promise<void>;
}
export interface SortiesRejeu { ecrire(chemin: string, texte: string): void; journal(ligne: string): void }

export async function lancerRejeuFil(argv: string[], env: Record<string, string | undefined>, sorties: SortiesRejeu,
  fabrique: (v: Record<(typeof VARIABLES_REJEU)[number], string>) => Lancement): Promise<number> {
  const o = lireOptionsRejeuFil(argv, env);
  const manquantes = VARIABLES_REJEU.filter((k) => !env[k]?.trim() || env[k]!.trim().startsWith('REMPLACER_'));
  if (manquantes.length > 0) throw new Error(`variables manquantes : ${manquantes.join(', ')}`);
  exigerCleHachage();
  const v = Object.fromEntries(VARIABLES_REJEU.map((k) => [k, env[k]!.trim()])) as Record<(typeof VARIABLES_REJEU)[number], string>;
  const l = fabrique(v);
  try {
    const refus = await l.gardes();
    if (refus !== null) { sorties.journal(`Rejeu par fil : ${refus}, rien n'est fait.`); return 1; }
    const b = await mesurerFils(await l.deps(), o);
    const rapport = rapportRejeuFil(b);
    if (o.sortie !== null) sorties.ecrire(o.sortie, rapport); else sorties.journal(rapport);
    sorties.journal(compteursRejeu(b));
    return b.statut === 'echec' ? 1 : 0;
  } finally {
    await l.fermer();
  }
}

// Gardes du rejeu lues sur la base, avant toute fabrique de client externe (partagées avec la phase 3, scripts/correction-rejeu.ts) : null si tout est
// permis, sinon la raison.
export async function gardesRejeu(db: Db): Promise<string | null> {
  if (!(await marqueePourRejeu(db, REJEU_COMPLET_MARQUE).catch(() => false))) return `marque ${REJEU_COMPLET_MARQUE} absente (base de production ou non marquée)`;
  if (await lireInterrupteur(db).catch(() => true)) return 'interrupteur d\'arrêt actif ou illisible';
  const etat = await lireCouts(db, new Date()).then((c) => c.etat, () => null);
  if (etat === null || !PLAFOND_PERMIS.includes(etat)) return `plafond mensuel d'IA ${etat ?? 'illisible'}`;
  return null;
}

export function lancementReel(v: Record<(typeof VARIABLES_REJEU)[number], string>): Lancement {
  const base = ouvrir(v.DATABASE_URL);
  const { db } = base;
  return {
    fermer: () => base.fermer(),
    gardes: () => gardesRejeu(db),
    async deps() {
      const { gabarits, versionJuge } = await gabaritsEtVersion((c) => contenuActif(db, c));
      const juge = lireVariables(v);
      const gmail = await accessToken(juge.GOOGLE_REFRESH_TOKEN, juge.GOOGLE_CLIENT_ID, juge.GOOGLE_CLIENT_SECRET);
      const claude = createClient(juge.ANTHROPIC_API_KEY);
      const lireFil = cadencer((id: string) => getThread(gmail, id).then(sansNosBrouillons), PAUSE_LECTURE_FIL_MS);
      return {
        juge: { boite: juge.SAV_MAILBOX, lireFil, modeles: loadTemplates(join(RACINE_DEPOT, 'templates')), versionJuge, gabarits },
        lignes: () => requeteLignesJuge(db, versionJuge),
        juger: (entree, options) => juger(claude, entree, options),
        comparer: (entree) => comparerParIa(claude, entree),
        extras: (ids) => extrasSimulations(db, ids),
        async gabarit(c, simulationId) {
          if (/^A[0-9]{1,6}$/.test(c)) return (await gabaritEcrit(db, simulationId, Number(c.slice(1)))) ?? gabaritAppris(db, Number(c.slice(1)));
          return (CODES_MODELE as readonly string[]).includes(c) ? contenuActif(db, c as CodeModele).catch(() => null) : null;
        },
        controle: (filId) => dansControle(filId),
        ouvrir: (e) => ouvrirExecution(db, e),
        ecrireVerdict: (x) => ecrireVerdictFil(db, x),
        clore: (id, c) => cloreExecution(db, id, c),
        journaliserCouts: async (usage) => { await enregistrerAppel(db, { usage: 'juge', modele: MODELE_JUGE, jetons: usage }); },
      };
    },
  };
}

if (import.meta.main) {
  lancerRejeuFil(process.argv.slice(2), process.env, { ecrire: (c, t) => writeFileSync(c, t), journal: (x) => console.log(x) }, lancementReel).then(
    (rc) => { process.exitCode = rc; },
    (e: unknown) => {
      const notre = e instanceof Error && /^(variables manquantes : |rejeu fil : |SAV_CLE_HACHAGE )/.test(e.message);
      console.error(`Erreur : ${notre ? (e as Error).message : erreurCourte(e)}`);
      process.exitCode = 1;
    },
  );
}

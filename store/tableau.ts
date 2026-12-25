// Lectures de l'application, phase 5 (docs/application.md §2) : tableau de bord, passages, file des e-mails, exceptions, alertes.
// Base seule, aucun appel externe, aucune écriture, aucun texte client : identifiants, codes, comptes, dates. L'application appelle ces
// fonctions sans réécrire leurs règles ; celles du moteur viennent de store/db.ts et store/dossiers.ts (rejeu, flux d'une décision,
// réglages, inactivité d'un dossier), jamais recopiées.
//
// « En exception » : la route du jour (`route_aujourdhui`) vaut `exception`, c'est-à-dire ce qui arrive aujourd'hui dans la file de
// l'équipe. Elle comprend les exceptions du routeur (route `exception`), celles écrites par jobs/actions.ts (même route), et les
// décisions bloquées aujourd'hui (T2 : route `flux_1_C`, route du jour `exception` ; « merci » tant que CLOS_ACTIF vaut false).
// Le récapitulatif (jobs/recapitulatif.ts) compte, lui, la route seule : l'écart est voulu, il est suivi (docs/application.md §7).
import { and, desc, eq, gt, gte, inArray, isNull, lt, ne, not, like, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { instantParis, partiesParis } from '../core/route/calendrier.ts';
import { MOTIFS_DU_GRAPHE, REGLES_DU_GRAPHE } from '../core/route/graphe.ts';
import { ROUTES } from '../core/route/types.ts';
import type { CodeMessage, Route } from '../core/route/types.ts';
import {
  FLUX, FLUX_DU_CODE, SUFFIXE_VERSION_REJEU, etatsDisjoncteurDeLignes, fluxDeDecision, interrupteurDeValeur, lireModeCron, lirePlafondEnvois,
  modesFluxDeLignes, reglagesDeLignes, requeteEtatsDisjoncteur, requeteModesFlux, requeteReglagesAvantEcriture,
} from './db.ts';
import type { Db, EtatDisjoncteur } from './db.ts';
import { estClos } from './dossiers.ts';
import { STATUTS_SANS_SUITE } from './exception-suite.ts';
import { CATEGORIES, CATEGORIE_EXCLUSION, EXCLUSIONS, FAMILLE_INTENTION, MOTIFS_EQUIPE, MOTIF_PIECE_NON_DEMANDEE } from './categories.ts';
import { INTENTIONS } from '../core/route/types.ts';
import type { Exclusion, Intention } from '../core/route/types.ts';
import { alertes, decisions, dossiers, ecartes, envois, passages } from './schema.ts';
import type { ModePassage, StatutEnvoi, StatutPassage, TypeAlerte } from './schema.ts';

type Lecture = Pick<Db, 'select'>;

const JOUR_MS = 86_400_000;
export const PAR_PAGE = 50;

// --- Périodes ---

// Jour de Paris de l'instant : [minuit, minuit suivant). Même calcul que jourDeParis (jobs/recapitulatif.ts), qui ne s'importe pas ici :
// ce module importe jobs/actions.ts, le seul qui écrit dehors.
export function jourDeParis(instant: Date): { debut: Date; fin: Date } {
  const p = partiesParis(instant);
  const suivant = new Date(Date.UTC(p.annee, p.mois - 1, p.jour + 1));
  return {
    debut: instantParis(p.annee, p.mois, p.jour, 0, 0),
    fin: instantParis(suivant.getUTCFullYear(), suivant.getUTCMonth() + 1, suivant.getUTCDate(), 0, 0),
  };
}

export const PERIODES = ['jour', '7j', '30j', 'tout'] as const;
export type Periode = (typeof PERIODES)[number];

// Début de la période (null : depuis toujours). « 7j » : les 7 derniers jours glissants, comme la carte du tableau de bord.
export function debutDePeriode(periode: Periode, maintenant: Date): Date | null {
  if (periode === 'jour') return jourDeParis(maintenant).debut;
  if (periode === '7j') return new Date(maintenant.getTime() - 7 * JOUR_MS);
  if (periode === '30j') return new Date(maintenant.getTime() - 30 * JOUR_MS);
  return null;
}

// --- Rejeu : jamais un cas ni un passage du service ---

// Version d'une décision de rejeu : suffixe SUFFIXE_VERSION_REJEU (store/db.ts) ; `%` et `_` du suffixe échappés pour LIKE.
export const MOTIF_VERSION_REJEU = `%${SUFFIXE_VERSION_REJEU.replace(/[\\%_]/g, '\\$&')}`;
const decisionHorsRejeu = not(like(decisions.versionRouteur, MOTIF_VERSION_REJEU));
// Un passage de rejeu porte le compte `rejeu` (jobs/passage.ts) : même filtre que requetePassagesDepuis (store/db.ts).
const passageHorsRejeu = sql`${passages.comptes}->>'rejeu' is null`;
// Un passage `manuels` (lancé par l'application) porte `manuels_seulement` dès son ouverture : il ne décide aucun fil, la synthèse ne le compte pas.
// Lot L7a : un passage `fil` (relance d'un seul fil) porte `fil_seulement` : il n'est pas non plus le « Dernier passage » du service.
// Lot L9 : un passage `campagne` (cibles d'une campagne `relance`) porte `campagne_seulement` : même exclusion.
export const passageDuService = sql`${passages.comptes}->>'manuels_seulement' is null and ${passages.comptes}->>'fil_seulement' is null and ${passages.comptes}->>'campagne_seulement' is null`;

// --- Passages ---

export interface PassageLu {
  id: number;
  debut: Date;
  fin: Date | null;
  statut: StatutPassage;
  mode: ModePassage;
  planifie: boolean;
  comptes: Record<string, number> | null;
  erreur: string | null;
}

const colonnesPassage = {
  id: passages.id, debut: passages.debut, fin: passages.fin, statut: passages.statut, mode: passages.mode, planifie: passages.planifie,
  comptes: passages.comptes, erreur: passages.erreur,
};

// Passages hors rejeu, les plus récents d'abord, par page : `avant` est l'id du dernier passage de la page précédente (clé primaire).
// `duServiceSeulement` : sans les passages manuels (carte « Dernier passage » de la synthèse).
export function requetePassages(db: Lecture, avant: number | null, limite: number, duServiceSeulement = false) {
  return db.select(colonnesPassage).from(passages)
    .where(and(passageHorsRejeu, duServiceSeulement ? passageDuService : undefined, avant === null ? undefined : lt(passages.id, avant))).orderBy(desc(passages.id)).limit(limite);
}

// Passages démarrés dans [debut, fin), hors rejeu.
export function requetePassagesEntre(db: Lecture, debut: Date, fin: Date, duServiceSeulement = false) {
  return db.select(colonnesPassage).from(passages)
    .where(and(passageHorsRejeu, duServiceSeulement ? passageDuService : undefined, gte(passages.debut, debut), lt(passages.debut, fin))).orderBy(desc(passages.id));
}

// Un passage par son id, rejeu compris (la page le signale : ses comptes portent `rejeu`).
export async function passage(db: Lecture, id: number): Promise<PassageLu | null> {
  return (await db.select(colonnesPassage).from(passages).where(eq(passages.id, id)))[0] ?? null;
}

// --- Décisions : file des e-mails, exceptions, décisions d'un passage ---

// Prédicat SQL du flux d'une décision, dérivé de fluxDeDecision (store/db.ts) sur toutes les routes et tous les codes : une route dont
// le flux est celui-là, ou une route sans flux propre (modele_brow_x) avec un code de ce flux. Aucune liste écrite à la main.
export const CODES_MESSAGE = Object.keys(FLUX_DU_CODE) as CodeMessage[];
export function partiesDuFlux(flux: string): { routes: Route[]; parCode: { route: Route; codes: CodeMessage[] }[] } {
  const routes = ROUTES.filter((r) => CODES_MESSAGE.every((c) => fluxDeDecision({ route: r, codeMessage: c }) === flux) && fluxDeDecision({ route: r }) === flux);
  const parCode = ROUTES.filter((r) => !routes.includes(r))
    .map((r) => ({ route: r, codes: CODES_MESSAGE.filter((c) => fluxDeDecision({ route: r, codeMessage: c }) === flux) }))
    .filter((x) => x.codes.length > 0);
  return { routes, parCode };
}

export function conditionFlux(flux: string): SQL {
  if (!FLUX.includes(flux)) throw new Error('flux inconnu');
  const { routes, parCode } = partiesDuFlux(flux);
  return or(
    routes.length > 0 ? inArray(decisions.route, routes) : undefined,
    ...parCode.map((x) => and(eq(decisions.route, x.route), inArray(decisions.codeMessage, x.codes))),
  ) ?? sql`false`;
}

export const enException = eq(decisions.routeAujourdhui, 'exception');

export interface FiltresFile {
  depuis: Date | null;
  flux: string | null; // clé de FLUX
  route: Route | null;
  exception: boolean; // route du jour = exception
  urgente: boolean;
  motif?: string | null; // un motif du graphe du routeur (MOTIFS_DU_GRAPHE) : nœud du canvas
  regle?: string | null; // une règle du graphe (REGLES_DU_GRAPHE)
  routeur?: boolean; // décisions du routeur seulement, sans les exceptions de l'exécuteur des envois (canvas)
  // Lot L16, listes fermées : catégorie (store/categories.ts, CATEGORIES ; `ecartes` n'est pas une décision et se lit par requeteEcartes),
  // intention (A ou B), exclusion du routeur (motif `exclusion_<x>`), client connu / nouveau (aucune commande) / inconnu (non lu).
  categorie?: string | null;
  intention?: Intention | null;
  exclusion?: Exclusion | null;
  client?: Client | null;
}

// Exceptions écrites par l'exécuteur des envois (jobs/actions.ts, decisionException) : leur clé `envoi:…`, `ticket:…`, `decision:…`, `manuel:…` (lot L6)
// ou `attente:…` (réponse d'attente partie, lot 5 du 2026-11-16 : jamais une décision du routeur, ni lue ni comptée comme telle),
// ou `geste:<id>:<motif>` (exécuteur des gestes de H12 b, jobs/actions.ts traiterGestes)
// tient lieu de message Gmail (un id Gmail est hexadécimal). Certaines ont la clé de sortie d'une décision du routeur (même route,
// motif et règle) : seul ce préfixe les distingue, sans migration. Constantes, jamais une valeur reçue : texte SQL littéral.
export const PREFIXES_EXECUTEUR = ['envoi', 'ticket', 'decision', 'manuel', 'attente', 'geste', 'campagne'] as const; // campagne : réclamation d'une campagne `message` (store/campagnes-reclamations.ts)
export const decisionDeLExecuteur = sql<boolean>`${decisions.messageGmail} ~ ${sql.raw(`'^(${PREFIXES_EXECUTEUR.join('|')}):'`)}`;

// --- Catégorie d'une décision (lot L16), en SQL : la définition de store/categories.ts (categorieDe), même ordre, mêmes tables ---
// Littéraux : constantes des tables fermées (motifs, intentions, flux), jamais une valeur reçue ; vérifiés avant d'être écrits.
const litteral = (v: string): string => {
  if (!/^[a-z0-9_]+$/i.test(v)) throw new Error('littéral refusé');
  return `'${v}'`;
};
const listeSql = (vs: readonly string[]) => sql.raw(vs.map(litteral).join(', '));
const FAMILLES = [...new Set(Object.values(FAMILLE_INTENTION))];
const familleSql = (colonne: typeof decisions.intentionA | typeof decisions.intentionB) => sql`(case ${sql.join(FAMILLES.map((f) =>
  sql`when ${colonne} in (${listeSql(INTENTIONS.filter((i: Intention) => FAMILLE_INTENTION[i] === f))}) then ${sql.raw(litteral(f))}`), sql` `)} end)`;
const famA = familleSql(decisions.intentionA);
const famB = familleSql(decisions.intentionB);
const familleRetenueSql = sql`(case when ${decisions.motif} in (${listeSql([MOTIF_PIECE_NON_DEMANDEE])}) then null when ${famA} is null then ${famB} when ${famB} is null or ${famA} = ${famB} then ${famA} end)`;
const motifsExclusion = (c: 'spam' | 'automatique') => EXCLUSIONS.filter((e: Exclusion) => CATEGORIE_EXCLUSION[e] === c).map((e) => `exclusion_${e}`);
// Prédicat du flux en littéraux (mêmes parties que conditionFlux, partiesDuFlux) : la colonne de catégorie n'ajoute aucun paramètre à la requête.
const fluxLitteral = (flux: string): SQL => {
  const { routes, parCode } = partiesDuFlux(flux);
  return or(
    routes.length > 0 ? sql`${decisions.route} in (${listeSql(routes)})` : undefined,
    ...parCode.map((x) => sql`(${decisions.route} = ${sql.raw(litteral(x.route))} and ${decisions.codeMessage} in (${listeSql(x.codes)}))`),
  ) ?? sql`false`;
};
const etatDuFilSql = sql`(select "fils"."etat" from "fils" where "fils"."id" = "decisions"."fil_id")`;
export const categorieEnBase = sql<string>`(case
  when ${decisions.motif} in (${listeSql(motifsExclusion('spam'))}) then 'spam'
  when ${decisions.motif} in (${listeSql(motifsExclusion('automatique'))}) then 'automatique'
  when ${etatDuFilSql} = 'HUMAIN' or ${decisions.motif} in (${listeSql(MOTIFS_EQUIPE)}) then 'pris_equipe'
  when ${decisions.urgente} then 'urgente'
  when ${familleRetenueSql} = 'prospect' then 'prospect'
  when ${familleRetenueSql} = 'sans_demande' then 'sans_demande'
  when ${decisions.routeAujourdhui} = 'exception' then 'exception'
  ${sql.join(FLUX.map((f) => sql`when ${fluxLitteral(f)} then ${sql.raw(litteral(`sav_${f}`))}`), sql` `)}
  else 'sav_autre' end)`;

export const CLIENTS = ['connu', 'nouveau', 'inconnu'] as const;
export type Client = (typeof CLIENTS)[number];
const conditionClient = (c: Client): SQL =>
  c === 'connu' ? sql`${decisions.clientConnu} is true` : c === 'nouveau' ? sql`${decisions.clientConnu} is false` : sql`${decisions.clientConnu} is null`;

export const SANS_FILTRE: FiltresFile = { depuis: null, flux: null, route: null, exception: false, urgente: false, motif: null, regle: null, routeur: false };

export interface LigneFile {
  id: number;
  passageId: number;
  decideLe: Date;
  filId: string;
  intentionA: string | null;
  intentionB: string | null;
  route: Route;
  routeAujourdhui: Route;
  motif: string;
  regle: string;
  urgente: boolean;
  codeMessage: CodeMessage | null;
  modele: string | null;
  dossierId: number | null;
  envoi: StatutEnvoi | null; // statut du dernier envoi de la décision, s'il existe
  categorie: string; // lot L16 : catégorie de vue (categorieEnBase)
  clientConnu: boolean | null; // lot L16 : null = non lu
}

// Dernier envoi de la décision, en sous-requête : une décision n'a qu'une ligne de file même si elle a plusieurs envois. Noms qualifiés
// écrits en clair : dans une liste de colonnes, drizzle rend ${'${'}colonne} sans sa table, et "id" désignerait alors celui de l'envoi.
const dernierEnvoi = sql<StatutEnvoi | null>`(select "envois"."statut" from "envois" where "envois"."decision_id" = "decisions"."id" order by "envois"."id" desc limit 1)`;

const colonnesFile = {
  id: decisions.id, passageId: decisions.passageId, decideLe: decisions.decideLe, filId: decisions.filId, intentionA: decisions.intentionA,
  intentionB: decisions.intentionB, route: decisions.route, routeAujourdhui: decisions.routeAujourdhui, motif: decisions.motif, regle: decisions.regle,
  urgente: decisions.urgente, codeMessage: decisions.codeMessage, modele: decisions.modele, dossierId: decisions.dossierId, envoi: dernierEnvoi,
  categorie: categorieEnBase, clientConnu: decisions.clientConnu,
};

// Motif et règle : listes fermées du graphe, comme le flux ; une autre valeur est refusée, jamais passée à la requête.
export function conditionsFile(f: FiltresFile): SQL | undefined {
  if (f.motif != null && !MOTIFS_DU_GRAPHE.includes(f.motif)) throw new Error('motif inconnu');
  if (f.regle != null && !REGLES_DU_GRAPHE.includes(f.regle)) throw new Error('règle inconnue');
  if (f.categorie != null && !(CATEGORIES as readonly string[]).includes(f.categorie)) throw new Error('catégorie inconnue');
  if (f.intention != null && !(INTENTIONS as readonly string[]).includes(f.intention)) throw new Error('intention inconnue');
  if (f.exclusion != null && !EXCLUSIONS.includes(f.exclusion)) throw new Error('exclusion inconnue');
  if (f.client != null && !CLIENTS.includes(f.client)) throw new Error('client inconnu');
  return and(
    decisionHorsRejeu,
    f.depuis === null ? undefined : gte(decisions.decideLe, f.depuis),
    f.flux === null ? undefined : conditionFlux(f.flux),
    f.route === null ? undefined : eq(decisions.route, f.route),
    f.exception ? enException : undefined,
    f.urgente ? eq(decisions.urgente, true) : undefined,
    f.motif == null ? undefined : eq(decisions.motif, f.motif),
    f.regle == null ? undefined : eq(decisions.regle, f.regle),
    f.routeur === true ? not(decisionDeLExecuteur) : undefined,
    f.categorie == null ? undefined : sql`${categorieEnBase} = ${f.categorie}`,
    f.intention == null ? undefined : and(ne(decisions.motif, MOTIF_PIECE_NON_DEMANDEE), or(eq(decisions.intentionA, f.intention), eq(decisions.intentionB, f.intention))),
    f.exclusion == null ? undefined : eq(decisions.motif, `exclusion_${f.exclusion}`),
    f.client == null ? undefined : conditionClient(f.client),
  );
}

// Compteurs par catégorie (lot L16) : mêmes filtres que la file, sauf la catégorie elle-même (les puces en tête de la File).
export function requeteComptesCategories(db: Lecture, f: FiltresFile) {
  return db.select({ categorie: categorieEnBase, n: sql<number>`count(*)`.mapWith(Number) }).from(decisions)
    .where(conditionsFile({ ...f, categorie: null })).groupBy(sql`1`); // par position : les paramètres du CASE ne se comparent pas d'une clause à l'autre
}

// --- E-mails écartés (lot L16) : table `ecartes`, jamais une décision ---
export interface LigneEcartee { id: number; filId: string; messageGmail: string; raison: string; vuLe: Date; passageId: number }

// Écartés vus depuis `depuis`, les plus récents d'abord, par page (curseur : id de la dernière ligne de la page précédente).
export function requeteEcartes(db: Lecture, depuis: Date | null, avant: number | null, limite: number) {
  return db.select({ id: ecartes.id, filId: ecartes.filId, messageGmail: ecartes.messageGmail, raison: ecartes.raison, vuLe: ecartes.vuLe, passageId: ecartes.passageId })
    .from(ecartes).where(and(depuis === null ? undefined : gte(ecartes.vuLe, depuis), avant === null ? undefined : lt(ecartes.id, avant)))
    .orderBy(desc(ecartes.id)).limit(limite);
}

// Compteur de la puce « écartés » : la période seule (les autres filtres portent sur des décisions).
export function requeteCompteEcartes(db: Lecture, depuis: Date | null) {
  return db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(ecartes).where(depuis === null ? undefined : gte(ecartes.vuLe, depuis));
}

// Ordre des listes : decide_le décroissant, l'id ne fait que départager. Une décision redécidée (requeteDecision, store/db.ts) garde son
// id et prend decide_le = now() : elle remonte en tête, l'id seul la laisserait au rang de sa première écriture. Le curseur est l'id de
// la dernière ligne de la page précédente ; sa clé de tri est relue en base (decide_le à la microseconde, qu'une Date JS arrondirait à
// la milliseconde en sautant des lignes). Un id absent rend une page vide.
const apresLaLigne = (avant: number) =>
  sql`(${decisions.decideLe}, ${decisions.id}) < (select "c"."decide_le", "c"."id" from "decisions" "c" where "c"."id" = ${avant})`;

// File des e-mails : décisions hors rejeu, les plus récentes d'abord, par page.
export function requeteFile(db: Lecture, f: FiltresFile, avant: number | null, limite: number) {
  return db.select(colonnesFile).from(decisions)
    .where(and(conditionsFile(f), avant === null ? undefined : apresLaLigne(avant))).orderBy(desc(decisions.decideLe), desc(decisions.id)).limit(limite);
}

// --- Exceptions traitées (lot L11) ---
// « Traitée » est un état de VUE : il se lit ici, jamais dans le moteur (`deja_decide`, canvas, disjoncteur, veille, récapitulatif, rapport :
// store/traitement.test.ts le garde). Deux sources, réunies : une SUITE dérivée (un envoi ou un message manuel du dossier postérieur à la décision,
// la règle de store/exception-suite.ts redite en SQL et comparée à elle sur la même base) et le GESTE « Marquer traitée » (table
// exceptions_traitees, valable tant que traitee_le >= decide_le : une décision redécidée rouvre l'exception). Une décision sans dossier
// (rejeu, ou d'avant les dossiers) n'a pas de suite dérivée. Noms qualifiés écrits en clair : voir dernierEnvoi.
const STATUTS_SQL = sql.raw(STATUTS_SANS_SUITE.map((x) => `'${x}'`).join(', '));
// Comparaison à la milliseconde des deux côtés (date_trunc) : la règle JS (store/exception-suite.ts) lit des Date, donc des millisecondes.
// DEJA-REPONDU-1223 : une re-décision du même message (reprise, version `…+reprise`) garde l'instant de sa PREMIÈRE lecture dans la demande : une réponse partie
// entre les deux lectures reste une suite. La règle JS lit le même instant (application/lib/conversation.ts, exceptionsATraiter).
export const premiereLecture = (d: string): SQL => sql.raw(`(select min("dpl"."decide_le") from "decisions" "dpl" where "dpl"."message_gmail" = "${d}"."message_gmail" and "dpl"."dossier_id" = "${d}"."dossier_id" and "dpl"."version_routeur" not like '${MOTIF_VERSION_REJEU}')`);
const lueLe = sql`date_trunc('milliseconds', coalesce(${premiereLecture('decisions')}, "decisions"."decide_le"))`;
export const suiteEnBase = sql<boolean>`(exists (select 1 from "envois" where "envois"."dossier_id" = "decisions"."dossier_id" and date_trunc('milliseconds', coalesce("envois"."envoye_le", "envois"."cree_le")) > ${lueLe} and "envois"."statut" not in (${STATUTS_SQL})) or exists (select 1 from "envois_manuels" where "envois_manuels"."dossier_id" = "decisions"."dossier_id" and date_trunc('milliseconds', coalesce("envois_manuels"."envoye_le", "envois_manuels"."cree_le")) > ${lueLe} and "envois_manuels"."statut" not in (${STATUTS_SQL})))`;
export const marqueEnBase = sql<boolean>`exists (select 1 from "exceptions_traitees" where "exceptions_traitees"."decision_id" = "decisions"."id" and "exceptions_traitees"."traitee_le" >= "decisions"."decide_le")`;
export const exceptionNonTraitee = sql<boolean>`(not ${suiteEnBase} and not ${marqueEnBase})`;

export type EtatExceptions = 'a_traiter' | 'toutes';
export interface LigneException extends LigneFile {
  traiteePar: string | null; // adresse de l'équipe qui a marqué la décision traitée (valable) ; null : pas de marque
  traiteeLe: Date | null;
  reponseEnvoyee: boolean; // une suite dérivée existe (un envoi ou un message manuel postérieur)
}
const dateOuNull = (v: unknown): Date | null => (v === null || v === undefined ? null : new Date(v as string));
const colonnesException = {
  ...colonnesFile,
  traiteePar: sql<string | null>`(select "exceptions_traitees"."traitee_par" from "exceptions_traitees" where "exceptions_traitees"."decision_id" = "decisions"."id" and "exceptions_traitees"."traitee_le" >= "decisions"."decide_le")`,
  traiteeLe: sql<Date | null>`(select "exceptions_traitees"."traitee_le" from "exceptions_traitees" where "exceptions_traitees"."decision_id" = "decisions"."id" and "exceptions_traitees"."traitee_le" >= "decisions"."decide_le")`.mapWith(dateOuNull),
  reponseEnvoyee: suiteEnBase,
};

// Exceptions (route du jour) depuis `depuis`, urgentes d'abord, puis les plus récentes ; même curseur, avec l'urgence en tête de clé.
// `a_traiter` : sans les traitées (suite dérivée ou geste) ; `toutes` : avec elles, marquées par traiteePar et reponseEnvoyee.
export function requeteExceptions(db: Lecture, depuis: Date | null, avant: number | null, limite: number, etat: EtatExceptions) {
  return db.select(colonnesException).from(decisions)
    .where(and(
      conditionsFile({ ...SANS_FILTRE, depuis, exception: true }),
      etat === 'a_traiter' ? exceptionNonTraitee : undefined,
      avant === null
        ? undefined
        : sql`(${decisions.urgente}, ${decisions.decideLe}, ${decisions.id}) < (select "c"."urgente", "c"."decide_le", "c"."id" from "decisions" "c" where "c"."id" = ${avant})`,
    )).orderBy(desc(decisions.urgente), desc(decisions.decideLe), desc(decisions.id)).limit(limite);
}

// Décisions d'un passage, dans l'ordre d'écriture, rejeu compris (un passage de rejeu n'a que des décisions de rejeu), par page : un
// rejeu de 30 jours en compte des centaines. `apres` est l'id de la dernière décision de la page précédente.
export function requeteDecisionsDuPassage(db: Lecture, passageId: number, apres: number | null, limite: number) {
  return db.select(colonnesFile).from(decisions)
    .where(and(eq(decisions.passageId, passageId), apres === null ? undefined : gt(decisions.id, apres))).orderBy(decisions.id).limit(limite);
}

// Décisions de [debut, fin) par route, hors rejeu.
export function requeteDecisionsParRoute(db: Lecture, debut: Date, fin: Date) {
  return db.select({ route: decisions.route, n: sql<number>`count(*)`.mapWith(Number) }).from(decisions)
    .where(and(decisionHorsRejeu, gte(decisions.decideLe, debut), lt(decisions.decideLe, fin))).groupBy(decisions.route).orderBy(decisions.route);
}

// Exceptions À TRAITER depuis `depuis` (même condition que requeteExceptions en `a_traiter`) : total et urgentes. Une seule définition pour la
// pastille du menu, la carte du tableau de bord et l'onglet par défaut de /exceptions.
export function requeteComptesExceptions(db: Lecture, depuis: Date) {
  return db.select({
    total: sql<number>`count(*)`.mapWith(Number),
    urgentes: sql<number>`count(*) filter (where "decisions"."urgente")`.mapWith(Number),
  }).from(decisions).where(and(conditionsFile({ ...SANS_FILTRE, depuis, exception: true }), exceptionNonTraitee));
}

// --- Envois ---

// Envois planifiés en attente (toutes dates : ils partiront à un prochain passage) et partis dans [debut, fin). La fenêtre est dans la
// clause (colonnes typées), jamais une Date dans du SQL brut.
export function requeteComptesEnvois(db: Lecture, debut: Date, fin: Date) {
  return db.select({
    planifies: sql<number>`count(*) filter (where "envois"."statut" = 'planifie')`.mapWith(Number),
    partis: sql<number>`count(*) filter (where "envois"."statut" = 'envoye')`.mapWith(Number),
  }).from(envois).where(or(eq(envois.statut, 'planifie'), and(eq(envois.statut, 'envoye'), gte(envois.envoyeLe, debut), lt(envois.envoyeLe, fin))));
}

// --- Alertes ---

export interface AlerteListee {
  id: number;
  type: TypeAlerte;
  flux: string | null;
  detail: string;
  creeLe: Date;
  envoyeeLe: Date | null;
  acquitteeLe: Date | null;
  acquitteePar: string | null; // adresse de l'équipe qui a acquitté (lot L11)
}

const colonnesAlerte = {
  id: alertes.id, type: alertes.type, flux: alertes.flux, detail: alertes.detail, creeLe: alertes.creeLe, envoyeeLe: alertes.envoyeeLe, acquitteeLe: alertes.acquitteeLe,
  acquitteePar: alertes.acquitteePar,
};

// Alertes, les plus récentes d'abord, par page ; `nonAcquittees` : celles que l'équipe n'a pas acquittées. Lot L11 : acquitter est un état de VUE,
// jamais lu par jobs/ (ni la veille, ni la diffusion) : l'envoi de l'alerte, sa déduplication et le disjoncteur n'en dépendent pas.
export function requeteAlertes(db: Lecture, nonAcquittees: boolean, avant: number | null, limite: number) {
  return db.select(colonnesAlerte).from(alertes)
    .where(and(nonAcquittees ? isNull(alertes.acquitteeLe) : undefined, avant === null ? undefined : lt(alertes.id, avant))).orderBy(desc(alertes.id)).limit(limite);
}

export function requeteComptesAlertes(db: Lecture) {
  return db.select({ nonAcquittees: sql<number>`count(*)`.mapWith(Number) }).from(alertes).where(isNull(alertes.acquitteeLe));
}

// --- Dossiers ouverts ---

// Ouvert : ni clos, ni inactif selon estClos (store/dossiers.ts). La clôture par inactivité n'est écrite qu'au rattachement suivant :
// les dossiers sans `clos_le` sont relus et estClos tranche, sans redire sa règle en SQL.
export async function dossiersOuverts(db: Lecture, maintenant: Date): Promise<number> {
  const lignes = await db.select({
    id: dossiers.id, demandeurHache: dossiers.demandeurHache, commande: dossiers.commande, flux: dossiers.flux, etat: dossiers.etat,
    ouvertLe: dossiers.ouvertLe, majLe: dossiers.majLe, closLe: dossiers.closLe,
  }).from(dossiers).where(isNull(dossiers.closLe));
  return lignes.filter((d) => !estClos(d, maintenant)).length;
}

// --- Réglages, en lecture ---
// Chaque réglage est calculé par la fonction du moteur (absent = position sûre). Une valeur inconnue fait échouer le moteur : elle est
// rendue « illisible » avec son message, jamais remplacée par une position supposée, et sans cacher les autres réglages.

export type Lu<T> = { valeur: T } | { illisible: string };

function lu<T>(calcul: () => T): Lu<T> {
  try {
    return { valeur: calcul() };
  } catch (e) {
    return { illisible: e instanceof Error ? e.message : 'valeur illisible' };
  }
}

async function luAsync<T>(calcul: () => Promise<T>): Promise<Lu<T>> {
  try {
    return { valeur: await calcul() };
  } catch (e) {
    return { illisible: e instanceof Error ? e.message : 'valeur illisible' };
  }
}

// Clés lues par reglagesDeLignes (store/db.ts) ; store/tableau.test.ts vérifie que le moteur les lit bien sous ces noms.
export const CLE_INTERRUPTEUR_LUE = 'interrupteur_arret';
export const CLE_ENVOI_ACTIF_LUE = 'envoi_actif';

export interface ReglagesLus {
  arret: Lu<boolean>;
  envoiActif: Lu<boolean>;
  plafond: Lu<number>;
  modeCron: Lu<ModePassage>;
  flux: { flux: string; mode: Lu<ModePassage>; disjoncteur: Lu<EtatDisjoncteur> }[];
}

export function reglagesDeLignesLues(lignes: { cle: string; valeur: string }[]): Omit<ReglagesLus, 'plafond' | 'modeCron'> {
  const seule = (cle: string) => lignes.filter((l) => l.cle === cle);
  return {
    arret: lu(() => interrupteurDeValeur(seule(CLE_INTERRUPTEUR_LUE)[0]?.valeur ?? null)),
    envoiActif: lu(() => reglagesDeLignes(FLUX[0]!, seule(CLE_ENVOI_ACTIF_LUE)).envoiActif),
    flux: FLUX.map((f) => ({
      flux: f,
      mode: lu(() => modesFluxDeLignes(seule(`mode_${f}`))[f]!),
      disjoncteur: lu(() => etatsDisjoncteurDeLignes(seule(`disjoncteur_${f}`))[f]!),
    })),
  };
}

// Interrupteur et envoi_actif (requête des réglages avant écriture), modes et disjoncteurs de tous les flux : une seule requête.
export function requeteReglagesLus(db: Lecture) {
  return requeteReglagesAvantEcriture(db, FLUX[0]!).union(requeteModesFlux(db)).union(requeteEtatsDisjoncteur(db));
}

export async function reglages(db: Db): Promise<ReglagesLus> {
  const lignes = await requeteReglagesLus(db);
  const plafond = await luAsync(() => lirePlafondEnvois(db));
  const modeCron = await luAsync(() => lireModeCron(db));
  return { ...reglagesDeLignesLues(lignes), plafond, modeCron };
}

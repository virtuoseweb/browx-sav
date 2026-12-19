// Route d'ombre « première lecture » : seul module d'accès aux tables routes_ombre et essais_ombre (store/schema-ombre.ts), avec jobs/ombre-humain.ts (calcul) et
// scripts/mesure-ombre.ts (lecture) ; scripts/juge-concordance.ts ne lit la première lecture que par requeteConcordance (ses simulations viennent de store/simulations.ts, requeteLignesJuge). Ni jobs/actions.ts, ni le disjoncteur, ni le canvas ne
// l'importent (garde de source, jobs/ombre-isolement.test.ts). L'application ne nomme jamais la table : elle lit, par les deux seules sorties de la fin de
// ce fichier (`ombreDuDossierSql`, `lireOmbreDesDossiers`), ce que le routeur aurait fait (lot « Demandes justes », onglet « Traitées par le service »). Interrupteur `ombre_humain_active` : 'oui' exact ouvre, toute autre valeur ou l'absence coupe ; il n'est pas
// réglable depuis l'application (absent de CLES_REGLABLES), seule l'administration le pose en base.
import { and, asc, eq, inArray, isNull, like, lt, not, or, sql } from 'drizzle-orm';
import type { Db, Observation } from './db.ts';
import { requeteParametre } from './db.ts';
import { configurationEnTexte, lecturePiecesOuverte, modelesEffectifs, reglageLecturePieces, reglagesDeDecision, reglagesMoteur } from './modeles.ts';
import type { ReglagesRouteur } from './modeles.ts';
import { brouillons, decisions, envois, fils, observationsColis, passages, tickets } from './schema.ts';
import { essaisOmbre, routesOmbre } from './schema-ombre.ts';
import { simulations } from './schema-simulations.ts';
import { MOTIF_VERSION_REJEU, PREFIXES_EXECUTEUR, decisionDeLExecuteur } from './tableau.ts';
import { MESSAGES_ATTENTE } from '../core/route/types.ts';
import { VERSION_REPONSE_BASE } from '../core/connaissance-controle.ts';
import { CLE_CONNAISSANCE_EN_OMBRE } from './connaissance-reglages.ts';
import { CLE_RECOURS_ACTIF } from '../core/recours-reglages.ts';

type Lecture = Pick<Db, 'select'>;

export const CLE_OMBRE = 'ombre_humain_active';

export const ombreOuverteDeValeur = (valeur: string | null | undefined): boolean => valeur === 'oui';

export async function lireInterrupteurOmbre(db: Lecture): Promise<boolean> {
  const [ligne] = await requeteParametre(db, CLE_OMBRE);
  return ombreOuverteDeValeur(ligne?.valeur);
}

// Migration 0023 appliquée ? Le pas d'ombre ne migre jamais (le passage le fait) : table absente, il sort sans rien faire.
export async function tableOmbrePresente(db: Pick<Db, 'execute'>): Promise<boolean> {
  const lignes = await db.execute(sql`select to_regclass('public.routes_ombre') is not null as ok`);
  return (lignes as unknown as { ok: boolean }[])[0]?.ok === true;
}

// Décision antérieure du même fil qui compte comme une décision du routeur : ni exécuteur (envoi:, ticket:, decision:, manuel:), ni rejeu.
const RE_EXECUTEUR = `^(${PREFIXES_EXECUTEUR.join('|')}):`;
const premiereDuFil = sql`not exists (select 1 from ${decisions} as "anterieure" where "anterieure"."fil_id" = ${decisions.filId}
  and "anterieure"."id" < ${decisions.id} and "anterieure"."message_gmail" !~ ${RE_EXECUTEUR} and "anterieure"."version_routeur" not like ${'%-rejeu'})`;
// Activité récente du fil : une décision du routeur (ni exécuteur, ni rejeu) de moins de `jours` jours, la première ou une suivante (la cliente a écrit
// de nouveau, l'équipe a pu répondre une fois de plus : un rang de plus à simuler).
const activiteRecente = (jours: number) => sql`exists (select 1 from ${decisions} as "r" where "r"."fil_id" = ${decisions.filId}
  and "r"."message_gmail" !~ ${RE_EXECUTEUR} and "r"."version_routeur" not like ${'%-rejeu'} and "r"."decide_le" > now() - make_interval(days => ${jours}::int))`;
// À simuler pour cette version de l'ombre : aucune simulation du fil à cette version, ou moins de lignes à cette version que de rangs vus dans le fil
// (rangs coupés par le budget de simulations, ou dont le calcul a échoué : `rangs_du_fil`), ou une décision `fil_humain` du fil postérieure à la
// dernière (nouvelle demande, nouvelle réponse possible). Le pas relit alors le fil et ne calcule que les rangs manquants ; sans rang neuf, aucun appel d'IA.
const asimuler = (version: string) => sql`(not exists (select 1 from ${simulations} as "s" where "s"."fil_id" = ${decisions.filId} and "s"."version_ombre" = ${version})
  or (select count(*) < max("s"."rangs_du_fil") from ${simulations} as "s" where "s"."fil_id" = ${decisions.filId} and "s"."version_ombre" = ${version})
  or exists (select 1 from ${decisions} as "r" where "r"."fil_id" = ${decisions.filId} and "r"."motif" = 'fil_humain' and "r"."message_gmail" !~ ${RE_EXECUTEUR}
    and "r"."version_routeur" not like ${'%-rejeu'} and "r"."decide_le" > (select max("s"."calcule_le") from ${simulations} as "s" where "s"."fil_id" = ${decisions.filId} and "s"."version_ombre" = ${version}))
  or exists (select 1 from ${simulations} as "so" join ${fils} as "fo" on "fo"."id" = "so"."fil_id" where "so"."fil_id" = ${decisions.filId} and "so"."version_ombre" = ${version}
    and "so"."rang" > 1 and "so"."reponse_equipe_le" is null and "fo"."dernier_message_le" > coalesce("so"."message_le", "so"."calcule_le")))`;
const dejaSimule = sql`exists (select 1 from ${simulations} as "s" where "s"."fil_id" = ${decisions.filId})`;

// Au-delà, une cible sans issue n'est plus retentée (abandonnée, comptée par scripts/mesure-ombre.ts).
export const ESSAIS_OMBRE_MAX = 3;
// Écart minimal entre deux tentatives d'une même cible : une panne globale (Claude, Gmail) ou les déclenchements doublés du cron ne brûlent au plus
// qu'une tentative par demi-journée ; trois tentatives couvrent donc au moins un jour et demi de la fenêtre de 3 jours.
export const ESPACEMENT_ESSAIS_H = 12;
// Fenêtre de la chaîne (jobs/ombre-humain.ts) : une cible tentée sans ligne d'ombre dont la décision en est sortie ne sera plus retentée.
export const OMBRE_JOURS_CHAINE = 3;

// Version de l'ombre : fichiers décisifs et modèles effectifs, SANS les réglages mode_<flux> (l'ombre calcule sans mode : ouvrir un flux ne change
// pas la route simulée et ne doit pas remettre la mesure à zéro). Le passage réel garde empreinteConfiguration (modèles et modes).
// Lecture des pièces par l'IA : sa valeur effective y entre (elle change la route simulée d'un fil qui porte une pièce).
// Moteur de conversation (lot 3, tranche 2) : interrupteur ouvert, sa valeur et les codes validés y entrent ; coupé, rien (empreinte d'avant).
// Réponse tirée de la base (H12 d) : interrupteur ouvert, sa valeur et VERSION_REPONSE_BASE y entrent ; coupé, rien (empreinte d'avant). Le contenu
// de la base n'y entre pas : chaque ligne reponses_base porte l'empreinte de ses informations.
// `recours` (lot 1, core/recours.ts) : posé seulement s'il est branché sur l'exécution (réglage ouvert, plafond mensuel non atteint) ; sa version et sa liste
// blanche de motifs y entrent (la version est passée par le job : ce module, lu par l'application, n'importe pas le routeur). Absent : empreinte d'avant.
export async function empreinteOmbre(db: Pick<Db, 'select'>, piecesOuvertes?: boolean, moteur?: { ouvert: boolean; valides: ReadonlySet<string>; incomplets?: ReadonlySet<string> }, base = false, reglages?: ReglagesRouteur, recours?: { version: string; motifs: readonly string[] }): Promise<string> {
  return configurationEnTexte((await modelesEffectifs(db)).map((m) => [m.code, m.empreinte]), [
    reglageLecturePieces(piecesOuvertes ?? await lecturePiecesOuverte(db)), ...reglagesMoteur(moteur?.ouvert ?? false, moteur?.valides ?? new Set(), moteur?.incomplets),
    ...(base ? [[CLE_CONNAISSANCE_EN_OMBRE, `ouverte ${VERSION_REPONSE_BASE}`] as [string, string]] : []),
    // Réglages de décision de la vague 3 (R10B-OMBRE-REGLAGE) : les mêmes que ceux du passage (lireReglagesDuRouteur), ouverts seulement ; absents, rien.
    ...(reglages === undefined ? [] : reglagesDeDecision(reglages)),
    ...(recours === undefined ? [] : [[CLE_RECOURS_ACTIF, `ouvert ${recours.version} motifs=${recours.motifs.length === 0 ? 'tous' : [...recours.motifs].sort().join(',')}`] as [string, string]]),
  ]);
}

// Verrou propre à l'ombre (clé distincte de celle du passage, jamais pris par un passage) : deux exécutions de l'ombre (chaîne et rattrapage
// local) ne lisent jamais les mêmes cibles ensemble. Tenu tout le calcul, sur la connexion unique de `ouvrir` ; libéré si la connexion meurt.
const CLE_VERROU_OMBRE = 'browx-sav:ombre';
export async function verrouillerOmbre(db: Pick<Db, 'execute'>): Promise<boolean> {
  const lignes = await db.execute(sql`select pg_try_advisory_lock(hashtext(${CLE_VERROU_OMBRE})) as ok`);
  return (lignes as unknown as { ok: boolean }[])[0]?.ok === true;
}
export async function deverrouillerOmbre(db: Pick<Db, 'execute'>): Promise<boolean> {
  const lignes = await db.execute(sql`select pg_advisory_unlock(hashtext(${CLE_VERROU_OMBRE})) as ok`);
  return (lignes as unknown as { ok: boolean }[])[0]?.ok === true;
}

// Fil devenu HUMAIN (état du fil : réponse de l'équipe dans Gmail, ou prise de main depuis l'application ; la lecture du fil les distingue : sans réponse de
// l'équipe, jobs/ombre-humain.ts n'écrit rien et attend la réponse, dans la limite des tentatives) : « sans envoi, ticket ni brouillon réels » du service sur le fil ou sur le dossier de la décision, pour ne jamais
// doubler un flux réel. Les envois manuels et les campagnes (gestes de l'équipe elle-même) ne l'écartent pas.
const sansFluxReel = sql`(not exists (select 1 from ${envois} as "ev" where "ev"."statut" in ('planifie', 'prevu', 'envoye', 'ambigu')
    and ("ev"."fil_id" = ${decisions.filId} or (${decisions.dossierId} is not null and "ev"."dossier_id" = ${decisions.dossierId})))
  and not exists (select 1 from ${tickets} as "tk" where "tk"."statut" in ('prevu', 'cree', 'ambigu')
    and ("tk"."dossier_id" = ${decisions.dossierId} or exists (select 1 from ${decisions} as "dt" where "dt"."id" = "tk"."decision_id" and "dt"."fil_id" = ${decisions.filId})))
  and not exists (select 1 from ${brouillons} as "br" where "br"."statut" in ('cree', 'envoye') and "br"."fil_id" = ${decisions.filId}))`;
const filDevenuHumain = sql`exists (select 1 from ${fils} as "fh" where "fh"."id" = ${decisions.filId} and "fh"."etat" = 'HUMAIN')`;

// Cibles : fils dont la PREMIÈRE décision du routeur est exception/fil_humain (R11 a, l'équipe a pris la main), ou dont le fil est devenu HUMAIN sans
// flux réel (cible élargie, `etendue` : quelle que soit sa première décision ; la ligne de la première lecture n'est alors jamais écrite), avec une
// décision récente, à simuler pour `version` (asimuler), tentés moins de ESSAIS_OMBRE_MAX fois tant qu'aucune simulation n'existe (une cible sans issue
// cède sa place), et pas depuis ESPACEMENT_ESSAIS_H heures ; les moins tentées d'abord, puis les plus anciennes, au plus `limite`. Un fil déjà simulé
// n'est plus limité en nombre d'essais (un nouveau rang peut arriver des semaines après), seulement espacé.
// `complet` (rejeu complet, jobs/ombre-humain.ts --rejeu-complet, base jetable seulement) : essais et espacement ignorés, sous une version étiquetée.
// `nonVertsDe` (rejeu restreint, complet seulement, lot REJEU-AUTOCORRECTION-1126) : fils dont le verdict n'est pas vert à la dernière exécution RÉUSSIE de
// mesure de l'étiquette source (phase 2, contrôle et témoin compris : ils mesurent la généralisation). Lu en SQL ici, sans importer les modules de mesure
// (jobs/ombre-isolement.test.ts : l'ombre n'atteint jamais le comparateur ni ses tables par import).
const filsNonVertsDe = (source: string) => sql`${decisions.filId} in (select "v"."fil_id" from verdicts_fil as "v" where "v"."verdict" <> 'vert' and "v"."fil_id" is not null
  and "v"."execution_id" = (select max("e"."id") from executions_mesure as "e" where "e"."mode" = 'rejeu' and "e"."statut" = 'reussi' and "e"."etiquette" = ${source}))`;
// `memesFilsDe` (BOUCLE-MESURE-1219, complet seulement) : les fils simulés sous l'étiquette source, pour rejouer les MÊMES conversations après une correction.
const filsSimulesDe = (source: string) => sql`${decisions.filId} in (select "sm"."fil_id" from simulations as "sm" where "sm"."version_ombre" like ${`%~${source}`})`;
function conditionCibles(o: { jours: number; version: string; complet?: boolean; nonVertsDe?: string; memesFilsDe?: string }) {
  return and(
    ...(o.complet === true && o.nonVertsDe !== undefined ? [filsNonVertsDe(o.nonVertsDe)] : []),
    ...(o.complet === true && o.memesFilsDe !== undefined ? [filsSimulesDe(o.memesFilsDe)] : []),
    not(decisionDeLExecuteur), not(like(decisions.versionRouteur, '%-rejeu')), not(like(decisions.versionRouteur, '%+fil:%')),
    or(and(eq(decisions.motif, 'fil_humain'), eq(decisions.route, 'exception')), and(filDevenuHumain, sansFluxReel)),
    premiereDuFil, activiteRecente(o.jours), asimuler(o.version),
    ...(o.complet === true ? [] : [
      or(isNull(essaisOmbre.essais), lt(essaisOmbre.essais, ESSAIS_OMBRE_MAX), dejaSimule),
      or(isNull(essaisOmbre.derniereTentative), lt(essaisOmbre.derniereTentative, sql`now() - make_interval(hours => ${ESPACEMENT_ESSAIS_H}::int)`)),
    ]),
  );
}
export function requeteCiblesOmbre(db: Lecture, o: { jours: number; limite: number; version: string; complet?: boolean; nonVertsDe?: string; memesFilsDe?: string }) {
  return db.select({
    decisionId: decisions.id, filId: decisions.filId, messageGmail: decisions.messageGmail, versionRouteur: decisions.versionRouteur,
    etendue: sql<boolean>`not (${decisions.motif} = 'fil_humain' and ${decisions.route} = 'exception')`.mapWith(Boolean),
  })
    .from(decisions)
    .leftJoin(essaisOmbre, eq(essaisOmbre.decisionId, decisions.id))
    .where(conditionCibles(o))
    .orderBy(sql`coalesce(${essaisOmbre.essais}, 0)`, asc(decisions.decideLe), asc(decisions.id))
    .limit(o.limite);
}
// Cibles éligibles, sans plafond : le plafond de l'exécution (`limite`) laisse de côté la différence, que le passage compte (jobs/ombre-humain.ts).
export async function compterCiblesOmbre(db: Lecture, o: { jours: number; version: string; complet?: boolean; nonVertsDe?: string; memesFilsDe?: string }): Promise<number> {
  const [l] = await db.select({ n: sql<number>`count(*)::int` }).from(decisions).leftJoin(essaisOmbre, eq(essaisOmbre.decisionId, decisions.id)).where(conditionCibles(o));
  return l?.n ?? 0;
}

// Une tentative de plus pour chaque cible donnée, juste avant son calcul (jobs/ombre-humain.ts) : un plantage pendant son calcul compte aussi, une
// cible jamais atteinte (boucle coupée plus tôt) ne compte rien.
export async function noterEssais(db: Pick<Db, 'insert'>, decisionIds: readonly number[]): Promise<void> {
  if (decisionIds.length === 0) return;
  await db.insert(essaisOmbre).values(decisionIds.map((decisionId) => ({ decisionId, essais: 1 })))
    .onConflictDoUpdate({ target: essaisOmbre.decisionId, set: { essais: sql`${essaisOmbre.essais} + 1`, derniereTentative: sql`now()` } });
}

export type LigneOmbre = typeof routesOmbre.$inferInsert;

// Premier calcul gagnant : une ligne déjà écrite pour la décision n'est jamais remplacée. true si la ligne est neuve.
export async function ecrireOmbre(db: Pick<Db, 'insert'>, ligne: LigneOmbre): Promise<boolean> {
  const ecrites = await db.insert(routesOmbre).values(ligne).onConflictDoNothing({ target: routesOmbre.decisionId }).returning({ id: routesOmbre.decisionId });
  return ecrites.length > 0;
}

// Observations existantes, en lecture seule (le passage réel est seul à les écrire : un autre `instant` fausserait son immobilité A2).
export async function lireObservations(db: Lecture, commandes: string[]): Promise<Observation[]> {
  const sortie: Observation[] = [];
  for (let i = 0; i < commandes.length; i += 500) {
    const lot = commandes.slice(i, i + 500);
    if (lot.length > 0) sortie.push(...await db.select().from(observationsColis).where(inArray(observationsColis.commande, lot)));
  }
  return sortie;
}

// Lecture pour scripts/mesure-ombre.ts : toutes les lignes, codes seulement, avec la date de la décision réelle (délai de lecture de l'ombre).
export function requeteRoutesOmbre(db: Lecture) {
  return db.select({
    decisionId: routesOmbre.decisionId, filId: routesOmbre.filId, memeMessage: routesOmbre.memeMessage, route: routesOmbre.route,
    codeMessage: routesOmbre.codeMessage, motif: routesOmbre.motif, flux: routesOmbre.flux, sansClassifieur: routesOmbre.sansClassifieur,
    reponseEquipeGmailId: routesOmbre.reponseEquipeGmailId, reponseEquipeLe: routesOmbre.reponseEquipeLe, source: routesOmbre.source,
    versionOmbre: routesOmbre.versionOmbre, decideLe: decisions.decideLe, calculeLe: routesOmbre.calculeLe,
  }).from(routesOmbre).innerJoin(decisions, eq(decisions.id, routesOmbre.decisionId))
    .orderBy(asc(routesOmbre.calculeLe), asc(routesOmbre.decisionId));
}

// Lecture pour scripts/juge-concordance.ts : codes et identifiants seulement (jamais un texte), sans le flux ; plus anciennes d'abord.
export function requeteConcordance(db: Lecture) {
  return db.select({
    decisionId: routesOmbre.decisionId, filId: routesOmbre.filId, messageGmail: routesOmbre.messageGmail, memeMessage: routesOmbre.memeMessage,
    route: routesOmbre.route, codeMessage: routesOmbre.codeMessage, motif: routesOmbre.motif, intentionA: routesOmbre.intentionA,
    intentionB: routesOmbre.intentionB, sansClassifieur: routesOmbre.sansClassifieur, reponseEquipeGmailId: routesOmbre.reponseEquipeGmailId,
    source: routesOmbre.source, versionOmbre: routesOmbre.versionOmbre,
  }).from(routesOmbre).orderBy(asc(routesOmbre.calculeLe), asc(routesOmbre.decisionId));
}

// Cibles perdues, tentées sans ligne d'ombre : ESSAIS_OMBRE_MAX tentatives, ou décision sortie de la fenêtre de la chaîne avant (l'espacement de
// 12 h n'en laisse parfois que deux). La mesure les compte, pour qu'une perte ne passe jamais en silence ; un rattrapage peut encore les calculer.
export function requeteAbandonsOmbre(db: Lecture) {
  return db.select({ decisionId: essaisOmbre.decisionId, essais: essaisOmbre.essais, derniereTentative: essaisOmbre.derniereTentative })
    .from(essaisOmbre)
    .innerJoin(decisions, eq(decisions.id, essaisOmbre.decisionId))
    .where(and(
      or(sql`${essaisOmbre.essais} >= ${ESSAIS_OMBRE_MAX}`, sql`${decisions.decideLe} <= now() - make_interval(days => ${OMBRE_JOURS_CHAINE}::int)`),
      sql`not exists (select 1 from ${routesOmbre} where ${routesOmbre.decisionId} = ${essaisOmbre.decisionId})`,
      sql`not exists (select 1 from ${simulations} where ${simulations.decisionId} = ${essaisOmbre.decisionId})`, // cible élargie : pas de ligne de première lecture, sa simulation fait l'issue
    ))
    .orderBy(asc(essaisOmbre.decisionId));
}

// Comptes des passages d'ombre (marqueur `ombre_humain`, réussis ou non : un échec a pu consommer des jetons), pour le coût exact de
// scripts/mesure-ombre.ts. Lecture seule de `passages`.
export function requeteComptesOmbre(db: Lecture) {
  return db.select({ comptes: passages.comptes }).from(passages).where(sql`${passages.comptes} ? 'ombre_humain'`).orderBy(asc(passages.id));
}

// --- Lecture par l'application (lot « Demandes justes ») : ce que le routeur aurait fait avant la réponse de l'équipe ---

// Ligne d'ombre de la DERNIÈRE décision du routeur de la demande, et d'elle seule : une ombre calculée sur un message plus ancien ne dit rien du message
// d'aujourd'hui (`meme_message` ne dit que « le message relu au calcul est celui de la décision », jamais « la cliente n'a pas réécrit depuis »).
// Sous-requête écrite en entier (alias « dro »), pour la demande `"dossiers"."id"` de la requête englobante (application/lib/demandes-base.ts). Lecture seule.
const DERNIERE_DECISION_ROUTEUR_SQL = (dossier: string): string => `(select "dl"."id" from "decisions" "dl" where "dl"."dossier_id" = ${dossier}
  and "dl"."version_routeur" not like '${MOTIF_VERSION_REJEU.replace(/'/g, "''")}' and "dl"."message_gmail" !~ '^(${PREFIXES_EXECUTEUR.join('|')}):'
  order by "dl"."decide_le" desc, "dl"."id" desc limit 1)`;
const DERNIERE_OMBRE_SQL = `select "ro"."route_aujourdhui", "ro"."code_message", "ro"."decision_id" from "routes_ombre" "ro" join "decisions" "dro" on "dro"."id" = "ro"."decision_id"
  where "dro"."dossier_id" = "dossiers"."id" and "ro"."meme_message" and "ro"."decision_id" = ${DERNIERE_DECISION_ROUTEUR_SQL('"dossiers"."id"')} limit 1`;
// Vrai quand cette ligne dit une réponse type ou une réclamation (route_aujourdhui ni exception ni aucune_action : même règle que reponsePrevueEnAttente),
// hors réponse d'attente (MESSAGES_ATTENTE, T15 : « notre équipe reviendra vers vous », la demande reste à l'équipe ; revue du lot 5). Une ligne sans
// code (réclamation, flux) reste comptée : `code_message is null or ...`, jamais un `not in` seul (NULL ferait disparaître la ligne).
const CODES_ATTENTE = MESSAGES_ATTENTE.map((c) => `'${c}'`).join(', ');
export const ombreDuDossierSql = `exists (select 1 from (${DERNIERE_OMBRE_SQL}) "dlo" where "dlo"."route_aujourdhui" not in ('exception', 'aucune_action')
  and ("dlo"."code_message" is null or "dlo"."code_message" not in (${CODES_ATTENTE})))`;
// Vrai quand la dernière décision du routeur a sa ligne d'ombre (l'ombre a été calculée pour cette demande) : sans elle, « aurait traité seul » n'est pas mesuré.
export const ombreConnueDuDossierSql = `exists (${DERNIERE_OMBRE_SQL})`;

export interface OmbreLue { dossier: number; decision: number; route: string; routeAujourdhui: string; codeMessage: string | null; motif: string; calculeLe: Date }
// La ligne d'ombre de la dernière décision du routeur de chaque demande (même règle que ombreDuDossierSql). Codes seulement.
export async function lireOmbreDesDossiers(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<Map<number, OmbreLue>> {
  const par = new Map<number, OmbreLue>();
  if (ids.length === 0) return par;
  const l = await db.select({
    dossier: decisions.dossierId, decision: routesOmbre.decisionId, route: routesOmbre.route, routeAujourdhui: routesOmbre.routeAujourdhui,
    codeMessage: routesOmbre.codeMessage, motif: routesOmbre.motif, calculeLe: routesOmbre.calculeLe,
  }).from(routesOmbre).innerJoin(decisions, eq(decisions.id, routesOmbre.decisionId))
    .where(and(inArray(decisions.dossierId, [...ids]), eq(routesOmbre.memeMessage, true), sql`${routesOmbre.decisionId} = ${sql.raw(DERNIERE_DECISION_ROUTEUR_SQL('"decisions"."dossier_id"'))}`)).orderBy(asc(routesOmbre.decisionId));
  for (const x of l) if (x.dossier !== null) par.set(x.dossier, { ...x, dossier: x.dossier }); // le plus récent écrase
  return par;
}

// Couverture des fils HUMAIN par les simulations (scripts/mesure-ombre.ts) : fils couverts (au moins une simulation, toute version), non couverts, dont
// ceux dont le dernier message est de la cliente (indicateur seul d'un rang ouvert à venir : le message n'est lu qu'au calcul), et lignes ouvertes écrites.
export interface CouvertureHumain { humain: number; couverts: number; nonCouverts: number; nonCouvertsClienteDerniere: number; lignesOuvertes: number }
export async function lireCouvertureHumain(db: Lecture): Promise<CouvertureHumain> {
  const [l] = await db.select({
    humain: sql<number>`count(*)::int`,
    couverts: sql<number>`(count(*) filter (where exists (select 1 from ${simulations} as "s" where "s"."fil_id" = "fils"."id")))::int`,
    nonCouvertsClienteDerniere: sql<number>`(count(*) filter (where "fils"."dernier_auteur" = 'cliente' and not exists (select 1 from ${simulations} as "s" where "s"."fil_id" = "fils"."id")))::int`,
    lignesOuvertes: sql<number>`(select count(*) from ${simulations} as "so" where "so"."rang" > 1 and "so"."reponse_equipe_le" is null)::int`,
  }).from(fils).where(eq(fils.etat, 'HUMAIN'));
  const humain = l?.humain ?? 0;
  const couverts = l?.couverts ?? 0;
  return { humain, couverts, nonCouverts: humain - couverts, nonCouvertsClienteDerniere: l?.nonCouvertsClienteDerniere ?? 0, lignesOuvertes: l?.lignesOuvertes ?? 0 };
}

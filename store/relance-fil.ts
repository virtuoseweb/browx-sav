// Relance du flux pour un fil (lot L7a, docs/application.md §3) : lectures en base des blocages « jamais deux réponses », communes à l'application
// (avant de lancer) et au passage `fil` (avant de décider). Requêtes seules (non exécutées tant qu'on ne les attend pas) : les tests lisent leur SQL.
// La règle du fil (quel blocage refuse, avec quel motif) est dans jobs/relance-fil.ts.
//
// PRINCIPE (lot L14) : la règle du DOSSIER est la règle du FIL appliquée à chaque fil frère, en base ET dans Gmail. Fils frères = les fils du
// dossier de la demande (ou de la ligne) ET ceux du dossier COURANT du fil (union), moins le fil lui-même ; jamais l'empreinte du demandeur
// (deux commandes = deux dossiers = deux réponses). Lien SYMÉTRIQUE (contre-revue L14) : comptent aussi les lignes d'envoi (automatique ou
// manuel) d'un autre fil portées par un dossier qui contient le fil (dossier_id), clos compris, et leurs fils sont relus dans Gmail : si B voit
// A, A voit B. UNE fonction calcule les frères et leurs faits en base (sqlFaitsFreres), UNE applique la
// règle (motifFreres), selon la garde ; la relecture des frères dans Gmail est dans jobs/freres-gmail.ts (une fonction, mêmes gardes). Les cinq
// gardes passent par là : message manuel (application, campagne `message` comprise), aperçu et création de campagne, relance du flux,
// envoi automatique (executerUn), envoi manuel (executerUnManuel). Ce qui bloque un fil bloque ses frères, rien de plus :
//  - `manuel` (preparerEnvoiManuel) : comme sur le fil, envoi automatique planifie, prevu, ambigu ou ligne manuelle en attente, ambiguë ; un
//    ticket F1 ne bloque pas (il ne bloque pas un message manuel sur son propre fil) ;
//  - `relance` (relance du flux, aperçu de campagne) : en plus, un ticket F1 prevu ou ambigu (il bloque la relance de son propre fil) ;
//  - `automatique` (executerUn) : ligne manuelle en attente ou ambiguë, envoi automatique prevu ou ambigu ; un automatique frère `planifie` ne
//    bloque pas (le premier qui part annule l'autre) ;
//  - `manuel_passage` (executerUnManuel) : seulement ce qui est peut-être parti (envoi automatique ou ligne manuelle prevu, ambigu) : le geste
//    humain l'emporte sur un envoi encore en attente ;
//  - toutes : une réponse (automatique ou manuelle) partie sur un frère après le message de la cliente auquel on répond (`depuis`).
// Un envoi `ambigu` reste bloquant jusqu'à sa réconciliation ou sa levée par l'administration (envoi automatique : store/db.ts,
// requeteLeverEnvoiAmbigu ; manuel : store/envois-manuels.ts, requeteLeverManuelAmbigu).
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { ENVOIS_AUTO_EN_ATTENTE } from './db.ts';
import type { Db } from './db.ts';
import { decisions, envois, envoisManuels, STATUTS_MANUEL_BLOQUANT, tickets } from './schema.ts';
import type { StatutEnvoi, StatutEnvoiManuel, StatutTicket } from './schema.ts';

// Ticket F1 d'issue en cours ou inconnue : un ticket `prevu` (appel en cours ou coupé) ou `ambigu` (ouvert peut-être) ne se redécide pas.
export const TICKETS_F1_BLOQUANTS = ['prevu', 'ambigu'] as const satisfies readonly StatutTicket[];

// Envois automatiques du fil planifiés, prévus ou d'issue inconnue (même liste que le refus d'un message manuel, ENVOIS_AUTO_EN_ATTENTE).
export function requeteAutosBloquantsDuFil(db: Pick<Db, 'select'>, filId: string) {
  return db.select({ statut: envois.statut }).from(envois).where(and(eq(envois.filId, filId), inArray(envois.statut, [...ENVOIS_AUTO_EN_ATTENTE])));
}

// Lignes manuelles du fil en attente ou `ambigu` (STATUTS_MANUEL_BLOQUANT).
export function requeteManuelsBloquantsDuFil(db: Pick<Db, 'select'>, filId: string) {
  return db.select({ statut: envoisManuels.statut }).from(envoisManuels)
    .where(and(eq(envoisManuels.filId, filId), inArray(envoisManuels.statut, [...STATUTS_MANUEL_BLOQUANT])));
}

// Tickets F1 nés d'une décision de ce fil, `prevu` ou `ambigu`.
export function requeteTicketsF1BloquantsDuFil(db: Pick<Db, 'select'>, filId: string) {
  return db.select({ statut: tickets.statut }).from(tickets).innerJoin(decisions, eq(tickets.decisionId, decisions.id))
    .where(and(eq(decisions.filId, filId), eq(tickets.codeAction, 'F1'), inArray(tickets.statut, [...TICKETS_F1_BLOQUANTS])));
}

export interface BlocagesRelance {
  autos: StatutEnvoi[];
  manuels: StatutEnvoiManuel[];
  ticketsF1: StatutTicket[];
  // Lot L12 : un fil frère a une réponse en cours, garde `relance` (motifFreres). Toujours rempli par lireBlocagesRelance ; optionnel pour les
  // doublures des tests de l'application.
  autreFil?: boolean;
}

// Fils frères (lot L14) : ceux du dossier de la demande (`dossierId`, la page d'où l'équipe relance) ET du dossier courant du fil ; le passage
// `fil` ne connaît que le fil (null : le dossier courant seul ; la re-décision se rattache à ce dossier, store/dossiers.ts).
export async function lireBlocagesRelance(db: Pick<Db, 'select' | 'execute'>, filId: string, dossierId: number | null = null): Promise<BlocagesRelance> {
  const [autos, manuels, ticketsF1, autreFil] = await Promise.all([
    requeteAutosBloquantsDuFil(db, filId), requeteManuelsBloquantsDuFil(db, filId), requeteTicketsF1BloquantsDuFil(db, filId), reponseEnCoursAutreFil(db, filId, dossierId, 'relance'),
  ]);
  return { autos: autos.map((r) => r.statut), manuels: manuels.map((r) => r.statut), ticketsF1: ticketsF1.map((r) => r.statut), autreFil };
}

// --- Fils frères (lot L12, lot L14 : principe en tête du module) ---

// Listes constantes écrites en clair (jamais une valeur reçue). Noms qualifiés partout (alias « fr_* ») : une sous-requête corrélée non qualifiée
// comparerait une ligne à elle-même sans erreur (même mise en garde que store/campagnes.ts, requeteApercu).
const liste = (valeurs: readonly string[]) => sql.raw(valeurs.map((v) => `'${v}'`).join(', '));
const INCERTAINS = ['prevu', 'ambigu'] as const; // appel fait ou d'issue inconnue : peut-être parti

// Dossier courant d'un fil : non clos d'abord, puis dernier message le plus récent, puis plus grand id (même règle que requeteDecision de
// store/db.ts et dossierCourant de store/dossiers.ts).
export function sqlDossierCourant(fil: SQL): SQL {
  return sql`(select "fr_dc"."dossier_id" from "dossiers_fils" as "fr_dc" inner join "dossiers" as "fr_dd" on "fr_dd"."id" = "fr_dc"."dossier_id"
    where "fr_dc"."fil_id" = ${fil} order by ("fr_dd"."clos_le" is null) desc, "fr_dd"."maj_le" desc, "fr_dd"."id" desc limit 1)`;
}

// Les fils frères de `fil` : ceux du dossier de la demande `dossier` (null : aucun) ET ceux du dossier courant du fil, moins le fil (lot L14,
// constat S1 : un fil lié à un dossier clos D1 et à son dossier courant D2 ; une réponse depuis la fiche D1 ne doit pas ignorer les frères de D2).
// `fil`, `dossier` : colonnes qualifiées (corrélées) ou valeurs en paramètre ; un dossier null ne vaut rien dans `=`, seul le courant reste.
export function sqlFilsFreres(fil: SQL, dossier: SQL | null): SQL {
  const demande = dossier === null ? sql`false` : sql`"fr_b"."dossier_id" = ${dossier}`;
  return sql`select distinct "fr_b"."fil_id" from "dossiers_fils" as "fr_b" where (${demande} or "fr_b"."dossier_id" = ${sqlDossierCourant(fil)}) and "fr_b"."fil_id" <> ${fil}`;
}

// Instant d'un envoi parti : envoye_le, sinon cree_le (même convention que store/db.ts, instantEnvoi). Depuis le lot L14, envoye_le d'une ligne
// réconciliée est l'heure réelle du message retrouvé dans Gmail (internalDate), plus l'instant de la réconciliation.
const partiApres = (alias: string, depuis: SQL): SQL =>
  sql`${sql.raw(`"${alias}"."statut" = 'envoye' and coalesce("${alias}"."envoye_le", "${alias}"."cree_le")`)} > ${depuis}`;

// Dossiers qui contiennent le fil (dossiers_fils), clos compris.
const sqlDossiersDuFil = (fil: SQL): SQL => sql`select "fr_df"."dossier_id" from "dossiers_fils" as "fr_df" where "fr_df"."fil_id" = ${fil}`;

// Dossier d'un envoi automatique : envois.dossier_id, sinon celui de sa décision (même règle que requeteFaitsFreresDeLEnvoi).
const dossierDeLEnvoi = (a: string): SQL =>
  sql.raw(`coalesce("${a}"."dossier_id", (select "fr_ed"."dossier_id" from "decisions" as "fr_ed" where "fr_ed"."id" = "${a}"."decision_id"))`);

// Lignes (envois, envois_manuels) qui comptent pour `fil` (contre-revue L14, lien SYMÉTRIQUE) : celles des fils frères, ET celles d'un autre fil
// portées par un dossier qui contient `fil` (dossier_id). Sans la seconde, B (dossier clos D1 {A, B}) voit A, mais A, rattaché depuis à D2,
// ne voit pas la réponse écrite sur B depuis la fiche D1 : deux réponses. Les propres lignes du fil n'y sont jamais (règle du fil, à part).
function sqlLignesLiees(alias: string, dossierLigne: SQL, fil: SQL, freres: SQL, dossiers: SQL): SQL {
  const filLigne = sql.raw(`"${alias}"."fil_id"`);
  return sql`(${filLigne} in (${freres}) or (${dossierLigne} in (${dossiers}) and ${filLigne} <> ${fil}))`;
}

// Faits des frères, en colonnes : les fils à relire dans Gmail (frères, plus les fils des lignes liées en cours ou parties), les statuts en
// cours (envois automatiques, lignes manuelles liées, tickets F1 nés d'une décision d'un frère), les dossiers des lignes liées `ambigu` (où se
// trouve la levée) et une réponse liée partie après `depuis` (null : non demandé). Une requête, lue par toutes les gardes ; la règle est dans
// motifFreres. Les tickets F1 restent ceux des frères (garde `relance` seule).
export function sqlFaitsFreres(fil: SQL, dossier: SQL | null, depuis: SQL | null): SQL {
  const freres = sqlFilsFreres(fil, dossier);
  const dossiers = sqlDossiersDuFil(fil);
  const auto = (a: string) => sqlLignesLiees(a, dossierDeLEnvoi(a), fil, freres, dossiers);
  const manuel = (a: string) => sqlLignesLiees(a, sql.raw(`"${a}"."dossier_id"`), fil, freres, dossiers);
  const parti = depuis === null ? sql`false` : sql`(exists (select 1 from "envois" as "fr_p" where ${auto('fr_p')} and ${partiApres('fr_p', depuis)})
    or exists (select 1 from "envois_manuels" as "fr_q" where ${manuel('fr_q')} and ${partiApres('fr_q', depuis)}))`;
  return sql`array(select "fr_u"."f" from (${freres}
    union select "fr_le"."fil_id" from "envois" as "fr_le" where ${auto('fr_le')} and "fr_le"."statut" in (${liste([...ENVOIS_AUTO_EN_ATTENTE, 'envoye'])})
    union select "fr_lm"."fil_id" from "envois_manuels" as "fr_lm" where ${manuel('fr_lm')} and "fr_lm"."statut" in (${liste([...STATUTS_MANUEL_BLOQUANT, 'envoye'])})
  ) as "fr_u"("f") order by 1) as "fr_fils",
  array(select "fr_e"."statut" from "envois" as "fr_e" where ${auto('fr_e')} and "fr_e"."statut" in (${liste(ENVOIS_AUTO_EN_ATTENTE)})) as "fr_autos",
  array(select "fr_m"."statut" from "envois_manuels" as "fr_m" where ${manuel('fr_m')} and "fr_m"."statut" in (${liste(STATUTS_MANUEL_BLOQUANT)})) as "fr_manuels",
  array(select "fr_t"."statut" from "tickets" as "fr_t" inner join "decisions" as "fr_d" on "fr_d"."id" = "fr_t"."decision_id"
    where "fr_d"."fil_id" in (${freres}) and "fr_t"."code_action" = 'F1' and "fr_t"."statut" in (${liste(TICKETS_F1_BLOQUANTS)})) as "fr_tickets",
  array(select "fr_v"."d" from (select ${dossierDeLEnvoi('fr_ae')} as "d" from "envois" as "fr_ae" where ${auto('fr_ae')} and "fr_ae"."statut" = 'ambigu'
    union select "fr_am"."dossier_id" from "envois_manuels" as "fr_am" where ${manuel('fr_am')} and "fr_am"."statut" = 'ambigu') as "fr_v"
    where "fr_v"."d" is not null order by 1) as "fr_ambigus",
  ${parti} as "fr_parti"`;
}

export interface FaitsFreres {
  fils: string[]; // à relire dans Gmail
  ambigus: number[]; // dossiers qui portent une ligne liée `ambigu` (la fiche y renvoie : la levée s'y fait)
  autos: StatutEnvoi[];
  manuels: StatutEnvoiManuel[];
  ticketsF1: StatutTicket[];
  parti: boolean;
}

const tableau = <T extends string>(v: unknown): T[] => (Array.isArray(v) ? v.map(String) as T[] : typeof v === 'string' ? v.replace(/^\{|\}$/g, '').split(',').filter((x) => x !== '') as T[] : []);
const vrai = (v: unknown): boolean => v === true || v === 't';

export function faitsDe(r: Record<string, unknown>): FaitsFreres {
  return { fils: tableau(r.fr_fils), ambigus: tableau(r.fr_ambigus).map(Number), autos: tableau(r.fr_autos), manuels: tableau(r.fr_manuels), ticketsF1: tableau(r.fr_tickets), parti: vrai(r.fr_parti) };
}

export type GardeFreres = 'manuel' | 'relance' | 'automatique' | 'manuel_passage';
export type MotifFreres = 'reponse_en_cours_autre_fil' | 'reponse_deja_partie_autre_fil' | 'reponse_auto_autre_fil' | 'reponse_incertaine_autre_fil';
const incertain = (s: string): boolean => (INCERTAINS as readonly string[]).includes(s);

// LA règle du dossier (voir le principe en tête de section). Ordre : en cours, puis parti.
export function motifFreres(f: FaitsFreres, garde: GardeFreres): MotifFreres | null {
  if (garde === 'manuel_passage') {
    if (f.autos.some(incertain)) return 'reponse_auto_autre_fil';
    if (f.manuels.some(incertain)) return 'reponse_incertaine_autre_fil';
  } else if (garde === 'automatique') {
    if (f.manuels.length > 0 || f.autos.some(incertain)) return 'reponse_en_cours_autre_fil';
  } else if (f.autos.length > 0 || f.manuels.length > 0 || (garde === 'relance' && f.ticketsF1.length > 0)) return 'reponse_en_cours_autre_fil';
  return f.parti ? 'reponse_deja_partie_autre_fil' : null;
}

const iso = (d: Date): SQL => sql`${d.toISOString()}::timestamptz`;

// Faits des frères d'un fil, pour une demande sur le dossier `dossierId` (null : le dossier courant seul), réponse partie après `depuis` (null : non lue).
export async function lireFaitsFreres(db: Pick<Db, 'execute'>, filId: string, dossierId: number | null, depuis: Date | null): Promise<FaitsFreres> {
  const fil = sql`${filId}`;
  const [r] = await db.execute(sql`select ${sqlFaitsFreres(fil, dossierId === null ? null : sql`${dossierId}::integer`, depuis === null ? null : iso(depuis))}`);
  return faitsDe((r ?? {}) as Record<string, unknown>);
}

// Page dossier et application : une réponse en cours sur un fil frère, pour la garde `garde` (message manuel par défaut).
export async function reponseEnCoursAutreFil(db: Pick<Db, 'execute'>, filId: string, dossierId: number | null, garde: GardeFreres = 'manuel'): Promise<boolean> {
  return motifFreres(await lireFaitsFreres(db, filId, dossierId, null), garde) !== null;
}

// Module d'écriture, envoi automatique (jobs/actions.ts, executerUn) : frères du dossier de l'envoi (envois.dossier_id, puis celui de la décision)
// et du dossier courant du fil ; `depuis` = date du message de la cliente auquel cet envoi répond (revue L12, P1). null : ligne inconnue.
export function requeteFaitsFreresDeLEnvoi(id: number, depuis: Date): SQL {
  const fil = sql`"fr_env"."fil_id"`;
  return sql`select ${sqlFaitsFreres(fil, sql`coalesce("fr_env"."dossier_id", "fr_dec"."dossier_id")`, iso(depuis))}
from "envois" as "fr_env" inner join "decisions" as "fr_dec" on "fr_dec"."id" = "fr_env"."decision_id" where "fr_env"."id" = ${id}`;
}
export async function faitsFreresDeLEnvoi(db: Pick<Db, 'execute'>, id: number, depuis: Date): Promise<FaitsFreres | null> {
  const [r] = await db.execute(requeteFaitsFreresDeLEnvoi(id, depuis));
  return r === undefined ? null : faitsDe(r as Record<string, unknown>);
}

// Module d'écriture, envoi manuel (executerUnManuel) : frères du dossier de la ligne (envois_manuels.dossier_id) et du dossier courant du fil.
export function requeteFaitsFreresDuManuel(id: number, depuis: Date): SQL {
  const fil = sql`"fr_man"."fil_id"`;
  return sql`select ${sqlFaitsFreres(fil, sql`"fr_man"."dossier_id"`, iso(depuis))} from "envois_manuels" as "fr_man" where "fr_man"."id" = ${id}`;
}
export async function faitsFreresDuManuel(db: Pick<Db, 'execute'>, id: number, depuis: Date): Promise<FaitsFreres | null> {
  const [r] = await db.execute(requeteFaitsFreresDuManuel(id, depuis));
  return r === undefined ? null : faitsDe(r as Record<string, unknown>);
}

// S4-HUMAIN-SANS-NUMERO-DECISION (décision par délégation, docs/decisions-delegation.md) : les fils de la MÊME cliente (même demandeur haché que la ligne d'envoi)
// que l'équipe a repris sans qu'ils citent aucun n° (décision `fil_humain`, aucun n° extrait), décidés depuis `depuis`, rattachés ou non au dossier du fil de
// la ligne. Corrections de la vague 5 (décision par délégation, à vérifier par Simon) : une seule ancre, la fenêtre, pour les deux voies ; un fil repris rattaché au
// même dossier n'est plus laissé à la seule règle du dossier, qui ne compte que les réponses postérieures au message de la cliente (sinon la réponse automatique
// partait quand l'équipe avait répondu juste avant). store/dossiers.ts ne rattache jamais sur le seul demandeur : cette lecture ne crée aucun lien,
// elle ne sert qu'à relire ces fils dans Gmail (jobs/actions.ts) et à retenir la réponse automatique si l'équipe y a déjà répondu. null : ligne inconnue.
export function requeteFilsReprisSansNumero(id: number, depuis: Date): SQL {
  return sql`select distinct "rs_d"."fil_id" as "fil_id" from "envois" as "rs_e"
    inner join "decisions" as "rs_d" on "rs_d"."demandeur_hache" = "rs_e"."demandeur_hache" and "rs_d"."fil_id" <> "rs_e"."fil_id"
    where "rs_e"."id" = ${id} and "rs_e"."demandeur_hache" is not null and "rs_d"."motif" in ('fil_humain', 'relance_dossier_suivi') and cardinality("rs_d"."numeros_extraits") = 0
      and "rs_d"."decide_le" >= ${iso(depuis)}
    order by 1`;
}
export async function filsReprisSansNumero(db: Pick<Db, 'execute'>, id: number, depuis: Date): Promise<string[]> {
  return (await db.execute(requeteFilsReprisSansNumero(id, depuis))).map((r) => String((r as Record<string, unknown>).fil_id));
}

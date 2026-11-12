// Relance du flux pour un fil (lot L7a, docs/application.md §3) : lectures en base des blocages « jamais deux réponses », communes à l'application
// (avant de lancer) et au passage `fil` (avant de décider). Requêtes seules (non exécutées tant qu'on ne les attend pas) : les tests lisent leur SQL.
// La règle (quel blocage refuse, avec quel motif) est dans jobs/relance-fil.ts.
// Lot L12 : « jamais deux réponses » vaut pour le DOSSIER. Les fils frères d'un fil sont les autres fils d'UN dossier (dossiers_fils) : celui
// de la demande ou de la ligne, sinon le dossier courant du fil ; jamais tous les dossiers où le fil est lié (un ancien dossier clos relie
// des fils qui ont rouvert chacun le leur, store/dossiers.ts), jamais ceux du même demandeur : deux commandes = deux dossiers = deux réponses (Simon, 2026-11-11). Une seule définition
// (sqlFilsFreres), lue par l'application (envoi manuel, relance, aperçu d'une campagne), le passage `fil` et le module d'écriture.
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
  // Lot L12 : un fil frère (même dossier) a une réponse en cours (sqlReponseEnCoursAutreFil). Toujours rempli par lireBlocagesRelance ;
  // optionnel pour les doublures des tests de l'application.
  autreFil?: boolean;
}

// Fils frères : ceux du dossier courant du fil, la même lecture pour l'application et pour la garde du passage `fil` (qui ne connaît que le fil ;
// la re-décision se rattache à ce dossier, store/dossiers.ts).
export async function lireBlocagesRelance(db: Pick<Db, 'select' | 'execute'>, filId: string): Promise<BlocagesRelance> {
  const [autos, manuels, ticketsF1, autreFil] = await Promise.all([
    requeteAutosBloquantsDuFil(db, filId), requeteManuelsBloquantsDuFil(db, filId), requeteTicketsF1BloquantsDuFil(db, filId), reponseEnCoursAutreFil(db, filId, null),
  ]);
  return { autos: autos.map((r) => r.statut), manuels: manuels.map((r) => r.statut), ticketsF1: ticketsF1.map((r) => r.statut), autreFil };
}

// --- Fils frères (lot L12) ---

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

// Les autres fils du dossier `dossier`. `fil`, `dossier` : colonnes qualifiées (corrélées) ou valeurs en paramètre. Un dossier null ne rendrait
// aucun frère (garde éteinte) : les appelants passent toujours un coalesce qui finit par sqlDossierCourant.
export function sqlFilsFreres(fil: SQL, dossier: SQL): SQL {
  return sql`select "fr_b"."fil_id" from "dossiers_fils" as "fr_b" where "fr_b"."dossier_id" = ${dossier} and "fr_b"."fil_id" <> ${fil}`;
}
const dossierOuCourant = (fil: SQL, dossier: number | null): SQL => (dossier === null ? sqlDossierCourant(fil) : sql`${dossier}::integer`);

// Instant d'un envoi parti : envoye_le, sinon cree_le (même convention que store/db.ts, instantEnvoi).
const partiApres = (alias: string, depuis: SQL): SQL =>
  sql`${sql.raw(`"${alias}"."statut" = 'envoye' and coalesce("${alias}"."envoye_le", "${alias}"."cree_le")`)} > ${depuis}`;

// Une réponse (envoi automatique ou message manuel) partie sur un fil frère après `depuis` : la date du message de la cliente auquel on répond
// (revue L12, P1 : la règle de controlerFilManuel, `reponse_deja_partie`, portée au dossier ; jamais la création de la ligne ni la décision).
export function sqlReponsePartieAutreFil(freres: SQL, depuis: SQL): SQL {
  return sql`(exists (select 1 from "envois" as "fr_p" where "fr_p"."fil_id" in (${freres}) and ${partiApres('fr_p', depuis)})
    or exists (select 1 from "envois_manuels" as "fr_q" where "fr_q"."fil_id" in (${freres}) and ${partiApres('fr_q', depuis)}))`;
}

// Réponse en cours sur un fil frère : envoi automatique planifie, prevu ou ambigu ; ligne manuelle en attente ou ambigu ; ticket F1 prevu ou ambigu.
// Mêmes listes que les blocages du fil lui-même (ci-dessus).
export function sqlReponseEnCoursAutreFil(fil: SQL, dossier: SQL): SQL {
  const freres = sqlFilsFreres(fil, dossier);
  return sql`(exists (select 1 from "envois" as "fr_e" where "fr_e"."fil_id" in (${freres}) and "fr_e"."statut" in (${liste(ENVOIS_AUTO_EN_ATTENTE)}))
    or exists (select 1 from "envois_manuels" as "fr_m" where "fr_m"."fil_id" in (${freres}) and "fr_m"."statut" in (${liste(STATUTS_MANUEL_BLOQUANT)}))
    or exists (select 1 from "tickets" as "fr_t" inner join "decisions" as "fr_d" on "fr_d"."id" = "fr_t"."decision_id"
      where "fr_d"."fil_id" in (${freres}) and "fr_t"."code_action" = 'F1' and "fr_t"."statut" in (${liste(TICKETS_F1_BLOQUANTS)})))`;
}

const vrai = (v: unknown): boolean => v === true || v === 't';

// `dossierId` : le dossier de la demande (envoi manuel, page dossier) ; null : le dossier courant du fil (relance).
export async function reponseEnCoursAutreFil(db: Pick<Db, 'execute'>, filId: string, dossierId: number | null): Promise<boolean> {
  const fil = sql`${filId}`;
  const [r] = await db.execute(sql`select ${sqlReponseEnCoursAutreFil(fil, dossierOuCourant(fil, dossierId))} as "bloque"`);
  return vrai((r as Record<string, unknown> | undefined)?.bloque);
}

// Application (preparerEnvoiManuel, après la lecture du fil) : une réponse est partie sur un autre fil du dossier après le message de la cliente.
export async function reponsePartieAutreFil(db: Pick<Db, 'execute'>, filId: string, dossierId: number, depuis: Date): Promise<boolean> {
  const fil = sql`${filId}`;
  const [r] = await db.execute(sql`select ${sqlReponsePartieAutreFil(sqlFilsFreres(fil, dossierOuCourant(fil, dossierId)), sql`${depuis.toISOString()}::timestamptz`)} as "parti"`);
  return vrai((r as Record<string, unknown> | undefined)?.parti);
}

// Module d'écriture, envoi automatique (jobs/actions.ts, executerUn), juste avant l'intention : une réponse est en cours sur un fil frère (ligne
// manuelle en attente ou ambiguë, envoi automatique prevu ou ambigu), ou partie après le message de la cliente auquel cet envoi répond (`depuis`,
// date du message relu ; revue L12, P1). Un envoi automatique frère `planifie` ne bloque pas : le premier qui part annule l'autre. Fils frères : ceux
// du dossier de l'envoi (envois.dossier_id, puis celui de la décision, puis le dossier courant du fil). Rend aussi ces fils, pour les relire dans
// Gmail (réponse de l'équipe tapée dans Gmail).
export type MotifAutreFil = 'reponse_en_cours_autre_fil' | 'reponse_deja_partie_autre_fil';
export function requeteReponseAutreFilDeLEnvoi(id: number, depuis: Date): SQL {
  const fil = sql`"fr_env"."fil_id"`;
  const freres = sqlFilsFreres(fil, sql`coalesce("fr_env"."dossier_id", "fr_dec"."dossier_id", ${sqlDossierCourant(fil)})`);
  return sql`select array(${freres}) as "fils",
  case
    when exists (select 1 from "envois_manuels" as "fr_m" where "fr_m"."fil_id" in (${freres}) and "fr_m"."statut" in (${liste(STATUTS_MANUEL_BLOQUANT)}))
      or exists (select 1 from "envois" as "fr_e" where "fr_e"."fil_id" in (${freres}) and "fr_e"."statut" in (${liste(INCERTAINS)}))
      then 'reponse_en_cours_autre_fil'
    when ${sqlReponsePartieAutreFil(freres, sql`${depuis.toISOString()}::timestamptz`)} then 'reponse_deja_partie_autre_fil'
  end as "motif"
from "envois" as "fr_env" inner join "decisions" as "fr_dec" on "fr_dec"."id" = "fr_env"."decision_id"
where "fr_env"."id" = ${id}`;
}

const tableau = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.replace(/^\{|\}$/g, '').split(',').filter((x) => x !== '') : []);

export async function reponseAutreFilDeLEnvoi(db: Pick<Db, 'execute'>, id: number, depuis: Date): Promise<{ motif: MotifAutreFil | null; fils: string[] } | null> {
  const [r] = await db.execute(requeteReponseAutreFilDeLEnvoi(id, depuis));
  if (r === undefined) return null;
  const l = r as Record<string, unknown>;
  return { motif: (l.motif as MotifAutreFil | null) ?? null, fils: tableau(l.fils) };
}

// Module d'écriture, envoi manuel (executerUnManuel), juste avant l'intention. Le geste humain l'emporte sur un envoi automatique frère encore
// `planifie` : le manuel part (traiterManuels passe avant executerDus), puis executerUn annule l'automatique avec exception. Refus seulement quand
// l'autre réponse est peut-être déjà partie : envoi automatique frère prevu ou ambigu (`reponse_auto_autre_fil`), ligne manuelle frère prevu ou ambigu
// (`reponse_incertaine_autre_fil`), ou envoi (automatique ou manuel) frère parti après le message de la cliente auquel cette ligne répond (`depuis`,
// relu dans le fil ; revue L12, P1) : `reponse_deja_partie_autre_fil` (deux onglets, deux fils : la plus ancienne ligne part la première, la
// suivante est annulée). Fils frères : ceux du dossier de la ligne (envois_manuels.dossier_id, sinon le dossier courant du fil).
export type MotifAutreFilManuel = 'reponse_auto_autre_fil' | 'reponse_incertaine_autre_fil' | 'reponse_deja_partie_autre_fil';
export function requeteReponseAutreFilDuManuel(id: number, depuis: Date): SQL {
  const fil = sql`"fr_man"."fil_id"`;
  const freres = sqlFilsFreres(fil, sql`coalesce("fr_man"."dossier_id", ${sqlDossierCourant(fil)})`);
  return sql`select case
    when exists (select 1 from "envois" as "fr_e" where "fr_e"."fil_id" in (${freres}) and "fr_e"."statut" in (${liste(INCERTAINS)})) then 'reponse_auto_autre_fil'
    when exists (select 1 from "envois_manuels" as "fr_m" where "fr_m"."fil_id" in (${freres}) and "fr_m"."statut" in (${liste(INCERTAINS)})) then 'reponse_incertaine_autre_fil'
    when ${sqlReponsePartieAutreFil(freres, sql`${depuis.toISOString()}::timestamptz`)} then 'reponse_deja_partie_autre_fil'
  end as "motif"
from "envois_manuels" as "fr_man" where "fr_man"."id" = ${id}`;
}

export async function reponseAutreFilDuManuel(db: Pick<Db, 'execute'>, id: number, depuis: Date): Promise<MotifAutreFilManuel | null> {
  const [r] = await db.execute(requeteReponseAutreFilDuManuel(id, depuis));
  return ((r as Record<string, unknown> | undefined)?.motif as MotifAutreFilManuel | null | undefined) ?? null;
}

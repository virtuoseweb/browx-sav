// Relances des réclamations Futurlog (décision de Brow.X du 2026-11-30, migration 0076, core/relance-futurlog.ts) : lectures et écritures en base de
// l'exécuteur (jobs/actions.ts relancerFuturlog) et de la vue du dossier. Aucun appel externe ici : la relance réelle (ReplySupportRequest) est faite
// par jobs/actions.ts seul, entre la réservation (ligne `prevu`, sous verrou du ticket) et l'issue (`envoyee`, `ambigu`, `echec`, avec son exception
// dans la même transaction). Aucun texte : code du modèle, empreinte, LogId.
import { and, asc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { CODES_TICKET_RELANCE, etatRelance, reglagesRelanceDeValeurs, relanceDue, CLES_RELANCE_FUTURLOG } from '../core/relance-futurlog.ts';
import type { CodeRelance, EtatRelance, FaitsRelance, LigneRelance, MotifSansRelance, Piste, ReglagesRelance, StatutRelance, VerdictRelance } from '../core/relance-futurlog.ts';
import { ticketSansReponseSql } from './conversations.ts';
import { ecrireDecision } from './db.ts';
import type { Db, DecisionEntree } from './db.ts';
import { closEnSql } from './dossiers.ts';
import { decisions, dossiers, fils, parametres, relancesFuturlog, tickets } from './schema.ts';
import { conversations } from './schema-conversations.ts';

type Lecteur = Pick<Db, 'select'>;

// Réglages relus à chaque usage (jamais gardés) ; une valeur illisible coupe la relance (core/relance-futurlog.ts reglagesRelanceDeValeurs).
export async function lireReglagesRelance(db: Lecteur): Promise<ReglagesRelance> {
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, [...CLES_RELANCE_FUTURLOG]));
  const par = new Map(lignes.map((l) => [l.cle, l.valeur]));
  return reglagesRelanceDeValeurs((cle) => par.get(cle) ?? null);
}

// Tickets candidats : F1, F2, F3 `cree`, n° Futurlog connu, rattachés à un dossier. La règle tranche ensuite ticket par ticket.
export async function ticketsARelancer(db: Lecteur): Promise<number[]> {
  const l = await db.select({ id: tickets.id }).from(tickets)
    .where(and(inArray(tickets.codeAction, [...CODES_TICKET_RELANCE]), eq(tickets.statut, 'cree'), isNotNull(tickets.ticketFuturlog), isNotNull(tickets.dossierId)))
    .orderBy(asc(tickets.id));
  return l.map((x) => x.id);
}

export interface ContexteLecture {
  mailsLus: boolean; // lecture Gmail du passage complète (bilan du passage)
  depuis: Date; // début du passage : la ligne du portail doit avoir été relevée depuis
  maintenant: Date;
}
export interface FaitsTicketRelance extends FaitsRelance {
  id: number;
  commande: string;
  dossierId: number;
  decisionId: number;
  filId: string;
  demandeurHache: string | null;
  codeAction: 'F1' | 'F2' | 'F3';
}

// « Futurlog a répondu » : la règle de mailDepuis (store/db.ts requeteReclamationsOuvertes), datée : dernier e-mail de Futurlog sur ce n° hors accusé
// `recue`, ou dernier message public du portail écrit par Futurlog. La borne (dernier envoi du service) est appliquée par la règle pure.
const reponseLeSql = sql<Date | null>`greatest(
  (select max(m."recu_le") from "mails_futurlog" m where m."dossier_id" = ${tickets.dossierId} and m."ticket_futurlog" = ${tickets.ticketFuturlog} and m."statut" <> 'recue'),
  (select p."dernier_message_le" from "tickets_portail" p where p."ticket_futurlog" = ${tickets.ticketFuturlog} and p."dernier_auteur" = 'futurlog'))`;

async function faitsDuTicket(db: Lecteur, id: number, c: ContexteLecture): Promise<FaitsTicketRelance | null> {
  // Portail lisible pour CE ticket : relevé à ce passage et détail à jour (le relevé lit 30 détails au plus ; un détail en retard ne dit rien du
  // dernier message). Portail coupé, sans identifiants ou en panne : ligne non relevée, donc illisible.
  const portailLu = sql<boolean>`exists (select 1 from "tickets_portail" p where p."ticket_futurlog" = ${tickets.ticketFuturlog} and p."releve_le" >= ${c.depuis.toISOString()}::timestamptz and p."detail_maj_le" = p."maj_le")`;
  const [t] = await db.select({
    id: tickets.id, code: tickets.codeAction, statut: tickets.statut, ticketFuturlog: tickets.ticketFuturlog, creeLe: tickets.creeLe, commande: tickets.commande,
    dossierId: tickets.dossierId, decisionId: tickets.decisionId, filId: decisions.filId, demandeurHache: decisions.demandeurHache,
    reponseLe: reponseLeSql.mapWith((v: string | Date | null) => (v === null ? null : new Date(v))),
    ouvert: sql<boolean>`${sql.raw(ticketSansReponseSql('tickets'))}`,
    clos: closEnSql(c.maintenant),
    humain: sql<boolean>`coalesce(${fils.etat} = 'HUMAIN', false)`,
    gelee: sql<boolean>`coalesce(${conversations.gelee}, false)`,
    portailLu,
  }).from(tickets)
    .innerJoin(decisions, eq(decisions.id, tickets.decisionId))
    .innerJoin(dossiers, eq(dossiers.id, tickets.dossierId))
    .leftJoin(fils, eq(fils.id, decisions.filId))
    .leftJoin(conversations, eq(conversations.dossierId, tickets.dossierId))
    .where(eq(tickets.id, id));
  if (t === undefined || t.dossierId === null || !(CODES_TICKET_RELANCE as readonly string[]).includes(t.code)) return null;
  const lignes = await db.select({ rang: relancesFuturlog.rang, statut: relancesFuturlog.statut, le: relancesFuturlog.creeLe }).from(relancesFuturlog)
    .where(eq(relancesFuturlog.ticketId, id)).orderBy(asc(relancesFuturlog.id));
  return {
    id: t.id, code: t.code, codeAction: t.code as FaitsTicketRelance['codeAction'], statut: t.statut, ticketFuturlog: t.ticketFuturlog, creeLe: t.creeLe, commande: t.commande,
    dossierId: t.dossierId, decisionId: t.decisionId, filId: t.filId, demandeurHache: t.demandeurHache,
    relances: lignes as LigneRelance[], reponseLe: t.reponseLe, reglee: t.ouvert !== true, dossierClos: t.clos === true,
    gele: t.humain === true || t.gelee === true, sourceLisible: c.mailsLus && t.portailLu === true,
  };
}

// Lecture sans verrou (tri des candidats avant le rendu, vue du dossier).
export const faitsRelanceDuTicket = (db: Lecteur, id: number, c: ContexteLecture): Promise<FaitsTicketRelance | null> => faitsDuTicket(db, id, c);

export interface DemandeReservation extends ContexteLecture {
  piste: Piste;
  reglages: ReglagesRelance; // relus juste avant par l'appelant
  passageId: number;
  codeModele: CodeRelance;
  modeleEmpreinte: string;
}
export type ReservationRelance =
  | { issue: 'reservee'; id: number; rang: number; faits: FaitsTicketRelance }
  | { issue: 'refus'; verdict: VerdictRelance | null }
  | { issue: 'pris' };

// Réservation sous verrou du ticket : faits relus dans une instruction À PART après le verrou (READ COMMITTED : une instruction qui a attendu le verrou
// garde l'instantané d'avant l'attente, store/suivi-reclamation.ts reglerReclamation), règle rejouée, puis la ligne (`prevu` ou `simulee`) au rang de la
// règle. Clé (ticket, piste, rang) déjà prise : `pris` (un autre passage l'a faite), rien n'est écrit.
export async function reserverRelance(db: Db, ticketId: number, d: DemandeReservation): Promise<ReservationRelance> {
  return db.transaction(async (tx) => {
    const [verrou] = await tx.select({ id: tickets.id }).from(tickets).where(eq(tickets.id, ticketId)).for('update');
    if (verrou === undefined) return { issue: 'refus', verdict: null } as const;
    const faits = await faitsDuTicket(tx, ticketId, d);
    if (faits === null) return { issue: 'refus', verdict: null } as const;
    const verdict = relanceDue(faits, d.reglages, d.piste, d.maintenant);
    if (!verdict.relancer) return { issue: 'refus', verdict } as const;
    const statut: StatutRelance = d.piste === 'simulee' ? 'simulee' : 'prevu';
    const [l] = await tx.insert(relancesFuturlog).values({
      ticketId, rang: verdict.rang, simulee: d.piste === 'simulee', passageId: d.passageId, codeModele: d.codeModele, statut, modeleEmpreinte: d.modeleEmpreinte,
      creeLe: d.maintenant, resultatLe: d.piste === 'simulee' ? d.maintenant : null,
    }).onConflictDoNothing({ target: [relancesFuturlog.ticketId, relancesFuturlog.simulee, relancesFuturlog.rang] }).returning({ id: relancesFuturlog.id });
    if (l === undefined) return { issue: 'pris' } as const;
    return { issue: 'reservee', id: l.id, rang: verdict.rang, faits } as const;
  });
}

export interface IssueRelance { statut: 'envoyee' | 'ambigu' | 'echec'; detail: string | null; logId: string | null; le: Date }
// Issue d'une relance réelle `prevu` ; l'exception éventuelle (ambigu, refus) dans la MÊME transaction : une issue sans exception ne serait jamais reprise.
export async function issueRelance(db: Db, id: number, issue: IssueRelance, exception?: DecisionEntree): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(relancesFuturlog).set({ statut: issue.statut, detail: issue.detail?.slice(0, 200) ?? null, logId: issue.logId, resultatLe: issue.le })
      .where(and(eq(relancesFuturlog.id, id), eq(relancesFuturlog.statut, 'prevu')));
    if (exception !== undefined) await ecrireDecision(tx, exception);
  });
}

// Relances `prevu` d'un AUTRE passage (processus coupé pendant l'appel) : issue inconnue, `ambigu`, jamais rejouée ; une exception urgente par relance.
export async function relancesAReconcilier(db: Lecteur, passageId: number) {
  return db.select({ id: relancesFuturlog.id, ticketId: relancesFuturlog.ticketId, rang: relancesFuturlog.rang, filId: decisions.filId, demandeurHache: decisions.demandeurHache })
    .from(relancesFuturlog).innerJoin(tickets, eq(tickets.id, relancesFuturlog.ticketId)).innerJoin(decisions, eq(decisions.id, tickets.decisionId))
    .where(and(eq(relancesFuturlog.statut, 'prevu'), ne(relancesFuturlog.passageId, passageId))).orderBy(asc(relancesFuturlog.id));
}

// Exception écrite une seule fois par clé (une version du routeur nouvelle ne la double pas) ; rend vrai si elle est écrite.
export async function exceptionUnique(db: Db, e: DecisionEntree): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`browx-sav:exception:${e.messageGmail}`}))`);
    const [deja] = await tx.select({ id: decisions.id }).from(decisions).where(eq(decisions.messageGmail, e.messageGmail)).limit(1);
    if (deja !== undefined) return false;
    await ecrireDecision(tx, e);
    return true;
  });
}

// --- Vue du dossier : relances de chaque ticket et prochaine date ---
export interface RelancesDuTicket {
  reelles: number; // envoyées ou d'issue inconnue
  simulees: number;
  derniereLe: Date | null; // dernière relance, réelle ou simulée
  prochaineLe: Date | null; // null : aucune relance prévue (coupée, réglée, répondu, plafond, bloquée, gel)
  arret: MotifSansRelance | null; // null : relance due au prochain passage
}
const ARRETS_PROVISOIRES = new Set(['trop_tot', 'samedi', 'source_illisible']);
export async function relancesDesTickets(db: Lecteur, ids: readonly number[], maintenant: Date): Promise<Map<number, RelancesDuTicket>> {
  const r = new Map<number, RelancesDuTicket>();
  if (ids.length === 0) return r;
  const reglages = await lireReglagesRelance(db);
  for (const id of ids) {
    // Vue : la source est supposée lisible (la date montrée est celle où le service regardera) ; la piste est celle qui a déjà servi, réelle d'abord.
    const f = await faitsDuTicket(db, id, { mailsLus: true, depuis: new Date(0), maintenant });
    if (f === null) continue;
    const reelles = f.relances.filter((l) => l.statut === 'envoyee' || l.statut === 'ambigu').length;
    const simulees = f.relances.filter((l) => l.statut === 'simulee').length;
    const piste: Piste = reelles > 0 || simulees === 0 ? 'reelle' : 'simulee';
    const v = relanceDue({ ...f, sourceLisible: true }, reglages, piste, maintenant);
    const e: EtatRelance = etatRelance(f, piste, reglages.delaiJours);
    const derniere = f.relances.length === 0 ? null : new Date(Math.max(...f.relances.map((l) => l.le.getTime())));
    const motif = v.relancer ? null : v.motif;
    r.set(id, { reelles, simulees, derniereLe: derniere, prochaineLe: motif === null || ARRETS_PROVISOIRES.has(motif) ? e.prochaineLe : null, arret: motif });
  }
  return r;
}

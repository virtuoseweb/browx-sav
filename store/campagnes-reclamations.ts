// Réclamation Futurlog (F1) d'une campagne `message` (L9, décision de Brow.X du 2026-12-15, voie B ; migration 0091). La case « Ouvrir aussi la
// réclamation Futurlog de chaque commande » est gardée sur la campagne ; chaque cible traitée par le clic écrit ICI une intention : la commande du
// dossier (absente : issue `sans_commande`, jamais devinée) et l'état Futurlog gardé en base à cet instant (etats_futurlog, aucun appel Futurlog depuis
// l'application), l'état de référence. Le passage `manuels` l'exécute (jobs/actions.ts, reclamationsCampagnes).
//
// Ancrage dans `tickets` (decision_id NOT NULL) : une décision `aucune_action` dédiée, de clé `campagne:<id>:<fil>:ancre` (préfixe de l'exécuteur, store/tableau.ts
// PREFIXES_EXECUTEUR, comme la trace d'un constat lu, store/constats-lus.ts), écrite dans la transaction de la réservation. Pourquoi pas une colonne nullable :
// la réconciliation d'un ticket `prevu` mort, le dossier du ticket (fermeture du dossier, réclamation ouverte), le blocage d'une relance sur le fil (aperçu des
// campagnes, relance d'un fil), les relances Futurlog tous les 4 jours, le suivi des réclamations et les enquêtes lisent tous `tickets` par une jointure INTERNE
// sur `decisions` : un F1 sans décision y disparaîtrait en silence. L'ancre les garde tous, sans les modifier. Ni envoi, ni exception, ni compte du routeur :
// route `aucune_action`, préfixe de l'exécuteur.
import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { ecrireDecision, requeteReserverTicket } from './db.ts';
import type { Db, DecisionEntree } from './db.ts';
import { campagnesReclamations, decisions, dossiers, etatsFuturlog, tickets } from './schema.ts';
import type { ExpeditionGardee, IssueReclamationCampagne } from './schema.ts';

// Sortie de l'ancre (jobs/actions.ts : aucuneActionHorsRouteur(MOTIF_ANCRE_RECLAMATION, REGLE_RECLAMATION_CAMPAGNE)) ; passée par l'exécuteur, ce module
// n'importe pas jobs/ (il est lu par l'application).
export const MOTIF_ANCRE_RECLAMATION = 'campagne_reclamation_ancree';
export const REGLE_RECLAMATION_CAMPAGNE = 'Campagne, réclamation Futurlog (Brow.X, 2026-12-15)';
export const cleAncreReclamation = (campagneId: number, filId: string): string => `campagne:${campagneId}:${filId}:ancre`;
// Clé de l'exception d'une réclamation de campagne refusée ou d'issue inconnue (une par cible).
export const cleExceptionReclamation = (campagneId: number, filId: string): string => `campagne:${campagneId}:${filId}`;

// --- Au clic (application/lib/campagnes.ts, traiterCibleMessage) ---

// Une intention par cible (unique campagne, fil) : un second clic (reprise) ne la double jamais et ne la réécrit pas. Rend l'issue posée au clic (null : à faire),
// ou 'deja' quand l'intention existait.
export async function ecrireIntentionReclamation(db: Db, c: { campagneId: number; filId: string; dossierId: number }): Promise<IssueReclamationCampagne | null | 'deja'> {
  const [d] = await db.select({ commande: dossiers.commande }).from(dossiers).where(eq(dossiers.id, c.dossierId));
  const commande = d?.commande ?? null;
  const [e] = commande === null ? [] : await db.select({ expeditions: etatsFuturlog.expeditions, vuLe: etatsFuturlog.vuLe }).from(etatsFuturlog)
    .where(eq(etatsFuturlog.commande, commande));
  const issue = commande === null ? 'sans_commande' as const : null;
  const r = await db.insert(campagnesReclamations).values({
    campagneId: c.campagneId, filId: c.filId, dossierId: c.dossierId, commande, reference: e?.expeditions ?? null, referenceVuLe: e?.vuLe ?? null, issue,
  }).onConflictDoNothing().returning({ id: campagnesReclamations.id });
  return r.length === 0 ? 'deja' : issue;
}

// --- Au passage `manuels` (jobs/actions.ts) ---

export interface IntentionReclamation {
  id: number;
  campagneId: number;
  filId: string;
  dossierId: number;
  commande: string;
  reference: ExpeditionGardee[] | null;
  demandeurHache: string | null;
}

export const LIMITE_RECLAMATIONS = 50; // une campagne : 50 cibles au plus

export async function intentionsAFaire(db: Pick<Db, 'select'>): Promise<IntentionReclamation[]> {
  const lignes = await db.select({
    id: campagnesReclamations.id, campagneId: campagnesReclamations.campagneId, filId: campagnesReclamations.filId, dossierId: campagnesReclamations.dossierId,
    commande: campagnesReclamations.commande, reference: campagnesReclamations.reference, demandeurHache: dossiers.demandeurHache,
  }).from(campagnesReclamations).innerJoin(dossiers, eq(dossiers.id, campagnesReclamations.dossierId))
    .where(isNull(campagnesReclamations.issue)).orderBy(asc(campagnesReclamations.id)).limit(LIMITE_RECLAMATIONS);
  return lignes.flatMap((l) => (l.commande === null ? [] : [{ ...l, commande: l.commande }]));
}

// Réclamation déjà là pour la commande : une ligne F1 hors `echec` (refus sûr, rien créé, reprenable), quelle que soit son origine. Jamais deux F1.
export async function reclamationDejaOuverte(db: Pick<Db, 'select'>, commande: string): Promise<boolean> {
  const r = await db.select({ id: tickets.id }).from(tickets)
    .where(and(eq(tickets.commande, commande), eq(tickets.codeAction, 'F1'), ne(tickets.statut, 'echec'))).limit(1);
  return r.length > 0;
}

// Issue sans appel, écrite une fois (seulement sur une intention encore à faire).
export function requeteIssueIntention(db: Pick<Db, 'update'>, id: number, issue: Exclude<IssueReclamationCampagne, 'reservee'>, passageId: number) {
  return db.update(campagnesReclamations).set({ issue, passageId, majLe: sql`now()` })
    .where(and(eq(campagnesReclamations.id, id), isNull(campagnesReclamations.issue))).returning({ id: campagnesReclamations.id });
}

class DejaOuverte extends Error {}

// Réservation, une transaction : l'intention verrouillée (encore à faire, sinon 'pris'), la réclamation de la commande relue (déjà là : 'deja_ouverte'), l'ancre
// (réutilisée si une réservation antérieure l'a écrite), puis la ligne `tickets` `prevu` (requeteReserverTicket : unique (commande, code), un `echec` est
// repris) et l'intention `reservee` avec son ticket. Rend l'id du ticket, à appeler UNE fois par Futurlog.
export async function reserverReclamationCampagne(
  db: Db, i: Pick<IntentionReclamation, 'id' | 'campagneId' | 'filId' | 'commande' | 'demandeurHache'>, ctx: { passageId: number; versionRouteur: string; modeleEmpreinte: string; sortieAncre: DecisionEntree['sortie'] },
): Promise<number | 'deja_ouverte' | 'pris'> {
  try {
    return await db.transaction(async (tx) => {
      const [l] = await tx.select({ issue: campagnesReclamations.issue }).from(campagnesReclamations).where(eq(campagnesReclamations.id, i.id)).for('update');
      if (l === undefined || l.issue !== null) return 'pris' as const;
      if (await reclamationDejaOuverte(tx, i.commande)) throw new DejaOuverte();
      const cle = cleAncreReclamation(i.campagneId, i.filId);
      const [ancre] = await tx.select({ id: decisions.id }).from(decisions).where(eq(decisions.messageGmail, cle)).limit(1);
      const decisionId = ancre?.id ?? await ecrireDecision(tx, {
        passageId: ctx.passageId, filId: i.filId, messageGmail: cle, versionRouteur: ctx.versionRouteur, sortie: ctx.sortieAncre,
        A: null, B: null, tokens: null, demandeurHache: i.demandeurHache, numerosExtraits: [], // jamais un n° : R4 et R11 f ne lisent pas l'ancre (revue du 2026-12-15)
      });
      const [t] = await requeteReserverTicket(tx, { passageId: ctx.passageId, decisionId, commande: i.commande, codeAction: 'F1', modeleEmpreinte: ctx.modeleEmpreinte });
      if (t === undefined) throw new DejaOuverte(); // ligne apparue entre la relecture et l'insertion : rien n'est gardé (ancre comprise)
      await tx.update(campagnesReclamations).set({ issue: 'reservee', ticketId: t.id, passageId: ctx.passageId, majLe: sql`now()` }).where(eq(campagnesReclamations.id, i.id));
      return t.id;
    });
  } catch (e) {
    if (!(e instanceof DejaOuverte)) throw e;
    return (await requeteIssueIntention(db, i.id, 'deja_ouverte', ctx.passageId)).length > 0 ? 'deja_ouverte' : 'pris';
  }
}

// Exclusion de store/db.ts requeteTicketsCreesSansEmail (écrite là, en littéraux) : un F1 de campagne n'attend pas de T2 tant que le message de la campagne existe.

// --- Page /campagnes/<id> ---

export function requeteReclamationsDeLaCampagne(db: Pick<Db, 'select'>, campagneId: number) {
  return db.select({ filId: campagnesReclamations.filId, issue: campagnesReclamations.issue, statutTicket: tickets.statut })
    // Le ticket n'est celui de la campagne que tant qu'il porte SON ancre : repris après un `echec` par une décision du routeur (même id, requeteReserverTicket),
    // il n'est plus le sien (revue du 2026-12-15) ; la cible affiche alors l'échec de sa propre tentative.
    .from(campagnesReclamations).leftJoin(tickets, and(eq(tickets.id, campagnesReclamations.ticketId),
      sql`${tickets.decisionId} = (select d.id from decisions d where d.message_gmail = 'campagne:' || ${campagnesReclamations.campagneId} || ':' || ${campagnesReclamations.filId} || ':ancre')`))
    .where(eq(campagnesReclamations.campagneId, campagneId));
}

// Issue affichée d'une réclamation : le statut de SA ligne tickets quand elle est réservée (prevu, cree, echec, ambigu), sinon l'issue de l'intention ;
// null : à faire.
export function issueReclamation(l: { issue: string | null; statutTicket: string | null }): string | null {
  return l.issue === 'reservee' ? `ticket_${l.statutTicket ?? 'echec'}` : l.issue; // sans ligne à son ancre : reprise par le routeur après un échec
}

export function reclamationsParFil(lignes: { filId: string; issue: string | null; statutTicket: string | null }[]): Map<string, string> {
  return new Map(lignes.map((l) => [l.filId, issueReclamation(l) ?? 'a_faire']));
}

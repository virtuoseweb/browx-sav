// Relance du flux pour un fil (lot L7a, docs/application.md §3) : lectures en base des blocages « jamais deux réponses », communes à l'application
// (avant de lancer) et au passage `fil` (avant de décider). Requêtes seules (non exécutées tant qu'on ne les attend pas) : les tests lisent leur SQL.
// La règle (quel blocage refuse, avec quel motif) est dans jobs/relance-fil.ts.
import { and, eq, inArray } from 'drizzle-orm';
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
}

export async function lireBlocagesRelance(db: Pick<Db, 'select'>, filId: string): Promise<BlocagesRelance> {
  const [autos, manuels, ticketsF1] = await Promise.all([
    requeteAutosBloquantsDuFil(db, filId), requeteManuelsBloquantsDuFil(db, filId), requeteTicketsF1BloquantsDuFil(db, filId),
  ]);
  return { autos: autos.map((r) => r.statut), manuels: manuels.map((r) => r.statut), ticketsF1: ticketsF1.map((r) => r.statut) };
}

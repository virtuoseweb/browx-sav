// Ce que le service attend (VUE-ATTENTES-CONVERSATION, ATTENTES-ONGLET-COHERENCE) : dossiers en attente par type, avec leur ancienneté. Module à part de
// store/conversations.ts : il lit la règle de clôture de store/dossiers.ts (closEnSql), qui importe store/conversations.ts (un import dans l'autre sens
// ferait un cycle évalué avant ses constantes).
import { and, eq, sql } from 'drizzle-orm';
import type { AttenteDe } from '../core/conversation.ts';
import type { Db } from './db.ts';
import { closEnSql } from './dossiers.ts';
import { ticketSansReponseSql } from './conversations.ts';
import { dossiersAvecFicheOuverte } from './remboursements.ts';
import { dossiers, tickets } from './schema.ts';
import { conversations } from './schema-conversations.ts';

type Lecteur = Pick<Db, 'select'>;

// Dossiers en attente, par type, avec leur ancienneté (H10 c : une attente de Futurlog est suivie, jamais relancée ni close sur la durée). Sources, dossiers
// ouverts seulement : conversations avec une attente (une réclamation ouverte compte en attente de Futurlog depuis son ouverture, même sous une question
// à la cliente), et tickets Futurlog sans réponse (`cree`, ou `prevu` et `ambigu` d'issue inconnue), qui existent avant toute conversation.
// `source` : la conversation (tranche 3c, en ombre aujourd'hui) ou un ticket Futurlog sans réponse ; `liste` : la demande du groupe « En attente de la
// cliente » de la liste (application/lib/demandes-base.ts lireAttentesDuService), ou, sur la fiche d'une cliente, sa demande « À vous de répondre » ou chez
// Futurlog (lireAttentesDeLaCliente) ; jamais produite ici.
// `fiche` (H9, tranche 5) : fiche de remboursement réelle ouverte (store/remboursements.ts), « un geste de votre équipe », sauf si la conversation de la même
// demande attend déjà l'équipe (comptée une fois).
export interface DossierEnAttente { dossierId: number; attenteDe: Exclude<AttenteDe, 'aucune'>; depuis: Date; gelee: boolean; source: 'conversation' | 'ticket' | 'fiche' | 'liste' }
// Dossier ouvert : la règle d'estClos (store/dossiers.ts closEnSql), la même que la liste des demandes (ATTENTES-ONGLET-COHERENCE) : une demande sans
// activité depuis 30 jours et sans réclamation ouverte n'attend plus rien, même si clos_le n'est pas encore écrit par le passage.
export async function dossiersEnAttente(db: Lecteur, maintenant: Date = new Date()): Promise<DossierEnAttente[]> {
  const lues = await db.select({ dossierId: conversations.dossierId, attenteDe: conversations.attenteDe, depuis: conversations.demandeLe, gelee: conversations.gelee,
    reclamationDepuis: conversations.reclamationDepuis })
    .from(conversations).innerJoin(dossiers, eq(dossiers.id, conversations.dossierId))
    .where(and(sql`not ${closEnSql(maintenant)}`, sql`(${conversations.attenteDe} <> 'aucune' or ${conversations.reclamationDepuis} is not null)`));
  const conv = lues.flatMap((c) => [
    ...(c.attenteDe !== 'aucune' && c.attenteDe !== 'futurlog' ? [{ dossierId: c.dossierId, attenteDe: c.attenteDe, depuis: c.depuis!, gelee: c.gelee }] : []),
    ...(c.reclamationDepuis !== null ? [{ dossierId: c.dossierId, attenteDe: 'futurlog', depuis: c.reclamationDepuis, gelee: c.gelee }] : []),
  ]);
  const tic = await db.select({ dossierId: tickets.dossierId, depuis: sql<Date>`min(${tickets.creeLe})`.mapWith((v: string | Date) => new Date(v)) })
    .from(tickets).innerJoin(dossiers, eq(dossiers.id, tickets.dossierId))
    // Même règle que la garde G13 (store/dossiers.ts ticketSansReponseSql) : ticket `cree` ou d'issue inconnue, sans « resolue » de SON numéro après lui.
    .where(and(sql`not ${closEnSql(maintenant)}`, sql.raw(ticketSansReponseSql('tickets'))))
    .groupBy(tickets.dossierId);
  const vus = new Set(conv.filter((c) => c.attenteDe === 'futurlog').map((c) => c.dossierId)); // une réclamation déjà vue par la conversation n'est pas comptée deux fois
  const equipe = new Set(conv.filter((c) => c.attenteDe === 'equipe').map((c) => c.dossierId));
  const fic = await dossiersAvecFicheOuverte(db);
  return [
    ...conv.map((c) => ({ dossierId: c.dossierId, attenteDe: c.attenteDe as DossierEnAttente['attenteDe'], depuis: c.depuis, gelee: c.gelee, source: 'conversation' as const })),
    ...tic.filter((t) => t.dossierId !== null && !vus.has(t.dossierId)).map((t) => ({ dossierId: t.dossierId!, attenteDe: 'futurlog' as const, depuis: t.depuis, gelee: false, source: 'ticket' as const })),
    ...fic.filter((f) => !equipe.has(f.dossierId)).map((f) => ({ dossierId: f.dossierId, attenteDe: 'equipe' as const, depuis: f.depuis, gelee: false, source: 'fiche' as const })),
  ].sort((a, b) => a.depuis.getTime() - b.depuis.getTime() || a.dossierId - b.dossierId);
}

// Regroupement pour le rapport et la vue : nombre par type et ancienneté du plus ancien, en jours entiers.
export function attentesParType(l: readonly DossierEnAttente[], maintenant: Date): { attenteDe: DossierEnAttente['attenteDe']; nombre: number; plusAncienJours: number }[] {
  const par = new Map<DossierEnAttente['attenteDe'], { nombre: number; plusAncien: number }>();
  for (const d of l) {
    const x = par.get(d.attenteDe) ?? { nombre: 0, plusAncien: maintenant.getTime() };
    par.set(d.attenteDe, { nombre: x.nombre + 1, plusAncien: Math.min(x.plusAncien, d.depuis.getTime()) });
  }
  return [...par].map(([attenteDe, x]) => ({ attenteDe, nombre: x.nombre, plusAncienJours: Math.floor((maintenant.getTime() - x.plusAncien) / 86_400_000) }))
    .sort((a, b) => a.attenteDe.localeCompare(b.attenteDe));
}

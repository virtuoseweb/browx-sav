// Lot B : date du dernier message de plusieurs demandes, en UNE requête groupée (la fiche cliente liste toutes ses demandes). Mêmes expressions que
// la liste et la page d'une demande (lib/demandes-base.ts dateDemandeEnBase / sourceDateEnBase) : la date Gmail quand elle est connue, sinon
// l'heure de lecture du service, dite « lu ». Lecture seule.
import { inArray } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { dossiers } from '../../store/schema.ts';
import { requeteTicketsDes } from '../../store/vue-client.ts';
import { dateDemandeEnBase, sourceDateEnBase } from './demandes-base.ts';
import { demandesVisibles } from './demandes-etat.ts';
import type { GroupeLu } from './demandes-etat.ts';
import { reclamationsLiees } from './echanges-cliente.ts';
import type { SourceDate } from './demandes-base.ts';

const enDate = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));

export async function dernierMessageDesDemandes(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<Map<number, { le: Date; source: SourceDate }>> {
  if (ids.length === 0) return new Map();
  const lues = await db.select({ id: dossiers.id, le: dateDemandeEnBase.mapWith(enDate), source: sourceDateEnBase }).from(dossiers).where(inArray(dossiers.id, [...ids]));
  return new Map(lues.map((l) => [l.id, { le: l.le, source: l.source }]));
}

// Réclamations Futurlog de plusieurs demandes, TOUS statuts (prevu, cree, ambigu, echec), une ligne par ticket, du plus ancien au plus récent.
// `commande` : le n° de la commande ('#15400', format de la colonne tickets.commande) ; une demande peut en citer plusieurs, un ticket est par commande.
export interface TicketLu { demande: number; commande: string; statut: string; codeAction: string; le: Date }
export async function ticketsDesDemandes(db: Pick<Db, 'select'>, ids: readonly number[]): Promise<TicketLu[]> {
  if (ids.length === 0) return [];
  const lus = await requeteTicketsDes(db, [...ids]);
  return lus.flatMap((t) => (t.dossierId === null ? [] : [{ demande: t.dossierId, commande: t.commande, statut: t.statut, codeAction: t.codeAction, le: enDate(t.creeLe) }]));
}

// La plus récente par demande (les tickets arrivent du plus ancien au plus récent : le dernier écrase). `commande` : seulement celle-là
// (page commande : jamais la réclamation d'une autre commande de la même demande) ; absente : toutes (fiche cliente).
export function derniereReclamationParDemande(tickets: readonly TicketLu[], commande?: string): Map<number, { statut: string; codeAction: string; le: Date }> {
  const par = new Map<number, { statut: string; codeAction: string; le: Date }>();
  for (const t of tickets) if (commande === undefined || t.commande === commande) par.set(t.demande, { statut: t.statut, codeAction: t.codeAction, le: t.le });
  return par;
}

// Page commande, la chaîne entière : les demandes listées par la page (demandesVisibles : un e-mail ignoré n'est ni listé ni lu) -> leurs tickets ->
// la plus récente de CETTE commande par demande -> les lignes en mots. `numero` au format de la colonne tickets.commande ('#15400'). Lecture en
// échec : aucune ligne (rien d'affirmé). La page et le test passent par cette seule fonction.
export async function reclamationsDeCommande(
  db: Pick<Db, 'select'>, demandes: readonly { id: number }[], groupes: ReadonlyMap<number, GroupeLu>, numero: string, maintenant: Date,
): Promise<{ demande: number; texte: string }[]> {
  const ids = demandesVisibles(demandes, groupes).map((d) => d.id);
  const tickets = await ticketsDesDemandes(db, ids).catch(() => null);
  return reclamationsLiees(ids, tickets === null ? null : derniereReclamationParDemande(tickets, numero), maintenant);
}

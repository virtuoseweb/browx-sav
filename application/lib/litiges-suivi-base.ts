// Lectures de l'écran « Litiges » (LITIGES-SUIVI-1223) : tickets Futurlog relevés au portail, demandes des clientes qui portent un litige, et
// côté cliente de chacun. Base seule, aucune lecture externe, aucune écriture.
import { and, asc, desc, eq, gte, inArray, ne, not, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { dossiers, ticketsPortail } from '../../store/schema.ts';
import { lireLecturesGardees } from '../../store/lectures-gardees.ts';
import { dateDemandeEnBase, exclueEnBase, groupeClienteEnBase, groupeEnBase, PAR_PAGE, sujetEnBase } from './demandes-base.ts';
import { estNonReglee } from './demandes-etat.ts';
import { cleNomCliente, nomUtilisable } from './nom-affiche.ts';
import type { GroupeDemandes } from './vocabulaire-equipe.ts';

export const JOURS_RESOLUS = 60;
// Intentions de litige : livré non reçu, erreur ou manque dans la préparation (le produit manquant en est une), produit cassé ou défectueux.
export const SUJETS_LITIGE = ['livre_non_recu', 'erreur_preparation', 'produit_defectueux'] as const;

type Lecture = Pick<Db, 'select'>;
export type TicketPortailLu = Pick<typeof ticketsPortail.$inferSelect,
  'ticketFuturlog' | 'statut' | 'commande' | 'creeLe' | 'majLe' | 'dernierMessageLe' | 'dernierAuteur' | 'dossierId'>;
export interface DemandeDuTicket { id: number; groupe: GroupeDemandes }
export interface TicketSuivi extends TicketPortailLu { demande: DemandeDuTicket | null }

const t = ticketsPortail;
const colonnes = {
  ticketFuturlog: t.ticketFuturlog, statut: t.statut, commande: t.commande, creeLe: t.creeLe, majLe: t.majLe,
  dernierMessageLe: t.dernierMessageLe, dernierAuteur: t.dernierAuteur, dossierId: t.dossierId,
};

// La plus ouverte d'abord : une cliente à qui répondre n'est jamais masquée par une ancienne demande réglée de la même commande.
const RANG: Record<GroupeDemandes, number> = { aVous: 0, aConfirmer: 1, attente: 1, traitees: 1, futurlog: 1, autre: 2, reglees: 3 };

// Le côté cliente : la classification sans Futurlog ; une demande où seul Futurlog reste attendu (liste : « À Futurlog de répondre ») n'est pas « rien ».
const coteCliente = (seule: GroupeDemandes, liste: GroupeDemandes): GroupeDemandes => (seule === 'autre' && liste === 'futurlog' ? 'futurlog' : seule);

// La demande d'un ticket : celle qu'il nomme, ou une de sa commande (même règle que ticketPortailDuDossier), e-mails ignorés exclus.
async function avecDemandes(db: Lecture, lus: readonly TicketPortailLu[], maintenant: Date): Promise<TicketSuivi[]> {
  const ids = [...new Set(lus.flatMap((x) => (x.dossierId === null ? [] : [x.dossierId])))];
  const commandes = [...new Set(lus.flatMap((x) => (x.commande === null ? [] : [x.commande])))];
  if (ids.length === 0 && commandes.length === 0) return lus.map((x) => ({ ...x, demande: null }));
  const demandes = (await db.select({ id: dossiers.id, commande: dossiers.commande, seule: groupeClienteEnBase(maintenant), liste: groupeEnBase(maintenant) }).from(dossiers)
    .where(and(not(exclueEnBase), or(ids.length === 0 ? undefined : inArray(dossiers.id, ids), commandes.length === 0 ? undefined : inArray(dossiers.commande, commandes)))))
    .map((d) => ({ id: d.id, commande: d.commande, groupe: coteCliente(d.seule, d.liste) }));
  return lus.map((x) => {
    const [d] = demandes.filter((d) => d.id === x.dossierId || (x.commande !== null && d.commande === x.commande))
      .sort((a, b) => RANG[a.groupe] - RANG[b.groupe] || Number(b.id === x.dossierId) - Number(a.id === x.dossierId) || b.id - a.id);
    return { ...x, demande: d === undefined ? null : { id: d.id, groupe: d.groupe } };
  });
}

// En attente de notre réponse d'abord, puis le plus ancien dernier message (sans message lu : la dernière mise à jour).
export const ordreTickets = (a: TicketPortailLu, b: TicketPortailLu): number =>
  Number(b.statut === 'attente_nous') - Number(a.statut === 'attente_nous')
  || (a.dernierMessageLe ?? a.majLe).getTime() - (b.dernierMessageLe ?? b.majLe).getTime()
  || Number(a.ticketFuturlog) - Number(b.ticketFuturlog);

export async function lireTicketsOuverts(db: Lecture, maintenant: Date): Promise<TicketSuivi[]> {
  const lus = await db.select(colonnes).from(t).where(ne(t.statut, 'resolu'));
  return avecDemandes(db, lus.sort(ordreTickets), maintenant);
}

// Résolus des 60 derniers jours (dernière mise à jour : le portail ne donne pas de date de résolution), les plus récents d'abord.
const resolusRecents = (maintenant: Date): SQL | undefined => and(eq(t.statut, 'resolu'), gte(t.majLe, new Date(maintenant.getTime() - JOURS_RESOLUS * 86_400_000)));

export async function compterResolus(db: Lecture, maintenant: Date): Promise<number> {
  const [l] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(t).where(resolusRecents(maintenant));
  return l?.n ?? 0;
}

export async function lireResolus(db: Lecture, maintenant: Date, page: number): Promise<TicketSuivi[]> {
  const lus = await db.select(colonnes).from(t).where(resolusRecents(maintenant)).orderBy(desc(t.majLe), asc(t.ticketFuturlog))
    .limit(PAR_PAGE).offset((page - 1) * PAR_PAGE);
  return avecDemandes(db, lus, maintenant);
}

export interface DemandeLitige { id: number; commande: string | null; client: string | null; recuLe: Date; groupe: GroupeDemandes; sujet: string | null }

const DOSSIER = '"dossiers"."id"'; // en toutes lettres : voir lib/demandes-base.ts

// Demandes encore ouvertes côté cliente avec un litige : un ticket Futurlog, un litige noté (hors « Pas un litige ») ou un sujet de litige.
export async function lireDemandesEnLitige(db: Lecture, maintenant: Date, avecLitiges: boolean): Promise<DemandeLitige[]> {
  const ticket = sql.raw(`exists (select 1 from "tickets_portail" "tl" where "tl"."dossier_id" = ${DOSSIER} or "tl"."commande" = "dossiers"."commande")`);
  const note = avecLitiges
    ? sql.raw(`exists (select 1 from "litiges_futurlog" "ll" where ("ll"."dossier_id" = ${DOSSIER} or "ll"."commande" = "dossiers"."commande") and "ll"."etat" <> 'sans_suite')`)
    : sql`false`;
  const sujet = sql`${sujetEnBase} in (${sql.raw(SUJETS_LITIGE.map((s) => `'${s}'`).join(', '))})`;
  const lues = await db.select({
    id: dossiers.id, commande: dossiers.commande, client: dossiers.demandeurHache, recuLe: dateDemandeEnBase.mapWith((v) => (v instanceof Date ? v : new Date(String(v)))),
    seule: groupeClienteEnBase(maintenant), liste: groupeEnBase(maintenant), sujet: sujetEnBase,
  }).from(dossiers).where(and(not(exclueEnBase), or(ticket, note, sujet)));
  // Ouverte : d'après la classification de la liste des demandes, et pas réglée pour la cliente (la question de Futurlog seule ne la rouvre pas).
  return lues.filter((l) => l.seule !== 'reglees' && estNonReglee(l.liste))
    .map(({ seule, liste, ...l }): DemandeLitige => ({ ...l, groupe: coteCliente(seule, liste) }))
    .sort((a, b) => RANG[a.groupe] - RANG[b.groupe] || a.recuLe.getTime() - b.recuLe.getTime() || a.id - b.id);
}

// Noms gardés en base par les autres écrans : jamais une lecture Shopify d'ici. Sans nom gardé : rien.
export async function nomsGardes(db: Lecture, empreintes: readonly (string | null)[]): Promise<Map<string, string>> {
  const uniques = [...new Set(empreintes.flatMap((e) => (e === null ? [] : [e])))];
  const gardes = await lireLecturesGardees<{ nom: string | null }>(db, uniques.map(cleNomCliente));
  return new Map(uniques.flatMap((e) => {
    const nom = gardes.get(cleNomCliente(e))?.valeur.nom;
    return nomUtilisable(nom) ? [[e, nom] as const] : [];
  }));
}

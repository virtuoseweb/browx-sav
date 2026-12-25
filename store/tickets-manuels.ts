// Messages écrits à Futurlog par l'équipe depuis le dossier (FIL-FUTURLOG-1218, migration 0094) : l'application écrit l'intention (`planifie`), le passage
// `manuels` l'envoie par l'API officielle (jobs/tickets-manuels.ts). Ordre des écritures : `en_cours` réservé AVANT l'appel (UPDATE … WHERE statut =
// 'planifie' RETURNING : deux passages ne prennent jamais la même ligne), un appel, puis l'issue. Une issue inconnue (`ambigu`) n'est jamais rejouée.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { PIECES_FUTURLOG_MAX } from '../core/pieces-futurlog.ts';
import type { PieceChoisie } from '../core/pieces-futurlog.ts';
import type { Db } from './db.ts';
import { ticketsManuels, ticketsManuelsPieces } from './schema-fils.ts';
import type { StatutTicketManuel } from './schema-fils.ts';

export const TEXTE_TICKET_MAX = 5000;
export const SUJET_TICKET_MAX = 200;

// `pieces` (PIECES-FUTURLOG-1225) : pièces de la cliente à joindre, dans l'ordre choisi.
export type DemandeTicketManuel = { dossierId: number; auteur: string; texte: string; pieces?: readonly PieceChoisie[] } & (
  | { ticketCible: string; commande?: null; sujet?: null } // réponse dans un ticket existant
  | { ticketCible?: null; commande: string; sujet: string }); // nouveau ticket lié à une commande

export type RefusTicketManuel = 'texte_vide' | 'texte_trop_long' | 'texte_caracteres' | 'sujet_vide' | 'sujet_trop_long' | 'commande_invalide' | 'ticket_invalide' | 'deja_planifie' | 'trop_de_pieces';

const CONTROLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
export function normaliserTexte(brut: string): string {
  return brut.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n').trim().normalize('NFC');
}

// Règles pures (testées sans base) : texte non vide, borné, sans caractère de contrôle ; nouveau ticket : commande « #12345 » et sujet ; réponse : n° de ticket.
export function controlerDemande(d: DemandeTicketManuel): { ok: true; texte: string; sujet: string | null } | { ok: false; code: RefusTicketManuel } {
  const texte = normaliserTexte(d.texte);
  if (texte === '') return { ok: false, code: 'texte_vide' };
  if (texte.length > TEXTE_TICKET_MAX) return { ok: false, code: 'texte_trop_long' };
  if (CONTROLE.test(texte)) return { ok: false, code: 'texte_caracteres' };
  if ((d.pieces?.length ?? 0) > PIECES_FUTURLOG_MAX) return { ok: false, code: 'trop_de_pieces' };
  if (d.ticketCible != null) return /^\d{1,12}$/.test(d.ticketCible) ? { ok: true, texte, sujet: null } : { ok: false, code: 'ticket_invalide' };
  if (!/^#\d{5}$/.test(d.commande)) return { ok: false, code: 'commande_invalide' };
  const sujet = normaliserTexte(d.sujet).replace(/\s+/g, ' ');
  if (sujet === '') return { ok: false, code: 'sujet_vide' };
  if (sujet.length > SUJET_TICKET_MAX) return { ok: false, code: 'sujet_trop_long' };
  if (CONTROLE.test(sujet)) return { ok: false, code: 'texte_caracteres' };
  return { ok: true, texte, sujet };
}

// Écrit l'intention. Un même dossier n'a jamais deux messages en attente vers le même ticket (ou deux nouveaux tickets) : double clic, ou deux équipières.
// Le message et ses pièces s'écrivent ensemble ou pas du tout : un « ci-joint » ne part jamais sans rien de joint.
export async function demanderTicketManuel(db: Pick<Db, 'transaction'>, d: DemandeTicketManuel): Promise<{ ok: true; id: number } | { ok: false; code: RefusTicketManuel }> {
  const c = controlerDemande(d);
  if (!c.ok) return c;
  const cible = d.ticketCible ?? null;
  return db.transaction(async (tx) => {
    const attente = await tx.select({ id: ticketsManuels.id }).from(ticketsManuels)
      .where(and(eq(ticketsManuels.dossierId, d.dossierId), sql`${ticketsManuels.statut} in ('planifie', 'en_cours')`,
        cible === null ? sql`${ticketsManuels.ticketCible} is null` : eq(ticketsManuels.ticketCible, cible))).limit(1);
    if (attente.length > 0) return { ok: false, code: 'deja_planifie' } as const;
    const [l] = await tx.insert(ticketsManuels).values({
      dossierId: d.dossierId, auteur: d.auteur.slice(0, 200), texte: c.texte, ticketCible: cible,
      commande: cible === null ? d.commande! : null, sujet: c.sujet,
    }).returning({ id: ticketsManuels.id });
    const pieces = d.pieces ?? [];
    if (pieces.length > 0) await tx.insert(ticketsManuelsPieces).values(pieces.map((p, i) => ({ ticketManuelId: l!.id, rang: i + 1, ...p })));
    return { ok: true, id: l!.id } as const;
  });
}

// Retrait avant le passage : seulement une ligne encore `planifie` (le passage qui l'a prise la garde). Rend vrai si la ligne est retirée.
export async function annulerTicketManuel(db: Pick<Db, 'update'>, id: number, dossierId: number, auteur: string): Promise<boolean> {
  const r = await db.update(ticketsManuels).set({ statut: 'annule', annulePar: auteur.slice(0, 200) })
    .where(and(eq(ticketsManuels.id, id), eq(ticketsManuels.dossierId, dossierId), eq(ticketsManuels.statut, 'planifie'))).returning({ id: ticketsManuels.id });
  return r.length > 0;
}

export interface TicketManuelLu {
  id: number;
  ticketCible: string | null;
  commande: string | null;
  sujet: string | null;
  texte: string;
  auteur: string;
  statut: StatutTicketManuel;
  ticketFuturlog: string | null;
  detail: string | null;
  creeLe: Date;
  envoyeLe: Date | null;
  pieces: number; // pièces jointes choisies
}

export async function ticketsManuelsDuDossier(db: Pick<Db, 'select'>, dossierId: number): Promise<TicketManuelLu[]> {
  const lignes = await db.select({
    id: ticketsManuels.id, ticketCible: ticketsManuels.ticketCible, commande: ticketsManuels.commande, sujet: ticketsManuels.sujet, texte: ticketsManuels.texte,
    auteur: ticketsManuels.auteur, statut: ticketsManuels.statut, ticketFuturlog: ticketsManuels.ticketFuturlog, detail: ticketsManuels.detail,
    creeLe: ticketsManuels.creeLe, envoyeLe: ticketsManuels.envoyeLe,
  }).from(ticketsManuels).where(eq(ticketsManuels.dossierId, dossierId)).orderBy(desc(ticketsManuels.creeLe)).limit(30);
  // Table de la migration 0106, posée par le premier passage après la mise en ligne : absente, les messages s'affichent sans leur nombre de pièces.
  const comptes = lignes.length === 0 ? [] : await db.select({ id: ticketsManuelsPieces.ticketManuelId, n: sql<number>`count(*)`.mapWith(Number) }).from(ticketsManuelsPieces)
    .where(inArray(ticketsManuelsPieces.ticketManuelId, lignes.map((l) => l.id))).groupBy(ticketsManuelsPieces.ticketManuelId).catch(() => []);
  const n = new Map(comptes.map((c) => [c.id, c.n]));
  return lignes.map((l) => ({ ...l, pieces: n.get(l.id) ?? 0 }));
}

// Passage : prend au plus `limite` lignes `planifie` (les plus anciennes), passées `en_cours` dans la même requête, avec leurs pièces dans l'ordre choisi.
export type TicketManuelPris = Omit<TicketManuelLu, 'pieces'> & { pieces: PieceChoisie[] };
export async function prendreTicketsManuels(db: Pick<Db, 'execute'>, limite: number): Promise<TicketManuelPris[]> {
  const lignes = await db.execute(sql`
    with pris as (
      update tickets_manuels set statut = 'en_cours'
      where id in (select id from tickets_manuels where statut = 'planifie' order by cree_le, id limit ${limite} for update skip locked)
      returning id, ticket_cible, commande, sujet, texte, auteur, statut, ticket_futurlog, detail, cree_le, envoye_le)
    select pris.*, (select coalesce(json_agg(json_build_object('filId', p.fil_id, 'messageGmail', p.message_gmail, 'partie', p.partie) order by p.rang), '[]'::json)
      from tickets_manuels_pieces p where p.ticket_manuel_id = pris.id) as pieces
    from pris order by pris.cree_le, pris.id`);
  return (lignes as unknown as Record<string, unknown>[]).map((r) => ({
    id: Number(r.id), ticketCible: (r.ticket_cible as string | null) ?? null, commande: (r.commande as string | null) ?? null, sujet: (r.sujet as string | null) ?? null,
    texte: String(r.texte), auteur: String(r.auteur), statut: r.statut as StatutTicketManuel, ticketFuturlog: (r.ticket_futurlog as string | null) ?? null,
    detail: (r.detail as string | null) ?? null, creeLe: new Date(r.cree_le as string), envoyeLe: r.envoye_le === null ? null : new Date(r.envoye_le as string), pieces: r.pieces as PieceChoisie[],
  }));
}

export async function issueTicketManuel(
  db: Pick<Db, 'update'>, id: number, i: { statut: 'envoye' | 'echec' | 'ambigu'; ticketFuturlog?: string | null; logId?: string | null; detail?: string | null },
): Promise<void> {
  await db.update(ticketsManuels).set({
    statut: i.statut, ticketFuturlog: i.ticketFuturlog ?? sql`${ticketsManuels.ticketFuturlog}`, logId: i.logId ?? null, detail: i.detail?.slice(0, 200) ?? null,
    envoyeLe: i.statut === 'envoye' ? sql`now()` : null,
  }).where(and(eq(ticketsManuels.id, id), eq(ticketsManuels.statut, 'en_cours')));
}

// PIECES-FUTURLOG-1225 : toutes les conversations de la cliente d'une demande (ses autres demandes comprises : elle envoie souvent ses photos à part), chacune une fois,
// avec une demande qui la porte (celle qu'on lit d'abord), écrites depuis moins de `JOURS_PIECES` jours ; les vingt plus récentes.
const JOURS_PIECES = 60;
// `commande` : celle de cette demande (null : aucune citée), pour ne cocher d'office que les pièces de la commande du ticket.
export async function filsDeLaCliente(db: Pick<Db, 'execute'>, dossierId: number): Promise<{ dossierId: number; filId: string; commande: string | null }[]> {
  const l = await db.execute(sql`
    select x.fil_id as "filId", x.dossier_id as "dossierId", x.commande from (
      select distinct on (df.fil_id) df.fil_id, df.dossier_id, d.commande, f.dernier_message_le as le
      from dossiers_fils df join dossiers d on d.id = df.dossier_id join fils f on f.id = df.fil_id
      where d.id = ${dossierId} or (d.demandeur_hache = (select demandeur_hache from dossiers where id = ${dossierId}) and f.dernier_message_le > now() - ${JOURS_PIECES} * interval '1 day')
      order by df.fil_id, (d.id = ${dossierId}) desc, d.id desc) x
    order by x.le desc nulls last limit 20`);
  return (l as unknown as { filId: string; dossierId: number; commande: string | null }[]).map((x) => ({ filId: x.filId, dossierId: Number(x.dossierId), commande: x.commande }));
}

// Pièces déjà parties par ticket (« message/partie ») ; table de la migration 0106 absente : aucune.
export async function piecesEnvoyees(db: Pick<Db, 'select'>, tickets: readonly string[]): Promise<Map<string, Set<string>>> {
  const par = new Map<string, Set<string>>();
  if (tickets.length === 0) return par;
  const l = await db.select({ ticket: ticketsManuels.ticketFuturlog, message: ticketsManuelsPieces.messageGmail, partie: ticketsManuelsPieces.partie }).from(ticketsManuelsPieces)
    .innerJoin(ticketsManuels, eq(ticketsManuels.id, ticketsManuelsPieces.ticketManuelId))
    .where(and(eq(ticketsManuels.statut, 'envoye'), inArray(ticketsManuels.ticketFuturlog, [...tickets]))).catch(() => []);
  for (const x of l) (par.get(x.ticket!) ?? par.set(x.ticket!, new Set()).get(x.ticket!)!).add(`${x.message}/${x.partie}`);
  return par;
}

// La migration 0106 est posée par le premier passage qui suit la mise en ligne : d'ici là, un message part sans pièce ou pas du tout, jamais à moitié.
export async function tablePiecesPresente(db: Pick<Db, 'execute'>): Promise<boolean> {
  const l = await db.execute(sql`select to_regclass('public.tickets_manuels_pieces') is not null as oui`);
  return (l as unknown as { oui: boolean }[])[0]?.oui === true;
}

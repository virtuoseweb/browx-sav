// Messages écrits à Futurlog par l'équipe depuis le dossier (FIL-FUTURLOG-1218, migration 0094) : l'application écrit l'intention (`planifie`), le passage
// `manuels` l'envoie par l'API officielle (jobs/tickets-manuels.ts). Ordre des écritures : `en_cours` réservé AVANT l'appel (UPDATE … WHERE statut =
// 'planifie' RETURNING : deux passages ne prennent jamais la même ligne), un appel, puis l'issue. Une issue inconnue (`ambigu`) n'est jamais rejouée.
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { ticketsManuels } from './schema-fils.ts';
import type { StatutTicketManuel } from './schema-fils.ts';

export const TEXTE_TICKET_MAX = 5000;
export const SUJET_TICKET_MAX = 200;

export type DemandeTicketManuel =
  | { dossierId: number; auteur: string; texte: string; ticketCible: string; commande?: null; sujet?: null } // réponse dans un ticket existant
  | { dossierId: number; auteur: string; texte: string; ticketCible?: null; commande: string; sujet: string }; // nouveau ticket lié à une commande

export type RefusTicketManuel = 'texte_vide' | 'texte_trop_long' | 'texte_caracteres' | 'sujet_vide' | 'sujet_trop_long' | 'commande_invalide' | 'ticket_invalide' | 'deja_planifie';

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
  if (d.ticketCible != null) return /^\d{1,12}$/.test(d.ticketCible) ? { ok: true, texte, sujet: null } : { ok: false, code: 'ticket_invalide' };
  if (!/^#\d{5}$/.test(d.commande)) return { ok: false, code: 'commande_invalide' };
  const sujet = normaliserTexte(d.sujet).replace(/\s+/g, ' ');
  if (sujet === '') return { ok: false, code: 'sujet_vide' };
  if (sujet.length > SUJET_TICKET_MAX) return { ok: false, code: 'sujet_trop_long' };
  if (CONTROLE.test(sujet)) return { ok: false, code: 'texte_caracteres' };
  return { ok: true, texte, sujet };
}

// Écrit l'intention. Un même dossier n'a jamais deux messages en attente vers le même ticket (ou deux nouveaux tickets) : double clic, ou deux équipières.
export async function demanderTicketManuel(db: Pick<Db, 'select' | 'insert'>, d: DemandeTicketManuel): Promise<{ ok: true; id: number } | { ok: false; code: RefusTicketManuel }> {
  const c = controlerDemande(d);
  if (!c.ok) return c;
  const cible = d.ticketCible ?? null;
  const attente = await db.select({ id: ticketsManuels.id }).from(ticketsManuels)
    .where(and(eq(ticketsManuels.dossierId, d.dossierId), sql`${ticketsManuels.statut} in ('planifie', 'en_cours')`,
      cible === null ? sql`${ticketsManuels.ticketCible} is null` : eq(ticketsManuels.ticketCible, cible))).limit(1);
  if (attente.length > 0) return { ok: false, code: 'deja_planifie' };
  const [l] = await db.insert(ticketsManuels).values({
    dossierId: d.dossierId, auteur: d.auteur.slice(0, 200), texte: c.texte, ticketCible: cible,
    commande: cible === null ? d.commande! : null, sujet: c.sujet,
  }).returning({ id: ticketsManuels.id });
  return { ok: true, id: l!.id };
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
}

export async function ticketsManuelsDuDossier(db: Pick<Db, 'select'>, dossierId: number): Promise<TicketManuelLu[]> {
  return db.select({
    id: ticketsManuels.id, ticketCible: ticketsManuels.ticketCible, commande: ticketsManuels.commande, sujet: ticketsManuels.sujet, texte: ticketsManuels.texte,
    auteur: ticketsManuels.auteur, statut: ticketsManuels.statut, ticketFuturlog: ticketsManuels.ticketFuturlog, detail: ticketsManuels.detail,
    creeLe: ticketsManuels.creeLe, envoyeLe: ticketsManuels.envoyeLe,
  }).from(ticketsManuels).where(eq(ticketsManuels.dossierId, dossierId)).orderBy(desc(ticketsManuels.creeLe)).limit(30);
}

// Passage : prend au plus `limite` lignes `planifie` (les plus anciennes), passées `en_cours` dans la même requête.
export async function prendreTicketsManuels(db: Pick<Db, 'execute'>, limite: number): Promise<TicketManuelLu[]> {
  const lignes = await db.execute(sql`
    update tickets_manuels set statut = 'en_cours'
    where id in (select id from tickets_manuels where statut = 'planifie' order by cree_le, id limit ${limite} for update skip locked)
    returning id, ticket_cible, commande, sujet, texte, auteur, statut, ticket_futurlog, detail, cree_le, envoye_le`);
  return (lignes as unknown as Record<string, unknown>[]).map((r) => ({
    id: Number(r.id), ticketCible: (r.ticket_cible as string | null) ?? null, commande: (r.commande as string | null) ?? null, sujet: (r.sujet as string | null) ?? null,
    texte: String(r.texte), auteur: String(r.auteur), statut: r.statut as StatutTicketManuel, ticketFuturlog: (r.ticket_futurlog as string | null) ?? null,
    detail: (r.detail as string | null) ?? null, creeLe: new Date(r.cree_le as string), envoyeLe: r.envoye_le === null ? null : new Date(r.envoye_le as string),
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

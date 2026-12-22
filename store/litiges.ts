// Magasin des litiges Futurlog (LITIGES-FUTURLOG-1222, migration 0105 ; règles pures : core/litiges.ts). Créer (jamais de doublon), changer d'état
// (transitions fermées, garde sur l'état que la personne a vu à l'écran), corriger montant et ticket, lister. Chaque écriture a sa ligne de
// journal_reglages dans la même transaction (motif `litige <id>` : ni n° de commande, ni montant). Les candidats sont une LECTURE seule.
// La table peut manquer (déploiement avant migration) : tableLitigesPresente, lue par l'écran, la page d'une demande et les actions.
import { and, asc, eq, gt, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { deriverPropositions, ETATS_CLOS, FORMAT_TICKET_LITIGE, MONTANT_LITIGE_MAX, transitionPermise } from '../core/litiges.ts';
import type { CauseLitige, EtatLitige, Proposition } from '../core/litiges.ts';
import type { Db } from './db.ts';
import { journalReglages, tickets, ticketsPortail } from './schema.ts';
import { gestes } from './schema-gestes.ts';
import { litigesFuturlog } from './schema-litiges.ts';
import { fichesRemboursement } from './schema-remboursements.ts';
import { ventesCommandes } from './schema-ventes.ts';
import { normaliserNumeroCommande } from './ventes-calcul.ts';

export const CLE_LITIGE = 'litige_futurlog';

export async function tableLitigesPresente(db: Pick<Db, 'execute'>): Promise<boolean> {
  const [l] = (await db.execute(sql`select to_regclass('public.litiges_futurlog') is not null as ok`)) as unknown as { ok: boolean }[];
  return l?.ok === true;
}

export type LitigeLu = typeof litigesFuturlog.$inferSelect;

export async function listerLitiges(db: Pick<Db, 'select'>): Promise<LitigeLu[]> {
  return db.select().from(litigesFuturlog).orderBy(asc(litigesFuturlog.creeLe), asc(litigesFuturlog.id));
}

// Litiges d'une demande : ceux notés depuis elle et ceux de ses commandes (notés depuis la liste ou une autre demande).
export async function litigesDeLaDemande(db: Pick<Db, 'select'>, dossierId: number, commandes: readonly string[]): Promise<LitigeLu[]> {
  const t = litigesFuturlog;
  return db.select().from(t).where(or(eq(t.dossierId, dossierId), commandes.length === 0 ? undefined : inArray(t.commande, [...commandes])))
    .orderBy(asc(t.creeLe), asc(t.id));
}

const auteurValide = (a: string): boolean => a.length >= 1 && a.length <= 200;
const montantValide = (m: number | null): boolean => m === null || (Number.isSafeInteger(m) && m > 0 && m <= MONTANT_LITIGE_MAX);

export interface NouveauLitige {
  commande: string;
  cause: CauseLitige;
  montantCentimes: number | null;
  ticketFuturlog?: string | null;
  dossierId: number | null;
  auteur: string;
}

// Jamais de doublon (unicité commande et cause) : un litige déjà noté est rendu tel quel, rien n'est modifié.
export async function creerLitige(db: Pick<Db, 'transaction'>, n: NouveauLitige): Promise<{ issue: 'cree' | 'existe'; id: number }> {
  if (!auteurValide(n.auteur)) throw new Error('litige : auteur invalide');
  if (!montantValide(n.montantCentimes)) throw new Error('litige : montant invalide');
  const ticket = n.ticketFuturlog ?? null;
  if (ticket !== null && !FORMAT_TICKET_LITIGE.test(ticket)) throw new Error('litige : ticket invalide');
  const t = litigesFuturlog;
  return db.transaction(async (tx) => {
    const [l] = await tx.insert(t).values({ commande: n.commande, cause: n.cause, montantCentimes: n.montantCentimes, ticketFuturlog: ticket, dossierId: n.dossierId, creePar: n.auteur, majPar: n.auteur })
      .onConflictDoNothing({ target: [t.commande, t.cause] }).returning({ id: t.id });
    if (l === undefined) {
      const [e] = await tx.select({ id: t.id }).from(t).where(and(eq(t.commande, n.commande), eq(t.cause, n.cause)));
      return { issue: 'existe', id: e!.id } as const;
    }
    await tx.insert(journalReglages).values({ auteur: n.auteur, cle: CLE_LITIGE, apres: 'a_reclamer', motif: `litige ${l.id}` });
    return { issue: 'cree', id: l.id } as const;
  });
}

export type IssueLitige = 'ok' | 'refusee' | 'deja' | 'introuvable';

async function refus(db: Pick<Db, 'select'>, id: number): Promise<IssueLitige> {
  const [l] = await db.select({ id: litigesFuturlog.id }).from(litigesFuturlog).where(eq(litigesFuturlog.id, id));
  return l === undefined ? 'introuvable' : 'deja';
}

// `attendu` : l'état affiché à la personne quand elle a cliqué. Deux personnes en même temps : la seconde lit « déjà changé », rien n'est écrit.
export async function changerEtatLitige(
  db: Pick<Db, 'transaction'>,
  g: { id: number; attendu: EtatLitige; vers: EtatLitige; auteur: string; le: Date; montantRegleCentimes?: number | null },
): Promise<IssueLitige> {
  if (!auteurValide(g.auteur)) throw new Error('litige : auteur invalide');
  if (!transitionPermise(g.attendu, g.vers)) return 'refusee';
  const regle = g.vers === 'regle' ? (g.montantRegleCentimes ?? null) : null;
  if (g.vers === 'regle' && (regle === null || !Number.isSafeInteger(regle) || regle < 0 || regle > MONTANT_LITIGE_MAX)) return 'refusee';
  const t = litigesFuturlog;
  return db.transaction(async (tx) => {
    const [l] = await tx.update(t).set({
      etat: g.vers, majPar: g.auteur, majLe: g.le, montantRegleCentimes: regle,
      closLe: ETATS_CLOS.includes(g.vers) ? g.le : null,
      ...(g.vers === 'reclame' ? { reclameLe: g.le } : {}),
    }).where(and(eq(t.id, g.id), eq(t.etat, g.attendu))).returning({ id: t.id });
    if (l === undefined) return refus(tx, g.id);
    await tx.insert(journalReglages).values({ auteur: g.auteur, cle: CLE_LITIGE, avant: g.attendu, apres: g.vers, motif: `litige ${g.id}`, le: g.le });
    return 'ok';
  });
}

// Montant et ticket, tant que le litige n'est pas réglé.
export async function modifierLitige(
  db: Pick<Db, 'transaction'>,
  g: { id: number; attendu: EtatLitige; montantCentimes: number | null; ticketFuturlog: string | null; auteur: string; le: Date },
): Promise<IssueLitige> {
  if (!auteurValide(g.auteur)) throw new Error('litige : auteur invalide');
  if (g.attendu === 'regle' || !montantValide(g.montantCentimes) || (g.ticketFuturlog !== null && !FORMAT_TICKET_LITIGE.test(g.ticketFuturlog))) return 'refusee';
  const t = litigesFuturlog;
  return db.transaction(async (tx) => {
    const [l] = await tx.update(t).set({ montantCentimes: g.montantCentimes, ticketFuturlog: g.ticketFuturlog, majPar: g.auteur, majLe: g.le })
      .where(and(eq(t.id, g.id), eq(t.etat, g.attendu))).returning({ id: t.id });
    if (l === undefined) return refus(tx, g.id);
    await tx.insert(journalReglages).values({ auteur: g.auteur, cle: CLE_LITIGE, avant: g.attendu, apres: 'corrige', motif: `litige ${g.id}`, le: g.le });
    return 'ok';
  });
}

// À vérifier : commandes avec une réclamation chez Futurlog (ticket du service F1 à F3, ou ticket lu au portail) ET un coût pour Brow.X, sans litige noté :
// remboursement lu dans Shopify (table des ventes, retrouvée par la clé hachée du n°), remboursement ou renvoi fait dans l'application (jamais un essai).
// L'équipe rembourse surtout dans Shopify : son total fait foi sur les fiches de la même commande (jamais compté deux fois). Lecture seule.
export async function propositionsLitiges(db: Pick<Db, 'select'>, cle: (numero: string) => string): Promise<Proposition[]> {
  const f = fichesRemboursement;
  const p = ticketsPortail;
  const colonnes = { commande: tickets.commande, code: tickets.codeAction, ticket: tickets.ticketFuturlog, dossierId: tickets.dossierId, le: tickets.creeLe };
  const [duService, duPortail] = await Promise.all([
    // Une réclamation levée (colis renvoyé) reste une réclamation ; levée sans n° chez Futurlog (issue jamais connue), elle n'en est pas une.
    db.select(colonnes).from(tickets).where(
      sql`(${tickets.statut} in ('cree', 'ambigu') or (${tickets.statut} = 'leve' and (${tickets.ticketFuturlog} is not null or ${tickets.logId} is not null)))`),
    db.select({ commande: p.commande, numero: p.ticketFuturlog, ticketId: p.ticketId, dossierId: p.dossierId, le: p.creeLe }).from(p).where(isNotNull(p.commande)),
  ]);
  const commandes = [...new Set([...duService, ...duPortail].map((c) => c.commande!))];
  if (commandes.length === 0) return [];
  const parCle = new Map<string, string>();
  for (const c of commandes) if (normaliserNumeroCommande(c) !== null) parCle.set(cle(c), c);
  const v = ventesCommandes;
  const [fiches, renvois, litigees, ventes] = await Promise.all([
    db.select({ commande: f.commande, relue: f.differenceRelueCentimes, propose: f.montantProposeCentimes, dossierId: f.dossierId }).from(f)
      .where(and(eq(f.etat, 'faite'), eq(f.simulee, false), inArray(f.commande, commandes))),
    db.select({ commande: gestes.commande, dossierId: gestes.dossierId }).from(gestes)
      .where(and(eq(gestes.type, 'renvoi'), eq(gestes.etat, 'fait'), eq(gestes.simule, false), inArray(gestes.commande, commandes))),
    db.select({ commande: litigesFuturlog.commande }).from(litigesFuturlog).where(inArray(litigesFuturlog.commande, commandes)),
    parCle.size === 0 ? [] : db.select({ cle: v.cleCommande, centimes: v.rembourseCentimes }).from(v).where(and(inArray(v.cleCommande, [...parCle.keys()]), gt(v.rembourseCentimes, 0))),
  ]);
  const shopify = new Map(ventes.map((x) => [parCle.get(x.cle!)!, x.centimes!]));
  // Ticket du portail rattaché à un ticket du service (par son id ou son n°) : il porte le code du service, pour écarter annulation, adresse et retour.
  const ids = duPortail.flatMap((x) => (x.ticketId === null ? [] : [x.ticketId]));
  const numeros = duPortail.map((x) => x.numero);
  const lies = duPortail.length === 0 ? [] : await db.select({ id: tickets.id, numero: tickets.ticketFuturlog, code: tickets.codeAction }).from(tickets)
    .where(or(ids.length === 0 ? undefined : inArray(tickets.id, ids), inArray(tickets.ticketFuturlog, numeros)));
  return deriverPropositions({
    litigees: new Set(litigees.map((l) => l.commande)),
    couts: [
      ...[...shopify].map(([commande, centimes]) => ({ commande, genre: 'remboursement' as const, centimes, dossierId: null })),
      ...fiches.filter((x) => !shopify.has(x.commande)).map((x) => ({ commande: x.commande, genre: 'remboursement' as const, centimes: x.relue ?? x.propose, dossierId: x.dossierId })),
      ...renvois.map((x) => ({ commande: x.commande, genre: 'renvoi' as const, centimes: null, dossierId: x.dossierId })),
    ],
    reclamations: [
      ...duService,
      ...duPortail.map((x) => ({
        commande: x.commande!,
        code: lies.find((t) => t.id === x.ticketId || t.numero === x.numero)?.code ?? null,
        ticket: x.numero, dossierId: x.dossierId, le: x.le,
      })),
    ],
  });
}

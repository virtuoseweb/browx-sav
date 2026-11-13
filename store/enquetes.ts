// Lectures et écritures de l'agent IA SAV (lot IA-2) : enquêtes par dossier (core/enquete.ts) et rattachement des e-mails Futurlog
// (jobs/entree.ts, lireMailFuturlog). Codes seulement : aucun texte client, aucune URL, aucun nom. L'interrupteur `enquete_active` est lu
// ici dans `parametres` (absent ou toute valeur autre que `oui` = coupé) ; il n'est pas encore réglable depuis l'application.
import { and, count, desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { DepotEnquete, DossierAEnqueter, SortieEnquete } from '../core/enquete.ts';
import { CLE_INTERRUPTEUR, MODELE_ENQUETE } from '../core/enquete.ts';
import type { StatutMailFuturlog } from '../core/futurlog-mail.ts';
import { requeteParametre } from './db.ts';
import type { Db } from './db.ts';
import { enquetes, enquetesAppels, etatsFuturlog, mailsFuturlog, tickets } from './schema.ts';

export async function enqueteActive(db: Db): Promise<boolean> {
  const [l] = await requeteParametre(db, CLE_INTERRUPTEUR);
  return l?.valeur === 'oui';
}

// Dossiers ouverts dont la dernière décision est une exception. La marque « traitée » de l'application est un état de vue que le moteur ne lit
// jamais (store/traitement.test.ts) : une exception traitée reste enquêtée tant que son dossier est ouvert (sans effet hors de la table enquetes).
export async function dossiersAEnqueter(db: Db, limite: number): Promise<DossierAEnqueter[]> {
  const lignes = await db.execute(sql`
    select d.id as dossier_id, d.commande, x.id as decision_id, x.fil_id, x.motif, x.intention_a
    from dossiers d
    join lateral (
      select id, fil_id, motif, intention_a, route, decide_le from decisions where decisions.dossier_id = d.id order by decide_le desc, id desc limit 1
    ) x on true
    where d.clos_le is null and x.route = 'exception'
    order by d.maj_le desc, d.id desc
    limit ${limite}`);
  return (lignes as unknown as Record<string, unknown>[]).map((l) => ({
    dossierId: Number(l.dossier_id), commande: (l.commande as string | null) ?? null, decisionId: Number(l.decision_id), filId: String(l.fil_id),
    motif: String(l.motif), intention: (l.intention_a as string | null) ?? null,
  }));
}

// Tentatives du jour de Paris (journal `enquetes_appels`), échecs compris.
export async function appelsDuJour(db: Db, maintenant: Date): Promise<number> {
  const iso = maintenant.toISOString();
  const [l] = await db.select({ n: count() }).from(enquetesAppels)
    .where(sql`${enquetesAppels.le} >= (date_trunc('day', (${iso}::timestamptz) at time zone 'Europe/Paris') at time zone 'Europe/Paris')`);
  return l?.n ?? 0;
}

export function depotEnqueteReel(db: Db): DepotEnquete {
  return {
    active: () => enqueteActive(db),
    dossiersAEnqueter: (limite) => dossiersAEnqueter(db, limite),
    appelsDuJour: (maintenant) => appelsDuJour(db, maintenant),
    async donnees(d) {
      const ts = await db.select({ code: tickets.codeAction, statut: tickets.statut }).from(tickets).where(eq(tickets.dossierId, d.dossierId));
      const [etat] = d.commande === null ? [] : await db.select({ expeditions: etatsFuturlog.expeditions }).from(etatsFuturlog).where(eq(etatsFuturlog.commande, d.commande));
      const mails = await db.select({ statut: mailsFuturlog.statut }).from(mailsFuturlog).where(eq(mailsFuturlog.dossierId, d.dossierId))
        .orderBy(desc(mailsFuturlog.recuLe), desc(mailsFuturlog.id));
      return {
        tickets: ts,
        futurlog: etat === undefined ? null : etat.expeditions.map((e) => ({ etat: e.etat, codeEtat: e.codeEtat, colis: e.colis.map((c) => ({ transporteur: c.transporteur, codeEtat: c.codeEtat })) })),
        mails,
      };
    },
    async derniereEmpreinte(dossierId) {
      const [l] = await db.select({ empreinte: enquetes.empreinte }).from(enquetes).where(eq(enquetes.dossierId, dossierId)).orderBy(desc(enquetes.version)).limit(1);
      return l?.empreinte ?? null;
    },
    async journaliser(a) {
      await db.insert(enquetesAppels).values(a);
    },
    async ecrire(e: { dossierId: number; decisionId: number; empreinte: string; sortie: SortieEnquete }) {
      // Le passage tient le verrou : une seule écriture à la fois, la version suivante se lit dans la même instruction.
      await db.insert(enquetes).values({
        dossierId: e.dossierId, decisionId: e.decisionId, empreinte: e.empreinte, faits: e.sortie.faits, etat: e.sortie.etat,
        prochaineAction: e.sortie.prochaineAction, modeleConseille: e.sortie.modeleConseille, confiance: e.sortie.confiance, modeleIa: MODELE_ENQUETE,
        version: sql`(select coalesce(max(${enquetes.version}), 0) + 1 from ${enquetes} where ${enquetes.dossierId} = ${e.dossierId})`,
      });
    },
  };
}

export type IssueRattachement = 'rattache' | 'deja_rattache' | 'ticket_inconnu' | 'ticket_ambigu';

// Rattache un e-mail Futurlog lu (authentifié, n° unique dans le corps) au dossier de son ticket. Le n° doit être celui d'un ticket créé par
// le service et rattaché à un dossier (`tickets`) ; inconnu ou porté par deux dossiers : écarté. Idempotent par id de message Gmail.
export async function rattacherMailFuturlog(
  db: Db, m: { ticket: string; statut: StatutMailFuturlog; messageGmail: string; recuLe: number },
): Promise<IssueRattachement> {
  const dossiers = await db.selectDistinct({ dossierId: tickets.dossierId }).from(tickets)
    .where(and(eq(tickets.ticketFuturlog, m.ticket), isNotNull(tickets.dossierId)));
  if (dossiers.length === 0) return 'ticket_inconnu';
  if (dossiers.length > 1) return 'ticket_ambigu';
  const ecrits = await db.insert(mailsFuturlog)
    .values({ ticketFuturlog: m.ticket, dossierId: dossiers[0]!.dossierId!, statut: m.statut, recuLe: new Date(m.recuLe), messageGmail: m.messageGmail })
    .onConflictDoNothing({ target: mailsFuturlog.messageGmail })
    .returning({ id: mailsFuturlog.id });
  return ecrits.length === 0 ? 'deja_rattache' : 'rattache';
}

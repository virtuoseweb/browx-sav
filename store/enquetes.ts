// Lectures et écritures de l'agent IA SAV (lot IA-2) : enquêtes par dossier (core/enquete.ts) et rattachement des e-mails Futurlog
// (jobs/entree.ts, lireMailFuturlog). Codes seulement : aucun texte client, aucune URL, aucun nom. L'interrupteur `enquete_active` est lu
// ici dans `parametres` (absent ou toute valeur autre que `oui` = coupé) ; réglable depuis Réglages par l'administration seule, pour l'ouvrir
// comme pour le couper (store/reglages.ts, changerReglage, lot U7).
import { mailFuturlogResolu } from './conversations.ts';
import { and, count, desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { DepotEnquete, DossierAEnqueter, SortieEnquete } from '../core/enquete.ts';
import { CLE_INTERRUPTEUR, MODELE_ENQUETE } from '../core/enquete.ts';
import type { StatutMailFuturlog } from '../core/futurlog-mail.ts';
import { requeteParametre } from './db.ts';
import type { Db } from './db.ts';
import { enquetes, enquetesAppels, enquetesExamens, etatsFuturlog, mailsFuturlog, tickets } from './schema.ts';

export async function enqueteActive(db: Db): Promise<boolean> {
  const [l] = await requeteParametre(db, CLE_INTERRUPTEUR);
  return l?.valeur === 'oui';
}

// Dossiers ouverts dont la dernière décision est une exception. La marque « traitée » de l'application est un état de vue que le moteur ne lit
// jamais (store/traitement.test.ts) : une exception traitée reste enquêtée tant que son dossier est ouvert (sans effet hors de la table enquetes).
// Choix des `limite` dossiers (0019) : d'abord ceux dont un fait (décision, ticket, e-mail Futurlog rattaché) est plus récent que leur dernier
// examen, ou jamais examinés, du plus anciennement examiné au plus récent ; puis tous les autres dans le même ordre : tout dossier ouvert
// finit par être examiné, quelle que soit son ancienneté (un état Futurlog changé, sans date de changement gardée, l'est ainsi à son tour).
export async function dossiersAEnqueter(db: Db, limite: number): Promise<DossierAEnqueter[]> {
  const lignes = await db.execute(sql`
    select * from (
      select d.id as dossier_id, d.commande, x.id as decision_id, x.fil_id, x.motif, x.intention_a,
        greatest(
          x.decide_le,
          (select max(greatest(t.cree_le, coalesce(t.resultat_le, t.cree_le))) from tickets t where t.dossier_id = d.id),
          (select max(m.vu_le) from mails_futurlog m where m.dossier_id = d.id)
        ) as dernier_fait_le,
        e.examine_le, e.shopify_codes, e.shopify_lu_le,
        a.empreinte as tentative_empreinte, a.issue as tentative_issue, a.le as tentative_le
      from dossiers d
      join lateral (
        select id, fil_id, motif, (case when motif = 'piece_jointe_inattendue' then null else intention_a end) as intention_a, route, decide_le from decisions where decisions.dossier_id = d.id order by decide_le desc, id desc limit 1
      ) x on true
      left join enquetes_examens e on e.dossier_id = d.id
      left join lateral (
        select empreinte, issue, le from enquetes_appels where enquetes_appels.dossier_id = d.id order by le desc, id desc limit 1
      ) a on true
      where d.clos_le is null and x.route = 'exception'
    ) s
    order by (s.examine_le is null or s.dernier_fait_le > s.examine_le) desc, s.examine_le asc nulls first, s.dossier_id
    limit ${limite}`);
  const ms = (v: unknown): number | null => (v === null || v === undefined ? null : new Date(v as string).getTime());
  return (lignes as unknown as Record<string, unknown>[]).map((l) => ({
    dossierId: Number(l.dossier_id), commande: (l.commande as string | null) ?? null, decisionId: Number(l.decision_id), filId: String(l.fil_id),
    motif: String(l.motif), intention: (l.intention_a as string | null) ?? null, dernierFaitLe: ms(l.dernier_fait_le),
    shopify: Array.isArray(l.shopify_codes) && l.shopify_lu_le != null ? { codes: l.shopify_codes as string[], luLe: ms(l.shopify_lu_le)! } : null,
    tentative: l.tentative_le == null ? null : { empreinte: (l.tentative_empreinte as string | null) ?? null, issue: String(l.tentative_issue), le: ms(l.tentative_le)! },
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
      // ENQUETE-MAIL-PAR-TICKET : chaque e-mail avec le code du ticket qui le porte (même n° Futurlog, même dossier).
      const mails = await db.select({ statut: mailsFuturlog.statut, ticket: tickets.codeAction }).from(mailsFuturlog)
        .leftJoin(tickets, and(eq(tickets.ticketFuturlog, mailsFuturlog.ticketFuturlog), eq(tickets.dossierId, mailsFuturlog.dossierId)))
        .where(eq(mailsFuturlog.dossierId, d.dossierId))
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
    async examiner(e) {
      const shopify = e.shopifyCodes ? { shopifyCodes: e.shopifyCodes, shopifyLuLe: e.le } : {};
      await db.insert(enquetesExamens).values({ dossierId: e.dossierId, examineLe: e.le, ...shopify })
        .onConflictDoUpdate({ target: enquetesExamens.dossierId, set: { examineLe: e.le, ...shopify } });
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
  // CONVERSATION-EVENEMENT-FUTURLOG : un mail « resolue » neuf lève la réclamation ouverte de la conversation du dossier, dans la même transaction
  // (store/conversations.ts mailFuturlogResolu, clé unique `mail_futurlog:<id>`). Le contenu du mail n'est jamais lu comme une issue : l'équipe reprend.
  return db.transaction(async (tx) => {
    const ecrits = await tx.insert(mailsFuturlog)
      .values({ ticketFuturlog: m.ticket, dossierId: dossiers[0]!.dossierId!, statut: m.statut, recuLe: new Date(m.recuLe), messageGmail: m.messageGmail })
      .onConflictDoNothing({ target: mailsFuturlog.messageGmail })
      .returning({ id: mailsFuturlog.id });
    if (ecrits.length === 0) return 'deja_rattache' as const;
    if (m.statut === 'resolue') await mailFuturlogResolu(tx, dossiers[0]!.dossierId!, ecrits[0]!.id, new Date(m.recuLe));
    return 'rattache' as const;
  });
}

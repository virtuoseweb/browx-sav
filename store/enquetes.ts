// Lectures et écritures de l'agent IA SAV (lot IA-2) : enquêtes par dossier (core/enquete.ts) et rattachement des e-mails Futurlog
// (jobs/entree.ts, lireMailFuturlog). Codes seulement : aucun texte client, aucune URL, aucun nom. L'interrupteur `enquete_active` est lu
// ici dans `parametres` (absent ou toute valeur autre que `oui` = coupé) ; réglable depuis Réglages par l'administration seule, pour l'ouvrir
// comme pour le couper (store/reglages.ts, changerReglage, lot U7).
import { mailFuturlogResolu } from './conversations.ts';
import { and, count, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { DepotEnquete, DossierAEnqueter, SortieEnquete } from '../core/enquete.ts';
import { CLE_INTERRUPTEUR, MODELE_ENQUETE } from '../core/enquete.ts';
import { CLE_SEPARATEUR, STATUTS_CONSTAT, STATUTS_FORMULE, cleFormules, formulesDeValeur, separateurDeValeur, statutRetenu } from '../core/futurlog-mail.ts';
import type { FormulesFuturlog, ReglagesMailFuturlog, SectionLue, StatutMailFuturlog } from '../core/futurlog-mail.ts';
import { CLE_CONSTAT_FUTURLOG, TICKETS_CONSTAT_FUTURLOG, constatFuturlogOuvertDeValeur } from '../core/futurlog-constat.ts';
import type { ConstatFuturlog } from '../core/futurlog-constat.ts';
import { exceptionHorsRouteur } from '../jobs/entree.ts';
import { constatLuOuvert } from './constats-lus.ts';
import { ecrireDecision, requeteParametre } from './db.ts';
import { etatsFuturlogDe } from './etats-futurlog.ts';
import { lireFilsGardes } from './fils-gardes.ts';
import { colisRevenu } from './logistique.ts';
import type { Db } from './db.ts';
import { decisions, enquetes, enquetesAppels, enquetesExamens, mailsFuturlog, parametres, tickets } from './schema.ts';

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
        e.examine_le, e.shopify_codes, e.shopify_lu_le, to_jsonb(e) ->> 'commande_par_email' as commande_par_email,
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
    commandeParEmail: (l.commande_par_email as string | null) ?? null,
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

// `boite` : adresse du SAV, pour reconnaître l'expéditrice dans les fils gardés (ENQUETE-COMMANDE-EMAIL-1219) ; absente : la commande n'est pas cherchée par e-mail.
export function depotEnqueteReel(db: Db, boite: string | null = null): DepotEnquete {
  const nous = (boite ?? '').trim().toLowerCase();
  return {
    ...(nous === '' ? {} : {
      async demandeur(filId: string) {
        const g = (await lireFilsGardes(db, [filId])).get(filId);
        const lus = (g?.fil.messages ?? []).filter((m) => !m.labelIds.includes('DRAFT') && m.de.adresse.trim().toLowerCase() !== nous).sort((a, b) => a.date - b.date);
        const adresse = lus.at(-1)?.de.adresse.trim().toLowerCase() ?? '';
        return adresse === '' ? null : adresse;
      },
    }),
    active: () => enqueteActive(db),
    dossiersAEnqueter: (limite) => dossiersAEnqueter(db, limite),
    appelsDuJour: (maintenant) => appelsDuJour(db, maintenant),
    async donnees(d) {
      const ts = await db.select({ code: tickets.codeAction, statut: tickets.statut }).from(tickets).where(eq(tickets.dossierId, d.dossierId));
      const [etat] = d.commande === null ? [] : (await etatsFuturlogDe(db, [d.commande])).lignes; // RENVOI-SUIVI-1223 : le renvoi, s'il y en a un
      // ENQUETE-MAIL-PAR-TICKET : chaque e-mail avec le code du ticket qui le porte (même n° Futurlog, même dossier).
      const mails = await db.select({ statut: mailsFuturlog.statut, ticket: tickets.codeAction }).from(mailsFuturlog)
        .leftJoin(tickets, and(eq(tickets.ticketFuturlog, mailsFuturlog.ticketFuturlog), eq(tickets.dossierId, mailsFuturlog.dossierId)))
        .where(eq(mailsFuturlog.dossierId, d.dossierId))
        .orderBy(desc(mailsFuturlog.recuLe), desc(mailsFuturlog.id));
      return {
        tickets: ts,
        futurlog: etat === undefined ? null : etat.expeditions.map((e) => ({ etat: e.etat, codeEtat: e.codeEtat, colis: e.colis.map((c) => ({ transporteur: c.transporteur, codeEtat: c.codeEtat, dateExpedition: c.dateExpedition })) })),
        mails,
        ...(d.commande !== null && await colisRevenu(db, d.commande) ? { colisRevenu: true } : {}),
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
      const parEmail = e.commandeParEmail === undefined ? {} : { commandeParEmail: e.commandeParEmail };
      await db.insert(enquetesExamens).values({ dossierId: e.dossierId, examineLe: e.le, ...shopify, ...parEmail })
        .onConflictDoUpdate({ target: enquetesExamens.dossierId, set: { examineLe: e.le, ...shopify, ...parEmail } });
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

// `rattache_equipe` (lot A2) : mail neuf dont le statut retenu n'est pas `recue` : une exception `mail_futurlog_a_lire` est écrite pour l'équipe.
// `rattache_constat` (lot V3a) : mail neuf dont le statut est un constat lu (`erreur_reconnue`, `adresse_modifiee`) alors que `constat_lu_futurlog` est ouvert : aucune exception,
// le passage applique le constat (store/constats-lus.ts) ; s'il ne peut pas, c'est lui qui écrit l'exception.
export type IssueRattachement = 'rattache' | 'rattache_equipe' | 'rattache_constat' | 'deja_rattache' | 'ticket_inconnu' | 'ticket_ambigu';

// Rattache un e-mail Futurlog lu (authentifié, n° unique dans le corps) au dossier de son ticket. Le n° doit être celui d'un ticket créé par
// le service et rattaché à un dossier (`tickets`) ; inconnu ou porté par deux dossiers : écarté. Idempotent par id de message Gmail.
// Lot A2 (h12/auto-futurlog.md D-F1) : le statut gardé est celui que retient le code du ticket (statutRetenu : F2 et F7 restent `autre` sans
// séparateur réglé). Tout mail neuf autre que `recue` écrit, dans la même transaction, une exception `mail_futurlog_a_lire` sur le fil de la décision
// du ticket, à la clé `ticket:<id>:mail:<id du mail>` (préfixe de l'exécuteur, store/tableau.ts PREFIXES_EXECUTEUR) : une par mail, jamais deux
// (la ligne de mail est neuve une seule fois), même sur un ticket levé. Un `resolue` lève en plus la réclamation (code existant), avec l'exception
// quand même : la réponse de Futurlog reste à lire par une personne. `ctx` : passage et version du routeur de l'exception.
// Lot V3a : un constat lu (`erreur_reconnue`, `adresse_modifiee`) ouvert (`constatLuOuvert`) n'écrit aucune exception (issue `rattache_constat`) ; fermé ou en ombre, il écrit
// l'exception habituelle et `ctx.compter` reçoit `constat_lu_aurait_<statut>` (ce que le réglage aurait fait, mesuré avant l'ouverture).
// Dossier d'un n° de ticket Futurlog : celui des tickets créés par le service qui portent ce n° ; aucun : inconnu ; deux dossiers : ambigu.
// Partagé par les e-mails Futurlog (ci-dessous) et le relevé du portail (store/tickets-portail.ts).
export async function dossierDuTicketFuturlog(db: Pick<Db, 'selectDistinct'>, ticket: string): Promise<number | 'ticket_inconnu' | 'ticket_ambigu'> {
  const lus = await db.selectDistinct({ dossierId: tickets.dossierId }).from(tickets)
    .where(and(eq(tickets.ticketFuturlog, ticket), isNotNull(tickets.dossierId)));
  if (lus.length === 0) return 'ticket_inconnu';
  if (lus.length > 1) return 'ticket_ambigu';
  return lus[0]!.dossierId!;
}

export async function rattacherMailFuturlog(
  db: Db, m: { ticket: string; statut: StatutMailFuturlog; section?: SectionLue; messageGmail: string; recuLe: number; constat?: Exclude<ConstatFuturlog, 'autre'> },
  ctx: { passageId: number; versionRouteur: string; compter?: (nom: string) => void },
): Promise<IssueRattachement> {
  const lu = await dossierDuTicketFuturlog(db, m.ticket);
  if (typeof lu === 'string') return lu;
  const dossierId = lu;
  // CONVERSATION-EVENEMENT-FUTURLOG : un mail « resolue » neuf lève la réclamation ouverte de la conversation du dossier, dans la même transaction
  // (store/conversations.ts mailFuturlogResolu, clé unique `mail_futurlog:<id>`). Le contenu du mail n'est jamais lu comme une issue : l'équipe reprend.
  let aurait: string | null = null;
  const issue = await db.transaction(async (tx) => {
    // Ticket du n° dans ce dossier (le plus récent, si deux codes portaient le même n°) : son code décide du statut retenu, sa décision du fil.
    const [t] = await tx.select({ id: tickets.id, codeAction: tickets.codeAction, filId: decisions.filId, demandeurHache: decisions.demandeurHache })
      .from(tickets).innerJoin(decisions, eq(decisions.id, tickets.decisionId))
      .where(and(eq(tickets.ticketFuturlog, m.ticket), eq(tickets.dossierId, dossierId))).orderBy(desc(tickets.id)).limit(1);
    const statut = t === undefined ? 'autre' : statutRetenu({ statut: m.statut, section: m.section ?? 'corps' }, t.codeAction);
    const ecrits = await tx.insert(mailsFuturlog)
      .values({ ticketFuturlog: m.ticket, dossierId, statut, recuLe: new Date(m.recuLe), messageGmail: m.messageGmail })
      .onConflictDoNothing({ target: mailsFuturlog.messageGmail })
      .returning({ id: mailsFuturlog.id });
    if (ecrits.length === 0) return 'deja_rattache' as const;
    if (statut === 'resolue') await mailFuturlogResolu(tx, dossierId, ecrits[0]!.id, new Date(m.recuLe));
    if (statut === 'recue' || t === undefined) return 'rattache' as const;
    // Actions A, lecture de la réponse Futurlog (core/futurlog-constat.ts), en ombre seulement : sur un ticket F1 ou F3, hors premier mail du ticket (l'accusé
    // recopie le texte du ticket créé par le service), le constat reconnu est compté `constat_futurlog_aurait_<constat>` ; rien d'autre ne change, la réponse
    // reste à lire par l'équipe (exception ci-dessous). Aucun envoi ni action n'existe encore pour ces constats (suite A2-ENVOI).
    if (m.constat !== undefined && (TICKETS_CONSTAT_FUTURLOG as readonly string[]).includes(t.codeAction)
      && constatFuturlogOuvertDeValeur((await requeteParametre(tx, CLE_CONSTAT_FUTURLOG))[0]?.valeur ?? null)) {
      const [anterieur] = await tx.select({ id: mailsFuturlog.id }).from(mailsFuturlog)
        .where(and(eq(mailsFuturlog.ticketFuturlog, m.ticket), eq(mailsFuturlog.dossierId, dossierId), sql`${mailsFuturlog.id} <> ${ecrits[0]!.id}`)).limit(1);
      if (anterieur !== undefined) aurait = `constat_futurlog_aurait_${m.constat}`;
    }
    if ((STATUTS_CONSTAT as readonly string[]).includes(statut)) {
      if (await constatLuOuvert(tx)) return 'rattache_constat' as const;
      aurait = `constat_lu_aurait_${statut}`;
    }
    await ecrireDecision(tx, {
      passageId: ctx.passageId, filId: t.filId, messageGmail: `ticket:${t.id}:mail:${ecrits[0]!.id}`, versionRouteur: ctx.versionRouteur,
      sortie: exceptionHorsRouteur('mail_futurlog_a_lire', 'Série 5, réponse de Futurlog'), A: null, B: null, tokens: null, demandeurHache: t.demandeurHache, numerosExtraits: [],
    });
    return 'rattache_equipe' as const;
  });
  if (aurait !== null) ctx.compter?.(aurait);
  return issue;
}

// Formules et séparateur réglés (table `parametres`, clés de core/futurlog-mail.ts, vides par défaut) : lus au début d'un passage. Une valeur
// illisible lève (le passage lit alors sans réglage : tout mail va à l'équipe, jamais une levée sur une formule douteuse).
export async function lireReglagesFuturlog(db: Pick<Db, 'select'>): Promise<ReglagesMailFuturlog> {
  const statuts = [...STATUTS_FORMULE, ...STATUTS_CONSTAT] as const;
  const cles = [...statuts.map(cleFormules), CLE_SEPARATEUR];
  const lignes = await db.select({ cle: parametres.cle, valeur: parametres.valeur }).from(parametres).where(inArray(parametres.cle, cles));
  const brute = (c: string): string | null => lignes.find((l) => l.cle === c)?.valeur ?? null;
  return {
    formules: Object.fromEntries(statuts.map((st) => [st, formulesDeValeur(brute(cleFormules(st)))])) as FormulesFuturlog,
    separateur: separateurDeValeur(brute(CLE_SEPARATEUR)),
  };
}

// Page d'une demande : n° de commande retrouvé par l'adresse e-mail de l'expéditrice au dernier examen de l'enquête (0096, ENQUETE-COMMANDE-EMAIL-1219),
// ou null. Une seule commande retrouvée, jamais devinée ; rien d'écrit.
export async function commandeParEmailDuDossier(db: Db, dossierId: number): Promise<string | null> {
  const [l] = await db.select({ n: enquetesExamens.commandeParEmail }).from(enquetesExamens).where(eq(enquetesExamens.dossierId, dossierId)).limit(1);
  return l?.n ?? null;
}

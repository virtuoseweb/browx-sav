// Envoi de la voie C (REDACTION-ENVOI-1220, décision de Brow.X du 2026-12-20 : « en fall back avec escalation », migration 0100) : lectures et planification
// de la ligne `REDACTION`, à part de store/redactions.ts (le dépôt de la rédaction n'écrit jamais dans `envois`, garde de jobs/ombre-redaction.test.ts).
//  - la ligne `redactions` par son id (relue à la planification et juste avant l'envoi) ou par la clé de sa simulation (passage réel) ;
//  - `redaction_envoi` et `redaction_envoi_max_jour` relus (illisibles : fermé, aucun envoi) ;
//  - planification sous verrou du jour, comme store/connaissance.ts planifierLigneBase : `plafond` au-delà du plafond du jour, null si la rédaction a
//    déjà sa ligne ou que le fil a déjà une ligne `REDACTION` non reprenable.
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { CODE_REDACTION, FICHIER_REDACTION, remplacable } from '../core/redaction.ts';
import type { MessageDuTicket } from '../core/suite-portail.ts';
import type { LigneRedactionLue } from '../core/redaction.ts';
import { blocGenerales } from '../core/connaissance-reponse.ts';
import { fichesGeneralesConnues } from './connaissance.ts';
import { requetePlanifierEnvoi, violationUnique } from './db.ts';
import type { Db, LigneEnvoi } from './db.ts';
import { lireReglagesRedaction } from './redactions.ts';
import { closEnSql } from './dossiers.ts';
import { redactions } from './schema-redaction.ts';
import { dossiers, envois } from './schema.ts';

const VERROU_REDACTION_JOUR = 'browx-sav:redaction-envoi-jour';
const colonnes = { id: redactions.id, filId: redactions.filId, issue: redactions.issue, juge: redactions.juge, jugeCodes: redactions.jugeCodes, gabarit: redactions.gabarit, versionOmbre: redactions.versionOmbre, faitsCites: redactions.faitsCites, intention: redactions.intention };

export async function lireRedactionParId(db: Pick<Db, 'select'>, id: number): Promise<LigneRedactionLue | null> {
  const [l] = await db.select(colonnes).from(redactions).where(eq(redactions.id, id));
  return l ?? null;
}

export async function lireRedactionDeSimulation(db: Pick<Db, 'select'>, s: { filId: string; rang: number; versionOmbre: string }): Promise<LigneRedactionLue | null> {
  const [l] = await db.select(colonnes).from(redactions)
    .where(and(eq(redactions.filId, s.filId), eq(redactions.rang, s.rang), eq(redactions.versionOmbre, s.versionOmbre)));
  return l ?? null;
}

// Position et plafond relus à chaque usage ; une valeur illisible ferme l'envoi (jamais une position supposée ouverte).
export async function reglagesRedactionEnvoi(db: Pick<Db, 'select'>): Promise<{ ouvert: boolean; maxJour: number }> {
  try {
    const r = await lireReglagesRedaction(db);
    return { ouvert: r.envoi === 'envoi', maxJour: r.envoiMaxJour };
  } catch {
    return { ouvert: false, maxJour: 0 };
  }
}

// Lignes `REDACTION` créées aujourd'hui (Paris), tout statut : le plafond compte ce qui a été planifié, parti ou non.
export async function redactionsPlanifieesDuJour(db: Pick<Db, 'execute'>, maintenant: Date): Promise<number> {
  const [n] = await db.execute(sql`select count(*)::int as n from envois where (code_message = ${CODE_REDACTION} or code_message like ${`${CODE_REDACTION}:%`})
    and cree_le >= date_trunc('day', ${maintenant.toISOString()}::timestamptz at time zone 'Europe/Paris') at time zone 'Europe/Paris'`) as unknown as { n: number }[];
  return n?.n ?? 0;
}

// UNE-REPONSE-PAR-DEMANDE-1229 (demande 934) : nouvelles de Futurlog encore en attente (core/redaction.ts remplacable) dans les conversations que la réponse a relues, même cliente et même commande : annulées
// dans la transaction qui programme la nouvelle, sans exception (la nouvelle répond). Une ligne déjà prise par un passage (`prevu`) n'est jamais touchée.
export const DETAIL_REMPLACEE = 'remplacee_par_recente';
async function remplacerAnciennes(tx: Pick<Db, 'select' | 'update'>, id: number, l: Pick<LigneEnvoi, 'demandeurHache' | 'commande'> & { redactionId: number }, relues: readonly string[]): Promise<void> {
  if (relues.length === 0 || l.demandeurHache == null || l.commande == null) return;
  const neuve = await lireRedactionParId(tx, l.redactionId);
  if (neuve === null) return;
  const lignes = await tx.select({ id: envois.id, gabarit: redactions.gabarit, versionOmbre: redactions.versionOmbre, faitsCites: redactions.faitsCites, intention: redactions.intention }).from(envois)
    .innerJoin(redactions, eq(redactions.id, envois.redactionId))
    .where(and(ne(envois.id, id), eq(envois.statut, 'planifie'), inArray(envois.filId, [...relues]), eq(envois.demandeurHache, l.demandeurHache), eq(envois.commande, l.commande)));
  const ids = lignes.filter((x) => remplacable(x, neuve)).map((x) => x.id);
  if (ids.length > 0) await tx.update(envois).set({ statut: 'annule', detail: DETAIL_REMPLACEE }).where(and(inArray(envois.id, ids), eq(envois.statut, 'planifie')));
}

// `code` : `REDACTION`, ou `REDACTION:<id>` pour une reprise (core/redaction.ts codeRedactionDe). `relues` : autres conversations relues par cette rédaction (filsRelusDe).
export async function planifierLigneRedaction(db: Db, l: Omit<LigneEnvoi, 'codeMessage' | 'modele'> & { redactionId: number }, plafondJour: number, maintenant: Date, code: string = CODE_REDACTION, relues: readonly string[] = []): Promise<number | 'plafond' | null> {
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${VERROU_REDACTION_JOUR}))`);
      if ((await redactionsPlanifieesDuJour(tx, maintenant)) >= plafondJour) return 'plafond' as const;
      const [r] = await requetePlanifierEnvoi(tx, { ...l, codeMessage: code as LigneEnvoi['codeMessage'], modele: FICHIER_REDACTION });
      if (r !== undefined) await remplacerAnciennes(tx, r.id, l, relues);
      return r?.id ?? null;
    });
  } catch (e) {
    if (violationUnique(e, 'envois_redaction_unique')) return null;
    throw e;
  }
}

// Fiches générales de la base remises au rédacteur et au juge du passage réel, comme en ombre (jobs/ombre-humain.ts) ; lecture en échec ou aucune fiche :
// sans ce bloc (le juge refuse alors ce qui n'est pas étayé : la demande reste à l'équipe).
export async function blocFichesRedaction(db: Db): Promise<string | undefined> {
  const fiches = await fichesGeneralesConnues(db).catch(() => []);
  return fiches.length > 0 ? blocGenerales(fiches) : undefined;
}

// SUITE-FUTURLOG-1222 (Brow.X, 2026-12-22 : « si entre temps on a eu une réponse Futurlog qui devrait donner suite à une demande client […] on le fait ») :
// pour un e-mail de Futurlog rattaché à l'équipe (exception `mail_futurlog_a_lire` de clé `ticket:<id>:mail:<id du mail>`, store/enquetes.ts), le fil de la
// cliente du ticket, son demandeur haché, la commande du ticket et la décision de l'exception. Null : mail inconnu ou sans exception (constat, accusé).
// `premier` : aucun autre e-mail de ce ticket avant lui (le premier recopie souvent notre demande : jamais suivi seul).
// `cle` : l'e-mail (`12`) ou le message du portail (`p112977-8812`) qui fait écrire ; une seule suite par clé (`reprise-futurlog-<cle>`).
export interface CibleSuiteFuturlog { filId: string; demandeurHache: string | null; commande: string | null; decisionId: number; cle: string; premier: boolean }
export async function cibleSuiteFuturlog(db: Pick<Db, 'execute'>, messageGmailMail: string): Promise<CibleSuiteFuturlog | null> {
  const [l] = await db.execute(sql`select d.id as "decisionId", d.fil_id as "filId", d.demandeur_hache as "demandeurHache", t.commande as commande, m.id::text as cle,
      not exists (select 1 from mails_futurlog p where p.ticket_futurlog = m.ticket_futurlog and p.dossier_id = m.dossier_id and p.id < m.id) as premier
    from mails_futurlog m
    join tickets t on t.ticket_futurlog = m.ticket_futurlog and t.dossier_id = m.dossier_id
    join decisions d on d.message_gmail = 'ticket:' || t.id || ':mail:' || m.id
    where m.message_gmail = ${messageGmailMail} and d.motif = 'mail_futurlog_a_lire'
    order by t.id desc limit 1`) as unknown as CibleSuiteFuturlog[];
  return l ?? null;
}

// SUITE-PORTAIL-1223 (Simon, 2026-12-23, 9 h 34 : « on attend la vrai réponse puis on réenvoi un email même si entre temps la cliente n'a pas répondu pour la tenir
// informé ») : les réponses de Futurlog n'arrivent presque jamais par e-mail (deux lignes dans `mails_futurlog` le 2026-12-23) ; elles se lisent au portail. Par ticket
// rattaché à un dossier ouvert : les messages de Futurlog plus récents que tout ce qui s'est écrit avec la cliente (elle, l'équipe, le service, toutes ses
// conversations ; un envoi encore en attente compte aussi) ni marqué « Traité » depuis, jamais avant la mise en service (aucun rattrapage) ni au-delà de trois jours. Le tri du texte est fait par core/suite-portail.ts.
export const SUITE_PORTAIL_DEPUIS = new Date('2026-12-23T11:00:00Z');
const SUITE_PORTAIL_JOURS = 3;
// `ticketService` : ticket ouvert par le service (F1, identité confirmée avant) ; sinon l'identité se relit dans Shopify (jobs/passage.ts). `nonRecu` : la demande dit
// un colis indiqué livré et jamais reçu, quelle que soit la route (une exception n'a pas de flux).
export interface TicketASuivre { ticket: string; commande: string | null; ticketService: boolean; nonRecu: boolean; filId: string; demandeurHache: string | null; decisionId: number; messages: { id: string; le: Date; texte: string }[] }
export async function ticketsASuivre(db: Pick<Db, 'execute'>, maintenant: Date): Promise<TicketASuivre[]> {
  const depuis = new Date(Math.max(SUITE_PORTAIL_DEPUIS.getTime(), maintenant.getTime() - SUITE_PORTAIL_JOURS * 24 * 3600_000));
  const lignes = await db.execute(sql`select p.ticket_futurlog as ticket, p.commande as commande, p.ticket_id is not null as "ticketService", ${dossiers.demandeurHache} as "demandeurHache", f.id as "filId",
      (select max(d.id) from decisions d where d.fil_id = f.id) as "decisionId",
      (coalesce(${dossiers.flux}, '') = 'flux_4' or exists (select 1 from decisions d join dossiers_fils df on df.fil_id = d.fil_id where df.dossier_id = p.dossier_id and 'livre_non_recu' in (d.intention_a, d.intention_b))) as "nonRecu", m.message_id as id, m.le as le, m.texte as texte
    from messages_portail m
    join tickets_portail p on p.ticket_futurlog = m.ticket_futurlog
    join ${dossiers} on ${dossiers.id} = p.dossier_id
    join lateral (select x.id from dossiers_fils df join fils x on x.id = df.fil_id where df.dossier_id = p.dossier_id order by x.dernier_message_le desc nulls last, x.id desc limit 1) f on true
    where m.auteur = 'futurlog' and m.le >= ${depuis.toISOString()}::timestamptz and not ${closEnSql(maintenant)}
      and not exists (select 1 from dossiers_fils df join fils x on x.id = df.fil_id where df.dossier_id = p.dossier_id and x.dernier_message_le > m.le)
      and not exists (select 1 from envois e join dossiers_fils df on df.fil_id = e.fil_id where df.dossier_id = p.dossier_id and e.statut not in ('annule', 'echec') and (e.statut <> 'envoye' or coalesce(e.envoye_le, e.cree_le) > m.le))
      and not exists (select 1 from envois_manuels e where e.dossier_id = p.dossier_id and e.statut not in ('annule', 'echec') and (e.statut <> 'envoye' or coalesce(e.envoye_le, e.cree_le) > m.le))
      and not exists (select 1 from exceptions_traitees xt join decisions d on d.id = xt.decision_id join dossiers_fils df on df.fil_id = d.fil_id where df.dossier_id = p.dossier_id and xt.traitee_le >= m.le)
    order by p.ticket_futurlog, m.le, m.message_id`) as unknown as { ticket: string; commande: string | null; ticketService: boolean; nonRecu: boolean; demandeurHache: string | null; filId: string; decisionId: number | null; id: string; le: string | Date; texte: string }[];
  const par = new Map<string, TicketASuivre>();
  for (const l of lignes) {
    if (l.decisionId === null) continue;
    const t = par.get(l.ticket) ?? { ticket: l.ticket, commande: l.commande, ticketService: l.ticketService, nonRecu: l.nonRecu, filId: l.filId, demandeurHache: l.demandeurHache, decisionId: l.decisionId, messages: [] };
    t.messages.push({ id: l.id, le: new Date(l.le), texte: l.texte });
    par.set(l.ticket, t);
  }
  return [...par.values()];
}

// UNE-REPONSE-PAR-DEMANDE-1229 (demande 934 : « le service lui a préparé deux e-mails […] c'est un défaut à corriger ») : ce qu'une réponse doit savoir de la même demande
// (même cliente, même commande, dossier ouvert), quand la cliente écrit de nouveau. `fils` : ses autres conversations, celles où une réponse attend d'abord. `tickets` :
// les messages récents de Futurlog sur les tickets de ce dossier ; l'appelant écarte ce que la cliente a déjà lu et trie le texte (core/suite-portail.ts).
export interface DemandeOuverte { fils: string[]; derniereReponse: Date | null; // la dernière de notre côté, toutes conversations du dossier
  tickets: { ticket: string; commande: string | null; nonRecu: boolean; messages: MessageDuTicket[] }[] }
export async function demandeOuverte(db: Pick<Db, 'execute'>, q: { hache: string; commande: string; filId: string; depuis: Date; limite: number }, maintenant: Date): Promise<DemandeOuverte> {
  const memeDemande = sql`${dossiers.demandeurHache} = ${q.hache} and ${dossiers.commande} = ${q.commande} and not ${closEnSql(maintenant)}`;
  const autres = await db.execute(sql`select x.id as id from ${dossiers} join dossiers_fils df on df.dossier_id = ${dossiers.id} join fils x on x.id = df.fil_id
    where ${memeDemande} and x.id <> ${q.filId} and x.dernier_message_le >= ${q.depuis.toISOString()}::timestamptz
    group by x.id, x.dernier_message_le
    order by exists (select 1 from envois e where e.fil_id = x.id and e.statut = 'planifie') desc, x.dernier_message_le desc, x.id desc limit ${q.limite}`) as unknown as { id: string }[];
  const depuisTicket = new Date(Math.max(SUITE_PORTAIL_DEPUIS.getTime(), maintenant.getTime() - SUITE_PORTAIL_JOURS * 24 * 3600_000));
  const lignes = await db.execute(sql`select p.ticket_futurlog as ticket, p.commande as commande, m.message_id as id, m.le as le, m.texte as texte,
      (coalesce(${dossiers.flux}, '') = 'flux_4' or exists (select 1 from decisions d join dossiers_fils df on df.fil_id = d.fil_id where df.dossier_id = p.dossier_id and 'livre_non_recu' in (d.intention_a, d.intention_b))) as "nonRecu"
    from messages_portail m join tickets_portail p on p.ticket_futurlog = m.ticket_futurlog join ${dossiers} on ${dossiers.id} = p.dossier_id
    where ${memeDemande} and m.auteur = 'futurlog' and m.le >= ${depuisTicket.toISOString()}::timestamptz
    order by p.ticket_futurlog, m.le, m.message_id`) as unknown as { ticket: string; commande: string | null; id: string; le: string | Date; texte: string; nonRecu: boolean }[];
  const par = new Map<string, DemandeOuverte['tickets'][number]>();
  for (const l of lignes) {
    const t = par.get(l.ticket) ?? { ticket: l.ticket, commande: l.commande, nonRecu: l.nonRecu, messages: [] };
    t.messages.push({ id: l.id, le: new Date(l.le), texte: l.texte });
    par.set(l.ticket, t);
  }
  const [r] = await db.execute(sql`select greatest(
      (select max(x.dernier_message_le) from ${dossiers} join dossiers_fils df on df.dossier_id = ${dossiers.id} join fils x on x.id = df.fil_id where ${memeDemande} and x.dernier_auteur in ('equipe', 'service')),
      (select max(coalesce(e.envoye_le, e.cree_le)) from envois e join ${dossiers} on ${dossiers.id} = e.dossier_id where ${memeDemande} and e.statut in ('envoye', 'prevu', 'ambigu')),
      (select max(coalesce(e.envoye_le, e.cree_le)) from envois_manuels e join ${dossiers} on ${dossiers.id} = e.dossier_id where ${memeDemande} and e.statut not in ('annule', 'echec'))) as le`) as unknown as { le: string | Date | null }[];
  return { fils: autres.map((x) => x.id), derniereReponse: r?.le == null ? null : new Date(r.le), tickets: [...par.values()] };
}

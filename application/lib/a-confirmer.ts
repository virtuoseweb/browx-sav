// « À confirmer », demandes où la cliente a déjà sa réponse et où il reste un geste (A-CONFIRMER-1225, groupe `aConfirmer` de lib/demandes-base.ts) : le service a annoncé
// une suite qu'il ne sait pas faire seul (remboursement, facture, renvoi, vérification), ou Futurlog attend une réponse. Lecture seule ; rien n'est décidé ici.
// Une demande qui a déjà sa fiche (remboursement à valider ou à faire, action à confirmer) n'est pas répétée : la fiche porte le geste.
import { and, asc, eq, inArray, notInArray, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Db } from '../../store/db.ts';
import { preuveDemandee } from '../../core/preuves-futurlog.ts';
import type { PreuveDemandee } from '../../core/preuves-futurlog.ts';
import type { ClientShopify } from './lecture-directe.ts';
import { dossiers, envois, tickets as ticketsService, ticketsPortail } from '../../store/schema.ts';
import { ticketsManuels } from '../../store/schema-fils.ts';
import { gestes as gestesTable } from '../../store/schema-gestes.ts';
import { etatsFuturlogDe, observationsSuivies } from '../../store/etats-futurlog.ts';
import { lireLecturesGardees } from '../../store/lectures-gardees.ts';
import { retoursDesCommandes } from '../../store/logistique.ts';
import { cleClientDossier } from './lecture-gardee.ts';
import { faitsDeLaCarte, messageDeFuturlog } from './carte-a-confirmer.ts';
import type { FaitCarte } from './carte-a-confirmer.ts';
import { conversationsDesDemandes } from './conversations-demandes.ts';
import { lirePiecesDeLaCliente } from './pieces-futurlog.ts';
import { ETATS_TENANT_LA_COMMANDE, euros } from '../../core/remboursement.ts';
import { lireAvis } from '../../store/avis-pieces.ts';
import { avisDeLaPiece } from './avis-pieces.ts';
import type { AvisAffiche } from './avis-pieces.ts';
import { fichesRemboursement } from '../../store/schema-remboursements.ts';
import { redactions } from '../../store/schema-redaction.ts';
import { MOTIFS_GESTE, conditionSegment, dateDemandeEnBase, futurlogARepondu, gesteEnAttenteEnBase, sujetEnBase } from './demandes-base.ts';
import { etiquettesDesDemandes } from './etiquettes.ts';
import { texteDuGabarit } from './synthese.ts';
import { A_CONFIRMER, MODELE_EQUIPE } from './vocabulaire-equipe.ts';

const sansFiche: SQL = sql`not exists (select 1 from "gestes" "gx" where "gx"."dossier_id" = "dossiers"."id" and not "gx"."simule" and "gx"."etat" in ('a_confirmer', 'confirme', 'attente_futurlog', 'ambigu'))
  and not exists (select 1 from "fiches_remboursement" "rx" where "rx"."dossier_id" = "dossiers"."id" and not "rx"."simulee" and "rx"."etat" in (${sql.raw(ETATS_TENANT_LA_COMMANDE.map((e) => `'${e}'`).join(', '))}))`;
const condition = (maintenant: Date): SQL | undefined => and(conditionSegment('aConfirmer', null, maintenant), sansFiche);

export async function nombreDemandesAConfirmer(db: Pick<Db, 'select'>, maintenant: Date): Promise<number> {
  const [l] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(dossiers).where(condition(maintenant));
  return l?.n ?? 0;
}

// Notification « des gestes attendent » (lib/notifications.ts) : le nombre et la date de la plus ancienne ; null : aucune.
export async function gestesAnciens(db: Pick<Db, 'select'>, maintenant: Date, avant: Date): Promise<{ n: number; le: Date } | null> {
  const [l] = await db.select({ n: sql<number>`count(*)`.mapWith(Number), le: sql<Date | string | null>`min(${dateDemandeEnBase})` }).from(dossiers)
    .where(and(condition(maintenant), sql`${dateDemandeEnBase} < ${avant.toISOString()}::timestamptz`));
  return l === undefined || l.n === 0 || l.le === null ? null : { n: l.n, le: new Date(l.le) };
}

export interface DemandeAConfirmer {
  id: number; client: string | null; commande: string | null; sujet: string | null; recuLe: Date;
  quoi: 'geste' | 'futurlog'; // `geste` : le service a annoncé une suite ; `futurlog` : Futurlog attend une réponse, la cliente n'attend rien
  depuisQuoi: 'futurlog' | 'reponse' | 'cliente'; depuis: Date; // ce que mesure l'attente : le message de Futurlog, sinon notre réponse qui annonce une suite, sinon le message de la cliente
  preuve: PreuveDemandee | null; ticket: string | null; // Futurlog demande des preuves dans ce ticket
  futurlog: { texte: string | null; le: Date | null } | null; // Futurlog a écrit en dernier et attend une réponse, ou son e-mail est à lire : ce qu'il dit, nettoyé (aussi sur un `geste`)
  sansPiece: boolean; // Futurlog demande des preuves et la cliente n'a rien envoyé (même liste que le formulaire de la demande, lib/pieces-futurlog.ts) ; illisible : faux
  mailFuturlog: boolean; // son message est arrivé par e-mail et le portail n'attend rien de nous ; `futurlog` : son dernier message lu au portail, null s'il n'y est pas
  rembourse: { le: Date; centimes: number | null } | null; // remboursement fait depuis son message : plus jamais proposé, il reste à le lui dire
  etiquettes: readonly string[]; // tout ce dont la cliente parle (lib/etiquettes.ts)
  gestes: string[]; // gestes conseillés gardés par le passage (codes, reponses_pretes)
  question: string | null; ecritLe: Date | null; // ce qu'elle a écrit en dernier, seul (conversation gardée, lib/carte-a-confirmer.ts) ; montré à l'équipe, jamais écrit ailleurs
  reponse: { texte: string | null; type: string | null; le: Date } | null; // ce que le service a répondu
  pieces: AvisAffiche[]; // avis du service sur ses pièces, la plus récente d'abord (AVIS-PIECES-1225)
  faits: FaitCarte[]; // ce que la base sait de la commande ; rien d'inconnu, aucun appel à Shopify ni à Futurlog
  autreCliente?: boolean; // la commande est, dans Shopify, celle d'une autre adresse
  filId: string | null; vu: number | null; vuFil: number | null; // conversation où répondre ; derniers messages connus (de la cliente, du fil), relus à l'envoi
}

const majuscule = (t: string | null): string | null => (t === null || t === '' ? null : t[0]!.toLocaleUpperCase('fr-FR') + t.slice(1));

// Faits des commandes, en lectures groupées ; chacune en échec n'ôte que ses faits. Les produits viennent de la lecture Shopify gardée à l'ouverture de la page de la demande :
// jamais ouverte, ils ne sont pas en base et ne s'affichent pas (le détail des ventes est isolé, jobs/ventes-isolement.test.ts). L'état et l'argent de cette lecture, qui
// changent, ne sont pas repris.
async function lireFaits(db: Db, lignes: readonly { id: number; commande: string | null }[]) {
  const ids = lignes.map((l) => l.id);
  const commandes = [...new Set(lignes.flatMap((l) => l.commande ?? []))];
  const deLaLigne = <T extends { dossier: number | null; commande: string | null }>(xs: readonly T[], l: { id: number; commande: string | null }): T[] => xs.filter((x) => x.dossier === l.id || (l.commande !== null && x.commande === l.commande));
  const ou = (dossier: AnyPgColumn, commande: AnyPgColumn): SQL | undefined => (commandes.length === 0 ? inArray(dossier, ids) : or(inArray(dossier, ids), inArray(commande, commandes)));
  const [observations, etats, retours, service, portail, ecrits, rembourses, faits, clients] = await Promise.all([
    observationsSuivies(db, commandes).catch(() => []),
    etatsFuturlogDe(db, commandes).then((e) => e.lignes, () => []),
    retoursDesCommandes(db, commandes).catch(() => new Map<string, never[]>()),
    db.select({ dossier: ticketsService.dossierId, commande: ticketsService.commande, statut: ticketsService.statut, le: ticketsService.creeLe }).from(ticketsService).where(ou(ticketsService.dossierId, ticketsService.commande)).catch(() => []),
    db.select({ dossier: ticketsPortail.dossierId, commande: ticketsPortail.commande, ticket: ticketsPortail.ticketFuturlog, statut: ticketsPortail.statut, creeLe: ticketsPortail.creeLe }).from(ticketsPortail)
      .where(ou(ticketsPortail.dossierId, ticketsPortail.commande)).orderBy(asc(ticketsPortail.creeLe)).catch(() => []),
    db.select({ dossier: ticketsManuels.dossierId, commande: ticketsManuels.commande, le: sql<Date | string>`coalesce(${ticketsManuels.envoyeLe}, ${ticketsManuels.creeLe})` }).from(ticketsManuels)
      .where(and(ou(ticketsManuels.dossierId, ticketsManuels.commande), notInArray(ticketsManuels.statut, ['annule', 'echec']))).catch(() => []),
    db.select({ dossier: fichesRemboursement.dossierId, commande: fichesRemboursement.commande, le: fichesRemboursement.faiteLe, centimes: fichesRemboursement.differenceRelueCentimes }).from(fichesRemboursement)
      .where(and(ou(fichesRemboursement.dossierId, fichesRemboursement.commande), eq(fichesRemboursement.simulee, false), eq(fichesRemboursement.etat, 'faite'))).orderBy(asc(fichesRemboursement.id)).catch(() => []),
    db.select({ dossier: gestesTable.dossierId, commande: gestesTable.commande, type: gestesTable.type, le: gestesTable.faitLe }).from(gestesTable)
      .where(and(ou(gestesTable.dossierId, gestesTable.commande), eq(gestesTable.simule, false), eq(gestesTable.etat, 'fait'))).orderBy(asc(gestesTable.id)).catch(() => []),
    lireLecturesGardees<ClientShopify>(db, ids.map(cleClientDossier)).catch(() => new Map<string, { valeur: ClientShopify }>()),
  ]);
  // Lecture gardée qui dit que la commande est celle d'une autre adresse : sa facture n'est pas cochée d'avance.
  const autreCliente = (l: { id: number; commande: string | null }): boolean => clients.get(cleClientDossier(l.id))?.valeur?.fiches?.some((f) => f.numero === l.commande && !f.duClient) === true;
  const faitsDe = (l: { id: number; commande: string | null }, photos: number, ticketCite: string | null, maintenant: Date): FaitCarte[] => {
    const fiche = clients.get(cleClientDossier(l.id))?.valeur?.fiches?.find((f) => f.numero === l.commande && f.duClient)?.commande ?? null;
    const commandeLe = fiche === null ? null : new Date(fiche.creeeLe);
    const p = deLaLigne(portail, l).at(-1);
    const ecrit = deLaLigne(ecrits, l).map((x) => new Date(x.le).getTime()).sort((a, b) => a - b).at(-1);
    return faitsDeLaCarte({
      commande: l.commande, commandeLe: commandeLe === null || Number.isNaN(commandeLe.getTime()) ? null : commandeLe, produits: fiche?.lignesSku ?? [],
      observation: observations.find((o) => o.commande === l.commande) ?? null, etat: etats.find((e) => e.commande === l.commande) ?? null, retours: l.commande === null ? [] : retours.get(l.commande) ?? [],
      reclamation: p === undefined ? null : { ticket: p.ticket, creeLe: p.creeLe, resolue: p.statut === 'resolu', citee: p.ticket === ticketCite }, tickets: deLaLigne(service, l), ecritLe: ecrit === undefined ? null : new Date(ecrit),
      dejaFait: [
        ...deLaLigne(rembourses, l).flatMap((x) => (x.le === null ? [] : [{ texte: A_CONFIRMER.faits.rembourse(x.centimes === null ? null : euros(x.centimes)), le: x.le }])),
        ...deLaLigne(faits, l).flatMap((x) => (x.le === null || !Object.hasOwn(A_CONFIRMER.faits.gesteFait, x.type) ? [] : [{ texte: A_CONFIRMER.faits.gesteFait[x.type]!, le: x.le }])),
      ], photos,
    }, maintenant);
  };
  return { faitsDe, autreCliente };
}

export const LIMITE_A_CONFIRMER = 50;
export async function lireDemandesAConfirmer(db: Db, maintenant: Date, boite: string | null): Promise<DemandeAConfirmer[]> {
  const lignes = await db.select({
    id: dossiers.id, client: dossiers.demandeurHache, commande: dossiers.commande, sujet: sujetEnBase, recuLe: dateDemandeEnBase.mapWith((v: unknown) => (v instanceof Date ? v : new Date(String(v)))),
    geste: sql<boolean>`${gesteEnAttenteEnBase}`.mapWith(Boolean), futurlog: sql<boolean>`${futurlogARepondu}`.mapWith(Boolean),
    motif: sql<string | null>`(select "dg"."motif" from "decisions" "dg" where "dg"."dossier_id" = "dossiers"."id" and "dg"."motif" in (${sql.join(MOTIFS_GESTE.map((m) => sql`${m}`), sql`, `)}) order by "dg"."decide_le" desc, "dg"."id" desc limit 1)`,
  }).from(dossiers).where(condition(maintenant)).orderBy(asc(dateDemandeEnBase), asc(dossiers.id)).limit(LIMITE_A_CONFIRMER);
  const ids = lignes.map((l) => l.id);
  if (ids.length === 0) return [];
  const [etiquettes, faites, partis, conversations, conseils, tickets, faits] = await Promise.all([
    etiquettesDesDemandes(db, lignes, boite),
    db.select({ dossier: fichesRemboursement.dossierId, le: fichesRemboursement.faiteLe, centimes: fichesRemboursement.differenceRelueCentimes }).from(fichesRemboursement)
      .where(and(inArray(fichesRemboursement.dossierId, ids), eq(fichesRemboursement.simulee, false), eq(fichesRemboursement.etat, 'faite'))).orderBy(asc(fichesRemboursement.id)),
    db.select({ dossier: envois.dossierId, code: envois.codeMessage, le: envois.envoyeLe, gabarit: redactions.gabarit }).from(envois).leftJoin(redactions, eq(redactions.id, envois.redactionId))
      .where(and(inArray(envois.dossierId, ids), eq(envois.statut, 'envoye'))).orderBy(asc(envois.id)),
    conversationsDesDemandes(db, ids, boite).catch((): Awaited<ReturnType<typeof conversationsDesDemandes>> => new Map()),
    db.execute(sql`select dossier_id as id, to_jsonb(r) -> 'gestes' as gestes from reponses_pretes r where dossier_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`).catch(() => []),
    db.execute(sql`select "dossiers"."id" as id, "fr"."ticket_futurlog" as ticket, "fr"."dernier_message_le" as le, (select m.texte from messages_portail m where m.ticket_futurlog = "fr"."ticket_futurlog" and m.auteur = 'futurlog' order by m.le desc limit 1) as texte
      from "dossiers" join "tickets_portail" "fr" on ("fr"."dossier_id" = "dossiers"."id" or ("fr"."commande" is not null and "fr"."commande" = "dossiers"."commande")) and "fr"."statut" = 'attente_nous' and "fr"."dernier_auteur" = 'futurlog'
      where "dossiers"."id" in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) order by "fr"."dernier_message_le"`).catch(() => []),
    lireFaits(db, lignes),
  ]);
  const avis = await lireAvis(db, [...conversations.values()].flatMap((c) => c.pieces));
  const reponse = new Map(partis.map((e) => [e.dossier!, e] as const)); // la dernière partie
  const conseil = new Map((conseils as unknown as { id: number; gestes: unknown }[]).map((c) => [Number(c.id), Array.isArray(c.gestes) ? c.gestes.filter((g): g is string => typeof g === 'string') : []] as const));
  const ticket = new Map((tickets as unknown as { id: number; ticket: string; le: Date | string | null; texte: string | null }[]).map((t) => [Number(t.id), t] as const));
  // « E-mail de Futurlog à lire » : le portail n'attend rien de nous, mais le même message y est souvent ; le dernier de Futurlog, quel que soit l'état de la réclamation.
  const parMail = lignes.filter((l) => l.geste && !l.futurlog && l.motif === 'mail_futurlog_a_lire').map((l) => l.id);
  const lusAuPortail = parMail.length === 0 ? [] : await db.execute(sql`select distinct on ("dossiers"."id") "dossiers"."id" as id, m.ticket_futurlog as ticket, m.le, m.texte from "dossiers" join messages_portail m on m.auteur = 'futurlog' and (
      m.ticket_futurlog in (select "tp"."ticket_futurlog" from "tickets_portail" "tp" where "tp"."dossier_id" = "dossiers"."id" or "tp"."commande" = "dossiers"."commande") or m.ticket_futurlog in (select "ts"."ticket_futurlog" from "tickets" "ts" where "ts"."dossier_id" = "dossiers"."id"))
      where "dossiers"."id" in (${sql.join(parMail.map((i) => sql`${i}`), sql`, `)}) order by "dossiers"."id", m.le desc`).catch(() => []);
  const mail = new Map((lusAuPortail as unknown as { id: number; ticket: string; le: Date | string; texte: string }[]).map((t) => [Number(t.id), t] as const));
  // Demandes où Futurlog attend des preuves (rares) : a-t-elle envoyé une pièce, dans n'importe laquelle de ses conversations ?
  const preuves = new Map(lignes.flatMap((l) => { const t = l.futurlog ? ticket.get(l.id)?.texte : null; const p = t == null ? null : preuveDemandee(t); return p === null ? [] : [[l.id, p] as const]; }));
  const pieces = new Map(await Promise.all([...preuves.keys()].map(async (id) => [id, await lirePiecesDeLaCliente(db, id, { SAV_MAILBOX: boite ?? undefined })] as const)));
  return lignes.map((l) => {
    const c = conversations.get(l.id);
    const r = reponse.get(l.id);
    const t = l.futurlog ? ticket.get(l.id) : mail.get(l.id);
    const fait = faites.filter((x) => x.dossier === l.id && x.le !== null && x.le.getTime() > l.recuLe.getTime()).at(-1);
    const futurlogLe = t?.le == null ? null : new Date(t.le);
    const repondu = r === undefined || r.le === null ? null : { texte: majuscule(texteDuGabarit(l.commande === null ? r.gabarit : r.gabarit?.replace(/\{commande\}/g, l.commande) ?? null)), type: MODELE_EQUIPE[r.code] ?? null, le: r.le };
    return {
      id: l.id, client: l.client, commande: l.commande, sujet: l.sujet, recuLe: l.recuLe, quoi: l.geste ? 'geste' : 'futurlog', depuisQuoi: futurlogLe !== null ? 'futurlog' : repondu !== null ? 'reponse' : 'cliente', depuis: futurlogLe ?? repondu?.le ?? l.recuLe,
      preuve: preuves.get(l.id) ?? null, sansPiece: pieces.get(l.id)?.length === 0, ticket: t?.ticket ?? null, futurlog: l.futurlog || t !== undefined ? { texte: t?.texte == null ? null : messageDeFuturlog(t.texte), le: futurlogLe } : null,
      mailFuturlog: parMail.includes(l.id),
      rembourse: fait === undefined ? null : { le: fait.le!, centimes: fait.centimes }, etiquettes: etiquettes.get(l.id) ?? [], gestes: (conseil.get(l.id) ?? []).filter((g) => fait === undefined || g !== 'remboursement'),
      question: c?.dernierTexte ?? null, ecritLe: c?.ecritLe == null ? null : new Date(c.ecritLe), reponse: repondu, faits: faits.faitsDe(l, Math.max(c?.photos ?? 0, (pieces.get(l.id) ?? []).filter((p) => /^(?:image|video)\//.test(p.type)).length), t?.texte == null ? null : t.ticket, maintenant),
      pieces: (c?.pieces ?? []).flatMap((p) => avisDeLaPiece(p.messageId, p, avis) ?? []),
      filId: c?.filId ?? null, vu: c?.vu ?? null, vuFil: c?.vuFil ?? null, autreCliente: faits.autreCliente(l),
    };
  });
}

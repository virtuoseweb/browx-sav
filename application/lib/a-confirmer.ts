// « À confirmer », demandes où la cliente a déjà sa réponse et où il reste un geste (A-CONFIRMER-1225, groupe `aConfirmer` de lib/demandes-base.ts) : le service a annoncé
// une suite qu'il ne sait pas faire seul (remboursement, facture, renvoi, vérification), ou Futurlog attend une réponse. Lecture seule ; rien n'est décidé ici.
// Une demande qui a déjà sa fiche (remboursement à valider ou à faire, action à confirmer) n'est pas répétée : la fiche porte le geste.
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { preuveDemandee } from '../../core/preuves-futurlog.ts';
import type { PreuveDemandee } from '../../core/preuves-futurlog.ts';
import { retirerCitationFinale } from '../../jobs/entree.ts';
import { dossiers, envois } from '../../store/schema.ts';
import { lireAvis } from '../../store/avis-pieces.ts';
import { avisDeLaPiece } from './avis-pieces.ts';
import type { AvisAffiche } from './avis-pieces.ts';
import { conversationsDesDemandes } from './conversations-demandes.ts';
import type { ConversationDemande } from './conversations-demandes.ts';
import { ETATS_TENANT_LA_COMMANDE } from '../../core/remboursement.ts';
import { fichesRemboursement } from '../../store/schema-remboursements.ts';
import { redactions } from '../../store/schema-redaction.ts';
import { conditionSegment, dateDemandeEnBase, futurlogARepondu, gesteEnAttenteEnBase, sujetEnBase } from './demandes-base.ts';
import { texteDuGabarit } from './synthese.ts';
import { MODELE_EQUIPE } from './vocabulaire-equipe.ts';
import { A_DECIDER } from './vocabulaire-synthese.ts';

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
  preuve: PreuveDemandee | null; ticket: string | null; // Futurlog demande des preuves dans ce ticket
  rembourse: { le: Date; centimes: number | null } | null; // remboursement fait depuis son message : plus jamais proposé, il reste à le lui dire
  gestes: string[]; // gestes conseillés gardés par le passage (codes, reponses_pretes)
  question: string | null; // début de son dernier message, sans la citation (conversation gardée) ; montré à l'équipe, jamais écrit ailleurs
  reponse: { texte: string | null; type: string | null; le: Date } | null; // ce que le service a répondu
  pieces: AvisAffiche[]; // avis du service sur ses pièces, la plus récente d'abord (AVIS-PIECES-1225)
  filId: string | null; vu: number | null; vuFil: number | null; // conversation où répondre ; derniers messages connus (de la cliente, du fil), relus à l'envoi
}

// Début du message, coupé à un mot, sans sa salutation.
const LONGUEUR_EXTRAIT = 220;
const majuscule = (t: string | null): string | null => (t === null || t === '' ? null : t[0]!.toLocaleUpperCase('fr-FR') + t.slice(1));
export function extrait(texte: string): string | null {
  const t = texte.replace(/\s+/g, ' ').replace(/^\s*(?:bonjour|bonsoir|hello|hi)\b[\s,!.]*/iu, '').trim();
  if (t.length <= LONGUEUR_EXTRAIT) return majuscule(t);
  const coupe = t.slice(0, LONGUEUR_EXTRAIT);
  return majuscule(`${coupe.slice(0, Math.max(coupe.lastIndexOf(' '), LONGUEUR_EXTRAIT - 40))}…`);
}

export const LIMITE_A_CONFIRMER = 50;
export async function lireDemandesAConfirmer(db: Db, maintenant: Date, boite: string | null): Promise<DemandeAConfirmer[]> {
  const lignes = await db.select({
    id: dossiers.id, client: dossiers.demandeurHache, commande: dossiers.commande, sujet: sujetEnBase, recuLe: dateDemandeEnBase.mapWith((v: unknown) => (v instanceof Date ? v : new Date(String(v)))),
    geste: sql<boolean>`${gesteEnAttenteEnBase}`.mapWith(Boolean), futurlog: sql<boolean>`${futurlogARepondu}`.mapWith(Boolean),
  }).from(dossiers).where(condition(maintenant)).orderBy(asc(dateDemandeEnBase), asc(dossiers.id)).limit(LIMITE_A_CONFIRMER);
  const ids = lignes.map((l) => l.id);
  if (ids.length === 0) return [];
  const [faites, partis, conversations, conseils, tickets] = await Promise.all([
    db.select({ dossier: fichesRemboursement.dossierId, le: fichesRemboursement.faiteLe, centimes: fichesRemboursement.differenceRelueCentimes }).from(fichesRemboursement)
      .where(and(inArray(fichesRemboursement.dossierId, ids), eq(fichesRemboursement.simulee, false), eq(fichesRemboursement.etat, 'faite'))).orderBy(asc(fichesRemboursement.id)),
    db.select({ dossier: envois.dossierId, code: envois.codeMessage, le: envois.envoyeLe, gabarit: redactions.gabarit }).from(envois).leftJoin(redactions, eq(redactions.id, envois.redactionId))
      .where(and(inArray(envois.dossierId, ids), eq(envois.statut, 'envoye'))).orderBy(asc(envois.id)),
    conversationsDesDemandes(db, ids, boite).catch(() => new Map<number, ConversationDemande>()),
    db.execute(sql`select dossier_id as id, to_jsonb(r) -> 'gestes' as gestes from reponses_pretes r where dossier_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`).catch(() => []),
    db.execute(sql`select "dossiers"."id" as id, "fr"."ticket_futurlog" as ticket, (select m.texte from messages_portail m where m.ticket_futurlog = "fr"."ticket_futurlog" and m.auteur = 'futurlog' order by m.le desc limit 1) as texte
      from "dossiers" join "tickets_portail" "fr" on ("fr"."dossier_id" = "dossiers"."id" or ("fr"."commande" is not null and "fr"."commande" = "dossiers"."commande")) and "fr"."statut" = 'attente_nous' and "fr"."dernier_auteur" = 'futurlog'
      where "dossiers"."id" in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) order by "fr"."dernier_message_le"`).catch(() => []),
  ]);
  const avis = await lireAvis(db, [...conversations.values()].flatMap((c) => c.pieces));
  const reponse = new Map(partis.map((e) => [e.dossier!, e] as const)); // la dernière partie
  const conseil = new Map((conseils as unknown as { id: number; gestes: unknown }[]).map((c) => [Number(c.id), Array.isArray(c.gestes) ? c.gestes.filter((g): g is string => typeof g === 'string') : []] as const));
  const ticket = new Map((tickets as unknown as { id: number; ticket: string; texte: string | null }[]).map((t) => [Number(t.id), t] as const));
  return lignes.map((l) => {
    const c = conversations.get(l.id);
    const r = reponse.get(l.id);
    const t = l.futurlog ? ticket.get(l.id) : undefined;
    const fait = faites.filter((x) => x.dossier === l.id && x.le !== null && x.le.getTime() > l.recuLe.getTime()).at(-1);
    return {
      id: l.id, client: l.client, commande: l.commande, sujet: l.sujet, recuLe: l.recuLe, quoi: l.geste ? 'geste' : 'futurlog', preuve: t?.texte == null ? null : preuveDemandee(t.texte), ticket: t?.ticket ?? null,
      rembourse: fait === undefined ? null : { le: fait.le!, centimes: fait.centimes }, gestes: (conseil.get(l.id) ?? []).filter((g) => fait === undefined || g !== 'remboursement'), question: c?.dernierTexte == null ? null : extrait(retirerCitationFinale(c.dernierTexte)),
      reponse: r === undefined || r.le === null ? null : { texte: majuscule(texteDuGabarit(l.commande === null ? r.gabarit : r.gabarit?.replace(/\{commande\}/g, l.commande) ?? null)), type: MODELE_EQUIPE[r.code] ?? null, le: r.le },
      pieces: (c?.pieces ?? []).flatMap((p) => avisDeLaPiece(p.messageId, p, avis) ?? []),
      filId: c?.filId ?? null, vu: c?.vu ?? null, vuFil: c?.vuFil ?? null,
    };
  });
}

// Ce qui reste à faire, en une phrase : Futurlog d'abord, puis le geste conseillé par le passage, puis la décision du sujet, sinon tenir ce que la réponse annonce.
const GESTE_A_FAIRE: Readonly<Record<string, string>> = {
  ticket_transporteur: 'Ouvrir ou relancer la réclamation chez Futurlog.', remboursement: 'Décider du remboursement.', annulation: 'Annuler la commande si elle n’est pas partie.',
  modification_adresse: 'Changer l’adresse ou le point relais.', renvoi: 'Renvoyer le produit.', geste_commercial: 'Décider du geste commercial.', facture: 'Envoyer la facture.',
};
export function aFaire(d: Pick<DemandeAConfirmer, 'quoi' | 'preuve' | 'gestes' | 'sujet'>): string {
  if (d.quoi === 'futurlog') return d.preuve === null ? 'Lire la réponse de Futurlog et lui répondre.' : 'Envoyer à Futurlog les preuves qu’il demande.';
  const conseils = d.gestes.flatMap((g) => GESTE_A_FAIRE[g] ?? []);
  if (conseils.length > 0) return conseils.join(' ');
  return (d.sujet === null || !Object.hasOwn(A_DECIDER, d.sujet) ? null : A_DECIDER[d.sujet]!.action) ?? 'Faire ce que la réponse annonce, puis dire la suite à la cliente.';
}

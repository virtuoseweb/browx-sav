// Notifications de l'équipe (NOTIFICATIONS-1215, Simon, 2026-12-15) : calculées à la lecture depuis l'état des demandes (lib/demandes-base.ts),
// jamais inventées. Chacune propose un geste que l'équipe valide ou écarte (store/regler-demandes.ts) :
// - regler_attente : l'équipe a répondu en dernier et la cliente ne répond plus depuis JOURS_SANS_NOUVELLE jours : « passer en Réglée ? » ;
// - cliente_reecrit : la cliente a réécrit après une réponse de l'équipe dans Gmail, sans réponse depuis ;
// - rappel_a_vous : des demandes attendent une réponse depuis plus de JOURS_RAPPEL jours (une notification par jour) ;
// - rappel_gestes : des demandes déjà répondues attendent un geste depuis plus de JOURS_RAPPEL jours (A-CONFIRMER-1225) ;
// - vieilles_a_vous : des demandes attendent depuis plus de JOURS_ANCIENNES jours : à relire, puis régler en une fois celles qui sont finies.
// - urgente : une demande à vous avec une plainte, une menace ou un signalement (decisions.urgente), ou une cliente qui a écrit deux fois sans réponse.
// Urgence et catégorie (Brow.X, 2026-12-17, « au lieu qu'on voit toutes les notifications […] urgent ou peut attendre » ; critères pas encore donnés,
// défaut proposé le 2026-12-19) : Urgent = plainte, menace, signalement ou cliente qui relance ; À traiter = rappels ; Pour info = demandes à clore,
// alertes techniques. Urgentes d'abord. Les alertes techniques (notificationsTechniques) ne sont montrées qu'à l'administration.
// Une notification écartée (clé `<type>:<dossier>:<repère>`) ne revient pas, tant que son repère (une date) ne change pas.
import { and, asc, isNull, sql } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { notificationsDejaEcartees } from '../../store/regler-demandes.ts';
import { alertes, dossiers } from '../../store/schema.ts';
import { clienteApresReponseGmailEnBase, dateDemandeEnBase, exclueEnBase, groupeEnBase, repondueLeEnBase, routeurSql, sujetsDesDossiers } from './demandes-base.ts';
import { sujetAffiche } from './demandes.ts';
import { gestesAnciens } from './a-confirmer.ts';

export const JOURS_SANS_NOUVELLE = 7;
export const JOURS_RAPPEL = 2;
export const JOURS_ANCIENNES = 30;
const JOUR = 86_400_000;
const LIMITE = 50;

export type TypeNotification = 'regler_attente' | 'cliente_reecrit' | 'rappel_a_vous' | 'rappel_gestes' | 'vieilles_a_vous' | 'urgente' | 'technique';
export type Urgence = 'urgent' | 'a_traiter' | 'info';
export type CategorieNotification = 'clientes' | 'rappels' | 'a_clore' | 'technique';
export const URGENCES: Record<Urgence, string> = { urgent: 'Urgent', a_traiter: 'À traiter', info: 'Pour info' };
export const CATEGORIES_NOTIFICATION: Record<CategorieNotification, string> = { clientes: 'Clientes', rappels: 'Rappels', a_clore: 'À clore', technique: 'Technique' };
export const CLASSEMENT: Record<TypeNotification, { urgence: Urgence; categorie: CategorieNotification }> = {
  urgente: { urgence: 'urgent', categorie: 'clientes' },
  cliente_reecrit: { urgence: 'urgent', categorie: 'clientes' },
  rappel_a_vous: { urgence: 'a_traiter', categorie: 'rappels' },
  rappel_gestes: { urgence: 'a_traiter', categorie: 'rappels' },
  vieilles_a_vous: { urgence: 'a_traiter', categorie: 'rappels' },
  regler_attente: { urgence: 'info', categorie: 'a_clore' },
  technique: { urgence: 'info', categorie: 'technique' },
};
const RANG: Record<Urgence, number> = { urgent: 0, a_traiter: 1, info: 2 };
// Urgentes d'abord, puis à traiter, puis pour info ; à urgence égale, la plus ancienne d'abord.
export function trierNotifications<T extends Pick<NotificationEquipe, 'type' | 'le'>>(l: readonly T[]): T[] {
  return [...l].sort((a, b) => RANG[CLASSEMENT[a.type].urgence] - RANG[CLASSEMENT[b.type].urgence] || a.le.getTime() - b.le.getTime());
}
export function filtrerNotifications<T extends Pick<NotificationEquipe, 'type'>>(l: readonly T[], f: { urgence?: Urgence | null; categorie?: CategorieNotification | null }): T[] {
  return l.filter((n) => (f.urgence == null || CLASSEMENT[n.type].urgence === f.urgence) && (f.categorie == null || CLASSEMENT[n.type].categorie === f.categorie));
}
export interface NotificationEquipe {
  cle: string; type: TypeNotification; phrase: string; lien: string; le: Date;
  dossier: number | null; // une demande ; null : un groupe de demandes
  dossiers: number[]; // demandes que « C'est réglé » clôt (vide : aucun geste de clôture)
}

const jour = (d: Date): string => d.toISOString().slice(0, 10).replaceAll('-', '');
const depuis = (d: Date, maintenant: Date): string => {
  const n = Math.max(1, Math.floor((maintenant.getTime() - d.getTime()) / JOUR));
  return n === 1 ? 'depuis hier' : `depuis ${n} jours`;
};
const enDate = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));

export async function notificationsEquipe(db: Pick<Db, 'select'>, maintenant: Date): Promise<NotificationEquipe[]> {
  const groupe = groupeEnBase(maintenant);
  const ouvert = sql`not ${exclueEnBase}`;
  const [gestes, attente, reecrit, aVous, urgentes] = await Promise.all([
    gestesAnciens(db, maintenant, new Date(maintenant.getTime() - JOURS_RAPPEL * JOUR)),
    db.select({ id: dossiers.id, le: repondueLeEnBase.mapWith(enDate) }).from(dossiers)
      .where(and(ouvert, sql`${groupe} = 'attente'`, sql`${repondueLeEnBase} < ${new Date(maintenant.getTime() - JOURS_SANS_NOUVELLE * JOUR).toISOString()}::timestamptz`))
      .orderBy(asc(repondueLeEnBase)).limit(LIMITE),
    db.select({ id: dossiers.id, le: dateDemandeEnBase.mapWith(enDate) }).from(dossiers)
      .where(and(ouvert, sql`${groupe} = 'aVous'`, clienteApresReponseGmailEnBase)).orderBy(asc(dateDemandeEnBase)).limit(LIMITE),
    db.select({ id: dossiers.id, le: dateDemandeEnBase.mapWith(enDate) }).from(dossiers)
      .where(and(ouvert, sql`${groupe} = 'aVous'`, sql`${dateDemandeEnBase} < ${new Date(maintenant.getTime() - JOURS_RAPPEL * JOUR).toISOString()}::timestamptz`)).orderBy(asc(dateDemandeEnBase)).limit(500),
    db.select({ id: dossiers.id, le: dateDemandeEnBase.mapWith(enDate), signalee: sql<boolean>`${signaleeEnBase}` }).from(dossiers)
      .where(and(ouvert, sql`((${groupe} = 'aVous' and (${signaleeEnBase} or ${relanceeEnBase})) or (${groupe} = 'aConfirmer' and ${signaleeEnBase}))`)).orderBy(asc(dateDemandeEnBase)).limit(LIMITE),
  ]);
  const dejaReecrit = new Set(reecrit.map((x) => x.id));
  const urgentesSeules = urgentes.filter((x) => !dejaReecrit.has(x.id));
  const sujets = await sujetsDesDossiers(db, [...attente, ...reecrit, ...urgentesSeules].map((x) => x.id)).catch(() => new Map<number, string | null>());
  const sujet = (id: number): string => sujetAffiche(sujets.get(id) ?? null);
  const borneAnciennes = maintenant.getTime() - JOURS_ANCIENNES * JOUR;
  const anciennes = aVous.filter((x) => x.le.getTime() < borneAnciennes);
  const recentes = aVous.filter((x) => x.le.getTime() >= borneAnciennes);
  const toutes: NotificationEquipe[] = [
    ...urgentesSeules.map((x): NotificationEquipe => ({
      cle: `urgente:${x.id}:${jour(x.le)}`, type: 'urgente', dossier: x.id, dossiers: [], le: x.le, lien: `/dossiers/${x.id}`,
      phrase: x.signalee ? `${sujet(x.id)} : plainte ou demande sensible, ${depuis(x.le, maintenant)}.` : `${sujet(x.id)} : la cliente a écrit plusieurs fois sans réponse, ${depuis(x.le, maintenant)}.`,
    })),
    ...reecrit.map((x): NotificationEquipe => ({
      cle: `cliente_reecrit:${x.id}:${jour(x.le)}`, type: 'cliente_reecrit', dossier: x.id, dossiers: [], le: x.le, lien: `/dossiers/${x.id}`,
      phrase: `${sujet(x.id)} : la cliente a réécrit après votre réponse dans Gmail, ${depuis(x.le, maintenant)}.`,
    })),
    ...(recentes.length === 0 ? [] : [{
      cle: `rappel_a_vous:0:${jour(maintenant)}`, type: 'rappel_a_vous' as const, dossier: null, dossiers: [], le: recentes[0]!.le, lien: '/',
      phrase: `${recentes.length} ${recentes.length === 1 ? 'demande attend' : 'demandes attendent'} une réponse depuis plus de ${JOURS_RAPPEL} jours.`,
    }]),
    ...(gestes === null ? [] : [{
      cle: `rappel_gestes:0:${jour(maintenant)}`, type: 'rappel_gestes' as const, dossier: null, dossiers: [], le: gestes.le, lien: '/remboursements',
      phrase: `${gestes.n} ${gestes.n === 1 ? 'demande répondue attend' : 'demandes répondues attendent'} un geste de votre part depuis plus de ${JOURS_RAPPEL} jours.`,
    }]),
    ...(anciennes.length === 0 ? [] : [{
      cle: `vieilles_a_vous:0:${jour(maintenant)}`, type: 'vieilles_a_vous' as const, dossier: null, dossiers: anciennes.map((x) => x.id), le: anciennes[0]!.le, lien: '/notifications/anciennes',
      phrase: `${anciennes.length} ${anciennes.length === 1 ? 'demande attend' : 'demandes attendent'} depuis plus de ${JOURS_ANCIENNES} jours : relisez-les et passez en Réglées celles qui sont finies.`,
    }]),
    ...attente.map((x): NotificationEquipe => ({
      cle: `regler_attente:${x.id}:${jour(x.le)}`, type: 'regler_attente', dossier: x.id, dossiers: [x.id], le: x.le, lien: `/dossiers/${x.id}`,
      phrase: `${sujet(x.id)} : pas de nouvelle de la cliente ${depuis(x.le, maintenant)} après votre réponse. Passer en Réglée ?`,
    })),
  ];
  const ecartees = await notificationsDejaEcartees(db, toutes.map((n) => n.cle)).catch(() => new Set<string>());
  return trierNotifications(toutes.filter((n) => !ecartees.has(n.cle)));
}

// Plainte, menace, signalement : une décision du routeur (hors rejeu) marquée urgente (core/signalement.ts). Relance : la cliente a écrit au moins
// deux fois (deux décisions du routeur) depuis la dernière réponse de l'équipe ou du service.
const signaleeEnBase = sql.raw(`exists (select 1 from "decisions" "du" where "du"."dossier_id" = "dossiers"."id" and "du"."urgente" and ${routeurSql('du')})`);
const relanceeEnBase = sql`((select count(distinct "dr"."message_gmail") from "decisions" "dr" where "dr"."dossier_id" = "dossiers"."id" and ${sql.raw(routeurSql('dr'))}
  and "dr"."decide_le" > coalesce(${repondueLeEnBase}, '-infinity'::timestamptz)) >= 2)`;

// Notifications techniques (alertes non acquittées : passages, connecteurs, disjoncteurs) : administration seule, jamais montrées à l'équipe.
export async function notificationsTechniques(db: Pick<Db, 'select'>, maintenant: Date): Promise<NotificationEquipe[]> {
  const [l] = await db.select({ n: sql<number>`count(*)`.mapWith(Number), le: sql<Date | null>`min(${alertes.creeLe})` }).from(alertes).where(isNull(alertes.acquitteeLe));
  const n = l?.n ?? 0;
  if (n === 0) return [];
  const le = l?.le == null ? maintenant : enDate(l.le);
  return [{
    cle: `technique:${n}:${jour(maintenant)}`, type: 'technique', dossier: null, dossiers: [], le, lien: '/alertes',
    phrase: `${n} ${n === 1 ? 'alerte technique non acquittée' : 'alertes techniques non acquittées'} (passages, connecteurs).`,
  }];
}

// Demandes de la notification « anciennes » : à relire sur une page, cochées puis réglées en une fois.
export async function demandesAnciennes(db: Pick<Db, 'select'>, maintenant: Date): Promise<{ id: number; le: Date; sujet: string }[]> {
  const l = await db.select({ id: dossiers.id, le: dateDemandeEnBase.mapWith(enDate) }).from(dossiers)
    .where(and(sql`not ${exclueEnBase}`, sql`${groupeEnBase(maintenant)} = 'aVous'`, sql`${dateDemandeEnBase} < ${new Date(maintenant.getTime() - JOURS_ANCIENNES * JOUR).toISOString()}::timestamptz`))
    .orderBy(asc(dateDemandeEnBase)).limit(100);
  const sujets = await sujetsDesDossiers(db, l.map((x) => x.id)).catch(() => new Map<number, string | null>());
  return l.map((x) => ({ ...x, sujet: sujetAffiche(sujets.get(x.id) ?? null) }));
}

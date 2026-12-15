// Notifications de l'équipe (NOTIFICATIONS-1215, Simon, 2026-12-15) : calculées à la lecture depuis l'état des demandes (lib/demandes-base.ts),
// jamais inventées. Chacune propose un geste que l'équipe valide ou écarte (store/regler-demandes.ts) :
// - regler_attente : l'équipe a répondu en dernier et la cliente ne répond plus depuis JOURS_SANS_NOUVELLE jours : « passer en Réglée ? » ;
// - cliente_reecrit : la cliente a réécrit après une réponse de l'équipe dans Gmail, sans réponse depuis ;
// - rappel_a_vous : des demandes attendent une réponse depuis plus de JOURS_RAPPEL jours (une notification par jour) ;
// - vieilles_a_vous : des demandes attendent depuis plus de JOURS_ANCIENNES jours : à relire, puis régler en une fois celles qui sont finies.
// Une notification écartée (clé `<type>:<dossier>:<repère>`) ne revient pas, tant que son repère (une date) ne change pas.
import { and, asc, sql } from 'drizzle-orm';
import type { Db } from '../../store/db.ts';
import { notificationsDejaEcartees } from '../../store/regler-demandes.ts';
import { dossiers } from '../../store/schema.ts';
import { clienteApresReponseGmailEnBase, dateDemandeEnBase, exclueEnBase, groupeEnBase, repondueLeEnBase, sujetsDesDossiers } from './demandes-base.ts';
import { sujetAffiche } from './demandes.ts';

export const JOURS_SANS_NOUVELLE = 7;
export const JOURS_RAPPEL = 2;
export const JOURS_ANCIENNES = 30;
const JOUR = 86_400_000;
const LIMITE = 50;

export type TypeNotification = 'regler_attente' | 'cliente_reecrit' | 'rappel_a_vous' | 'vieilles_a_vous';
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
  const [attente, reecrit, aVous] = await Promise.all([
    db.select({ id: dossiers.id, le: repondueLeEnBase.mapWith(enDate) }).from(dossiers)
      .where(and(ouvert, sql`${groupe} = 'attente'`, sql`${repondueLeEnBase} < ${new Date(maintenant.getTime() - JOURS_SANS_NOUVELLE * JOUR).toISOString()}::timestamptz`))
      .orderBy(asc(repondueLeEnBase)).limit(LIMITE),
    db.select({ id: dossiers.id, le: dateDemandeEnBase.mapWith(enDate) }).from(dossiers)
      .where(and(ouvert, sql`${groupe} = 'aVous'`, clienteApresReponseGmailEnBase)).orderBy(asc(dateDemandeEnBase)).limit(LIMITE),
    db.select({ id: dossiers.id, le: dateDemandeEnBase.mapWith(enDate) }).from(dossiers)
      .where(and(ouvert, sql`${groupe} = 'aVous'`, sql`${dateDemandeEnBase} < ${new Date(maintenant.getTime() - JOURS_RAPPEL * JOUR).toISOString()}::timestamptz`)).orderBy(asc(dateDemandeEnBase)).limit(500),
  ]);
  const sujets = await sujetsDesDossiers(db, [...attente, ...reecrit].map((x) => x.id)).catch(() => new Map<number, string | null>());
  const sujet = (id: number): string => sujetAffiche(sujets.get(id) ?? null);
  const borneAnciennes = maintenant.getTime() - JOURS_ANCIENNES * JOUR;
  const anciennes = aVous.filter((x) => x.le.getTime() < borneAnciennes);
  const recentes = aVous.filter((x) => x.le.getTime() >= borneAnciennes);
  const toutes: NotificationEquipe[] = [
    ...reecrit.map((x): NotificationEquipe => ({
      cle: `cliente_reecrit:${x.id}:${jour(x.le)}`, type: 'cliente_reecrit', dossier: x.id, dossiers: [], le: x.le, lien: `/dossiers/${x.id}`,
      phrase: `${sujet(x.id)} : la cliente a réécrit après votre réponse dans Gmail, ${depuis(x.le, maintenant)}.`,
    })),
    ...(recentes.length === 0 ? [] : [{
      cle: `rappel_a_vous:0:${jour(maintenant)}`, type: 'rappel_a_vous' as const, dossier: null, dossiers: [], le: recentes[0]!.le, lien: '/',
      phrase: `${recentes.length} ${recentes.length === 1 ? 'demande attend' : 'demandes attendent'} une réponse depuis plus de ${JOURS_RAPPEL} jours.`,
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
  return toutes.filter((n) => !ecartees.has(n.cle));
}

// Demandes de la notification « anciennes » : à relire sur une page, cochées puis réglées en une fois.
export async function demandesAnciennes(db: Pick<Db, 'select'>, maintenant: Date): Promise<{ id: number; le: Date; sujet: string }[]> {
  const l = await db.select({ id: dossiers.id, le: dateDemandeEnBase.mapWith(enDate) }).from(dossiers)
    .where(and(sql`not ${exclueEnBase}`, sql`${groupeEnBase(maintenant)} = 'aVous'`, sql`${dateDemandeEnBase} < ${new Date(maintenant.getTime() - JOURS_ANCIENNES * JOUR).toISOString()}::timestamptz`))
    .orderBy(asc(dateDemandeEnBase)).limit(100);
  const sujets = await sujetsDesDossiers(db, l.map((x) => x.id)).catch(() => new Map<number, string | null>());
  return l.map((x) => ({ ...x, sujet: sujetAffiche(sujets.get(x.id) ?? null) }));
}

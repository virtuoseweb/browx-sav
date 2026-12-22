// Notifications écartées par l'équipe (NOTIFICATIONS-1215). « C'est réglé » sur des demandes : store/traitement.ts reglerDemandes (seul module à
// écrire les états de vue), réexporté ici pour les gestes des notifications.
import { inArray } from 'drizzle-orm';
import type { Db } from './db.ts';
import { exigerAuteur } from './reglages.ts';
import { notificationsEcartees } from './schema-fils.ts';
export { CLE_DEMANDE_REGLEE, CLE_DEMANDE_ROUVERTE, REGLER_MAX, reglerDemandes, rouvrirDemande, rouvrirDemandesCloses } from './traitement.ts';

export const CLE_NOTIFICATION = /^[a-z_]{1,30}:[0-9]{1,10}:[0-9A-Za-z_-]{1,40}$/;
export async function ecarterNotification(db: Pick<Db, 'insert'>, d: { auteur: string; cle: string }): Promise<boolean> {
  const auteur = exigerAuteur(d.auteur);
  if (!CLE_NOTIFICATION.test(d.cle)) return false;
  await db.insert(notificationsEcartees).values({ cle: d.cle, auteur }).onConflictDoNothing();
  return true;
}
export async function notificationsDejaEcartees(db: Pick<Db, 'select'>, cles: string[]): Promise<Set<string>> {
  if (cles.length === 0) return new Set();
  const l = await db.select({ cle: notificationsEcartees.cle }).from(notificationsEcartees).where(inArray(notificationsEcartees.cle, cles));
  return new Set(l.map((x) => x.cle));
}

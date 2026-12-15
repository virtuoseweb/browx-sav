// Compteur de « Notifications » du menu (NOTIFICATIONS-1215) : le nombre de notifications à voir ; base illisible : rien plutôt qu'un faux zéro.
import { cache } from 'react';
import { base } from '../lib/base.ts';
import { notificationsEquipe } from '../lib/notifications.ts';
import { PastilleCompteur } from './pastille-compteur.tsx';

// Une seule lecture par requête : le menu et la page Notifications la partagent (React cache).
export const notificationsDeLaRequete = cache(() => notificationsEquipe(base().db, new Date()));

export async function CompteurNotifications() {
  const n = await Promise.resolve().then(() => notificationsDeLaRequete()).then((l) => l.length, () => null);
  if (n === null || n === 0) return null;
  return <PastilleCompteur c={{ texte: n > 99 ? '99+' : String(n), libelle: `${n} notification${n > 1 ? 's' : ''}`, famille: 'etat-attention' }} donnee="notifications" />;
}

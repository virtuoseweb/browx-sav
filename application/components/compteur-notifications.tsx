// Compteur de « Notifications » du menu (NOTIFICATIONS-1215) : le nombre de notifications à voir ; base illisible : rien plutôt qu'un faux zéro.
import { cache } from 'react';
import { base } from '../lib/base.ts';
import { CLASSEMENT, notificationsEquipe } from '../lib/notifications.ts';
import { PastilleCompteur } from './pastille-compteur.tsx';

// Une seule lecture par requête : le menu et la page Notifications la partagent (React cache).
export const notificationsDeLaRequete = cache(() => notificationsEquipe(base().db, new Date()));

export async function CompteurNotifications() {
  // Une notification urgente (plainte, menace, cliente qui relance) colore la pastille en rouge.
  const l = await Promise.resolve().then(() => notificationsDeLaRequete()).catch(() => null);
  const n = l?.length ?? 0;
  if (l === null || n === 0) return null;
  const urgent = l.some((x) => CLASSEMENT[x.type].urgence === 'urgent');
  return <PastilleCompteur c={{ texte: n > 99 ? '99+' : String(n), libelle: `${n} notification${n > 1 ? 's' : ''}`, famille: urgent ? 'etat-echec' : 'etat-attention' }} donnee="notifications" />;
}

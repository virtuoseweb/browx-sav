// Compteur de « Notifications » du menu (NOTIFICATIONS-1215) : le nombre de notifications à voir ; base illisible : rien plutôt qu'un faux zéro.
import { base } from '../lib/base.ts';
import { notificationsEquipe } from '../lib/notifications.ts';
import { PastilleCompteur } from './pastille-compteur.tsx';

export async function CompteurNotifications() {
  const n = await Promise.resolve().then(() => notificationsEquipe(base().db, new Date())).then((l) => l.length, () => null);
  if (n === null || n === 0) return null;
  return <PastilleCompteur c={{ texte: n > 99 ? '99+' : String(n), libelle: `${n} notification${n > 1 ? 's' : ''}`, famille: 'etat-attention' }} donnee="notifications" />;
}

// Notifications de l'équipe (NOTIFICATIONS-1215) : ce qui demande un geste, calculé depuis l'état des demandes (lib/notifications.ts). Chaque carte
// propose son geste : ouvrir, passer en Réglée (validation de l'équipe), ou écarter.
import 'server-only';
import Link from 'next/link';
import { EnTete, EtatVide } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { notificationsEquipe } from '../../../lib/notifications.ts';
import type { NotificationEquipe } from '../../../lib/notifications.ts';
import { ecarter, regler } from './commandes-notifications.ts';

export const metadata = { title: 'Notifications · SAV Brow.X' };

const TITRE: Record<NotificationEquipe['type'], string> = {
  cliente_reecrit: 'La cliente a réécrit',
  rappel_a_vous: 'Rappel',
  vieilles_a_vous: 'Demandes anciennes',
  regler_attente: 'Passer en Réglée ?',
};

export default async function Notifications({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const r = await searchParams;
  const reglees = typeof r.reglees === 'string' ? Number(r.reglees) : null;
  const liste = await notificationsEquipe(base().db, new Date()).catch(() => null);
  return (
    <>
      <EnTete titre="Notifications" />
      {reglees !== null && <p className="secondaire" role="status">{reglees === 0 ? 'Rien à changer.' : `${reglees} ${reglees === 1 ? 'demande passée' : 'demandes passées'} en Réglée.`}</p>}
      {liste === null ? <p className="secondaire">Les notifications ne se lisent pas pour l’instant. Réessayez dans un instant.</p>
        : liste.length === 0 ? <EtatVide>Rien à signaler.</EtatVide>
        : (
          <ul className="liste-notifications">
            {liste.map((n) => (
              <li key={n.cle} className="carte notification" data-notification={n.type}>
                <p className="notification-titre">{TITRE[n.type]}</p>
                <p>{n.phrase}</p>
                <div className="form-ligne">
                  <Link className="bouton bouton-secondaire" href={n.lien}>{n.type === 'vieilles_a_vous' ? 'Les relire' : 'Ouvrir'}</Link>
                  {n.type === 'regler_attente' && (
                    <form action={regler}>
                      {n.dossiers.map((d) => <input key={d} type="hidden" name="dossier" value={d} />)}
                      <button type="submit" className="bouton bouton-principal" data-regler>C’est réglé</button>
                    </form>
                  )}
                  <form action={ecarter}>
                    <input type="hidden" name="cle" value={n.cle} />
                    <button type="submit" className="bouton bouton-secondaire" data-ecarter>Écarter</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
    </>
  );
}

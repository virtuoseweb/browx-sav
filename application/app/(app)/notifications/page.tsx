// Notifications de l'équipe (NOTIFICATIONS-1215) : ce qui demande un geste, calculé depuis l'état des demandes (lib/notifications.ts). Chaque carte
// nomme la cliente et montre un aperçu de sa demande (sujet, son dernier message, lu en base) avant le geste : ouvrir, passer en Réglée (validation
// de l'équipe), ou écarter. Les cartes sont une liste de la page, jamais des fenêtres flottantes (la classe `.notification` est celle du toast).
import 'server-only';
import Link from 'next/link';
import { desc, inArray } from 'drizzle-orm';
import { EnTete, EtatVide } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { notificationsDeLaRequete } from '../../../components/compteur-notifications.tsx';
import type { NotificationEquipe } from '../../../lib/notifications.ts';
import { clientesDesDecisions, nomAffiche, nomsDesClientes } from '../../../lib/noms-clients.ts';
import { nomLuDuFil } from '../../../lib/nom-affiche.ts';
import { extraitDeLaCliente } from '../../../lib/aujourdhui.ts';
import { boiteSav, filAffiche } from '../../../lib/lecture-directe.ts';
import { lireFilsGardes } from '../../../../store/fils-gardes.ts';
import { roleCourant } from '../../../lib/role.ts';
import { estAdresseBrowX } from '../../../../jobs/entree.ts';
import { decisions } from '../../../../store/schema.ts';
import { ecarter, regler } from './commandes-notifications.ts';
import './notifications.css';

export const metadata = { title: 'Notifications · SAV Brow.X' };

const TITRE: Record<NotificationEquipe['type'], string> = {
  cliente_reecrit: 'La cliente a réécrit',
  rappel_a_vous: 'Rappel',
  vieilles_a_vous: 'Demandes anciennes',
  regler_attente: 'Passer en Réglée ?',
};

interface Apercu { nom: string; extrait: string | null }

// Cliente et dernier message de chaque demande nommée : dernière décision du routeur (empreinte, n° de commande), fils gardés en base.
async function apercus(ids: number[], role: 'admin' | 'equipe'): Promise<Map<number, Apercu>> {
  if (ids.length === 0) return new Map();
  const { db } = base();
  const l = await db.select({ id: decisions.id, dossier: decisions.dossierId, fil: decisions.filId }).from(decisions)
    .where(inArray(decisions.dossierId, ids)).orderBy(desc(decisions.id));
  const derniere = new Map<number, { id: number; fil: string }>();
  for (const x of l) if (x.dossier !== null && !derniere.has(x.dossier)) derniere.set(x.dossier, { id: x.id, fil: x.fil });
  const boite = boiteSav(process.env);
  const [noms, lus] = await Promise.all([
    clientesDesDecisions([...derniere.values()].map((d) => d.id)).then(async (c) => ({ c, n: await nomsDesClientes(c) })).catch(() => null),
    // Base seule (fils gardés par la collecte) : aucune attente de Gmail sur cette page.
    lireFilsGardes(db, [...new Set([...derniere.values()].map((d) => d.fil))]).catch(() => new Map()),
  ]);
  const fils = new Map([...lus.entries()].map(([id, g]) => [id, filAffiche(g.fil)] as const));
  return new Map([...derniere.entries()].map(([dossier, d]) => {
    const f = fils.get(d.fil);
    const nomMail = f === undefined ? null : nomLuDuFil(f.messages, (a) => boite !== null && estAdresseBrowX(a.trim(), boite));
    const nom = nomAffiche(noms?.n ?? null, noms?.c.get(d.id)?.empreinte ?? null, role, nomMail);
    return [dossier, { nom, extrait: f === undefined ? null : extraitDeLaCliente(f.messages, boite) }];
  }));
}

export default async function Notifications({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [r, role] = await Promise.all([searchParams, roleCourant()]);
  const reglees = typeof r.reglees === 'string' ? Number(r.reglees) : null;
  const liste = await notificationsDeLaRequete().catch(() => null);
  const vus = liste === null ? new Map<number, Apercu>()
    : await apercus([...new Set(liste.flatMap((n) => (n.dossier === null ? [] : [n.dossier])))], role ?? 'equipe').catch(() => new Map<number, Apercu>());
  return (
    <>
      <EnTete titre="Notifications" />
      {reglees !== null && <p className="secondaire" role="status">{reglees === 0 ? 'Rien à changer.' : `${reglees} ${reglees === 1 ? 'demande passée' : 'demandes passées'} en Réglée.`}</p>}
      {liste === null ? <p className="secondaire">Les notifications ne se lisent pas pour l’instant. Réessayez dans un instant.</p>
        : liste.length === 0 ? <EtatVide>Rien à signaler.</EtatVide>
        : (
          <ul className="liste-notifications">
            {liste.map((n) => {
              const a = n.dossier === null ? undefined : vus.get(n.dossier);
              return (
                <li key={n.cle} className="carte notification-carte" data-notification={n.type}>
                  <p className="notification-titre">
                    <strong>{TITRE[n.type]}</strong>
                    {a !== undefined && <span data-notification-cliente> · {a.nom}</span>}
                  </p>
                  <p>{n.phrase}</p>
                  {a !== undefined && (
                    <details className="notification-apercu" data-notification-apercu>
                      <summary>Voir la demande</summary>
                      <p className="secondaire">{a.extrait === null ? 'Son dernier message ne se lit pas ici : ouvrez la demande.' : `Son dernier message : « ${a.extrait} »`}</p>
                    </details>
                  )}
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
              );
            })}
          </ul>
        )}
    </>
  );
}

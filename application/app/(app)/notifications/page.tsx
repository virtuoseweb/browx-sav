// Notifications de l'équipe (NOTIFICATIONS-1215) : ce qui demande un geste, calculé depuis l'état des demandes (lib/notifications.ts). Chaque carte
// nomme la cliente et montre un aperçu de sa demande (sujet, son dernier message, lu en base) avant le geste : ouvrir, passer en Réglée (validation
// de l'équipe), ou écarter. Les cartes sont une liste de la page, jamais des fenêtres flottantes (la classe `.notification` est celle du toast).
import 'server-only';
import Link from 'next/link';
import { desc, inArray } from 'drizzle-orm';
import { EnTete, EtatVide } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { notificationsDeLaRequete } from '../../../components/compteur-notifications.tsx';
import { CATEGORIES_NOTIFICATION, CLASSEMENT, URGENCES, filtrerNotifications, notificationsTechniques, trierNotifications } from '../../../lib/notifications.ts';
import type { CategorieNotification, NotificationEquipe, Urgence } from '../../../lib/notifications.ts';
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
  urgente: 'À regarder en premier',
  technique: 'Alertes techniques',
};
const lire = <K extends string>(v: unknown, cles: Record<K, string>): K | null => (typeof v === 'string' && Object.hasOwn(cles, v) ? (v as K) : null);
const lienFiltre = (f: { urgence: Urgence | null; categorie: CategorieNotification | null }): string => {
  const q = new URLSearchParams();
  if (f.urgence !== null) q.set('urgence', f.urgence);
  if (f.categorie !== null) q.set('categorie', f.categorie);
  const t = q.toString();
  return t === '' ? '/notifications' : `/notifications?${t}`;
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
  const urgence = lire(r.urgence, URGENCES);
  const categorie = lire(r.categorie, CATEGORIES_NOTIFICATION);
  // L'équipe ne voit que ce qui la concerne ; les alertes techniques (passages, connecteurs) s'ajoutent pour l'administration seule.
  const [equipe, techniques] = await Promise.all([
    notificationsDeLaRequete().catch(() => null),
    role === 'admin' ? notificationsTechniques(base().db, new Date()).catch(() => []) : Promise.resolve([]),
  ]);
  const toutes = equipe === null ? null : trierNotifications([...equipe, ...techniques]);
  const liste = toutes === null ? null : filtrerNotifications(toutes, { urgence, categorie });
  const compte = (f: { urgence?: Urgence | null; categorie?: CategorieNotification | null }): number => (toutes === null ? 0 : filtrerNotifications(toutes, f).length);
  // Seulement les catégories présentes (ou celle choisie) : l'équipe ne voit jamais « Technique ».
  const categoriesVues = (Object.keys(CATEGORIES_NOTIFICATION) as CategorieNotification[]).filter((c) => c === categorie || compte({ categorie: c }) > 0);
  const vus = liste === null ? new Map<number, Apercu>()
    : await apercus([...new Set(liste.flatMap((n) => (n.dossier === null ? [] : [n.dossier])))], role ?? 'equipe').catch(() => new Map<number, Apercu>());
  return (
    <>
      <EnTete titre="Notifications" />
      {reglees !== null && <p className="secondaire" role="status">{reglees === 0 ? 'Rien à changer.' : `${reglees} ${reglees === 1 ? 'demande passée' : 'demandes passées'} en Réglée.`}</p>}
      {toutes !== null && toutes.length > 0 && (
        <nav className="notifications-filtres" aria-label="Trier les notifications">
          <div className="segmente" data-filtre-urgence>
            <Link href={lienFiltre({ urgence: null, categorie })} aria-current={urgence === null ? 'page' : undefined}>Toutes</Link>
            {(Object.keys(URGENCES) as Urgence[]).filter((u) => u === urgence || compte({ urgence: u, categorie }) > 0).map((u) => (
              <Link key={u} href={lienFiltre({ urgence: u, categorie })} aria-current={urgence === u ? 'page' : undefined} data-urgence={u}>
                {URGENCES[u]} ({compte({ urgence: u, categorie })})
              </Link>
            ))}
          </div>
          <div className="segmente" data-filtre-categorie>
            <Link href={lienFiltre({ urgence, categorie: null })} aria-current={categorie === null ? 'page' : undefined}>Tout</Link>
            {categoriesVues.map((c) => (
              <Link key={c} href={lienFiltre({ urgence, categorie: c })} aria-current={categorie === c ? 'page' : undefined}>
                {CATEGORIES_NOTIFICATION[c]} ({compte({ urgence, categorie: c })})
              </Link>
            ))}
          </div>
        </nav>
      )}
      {liste === null ? <p className="secondaire">Les notifications ne se lisent pas pour l’instant. Réessayez dans un instant.</p>
        : liste.length === 0 ? <EtatVide>{toutes !== null && toutes.length > 0 ? 'Rien dans ce choix.' : 'Rien à signaler.'}</EtatVide>
        : (
          <ul className="liste-notifications">
            {liste.map((n) => {
              const a = n.dossier === null ? undefined : vus.get(n.dossier);
              return (
                <li key={n.cle} className="carte notification-carte" data-notification={n.type} data-urgence={CLASSEMENT[n.type].urgence}>
                  <p className="notification-titre">
                    <span className="notification-urgence" data-urgence={CLASSEMENT[n.type].urgence}>{URGENCES[CLASSEMENT[n.type].urgence]}</span>{' '}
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
                    <Link className="bouton bouton-secondaire" href={n.lien}>{n.type === 'vieilles_a_vous' ? 'Les relire' : n.type === 'technique' ? 'Voir les alertes' : 'Ouvrir'}</Link>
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
      {role === 'admin' && <p className="secondaire"><Link href="/notifications/anciennes">Clore toutes les demandes jusqu’à une date</Link></p>}
    </>
  );
}

// Demandes anciennes (NOTIFICATIONS-1215) : celles qui attendent depuis plus de 30 jours, à relire ; l'équipe coche celles qui sont finies et les
// passe en Réglées en une fois. Rien n'est coché d'avance : une cliente sans réponse ne disparaît jamais sans qu'une personne l'ait décidé.
import 'server-only';
import Link from 'next/link';
import { EnTete, EtatVide } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { JOURS_ANCIENNES, demandesAnciennes } from '../../../../lib/notifications.ts';
import { regler } from '../commandes-notifications.ts';

export const metadata = { title: 'Demandes anciennes · SAV Brow.X' };
const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });

export default async function Anciennes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const r = await searchParams;
  const reglees = typeof r.reglees === 'string' ? Number(r.reglees) : null;
  const liste = await demandesAnciennes(base().db, new Date()).catch(() => null);
  return (
    <>
      <EnTete titre="Demandes anciennes" />
      <p className="secondaire">Elles attendent depuis plus de {JOURS_ANCIENNES} jours. Cochez celles qui sont finies, puis « Passer en Réglées ».</p>
      {reglees !== null && <p className="secondaire" role="status">{`${reglees} ${reglees === 1 ? 'demande passée' : 'demandes passées'} en Réglée.`}</p>}
      {liste === null ? <p className="secondaire">La liste ne se lit pas pour l’instant.</p>
        : liste.length === 0 ? <EtatVide>Aucune demande ancienne.</EtatVide>
        : (
          <form action={regler}>
            <input type="hidden" name="retour" value="/notifications/anciennes" />
            <ul className="liste-notifications">
              {liste.map((d) => (
                <li key={d.id} className="form-ligne">
                  <label><input type="checkbox" name="dossier" value={d.id} /> {d.sujet}, demande du {date.format(d.le)}</label>
                  <Link href={`/dossiers/${d.id}`}>Ouvrir</Link>
                </li>
              ))}
            </ul>
            <button type="submit" className="bouton bouton-principal" data-regler-anciennes>Passer en Réglées</button>
          </form>
        )}
    </>
  );
}

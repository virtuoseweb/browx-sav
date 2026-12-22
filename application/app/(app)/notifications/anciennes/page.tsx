// Demandes anciennes (NOTIFICATIONS-1215) : celles qui attendent depuis plus de 30 jours, à relire ; l'équipe coche celles qui sont finies et les
// passe en Réglées en une fois. Rien n'est coché d'avance : une cliente sans réponse ne disparaît jamais sans qu'une personne l'ait décidé.
import 'server-only';
import Link from 'next/link';
import { EnTete, EtatVide } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { JOURS_ANCIENNES, demandesAnciennes } from '../../../../lib/notifications.ts';
import { cloreAvant, regler } from '../commandes-notifications.ts';
import { roleCourant } from '../../../../lib/role.ts';
import { demandesAClore, finDuJourParis } from '../../../../lib/clore-anciennes.ts';
import { GROUPES_DEMANDES } from '../../../../lib/vocabulaire-equipe.ts';
import type { GroupeDemandes } from '../../../../lib/vocabulaire-equipe.ts';

export const metadata = { title: 'Demandes anciennes · SAV Brow.X' };
const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });

export default async function Anciennes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const r = await searchParams;
  const reglees = typeof r.reglees === 'string' ? Number(r.reglees) : null;
  const [liste, role] = await Promise.all([demandesAnciennes(base().db, new Date()).catch(() => null), roleCourant()]);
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
      {role === 'admin' && <CloreAvant jour={typeof r.avant === 'string' ? r.avant : null} />}
    </>
  );
}

// Administration seule (Brow.X, 2026-12-19 : « tous les dossiers jusqu'à présent bien archivés/clôturés ») : compter d'abord, puis clore après
// confirmation. Le geste et son journal sont ceux de « C'est réglé » (lib/clore-anciennes.ts).
const jourParis = (d: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d);
async function CloreAvant({ jour }: { jour: string | null }) {
  const maintenant = new Date();
  const choisi = jour ?? jourParis(maintenant);
  const avant = finDuJourParis(choisi, maintenant);
  const liste = jour === null || avant === null ? null : await demandesAClore(base().db, avant, maintenant).catch(() => null);
  const aClore = liste?.filter((d) => d.gardee === null) ?? [];
  const gardees = (liste?.length ?? 0) - aClore.length;
  const parGroupe = new Map<GroupeDemandes, number>();
  for (const d of aClore) parGroupe.set(d.groupe, (parGroupe.get(d.groupe) ?? 0) + 1);
  return (
    <section className="carte notification-carte" data-clore-avant>
      <h2>Clore toutes les demandes jusqu’à une date</h2>
      <form className="form-ligne" method="get">
        <label>Jusqu’au <input className="champ" type="date" name="avant" defaultValue={choisi} max={jourParis(maintenant)} /></label>
        <button type="submit" className="bouton bouton-secondaire">Compter</button>
      </form>
      {jour !== null && avant === null && <p className="secondaire">Choisissez une date passée.</p>}
      {jour !== null && avant !== null && liste === null && <p className="secondaire">Le compte ne se lit pas pour l’instant.</p>}
      {liste !== null && (
        <>
          <p>{aClore.length === 0 ? 'Aucune demande à clore.' : `${aClore.length} ${aClore.length === 1 ? 'demande passera' : 'demandes passeront'} en Réglées.`}</p>
          {parGroupe.size > 0 && <ul className="secondaire">{[...parGroupe].map(([g, n]) => <li key={g}>{GROUPES_DEMANDES[g]} : {n}</li>)}</ul>}
          {gardees > 0 && <p className="secondaire">{gardees} {gardees === 1 ? 'reste ouverte' : 'restent ouvertes'} : en attente de la cliente, suivi Futurlog ou envoi en cours.</p>}
          {aClore.length > 0 && (
            <form action={cloreAvant} className="form-ligne">
              <input type="hidden" name="avant" value={choisi} />
              <label><input type="checkbox" name="confirme" value="oui" required /> Je confirme</label>
              <button type="submit" className="bouton bouton-principal" data-clore-avant-confirmer>Clore les {aClore.length} demandes</button>
            </form>
          )}
        </>
      )}
    </section>
  );
}

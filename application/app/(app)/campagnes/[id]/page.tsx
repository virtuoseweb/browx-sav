// Une campagne SAV (lot L9) : type, auteur, critères, cibles avec leur issue et le lien vers chaque dossier. Une campagne `message`
// interrompue se reprend ici (texte ressaisi, vérifié contre l'empreinte par le serveur), par l'administration seulement.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { ID_CAMPAGNE } from '../../../../lib/campagnes.ts';
import { Section, dateParis } from '../../../../components/crm.tsx';
import { REPRISE_EN_COURS_MS, requeteCampagne, requeteCiblesDe } from '../../../../../store/campagnes.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { ReprendreCampagne } from '../campagne-client.tsx';
import { reprendreRelance } from '../commandes-campagne.ts';
import '../campagnes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Campagne · SAV Brow.X' };

const CODE = /^[a-z0-9_]{1,60}$/;

export default async function Campagne({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id: brut } = await params;
  const q = await searchParams;
  const relance = typeof q.relance === 'string' && CODE.test(q.relance) ? q.relance : null;
  const refusRelance = typeof q.refus === 'string' && CODE.test(q.refus) ? q.refus : null;
  if (!ID_CAMPAGNE.test(brut)) notFound();
  const id = Number(brut);
  const { db } = base();
  const [[c], cibles] = await Promise.all([requeteCampagne(db, id), requeteCiblesDe(db, id)]);
  if (c === undefined) notFound();
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) ?? 'equipe';
  const maintenant = Date.now();
  // Restantes : sans issue, ou `en_cours` depuis plus de 2 minutes (onglet fermé en route) ; la prise reste atomique côté serveur.
  const restantes = cibles.filter((x) => x.issue === null || (x.issue === 'en_cours' && maintenant - x.majLe.getTime() > REPRISE_EN_COURS_MS)).map((x) => x.filId);
  const criteres = Object.entries((c.criteres ?? {}) as Record<string, unknown>).filter(([, v]) => v !== null);
  const sansIssue = cibles.filter((x) => x.issue === null).length;
  return (
    <>
      <header className="entete-page">
        <p className="caption-mono secondaire crm-sans-marge"><Link href="/campagnes">Campagnes</Link></p>
        <h1 className="display-md">Campagne n° {c.id}</h1>
        <p className="secondaire crm-sans-marge">
          {c.type === 'message' ? 'Message de l\'équipe' : 'Relance du flux'} · {c.auteur} · {dateParis(c.creeLe)} · {c.nbCibles} cible{c.nbCibles > 1 ? 's' : ''} · {c.statut === 'terminee' ? 'terminée' : 'en cours'}
        </p>
        <p className="code secondaire crm-sans-marge">critères : {criteres.length === 0 ? 'aucun' : criteres.map(([k, v]) => `${k} = ${String(v)}`).join(' · ')}</p>
      </header>

      {c.type === 'message' && c.statut === 'en_cours' && restantes.length > 0 && (
        <Section titre="Reprendre" id="titre-reprendre">
          {role === 'admin'
            ? <ReprendreCampagne id={c.id} restantes={restantes} />
            : <p className="secondaire crm-sans-marge">Reprise réservée aux adresses d&apos;administration.</p>}
        </Section>
      )}

      {c.type === 'relance' && c.statut === 'en_cours' && sansIssue > 0 && (
        <Section titre="Relancer le passage" id="titre-relancer">
          <p className="secondaire crm-sans-marge">
            {sansIssue} cible{sansIssue > 1 ? 's' : ''} sans issue (lancement incertain ou refusé, verrou tenu, lecture Gmail en échec passager). Le passage
            « campagne » les relit seules et refait tous les contrôles avant de décider.
          </p>
          {relance !== null && <p className="secondaire crm-sans-marge" role="status" data-relance={relance}>Lancement : {relance}.</p>}
          {refusRelance !== null && <p className="cp-alerte" role="alert" data-refus={refusRelance}>Refusé : {refusRelance}.</p>}
          {role === 'admin'
            ? (
              <form action={reprendreRelance} data-relancer={c.id}>
                <input type="hidden" name="campagne" value={c.id} />
                <button type="submit" className="bouton bouton-principal">Relancer le passage</button>
              </form>
            )
            : <p className="secondaire crm-sans-marge">Relance réservée aux adresses d&apos;administration.</p>}
        </Section>
      )}

      <Section titre="Cibles" id="titre-cibles">
        <div className="tableau-cadre crm-cadre">
          <table className="crm-table">
            <thead><tr><th>Dossier</th><th>Fil</th><th>Issue</th><th>Mise à jour</th></tr></thead>
            <tbody>
              {cibles.map((x) => (
                <tr key={x.filId} data-fil={x.filId} data-issue={x.issue ?? 'a_traiter'}>
                  <td data-label="Dossier"><Link href={`/dossiers/${x.dossierId}`} className="code crm-fort">n° {x.dossierId}</Link></td>
                  <td data-label="Fil" className="code">{x.filId}</td>
                  <td data-label="Issue" className="code">{x.issue ?? 'à traiter'}</td>
                  <td data-label="Mise à jour" className="code">{dateParis(x.majLe)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}

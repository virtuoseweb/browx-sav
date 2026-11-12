// Campagnes SAV (lot L9, docs/application.md §3) : liste des campagnes, plus récentes d'abord, issues comptées par campagne (une requête).
// Une campagne agit sur une sélection de dossiers existants, chacun dans son fil ; la création est réservée à l'administration.
import Link from 'next/link';
import { base } from '../../../lib/base.ts';
import { Section, dateParis } from '../../../components/crm.tsx';
import { requeteCampagnes } from '../../../../store/campagnes.ts';
import './campagnes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Campagnes · SAV Brow.X' };

const LIGNES = 50;

export default async function Campagnes() {
  const liste = await requeteCampagnes(base().db, LIGNES);
  return (
    <>
      <header className="entete-page">
        <h1 className="display-md">Campagnes</h1>
        <p className="secondaire crm-sans-marge">
          Un message de l&apos;équipe ou une relance du flux, sur une sélection de dossiers existants. Chaque dossier reçoit dans son propre fil, jamais deux réponses.
        </p>
      </header>
      <Section titre={`${liste.length} campagne${liste.length > 1 ? 's' : ''}`} id="titre-campagnes"
        action={<Link href="/campagnes/nouvelle" className="bouton bouton-principal">Nouvelle campagne</Link>}>
        {liste.length === 0
          ? <div className="etat-vide"><p>Aucune campagne.</p></div>
          : (
            <div className="tableau-cadre crm-cadre">
              <table className="crm-table">
                <thead><tr><th>Campagne</th><th>Type</th><th>Auteur</th><th>Créée le</th><th className="nombre">Cibles</th><th>Statut</th><th>Issues</th></tr></thead>
                <tbody>
                  {liste.map((c) => (
                    <tr key={c.id} data-campagne={c.id}>
                      <td data-label="Campagne"><Link href={`/campagnes/${c.id}`} className="code crm-fort">n° {c.id}</Link></td>
                      <td data-label="Type" className="code">{c.type}</td>
                      <td data-label="Auteur" className="code">{c.auteur}</td>
                      <td data-label="Créée le" className="code">{dateParis(c.creeLe)}</td>
                      <td data-label="Cibles" className="nombre">{c.nbCibles}</td>
                      <td data-label="Statut" className="code">{c.statut === 'terminee' ? 'terminée' : 'en cours'}</td>
                      <td data-label="Issues" className="code">{Object.entries(c.issues).sort().map(([k, n]) => `${k} ${n}`).join(' · ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Section>
    </>
  );
}

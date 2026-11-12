// Tableau de bord (phase 5, lot 0) : rendu serveur, base seule. Derniers passages (statut, mode, comptes principaux) et dossiers ouverts.
import { base } from '../../lib/base.ts';
import { derniersPassages, dossiersOuverts } from '../../lib/tableau-de-bord.ts';
import type { PassageLu } from '../../lib/tableau-de-bord.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Tableau de bord · SAV Brow.X' };

const NB_PASSAGES = 10;

const dateParis = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });

const STATUT: Record<PassageLu['statut'], { libelle: string; classe: string }> = {
  reussi: { libelle: 'réussi', classe: 'etat-envoi' },
  echec: { libelle: 'en échec', classe: 'etat-echec' },
  en_cours: { libelle: 'en cours', classe: 'etat-attention' },
};
const MODE: Record<PassageLu['mode'], string> = { ombre: 'etat-ombre', brouillon: 'etat-brouillon', envoi: 'etat-envoi' };

function Marqueur({ classe, libelle }: { classe: string; libelle: string }) {
  return <span className={`marqueur ${classe}`}><span className="pastille" aria-hidden="true" />{libelle}</span>;
}

// Comptes principaux du passage (jobs/passage.ts) ; absents : 0.
const compte = (p: PassageLu, cle: string): number => p.comptes?.[cle] ?? 0;

export default async function TableauDeBord() {
  const { db } = base();
  const [passages, ouverts] = await Promise.all([derniersPassages(db, NB_PASSAGES), dossiersOuverts(db, new Date())]);
  const dernier = passages[0];
  return (
    <>
      <header className="entete-page">
        <h1 className="display-md">Tableau de bord</h1>
        <p className="secondaire" style={{ margin: 0 }}>Passages du service et dossiers de support, lus en base.</p>
      </header>

      <section className="cartes" aria-label="Synthèse">
        <div className="carte">
          <span className="caption-mono secondaire">Dossiers ouverts</span>
          <span className="valeur" data-mesure="dossiers-ouverts">{ouverts}</span>
        </div>
        <div className="carte">
          <span className="caption-mono secondaire">Dernier passage</span>
          <span className="valeur">{dernier ? dateParis.format(dernier.debut) : 'aucun'}</span>
          {dernier && <span><Marqueur {...STATUT[dernier.statut]} /></span>}
        </div>
      </section>

      <section style={{ display: 'grid', gap: 'var(--e-3)' }} aria-labelledby="titre-passages">
        <h2 id="titre-passages" className="display-sm">Derniers passages</h2>
        {passages.length === 0 ? (
          <div className="etat-vide"><p>Aucun passage enregistré.</p></div>
        ) : (
          <div className="tableau-cadre">
            <table>
              <thead>
                <tr>
                  <th>N°</th><th>Début</th><th>Statut</th><th>Mode</th><th>Origine</th>
                  <th className="nombre">Fils listés</th><th className="nombre">Décisions</th><th className="nombre">Exceptions</th>
                  <th className="nombre">Erreurs de lecture</th><th>Erreur</th>
                </tr>
              </thead>
              <tbody>
                {passages.map((p) => (
                  <tr key={p.id} data-passage={p.id}>
                    <td className="code">{p.id}</td>
                    <td className="code">{dateParis.format(p.debut)}</td>
                    <td><Marqueur {...STATUT[p.statut]} /></td>
                    <td><Marqueur classe={MODE[p.mode]} libelle={p.mode} /></td>
                    <td className="secondaire">{p.planifie ? 'planifié' : 'manuel'}</td>
                    <td className="nombre">{compte(p, 'fils_listes')}</td>
                    <td className="nombre">{compte(p, 'decisions')}</td>
                    <td className="nombre">{compte(p, 'route_exception')}</td>
                    <td className="nombre">{compte(p, 'erreur_lecture')}</td>
                    <td className="code">{p.erreur ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

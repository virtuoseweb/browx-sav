// Alertes (phase 5) : journal de la table `alertes`, les plus récentes d'abord. Lecture seule : l'acquittement vient en phase 6.
import Link from 'next/link';
import { PAR_PAGE, requeteAlertes } from '../../../../store/tableau.ts';
import { base } from '../../../lib/base.ts';
import { EnTete, EtatVide, Marqueur, Pagination, StatutMarqueur, Vide, dateParis } from '../../../lib/affichage.tsx';
import { TYPE_ALERTE } from '../../../lib/libelles.ts';
import { lireId } from '../../../lib/filtres.ts';
import type { Recherche } from '../../../lib/filtres.ts';

export const metadata = { title: 'Alertes · SAV Brow.X' };

export default async function Alertes({ searchParams }: { searchParams: Promise<Recherche> }) {
  const r = await searchParams;
  const nonAcquittees = r.etat === 'non_acquittees';
  const avant = lireId(r.avant);
  const lignes = await requeteAlertes(base().db, nonAcquittees, avant, PAR_PAGE);
  const base_ = nonAcquittees ? '/alertes?etat=non_acquittees' : '/alertes';
  return (
    <>
      <EnTete titre="Alertes" phrase="Disjoncteurs, passages manquants, contrôles en échec et envois en attente. Lecture seule." />
      <nav className="onglets" aria-label="Filtre">
        <Link href="/alertes" className="onglet" aria-current={nonAcquittees ? undefined : 'page'}>toutes</Link>
        <Link href="/alertes?etat=non_acquittees" className="onglet" aria-current={nonAcquittees ? 'page' : undefined}>non acquittées</Link>
      </nav>
      {lignes.length === 0 ? (
        <EtatVide>{nonAcquittees ? 'Aucune alerte en attente d\'acquittement.' : 'Aucune alerte enregistrée.'}</EtatVide>
      ) : (
        <div className="tableau-cadre">
          <table className="empilable">
            <caption className="masque">Alertes, les plus récentes d&apos;abord</caption>
            <thead><tr><th>Type</th><th>Flux</th><th>Détail</th><th>Créée</th><th>Envoyée</th><th>Acquittée</th></tr></thead>
            <tbody>
              {lignes.map((a) => (
                <tr key={a.id} data-alerte={a.id}>
                  <td data-libelle="Type" title={a.type}><StatutMarqueur s={TYPE_ALERTE[a.type]} /></td>
                  <td data-libelle="Flux">{a.flux === null ? <Vide>tous</Vide> : <span className="code">{a.flux}</span>}</td>
                  <td data-libelle="Détail" className="code identifiant">{a.detail}</td>
                  <td data-libelle="Créée" className="code">{dateParis(a.creeLe)}</td>
                  <td data-libelle="Envoyée">{a.envoyeeLe ? <span className="code">{dateParis(a.envoyeeLe)}</span> : <Vide>non envoyée</Vide>}</td>
                  <td data-libelle="Acquittée">{a.acquitteeLe ? <span className="code">{dateParis(a.acquitteeLe)}</span> : <Marqueur famille="etat-attention">non acquittée</Marqueur>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        premiere={avant === null ? null : base_}
        suivante={lignes.length === PAR_PAGE ? `${base_}${nonAcquittees ? '&' : '?'}avant=${lignes.at(-1)!.id}` : null}
      />
    </>
  );
}

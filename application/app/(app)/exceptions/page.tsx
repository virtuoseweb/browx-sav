// Exceptions (phase 5) : décisions dont la route du jour est `exception` (store/tableau.ts), urgentes d'abord. Lecture seule : les
// actions sur une exception viennent en phase 6.
import Link from 'next/link';
import { PAR_PAGE, PERIODES, debutDePeriode, requeteExceptions } from '../../../../store/tableau.ts';
import { base } from '../../../lib/base.ts';
import { EnTete, EtatVide, Marqueur, Pagination, age, dateParis } from '../../../lib/affichage.tsx';
import { LIBELLE_PERIODE, lireId, lireParametresFile } from '../../../lib/filtres.ts';
import type { Recherche } from '../../../lib/filtres.ts';

export const metadata = { title: 'Exceptions · SAV Brow.X' };

export default async function Exceptions({ searchParams }: { searchParams: Promise<Recherche> }) {
  const r = await searchParams;
  const { periode } = lireParametresFile(r);
  const avant = lireId(r.avant);
  const maintenant = new Date();
  const lignes = await requeteExceptions(base().db, debutDePeriode(periode, maintenant), avant, PAR_PAGE);
  const derniere = lignes.at(-1);
  return (
    <>
      <EnTete titre="Exceptions" phrase="Les e-mails laissés à l'équipe, urgents d'abord, avec leur motif et leur règle. Lecture seule." />
      <nav className="onglets" aria-label="Période">
        {PERIODES.map((x) => (
          <Link key={x} href={`/exceptions?periode=${x}`} className="onglet" aria-current={x === periode ? 'page' : undefined}>{LIBELLE_PERIODE[x]}</Link>
        ))}
      </nav>
      {lignes.length === 0 ? (
        <EtatVide>Aucune exception sur cette période.</EtatVide>
      ) : (
        <div className="tableau-cadre">
          <table className="empilable">
            <caption className="masque">Exceptions, urgentes d&apos;abord</caption>
            <thead>
              <tr><th>Urgence</th><th>Motif</th><th>Règle</th><th>Âge</th><th>Décidée le</th><th>Route</th><th>Fil</th><th>Dossier</th></tr>
            </thead>
            <tbody>
              {lignes.map((d) => (
                <tr key={d.id} data-exception={d.id} data-urgente={d.urgente ? 'oui' : 'non'}>
                  <td data-libelle="Urgence">{d.urgente ? <Marqueur famille="etat-echec">urgente</Marqueur> : <Marqueur famille="etat-attention">à traiter</Marqueur>}</td>
                  <td data-libelle="Motif" className="code">{d.motif}</td>
                  <td data-libelle="Règle" className="secondaire">{d.regle}</td>
                  <td data-libelle="Âge" className="nombre">{age(d.decideLe, maintenant)}</td>
                  <td data-libelle="Décidée le" className="code">{dateParis(d.decideLe)}</td>
                  <td data-libelle="Route" className="code">{d.route}</td>
                  <td data-libelle="Fil" className="code identifiant">{d.filId}</td>
                  <td data-libelle="Dossier">{d.dossierId === null ? <span className="secondaire">aucun</span> : <Link href={`/dossiers/${d.dossierId}`} className="code">#{d.dossierId}</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        premiere={avant === null ? null : `/exceptions?periode=${periode}`}
        suivante={lignes.length === PAR_PAGE && derniere ? `/exceptions?periode=${periode}&avant=${derniere.id}` : null}
      />
    </>
  );
}

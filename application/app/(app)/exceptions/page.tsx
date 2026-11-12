// Exceptions (phase 5) : décisions dont la route du jour est `exception` (store/tableau.ts), urgentes d'abord. Lecture seule : les
// actions sur une exception viennent en phase 6.
import Link from 'next/link';
import { PAR_PAGE, PERIODES, debutDePeriode, requeteExceptions } from '../../../../store/tableau.ts';
import { base } from '../../../lib/base.ts';
import { EnTete, EtatVide, LienDossier, Marqueur, Motif, Pagination, age, dateParis } from '../../../lib/affichage.tsx';
import { libelleReponse, minusculeInitiale } from '../../../lib/libelles.ts';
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
      <EnTete titre="Exceptions" phrase="Les e-mails laissés à l'équipe, urgents d'abord, avec la raison. Lecture seule." />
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
              <tr><th>Urgence</th><th>Message</th><th className="nombre">Âge</th><th>Décidée le</th><th>Dossier</th></tr>
            </thead>
            <tbody>
              {lignes.map((d) => (
                <tr key={d.id} data-exception={d.id} data-urgente={d.urgente ? 'oui' : 'non'}>
                  <td data-libelle="Urgence">{d.urgente ? <Marqueur famille="etat-echec">urgente</Marqueur> : <Marqueur famille="etat-attention">à traiter</Marqueur>}</td>
                  <td data-libelle="Message" title={`fil ${d.filId}`}>
                    <span className="intentions">
                      <Motif motif={d.motif} regle={d.regle} />
                      {d.route !== 'exception' && <Marqueur famille="etat-ombre" titre={d.route}>bloqué : {minusculeInitiale(libelleReponse(d.route, d.codeMessage))}</Marqueur>}
                      <span className="caption td-fil">fil&nbsp;{d.filId}</span>
                    </span>
                  </td>
                  <td data-libelle="Âge" className="nombre">{age(d.decideLe, maintenant)}</td>
                  <td data-libelle="Décidée le" className="code">{dateParis(d.decideLe)}</td>
                  <td data-libelle="Dossier"><LienDossier id={d.dossierId} /></td>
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

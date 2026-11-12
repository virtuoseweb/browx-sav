// Clients (docs/application.md §3) : la recherche (adresse hachée côté serveur, n° de commande, n° de ticket) et les derniers clients
// actifs, désignés par l'empreinte de leur adresse : la base n'a jamais l'adresse.
import Link from 'next/link';
import { Section, dateParis, empreinteCourte, hrefClient } from '../../../../components/crm.tsx';
import { Recherche } from '../../../../components/recherche.tsx';
import { base } from '../../../../lib/base.ts';
import { lecteurSql } from '../../../../../store/vue-client.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Clients · SAV Brow.X' };

const NB_CLIENTS = 50;

export default async function Clients() {
  const clients = await lecteurSql(base().db).derniersClients(new Date(), NB_CLIENTS);
  return (
    <>
      <header className="entete-page">
        <h1 className="display-md">Clients</h1>
        <p className="secondaire crm-sans-marge">Un client est l'empreinte de son adresse : la recherche hache l'adresse saisie sur le serveur, sans la garder.</p>
      </header>
      <Recherche variante="page" />
      <Section titre="Derniers clients actifs" id="titre-clients">
        {clients.length === 0 ? (
          <div className="etat-vide"><p>Aucun client : aucun dossier n'a encore de demandeur connu.</p></div>
        ) : (
          <div className="tableau-cadre crm-cadre">
            <table className="crm-table">
              <thead>
                <tr><th>Client</th><th className="nombre">Dossiers</th><th className="nombre">Ouverts</th><th>Dernier message</th></tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.empreinte} data-client={c.empreinte}>
                    <td data-label="Client"><Link href={hrefClient(c.empreinte)} className="code crm-fort">{empreinteCourte(c.empreinte)}</Link></td>
                    <td data-label="Dossiers" className="nombre">{c.dossiers}</td>
                    <td data-label="Ouverts" className="nombre">{c.ouverts}</td>
                    <td data-label="Dernier message" className="code">{dateParis(c.dernier)}</td>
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

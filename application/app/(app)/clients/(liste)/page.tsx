// Clients (docs/application.md §3) : la fiche client Shopify tient lieu de CRM. Liste des clients Shopify lue en direct (nom, commandes,
// montant, tags) avec leurs dossiers SAV joints par l'empreinte de leur adresse ; vue « avec un dossier SAV » tirée de la base, enrichie
// du nom Shopify. Shopify indisponible : la liste de la base reste lisible, par empreinte. Nom et adresse ne vivent que le temps du rendu.
import Link from 'next/link';
import { Suspense } from 'react';
import 'server-only';
import { Section, SourceIndisponible, Squelette, Tags, dateParis, empreinteCourte, formaterMontant, hrefClient, hrefClientShopify, hrefCommande } from '../../../../components/crm.tsx';
import { Recherche } from '../../../../components/recherche.tsx';
import { base } from '../../../../lib/base.ts';
import { lireClientsShopify, lireNomsClients } from '../../../../lib/lecture-directe.ts';
import type { NomDeClient } from '../../../../lib/lecture-directe.ts';
import { lecteurSql, resumeParEmpreintes } from '../../../../../store/vue-client.ts';
import type { ClientActif, ResumeClient } from '../../../../../store/vue-client.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Clients · SAV Brow.X' };

const NB_CLIENTS = 50;
// Curseur de Shopify rejoué tel quel dans la page suivante (base64, jamais un nom ni une adresse : le tri est la date de modification).
const CURSEUR = /^[A-Za-z0-9+/=_-]{1,600}$/;

type Parametres = { vue?: string | string[]; apres?: string | string[] };
const un = (v: string | string[] | undefined): string => (typeof v === 'string' ? v : '');

function Dossiers({ r }: { r: ResumeClient | undefined }) {
  if (r === undefined) return <span className="secondaire">aucun</span>;
  return <span className="code">{r.ouverts} ouvert{r.ouverts > 1 ? 's' : ''} / {r.dossiers}</span>;
}

function DernierDossier({ r }: { r: ResumeClient | undefined }) {
  if (r === undefined) return <span className="secondaire">aucun</span>;
  return <span className="crm-liens"><Link href={`/dossiers/${r.dernierDossierId}`} className="code crm-fort">n° {r.dernierDossierId}</Link><span className="code secondaire">{dateParis(r.dernier)}</span></span>;
}

async function ListeShopify({ apres }: { apres: string | null }) {
  const lecture = await lireClientsShopify(process.env, apres);
  if (lecture.etat !== 'ok') {
    return (
      <>
        <SourceIndisponible source="Shopify" lecture={lecture} />
        <p className="secondaire crm-liste-note">La liste des clients de la base reste lisible, par empreinte.</p>
        <ListeBase clients={await clientsBase()} noms={null} />
      </>
    );
  }
  const { clients, suivant } = lecture.valeur;
  const maintenant = new Date();
  const resumes = await resumeParEmpreintes(lecteurSql(base().db), clients.flatMap((c) => (c.empreinte === null ? [] : [c.empreinte])), maintenant);
  if (clients.length === 0) return <div className="etat-vide"><p>Aucun client dans Shopify.</p></div>;
  return (
    <>
      <div className="tableau-cadre crm-cadre">
        <table className="crm-table" data-source="shopify">
          <caption className="crm-invisible">Clients Shopify, les plus récemment modifiés d&apos;abord</caption>
          <thead>
            <tr>
              <th>Client</th><th className="nombre">Commandes</th><th className="nombre">Dépensé</th><th>Tags</th>
              <th>Dossiers SAV</th><th>Dernier dossier</th><th>Dernière commande</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => {
              const r = c.empreinte === null ? undefined : resumes.get(c.empreinte);
              return (
                <tr key={c.id} data-client={c.id}>
                  <td data-label="Client">
                    <span className="crm-nom"><Link href={hrefClientShopify(c.id)} className="crm-fort">{c.nom ?? 'sans nom'}</Link><span className="code">{c.id}</span></span>
                  </td>
                  <td data-label="Commandes" className="nombre">{c.commandes ?? 'inconnu'}</td>
                  <td data-label="Dépensé" className="nombre">{c.depense === null ? 'inconnu' : formaterMontant(c.depense.montant, c.depense.devise)}</td>
                  <td data-label="Tags"><Tags tags={c.tags} /></td>
                  <td data-label="Dossiers SAV"><Dossiers r={r} /></td>
                  <td data-label="Dernier dossier"><DernierDossier r={r} /></td>
                  <td data-label="Dernière commande">
                    {c.derniereCommande === null ? <span className="secondaire">aucune</span>
                      : <span className="crm-liens"><Link href={hrefCommande(c.derniereCommande.numero)} className="code">{c.derniereCommande.numero}</Link><span className="code secondaire">{dateParis(new Date(c.derniereCommande.creeeLe))}</span></span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(apres !== null || suivant !== null) && (
        <nav className="crm-pagination" aria-label="Pages de la liste">
          {apres !== null && <Link className="bouton bouton-secondaire" href="/clients">Première page</Link>}
          {suivant !== null && <Link className="bouton bouton-secondaire" href={`/clients?apres=${encodeURIComponent(suivant)}`}>Page suivante</Link>}
        </nav>
      )}
    </>
  );
}

// Clients de la base (au moins un dossier SAV). `noms` : nom du client Shopify par empreinte, null quand Shopify n'a pas été lu.
const clientsBase = (): Promise<ClientActif[]> => lecteurSql(base().db).derniersClients(new Date(), NB_CLIENTS);

function ListeBase({ clients, noms }: { clients: ClientActif[]; noms: Record<string, NomDeClient> | null }) {
  if (clients.length === 0) return <div className="etat-vide"><p>Aucun client : aucun dossier n&apos;a encore de demandeur connu.</p></div>;
  return (
    <div className="tableau-cadre crm-cadre">
      <table className="crm-table" data-source="base">
        <thead><tr><th>Client</th><th className="nombre">Dossiers</th><th className="nombre">Ouverts</th><th>Dernier message</th></tr></thead>
        <tbody>
          {clients.map((c) => {
            const n = noms?.[c.empreinte];
            return (
              <tr key={c.empreinte} data-client={c.empreinte}>
                <td data-label="Client">
                  <span className="crm-nom">
                    {n?.nom ? <span className="crm-fort">{n.nom}</span> : null}
                    <Link href={hrefClient(c.empreinte)} className={n?.nom ? 'code' : 'code crm-fort'}>{empreinteCourte(c.empreinte)}</Link>
                  </span>
                </td>
                <td data-label="Dossiers" className="nombre">{c.dossiers}</td>
                <td data-label="Ouverts" className="nombre">{c.ouverts}</td>
                <td data-label="Dernier message" className="code">{dateParis(c.dernier)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Vue « avec un dossier SAV » : la base d'abord, puis le nom Shopify de chaque client, retrouvé par les commandes que ses dossiers citent
// (une requête pour toute la page). Nom affiché seulement si l'empreinte de l'adresse de la commande est celle du client.
async function ListeAvecDossier() {
  const clients = await clientsBase();
  const resumes = await resumeParEmpreintes(lecteurSql(base().db), clients.map((c) => c.empreinte), new Date());
  const lecture = await lireNomsClients(process.env, clients.map((c) => ({ empreinte: c.empreinte, numeros: resumes.get(c.empreinte)?.commandes ?? [] })));
  if (lecture.etat !== 'ok') {
    return (
      <>
        <SourceIndisponible source="Shopify" lecture={lecture} />
        <ListeBase clients={clients} noms={null} />
      </>
    );
  }
  return <ListeBase clients={clients} noms={lecture.valeur} />;
}

export default async function Clients({ searchParams }: { searchParams: Promise<Parametres> }) {
  const p = await searchParams;
  const avecDossier = un(p.vue) === 'sav';
  const curseur = un(p.apres);
  const apres = CURSEUR.test(curseur) ? curseur : null;
  return (
    <>
      <header className="entete-page">
        <h1 className="display-md">Clients</h1>
        <p className="secondaire crm-sans-marge">
          La fiche client Shopify tient lieu de CRM : nom, commandes, dossiers SAV de toutes ses adresses. La recherche part en POST ; rien de personnel n&apos;est gardé.
        </p>
      </header>
      <Recherche variante="page" />
      <nav className="onglets" aria-label="Vue des clients">
        <Link href="/clients" className="onglet" aria-current={avecDossier ? undefined : 'page'}>Clients Shopify</Link>
        <Link href="/clients?vue=sav" className="onglet" aria-current={avecDossier ? 'page' : undefined}>Avec un dossier SAV</Link>
      </nav>
      {avecDossier ? (
        <Section titre="Clients avec un dossier SAV" id="titre-clients">
          <Suspense fallback={<Squelette lignes={6} libelle="Lecture des clients" />}><ListeAvecDossier /></Suspense>
        </Section>
      ) : (
        <Section titre="Clients Shopify" id="titre-clients" action={<span className="code secondaire">lu en direct</span>}>
          <Suspense key={apres ?? 'debut'} fallback={<Squelette lignes={6} libelle="Lecture de Shopify" />}><ListeShopify apres={apres} /></Suspense>
        </Section>
      )}
    </>
  );
}

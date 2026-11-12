// Fiche client Shopify (docs/application.md §3, lot L7b) : le CRM. Identité, adresses e-mail, téléphone et tags lus dans Shopify au moment
// de l'affichage ; commandes avec l'état Shopify et l'état Futurlog gardé en base ; dossiers SAV de TOUTES les adresses du client, joints
// par l'empreinte de chacune (un client, plusieurs adresses). L'URL ne porte que l'identifiant numérique ; nom, adresses et téléphone ne
// vivent que le temps du rendu, rien n'en est gardé.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import 'server-only';
import { TableDossiers, Tags, formaterMontant, hrefCommande } from '../../../../../components/crm.tsx';
import { EnTete, EtatVide, Marqueur, Section, SourceIndisponible, Squelette, Vide, dateParis } from '../../../../../lib/affichage.tsx';
import { base } from '../../../../../lib/base.ts';
import { lireFicheClient } from '../../../../../lib/lecture-directe.ts';
import { statut } from '../../../../../lib/libelles.ts';
import type { FicheClientAffichee } from '../../../../../lib/lecture-directe.ts';
import { etatsFuturlogDe, joursDepuis } from '../../../../../../store/etats-futurlog.ts';
import type { LigneEtatFuturlog } from '../../../../../../store/etats-futurlog.ts';
import { clientParEmpreintes, estOuvert, lecteurSql } from '../../../../../../store/vue-client.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Client Shopify · SAV Brow.X' };

const ID_CLIENT = /^[1-9]\d{0,19}$/;

function CelluleFuturlog({ ligne, depuis, maintenant }: { ligne: LigneEtatFuturlog | undefined; depuis: Date | null; maintenant: Date }) {
  if (ligne === undefined) return <Vide>{depuis === null ? 'rien gardé' : 'pas vue par le service'}</Vide>;
  const e = ligne.expeditions[0];
  const ancien = joursDepuis(ligne.vuLe, maintenant);
  return (
    <span className="rangee">
      <span>{e?.etat ?? 'état inconnu'}</span>
      <span className="code secondaire" title={`vu le ${dateParis(ligne.vuLe)}`}>{ancien === 0 ? 'vu aujourd\'hui' : `vu il y a ${ancien} j`}</span>
    </span>
  );
}

function Commandes({ f, futurlog, depuis, maintenant }: { f: FicheClientAffichee; futurlog: Map<string, LigneEtatFuturlog>; depuis: Date | null; maintenant: Date }) {
  const horsFenetre = f.commandesHorsFenetre > 0 && (
    <p className="secondaire marge-nulle" data-hors-fenetre={f.commandesHorsFenetre}>
      {f.commandesHorsFenetre} {f.commandesHorsFenetre > 1 ? 'commandes' : 'commande'} hors de la fenêtre lisible de 60 jours. L&apos;historique est incomplet, et une adresse qui ne figure que sur des commandes plus anciennes n&apos;est pas jointe aux dossiers.
    </p>
  );
  if (f.commandes.length === 0) {
    return f.commandesHorsFenetre > 0 ? <>{horsFenetre}</> : <EtatVide variante="ligne">Aucune commande pour ce client.</EtatVide>;
  }
  return (
    <>
      <div className="tableau-cadre">
        <table className="empilable compacte">
          <caption className="masque">Commandes du client, les plus récentes d&apos;abord</caption>
          <thead><tr><th>Commande</th><th>Créée</th><th>Shopify</th><th>Remboursement</th><th>Retours</th><th>Futurlog</th></tr></thead>
          <tbody>
            {f.commandes.map((c) => (
              <tr key={c.numero} data-commande={c.numero}>
                <td data-libelle="Commande" data-rang="1"><Link href={hrefCommande(c.numero)} className="code fort">{c.numero}</Link></td>
                <td data-libelle="Créée" data-rang="1" className="code td-souple">{dateParis(new Date(c.creeeLe))}</td>
                <td data-libelle="Shopify" data-rang="1">{c.annuleeLe ? 'annulée' : <span title={c.statutExpedition}>{statut('expeditionShopify', c.statutExpedition).libelle}</span>}</td>
                <td data-libelle="Remboursement" data-rang="2">{c.remboursement ? 'oui' : 'non'}</td>
                <td data-libelle="Retours" data-rang="2" className="code">{c.statutsRetours.join(', ') || <Vide />}</td>
                <td data-libelle="Futurlog" data-rang="3"><CelluleFuturlog ligne={futurlog.get(c.numero)} depuis={depuis} maintenant={maintenant} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {horsFenetre}
      {f.commandesNonLues && <p className="secondaire marge-nulle">Les commandes plus anciennes ne sont pas lues : seules les {f.commandes.length} plus récentes sont affichées.</p>}
    </>
  );
}

// En-tête tant que le nom n'est pas lu (ou si Shopify ne répond pas) : même fil d'Ariane, l'identifiant à la place du nom.
function TeteAttente({ id }: { id: string }) {
  return <EnTete ariane={[{ href: '/clients', libelle: 'Clients' }]} titre={<>Client Shopify <span className="code">{id}</span></>} courant={`Client Shopify ${id}`} />;
}

async function Fiche({ id }: { id: string }) {
  const lecture = await lireFicheClient(process.env, id);
  if (lecture.etat !== 'ok') return <><TeteAttente id={id} /><SourceIndisponible source="Shopify" lecture={lecture} /></>;
  const f = lecture.valeur;
  if (f === null) return <><TeteAttente id={id} /><EtatVide action={<Link href="/clients">Voir les clients</Link>}>Aucun client Shopify ne porte cet identifiant.</EtatVide></>;
  const maintenant = new Date();
  const db = base().db;
  const [dossiers, etats] = await Promise.all([
    clientParEmpreintes(lecteurSql(db), f.empreintes),
    etatsFuturlogDe(db, f.commandes.map((c) => c.numero)),
  ]);
  const ouverts = dossiers.filter((d) => estOuvert(d, maintenant));
  const clos = dossiers.filter((d) => !estOuvert(d, maintenant));
  const futurlog = new Map(etats.lignes.map((l) => [l.commande, l]));
  const c = f.client;
  return (
    <>
      <EnTete
        ariane={[{ href: '/clients', libelle: 'Clients' }]}
        titre={<span className="coupe">{c.nom ?? 'Client sans nom'}</span>}
        courant={c.nom ?? 'Client sans nom'}
        marqueurs={<>
          <span className="code secondaire" title="Identifiant Shopify">{c.id}</span>
          <Marqueur famille={ouverts.length > 0 ? 'etat-envoi' : 'etat-clos'}>{ouverts.length} dossier{ouverts.length > 1 ? 's' : ''} ouvert{ouverts.length > 1 ? 's' : ''}</Marqueur>
        </>}
      />

      <Section titre="Identité" id="titre-identite" action={<span className="secondaire">lu en direct</span>}>
        <div className="carte" data-source="shopify">
          <dl className="paires-ligne">
            <div><dt>Commandes</dt><dd>{c.commandes ?? <Vide>inconnu</Vide>}</dd></div>
            <div><dt>Dépensé</dt><dd>{c.depense === null ? <Vide>inconnu</Vide> : formaterMontant(c.depense.montant, c.depense.devise)}</dd></div>
            <div><dt>Dossiers SAV</dt><dd>{ouverts.length} ouvert{ouverts.length > 1 ? 's' : ''}, {clos.length} clos</dd></div>
            <div>
              <dt>{f.emails.length > 1 ? 'Adresses e-mail' : 'Adresse e-mail'}</dt>
              <dd>
                {f.emails.length === 0 ? <Vide>aucune</Vide> : (
                  <ul className="adresses">
                    {f.emails.map((e, i) => <li key={e} className="code" data-adresse={i}>{e}</li>)}
                  </ul>
                )}
              </dd>
            </div>
            <div><dt>Téléphone</dt><dd className="code">{f.telephone ?? <Vide>inconnu</Vide>}</dd></div>
            <div><dt>Tags</dt><dd><Tags tags={c.tags} /></dd></div>
            <div><dt>Client depuis</dt><dd className="code">{c.creeLe === null ? <Vide>inconnu</Vide> : dateParis(new Date(c.creeLe))}</dd></div>
          </dl>
          {f.empreintes.length > 1 && <span className="secondaire">Les dossiers de ces {f.empreintes.length} adresses sont réunis ci-dessous.</span>}
        </div>
      </Section>

      <Section titre="Commandes" id="titre-commandes" action={<span className="secondaire">Shopify en direct, Futurlog vu par le passage</span>}>
        <Commandes f={f} futurlog={futurlog} depuis={etats.depuis} maintenant={maintenant} />
      </Section>
      <Section titre="Dossiers SAV ouverts" id="titre-ouverts">
        {ouverts.length === 0 ? <EtatVide variante="ligne">Aucun dossier ouvert.</EtatVide> : <TableDossiers dossiers={ouverts} maintenant={maintenant} legende="Dossiers SAV ouverts du client" />}
      </Section>
      <Section titre="Dossiers SAV clos" id="titre-clos">
        {clos.length === 0 ? <EtatVide variante="ligne">Aucun dossier clos.</EtatVide> : <TableDossiers dossiers={clos} maintenant={maintenant} legende="Dossiers SAV clos du client" />}
      </Section>
    </>
  );
}

export default async function ClientShopify({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  if (!ID_CLIENT.test(id)) notFound();
  return (
    <Suspense fallback={<><TeteAttente id={id} /><Squelette lignes={6} libelle="Lecture de la fiche client Shopify" /></>}>
      <Fiche id={id} />
    </Suspense>
  );
}

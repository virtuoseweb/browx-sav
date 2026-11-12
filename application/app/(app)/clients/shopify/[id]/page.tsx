// Fiche client Shopify (docs/application.md §3, lot L7b) : le CRM. Identité, adresses e-mail, téléphone et tags lus dans Shopify au moment
// de l'affichage ; commandes avec l'état Shopify et l'état Futurlog gardé en base ; dossiers SAV de TOUTES les adresses du client, joints
// par l'empreinte de chacune (un client, plusieurs adresses). L'URL ne porte que l'identifiant numérique ; nom, adresses et téléphone ne
// vivent que le temps du rendu, rien n'en est gardé.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import 'server-only';
import { Section, SourceIndisponible, Squelette, TableDossiers, Tags, dateParis, formaterMontant, hrefCommande } from '../../../../../components/crm.tsx';
import { base } from '../../../../../lib/base.ts';
import { lireFicheClient } from '../../../../../lib/lecture-directe.ts';
import type { FicheClientAffichee } from '../../../../../lib/lecture-directe.ts';
import { etatsFuturlogDe, joursDepuis } from '../../../../../../store/etats-futurlog.ts';
import type { LigneEtatFuturlog } from '../../../../../../store/etats-futurlog.ts';
import { clientParEmpreintes, estOuvert, lecteurSql } from '../../../../../../store/vue-client.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Client Shopify · SAV Brow.X' };

const ID_CLIENT = /^[1-9]\d{0,19}$/;

function CelluleFuturlog({ ligne, depuis, maintenant }: { ligne: LigneEtatFuturlog | undefined; depuis: Date | null; maintenant: Date }) {
  if (ligne === undefined) return <span className="secondaire">{depuis === null ? 'rien gardé' : 'pas vue par le service'}</span>;
  const e = ligne.expeditions[0];
  const ancien = joursDepuis(ligne.vuLe, maintenant);
  return (
    <span className="crm-liens">
      <span>{e?.etat ?? 'état inconnu'}</span>
      <span className="code secondaire" title={`vu le ${dateParis(ligne.vuLe)}`}>{ancien === 0 ? 'vu aujourd\'hui' : `vu il y a ${ancien} j`}</span>
    </span>
  );
}

function Commandes({ f, futurlog, depuis, maintenant }: { f: FicheClientAffichee; futurlog: Map<string, LigneEtatFuturlog>; depuis: Date | null; maintenant: Date }) {
  const horsFenetre = f.commandesHorsFenetre > 0 && (
    <p className="secondaire crm-liste-note" data-hors-fenetre={f.commandesHorsFenetre}>
      {f.commandesHorsFenetre} {f.commandesHorsFenetre > 1 ? 'commandes' : 'commande'} hors de la fenêtre lisible de 60 jours. L&apos;historique est incomplet, et une adresse qui ne figure que sur des commandes plus anciennes n&apos;est pas jointe aux dossiers.
    </p>
  );
  if (f.commandes.length === 0) {
    return f.commandesHorsFenetre > 0 ? <>{horsFenetre}</> : <div className="etat-vide"><p>Aucune commande pour ce client.</p></div>;
  }
  return (
    <>
      <div className="tableau-cadre crm-cadre">
        <table className="crm-table">
          <caption className="crm-invisible">Commandes du client, les plus récentes d&apos;abord</caption>
          <thead><tr><th>Commande</th><th>Créée</th><th>Shopify</th><th>Remboursement</th><th>Retours</th><th>Futurlog</th></tr></thead>
          <tbody>
            {f.commandes.map((c) => (
              <tr key={c.numero} data-commande={c.numero}>
                <td data-label="Commande"><Link href={hrefCommande(c.numero)} className="code crm-fort">{c.numero}</Link></td>
                <td data-label="Créée" className="code">{dateParis(new Date(c.creeeLe))}</td>
                <td data-label="Shopify" className="code">{c.annuleeLe ? 'annulée' : c.statutExpedition}</td>
                <td data-label="Remboursement">{c.remboursement ? 'oui' : 'non'}</td>
                <td data-label="Retours" className="code">{c.statutsRetours.join(', ') || 'aucun'}</td>
                <td data-label="Futurlog"><CelluleFuturlog ligne={futurlog.get(c.numero)} depuis={depuis} maintenant={maintenant} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {horsFenetre}
      {f.commandesNonLues && <p className="secondaire crm-liste-note">Les commandes plus anciennes ne sont pas lues : seules les {f.commandes.length} plus récentes sont affichées.</p>}
    </>
  );
}

async function Fiche({ id }: { id: string }) {
  const lecture = await lireFicheClient(process.env, id);
  if (lecture.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={lecture} />;
  const f = lecture.valeur;
  if (f === null) return <div className="etat-vide"><p>Aucun client Shopify ne porte cet identifiant. <Link href="/clients">Voir les clients</Link></p></div>;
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
      <header className="entete-page">
        <span className="caption-mono secondaire">Client Shopify</span>
        <div className="crm-tete-fiche">
          <h1 className="display-md crm-coupe">{c.nom ?? 'Client sans nom'}</h1>
          <span className="code secondaire">{c.id}</span>
        </div>
      </header>

      <section className="cartes" aria-label="Synthèse du client">
        <div className="carte"><span className="caption-mono secondaire">Commandes</span><span className="valeur">{c.commandes ?? 'inconnu'}</span></div>
        <div className="carte"><span className="caption-mono secondaire">Dépensé</span><span className="valeur">{c.depense === null ? 'inconnu' : formaterMontant(c.depense.montant, c.depense.devise)}</span></div>
        <div className="carte"><span className="caption-mono secondaire">Dossiers ouverts</span><span className="valeur">{ouverts.length}</span></div>
        <div className="carte"><span className="caption-mono secondaire">Dossiers clos</span><span className="valeur">{clos.length}</span></div>
      </section>

      <Section titre="Identité" id="titre-identite" action={<span className="code secondaire">lu en direct</span>}>
        <div className="carte" data-source="shopify">
          <dl className="crm-paires">
            <div>
              <dt>{f.emails.length > 1 ? 'Adresses e-mail' : 'Adresse e-mail'}</dt>
              <dd>
                {f.emails.length === 0 ? <span className="secondaire">aucune</span> : (
                  <ul className="crm-adresses">
                    {f.emails.map((e, i) => <li key={e} className="code" data-adresse={i}>{e}</li>)}
                  </ul>
                )}
              </dd>
            </div>
            <div><dt>Téléphone</dt><dd className="code">{f.telephone ?? 'inconnu'}</dd></div>
            <div><dt>Tags</dt><dd><Tags tags={c.tags} /></dd></div>
            <div><dt>Client depuis</dt><dd className="code">{c.creeLe === null ? 'inconnu' : dateParis(new Date(c.creeLe))}</dd></div>
          </dl>
          {f.empreintes.length > 1 && <span className="secondaire">Les dossiers de ces {f.empreintes.length} adresses sont réunis ci-dessous.</span>}
        </div>
      </Section>

      <Section titre="Commandes" id="titre-commandes" action={<span className="code secondaire">Shopify en direct, Futurlog vu par le passage</span>}>
        <Commandes f={f} futurlog={futurlog} depuis={etats.depuis} maintenant={maintenant} />
      </Section>
      <Section titre="Dossiers SAV ouverts" id="titre-ouverts">
        {ouverts.length === 0 ? <div className="etat-vide"><p>Aucun dossier ouvert.</p></div> : <TableDossiers dossiers={ouverts} maintenant={maintenant} />}
      </Section>
      <Section titre="Dossiers SAV clos" id="titre-clos">
        {clos.length === 0 ? <div className="etat-vide"><p>Aucun dossier clos.</p></div> : <TableDossiers dossiers={clos} maintenant={maintenant} />}
      </Section>
    </>
  );
}

export default async function ClientShopify({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  if (!ID_CLIENT.test(id)) notFound();
  return (
    <Suspense fallback={<Squelette lignes={8} libelle="Lecture de la fiche client Shopify" />}>
      <Fiche id={id} />
    </Suspense>
  );
}

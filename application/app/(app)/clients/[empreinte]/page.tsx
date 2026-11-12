// Fiche client (docs/application.md §3) : dossiers ouverts puis clos, commandes citées et comptes, depuis la base (tout de suite) ; bloc
// Shopify lu en direct (nom, tags, commandes) à partir des n° cités, en flux (Suspense). L'URL porte l'empreinte, jamais l'adresse.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import 'server-only';
import { LiensCommandes, TableDossiers, Tags, empreinteCourte, hrefClientShopify, hrefCommande } from '../../../../components/crm.tsx';
import { EnTete, EtatVide, Marqueur, Section, SourceIndisponible, Squelette, Vide, dateParis } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { lireClientShopify } from '../../../../lib/lecture-directe.ts';
import type { CommandeAffichee } from '../../../../lib/lecture-directe.ts';
import { statut } from '../../../../lib/libelles.ts';
import { clientParEmpreinte, estOuvert, lecteurSql } from '../../../../../store/vue-client.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Client · SAV Brow.X' };

// Format de hacherDemandeur : HMAC-SHA256 en hexadécimal.
const EMPREINTE = /^[0-9a-f]{64}$/;

function Commandes({ commandes }: { commandes: CommandeAffichee[] }) {
  return (
    <div className="tableau-cadre">
      <table className="empilable">
        <caption className="masque">Commandes Shopify du client</caption>
        <thead><tr><th>Commande</th><th>Créée</th><th>Expédition</th><th>Remboursement</th><th>Retours</th></tr></thead>
        <tbody>
          {commandes.map((c) => (
            <tr key={c.numero}>
              <td data-libelle="Commande"><Link href={hrefCommande(c.numero)} className="code fort">{c.numero}</Link></td>
              <td data-libelle="Créée" className="code">{dateParis(new Date(c.creeeLe))}</td>
              <td data-libelle="Expédition">{c.annuleeLe ? 'annulée' : <span title={c.statutExpedition}>{statut('expeditionShopify', c.statutExpedition).libelle}</span>}</td>
              <td data-libelle="Remboursement">{c.remboursement ? 'oui' : 'non'}</td>
              <td data-libelle="Retours" className="code">{c.statutsRetours.join(', ') || <Vide />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type LectureClient = ReturnType<typeof lireClientShopify>;

// Nom de la cliente sous le titre, sur la même lecture Shopify que le bloc du bas (une seule lecture par affichage).
async function NomShopify({ lecture }: { lecture: LectureClient }) {
  const l = await lecture;
  if (l.etat !== 'ok') return <span className="secondaire">Nom non lu : Shopify indisponible.</span>;
  const c = l.valeur.client;
  if (c === null || c.nom === null) return <span className="secondaire">Nom inconnu : aucune commande citée n&apos;est à son adresse dans Shopify.</span>;
  return <span data-nom-client><span className="fort">{c.nom}</span>{c.id !== null && <>, <Link href={hrefClientShopify(c.id)}>fiche Shopify</Link></>}</span>;
}

async function BlocShopify({ lecture: promesse }: { lecture: LectureClient }) {
  const lecture = await promesse;
  if (lecture.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={lecture} />;
  const { client, fiches, historique } = lecture.valeur;
  return (
    <div className="pile" data-source="shopify">
      <div className="carte">
        {client === null ? (
          <p className="secondaire marge-nulle">Aucune commande citée n&apos;est à l&apos;adresse de ce client.</p>
        ) : (
          <dl className="paires-ligne">
            <div><dt>Client Shopify</dt><dd className="rangee"><span className="fort">{client.nom ?? 'sans nom'}</span>{client.id !== null && <Link href={hrefClientShopify(client.id)} data-fiche-shopify>fiche Shopify</Link>}</dd></div>
            <div><dt>Commandes</dt><dd>{client.commandes ?? <Vide>inconnu</Vide>}</dd></div>
            <div><dt>Tags</dt><dd><Tags tags={client.tags} /></dd></div>
          </dl>
        )}
        <div className="rangee">
          {fiches.map((f) => (
            <span key={f.numero} className="rangee rangee-serree">
              <span className="code">{f.numero}</span>
              {f.commande === null ? <Marqueur famille="etat-attention">absente de Shopify</Marqueur>
                : f.duClient ? <Marqueur famille="etat-envoi">à son adresse</Marqueur> : <Marqueur famille="etat-attention">autre adresse</Marqueur>}
            </span>
          ))}
        </div>
      </div>
      {historique !== null && historique.length > 0 && <Commandes commandes={historique} />}
    </div>
  );
}

export default async function Client({ params }: { params: Promise<{ empreinte: string }> }) {
  const empreinte = (await params).empreinte;
  if (!EMPREINTE.test(empreinte)) notFound();
  const dossiers = await clientParEmpreinte(lecteurSql(base().db), empreinte);
  if (dossiers.length === 0) notFound();
  const maintenant = new Date();
  const ouverts = dossiers.filter((d) => estOuvert(d, maintenant));
  const clos = dossiers.filter((d) => !estOuvert(d, maintenant));
  const commandes = [...new Set(dossiers.flatMap((d) => d.commandes))].sort();
  const lecture = lireClientShopify(process.env, empreinte, commandes, maintenant);
  return (
    <>
      <EnTete
        ariane={[{ href: '/clients?vue=sav', libelle: 'Clients' }]}
        titre={<>Client <span className="code" title={`Empreinte de l'adresse (HMAC-SHA256) : ${empreinte}`}>{empreinteCourte(empreinte)}</span></>}
        courant={`Client ${empreinteCourte(empreinte)}`}
        marqueurs={<Marqueur famille={ouverts.length > 0 ? 'etat-envoi' : 'etat-clos'}>{ouverts.length} ouvert{ouverts.length > 1 ? 's' : ''}</Marqueur>}
        phrase={<Suspense fallback={<span className="secondaire">Lecture du nom dans Shopify</span>}><NomShopify lecture={lecture} /></Suspense>}
      />

      <dl className="paires-ligne carte" aria-label="Synthèse du client">
        <div><dt>Dossiers</dt><dd>{ouverts.length} ouvert{ouverts.length > 1 ? 's' : ''}, {clos.length} clos</dd></div>
        <div><dt>Commandes citées</dt><dd><LiensCommandes numeros={commandes} /></dd></div>
        <div><dt>Décisions</dt><dd>{dossiers.reduce((n, d) => n + d.decisions, 0)}</dd></div>
        <div><dt>Envois</dt><dd>{dossiers.reduce((n, d) => n + d.envois, 0)}</dd></div>
        <div><dt>Tickets</dt><dd>{dossiers.reduce((n, d) => n + d.tickets, 0)}</dd></div>
      </dl>

      <Section titre="Dossiers ouverts" id="titre-ouverts">
        {ouverts.length === 0 ? <EtatVide variante="ligne">Aucun dossier ouvert.</EtatVide> : <TableDossiers dossiers={ouverts} maintenant={maintenant} sansClient legende="Dossiers ouverts du client" />}
      </Section>
      <Section titre="Dossiers clos" id="titre-clos">
        {clos.length === 0 ? <EtatVide variante="ligne">Aucun dossier clos.</EtatVide> : <TableDossiers dossiers={clos} maintenant={maintenant} sansClient legende="Dossiers clos du client" />}
      </Section>
      <Section titre="Shopify" id="titre-shopify" action={<span className="secondaire">lu en direct</span>}>
        <Suspense fallback={<Squelette lignes={3} hauteur={32} libelle="Lecture de Shopify" />}><BlocShopify lecture={lecture} /></Suspense>
      </Section>
    </>
  );
}
